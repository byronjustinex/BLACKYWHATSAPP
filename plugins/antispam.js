const fs = require("fs");
const path = require("path");
const ui = require("../lib/ui");

const CMDS = ["antispam"];
const CFG_FILE = path.join(__dirname, "..", "data", "antispam.json");
const FLOOD_WINDOW_MS = 6000;
const FLOOD_LIMIT = 5;
const DUP_WINDOW_MS = 15000;
const DUP_LIMIT = 3;

const recent = new Map(); // key: `${jid}:${sender}` -> { times: [], msgs: [{t, text}], lastWarn: 0 }

function loadCfg() {
  try { return JSON.parse(fs.readFileSync(CFG_FILE, "utf8")); } catch { return {}; }
}
function saveCfg(cfg) {
  try {
    fs.mkdirSync(path.dirname(CFG_FILE), { recursive: true });
    fs.writeFileSync(CFG_FILE, JSON.stringify(cfg, null, 2));
  } catch {}
}

async function isAdmin(sock, jid, sender) {
  try {
    const meta = await sock.groupMetadata(jid);
    const p = (meta.participants || []).find((x) => x.id === sender || x.id.split(":")[0] === sender.split(":")[0]);
    return Boolean(p && (p.admin === "admin" || p.admin === "superadmin"));
  } catch { return false; }
}

async function handle({ cmd, arg, jid, msg, reply, sock }) {
  if (!CMDS.includes(cmd)) return false;
  if (!jid.endsWith("@g.us")) {
    await reply(ui.info("GROUP ONLY", "Use `.antispam on|off|status` inside a group chat."));
    return true;
  }
  const sender = (msg?.key?.participant || msg?.key?.remoteJid || "").split(":")[0];
  const sub = (arg || "").trim().toLowerCase();
  const cfg = loadCfg();

  if (!sub || sub === "status") {
    const on = Boolean(cfg[jid]);
    await reply(ui.card("🛡️ *ANTI-SPAM STATUS*", [
      { lines: [
        `Status: *${on ? "ON ✅" : "OFF ❌"}*`,
        `Flood limit: *${FLOOD_LIMIT} msgs* in *${FLOOD_WINDOW_MS / 1000}s*`,
        `Repeat limit: *${DUP_LIMIT} identical msgs* in *${DUP_WINDOW_MS / 1000}s*`,
        "",
        "Toggle: `.antispam on` or `.antispam off`",
      ] },
    ]));
    return true;
  }

  if (sub !== "on" && sub !== "off") {
    await reply(ui.info("USAGE", "Send `.antispam on`, `.antispam off`, or `.antispam status`."));
    return true;
  }

  if (!msg?.key?.fromMe && !(await isAdmin(sock, jid, sender))) {
    await reply(ui.info("ADMIN ONLY", "Only group admins can toggle Anti-Spam."));
    return true;
  }

  cfg[jid] = sub === "on";
  saveCfg(cfg);
  await reply(ui.ok("ANTI-SPAM", `Group Anti-Spam is now *${sub.toUpperCase()}*.`));
  return true;
}

async function checkSpam({ sock, msg, jid, text }) {
  if (!jid || !jid.endsWith("@g.us") || msg?.key?.fromMe) return false;
  const cfg = loadCfg();
  if (!cfg[jid]) return false;

  const sender = (msg?.key?.participant || "").split(":")[0];
  if (!sender) return false;
  if (await isAdmin(sock, jid, sender)) return false;

  const now = Date.now();
  const key = `${jid}:${sender}`;
  const rec = recent.get(key) || { times: [], msgs: [], lastWarn: 0 };

  rec.times = rec.times.filter((t) => now - t < FLOOD_WINDOW_MS);
  rec.times.push(now);

  const norm = (text || "").trim().toLowerCase();
  rec.msgs = rec.msgs.filter((m) => now - m.t < DUP_WINDOW_MS);
  if (norm) rec.msgs.push({ t: now, text: norm });

  const isFlood = rec.times.length >= FLOOD_LIMIT;
  const dupCount = norm ? rec.msgs.filter((m) => m.text === norm).length : 0;
  const isDup = dupCount >= DUP_LIMIT;

  recent.set(key, rec);
  if (!isFlood && !isDup) return false;

  // Delete offending message (works if bot is group admin)
  await sock.sendMessage(jid, { delete: msg.key }).catch(() => {});

  // Warn at most once every 10s to avoid bot spamming back
  if (now - rec.lastWarn > 10000) {
    rec.lastWarn = now;
    const reason = isDup ? "repeated messages" : "flooding the chat";
    await sock.sendMessage(jid, {
      text: `🛡️ @${sender.split("@")[0]}, please stop ${reason}. Your message was removed.`,
      mentions: [sender],
    }).catch(() => {});
  }
  return true;
}

module.exports = { handle, checkSpam };
