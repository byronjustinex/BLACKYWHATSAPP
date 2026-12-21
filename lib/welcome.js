const fs = require("fs");
const path = require("path");
const ui = require("./ui");
const { findBrandImage, measurePingMs } = require("./branding");
const STATE = path.join(__dirname, "..", "welcome_state.json");
const inFlight = new Set();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (j) => String(j || "").replace(/:\d+@/, "@").trim();
const safeLinks = () => { try { return require("./links").getLinks(); } catch (_) { return []; } };
const safeCtx = (o) => { try { return require("./links").getChannelContext(o); } catch (_) { return undefined; } };
const vSafe = (s) => String(s || "").replace(/[\\;,\r\n]/g, " ").trim();
const tierOf = (ms) => ms < 250 ? { emoji: "🟢", label: "Fast" } : ms < 600 ? { emoji: "🟠", label: "Good" } : { emoji: "🟡", label: "Slow" };

const FB = {
  ownerName: "𝖁𝖞𝖗𝖔𝖓 𝕵𝖚𝖘𝖙𝖎𝖓𝖊𓅓", ownerNum: "17282260157",
  ownerEmail: "byronjustinex@gmail.com", ownerBio: "Creator of BLACKY WhatsApp Bot",
  links: [
    { icon: "📢", label: "WhatsApp Channel", url: "https://whatsapp.com/channel/0029VbBlYJI3AzNJtZ2Ud01r" },
    { icon: "✈️", label: "Telegram Channel", url: "https://t.me/blackytechx" },
    { icon: "💬", label: "Telegram Group", url: "https://t.me/blackytechh" },
    { icon: "▶️", label: "YouTube", url: "https://www.youtube.com/@byronjustinex" },
    { icon: "🐙", label: "GitHub", url: "https://github.com/byronjustinex" },
  ],
};

function readSt() { try { return JSON.parse(fs.readFileSync(STATE, "utf8")) || {}; } catch (_) { return {}; } }
function saveSt(j) { const s = readSt(); s[j] = new Date().toISOString(); fs.writeFileSync(STATE, JSON.stringify(s, null, 2) + "\n"); }

function buildOwner() {
  const bot = (process.env.BOT_NAME || "BLACKY BOT").trim();
  const name = (process.env.OWNER_NAME || FB.ownerName).trim();
  const num = String(process.env.OWNER_NUMBER || FB.ownerNum).replace(/\D/g, "");
  const email = (process.env.OWNER_EMAIL || FB.ownerEmail).trim();
  const bio = (process.env.OWNER_BIO || FB.ownerBio).trim();
  const links = safeLinks().length ? safeLinks() : FB.links;
  const info = [name && `👤 *Owner:* ${name}`, num.length >= 7 && `📞 *WhatsApp:* https://wa.me/${num}`, email && `✉️ *Email:* ${email}`, bio && `📝 _${bio}_`].filter(Boolean);
  const text = ui.card(`👑 *${bot} • OWNER*`, [{ lines: info }, { title: "*CHANNELS & LINKS*", lines: links.map((l) => `${l.icon} *${l.label}:* ${l.url}`) }], "_Follow for updates & support._");
  const dn = vSafe(name || `${bot} Owner`);
  const vcard = num.length >= 7 ? ["BEGIN:VCARD", "VERSION:3.0", `FN:${dn}`, `ORG:${vSafe(bot)};`, `TEL;type=CELL;type=VOICE;waid=${num}:${num}`, ...(email ? [`EMAIL:${vSafe(email)}`] : []), "END:VCARD"].join("\n") : "";
  return { text, vcard, dn, ctxInfo: safeCtx({ title: `${bot} • Connected`, body: `Created by ${name}` }) };
}

async function sendConnectWelcome(sock, { force = false, trackSent = null, delayMs = 2500 } = {}) {
  const mode = String(process.env.WELCOME_ON_CONNECT || "first").toLowerCase();
  if (!force && /^(0|off|false)$/.test(mode)) return false;
  if (delayMs > 0) await sleep(delayMs);
  const self = norm(sock?.user?.id);
  if (!self || !self.includes("@") || inFlight.has(self)) return false;
  if (!force && mode !== "always" && readSt()[self]) return false;
  inFlight.add(self);
  const tr = (r) => { if (r && typeof trackSent === "function") trackSent(r); };
  try {
    const img = findBrandImage("PING_IMAGE_URL") || findBrandImage("MENU_IMAGE_URL");
    const ms = await measurePingMs(sock, { jid: self });
    const t = tierOf(ms);
    const lid = norm(sock?.user?.lid);
    let target = self;
    const sendSelf = async (payload) => {
      try { return await sock.sendMessage(target, payload); }
      catch (err) {
        if (lid && target !== lid) {
          target = lid;
          return await sock.sendMessage(target, payload);
        }
        throw err;
      }
    };
    if (img) tr(await sendSelf({ image: img, caption: ui.pingCard(ms, t.emoji, t.label) }));
    else tr(await sendSelf({ text: ui.pingCard(ms, t.emoji, t.label) }));
    await sleep(600);
    const o = buildOwner();
    if (o.vcard) try { tr(await sendSelf({ contacts: { displayName: o.dn, contacts: [{ vcard: o.vcard }] } })); } catch (_) {}
    tr(await sendSelf({ text: o.text, ...(o.ctxInfo ? { contextInfo: o.ctxInfo } : {}) }));
    await sleep(600);
    const p = (process.env.PREFIX || ".").trim();
    tr(await sendSelf({ text: ui.card(`🚀 *${(process.env.BOT_NAME || "BLACKY BOT").trim()} CONNECTED*`, [{ lines: [`Send *${p}start* (or *${p}menu*) here to view all bot functions.`] }], `_Keep this chat as your bot control panel._`) }));
    saveSt(self);
    return true;
  } catch (e) { console.error("[welcome err]", e?.message || e); return false; }
  finally { inFlight.delete(self); }
}

module.exports = { sendConnectWelcome };
