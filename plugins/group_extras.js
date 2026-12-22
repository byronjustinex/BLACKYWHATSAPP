const ui = require("../lib/ui");
const { getGroupMeta, isAdminCached, invalidate } = require("../lib/groupCache");

const CMDS = ["foreigners", "disp1", "disp7", "disp90", "disp-off", "revoke", "newlink", "setdesc", "subject"];

async function handle({ cmd, arg, jid, msg, reply, sock }) {
  if (!CMDS.includes(cmd)) return false;
  if (!jid.endsWith("@g.us")) {
    await reply(ui.info("GROUP ONLY", "This command only works inside groups."));
    return true;
  }

  const sender = msg?.key?.participant || msg?.key?.remoteJid || "";
  const admin = await isAdminCached(sock, jid, sender);

  // --- .foreigners [country_code] ---
  if (cmd === "foreigners") {
    const code = (arg || "254").replace(/[^0-9]/g, "") || "254";
    const meta = await getGroupMeta(sock, jid);
    const foreign = (meta.participants || [])
      .map((p) => p.id.split("@")[0].split(":")[0])
      .filter((num) => !num.startsWith(code));
    const lines = foreign.length
      ? foreign.slice(0, 40).map((n) => `+${n}`)
      : [`All members start with *+${code}*.`];
    await reply(ui.card(`🌍 *FOREIGNERS (NOT +${code})*`, [{ lines }], `Total: ${foreign.length}`));
    return true;
  }

  // Remaining commands require admin
  if (!admin) {
    await reply(ui.err("ADMIN ONLY", "Only group admins can use this command."));
    return true;
  }

  // --- Disappearing Messages ---
  if (cmd.startsWith("disp")) {
    const map = { disp1: 86400, disp7: 604800, disp90: 7776000, "disp-off": 0 };
    const secs = map[cmd];
    await sock.groupToggleEphemeral(jid, secs);
    const label = secs === 0 ? "OFF" : `${secs / 86400} day(s)`;
    await reply(ui.ok("DISAPPEARING MESSAGES", `Timer set to *${label}*.`));
    return true;
  }

  // --- .revoke / .newlink ---
  if (cmd === "revoke" || cmd === "newlink") {
    const code = await sock.groupRevokeInvite(jid);
    await reply(ui.ok("LINK RESET", `New invite link:\nhttps://chat.whatsapp.com/${code}`));
    return true;
  }

  // --- .setdesc <text> ---
  if (cmd === "setdesc") {
    const text = (arg || "").trim();
    if (!text) return (await reply(ui.info("USAGE", "Example: `.setdesc Welcome! Follow group rules.`")), true);
    await sock.groupUpdateDescription(jid, text);
    invalidate(jid);
    await reply(ui.ok("DESCRIPTION UPDATED", text));
    return true;
  }

  // --- .subject <title> ---
  if (cmd === "subject") {
    const text = (arg || "").trim();
    if (!text) return (await reply(ui.info("USAGE", "Example: `.subject BLACKY CREW`")), true);
    await sock.groupUpdateSubject(jid, text);
    invalidate(jid);
    await reply(ui.ok("SUBJECT UPDATED", `Group renamed to *${text}*.`));
    return true;
  }

  return true;
}

module.exports = { handle };
