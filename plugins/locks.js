const fs = require("fs");
const path = require("path");
const ui = require("../lib/ui");

const DATA_FILE = path.join(__dirname, "..", "data", "locks_data.json");
const CMDS = [
  "lock", "unlock", "locks",
  "setwelcome", "setgoodbye", "testwelcome", "testgoodbye",
  "report", "purge",
];
const LOCK_TYPES = ["links", "stickers", "media", "all"];

// In-memory rolling buffer of recent message keys per group for .purge
const msgHistory = new Map();
const MAX_HIST = 100;

function loadDb() {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, "utf8")); } catch { return {}; }
}
function saveDb(db) {
  try {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
  } catch {}
}
function getGrp(db, jid) {
  if (!db[jid]) db[jid] = { locks: [], welcome: "", goodbye: "" };
  return db[jid];
}
async function isAdmin(sock, jid, sender) {
  try {
    const meta = await sock.groupMetadata(jid);
    const base = (sender || "").split(":")[0];
    const p = (meta.participants || []).find((x) => x.id === sender || x.id.split(":")[0] === base);
    return Boolean(p && (p.admin === "admin" || p.admin === "superadmin"));
  } catch { return false; }
}
function recordMsgKey(jid, key) {
  if (!jid || !jid.endsWith("@g.us") || !key?.id) return;
  let arr = msgHistory.get(jid);
  if (!arr) { arr = []; msgHistory.set(jid, arr); }
  arr.push(key);
  if (arr.length > MAX_HIST) arr.shift();
}
function detectType(msg) {
  const m = msg?.message || {};
  const inner = m.ephemeralMessage?.message || m.viewOnceMessage?.message || m;
  if (inner.stickerMessage) return "stickers";
  if (inner.imageMessage || inner.videoMessage || inner.audioMessage || inner.documentMessage) return "media";
  return null;
}
function formatTpl(tpl, { userJid, groupName, count }) {
  return tpl
    .replace(/\{user\}/gi, `@${userJid.split("@")[0]}`)
    .replace(/\{group\}/gi, groupName)
    .replace(/\{count\}/gi, String(count));
}

async function handle({ cmd, arg, jid, msg, reply, sock }) {
  if (!CMDS.includes(cmd)) return false;
  if (!jid.endsWith("@g.us")) {
    await reply(ui.info("GROUP ONLY", `Use \`.${cmd}\` inside a group chat.`));
    return true;
  }

  const sender = (msg?.key?.participant || msg?.key?.remoteJid || "").split(":")[0];
  const adminOk = msg?.key?.fromMe || (await isAdmin(sock, jid, sender));
  const db = loadDb();
  const g = getGrp(db, jid);
  const raw = (arg || "").trim();
  const sub = raw.toLowerCase();

  // --- LOCKS ---
  if (cmd === "locks") {
    await reply(ui.card("🔒 *GROUP LOCKS*", [
      { lines: [g.locks.length ? g.locks.map((l) => `• *${l.toUpperCase()}*`).join("\n") : "No active locks.", "", "Use `.lock <links|stickers|media|all>` or `.unlock <type>`."] },
    ]));
    return true;
  }
  if (cmd === "lock" || cmd === "unlock") {
    if (!adminOk) return (await reply(ui.info("ADMIN ONLY", "Only admins can manage locks.")), true);
    if (!LOCK_TYPES.includes(sub)) {
      return (await reply(ui.info("USAGE", `\`.${cmd} <${LOCK_TYPES.join("|")}>\``)), true);
    }
    if (cmd === "lock") {
      if (!g.locks.includes(sub)) g.locks.push(sub);
      saveDb(db);
      await reply(ui.ok("LOCKED", `Group lock enabled for *${sub.toUpperCase()}*.`));
    } else {
      g.locks = g.locks.filter((l) => l !== sub);
      saveDb(db);
      await reply(ui.ok("UNLOCKED", `Removed lock for *${sub.toUpperCase()}*.`));
    }
    return true;
  }

  // --- CUSTOM WELCOME / GOODBYE ---
  if (cmd === "setwelcome" || cmd === "setgoodbye") {
    if (!adminOk) return (await reply(ui.info("ADMIN ONLY", "Only admins can set welcome/goodbye cards.")), true);
    const key = cmd === "setwelcome" ? "welcome" : "goodbye";
    if (!raw) return (await reply(ui.info("USAGE", `\`.${cmd} Welcome {user} to {group}! Member #{count}\``)), true);
    if (sub === "off" || sub === "clear") {
      g[key] = "";
      saveDb(db);
      return (await reply(ui.ok("CLEARED", `Custom *${key}* message removed.`)), true);
    }
    g[key] = raw;
    saveDb(db);
    await reply(ui.ok("SAVED", `Custom *${key}* message updated!\nPlaceholders: \`{user}\`, \`{group}\`, \`{count}\``));
    return true;
  }
  if (cmd === "testwelcome" || cmd === "testgoodbye") {
    const key = cmd === "testwelcome" ? "welcome" : "goodbye";
    const tpl = g[key] || (key === "welcome" ? "Welcome {user} to *{group}*! We now have *{count}* members." : "Goodbye {user} from *{group}*. Now *{count}* members left.");
    const meta = await sock.groupMetadata(jid);
    const text = formatTpl(tpl, { userJid: sender, groupName: meta.subject || "this group", count: meta.participants?.length || 0 });
    await sock.sendMessage(jid, { text, mentions: [sender] }, { quoted: msg });
    return true;
  }

  // --- REPORT TO ADMINS ---
  if (cmd === "report") {
    const meta = await sock.groupMetadata(jid);
    const admins = (meta.participants || []).filter((p) => p.admin === "admin" || p.admin === "superadmin").map((p) => p.id);
    if (!admins.length) return (await reply(ui.info("REPORT", "No admins found in this group.")), true);
    const ctx = msg?.message?.extendedTextMessage?.contextInfo;
    const reason = raw || "Rule violation reported";
    const tagLine = admins.map((id) => `@${id.split("@")[0]}`).join(" ");
    await sock.sendMessage(
      jid,
      {
        text: `🚨 *REPORT*\nReporter: @${sender.split("@")[0]}\nReason: _${reason}_\nAdmins: ${tagLine}`,
        mentions: [sender, ...admins],
        ...(ctx?.stanzaId ? { contextInfo: { stanzaId: ctx.stanzaId, participant: ctx.participant } } : {}),
      },
      { quoted: msg }
    );
    return true;
  }

  // --- PURGE ---
  if (cmd === "purge") {
    if (!adminOk) return (await reply(ui.info("ADMIN ONLY", "Only admins can purge messages.")), true);
    const ctx = msg?.message?.extendedTextMessage?.contextInfo;
    if (!ctx?.stanzaId) {
      return (await reply(ui.info("USAGE", "Reply to an older message with `.purge` to delete everything from that message down.")), true);
    }
    const arr = msgHistory.get(jid) || [];
    const idx = arr.findIndex((k) => k.id === ctx.stanzaId);
    if (idx === -1) {
      return (await reply(ui.info("PURGE", "That message is too old (not in my recent cache).")), true);
    }
    const toDelete = arr.splice(idx);
    let count = 0;
    for (const key of toDelete) {
      await sock.sendMessage(jid, { delete: key }).catch(() => {});
      count++;
    }
    await reply(ui.ok("PURGED", `Deleted *${count}* message${count === 1 ? "" : "s"}.`));
    return true;
  }

  return true;
}

