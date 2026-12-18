const ui = require("../lib/ui");
const { norm, getGroupCfg, setGroupCfg, addWarn, getWarns, resetWarns } = require("../lib/ops");

const CMDS = ["welcome", "goodbye", "antilink", "antibadword", "warn", "warns", "resetwarn"];
const dig = (j) => String(j || "").replace(/@.*/, "").replace(/\D/g, "");
const matchP = (p, u) => norm(p.id) === u || norm(p.lid) === u || (p.phoneNumber && dig(p.phoneNumber) === dig(u));
const getTarget = (msg) => {
  const c = msg.message?.extendedTextMessage?.contextInfo;
  const t = c?.mentionedJid?.[0] || c?.participant || "";
  return t ? norm(t) : "";
};

async function handle({ cmd, arg, jid, isPriv, msg, reply, sock }) {
  if (!CMDS.includes(cmd)) return false;
  if (!jid.endsWith("@g.us")) { await reply(ui.info("GROUPS ONLY", "Use this command inside a WhatsApp group.")); return true; }
  let meta;
  try { meta = await sock.groupMetadata(jid); } catch (e) { await reply(ui.err("GROUP ERR", e.message)); return true; }

  const sender = norm(msg.key.participantAlt || msg.key.participant || "");
  const isAdm = (meta.participants || []).some((p) => (p.admin === "admin" || p.admin === "superadmin") && matchP(p, sender));
  const botAdm = (meta.participants || []).some((p) => (p.admin === "admin" || p.admin === "superadmin") && (matchP(p, norm(sock.user?.id)) || matchP(p, norm(sock.user?.lid))));
  if (!isPriv && !isAdm) { await reply(ui.info("ADMIN ONLY", "Only group admins or the bot owner can run this.")); return true; }

  const gc = getGroupCfg(jid), parts = arg.trim().split(/\s+/).filter(Boolean), sub = (parts[0] || "").toLowerCase();
  if (cmd === "welcome" || cmd === "goodbye") {
    if (sub !== "on" && sub !== "off") { await reply(ui.info(cmd.toUpperCase(), `Status: *${gc[cmd] ? "ON" : "OFF"}*\nUsage: \`.${cmd} on\` or \`off\``)); return true; }
    setGroupCfg(jid, { [cmd]: sub === "on" });
    await reply(ui.ok(cmd.toUpperCase(), `Turned *${sub.toUpperCase()}* for this group.`)); return true;
  }
  if (cmd === "antilink") {
    if (!["off", "delete", "warn", "kick"].includes(sub)) { await reply(ui.info("ANTILINK", `Mode: *${gc.antilink.toUpperCase()}*\nUsage: \`.antilink off|delete|warn|kick\``)); return true; }
    setGroupCfg(jid, { antilink: sub });
    await reply(ui.ok("ANTILINK", `Set to *${sub.toUpperCase()}*${sub !== "off" && !botAdm ? " (_make bot admin to delete/kick_)" : ""}.`)); return true;
  }
  if (cmd === "antibadword") {
    const word = parts.slice(1).join(" ").trim().toLowerCase();
    if (sub === "on" || sub === "off") { setGroupCfg(jid, { antibadword: sub === "on" }); await reply(ui.ok("ANTIBADWORD", `Turned *${sub.toUpperCase()}*.`)); return true; }
    if (sub === "add" && word) { setGroupCfg(jid, { badwords: [...new Set([...gc.badwords, word])] }); await reply(ui.ok("WORD ADDED", `Blocked: \`${word}\``)); return true; }
    if (sub === "del" && word) { setGroupCfg(jid, { badwords: gc.badwords.filter((w) => w !== word) }); await reply(ui.ok("WORD REMOVED", `Unblocked: \`${word}\``)); return true; }
    await reply(ui.card("🛡️ *ANTIBADWORD*", [{ lines: [`Status: *${gc.antibadword ? "ON" : "OFF"}*`, `Words (${gc.badwords.length}): ${gc.badwords.join(", ") || "_none_"}`, "Usage: `.antibadword on|off|add <w>|del <w>`"] }]));
    return true;
  }
  const target = getTarget(msg);
  if (!target) { await reply(ui.info("TAG OR REPLY", `Tag or reply to a member with \`.${cmd}\`.`)); return true; }
  const tag = `@${target.replace(/@.*/, "")}`;
  if (cmd === "warns") { await sock.sendMessage(jid, { text: ui.info("WARNINGS", `${tag} has *${getWarns(jid, target)}/3* warning(s).`), mentions: [target] }, { quoted: msg }); return true; }
  if (cmd === "resetwarn") { resetWarns(jid, target); await sock.sendMessage(jid, { text: ui.ok("WARNINGS CLEARED", `Reset warnings for ${tag}.`), mentions: [target] }, { quoted: msg }); return true; }
  const count = addWarn(jid, target);
  const reason = arg.replace(/@\S+/g, "").trim() || "Rule violation";
  if (count >= 3 && botAdm) {
    resetWarns(jid, target);
    await sock.sendMessage(jid, { text: ui.err("WARN LIMIT (3/3)", `Removed ${tag} — _${reason}_`), mentions: [target] }, { quoted: msg });
    await sock.groupParticipantsUpdate(jid, [target], "remove").catch(() => {});
  } else {
    await sock.sendMessage(jid, { text: ui.info(`WARNING (${count}/3)`, `${tag} — _${reason}_${count >= 3 ? "\n_Make bot admin to auto-kick._" : ""}`), mentions: [target] }, { quoted: msg });
  }
  return true;
}
module.exports = { handle };
