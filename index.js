if (!globalThis.crypto) globalThis.crypto = require("crypto").webcrypto;
const fs = require("fs");
const path = require("path");
const axios = require("axios");
const pino = require("pino");
const qrcode = require("qrcode-terminal");
const baileys = require("@whiskeysockets/baileys");

const makeWASocket = baileys.default || baileys;
const { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, makeCacheableSignalKeyStore, downloadMediaMessage } = baileys;

const envPath = path.join(__dirname, ".env");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

// Lightweight HTTP health server for cloud hosts (Render/Railway/Koyeb) that require an open PORT.
if (process.env.PORT && Number(process.env.PORT) !== Number(process.env.PAIR_PORT || 0)) {
  const http = require("http");
  const port = Number(process.env.PORT);
  http.createServer((req, res) => {
    const p = (req.url || "/").split("?")[0];
    if (p === "/health" || p === "/") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, bot: process.env.BOT_NAME || "BLACKY BOT", uptime: Math.floor(process.uptime()) }));
      return;
    }
    res.writeHead(404);
    res.end("Not found");
  }).listen(port, "0.0.0.0", () => console.log("[health] listening on 0.0.0.0:" + port));
}

const { db, saveDb, getUser, getGroup, recordTrackPlay } = require("./lib/db");
const { PLAYER_API, cleanTitle, searchTracks, downloadMedia, identifyAudioBuffer, getProxyStatus, FX_FILTERS } = require("./lib/downloader");
const playerApiHeaders = () => (process.env.PLAYER_API_KEY || "").trim() ? { Authorization: "Bearer " + process.env.PLAYER_API_KEY.trim() } : {};
const { startPresence } = require("./lib/presence");
const { checkWorkMode } = require("./lib/config_store");
const { isSudo } = require("./lib/sudo");
const { handleAntiDeleteMsg, handleAntiDeleteUpdate, cacheContacts } = require("./lib/antidelete");
const { handleCalls } = require("./lib/call_guard");
const { startPairServer } = require("./lib/pair_server");
const { maybeHandleTtstkReply } = require("./lib/ttstk");
const { handleIncomingStatus } = require("./lib/status");
const { fetchArtwork, embedCoverArt } = require("./lib/artwork");
const { isAiReply, shouldAutoReply } = require("./lib/ai_session");
const { saveChoice, getChoice, parseChoiceReply, buildSearchCard, buildLinkCard } = require("./lib/chooser");

const MINIAPP_CMD_PY = process.env.MINIAPP_CMD_PY || "";
const PREFIXES = (process.env.PREFIXES || ". ! /").split(/\s+/).filter(Boolean);
const OWNER_NUMBER = (process.env.OWNER_NUMBER || "").replace(/\D/g, "");
const logger = pino({ level: "silent" });

const groupCache = new Map();
const chatQueues = new Map();
const sentBotIds = new Set();
const loadedPlugins = [];
const pluginsDir = path.join(__dirname, "plugins");
if (fs.existsSync(pluginsDir)) {
  for (const f of fs.readdirSync(pluginsDir).filter((x) => x.endsWith(".js")).sort()) {
    try { loadedPlugins.push(require(path.join(pluginsDir, f))); console.log("Plugin loaded:", f); }
    catch (e) { console.error("Plugin error:", f, e.message); }
  }
}

function trackSent(sentMsg) {
  const id = sentMsg?.key?.id;
  if (id) {
    sentBotIds.add(id);
    if (sentBotIds.size > 500) sentBotIds.delete(sentBotIds.values().next().value);
  }
  return sentMsg;
}

function getQueue(jid) {
  if (!chatQueues.has(jid)) chatQueues.set(jid, { items: [], loop: false, nowPlaying: null });
  return chatQueues.get(jid);
}

function getLivePlayerUrl(numericUid = "") {
  let base = process.env.PLAYER_URL || "";
  if (!base && fs.existsSync(MINIAPP_CMD_PY)) {
    const m = fs.readFileSync(MINIAPP_CMD_PY, "utf8").match(/PLAYER_URL\s*=\s*["']([^"']+)["']/);
    if (m) base = m[1];
  }
  return base ? (numericUid ? `${base.replace(/\/$/, "")}/?user_id=${numericUid}` : base) : "";
}

function getText(msg) {
  const m = msg.message || {};
  return (m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || m.videoMessage?.caption || "").trim();
}

function isOwnerOrSudo(msg, senderDigits) {
  if (msg.key.fromMe) return true;
  if (OWNER_NUMBER && senderDigits.endsWith(OWNER_NUMBER)) return true;
  return (db.sudoers || []).some((s) => s && senderDigits.endsWith(s));
}
process.on("unhandledRejection", (err) => {
  const msg = (err && err.message) || String(err);
  const _st = (err && err.stack)
    ? err.stack.split("\n").slice(1, 5).join(" | ") : "";
  console.error("[unhandledRejection]", msg, _st);
});
process.on("uncaughtException", (err) => {
  const msg = (err && err.message) || String(err);
  console.error("[uncaughtException]", msg);
  const keep = err?.isBoom || /bad-request|Timed Out|Connection Closed|ECONN/i.test(msg);
  if (!keep) process.exit(1);
});

