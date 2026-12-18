const ui = require("../lib/ui");
const { getCfg, setCfg, getAntiDeleteTargetInfo } = require("../lib/config_store");
const { getCacheCount } = require("../lib/antidelete");

const CMDS = ["antidelete", "antidel", "adel"];
const norm = (j) => String(j || "").replace(/:\d+@/, "@");
const prettyJid = (jid, isSelf = false) => {
  if (!jid) return "Not set";
  const base = jid.endsWith("@s.whatsapp.net") ? `+${jid.replace(/\D/g, "")}` : jid;
  return isSelf ? `${base} (Message Yourself)` : base;
};

async function handle(ctx) {
  const { cmd, arg, jid, isPriv, msg, reply, sock, trackSent } = ctx;
  if (!CMDS.includes(cmd)) return false;

  const isGroup = jid.endsWith("@g.us");
  const userJid = norm(isGroup ? (msg.key.participantAlt || msg.key.participant || jid) : (msg.key.remoteJidAlt || jid));
  const chatKey = norm(jid);
  const parts = arg.trim().split(/\s+/).filter(Boolean);
  const sub = (parts[0] || "").toLowerCase();
  const rest = parts.slice(1).join(" ").trim().toLowerCase();
  const cfg = getCfg();
  const subs = { ...(cfg.antiDeleteSubs || {}) };
  const chatSubs = subs[chatKey] || [];
  const isSubHere = chatSubs.includes(userJid);
  const react = (e) => sock.sendMessage(jid, { react: { text: e, key: msg.key } }).catch(() => {});

  if (["self", "me", "myself", "saved", "reset"].includes(sub)) {
    if (!isPriv) {
      await reply(ui.info("OWNER ONLY", "Only the bot owner can change the global anti-delete target."));
      return true;
    }
    setCfg({ antiDeleteJid: "self" });
    const dest = getAntiDeleteTargetInfo(sock);
    await reply(ui.ok("MESSAGE YOURSELF ACTIVE", [
      isGroup ? "Target locked to your *Message Yourself* chat." : `Target locked to *${prettyJid(dest.jid, true)}*.`,
      "Run `.antidelete on` (if OFF) and `.antidelete test` to confirm.",
    ]));
    return true;
  }

  if (["dm", "target", "set"].includes(sub)) {
    if (!isPriv) {
      await reply(ui.info("OWNER ONLY", "Only the bot owner can set the global DM."));
      return true;
    }
    const digits = rest.replace(/\D/g, "");
    if (digits) {
      if (digits.length < 7 || digits.length > 15 || digits.startsWith("0")) {
        await reply(ui.info("INVALID NUMBER", "Include country code without `+` or leading `0`.\nExample: `.antidelete dm <countrycode><number>`"));
        return true;
      }
      setCfg({ antiDelete: true, antiDeleteJid: `${digits}@s.whatsapp.net` });
      await reply(ui.ok("TARGET DM LOCKED", [
        isGroup ? "Target locked to a private DM." : `Deleted messages will go strictly to *+${digits}*.`,
        "Send `.antidelete reset` anytime to switch back to *Message Yourself*.",
      ]));
      return true;
    }
    if (isGroup) {
      await reply(ui.info("RUN IN DM OR PASS NUMBER", "Run `.antidelete dm` in your private DM, or pass digits with country code."));
      return true;
    }
    setCfg({ antiDelete: true, antiDeleteJid: userJid });
    await reply(ui.ok("TARGET DM LOCKED", [
      `Deleted messages will go strictly to *${prettyJid(userJid)}*.`,
      "Send `.antidelete reset` anytime to switch back to *Message Yourself*.",
    ]));
    return true;
  }

  if (sub === "users") {
    if (!isPriv) {
      await reply(ui.info("OWNER ONLY", "Only the bot owner can toggle user anti-delete access."));
      return true;
    }
    if (rest !== "on" && rest !== "off") {
      await reply(ui.info("USER ANTI-DELETE", `Allow other users: *${cfg.antiDeleteAllowUsers ? "ON" : "OFF"}*\nUsage: \`.antidelete users on\` or \`off\``));
      return true;
    }
    const allow = rest === "on";
    setCfg({ antiDeleteAllowUsers: allow });
    const lines = [`User anti-delete subscriptions turned *${rest.toUpperCase()}*.`];
    if (allow && cfg.workMode === "private") {
      lines.push("_Note: Bot mode is `private`. Run `.mode public` (or `.addsudo <number>`) so users can reach the bot._");
    }
    await reply(ui.ok("USER ACCESS UPDATED", lines));
    return true;
  }

  if (sub === "test") {
    const destInfo = isPriv ? getAntiDeleteTargetInfo(sock) : { jid: userJid, source: "Your Private DM", isSelf: false };
    if (!destInfo.jid) {
      await reply(ui.err("NO TARGET SET", "Link WhatsApp first or run `.antidelete dm <countrycode><number>`."));
      return true;
    }
    try {
      const sent = await sock.sendMessage(destInfo.jid, {
        text: `🗑️ *ANTI-DELETE TEST*\n> *From:* Test Sender (+000000000000)\n> *Where:* Test Notification\n> *Target:* ${prettyJid(destInfo.jid, destInfo.isSelf)} (${destInfo.source})`,
      });
      if (sent && typeof trackSent === "function") trackSent(sent);
      if (norm(destInfo.jid) !== chatKey) await react("✅");
    } catch (e) {
      await reply(ui.err("TEST FAILED", e.message));
    }
    return true;
  }

  if (sub === "on" || sub === "enable") {
    if (isPriv && rest !== "here") {
      setCfg({ antiDelete: true, antiDeleteJid: cfg.antiDeleteJid || "self" });
      const dest = getAntiDeleteTargetInfo(sock);
      await reply(ui.ok("ANTI-DELETE ON", [
        isGroup ? `Sending privately to: *${dest.isSelf ? "Message Yourself" : "Locked DM"}*` : `Sending to: *${prettyJid(dest.jid, dest.isSelf)}*`,
        `Allow other users: *${cfg.antiDeleteAllowUsers ? "ON" : "OFF"}* (\`.antidelete users on/off\`)`,
      ]));
      return true;
    }
    if (!isPriv && !cfg.antiDeleteAllowUsers) {
      await reply(ui.info("OWNER ONLY", "This bot is in individual mode. Ask the owner to run `.antidelete users on`."));
      return true;
    }
    if (!isSubHere) {
      subs[chatKey] = [...chatSubs, userJid];
      setCfg({ antiDeleteSubs: subs });
    }
    const confirmText = ui.ok("ANTI-DELETE ACTIVE", [
      isGroup ? "Deleted messages from this group will be sent privately to *your DM with the bot*." : "Deleted messages in this chat are now logged.",
      "Send `.antidelete off` there (or `.antidelete off all`) to stop.",
    ]);
    if (isGroup) {
      try {
        const sent = await sock.sendMessage(userJid, { text: confirmText });
        if (sent && typeof trackSent === "function") trackSent(sent);
        await react("✅");
      } catch (_) {
        await reply(confirmText);
      }
    } else {
      await reply(confirmText);
    }
    return true;
  }

  if (sub === "off" || sub === "disable") {
    if (isPriv && rest !== "here" && rest !== "all") {
      setCfg({ antiDelete: false });
      await reply(ui.ok("ANTI-DELETE OFF", "Global owner anti-delete turned OFF."));
      return true;
    }
    if (rest === "all") {
      let removed = 0;
      for (const [ck, list] of Object.entries(subs)) {
        const filtered = list.filter((u) => u !== userJid);
        if (filtered.length !== list.length) removed++;
        if (filtered.length) subs[ck] = filtered;
        else delete subs[ck];
      }
      setCfg({ antiDeleteSubs: subs });
      await reply(ui.ok("UNSUBSCRIBED ALL", `Removed you from *${removed}* chat(s).`));
      return true;
    }
    const filtered = chatSubs.filter((u) => u !== userJid);
    if (filtered.length) subs[chatKey] = filtered;
    else delete subs[chatKey];
    setCfg({ antiDeleteSubs: subs });
    await reply(ui.ok("ANTI-DELETE OFF", "You will no longer receive deleted messages from this chat."));
    return true;
  }

  if (isPriv) {
    const dest = getAntiDeleteTargetInfo(sock);
    const totalSubChats = Object.keys(cfg.antiDeleteSubs || {}).length;
    const targetLabel = isGroup ? (dest.isSelf ? "Message Yourself (private)" : "Locked DM (private)") : prettyJid(dest.jid, dest.isSelf);
    await reply(ui.card("🗑️ *ANTI-DELETE LOGGER*", [{
      lines: [
        `Global: *${cfg.antiDelete ? "ON" : "OFF"}* · Target: *${targetLabel}*`,
        `Bot mode: *${cfg.workMode.toUpperCase()}* · Allow users: *${cfg.antiDeleteAllowUsers ? "ON" : "OFF"}* (${totalSubChats} chat(s))`,
        `Cached: *${getCacheCount()}*`,
        "`.antidelete on` / `off` / `test`",
        "`.antidelete me` — Route to *Message Yourself* (default)",
        "`.antidelete dm <number>` — Route to another DM",
        "`.antidelete users on/off` — Allow/block other users",
      ],
    }], "_Alerts never post inside the group where messages are deleted._"));
  } else if (cfg.antiDeleteAllowUsers) {
    await reply(ui.card("🗑️ *ANTI-DELETE (PRIVATE)*", [{
      lines: [
        `This chat: *${isSubHere ? "SUBSCRIBED" : "OFF"}*`,
        "`.antidelete on` — Forward deleted msgs to your DM",
        "`.antidelete off` — Stop for this chat (or `off all`)",
      ],
    }], "_Alerts stay private — never posted in the group._"));
  } else {
    await reply(ui.info("INDIVIDUAL MODE", "Anti-delete is reserved for the bot owner on this deployment."));
  }
  return true;
}

module.exports = { handle };
