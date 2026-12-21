const { t } = require("./i18n");
const { getCfg } = require("./config_store");

const MONO_BASE = 0x1D670;
const SMALLCAP_MAP = {
  a: "ᴀ", b: "ʙ", c: "ᴄ", d: "ᴅ", e: "ᴇ", f: "ғ", g: "ɢ", h: "ʜ", i: "ɪ",
  j: "ᴊ", k: "ᴋ", l: "ʟ", m: "ᴍ", n: "ɴ", o: "ᴏ", p: "ᴘ", q: "ǫ", r: "ʀ",
  s: "s", t: "ᴛ", u: "ᴜ", v: "ᴠ", w: "ᴡ", x: "x", y: "ʏ", z: "ᴢ",
};

const monoCaps = (str = "") =>
  String(str).toUpperCase().replace(/[A-Z]/g, (c) => String.fromCodePoint(MONO_BASE + c.charCodeAt(0) - 65));

const smallcap = (str = "") =>
  String(str).split("").map((c) => SMALLCAP_MAP[c.toLowerCase()] || c).join("");

const cleanErr = (raw, max = 140) => {
  const s = String(raw || "Unexpected error.")
    .replace(/\/(?:home|tmp|usr|var|opt)\/\S+/g, "")
    .replace(/\s+/g, " ")
    .replace(/^[:_\-\s]+/, "")
    .trim();
  return (s || "Unexpected error.").slice(0, max);
};

const fmtUp = (sec = process.uptime()) => {
  const tot = Math.max(0, Math.floor(sec));
  const d = Math.floor(tot / 86400), h = Math.floor((tot % 86400) / 3600), m = Math.floor((tot % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}m`;
};

const getClock = (tz = process.env.BOT_TZ || "Africa/Nairobi") => {
  const now = new Date();
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(now);
  const date = new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "2-digit", month: "2-digit", year: "numeric" }).format(now);
  return { time, date };
};

const getBrand = () => ({
  name: (process.env.BOT_NAME || "BLACKY BOT").trim(),
  footer: (process.env.BOT_FOOTER || "© 2026 BLACKY BOT · Prefix .").trim(),
  prefix: (process.env.PREFIX || ".").trim(),
});

const stripBullet = (line) => String(line).replace(/^[•▸▪]\s*/, "").trim();

const card = (header, sections = [], footer = "") => {
  const out = [`╭─ ${String(header || "").trim()}`];
  for (const sec of sections) {
    if (!sec) continue;
    const lines = (sec.lines || [])
      .filter((l) => l !== null && l !== undefined && String(l).trim() !== "")
      .map((l) => `│ ▸ ${stripBullet(l)}`);
    if (!sec.title && !lines.length) continue;
    if (sec.title) out.push(`│ *${String(sec.title).trim().replace(/^\*|\*$/g, "")}*`);
    if (lines.length) out.push(...lines);
  }
  out.push("╰────────────────────");
  if (footer) out.push(`> ${String(footer).trim()}`);
  return out.join("\n");
};

const ok = (title, lines = [], footer = "") =>
  card(`✅ *${title}*`, [{ lines: Array.isArray(lines) ? lines : [lines] }], footer);

const err = (title, detail = "", tip = "") =>
  card(`❌ *${title}*`, [{ lines: [cleanErr(detail)] }], tip ? `_${tip}_` : "");

const info = (title, lines = [], footer = "") =>
  card(`ℹ️ *${title}*`, [{ lines: Array.isArray(lines) ? lines : [lines] }], footer);

const status = (icon, title, detail = "") =>
  card(`${icon} *${title}*`, detail ? [{ lines: [`_${detail}_`] }] : []);

function startMenu({
  model = "qwen2.5:7b",
  whisper = false,
  aiActive = false,
  autoView = false,
  autoLike = false,
  likeEmoji = "❤️",
  cached = 0,
} = {}) {
  const { name, footer, prefix } = getBrand();
  const { time, date } = getClock();
  const cfg = getCfg();
  const title = name.replace(/\s+/g, " ").toUpperCase();
  return [
    `╭━━━━━━━━━━━━━━━━━━━━╮`,
    `┃  ⚡ *${title}* ⚡`,
    `┃  _${t("subtitle")}_`,
    `╰━━━━━━━━━━━━━━━━━━━━╯`,
    ``,
    `╭─ 📊 *SYSTEM STATUS*`,
    `│ ▸ *Prefix:* \`${prefix}\` · *Mode:* ${cfg.workMode} · *Lang:* ${cfg.lang.toUpperCase()}`,
    `│ ▸ *Time:* ${time} EAT · *Date:* ${date}`,
    `│ ▸ *Uptime:* ${fmtUp()}`,
    `│ ▸ *AI:* ${model} (${aiActive ? "ON" : "OFF"}) · *Voice:* ${whisper ? "Whisper" : "API"}`,
    `│ ▸ *Guards:* AntiDel ${cfg.antiDelete ? "✅" : "❌"} · AntiCall ${cfg.antiCall ? "✅" : "❌"}`,
    `│ ▸ *Status:* View ${autoView ? "✅" : "❌"} · Like ${autoLike ? likeEmoji : "❌"} (${cached})`,
    `╰────────────────────`,
    ``,
    `╭─ 🎵 *MUSIC & MEDIA*`,
    `│ ▸ \`.song\` MP3 + cover  ·  \`.video\` MP4`,
    `│ ▸ \`.tt\` \`.ig\` \`.fb\` \`.x\` Social downloaders`,
    `╰────────────────────`,
    ``,
    `╭─ 🤖 *AI ASSISTANT*`,
    `│ ▸ \`ai\` Chat · \`exit\` Stop · \`.vibe\` Mood`,
    `│ ▸ \`.tr\` · \`.summarize\` · \`.rewrite\` · \`.transcribe\``,
    `╰────────────────────`,
    ``,
    `╭─ 🎨 *STICKERS & TOOLS*`,
    `│ ▸ \`.s\` Sticker · \`.sv\` w/ sound · \`.take\` Rebrand`,
    `│ ▸ \`.ttstk\` Pack · \`.toimg\` · \`.tomp3\` · \`.vv\``,
    `│ ▸ \`.url\` Link · \`.getpp\` DP · \`.qr\` QR Code`,
    `╰────────────────────`,
    ``,
    `╭─ 🛡️ *GROUP & MODERATION*`,
    `│ ▸ \`.kick\` \`.add\` \`.promote\` \`.demote\` \`.mute\` \`.unmute\``,
    `│ ▸ \`.tagall\` \`.hidetag\` \`.invite\` \`.poll\` \`.afk\``,
    `│ ▸ \`.antispam\` · \`.lock\` · \`.unlock\` · \`.purge\` · \`.report\``,
    `│ ▸ \`.warn\` \`.warns\` \`.resetwarn\` · \`.addblock\` \`.blocklist\``,
    `│ ▸ \`.save\` \`.get\` \`.notes\` · \`.filter\` \`.filters\``,
    `│ ▸ \`.setrules\` \`.rules\` · \`.setwelcome\` \`.setgoodbye\``,
    `╰────────────────────`,
    ``,
    `╭─ 🎮 *GAMES & FUN*`,
    `│ ▸ \`.wc\` Word Chain (easy|medium|hard)`,
    `│ ▸ \`.hm\` Hangman · \`.ttt\` Tic-Tac-Toe`,
    `│ ▸ \`.truth\` \`.dare\` \`.wyr\` \`.ship\` \`.joke\``,
    `╰────────────────────`,
    ``,
    `╭─ 🧰 *EVERYDAY UTILITIES*`,
    `│ ▸ \`.remind\` \`.reminders\` · \`.calc\` Math`,
    `│ ▸ \`.wiki\` \`.define\` · \`.weather\` \`.currency\` \`.lyrics\``,
    `╰────────────────────`,
    ``,
    `╭─ ⚙️ *STATUS & SYSTEM*`,
    `│ ▸ \`.status\` \`.statuses\` \`.save\` \`.antidelete\``,
    `│ ▸ \`.mode\` \`.anticall\` \`.addsudo\` \`.lang\` \`.pair\``,
    `│ ▸ \`.ping\` \`.alive\` \`.repo\` \`.aimenu\``,
    `╰────────────────────`,
    ``,
    `> _${footer}_`,
  ].join("\n");
}