async function resolveWaVersion(baileysMod, fetchFallback) {
  const fallback = [2, 3000, 1033846690];
  const candidates = [{ ver: fallback, src: "fallback", latest: false }];
  const withTimeout = (prom, ms, label) => {
    let t;
    return Promise.race([
      prom,
      new Promise((_, rej) => { t = setTimeout(() => rej(new Error(label)), ms); }),
    ]).finally(() => clearTimeout(t));
  };
  const add = (ver, src, latest) => {
    if (Array.isArray(ver) && ver.length === 3 && ver.every((n) => Number.isFinite(Number(n)))) {
      candidates.push({ ver: ver.map(Number), src, latest: Boolean(latest) });
    }
  };
  if (typeof baileysMod.fetchLatestWaWebVersion === "function") {
    try {
      const r = await withTimeout(baileysMod.fetchLatestWaWebVersion({}), 6000, "waWeb timeout");
      if (r?.version) add(r.version, "waWeb", r.isLatest !== false && !r.error);
      if (r?.error) console.warn("[WA] waWeb fetch err:", r.error?.message || r.error);
    } catch (e) { console.warn("[WA] waWeb fetch err:", e?.message || e); }
  }
  try {
    const r = await withTimeout(fetchFallback(), 6000, "baileysVer timeout");
    if (r?.version) add(r.version, "baileys", r.isLatest !== false && !r.error);
    if (r?.error) console.warn("[WA] baileysVer fetch err:", r.error?.message || r.error);
  } catch (e) { console.warn("[WA] baileysVer fetch err:", e?.message || e); }
  if (typeof fetch === "function") {
    try {
      const res = await fetch("https://web.whatsapp.com/sw.js", {
        headers: { "User-Agent": "Mozilla/5.0" },
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const txt = await res.text();
        const m = txt.match(/client_revision\\?"?\s*[:=]\s*(\d{7,12})/);
        if (m) add([2, 3000, Number(m[1])], "sw.js", true);
      }
    } catch (e) { console.warn("[WA] sw.js err:", e?.message || e); }
  }
  const verified = candidates.filter((c) => c.latest);
  const pool = verified.length ? verified : candidates;
  pool.sort((a, b) => b.ver[0] - a.ver[0] || b.ver[1] - a.ver[1] || b.ver[2] - a.ver[2]);
  const best = pool[0];
  console.log(`[WA] version=${best.ver.join(".")} src=${best.src} verified=${best.latest} candidates=${candidates.map((c) => `${c.src}:${c.ver[2]}${c.latest ? "*" : ""}`).join(",")}`);
  return best.ver;
}

async function startBot() {
  try { require("./lib/session_id").restoreSessionFromEnv(path.join(__dirname, "auth")); } catch (e) { console.error("[session] restore err:", e.message); }
  const { state, saveCreds } = await useMultiFileAuthState(path.join(__dirname, "auth"));
  const version = await resolveWaVersion(baileys, fetchLatestBaileysVersion);

  const sock = makeWASocket({
    version, logger,
    auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logger) },
    browser: ["Ubuntu", "Chrome", "20.0.04"],
    printQRInTerminal: false,
    cachedGroupMetadata: async (jid) => groupCache.get(jid),
    markOnlineOnConnect: true,
    syncFullHistory: false,
    placeholderResendCache: {
      get: () => true, set: () => true, del: () => 1, flushAll: () => {},
    },
  });
  const origSendMessage = sock.sendMessage.bind(sock);
  sock.sendMessage = async (jid, content, opts) => {
    try {
      return await origSendMessage(jid, content, opts);
    } catch (err) {
      const normJ = (v) => String(v || "").replace(/:\d+@/, "@").trim();
      const selfId = normJ(sock?.user?.id);
      const selfLid = normJ(sock?.user?.lid);
      const bad = err?.data === 400 || /bad-request/i.test(String(err?.message || ""));
      if (bad && selfId && selfLid && selfId !== selfLid && normJ(jid) === selfId) {
        return await origSendMessage(selfLid, content, opts);
      }
      throw err;
    }
  };

  sock.ev.on("creds.update", saveCreds);
  sock.ev.on("groups.update", async ([ev]) => { try { if (ev?.id) groupCache.set(ev.id, await sock.groupMetadata(ev.id)); } catch (_) {} });

  sock.ev.on("group-participants.update", async ({ id, participants, action }) => {
    try {
      try { await require("./lib/passive").onGroupEvent(sock, { id, participants, action }); } catch (e) { console.error("[passive group err]", e.message); }
      if (action !== "add" || !getGroup(id).welcome) return;
      const botId = (sock.user?.id || "").split(":")[0] + "@s.whatsapp.net";
      const link = getLivePlayerUrl("1001");
      if (participants.includes(botId)) {
        trackSent(await sock.sendMessage(id, {
          text: `🎧 *BLACKY MUSIC • GROUP JUKEBOX ACTIVATED*\nAnyone here can download songs, videos & mixtapes! Send *.song <name>*, *.video <name>*, or *.dashboard*` + (link ? `\n\n🌐 *Live Player:* ${link}` : ""),
        }));
      } else if (participants.length) {
        trackSent(await sock.sendMessage(id, {
          text: `👋 Welcome ${participants.map((p) => `@${p.split("@")[0]}`).join(", ")}! Send *.dashboard* to use *BLACKY MUSIC*.`,
          mentions: participants,
        }));
      }
    } catch (_) {}
  });

  console.log("[WA] socket created, waiting for connection...");
  sock.ev.on("connection.update", ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      console.warn("[WA] QR requested (SESSION_ID missing, expired, or unlinked)");
      qrcode.generate(qr, { small: true });
    }
    if (connection === "connecting") console.log("[WA] connecting...");
    if (connection === "open") {
      console.log("✅ BLACKYWHATSAPP connected with Live Progress & Mixtape Support!");
      try { require("./lib/welcome").sendConnectWelcome(sock, { trackSent: typeof trackSent === "function" ? trackSent : null }).catch((e) => console.error("[welcome err]", e.message)); } catch (e) { console.error("[welcome load err]", e.message); }
    }
    if (connection === "close") {
      const code = lastDisconnect?.error?.output?.statusCode;
      const reason = lastDisconnect?.error?.message || String(lastDisconnect?.error || "unknown");
      console.warn("[WA] closed code=" + code + " reason=" + reason);
      if (code === DisconnectReason.loggedOut) {
        console.error("[WA] loggedOut - re-pair and update SESSION_ID on Render");
        process.exit(1);
      }
      setTimeout(startBot, code === 440 ? 10000 : 3000);
    }
  });

  async function deliverMedia(jid, msg, query, opts = {}) {
    const senderJid = jid.endsWith("@g.us") ? msg.key.participant || jid : jid;
    const numericUid = senderJid.replace(/\D/g, "").slice(-12) || "1001";
    const playerLink = getLivePlayerUrl(numericUid);

    const stopRec = startPresence(sock, jid, "recording");
    await sock.sendMessage(jid, { react: { text: "⏳", key: msg.key } }).catch(() => {});
    const liveMsg = trackSent(await sock.sendMessage(jid, {
      text: `⏳ *BLACKY MUSIC • STARTING DOWNLOAD*\n🎵 *Request:* ${cleanTitle(query)}\n📡 *Status:* Connecting to stream...`,
    }, { quoted: msg }).catch(() => null));
    stopRec.ping();

    let lastEditTs = 0;
    const updateLive = async (stage, detail, trackTitle) => {
      if (!liveMsg?.key) return;
      const now = Date.now();
      if (now - lastEditTs < 1200) return;
      lastEditTs = now;
      await sock.sendMessage(jid, {
        text: `${stage}\n🎵 *Track:* ${trackTitle || cleanTitle(query)}\n⚡ *Status:* ${detail}`,
        edit: liveMsg.key,
      }).catch(() => {});
    };

    let media;
    try {
      media = await downloadMedia(query, { ...opts, onProgress: updateLive });
      recordTrackPlay(numericUid, msg.pushName || numericUid, { title: media.title, vid: media.vid || "", ts: Date.now() });

      const sizeMb = (media.sizeBytes / (1024 * 1024)).toFixed(1);
      if (liveMsg?.key) {
        await sock.sendMessage(jid, {
          text: `📤 *UPLOADING TO WHATSAPP*\n🎵 *Track:* ${media.title} (${sizeMb} MB)\n🚀 *Status:* Sending file to chat...`,
          edit: liveMsg.key,
        }).catch(() => {});
      }

      // ALBUM_ART_CARD
      let coverBuf = null;
      if (opts.mode !== "video") {
        try {
          coverBuf = (await fetchArtwork({
            title: media.title,
            url: media.vid ? `https://youtu.be/${media.vid}` : query,
          })) || media.thumb || null;
        } catch (_) {
          coverBuf = media.thumb || null;
        }
        if (coverBuf && /\.mp3$/i.test(media.filePath)) {
          await embedCoverArt(media.filePath, coverBuf).catch(() => {});
        }
      }
      const buf = fs.readFileSync(media.filePath);
      const isLargeMixtape = buf.length > 60 * 1024 * 1024;

      if (opts.mode === "video") {
        if (isLargeMixtape) {
          trackSent(await sock.sendMessage(jid, {
            document: buf, mimetype: "video/mp4", fileName: `${media.title}.mp4`,
            caption: `🎬 *${media.title}* (${sizeMb} MB)\n_BLACKY MUSIC • Full HD/Mixtape File_`,
          }, { quoted: msg }));
        } else {
          trackSent(await sock.sendMessage(jid, {
            video: buf, mimetype: "video/mp4",
            caption: `🎬 *${media.title}* (${sizeMb} MB)\n_BLACKY MUSIC • WhatsApp_` + (playerLink ? `\n🎧 Live Player: ${playerLink}` : ""),
          }, { quoted: msg }));
        }
      } else {
        const fxTag = opts.fx ? ` [${opts.fx.toUpperCase()}]` : "";
        if (coverBuf) {
          trackSent(await sock.sendMessage(jid, {
            image: coverBuf,
            caption:
              `🎵 *${media.title}${fxTag}*\n` +
              `📦 *Size:* ${sizeMb} MB${isLargeMixtape ? " _(Mixtape MP3)_" : ""}\n` +
              `⚡ *BLACKY MUSIC • WhatsApp*` +
              (playerLink ? `\n🎧 *Live Player:* ${playerLink}` : ""),
          }, { quoted: msg }).catch(() => null));
          stopRec.ping();
        }
        if (isLargeMixtape) {
          trackSent(await sock.sendMessage(jid, {
            document: buf, mimetype: "audio/mpeg", fileName: `${media.title}${fxTag}.mp3`,
            caption: `🎧 *${media.title}${fxTag}* (${sizeMb} MB)\n_BLACKY MUSIC • Full Mixtape MP3_`,
          }, { quoted: msg }));
        } else {
          trackSent(await sock.sendMessage(jid, {
            audio: buf, mimetype: "audio/mpeg", fileName: `${media.title}${fxTag}.mp3`,
            contextInfo: coverBuf ? {
              externalAdReply: { title: `${media.title}${fxTag}`, body: `BLACKY MUSIC • ${sizeMb} MB`, mediaType: 2, thumbnail: coverBuf, sourceUrl: playerLink || (media.vid ? `https://youtu.be/${media.vid}` : "https://youtube.com") },
            } : undefined,
          }, { quoted: msg }));
        }
      }

      if (liveMsg?.key) {
        await sock.sendMessage(jid, {
          text: `✅ *DELIVERED*\n🎵 *${media.title}* (${sizeMb} MB)`,
          edit: liveMsg.key,
        }).catch(() => {});
      }
      await sock.sendMessage(jid, { react: { text: "✅", key: msg.key } }).catch(() => {});
      return media;
    } catch (err) {
      if (liveMsg?.key) {
        await sock.sendMessage(jid, {
          text: `❌ *DOWNLOAD FAILED*\n🎵 *Request:* ${cleanTitle(query)}\n⚠️ _${err.message.slice(0, 180)}_`,
          edit: liveMsg.key,
        }).catch(() => {});
      }
      await sock.sendMessage(jid, { react: { text: "❌", key: msg.key } }).catch(() => {});
      throw err;
    } finally {
      stopRec();
      if (media?.filePath && fs.existsSync(media.filePath)) { try { fs.unlinkSync(media.filePath); } catch (_) {} }
    }
  }

  global.__blackySock = sock;
  startPairServer(() => global.__blackySock);
  sock.ev.on("call", (calls) => handleCalls(sock, calls));
  const lidMap = new Map();
  const cleanLid = (v) => String(v || "").split("@")[0].split(":")[0].replace(/\D/g, "");
  function recordLids(arr) {
    if (!Array.isArray(arr)) return;
    for (const x of arr) {
      const id = String((x && x.id) || "");
      const lid = String((x && x.lid) || "");
      if (id.includes("@s.whatsapp.net") && lid.includes("@lid")) {
        const ld = cleanLid(lid), pd = cleanLid(id);
        if (ld && pd) lidMap.set(ld, pd);
      }
    }
  }
  sock.ev.on("contacts.upsert", (c) => {
    recordLids(c);
    if (typeof cacheContacts === "function") cacheContacts(c);
  });
  sock.ev.on("contacts.update", (c) => {
    recordLids(c);
    if (typeof cacheContacts === "function") cacheContacts(c);
  });
  sock.ev.on("messages.update", (updates) => handleAntiDeleteUpdate(sock, updates, typeof trackSent === "function" ? trackSent : null));
  sock.ev.on("group-participants.update", (u) => {
    try { require("./plugins/locks").onParticipantsUpdate(sock, u); } catch (e) { console.error("[locks welcome err]", e.message); }
  });
  try { require("./plugins/everyday").init(sock); } catch (e) { console.error("[everyday init err]", e.message); }
  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    const isAppend = type !== "notify";
    for (const msg of messages) {
      try {
        if (!msg.message || sentBotIds.has(msg.key.id)) continue;
        if (msg.key.remoteJid === "status@broadcast") { if (!isAppend) handleIncomingStatus(sock, msg); continue; }
        if (handleAntiDeleteMsg(sock, msg, typeof downloadMediaMessage === "function" ? downloadMediaMessage : null, typeof logger !== "undefined" ? logger : undefined, typeof trackSent === "function" ? trackSent : null)) continue;
        if (isAppend) continue;
        const jid = msg.key.remoteJid;
        const isGroup = jid.endsWith("@g.us");
        const rawSenderJid = isGroup ? msg.key.participant || jid : jid;
        const senderJid = isGroup
          ? (msg.key.participantAlt || msg.key.participantPn || msg.key.participant || jid)
          : (msg.key.remoteJidAlt || msg.key.senderPn || jid);
        const stripDev = (v) => String(v || "")
          .split("@")[0].split(":")[0].replace(/\D/g, "");
        const senderDigits = stripDev(senderJid);
        const rawSenderDigits = stripDev(rawSenderJid);
        if (String(rawSenderJid).endsWith("@lid") &&
            String(senderJid).endsWith("@s.whatsapp.net") &&
            rawSenderDigits && senderDigits) {
          lidMap.set(rawSenderDigits, senderDigits);
        }
        const mappedPn = lidMap.get(rawSenderDigits) || "";
        const numericUid = (mappedPn || senderDigits).slice(-12) || "1001";
        const pushName = msg.pushName || numericUid;
        const isPriv = Boolean(msg.key.fromMe)
          || isOwnerOrSudo(msg, senderDigits) || isSudo(senderDigits)
          || Boolean(mappedPn && (isOwnerOrSudo(msg, mappedPn) || isSudo(mappedPn)))
          || (rawSenderDigits !== senderDigits && (
            isOwnerOrSudo(msg, rawSenderDigits) || isSudo(rawSenderDigits)
          ));
        if (!isPriv && !checkWorkMode(jid)) {
          const _t = getText(msg);
          if (_t && PREFIXES.some((p) => _t.startsWith(p))) {
            console.log("[auth-skip]", {
              jid,
              alt: msg.key.remoteJidAlt || msg.key.participantAlt || "",
              pn: msg.key.senderPn || msg.key.participantPn || "",
              senderDigits, rawSenderDigits,
            });
          }
          continue;
        }

        if (!isPriv && ((db.bannedUsers || []).includes(numericUid) || (db.bannedChats || []).includes(jid))) continue;
        const text = getText(msg);
        if (!text) continue;

        if (isGroup && !isPriv && getGroup(jid).antilink && /chat\.whatsapp\.com\//i.test(text)) {
          await sock.sendMessage(jid, { delete: msg.key }).catch(() => {});
          continue;
        }

        const reply = async (txt) => trackSent(await sock.sendMessage(jid, { text: txt }, { quoted: msg }));

        // Interactive chooser reply handler (1-5, 1v, 1a, 1l, 1s, 1b)
        const quotedId = msg.message?.extendedTextMessage?.contextInfo?.stanzaId;
        if (await maybeHandleTtstkReply({ sock, jid, numericUid, msg, quotedId, text, reply, trackSent, hasMusicChoice: !!getChoice(jid, numericUid, quotedId) })) continue;
        const picked = parseChoiceReply(text, getChoice(jid, numericUid, quotedId));
        if (picked) {
          if (picked.action === "lyrics") {
            try {
              const r = await axios.get(`${PLAYER_API}/api/lyrics`, { params: { title: picked.title, q: picked.title }, headers: playerApiHeaders(), timeout: 8000 });
              const raw = r.data?.plain || r.data?.lyrics || "";
              await reply(raw ? `🎤 *LYRICS: ${picked.title.toUpperCase()}*\n\n${raw.replace(/\[\d{2}:\d{2}(?:\.\d+)?\]\s*/g, "").trim().slice(0, 3500)}` : `❌ No lyrics found for *${picked.title}*.`);
            } catch (_) { await reply(`❌ Could not fetch lyrics for *${picked.title}*.`); }
          } else {
            await deliverMedia(jid, msg, picked.target, { mode: picked.mode || "audio", fx: picked.fx || "" }).catch(() => {});
          }
          continue;
        }

        const usedPrefix = PREFIXES.find((p) => text.startsWith(p));
        if (isGroup && !msg.key.fromMe) {
          try {
            if (await require("./plugins/antispam").checkSpam({ sock, msg, jid, text })) continue;
            if (await require("./plugins/rose").onGroupMessage({ sock, msg, jid, text })) continue;
            if (await require("./plugins/locks").onGroupMessage({ sock, msg, jid, text })) continue;
          } catch (e) { console.error("[antispam err]", e.message); }
        }
        if (!usedPrefix && text) {
          try {
            if (await require("./plugins/wordchain").handleCasual({ text, jid, msg, reply })) continue;
            if (await require("./plugins/hangman").handleCasual({ text, jid, msg, reply })) continue;
            if (await require("./plugins/news").handleCasual({ text, jid, msg, reply })) continue;
            if (await require("./plugins/wordgames").handleCasual({ text, jid, msg, reply })) continue;
          } catch (e) { console.error("[wc casual err]", e.message); }
        }
        try {
          const _pSender = isGroup ? (msg.key.participantAlt || msg.key.participant || jid) : (msg.key.remoteJidAlt || jid);
          if (await require("./lib/passive").onMessagePassive(sock, msg, { jid, sender: _pSender, isPriv, text, isCmd: Boolean(usedPrefix), trackSent })) continue;
        } catch (e) { console.error("[passive err]", e.message); }
        const isDirectLink = !isGroup && /^https?:\/\/(?:www\.)?(?:youtube\.com|youtu\.be|open\.spotify\.com|music\.apple\.com)\//i.test(text);
        const isPlainAi = !usedPrefix && !isDirectLink && !msg.key.fromMe && /^ai$/i.test(text);
        const aiContinue = !usedPrefix && !isDirectLink && !isPlainAi && (isAiReply(quotedId) || (!msg.key.fromMe && shouldAutoReply(jid, numericUid, isGroup, quotedId)));
        if (!usedPrefix && !isDirectLink && !isPlainAi && !aiContinue) continue;

        let cmd = isDirectLink ? "choose_link" : (isPlainAi || aiContinue ? "ai" : "");
        let arg = (isDirectLink || aiContinue) ? text : "";
        if (!isDirectLink && !isPlainAi && !aiContinue) {
          const body = text.slice(usedPrefix.length).trim();
          const idx = body.search(/\s/);
          cmd = (idx === -1 ? body : body.slice(0, idx)).toLowerCase();
          arg = idx === -1 ? "" : body.slice(idx + 1).trim();
        }

        const playerLink = getLivePlayerUrl(numericUid);
        const userRec = getUser(numericUid, pushName);
        if (db.maintenance && !isPriv && cmd !== "ping") return await reply("🛠️ Maintenance mode is active.");
        if (!isPriv && !["ping", "alive", "menu", "start", "help", "owner", "links", "channel", "repo"].includes(cmd)) {
          const _cUser = isGroup ? (msg.key.participantAlt || msg.key.participant || jid) : (msg.key.remoteJidAlt || jid);
          if (require("./lib/ops").checkCooldown(_cUser) > 0) continue;
        }
        const pluginCtx = { aiAuto: aiContinue, isPlainAi, sock, msg, jid, isGroup, senderJid, senderDigits, numericUid, pushName, isPriv, cmd, arg, text, reply, trackSent, db, saveDb, userRec, getGroup, downloadMediaMessage, deliverMedia, saveChoice, buildSearchCard, PLAYER_API, logger };
        let pluginHandled = false;
        for (const p of loadedPlugins) {
          if (typeof p.handle === "function" && await p.handle(pluginCtx)) { pluginHandled = true; break; }
        }
        if (pluginHandled) {
          if (!["channel", "join", "links", "owner", "repo", "promo", "menu", "start", "help", "testwelcome", "antidelete", "welcome", "goodbye", "antilink", "antibadword", "warn", "warns", "resetwarn"].includes(cmd)) {
            try { require("./lib/links").maybeSendChannelTip(sock, jid, trackSent, msg).catch(() => {}); } catch (_) {}
          }
          continue;
        }

        if (["menu", "dashboard", "start", "help"].includes(cmd)) {
          const q = getQueue(jid);
          return await reply(
            `🎧 *BLACKY MUSIC • COMMAND DASHBOARD*\n` +
            `User: *${pushName}* • Plays: *${userRec.downloads}* • Favs: *${userRec.favorites.length}* • Queue: *${q.items.length}*\n\n` +
            `🎵 *CHOOSE & DOWNLOAD:* .song, .video, .dl (search & pick 1–5 + MP3/MP4/Lyrics/FX)\n` +
            `⚡ *INSTANT DOWNLOAD:* .qsong <name>, .qvideo <name>, .multisong <s1, s2>\n` +
            `🎛️ *FX & SHAZAM:* .slowed, .bass, .nightcore, .8d, .vaporwave, .shazam\n` +
            `📻 *QUEUE:* .play, .queue, .skip, .shuffle, .loop, .stop, .autoplay\n` +
            `🔥 *DISCOVER:* .live, .charts, .albums, .podcasts, .lyrics, .like, .favorites, .history\n` +
            `⚙️ *TOOLS:* .myid, .ping, .stats, .welcome on/off, .antilink on/off` +
            (isPriv ? `\n👑 *ADMIN:* .broadcast, .addsudo, .delsudo, .ban, .unban, .maintenance, .restart` : "") +
            (playerLink ? `\n\n🌐 *Live Player:*\n${playerLink}` : "")
          );
        }

        if (cmd === "choose_link") {
          await sock.sendMessage(jid, { react: { text: "🎵", key: msg.key } }).catch(() => {});
          let label = arg;
          try { const f = await searchTracks(arg, 1); if (f[0]?.title) label = f[0].title; } catch (_) {}
          const sent = await reply(buildLinkCard(label));
          saveChoice(jid, numericUid, sent, { type: "link", target: arg, title: label });
          return;
        }

        if (["song", "video", "get", "dl", "mixtape"].includes(cmd)) {
          if (!arg) return await reply(`🎵 Usage: *.${cmd} <song, mixtape name, or link>*`);
          const defaultMode = cmd === "video" ? "video" : "audio";
          await sock.sendMessage(jid, { react: { text: cmd === "video" ? "🎬" : "🎵", key: msg.key } }).catch(() => {});
          if (/^https?:\/\//i.test(arg)) {
            const sent = await reply(buildLinkCard(arg));
            saveChoice(jid, numericUid, sent, { type: "link", target: arg, title: arg });
            return;
          }
          try {
            const results = await searchTracks(arg, 5);
            if (!results.length) return await reply(`❌ No results found for *${arg}*.`);
            userRec.lastSearch = results; saveDb();
            const sent = await reply(buildSearchCard(arg, results, defaultMode));
            saveChoice(jid, numericUid, sent, { type: "search", items: results, defaultMode });
          } catch (e) { await reply(`❌ Search failed: _${e.message.slice(0, 140)}_`); }
          return;
        }

        if (cmd === "qsong" || cmd === "qvideo") {
          if (!arg) return await reply(`⚡ Usage: *.${cmd} <song or mixtape name>*`);
          await deliverMedia(jid, msg, arg, { mode: cmd === "qvideo" ? "video" : "audio" }).catch(() => {});
          return;
        }

        if (cmd === "myid" || cmd === "id") return await reply(`🪪 *${pushName}*\n• ID: *${numericUid}*\n• Plays: *${userRec.downloads}*\n• Favorites: *${userRec.favorites.length}*` + (playerLink ? `\n• Player: ${playerLink}` : ""));
        if (cmd === "ping" || cmd === "speedtest") {
          const t0 = Date.now(); let api = "Offline";
          try { await axios.get(`${PLAYER_API}/api/live`, { headers: playerApiHeaders(), timeout: 3000 }); api = "Online"; } catch (_) {}
          const px = getProxyStatus();
          return await reply(`⚡ *BLACKYWHATSAPP STATUS*\n• Live Player API: *${api}* (${Date.now() - t0} ms)\n• WARP Proxy: *${px.warp}*\n• PO-Token Server: *${px.bgutil}*`);
        }
        if (["stats", "gstats", "songstats"].includes(cmd)) {
          const top = Object.values(db.topTracks || {}).sort((a, b) => b.count - a.count).slice(0, 5).map((t, i) => `${i + 1}. ${t.title} (${t.count}x)`).join("\n");
          return await reply(`📊 *GLOBAL STATS*\n• Users: *${Object.keys(db.users).length}* • Groups: *${Object.keys(db.groups).length}* • Downloads: *${db.totalDownloads || 0}*` + (top ? `\n\n🏆 *Top Tracks:*\n${top}` : ""));
        }
        if (cmd === "live" || cmd === "player") {
          let line = "";
          try { const r = await axios.get(`${PLAYER_API}/api/live`, { headers: playerApiHeaders(), timeout: 4000 }); const now = r.data?.track?.title || r.data?.title; if (now) line = `\n🎶 *On Air:* ${cleanTitle(now)}`; } catch (_) {}
          return await reply(`🎧 *BLACKY MUSIC — LIVE PLAYER*\nSynced lyrics, cover art & 21s Auto-Mix.${line}` + (playerLink ? `\n\n👉 *Launch:*\n${playerLink}` : ""));
        }
        if (cmd === "multisong" || cmd === "batch") {
          const list = arg.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 5);
          if (!list.length) return await reply("🎶 Usage: *.multisong song 1, song 2, song 3*");
          for (const item of list) { await deliverMedia(jid, msg, item, { mode: "audio" }).catch(() => {}); }
          return;
        }
        if (cmd === "fx" || cmd === "effects" || FX_FILTERS[cmd]) {
          let fxName = cmd === "fx" || cmd === "effects" ? (arg.split(/\s+/)[0] || "").toLowerCase() : cmd;
          let songQuery = cmd === "fx" || cmd === "effects" ? arg.split(/\s+/).slice(1).join(" ").trim() : arg;
          if (!FX_FILTERS[fxName] || !songQuery) return await reply("🎛️ Usage: *.slowed <song>*, *.bass <song>*, *.nightcore <song>*, *.8d <song>*, or *.vaporwave <song>*");
          await deliverMedia(jid, msg, songQuery, { mode: "audio", fx: fxName }).catch(() => {});
          return;
        }
        if (["shazam", "identify", "findsong"].includes(cmd)) {
          const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
          const target = quoted ? { message: quoted, key: msg.key } : (msg.message?.audioMessage || msg.message?.videoMessage ? msg : null);
          if (!target?.message?.audioMessage && !target?.message?.videoMessage && !target?.message?.documentMessage) return await reply("🎙️ Reply *.shazam* to any voice note, audio, or video clip!");
          try {
            const buf = await downloadMediaMessage(target, "buffer", {}, { logger, reuploadRequest: sock.updateMediaMessage });
            const hit = await identifyAudioBuffer(buf, target.message?.videoMessage ? "mp4" : "ogg");
            if (!hit?.title) return await reply("❌ Could not recognize that audio clip.");
            const full = hit.artist ? `${hit.artist} - ${hit.title}` : hit.title;
            await deliverMedia(jid, msg, full, { mode: "audio" }).catch(() => {});
          } catch (e) { await reply(`❌ Shazam error: _${e.message.slice(0, 120)}_`); }
          return;
        }
        if (cmd === "play" || cmd === "addqueue") {
          if (arg) await sock.sendMessage(jid, { react: { text: "🎵", key: msg.key } }).catch(() => {});
          if (!arg) return await reply("▶️ Usage: *.play <song>*");
          const q = getQueue(jid);
          if (!q.nowPlaying) { q.nowPlaying = arg; try { const m = await deliverMedia(jid, msg, arg, { mode: "audio" }); if (q.loop) q.items.push(m.title); } catch (_) {} finally { q.nowPlaying = null; } }
          else { q.items.push(arg); await reply(`➕ Queued (#${q.items.length}): *${arg}*`); }
          return;
        }
        if (cmd === "queue" || cmd === "playlist") {
          const q = getQueue(jid);
          if (!q.items.length && !q.nowPlaying) return await reply("📭 Queue is empty.");
          return await reply(`🎶 *QUEUE* (Loop: ${q.loop ? "ON" : "OFF"})\n` + (q.nowPlaying ? `▶️ *Now:* ${q.nowPlaying}\n` : "") + q.items.map((t, i) => `${i + 1}. ${t}`).join("\n"));
        }
        if (cmd === "skip" || cmd === "next") {
          const q = getQueue(jid); if (!q.items.length) return await reply("⏭️ Queue is empty.");
          const nxt = q.items.shift(); if (q.loop) q.items.push(nxt);
          await deliverMedia(jid, msg, nxt, { mode: "audio" }).catch(() => {});
          return;
        }
        if (cmd === "shuffle") { const q = getQueue(jid); for (let i = q.items.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [q.items[i], q.items[j]] = [q.items[j], q.items[i]]; } return await reply(`🔀 Shuffled *${q.items.length}* tracks.`); }
        if (cmd === "loop") { const q = getQueue(jid); q.loop = !q.loop; return await reply(`🔁 Loop: *${q.loop ? "ON" : "OFF"}*`); }
        if (cmd === "stop" || cmd === "clearqueue") { chatQueues.delete(jid); return await reply("⏹️ Queue cleared."); }
        if (cmd === "autoplay") { if (!isGroup) return await reply("📻 Group feature only."); const g = getGroup(jid); g.autoplay = !g.autoplay; saveDb(); return await reply(`📻 Group Auto-Mix: *${g.autoplay ? "ON" : "OFF"}*`); }
        if (["like", "fav", "favorite"].includes(cmd)) { const t = arg || userRec.lastTrack?.title; if (!t) return await reply("❤️ Usage: *.like <song>*"); if (!userRec.favorites.includes(t)) { userRec.favorites.unshift(t); saveDb(); } return await reply(`❤️ Saved *${t}* to Favorites.`); }
        if (["favorites", "favs", "saved"].includes(cmd)) return await reply(userRec.favorites.length ? `❤️ *FAVORITES*\n\n${userRec.favorites.map((t, i) => `${i + 1}. ${t}`).join("\n")}` : "💔 No favorites yet.");
        if (cmd === "history" || cmd === "recent") return await reply(userRec.history.length ? `🕒 *RECENT TRACKS*\n\n${userRec.history.map((t, i) => `${i + 1}. ${t.title}`).join("\n")}` : "🕒 No history yet.");
        if (["charts", "trending", "topcharts", "toptracks"].includes(cmd)) {
          try { const r = await axios.get(`${PLAYER_API}/api/charts/global`, { headers: playerApiHeaders(), timeout: 6000 }); const items = (r.data?.tracks || r.data?.results || r.data || []).slice(0, 10); return await reply(items.length ? `🔥 *TOP CHARTS*\n\n${items.map((t, i) => `${i + 1}. *${cleanTitle(t.title)}*`).join("\n")}` : "⚠️ Charts unavailable."); } catch (_) { return await reply("⚠️ Could not load charts."); }
        }
        if (cmd === "albums" || cmd === "podcasts") {
          try { const r = await axios.get(`${PLAYER_API}/api/${cmd}`, { headers: playerApiHeaders(), timeout: 6000 }); const items = (r.data?.albums || r.data?.podcasts || r.data?.items || r.data || []).slice(0, 10); return await reply(items.length ? `💿 *${cmd.toUpperCase()}*\n\n${items.map((x, i) => `${i + 1}. *${cleanTitle(x.title || x.name)}*`).join("\n")}` : `⚠️ No ${cmd} available.`); } catch (_) { return await reply(`⚠️ Could not load ${cmd}.`); }
        }
        if (cmd === "lyrics") {
          const q = arg || userRec.lastTrack?.title; if (!q) return await reply("🎤 Usage: *.lyrics <song>*");
          try { const r = await axios.get(`${PLAYER_API}/api/lyrics`, { params: { title: q, q }, headers: playerApiHeaders(), timeout: 8000 }); const raw = r.data?.plain || r.data?.lyrics || ""; return await reply(raw ? `🎤 *LYRICS: ${q.toUpperCase()}*\n\n${raw.replace(/\[\d{2}:\d{2}(?:\.\d+)?\]\s*/g, "").trim().slice(0, 3500)}` : `❌ No lyrics found for *${q}*.`); } catch (_) { return await reply(`❌ Could not fetch lyrics for *${q}*.`); }
        }
        if (cmd === "welcome" || cmd === "antilink") { if (!isGroup) return await reply("⚠️ Group setting only."); const v = arg.toLowerCase(); if (v !== "on" && v !== "off") return await reply(`⚙️ Usage: *.${cmd} on* or *.${cmd} off*`); getGroup(jid)[cmd] = v === "on"; saveDb(); return await reply(`✅ Group *${cmd}* set to *${v.toUpperCase()}*.`); }
        if (isPriv) {
          if (cmd === "addsudo") { const n = arg.replace(/\D/g, ""); if (n && !db.sudoers.includes(n)) db.sudoers.push(n); saveDb(); return await reply(`👑 Added *${n}* to Sudoers.`); }
          if (cmd === "delsudo") { const n = arg.replace(/\D/g, ""); db.sudoers = db.sudoers.filter((s) => s !== n); saveDb(); return await reply(`🗑️ Removed *${n}*.`); }
          if (cmd === "ban" || cmd === "gban") { const n = arg.replace(/\D/g, "").slice(-12); if (n && !db.bannedUsers.includes(n)) db.bannedUsers.push(n); saveDb(); return await reply(`🚫 Banned *${n}*.`); }
          if (cmd === "unban") { const n = arg.replace(/\D/g, "").slice(-12); db.bannedUsers = db.bannedUsers.filter((u) => u !== n); saveDb(); return await reply(`✅ Unbanned *${n}*.`); }
          if (cmd === "maintenance") { db.maintenance = !db.maintenance; saveDb(); return await reply(`🛠️ Maintenance: *${db.maintenance ? "ON" : "OFF"}*`); }
          if (cmd === "broadcast" || cmd === "bcast") { if (!arg) return await reply("📢 Usage: *.broadcast <message>*"); const targets = new Set([...Object.keys(db.groups), ...Object.keys(db.users).map((u) => `${u}@s.whatsapp.net`)]); let sent = 0; for (const t of targets) { try { trackSent(await sock.sendMessage(t, { text: `📢 *BLACKY MUSIC*\n\n${arg}` })); sent++; await new Promise((r) => setTimeout(r, 400)); } catch (_) {} } return await reply(`✅ Sent to *${sent}* chats.`); }
          if (cmd === "restart") { await reply("🔄 Restarting..."); process.exit(0); }
        }
      } catch (e) { console.error("Handler error:", e.message); }
    }
  });
}

startBot();
