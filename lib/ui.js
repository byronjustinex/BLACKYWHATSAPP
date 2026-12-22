const os = require("os");

const BOT_NAME = (process.env.BOT_NAME || "𝘽𝙇𝘼𝘾𝙆𝙔-𝘽𝙊𝙏").trim();
const OWNER_NAME = (process.env.OWNER_NAME || "𝖁𝖞𝖗𝖔𝖓 𝕵𝖚𝖘𝖙𝖎𝖓𝖊𓅓").trim();
const PREFIX = (process.env.PREFIXES || ".").split(/\s+/)[0] || ".";

function formatMem(bytes) {
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(0)} MB`;
}

function fmtUp(sec = process.uptime()) {
  const s = Math.floor(sec);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const parts = [];
  if (d) parts.push(`${d}d`);
  if (h) parts.push(`${h}h`);
  parts.push(`${m}m`);
  return parts.join(" ");
}

function getClock() {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date());
}

function todayDate() {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date());
}

function cleanErr(e) {
  return String(e?.message || e || "Unknown error").slice(0, 220);
}

function monoCaps(s = "") {
  return String(s).toUpperCase();
}

function smallcap(s = "") {
  return String(s);
}

function section(title, lines = []) {
  const body = (Array.isArray(lines) ? lines : [lines])
    .filter((l) => l !== undefined && l !== null && String(l).trim() !== "")
    .map((l) => `││◦➛ ${l}`)
    .join("\n");

  return [
    "╭─────────────┈⊷",
    `│ 「 *${title}* 」`,
    "╰┬────────────┈⊷",
    "┌┤",
    body || "││◦➛ —",
    "│╰────────────┈⊷",
    "╰─────────────┈⊷",
  ].join("\n");
}

function card(title, sections = [], footer = "") {
  const out = [];
  if (Array.isArray(sections) && sections.length === 1 && !sections[0].title) {
    out.push(section(title, sections[0].lines));
  } else if (Array.isArray(sections) && sections.length) {
    out.push(`╭━━━《 ${title} 》━━━┈⊷`);
    out.push("╰━━━━━━━━━━━━━━━┈⊷");
    for (const sec of sections) {
      out.push("");
      out.push(section(sec.title || title, sec.lines || []));
    }
  } else {
    out.push(section(title, [String(sections || "")]));
  }
  if (footer) out.push(`\n*⭐️ ${footer}*`);
  return out.join("\n");
}

function ok(title, body = "") {
  const lines = Array.isArray(body) ? body : String(body).split("\n");
  return section(`✅ ${title}`, lines);
}

function err(title, body = "", tip = "") {
  const lines = Array.isArray(body) ? [...body] : String(body).split("\n");
  if (tip) lines.push(`_Tip: ${tip}_`);
  return section(`❌ ${title}`, lines);
}

function info(title, body = "") {
  const lines = Array.isArray(body) ? body : String(body).split("\n");
  return section(`✨ ${title}`, lines);
}

function status(title, body = "") {
  const lines = Array.isArray(body) ? body : String(body).split("\n");
  return section(`📡 ${title}`, lines);
}

function startMenu(opts = {}) {
  const used = formatMem(os.totalmem() - os.freemem());
  const total = formatMem(os.totalmem());
  const aiLine = opts.aiActive ? "ON" : "OFF";
  const stLine = `View:${opts.autoView ? "ON" : "OFF"} Like:${opts.autoLike ? "ON" : "OFF"}`;

  const header = [
    `╭━━━《 ${BOT_NAME} 》━━━┈⊷`,
    "┃✵╭────────────◆",
    `┃✵│ Prefix:- [ ${PREFIX} ]`,
    `┃✵│ Owner:- ${OWNER_NAME}`,
    `┃✵│ AI:- ${opts.model || "qwen2.5:7b"} (${aiLine})`,
    `┃✵│ Status:- ${stLine}`,
    `┃✵│ Uptime:- ${fmtUp(process.uptime())}`,
    `┃✵│ Mem:- ${used}/${total}`,
    `┃✵│ Time:- ${todayDate()} ${getClock()} EAT`,
    "┃✵╰────────────◆",
    "╰━━━━━━━━━━━━━━━┈⊷",
  ].join("\n");

  const blocks = [
    section("MUSIC & MEDIA", [
      "`.song` · `.video` · `.lyrics`",
      "`.tt` · `.ig` · `.fb` · `.x`",
    ]),
    section("STICKERS & AUDIO", [
      "`.s` · `.sv` · `.ttstk` · `.take`",
      "`.toimg` · `.tomp3` · `.tovn` · `.tts`",
      "`.qc` · `.attp` · `.smeme`",
    ]),
    section("GROUP & MODERATION", [
      "`.welcome` · `.goodbye` · `.antispam`",
      "`.lock` · `.unlock` · `.antilink` · `.antibadword`",
      "`.rsave` · `.get` · `.notes` · `.filter` · `.rules`",
      "`.warn` · `.warns` · `.resetwarn` · `.purge`",
      "`.kick` · `.add` · `.promote` · `.demote`",
      "`.mute` · `.unmute` · `.automute` · `.autounmute`",
      "`.foreigners` · `.revoke` · `.disp7` · `.tagall`",
    ]),
    section("GAMES & FUN", [
      "`.wc` · `.hm` · `.ttt` · `.scramble`",
      "`.lyricquiz` · `.quiz` · `.gamestop`",
      "`.truth` · `.dare` · `.wyr` · `.ship` · `.joke`",
    ]),
    section("UTILITIES & AI", [
      "`.ai` · `.tr` · `.summarize` · `.rewrite`",
      "`.remind` · `.calc` · `.wiki` · `.define`",
      "`.movie` · `.advice` · `.apk` · `.fancy`",
      "`.news` · `.url` · `.getpp` · `.qr` · `.weather` · `.currency`",
    ]),
    section("SYSTEM & OWNER", [
      "`.ping` · `.alive` · `.owner` · `.repo`",
      "`.mode` · `.addsudo` · `.cleartmp` · `.update`",
    ]),
  ];

  return `${header}\n\n${blocks.join("\n\n")}\n\n*⭐️ 𝐏𝐨𝐰𝐞𝐫𝐞𝐝 𝐛𝐲 ${BOT_NAME}*`;
}

function pingCard(ms = 0) {
  return section("⚡ PONG!", [
    `Latency: *${ms}ms*`,
    `Uptime: *${fmtUp(process.uptime())}*`,
    `Mem: *${formatMem(os.totalmem() - os.freemem())}/${formatMem(os.totalmem())}*`,
  ]);
}

function aliveCard(opts = {}) {
  return section(`🟢 ${BOT_NAME} ALIVE`, [
    `Uptime: *${fmtUp(process.uptime())}*`,
    `Time: *${todayDate()} ${getClock()} EAT*`,
    `Mode: *${opts.mode || process.env.WORK_TYPE || "private"}*`,
  ]);
}

module.exports = {
  cleanErr,
  monoCaps,
  smallcap,
  fmtUp,
  getClock,
  card,
  ok,
  err,
  info,
  status,
  startMenu,
  pingCard,
  aliveCard,
  menu: startMenu,
  section,
};
