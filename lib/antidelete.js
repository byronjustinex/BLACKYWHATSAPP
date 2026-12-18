const { getCfg, getAntiDeleteTargetInfo } = require("./config_store");

const MAX_CACHE = 250;
const TTL_MS = 3 * 60 * 60 * 1000;
const MAX_MEDIA_BYTES = 8 * 1024 * 1024;
const STALE_CACHE_MS = 5 * 60 * 1000;

const cache = new Map();
const handledRevokes = new Set();
const contactNames = new Map();
const lidToPhone = new Map();

const norm = (j) => String(j || "").replace(/:\d+@/, "@");
const digitsOf = (j) => String(j || "").replace(/@.*/, "").replace(/:\d+$/, "").replace(/\D/g, "");
const isPhoneJid = (j) => /@(s\.whatsapp\.net|c\.us)$/i.test(String(j || ""));
const isLidJid = (j) => /@lid$/i.test(String(j || ""));

function getTz() {
  const envTz = (process.env.BOT_TZ || "").trim();
  if (envTz) return envTz;
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch (_) { return "UTC"; }
}

function fmtTime(ms) {
  const opts = { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZoneName: "short" };
  try {
    return new Intl.DateTimeFormat("en-GB", { ...opts, timeZone: getTz() }).format(new Date(ms));
  } catch (_) {
    return new Intl.DateTimeFormat("en-GB", { ...opts, timeZone: "UTC" }).format(new Date(ms));
  }
}

function dedupeKey(j) {
  const n = norm(j);
  return (isPhoneJid(n) ? digitsOf(n) : lidToPhone.get(n)) || n;
}

function getChatSubs(cfg, chatJid) {
  if (!cfg.antiDeleteAllowUsers) return [];
  return cfg.antiDeleteSubs?.[norm(chatJid)] || [];
}

function shouldWatchChat(cfg, chatJid) {
  return Boolean(cfg.antiDelete || getChatSubs(cfg, chatJid).length > 0);
}

function rememberName(jid, name) {
  const n = norm(jid);
  const label = String(name || "").trim();
  if (!n || !label || /^\d+$/.test(label)) return;
  contactNames.set(n, label);
}

function rememberLid(lid, phone) {
  const l = norm(lid);
  const p = isPhoneJid(phone) ? digitsOf(phone) : String(phone || "").replace(/\D/g, "");
  if (isLidJid(l) && p.length >= 7 && p.length <= 15) lidToPhone.set(l, p);
}

function cacheContacts(contacts = []) {
  if (!Array.isArray(contacts)) return;
  for (const c of contacts) {
    if (!c) continue;
    const label = c.name || c.verifiedName || c.notify || "";
    if (c.id) rememberName(c.id, label);
    if (c.lid) rememberName(c.lid, label);
    if (c.phoneNumber) rememberName(`${digitsOf(c.phoneNumber)}@s.whatsapp.net`, label);
    if (c.lid && c.id && isPhoneJid(c.id)) rememberLid(c.lid, c.id);
    if (c.lid && c.phoneNumber) rememberLid(c.lid, c.phoneNumber);
    if (c.id && isLidJid(c.id) && c.phoneNumber) rememberLid(c.id, c.phoneNumber);
  }
}

function unwrap(m) {
  let cur = m;
  for (let i = 0; i < 6 && cur; i++) {
    const next = cur.ephemeralMessage?.message || cur.viewOnceMessage?.message || cur.viewOnceMessageV2?.message || cur.viewOnceMessageV2Extension?.message || cur.documentWithCaptionMessage?.message;
    if (!next) break;
    cur = next;
  }
  return cur;
}

function prune() {
  const cutoff = Date.now() - TTL_MS;
  for (const [k, v] of cache) {
    if (v.ts < cutoff) cache.delete(k);
  }
  while (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value);
  while (handledRevokes.size > 400) handledRevokes.delete(handledRevokes.values().next().value);
}

