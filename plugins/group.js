const ui = require("../lib/ui");
const { t } = require("../lib/i18n");

const CMDS = [
  "kick", "remove", "add", "promote", "demote", "demoteall",
  "mute", "close", "unmute", "open", "lock", "unlock",
  "tagall", "everyone", "hidetag", "invite", "gclink", "revoke", "resetlink",
  "setname", "setdesc", "ginfo", "groupinfo", "antilink",
];
const NEED_BOT_ADMIN = new Set(["kick", "remove", "add", "promote", "demote", "demoteall", "mute", "close", "unmute", "open", "lock", "unlock", "invite", "gclink", "revoke", "resetlink", "setname", "setdesc"]);

const norm = (j) => String(j || "").replace(/:\d+@/, "@");
const digitsOf = (j) => String(j || "").replace(/@.*/, "").replace(/:\d+$/, "").replace(/\D/g, "");
const getCtx = (m) => m?.extendedTextMessage?.contextInfo || m?.ephemeralMessage?.message?.extendedTextMessage?.contextInfo || null;

function isParticipantMatch(p, ids) {
  const pids = [p.id, p.lid, p.phoneNumber].filter(Boolean);
  return pids.some((x) => ids.has(norm(x)) || (digitsOf(x).length >= 7 && ids.has(digitsOf(x))));
}

function getTargets(ci, arg) {
  const out = [];
  if (ci?.mentionedJid?.length) out.push(...ci.mentionedJid);
  if (ci?.participant) out.push(ci.participant);
  const digits = arg.replace(/\D/g, "");
  if (!out.length && digits.length >= 7 && digits.length <= 15) out.push(`${digits}@s.whatsapp.net`);
  return [...new Set(out.map(norm))];
}

