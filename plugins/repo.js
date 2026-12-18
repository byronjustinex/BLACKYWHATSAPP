const ui = require("../lib/ui");
const { getLinks, getChannelContext } = require("../lib/links");

const CMDS = ["repo", "about", "version", "source", "player"];

async function handle(ctx) {
  const { cmd, jid, msg, reply, sock, trackSent } = ctx;
  if (!CMDS.includes(cmd)) return false;

  const botName = (process.env.BOT_NAME || "BLACKY BOT").trim();
  const ver = (process.env.BOT_VERSION || "2.0.0").trim();
  const ownerName = (process.env.OWNER_NAME || "").trim();
  const ownerNum = String(process.env.OWNER_NUMBER || "").replace(/\D/g, "");
  const playerUrl = (process.env.PLAYER_URL || "").trim();
  const model = (process.env.AI_MODEL || "qwen2.5:7b").trim();
  const links = getLinks();

  const sections = [{
    lines: [
      `Version: *${ver}* · Node *${process.version}*`,
      ownerName ? `Owner: *${ownerName}*` : "",
      ownerNum.length >= 7 ? `Contact: https://wa.me/${ownerNum}` : "",
      `AI Engine: *${model}* + Offline Whisper`,
      "Features: Music · Stickers (`.s/.sv/.ttstk/.take`) · Status · Anti-Delete · Group Admin",
      playerUrl ? `Live Player: ${playerUrl}` : "",
    ],
  }];
  if (links.length) {
    sections.push({
      title: "*COMMUNITY & LINKS*",
      lines: links.map((l) => `${l.icon} *${l.label}:* ${l.url}`),
    });
  }

  const text = ui.card(`⚡ *${botName}*`, sections, "_© 2026 BLACKY BOT_");
  const contextInfo = getChannelContext({ title: `${botName} • Updates`, body: "Follow for updates & releases" });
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