const getCacheCount = () => { prune(); return cache.size; };
const lenOf = (m) => Number(m?.fileLength?.low ?? m?.fileLength ?? 0) || 0;
const msgTsMs = (msg) => {
  const raw = Number(msg?.messageTimestamp?.low ?? msg?.messageTimestamp ?? 0);
  return raw > 0 ? raw * 1000 : Date.now();
};

function extractMeta(inner) {
  if (!inner) return null;
  if (inner.imageMessage) return { type: "image", text: inner.imageMessage.caption || "", mime: inner.imageMessage.mimetype || "image/jpeg", len: lenOf(inner.imageMessage) };
  if (inner.videoMessage) return { type: "video", text: inner.videoMessage.caption || "", mime: inner.videoMessage.mimetype || "video/mp4", len: lenOf(inner.videoMessage) };
  if (inner.audioMessage) return { type: "audio", text: "", mime: inner.audioMessage.mimetype || "audio/ogg; codecs=opus", ptt: !!inner.audioMessage.ptt, len: lenOf(inner.audioMessage) };
  if (inner.stickerMessage) return { type: "sticker", text: "", mime: inner.stickerMessage.mimetype || "image/webp", len: lenOf(inner.stickerMessage) };
  if (inner.extendedTextMessage?.text) return { type: "text", text: inner.extendedTextMessage.text };
  if (typeof inner.conversation === "string" && inner.conversation.trim()) return { type: "text", text: inner.conversation };
  return null;
}

function learnFromGroupMeta(groupMeta) {
  for (const p of groupMeta?.participants || []) {
    const label = p.name || p.notify || "";
    if (p.id) rememberName(p.id, label);
    if (p.lid) rememberName(p.lid, label);
    if (p.lid && p.phoneNumber) rememberLid(p.lid, p.phoneNumber);
    if (p.lid && p.id && isPhoneJid(p.id)) rememberLid(p.lid, p.id);
    if (p.id && isLidJid(p.id) && p.phoneNumber) rememberLid(p.id, p.phoneNumber);
  }
}

function formatPerson(rawJid, { altJid = "", fallbackName = "", phoneHint = "" } = {}) {
  const n = norm(rawJid);
  const alt = norm(altJid);
  if (isLidJid(n) && isPhoneJid(alt)) rememberLid(n, alt);
  if (isPhoneJid(n) && isLidJid(alt)) rememberLid(alt, n);

  const phone = phoneHint
    || (isPhoneJid(n) ? digitsOf(n) : "")
    || (isPhoneJid(alt) ? digitsOf(alt) : "")
    || lidToPhone.get(n)
    || lidToPhone.get(alt)
    || "";

  const name = fallbackName
    || contactNames.get(n)
    || (alt ? contactNames.get(alt) : "")
    || (phone ? contactNames.get(`${phone}@s.whatsapp.net`) : "")
    || "";

  if (name && phone) return { label: `${name} (+${phone})`, phone };
  if (name) return { label: name, phone: "" };
  if (phone) return { label: `+${phone}`, phone };
  return { label: isLidJid(n) ? "Unknown contact" : (digitsOf(n) ? `+${digitsOf(n)}` : "Unknown"), phone: "" };
}