async function handle(ctx) {
  const { cmd, arg, jid, isPriv, msg, reply, sock } = ctx;
  if (!CMDS.includes(cmd)) return false;

  if (!jid.endsWith("@g.us")) { await reply(ui.info("GROUP ONLY", t("group_only"))); return true; }

  const meta = await sock.groupMetadata(jid);
  const participants = meta.participants || [];
  const senderJid = norm(msg.key.participant || jid);
  const senderIds = new Set([senderJid, digitsOf(senderJid)]);
  const botIds = new Set([norm(sock.user?.id), norm(sock.user?.lid), digitsOf(sock.user?.id), digitsOf(sock.user?.lid)].filter(Boolean));
  const senderPart = participants.find((p) => isParticipantMatch(p, senderIds));
  const botPart = participants.find((p) => isParticipantMatch(p, botIds));
  const senderAdmin = isPriv || senderPart?.admin === "admin" || senderPart?.admin === "superadmin";
  const botAdmin = botPart?.admin === "admin" || botPart?.admin === "superadmin";

  if (!senderAdmin) { await reply(ui.info("ADMIN ONLY", t("admin_only"))); return true; }
  if (NEED_BOT_ADMIN.has(cmd) && !botAdmin) { await reply(ui.info("BOT ADMIN NEEDED", t("bot_admin"))); return true; }

  const ci = getCtx(msg.message);
  const targets = getTargets(ci, arg);

  try {
    if (cmd === "ginfo" || cmd === "groupinfo") {
      const admins = participants.filter((p) => p.admin).length;
      const created = meta.creation ? new Date(meta.creation * 1000).toISOString().slice(0, 10) : "—";
      await reply(ui.card(`👥 *${meta.subject || "GROUP"}*`, [{
        lines: [
          `Members: *${participants.length}* · Admins: *${admins}*`,
          `Messages: *${meta.announce ? "Admins only" : "Everyone"}* · Info edit: *${meta.restrict ? "Admins only" : "Everyone"}*`,
          `Created: *${created}*`,
          meta.desc ? `Desc: _${String(meta.desc).slice(0, 180)}_` : "",
        ],
      }]));
      return true;
    }

    if (cmd === "antilink") {
      const v = arg.trim().toLowerCase();
      try {
        const dbMod = require("../lib/db");
        if (typeof dbMod.getGroup === "function" && typeof dbMod.saveDb === "function") {
          const g = dbMod.getGroup(jid);
          if (v === "on" || v === "off") { g.antilink = v === "on"; dbMod.saveDb(); }
          await reply(ui.ok("ANTILINK", `Status: *${g.antilink ? "ON" : "OFF"}*\nUsage: \`.antilink on\` or \`.antilink off\``));
          return true;
        }
      } catch (_) {}
      await reply(ui.info("ANTILINK", "Group antilink is managed in `index.js` — run `.antilink` after checking `lib/db.js` exports."));
      return true;
    }

    if (cmd === "kick" || cmd === "remove") {
      if (!targets.length) { await reply(ui.info("KICK", "Reply, `@mention`, or pass a number: `.kick @user`")); return true; }
      const safeTargets = targets.filter((tJid) => !botIds.has(norm(tJid)) && !botIds.has(digitsOf(tJid)));
      if (!safeTargets.length) { await reply(ui.info("KICK", "Cannot kick the bot itself.")); return true; }
      await sock.groupParticipantsUpdate(jid, safeTargets, "remove");
      await reply(ui.ok("REMOVED", safeTargets.map((x) => `@${digitsOf(x)}`).join(", ")));
      return true;
    }

    if (cmd === "add") {
      const num = arg.replace(/\D/g, "");
      if (num.length < 7 || num.length > 15) { await reply(ui.info("ADD MEMBER", "Usage: `.add 2547XXXXXXXX`")); return true; }
      const res = await sock.groupParticipantsUpdate(jid, [`${num}@s.whatsapp.net`], "add");
      const status = String(res?.[0]?.status || "");
      if (status === "403") {
        await reply(ui.info("INVITE REQUIRED", `+${num} restricts direct adds. Share the group link via \`.invite\`.`));
      } else {
        await reply(ui.ok("ADD SENT", `+${num}${status ? ` (code ${status})` : ""}`));
      }
      return true;
    }

    if (cmd === "promote") {
      if (!targets.length) { await reply(ui.info("PROMOTE", "Reply or `@mention` a member.")); return true; }
      await sock.groupParticipantsUpdate(jid, targets, "promote");
      await reply(ui.ok("PROMOTED", `Made admin: ${targets.map((x) => `+${digitsOf(x)}`).join(", ")}`));
      return true;
    }

    if (cmd === "demote") {
      if (!targets.length) { await reply(ui.info("DEMOTE", "Reply or `@mention` an admin.")); return true; }
      await sock.groupParticipantsUpdate(jid, targets, "demote");
      await reply(ui.ok("DEMOTED", `Removed admin: ${targets.map((x) => `+${digitsOf(x)}`).join(", ")}`));
      return true;
    }

    if (cmd === "demoteall") {
      if (!isPriv && senderPart?.admin !== "superadmin") {
        await reply(ui.info("OWNER / CREATOR ONLY", "Only the bot owner or group creator can run `.demoteall`."));
        return true;
      }
      const list = participants
        .filter((p) => p.admin === "admin" && !isParticipantMatch(p, botIds) && !isParticipantMatch(p, senderIds))
        .map((p) => p.id);
      if (!list.length) { await reply(ui.info("DEMOTE ALL", "No other regular admins to demote.")); return true; }
      await sock.groupParticipantsUpdate(jid, list, "demote");
      await reply(ui.ok("DEMOTED ALL", `Demoted *${list.length}* admin(s).`));
      return true;
    }

    if (cmd === "mute" || cmd === "close") {
      await sock.groupSettingUpdate(jid, "announcement");
      await reply(ui.ok("GROUP MUTED", "Only admins can send messages now."));
      return true;
    }
    if (cmd === "unmute" || cmd === "open") {
      await sock.groupSettingUpdate(jid, "not_announcement");
      await reply(ui.ok("GROUP UNMUTED", "All members can send messages now."));
      return true;
    }
    if (cmd === "lock") {
      await sock.groupSettingUpdate(jid, "locked");
      await reply(ui.ok("INFO LOCKED", "Only admins can edit group info."));
      return true;
    }
    if (cmd === "unlock") {
      await sock.groupSettingUpdate(jid, "unlocked");
      await reply(ui.ok("INFO UNLOCKED", "All members can edit group info."));
      return true;
    }

    if (cmd === "invite" || cmd === "gclink") {
      const code = await sock.groupInviteCode(jid);
      await reply(ui.ok("INVITE LINK", `https://chat.whatsapp.com/${code}`));
      return true;
    }
    if (cmd === "revoke" || cmd === "resetlink") {
      const code = await sock.groupRevokeInvite(jid);
      await reply(ui.ok("LINK RESET", `https://chat.whatsapp.com/${code}`));
      return true;
    }

    if (cmd === "setname") {
      if (!arg.trim()) { await reply(ui.info("SET NAME", "Usage: `.setname <new name>`")); return true; }
      await sock.groupUpdateSubject(jid, arg.trim().slice(0, 100));
      await reply(ui.ok("NAME UPDATED", arg.trim().slice(0, 100)));
      return true;
    }
    if (cmd === "setdesc") {
      if (!arg.trim()) { await reply(ui.info("SET DESC", "Usage: `.setdesc <description>`")); return true; }
      await sock.groupUpdateDescription(jid, arg.trim().slice(0, 512));
      await reply(ui.ok("DESCRIPTION UPDATED", "Group description saved."));
      return true;
    }

    if (cmd === "tagall" || cmd === "everyone") {
      const mentions = participants.map((p) => p.id);
      const list = mentions.map((m) => `@${digitsOf(m)}`).join(" ");
      await sock.sendMessage(jid, { text: `📢 *TAG ALL*\n${arg ? `${arg.trim()}\n\n` : ""}${list}`, mentions }, { quoted: msg });
      return true;
    }
    if (cmd === "hidetag") {
      const mentions = participants.map((p) => p.id);
      await sock.sendMessage(jid, { text: arg.trim() || "📢 Attention everyone", mentions }, { quoted: msg });
      return true;
    }
  } catch (e) {
    await reply(ui.err("GROUP ACTION FAILED", e.message));
  }
  return true;
}

module.exports = { handle };
