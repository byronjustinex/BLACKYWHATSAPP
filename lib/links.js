const fs = require("fs");
const path = require("path");

const STATE_FILE = path.join(__dirname, "..", "channel_promo.json");

const validUrl = (v) => {
  const s = String(v || "").trim();
  return /^https?:\/\/\S+$/i.test(s) ? s : "";
};

const getChannelJid = () => {
  const j = String(process.env.CHANNEL_JID || "").trim();
  return /@newsletter$/i.test(j) ? j : "";
};

const getChannelName = () => {
  const botName = (process.env.BOT_NAME || "BLACKY BOT").trim();
  return (process.env.CHANNEL_NAME || `${botName} Updates`).trim();
};

function getLinks() {
  return [
    { key: "channel", icon: "📢", label: "WhatsApp Channel", url: validUrl(process.env.CHANNEL_URL) },
    { key: "group", icon: "👥", label: "WhatsApp Group", url: validUrl(process.env.GROUP_URL) },
    { key: "telegram", icon: "✈️", label: "Telegram Channel", url: validUrl(process.env.TELEGRAM_URL) },
    { key: "telegram_group", icon: "💬", label: "Telegram Group", url: validUrl(process.env.TELEGRAM_GROUP_URL) },
    { key: "youtube", icon: "▶️", label: "YouTube", url: validUrl(process.env.YOUTUBE_URL) },
    { key: "github", icon: "🐙", label: "GitHub", url: validUrl(process.env.GITHUB_URL) },
    { key: "repo", icon: "💻", label: "GitHub Repo", url: validUrl(process.env.REPO_URL) },
    { key: "support", icon: "🆘", label: "Support", url: validUrl(process.env.SUPPORT_URL) },
  ].filter((d) => d.url);
}

const getPrimaryUrl = () => getLinks()[0]?.url || "";

function getCompactBlock() {
  const ch = validUrl(process.env.CHANNEL_URL);
  const gr = validUrl(process.env.GROUP_URL);
  const tg = validUrl(process.env.TELEGRAM_URL);
  const lines = [];
  if (ch) lines.push(`📢 *Channel:* ${ch}`);
  if (gr) lines.push(`👥 *Group:* ${gr}`);
  else if (tg) lines.push(`✈️ *Telegram:* ${tg}`);
  if (!lines.length) {
    const first = getLinks()[0];
    if (first) lines.push(`${first.icon} *${first.label}:* ${first.url}`);
  }
  return lines.join("\n");
}

function getChannelContext({ title, body } = {}) {
  const jid = getChannelJid();
  if (jid) {
    return {
      isForwarded: true,
      forwardingScore: 1,
      forwardedNewsletterMessageInfo: {
        newsletterJid: jid,
        newsletterName: getChannelName(),
        serverMessageId: 1,
      },
    };
  }
  const url = validUrl(process.env.CHANNEL_URL) || getPrimaryUrl();
  if (url) {
    const botName = (process.env.BOT_NAME || "BLACKY BOT").trim();
    return {
      externalAdReply: {
        title: title || `${botName} • Updates`,
        body: body || "Tap to follow our channel for updates & new features",
        mediaType: 1,
        sourceUrl: url,
        renderLargerThumbnail: false,
      },
    };
  }
  return undefined;
}

function loadState() {
  const envDefault = !/^(?:0|false|no|off)$/i.test(String(process.env.CHANNEL_PROMO || "true").trim());
  try {
    const raw = fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) : {};
    return {
      enabled: typeof raw.enabled === "boolean" ? raw.enabled : envDefault,
      seen: raw.seen && typeof raw.seen === "object" && !Array.isArray(raw.seen) ? raw.seen : {},
    };
  } catch (_) {
    return { enabled: envDefault, seen: {} };
  }
}

function saveState(st) {
  const tmp = `${STATE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(st, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, STATE_FILE);
}

const isPromoEnabled = () => loadState().enabled;

function setPromoEnabled(on) {
  const st = loadState();
  st.enabled = Boolean(on);
  saveState(st);
  return st.enabled;
}

function takePromoLine(chatJid) {
  const block = getCompactBlock();
  if (!block || !chatJid) return "";
  const st = loadState();
  if (!st.enabled) return "";
  const hours = Math.max(1, Number(process.env.PROMO_COOLDOWN_HOURS || 24) || 24);
  const now = Date.now();
  if (now - Number(st.seen[chatJid] || 0) < hours * 3600 * 1000) return "";
  st.seen[chatJid] = now;
  const keys = Object.keys(st.seen);
  if (keys.length > 500) {
    keys.sort((a, b) => st.seen[a] - st.seen[b]).slice(0, keys.length - 500).forEach((k) => delete st.seen[k]);
  }
  saveState(st);
  return `> _Stay updated with new features & fixes:_\n${block}\n> _Send \`.links\` anytime for all links._`;
}

async function maybeSendChannelTip(sock, jid, trackSent, quoted) {
  const tip = takePromoLine(jid);
  if (!tip) return false;
  const contextInfo = getChannelContext();
  try {
    const res = await sock.sendMessage(jid, { text: tip, ...(contextInfo ? { contextInfo } : {}) }, quoted ? { quoted } : undefined);
    if (res && typeof trackSent === "function") trackSent(res);
    return true;
  } catch (_) {
    try {
      const res = await sock.sendMessage(jid, { text: tip }, quoted ? { quoted } : undefined);
      if (res && typeof trackSent === "function") trackSent(res);
      return true;
    } catch (_) { return false; }
  }
}

module.exports = {
  getLinks, getChannelJid, getChannelName, getPrimaryUrl,
  getCompactBlock, getChannelContext, isPromoEnabled, setPromoEnabled,
  takePromoLine, maybeSendChannelTip,
};
