const fs = require("fs");
const path = require("path");
const ASSETS = path.join(__dirname, "..", "assets");
const FILES = ["logo.jpg", "logo.jpeg", "logo.png", "logo.webp", "banner.jpg", "banner.png"];

function findBrandImage(envKey = "") {
  for (const k of envKey ? [envKey, "BOT_LOGO_URL"] : ["BOT_LOGO_URL"]) {
    const u = (process.env[k] || "").trim();
    if (/^https?:\/\//i.test(u)) return { url: u };
  }
  for (const f of FILES) {
    const p = path.join(ASSETS, f);
    if (fs.existsSync(p)) {
      const b = fs.readFileSync(p);
      if (b.length) return b;
    }
  }
  return null;
}

async function measurePingMs(sock, { jid = "", msgKey = null } = {}) {
  const t0 = Date.now();
  if (msgKey && jid) {
    try { await sock.sendMessage(jid, { react: { text: "🏓", key: msgKey } }); return Math.max(1, Date.now() - t0); } catch (_) {}
  }
  try {
    const id = sock.generateMessageTag ? sock.generateMessageTag() : `p${Date.now()}`;
    await Promise.race([
      sock.query({ tag: "iq", attrs: { to: "s.whatsapp.net", type: "get", xmlns: "w:p", id }, content: [{ tag: "ping", attrs: {} }] }),
      new Promise((_, r) => setTimeout(() => r(new Error("timeout")), 3000)),
    ]);
  } catch (_) {}
  return Math.max(1, Date.now() - t0);
}

module.exports = { ASSETS_DIR: ASSETS, findBrandImage, measurePingMs };
