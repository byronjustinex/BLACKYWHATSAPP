const fs = require("fs");
const path = require("path");
const ui = require("../lib/ui");

const DATA_FILE = path.join(__dirname, "..", "data", "rose_data.json");
const CMDS = [
  "save", "get", "notes", "clear",
  "filter", "filters", "stopfilter",
  "warn", "warns", "resetwarn",
  "setrules", "rules",
  "addblock", "rmblock", "blocklist",
];
const MAX_WARNS = 3;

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
  if (!db[jid]) db[jid] = { notes: {}, filters: {}, warns: {}, rules: "", blocklist: [] };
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
function getTargetUser(msg) {
  const ctx = msg?.message?.extendedTextMessage?.contextInfo;
  if (ctx?.mentionedJid?.length) return ctx.mentionedJid[0];
  if (ctx?.participant) return ctx.participant;
  return null;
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

  // --- NOTES ---
  if (cmd === "save") {
    if (!adminOk) return (await reply(ui.info("ADMIN ONLY", "Only admins can save notes.")), true);
    const m = raw.match(/^(\S+)\s+([\s\S]+)$/);
    if (!m) return (await reply(ui.info("USAGE", "`.save <name> <text>`")), true);
    g.notes[m[1].toLowerCase()] = m[2].trim();
    saveDb(db);
    await reply(ui.ok("NOTE SAVED", `Saved *${m[1].toLowerCase()}*. Recall with \`.get ${m[1].toLowerCase()}\` or \`#${m[1].toLowerCase()}\`.`));
    return true;
  }
  if (cmd === "get") {
    const key = raw.toLowerCase();
    if (!key || !g.notes[key]) return (await reply(ui.info("NOT FOUND", `No note named *${key || "..."}*.`)), true);
    await reply(ui.card(`📝 *${key.toUpperCase()}*`, [{ lines: [g.notes[key]] }]));
    return true;
  }
  if (cmd === "notes") {
    const keys = Object.keys(g.notes);
    await reply(ui.card("📝 *GROUP NOTES*", [{ lines: keys.length ? keys.map((k) => `• \`#${k}\` / \`.get ${k}\``) : ["No notes saved yet."] }]));
    return true;
  }
  if (cmd === "clear") {
    if (!adminOk) return (await reply(ui.info("ADMIN ONLY", "Only admins can delete notes.")), true);
    const key = raw.toLowerCase();
    if (!g.notes[key]) return (await reply(ui.info("NOT FOUND", `No note named *${key}*.`)), true);
    delete g.notes[key];
    saveDb(db);
    await reply(ui.ok("DELETED", `Removed note *${key}*.`));
    return true;
  }

  // --- FILTERS ---
  if (cmd === "filter") {
    if (!adminOk) return (await reply(ui.info("ADMIN ONLY", "Only admins can add filters.")), true);
    const m = raw.match(/^(\S+)\s+([\s\S]+)$/);
    if (!m) return (await reply(ui.info("USAGE", "`.filter <keyword> <reply text>`")), true);
    g.filters[m[1].toLowerCase()] = m[2].trim();
    saveDb(db);
    await reply(ui.ok("FILTER ADDED", `Auto-reply set for *${m[1].toLowerCase()}*.`));
    return true;
  }
  if (cmd === "filters") {
    const keys = Object.keys(g.filters);
    await reply(ui.card("⚡ *AUTO FILTERS*", [{ lines: keys.length ? keys.map((k) => `• *${k}*`) : ["No active filters."] }]));
    return true;
  }
  if (cmd === "stopfilter") {
    if (!adminOk) return (await reply(ui.info("ADMIN ONLY", "Only admins can remove filters.")), true);
    const key = raw.toLowerCase();
    if (!g.filters[key]) return (await reply(ui.info("NOT FOUND", `No filter named *${key}*.`)), true);
    delete g.filters[key];
    saveDb(db);
    await reply(ui.ok("REMOVED", `Stopped filter *${key}*.`));
    return true;
  }

  // --- RULES ---
  if (cmd === "setrules") {
    if (!adminOk) return (await reply(ui.info("ADMIN ONLY", "Only admins can set group rules.")), true);
    if (!raw) return (await reply(ui.info("USAGE", "`.setrules <your rules text>`")), true);
    g.rules = raw;
    saveDb(db);
    await reply(ui.ok("RULES UPDATED", "Group rules saved. View with `.rules`."));
    return true;
  }
  if (cmd === "rules") {
    await reply(ui.card("📜 *GROUP RULES*", [{ lines: [g.rules || "No rules set yet. Admins can use `.setrules <text>`."] }]));
    return true;
  }

  // --- BLOCKLIST ---
  if (cmd === "addblock") {
    if (!adminOk) return (await reply(ui.info("ADMIN ONLY", "Only admins can manage the blocklist.")), true);
    const word = raw.toLowerCase();
    if (!word) return (await reply(ui.info("USAGE", "`.addblock <word>`")), true);
    if (!g.blocklist.includes(word)) g.blocklist.push(word);
    saveDb(db);
    await reply(ui.ok("BLOCKED", `Added *${word}* to the group blocklist.`));
    return true;
  }
  if (cmd === "rmblock") {
    if (!adminOk) return (await reply(ui.info("ADMIN ONLY", "Only admins can manage the blocklist.")), true);
    const word = raw.toLowerCase();
    g.blocklist = g.blocklist.filter((w) => w !== word);
    saveDb(db);
    await reply(ui.ok("UNBLOCKED", `Removed *${word}* from the blocklist.`));
    return true;
  }
  if (cmd === "blocklist") {
    await reply(ui.card("🚫 *BLOCKLIST*", [{ lines: g.blocklist.length ? g.blocklist.map((w) => `• *${w}*`) : ["Blocklist is empty."] }]));
    return true;
  }

  // --- WARNINGS ---
  if (cmd === "warn") {
    if (!adminOk) return (await reply(ui.info("ADMIN ONLY", "Only admins can warn members.")), true);
    const target = getTargetUser(msg);
    if (!target) return (await reply(ui.info("USAGE", "Reply to a user or tag them: `.warn @user [reason]`")), true);
    const uid = target.split(":")[0];
    const reason = raw.replace(/@\d+/g, "").trim() || "No reason given";
    g.warns[uid] = (g.warns[uid] || 0) + 1;
    const count = g.warns[uid];
    if (count >= MAX_WARNS) {
      delete g.warns[uid];
      saveDb(db);
      await sock.sendMessage(jid, {
        text: `🚫 @${uid.split("@")[0]} reached *${MAX_WARNS}/${MAX_WARNS}* warnings (${reason}) and is being removed!`,
        mentions: [uid],
      }).catch(() => {});
      await sock.groupParticipantsUpdate(jid, [uid], "remove").catch(() => {});
    } else {
      saveDb(db);
      await sock.sendMessage(jid, {
        text: `⚠️ @${uid.split("@")[0]} warned (*${count}/${MAX_WARNS}*)\nReason: _${reason}_`,
        mentions: [uid],
      }).catch(() => {});
    }
    return true;
  }
  if (cmd === "warns") {
    const target = getTargetUser(msg) || sender;
    const uid = target.split(":")[0];
    const count = g.warns[uid] || 0;
    await sock.sendMessage(jid, {
      text: `⚠️ @${uid.split("@")[0]} has *${count}/${MAX_WARNS}* warnings.`,
      mentions: [uid],
    }).catch(() => {});
    return true;
  }
  if (cmd === "resetwarn") {
    if (!adminOk) return (await reply(ui.info("ADMIN ONLY", "Only admins can reset warnings.")), true);
    const target = getTargetUser(msg);
    if (!target) return (await reply(ui.info("USAGE", "Reply to a user or tag them: `.resetwarn @user`")), true);
    const uid = target.split(":")[0];
    delete g.warns[uid];
    saveDb(db);
    await sock.sendMessage(jid, {
      text: `✅ Cleared all warnings for @${uid.split("@")[0]}.`,
      mentions: [uid],
    }).catch(() => {});
    return true;
  }
  return true;
}