function pingCard(ms, emoji, label) {
  const { name, footer } = getBrand();
  return [
    `*${monoCaps(name)}*`,
    `> 🏓 *${t("pong")}* ${ms}ms · ${emoji} ${label}`,
    `> *${smallcap(t("uptime"))}* ${fmtUp()}`,
    "",
    `> _${footer}_`,
  ].join("\n");
}

function aliveCard({ pingMs, speedEmoji, speedLabel, botNumber, ramRssMb, totalRamGb, loadAvg, cores, model, whisper, autoView, autoLike, likeEmoji }) {
  const { name, footer } = getBrand();
  const { time, date } = getClock();
  const cfg = getCfg();
  return [
    `*${monoCaps(name)}*`,
    `> 🟢 *${t("online")}* · ${speedEmoji} ${speedLabel} (${pingMs}ms)`,
    "",
    `*${monoCaps(t("sec_system"))}*`,
    `> *${smallcap(t("uptime"))}* ${fmtUp()} · *RAM* ${ramRssMb}MB / ${totalRamGb}GB`,
    `> *CPU* ${loadAvg} (${cores}c) · *Bot* ${botNumber}`,
    `> *${smallcap(t("mode"))}* ${cfg.workMode} · *${smallcap(t("lang"))}* ${cfg.lang.toUpperCase()} · ${time} EAT (${date})`,
    "",
    `*${monoCaps(t("sec_modules"))}*`,
    `> *${smallcap(t("ai"))}* ${model} · *${smallcap(t("voice"))}* ${whisper ? t("whisper_full") : t("api_off")}`,
    `> *${smallcap(t("status"))}* View ${autoView ? "ON" : "OFF"} · Like ${autoLike ? `ON ${likeEmoji}` : "OFF"}`,
    `> *Anti-Delete* ${cfg.antiDelete ? "ON" : "OFF"} · *Anti-Call* ${cfg.antiCall ? "ON" : "OFF"}`,
    "",
    `> _${footer}_`,
  ].join("\n");
}

module.exports = { cleanErr, monoCaps, smallcap, fmtUp, getClock, card, ok, err, info, status, startMenu, pingCard, aliveCard };