async function onGroupMessage({ sock, msg, jid, text }) {
  if (!jid || !jid.endsWith("@g.us")) return false;
  // Record key for .purge (even admin messages, excluding bot itself if desired)
  recordMsgKey(jid, msg?.key);
  if (msg?.key?.fromMe) return false;

  const sender = (msg?.key?.participant || "").split(":")[0];
  const low = (text || "").trim().toLowerCase();

  // @admin shorthand trigger
  if (low === "@admin" || low.startsWith("@admin ")) {
    const reason = (text || "").trim().slice(6).trim() || "Needs admin attention";
    await handle({ cmd: "report", arg: reason, jid, msg, reply: (t) => sock.sendMessage(jid, { text: t }, { quoted: msg }), sock });
    return true;
  }

  const db = loadDb();
  const g = db[jid];
  if (!g || !g.locks?.length) return false;

  if (await isAdmin(sock, jid, sender)) return false;

  const lockedAll = g.locks.includes("all");
  const hasLink = /https?:\/\/|www\.|chat\.whatsapp\.com\/|t\.me\//i.test(text || "");
  const mType = detectType(msg);

  const violated =
    lockedAll ||
    (g.locks.includes("links") && hasLink) ||
    (g.locks.includes("stickers") && mType === "stickers") ||
    (g.locks.includes("media") && mType === "media");

  if (!violated) return false;

  await sock.sendMessage(jid, { delete: msg.key }).catch(() => {});
  return true;
}

async function onParticipantsUpdate(sock, update) {
  const { id: jid, participants, action } = update || {};
  if (!jid || !jid.endsWith("@g.us") || !participants?.length) return;
  if (action !== "add" && action !== "remove") return;
  const db = loadDb();
  const g = db[jid];
  const tpl = action === "add" ? g?.welcome : g?.goodbye;
  if (!tpl) return;
  try {
    const meta = await sock.groupMetadata(jid);
    for (const userJid of participants) {
      const text = formatTpl(tpl, { userJid, groupName: meta.subject || "this group", count: meta.participants?.length || 0 });
      await sock.sendMessage(jid, { text, mentions: [userJid] }).catch(() => {});
    }
  } catch {}
}

module.exports = { handle, onGroupMessage, onParticipantsUpdate };
