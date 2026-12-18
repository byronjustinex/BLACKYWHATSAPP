const ui = require("../lib/ui");
const { getFakeVCard } = require("../lib/fakevCard");
const { findBrandImage } = require("../lib/branding");
const safeCtx = (o) => { try { return require("../lib/links").getChannelContext(o); } catch (_) { return undefined; } };

async function handle({ cmd, jid, numericUid, msg, reply, sock, trackSent }) {
  if (!["start", "menu", "help", "cmds", "commands", "home"].includes(cmd)) return false;
  let sc = { autoView: false, autoLike: false, likeEmoji: "❤️" }, cached = 0, aiActive = false, whisper = false;
  try { const st = require("../lib/status"); sc = st.getCfg(); cached = st.listStatuses(60).length; } catch (_) {}
  try { aiActive = require("../lib/ai_session").isAutoChat(jid, numericUid); } catch (_) {}
  try { whisper = Boolean(require("../lib/ai").hasLocalWhisper?.()); } catch (_) {}
  const caption = ui.startMenu({
    model: (process.env.AI_MODEL || "qwen2.5:7b").trim(),
    whisper, aiActive, autoView: sc.autoView, autoLike: sc.autoLike, likeEmoji: sc.likeEmoji, cached,
  });
  const quoted = process.env.USE_FAKE_VCARD === "1" ? getFakeVCard() : msg;
  const ctxInfo = safeCtx({ title: `${(process.env.BOT_NAME || "BLACKY BOT").trim()} • Official Channel`, body: "Follow for updates" });
  const img = findBrandImage("MENU_IMAGE_URL");
  if (img) {
    try { trackSent(await sock.sendMessage(jid, { image: img, caption, ...(ctxInfo ? { contextInfo: ctxInfo } : {}) }, { quoted })); return true; }
    catch (e) { console.error("[menu img err]", e?.message || e); }
  }
  await sock.sendMessage(jid, { text: caption, ...(ctxInfo ? { contextInfo: ctxInfo } : {}) }, { quoted }).then(trackSent).catch(() => reply(caption));
  return true;
}
module.exports = { handle, findBanner: findBrandImage };