async function forwardDeleted(sock, entry, targetId, trackSent, revokerJid = "") {
  const cfg = getCfg();
  const recipients = [];
  const seen = new Set();

  if (cfg.antiDelete) {
    const target = getAntiDeleteTargetInfo(sock);
    if (target.jid) {
      const k = dedupeKey(target.jid);
      if (!seen.has(k)) { seen.add(k); recipients.push({ jid: target.jid, role: target.source }); }
    }
  }
  for (const subJid of getChatSubs(cfg, entry.jid)) {
    const k = dedupeKey(subJid);
    if (!seen.has(k)) { seen.add(k); recipients.push({ jid: subJid, role: "User subscription" }); }
  }

  if (!recipients.length) {
    cache.delete(targetId);
    return;
  }

  let groupMeta = null;
  let whereLabel = "Private DM";
  if (entry.isGroup) {
    try {
      groupMeta = await sock.groupMetadata(entry.jid);
      learnFromGroupMeta(groupMeta);
    } catch (_) {}
    whereLabel = `Group: ${groupMeta?.subject || "Unknown Group"}`;
  } else {
    const peer = formatPerson(entry.jid, { altJid: entry.chatAltJid });
    whereLabel = `DM with ${peer.label}`;
  }

  const selfId = norm(sock?.user?.id || "");
  const selfLid = norm(sock?.user?.lid || "");
  const selfPhone = digitsOf(selfId);
  const sender = entry.fromMe
    ? { label: `${sock?.user?.name || "You"}${selfPhone ? ` (+${selfPhone})` : ""}`, phone: selfPhone }
    : formatPerson(entry.rawSenderJid, { altJid: entry.senderAltJid, fallbackName: entry.pushName });

  let deletedByLine = "";
  if (revokerJid) {
    const revNorm = norm(revokerJid);
    const revIsSelf = Boolean((selfId && revNorm === selfId) || (selfLid && revNorm === selfLid));
    const rev = revIsSelf
      ? { label: `${sock?.user?.name || "You"}${selfPhone ? ` (+${selfPhone})` : ""}`, phone: selfPhone }
      : formatPerson(revokerJid);
    const sameSender = (entry.fromMe && revIsSelf)
      || (rev.phone && sender.phone && rev.phone === sender.phone)
      || revNorm === norm(entry.rawSenderJid)
      || dedupeKey(revNorm) === dedupeKey(entry.rawSenderJid);
    if (!sameSender) deletedByLine = `\n> *Deleted by:* ${rev.label}`;
  }

  const header = [
    `🗑️ *DELETED ${entry.type.toUpperCase()}*`,
    `> *From:* ${sender.label}`,
    `> *Where:* ${whereLabel}`,
    `> *Sent:* ${fmtTime(entry.ts)} · *Deleted:* ${fmtTime(Date.now())}${deletedByLine}`,
  ].join("\n");

  for (const r of recipients) {
    try {
      const send = async (payload) => {
        const res = await sock.sendMessage(r.jid, payload);
        if (res && typeof trackSent === "function") trackSent(res);
      };
      console.log(`[antidelete] fwd ${entry.type} (${targetId}) from="${sender.label}" where="${whereLabel}" -> ${r.jid} (${r.role})`);
      if (entry.type === "text") {
        await send({ text: `${header}\n\n${entry.text.slice(0, 3500)}` });
      } else if (entry.buf && entry.type === "image") {
        await send({ image: entry.buf, caption: [header, entry.text].filter(Boolean).join("\n\n") });
      } else if (entry.buf && entry.type === "video") {
        await send({ video: entry.buf, mimetype: entry.mime, caption: [header, entry.text].filter(Boolean).join("\n\n") });
      } else if (entry.buf && entry.type === "audio") {
        await send({ text: header });
        await send({ audio: entry.buf, mimetype: entry.mime, ptt: !!entry.ptt });
      } else if (entry.buf && entry.type === "sticker") {
        await send({ text: header });
        await send({ sticker: entry.buf });
      } else {
        await send({ text: `${header}\n\n_(Deleted ${entry.type}${entry.text ? `: ${entry.text}` : ""} — media was too large or unavailable)_` });
      }
    } catch (e) {
      console.error(`[antidelete] send err to ${r.jid}:`, e.message);
    }
  }
  cache.delete(targetId);
}

