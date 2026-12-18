const os = require("os");
const ui = require("../lib/ui");
const { editOrReply } = require("../lib/presence");
const { getFakeVCard } = require("../lib/fakevCard");
const { findBrandImage, measurePingMs } = require("../lib/branding");

const tierOf = (ms) => ms < 250 ? { emoji: "🟢", label: "Fast", react: "✅" } : ms < 600 ? { emoji: "🟠", label: "Good", react: "⚠️" } : { emoji: "🟡", label: "Slow", react: "🐌" };

async function handle({ cmd, jid, msg, reply, sock, trackSent }) {
  const react = (e) => sock.sendMessage(jid, { react: { text: e, key: msg.key } }).catch(() => {});

  if (["ping", "p", "speed"].includes(cmd)) {
    const img = findBrandImage("PING_IMAGE_URL") || findBrandImage("MENU_IMAGE_URL");
    if (img) {
      const ms = await measurePingMs(sock, { jid, msgKey: msg.key });
      const t = tierOf(ms);
      try {
        trackSent(await sock.sendMessage(jid, { image: img, caption: ui.pingCard(ms, t.emoji, t.label) }, { quoted: msg }));
        await react(t.react);
        return true;
      } catch (e) { console.error("[ping img err]", e?.message || e); }
    }
    const t0 = Date.now();
    const sent = trackSent(await sock.sendMessage(jid, { text: "🏓 *Pinging...*" }, { quoted: msg }).catch(() => null));
    const ms = Date.now() - t0, t = tierOf(ms);
    await editOrReply(sock, jid, trackSent, msg, sent, ui.pingCard(ms, t.emoji, t.label));
    await react(t.react);
    return true;
  }

  if (["alive", "sys", "uptime", "botinfo", "stats"].includes(cmd)) {
    const ms = await measurePingMs(sock, { jid, msgKey: msg.key });
    const t = tierOf(ms);
    let sc = { autoView: false, autoLike: false, likeEmoji: "❤️" }, whisper = false;
    try { sc = require("../lib/status").getCfg(); } catch (_) {}
    try { whisper = Boolean(require("../lib/ai").hasLocalWhisper?.()); } catch (_) {}
    const caption = ui.aliveCard({
      pingMs: ms, speedEmoji: t.emoji, speedLabel: t.label,
      botNumber: (sock.user?.id || "").split(":")[0] || "Linked",
      ramRssMb: (process.memoryUsage().rss / 1048576).toFixed(1),
      totalRamGb: (os.totalmem() / 1073741824).toFixed(1),
      loadAvg: os.loadavg()[0].toFixed(2), cores: os.cpus().length || 1,
      model: (process.env.AI_MODEL || "qwen2.5:7b").trim(),
      whisper, autoView: sc.autoView, autoLike: sc.autoLike, likeEmoji: sc.likeEmoji,
    });
    const quoted = process.env.USE_FAKE_VCARD === "1" ? getFakeVCard() : msg;
    const img = findBrandImage("ALIVE_IMG") || findBrandImage("MENU_IMAGE_URL");
    if (img) {
      try {
        trackSent(await sock.sendMessage(jid, { image: img, caption }, { quoted }));
        await react(t.react);
        return true;
      } catch (e) { console.error("[alive img err]", e?.message || e); }
    }
    await reply(caption);
    await react(t.react);
    return true;
  }
  return false;
}
module.exports = { handle };
