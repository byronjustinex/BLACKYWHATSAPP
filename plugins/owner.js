const ui = require("../lib/ui");
const { getLinks, getChannelContext } = require("../lib/links");

const CMDS = ["owner", "contact", "dev", "creator", "ownerinfo"];
const vcardSafe = (s) => String(s || "").replace(/[\\;,\r\n]/g, " ").trim();

async function handle(ctx) {
  const { cmd, jid, msg, reply, sock, trackSent } = ctx;
  if (!CMDS.includes(cmd)) return false;

  const botName = (process.env.BOT_NAME || "BLACKY BOT").trim();
  const ownerName = (process.env.OWNER_NAME || "").trim();
  const ownerNum = String(process.env.OWNER_NUMBER || "").replace(/\D/g, "");
  const hasPhone = ownerNum.length >= 7 && ownerNum.length <= 15;
  const ownerEmail = (process.env.OWNER_EMAIL || "").trim();
  const ownerBio = (process.env.OWNER_BIO || "").trim();
  const links = getLinks();

  if (!ownerName && !hasPhone && !ownerEmail && !links.length) {
    await reply(ui.info("OWNER CONTACT NOT SET", [
      "Add these in `.env` and restart the bot:",
      "`OWNER_NAME`, `OWNER_NUMBER`, `OWNER_EMAIL`, `OWNER_BIO`",
      "`CHANNEL_URL`, `GROUP_URL`, `SUPPORT_URL`, `TELEGRAM_URL`",
    ]));
    return true;
  }

  const infoLines = [
    ownerName ? `👤 *Owner:* ${ownerName}` : "",
    hasPhone ? `📞 *WhatsApp:* https://wa.me/${ownerNum}` : "",
    ownerEmail ? `✉️ *Email:* ${ownerEmail}` : "",
    ownerBio ? `📝 _${ownerBio}_` : "",
  ].filter(Boolean);

  const sections = [];
  if (infoLines.length) sections.push({ lines: infoLines });
  if (links.length) {
    sections.push({
      title: "*CHANNELS & LINKS*",
      lines: links.map((l) => `${l.icon} *${l.label}:* ${l.url}`),
    });
  }

  const text = ui.card(`👑 *${botName} • OWNER*`, sections, "_Reach out for updates, forks & support._");
  const contextInfo = getChannelContext({ title: `${botName} • Contact Owner`, body: ownerName || "Tap to follow official updates" });

  // Send a WhatsApp contact card when a valid OWNER_NUMBER is configured
  if (hasPhone) {
    const label = vcardSafe(ownerName || `${botName} Owner`);
    const vcard = [
      "BEGIN:VCARD",
      "VERSION:3.0",
      `FN:${label}`,
      `ORG:${vcardSafe(botName)};`,
      `TEL;type=CELL;type=VOICE;waid=${ownerNum}:${ownerNum}`,
      ...(ownerEmail ? [`EMAIL:${vcardSafe(ownerEmail)}`] : []),
      "END:VCARD",
    ].join("\n");
    try {
      trackSent(await sock.sendMessage(jid, {
        contacts: { displayName: label, contacts: [{ vcard }] },
      }, { quoted: msg }));
    } catch (_) {}
  }

  if (contextInfo) {
    try {
      const _img = require("../lib/branding").findBrandImage("MENU_IMAGE_URL");
      trackSent(await sock.sendMessage(jid, _img ? { image: _img, caption: text, contextInfo } : { text, contextInfo }, { quoted: msg }));
      return true;
    } catch (_) {}
  }
  const _img2 = require("../lib/branding").findBrandImage("MENU_IMAGE_URL");
  if (_img2) { try { trackSent(await sock.sendMessage(jid, { image: _img2, caption: text }, { quoted: msg })); return true; } catch (_) {} }
  await reply(text);
  return true;
}

module.exports = { handle };