function handleAntiDeleteMsg(sock, msg, downloadMediaMessage, logger, trackSent) {
  try {
    const jid = msg?.key?.remoteJid || "";
    const isGroup = jid.endsWith("@g.us");
    const rawSenderJid = norm(isGroup ? (msg.key.participant || jid) : jid);
    const senderAltJid = norm(isGroup ? (msg.key.participantAlt || "") : (msg.key.remoteJidAlt || ""));
    const chatAltJid = norm(msg.key.remoteJidAlt || "");

    if (isLidJid(rawSenderJid) && isPhoneJid(senderAltJid)) rememberLid(rawSenderJid, senderAltJid);
    if (isLidJid(jid) && isPhoneJid(chatAltJid)) rememberLid(jid, chatAltJid);
    if (!msg.key.fromMe && msg.pushName) {
      rememberName(rawSenderJid, msg.pushName);
      if (senderAltJid) rememberName(senderAltJid, msg.pushName);
    }

    const inner = unwrap(msg.message);
    if (!inner) return false;

    const cfg = getCfg();
    const proto = inner.protocolMessage;
    const isRevoke = proto && (proto.type === 0 || proto.type === "REVOKE") && proto.key?.id;
    if (isRevoke) {
      if (!shouldWatchChat(cfg, jid)) return true;
      const targetId = proto.key.id;
      if (handledRevokes.has(targetId)) return true;
      handledRevokes.add(targetId);
      const entry = cache.get(targetId);
      const revokerJid = msg.key.fromMe ? (sock?.user?.id || "") : (senderAltJid || rawSenderJid);
      if (entry) {
        forwardDeleted(sock, entry, targetId, trackSent, revokerJid).catch((e) => console.error("[antidelete] forward err:", e.message));
      }
      return true;
    }

    if (!shouldWatchChat(cfg, jid)) return false;
    if (jid === "status@broadcast") return false;
    if (Date.now() - msgTsMs(msg) > STALE_CACHE_MS) return false;

    const meta = extractMeta(inner);
    if (!meta) return false;
    if (meta.type === "text" && /^🗑️ \*(?:ANTI-DELETE|DELETED )/.test(meta.text)) return false;

    const entry = {
      id: msg.key.id, jid, isGroup,
      fromMe: Boolean(msg.key.fromMe),
      rawSenderJid, senderAltJid, chatAltJid,
      pushName: !msg.key.fromMe ? (msg.pushName || "") : "",
      type: meta.type, text: meta.text || "", mime: meta.mime || "", ptt: !!meta.ptt,
      buf: null, ts: msgTsMs(msg),
    };
    cache.set(msg.key.id, entry);
    prune();

    if (meta.type !== "text" && typeof downloadMediaMessage === "function" && meta.len <= MAX_MEDIA_BYTES) {
      downloadMediaMessage({ key: msg.key, message: inner }, "buffer", {}, { logger, reuploadRequest: sock.updateMediaMessage })
        .then((b) => { if (b && b.length <= MAX_MEDIA_BYTES && cache.has(entry.id)) entry.buf = b; })
        .catch((e) => console.warn("[antidelete] media cache err:", e.message));
    }
    return false;
  } catch (e) {
    console.error("[antidelete] msg err:", e.message);
    return false;
  }
}

function handleAntiDeleteUpdate(sock, updates, trackSent) {
  try {
    const cfg = getCfg();
    if (!Array.isArray(updates)) return;
    for (const u of updates) {
      const targetId = u?.key?.id;
      if (!targetId) continue;
      if (u.update?.messageStubType === 1 || u.update?.message === null) {
        if (handledRevokes.has(targetId)) continue;
        const entry = cache.get(targetId);
        if (!entry || !shouldWatchChat(cfg, entry.jid)) continue;
        handledRevokes.add(targetId);
        forwardDeleted(sock, entry, targetId, trackSent, "").catch((e) => console.error("[antidelete] update fwd err:", e.message));
      }
    }
  } catch (e) {
    console.error("[antidelete] update err:", e.message);
  }
}

module.exports = { handleAntiDeleteMsg, handleAntiDeleteUpdate, cacheContacts, getCacheCount };
