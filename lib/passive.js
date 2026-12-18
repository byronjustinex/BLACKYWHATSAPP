const { norm, loadOps, getGroupCfg, addWarn, resetWarns, getAfk, clearAfk } = require("./ops");
const ui = require("./ui");

const LINK_RE = /(?:https?:\/\/|www\.|chat\.whatsapp\.com\/|whatsapp\.com\/channel\/)\S+/i;
const afkCd = new Map();
const getDl = () => { try { return require("@whiskeysockets/baileys").downloadMediaMessage; } catch (_) { return require("baileys").downloadMediaMessage; } };
const dig = (j) => String(j || "").replace(/@.*/, "").replace(/\D/g, "");
const textOf = (m) => m?.conversation || m?.extendedTextMessage?.text || m?.imageMessage?.caption || m?.videoMessage?.caption || "";
const matchP = (p, u) => norm(p.id) === u || norm(p.lid) === u || (p.phoneNumber && dig(p.phoneNumber) === dig(u));

function extractVo(msg) {
  const m = msg?.message || {};
  const w = m.viewOnceMessageV2?.message || m.viewOnceMessageV2Extension?.message || m.viewOnceMessage?.message;
  const inner = w || m;
  for (const [k, type] of [["imageMessage", "image"], ["videoMessage", "video"], ["audioMessage", "audio"]]) {
    if (inner[k] && (w || inner[k].viewOnce)) return { type, media: inner[k], key: k };
  }
  return null;
}

async function onGroupEvent(sock, { id, participants, action }) {
  if (!id || !Array.isArray(participants)) return;
  const gc = getGroupCfg(id);
  if ((action === "add" && !gc.welcome) || (action === "remove" && !gc.goodbye)) return;
  let meta = null;
  try { meta = await sock.groupMetadata(id); } catch (_) {}
  const gName = meta?.subject || "this group";
  const count = meta?.participants?.length || 0;
  for (const p of participants) {
    const u = norm(typeof p === "string" ? p : p?.id || "");
    if (!u) continue;
    const tag = `@${dig(u) || u.replace(/@.*/, "")}`;
    const txt = action === "add"
      ? ui.card(`👋 *WELCOME*`, [{ lines: [`${tag} joined *${gName}*`, `Members: *${count}*`] }])
      : ui.card(`👋 *GOODBYE*`, [{ lines: [`${tag} left *${gName}*`, `Members: *${count}*`] }]);
    let pp = null;
    try { pp = await sock.profilePictureUrl(u, "image"); } catch (_) {}
    if (pp && action === "add") {
      await sock.sendMessage(id, { image: { url: pp }, caption: txt, mentions: [u] }).catch(() => sock.sendMessage(id, { text: txt, mentions: [u] }).catch(() => {}));
    } else {
      await sock.sendMessage(id, { text: txt, mentions: [u] }).catch(() => {});
    }
  }
}

async function onMessagePassive(sock, msg, { jid, sender, isPriv, text, isCmd, trackSent }) {
  const ops = loadOps();
  if (ops.autoRead && msg?.key && !msg.key.fromMe) sock.readMessages([msg.key]).catch(() => {});
  if (isCmd && !msg?.key?.fromMe) {
    if (ops.autoRecord) sock.sendPresenceUpdate("recording", jid).catch(() => {});
    else if (ops.autoTyping) sock.sendPresenceUpdate("composing", jid).catch(() => {});
  }
  if (ops.antiVo && jid !== "status@broadcast" && !msg?.key?.fromMe) {
    const vo = extractVo(msg);
    if (vo) {
      try {
        const dest = require("./config_store").getAntiDeleteTargetInfo(sock).jid || norm(sock.user?.id);
        const buf = await getDl()({ key: msg.key, message: { [vo.key]: vo.media } }, "buffer", {}, { reuploadRequest: sock.updateMediaMessage });
        const cap = `👁️ *VIEW-ONCE SAVED*\n> *From:* ${msg.pushName || dig(sender) || "Unknown"}\n> *Chat:* ${jid.endsWith("@g.us") ? "Group" : "DM"}${vo.media.caption ? `\n\n${vo.media.caption}` : ""}`;
        const payload = vo.type === "image" ? { image: buf, caption: cap } : vo.type === "video" ? { video: buf, caption: cap } : { audio: buf, mimetype: vo.media.mimetype || "audio/ogg; codecs=opus", ptt: !!vo.media.ptt };
        if (dest && buf) {
          if (vo.type === "audio") await sock.sendMessage(dest, { text: cap }).then(trackSent).catch(() => {});
          await sock.sendMessage(dest, payload).then(trackSent).catch(() => {});
        }
      } catch (e) { console.error("[antivo err]", e?.message || e); }
    }
  }
  if (msg?.key?.fromMe || jid === "status@broadcast") return false;
  const body = text || textOf(msg.message);
  if (sender && !/^\.?afk\b/i.test(body.trim()) && clearAfk(sender)) {
    sock.sendMessage(jid, { text: ui.ok("WELCOME BACK", `@${dig(sender)} is no longer AFK.`), mentions: [sender] }, { quoted: msg }).catch(() => {});
  }
  const mentioned = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
  const checkAfk = jid.endsWith("@g.us") ? mentioned : [norm(jid)];
  for (const t of checkAfk) {
    const info = getAfk(t);
    const ck = `${jid}:${norm(t)}`;
    if (info && Date.now() - (afkCd.get(ck) || 0) > 60000) {
      afkCd.set(ck, Date.now());
      const mins = Math.max(1, Math.floor((Date.now() - info.ts) / 60000));
      sock.sendMessage(jid, { text: ui.info("USER IS AFK", `@${dig(t)} — _${info.reason}_ (${mins}m ago)`), mentions: [norm(t)] }, { quoted: msg }).catch(() => {});
      break;
    }
  }
  if (jid.endsWith("@g.us") && !isPriv && body) {
    const gc = getGroupCfg(jid);
    const badLink = gc.antilink !== "off" && LINK_RE.test(body);
    const lower = body.toLowerCase();
    const badWord = gc.antibadword && gc.badwords.some((w) => w && lower.includes(w));
    if (badLink || badWord) {
      let meta = null;
      try { meta = await sock.groupMetadata(jid); } catch (_) {}
      const isAdm = (meta?.participants || []).some((p) => (p.admin === "admin" || p.admin === "superadmin") && matchP(p, sender));
      if (!isAdm) {
        const mode = badLink ? gc.antilink : "delete";
        const reason = badLink ? "Links are not allowed" : "Blocked word used";
        await sock.sendMessage(jid, { delete: msg.key }).catch(() => {});
        if (mode === "kick") {
          await sock.sendMessage(jid, { text: ui.err("REMOVED", `@${dig(sender)} — ${reason}.`), mentions: [sender] }).catch(() => {});
          await sock.groupParticipantsUpdate(jid, [sender], "remove").catch(() => {});
        } else if (mode === "warn" || badWord) {
          const n = addWarn(jid, sender);
          if (n >= 3) {
            resetWarns(jid, sender);
            await sock.sendMessage(jid, { text: ui.err("WARN LIMIT (3/3)", `Removed @${dig(sender)} — ${reason}.`), mentions: [sender] }).catch(() => {});
            await sock.groupParticipantsUpdate(jid, [sender], "remove").catch(() => {});
          } else {
            await sock.sendMessage(jid, { text: ui.info(`WARNING (${n}/3)`, `@${dig(sender)} — ${reason}.`), mentions: [sender] }).catch(() => {});
          }
        }
        return true;
      }
    }
  }
  return false;
}

module.exports = { onGroupEvent, onMessagePassive };
