const fs = require("fs");
const path = require("path");

const CFG_FILE = path.join(__dirname, "..", "status_config.json");
const DEFAULT_CFG = { autoView: false, autoLike: false, likeEmoji: "❤️", ownerJid: "" };
const MAX_CACHE = 60;
const TTL_MS = 24 * 60 * 60 * 1000;
const cache = [];
const seenIds = new Set();

function unwrap(m) {
  let cur = m;
  for (let i = 0; i < 6 && cur; i++) {
    const next = cur.ephemeralMessage?.message || cur.viewOnceMessage?.message || cur.viewOnceMessageV2?.message || cur.viewOnceMessageV2Extension?.message || cur.documentWithCaptionMessage?.message;
    if (!next) break;
    cur = next;
  }
  return cur;
}

function getCfg() {
  try {
    const raw = fs.existsSync(CFG_FILE) ? JSON.parse(fs.readFileSync(CFG_FILE, "utf8")) : {};
    return {
      autoView: raw.autoView === true,
      autoLike: raw.autoLike === true,
      likeEmoji: typeof raw.likeEmoji === "string" && raw.likeEmoji.trim() ? raw.likeEmoji.trim() : "❤️",
      ownerJid: typeof raw.ownerJid === "string" ? raw.ownerJid : "",
    };
  } catch (_) { return { ...DEFAULT_CFG }; }
}

function setCfg(patch) {
  const next = { ...getCfg(), ...patch };
  next.autoView = next.autoView === true;
  next.autoLike = next.autoLike === true;
  fs.writeFileSync(CFG_FILE, JSON.stringify(next, null, 2) + "\n", "utf8");
  return next;
}

function extractStatus(inner) {
  if (!inner || inner.protocolMessage) return null;
  if (inner.imageMessage) return { type: "image", text: inner.imageMessage.caption || "" };
  if (inner.videoMessage) return { type: "video", text: inner.videoMessage.caption || "" };
  if (inner.audioMessage) return { type: "audio", text: "" };
  if (inner.extendedTextMessage?.text) return { type: "text", text: inner.extendedTextMessage.text };
  if (typeof inner.conversation === "string" && inner.conversation.trim()) return { type: "text", text: inner.conversation };
  return null;
}

function prune() {
  const cutoff = Date.now() - TTL_MS;
  while (cache.length && (cache[0].ts < cutoff || cache.length > MAX_CACHE)) {
    const rm = cache.shift();
    seenIds.delete(rm.id);
  }
}

function listStatuses(limit = 20) {
  prune();
  return cache.slice().reverse().slice(0, limit);
}

function handleIncomingStatus(sock, msg) {
  try {
    if (!msg?.key || msg.key.remoteJid !== "status@broadcast" || msg.key.fromMe) return;
    const id = msg.key.id, participant = msg.key.participant;
    if (!id || !participant) return;
    const inner = unwrap(msg.message);
    const meta = extractStatus(inner);
    if (!meta) return;

    if (!seenIds.has(id)) {
      seenIds.add(id);
      const digits = participant.replace(/\D/g, "");
      cache.push({
        id, key: msg.key, msg: { key: msg.key, message: inner },
        participant, digits, name: msg.pushName || digits.slice(-10) || "Contact",
        type: meta.type, text: meta.text.trim(), ts: Date.now(),
      });
      prune();
    }

    const cfg = getCfg();
    if (!cfg.autoView && !cfg.autoLike) return;

    const delayMs = 2200 + Math.floor(Math.random() * 3300);
    setTimeout(async () => {
      try {
        const live = getCfg();
        if (live.autoView) {
          await sock.readMessages([msg.key]).catch((e) => console.error("Status view err:", e.message));
        }
        if (live.autoLike) {
          if (live.autoView) await new Promise((r) => setTimeout(r, 1200 + Math.floor(Math.random() * 1300)));
          const authorJid = participant.replace(/:\d+@/, "@");
          await sock.sendMessage(
            "status@broadcast",
            { react: { key: msg.key, text: live.likeEmoji || "❤️" } },
            { statusJidList: [authorJid] }
          );
        }
      } catch (e) { console.error("Status action err:", e.message); }
    }, delayMs);
  } catch (e) { console.error("Status cache err:", e.message); }
}

module.exports = { unwrap, getCfg, setCfg, extractStatus, listStatuses, handleIncomingStatus };