async function onGroupMessage({ sock, msg, jid, text }) {
  if (!jid || !jid.endsWith("@g.us") || !text || msg?.key?.fromMe) return false;
  const db = loadDb();
  const g = db[jid];
  if (!g) return false;

  const low = text.trim().toLowerCase();
  const sender = (msg?.key?.participant || "").split(":")[0];

  // 1. Blocklist check (non-admins only)
  if (g.blocklist?.length && !(await isAdmin(sock, jid, sender))) {
    const hit = g.blocklist.find((w) => low.includes(w));
    if (hit) {
      await sock.sendMessage(jid, { delete: msg.key }).catch(() => {});
      return true;
    }
  }

  // 2. Quick #note recall (like Miss Rose!)
  if (low.startsWith("#")) {
    const key = low.slice(1).split(/\s+/)[0];
    if (g.notes?.[key]) {
      await sock.sendMessage(jid, { text: g.notes[key] }, { quoted: msg }).catch(() => {});
      return true;
    }
  }

  // 3. Auto-filters check
  if (g.filters) {
    for (const [kw, resp] of Object.entries(g.filters)) {
      if (low === kw || low.split(/\s+/).includes(kw)) {
        await sock.sendMessage(jid, { text: resp }, { quoted: msg }).catch(() => {});
        return true;
      }
    }
  }
  return false;
}

module.exports = { handle, onGroupMessage };
