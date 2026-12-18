const { PERSONAS, getPersona, setPersona, clearHistory, chat, transcribe, hasCloudMedia, hasVision, hasLocalWhisper } = require("../lib/ai");
const { startPresence, editOrReply } = require("../lib/presence");
const ui = require("../lib/ui");
const { markAiMsg, isAutoChat, setAutoChat, clearSession } = require("../lib/ai_session");
const EXIT_CMDS = ["exit", "exitai", "stopai", "leaveai"];
const EXIT_RE = /^(?:exit|quit|leave|exit\s+ai|stop\s+ai|leave\s+ai|bye\s+ai)[.!?\s]*$/i;
const unwrap = (m) => m?.ephemeralMessage?.message || m?.viewOnceMessage?.message || m?.viewOnceMessageV2?.message || m;
const isLocalOllama = () => (process.env.AI_API_KEY || "").trim() === "ollama" && /127\.0\.0\.1|localhost/i.test(process.env.AI_BASE_URL || "");
const hasCloud = () => typeof hasCloudMedia === "function" && hasCloudMedia();
const canVision = () => typeof hasVision === "function" && hasVision();
const hasWhisper = () => typeof hasLocalWhisper === "function" && hasLocalWhisper();
const getQuoted = (msg, jid) => {
  const ci = msg.message?.extendedTextMessage?.contextInfo, qm = unwrap(ci?.quotedMessage);
  if (!qm) return null;
  const text = qm.conversation || qm.extendedTextMessage?.text || qm.imageMessage?.caption || qm.videoMessage?.caption || "";
  return { message: qm, key: { remoteJid: jid, id: ci.stanzaId, participant: ci.participant }, text: text.trim() };
};

async function handle(ctx) {
  const { cmd, arg, jid, numericUid, msg, reply, sock, trackSent, downloadMediaMessage, logger, aiAuto } = ctx;
  const key = `${jid}:${numericUid}`, q = getQuoted(msg, jid);
  const react = (e) => sock.sendMessage(jid, { react: { text: e, key: msg.key } }).catch(() => {});

  if (cmd === "tools" || cmd === "aimenu") {
    await reply(ui.card("🤖 *BLACKY AI & TOOLKIT*", [
      { title: "💬 *LIVE CHAT*", lines: ["• *ai* / *.ai* — Enter live AI chat", "• *exit* / *.exit* — Leave chat mode", "• *.resetai* — Clear memory & exit"] },
      { title: "🧠 *SMART TOOLS*", lines: ["• *.ai* <prompt> • *.vibe* <mood>", "• *.tr* <lang> • *.summarize* • *.rewrite* <tone>", `• *.persona* <${Object.keys(PERSONAS).join("|")}>`] },
      { title: "🛡️ *RULES & MEDIA*", lines: ["• *.rules* • *.addrule* • *.guard* • *.testai*", "• *.transcribe* — Offline Whisper voice → text", "• *.aiimg* <prompt> _(needs API key)_"] },
    ], "_Send *.menu* for Music, Stickers & Status._"));
    return true;
  }
  if (cmd === "resetai" || cmd === "clearai") { clearHistory(key); clearSession(jid, numericUid); await reply("🧹 Cleared AI memory and exited chat mode."); return true; }
  if (EXIT_CMDS.includes(cmd)) {
    const was = clearSession(jid, numericUid);
    await reply(was ? "👋 *Exited AI Chat Mode.*\nType *ai* or *.ai* anytime to jump back in.\n_(Use *.resetai* to also clear memory.)_" : "ℹ️ AI Chat Mode is already off. Type *ai* or *.ai* to start.");
    return true;
  }
  if (cmd === "aichat") {
    const v = arg.toLowerCase();
    if (v !== "on" && v !== "off") { await reply("💬 Usage: *.aichat on* or *.aichat off*"); return true; }
    setAutoChat(jid, numericUid, v === "on");
    await reply(v === "on" ? "🤖 *AI Chat Mode ON* — reply naturally without *.ai*.\nType *exit* or *.exit* to leave." : "👋 *AI Chat Mode OFF.*");
    return true;
  }
  if (cmd === "persona") {
    const mode = arg.toLowerCase();
    if (!mode || !setPersona(key, mode)) { await reply(`🎭 *Current:* ${getPersona(key)}\nOptions: *.persona <${Object.keys(PERSONAS).join("|")}>*`); return true; }
    clearHistory(key); await reply(`🎭 Switched to *${mode}* (memory reset).`); return true;
  }
  if (["ai", "gpt", "ask", "chatgpt"].includes(cmd)) {
    if (aiAuto && EXIT_RE.test(arg.trim())) {
      clearSession(jid, numericUid);
      await reply("👋 *Exited AI Chat Mode.*\nType *ai* or *.ai* anytime to jump back in.\n_(Use *.resetai* to also clear memory.)_");
      return true;
    }
    const cur = unwrap(msg.message);
    const imgTarget = cur?.imageMessage ? { message: cur, key: msg.key } : (q?.message?.imageMessage ? q : null);
    const audTarget = q?.message?.audioMessage ? q : (cur?.audioMessage ? { message: cur, key: msg.key } : null);
    if (!arg && !q && !imgTarget && !audTarget) {
      if (isAutoChat(jid, numericUid)) { await reply("🤖 *Already in AI Chat Mode* — just type naturally!\nType *exit* or *.exit* anytime to leave."); return true; }
      setAutoChat(jid, numericUid, true);
      await reply(ui.card("🤖 *BLACKY AI • CHAT MODE ON*", [{ lines: ["Reply naturally without *.ai* — I'll answer here.", "• *exit* / *.exit* → Leave chat mode", "• *.resetai* → Clear memory & exit", "• *.song* / *.video* → Music works anytime"] }], "_Ask me anything in English, Swahili, or Sheng._"));
      return true;
    }
    if (audTarget && !hasCloud() && !hasWhisper()) { await reply("ℹ️ Voice needs local Whisper or MEDIA_API_KEY in .env."); return true; }
    if (imgTarget && isLocalOllama() && !canVision()) { await reply("ℹ️ Photo vision needs MEDIA_API_KEY (or OPENAI_API_KEY) in .env — local text & voice run free."); return true; }
    await react("🧠");
    const stop = startPresence(sock, jid, "composing");
    const statusText = imgTarget ? "🧠 *BLACKY AI*\n_Thinking & analyzing image..._" : audTarget ? "🎙️ *BLACKY AI*\n_Listening & thinking..._" : "🧠 *BLACKY AI*\n_Thinking..._";
    const thinkMsg = trackSent(await sock.sendMessage(jid, { text: statusText }, { quoted: msg }).catch(() => null));
    stop.ping();
    try {
      let prompt = arg, imageBuf = null, imageMime = "image/jpeg", prefix = "";
      if (audTarget) {
        const abuf = await downloadMediaMessage(audTarget, "buffer", {}, { logger, reuploadRequest: sock.updateMediaMessage });
        const tr = await transcribe(abuf, "ogg", audTarget.message.audioMessage.mimetype || "audio/ogg");
        prefix = `🎙️ _"${tr.slice(0, 300)}"_\n\n`; prompt = arg ? `${arg}\n\nVoice note: "${tr}"` : tr;
      } else if (imgTarget) {
        imageBuf = await downloadMediaMessage(imgTarget, "buffer", {}, { logger, reuploadRequest: sock.updateMediaMessage });
        imageMime = imgTarget.message.imageMessage.mimetype || "image/jpeg";
      } else if (q?.text) prompt = arg ? `${arg}\n\nReferenced:\n"""${q.text.slice(0, 3000)}"""` : q.text;
      const ans = await chat({ key, prompt, imageBuf, imageMime });
      markAiMsg(jid, numericUid, await editOrReply(sock, jid, trackSent, msg, thinkMsg, `${prefix}${ans.slice(0, 4000)}`));
      await react("✅");
    } catch (e) { await react("❌"); await editOrReply(sock, jid, trackSent, msg, thinkMsg, `❌ AI error: _${e.message.slice(0, 180)}_`); }
    finally { stop(); }
    return true;
  }
  if (["tr", "translate", "summarize", "tldr", "rewrite"].includes(cmd)) {
    let sys = "", input = "";
    if (cmd === "tr" || cmd === "translate") {
      const [lang, ...rest] = arg.split(/\s+/); input = rest.join(" ").trim() || q?.text || "";
      if (!lang || !input) { await reply("🌍 Usage: *.tr <lang> <text>* (or reply to a message)"); return true; }
      sys = `Translate accurately into ${lang}. Reply with only the translation.`;
    } else if (cmd === "summarize" || cmd === "tldr") {
      input = arg || q?.text || "";
      if (!input) { await reply("📝 Usage: *.summarize <text>* (or reply to a message)"); return true; }
      sys = "Summarize into 3-5 crisp bullet points for WhatsApp.";
    } else {
      const [tone, ...rest] = arg.split(/\s+/); input = rest.join(" ").trim() || q?.text || "";
      if (!tone || !input) { await reply("✍️ Usage: *.rewrite <formal|casual|short|fix> <text>*"); return true; }
      sys = `Rewrite with tone/goal "${tone}". Preserve meaning and return only the rewritten text.`;
    }
    await react("🧠");
    const stop = startPresence(sock, jid, "composing");
    const thinkMsg = trackSent(await sock.sendMessage(jid, { text: "🧠 *BLACKY AI*\n_Thinking..._" }, { quoted: msg }).catch(() => null));
    stop.ping();
    try { await editOrReply(sock, jid, trackSent, msg, thinkMsg, (await chat({ prompt: input.slice(0, 4000), system: sys, useHistory: false })).slice(0, 3500)); await react("✅"); }
    catch (e) { await react("❌"); await editOrReply(sock, jid, trackSent, msg, thinkMsg, `❌ AI error: _${e.message.slice(0, 180)}_`); }
    finally { stop(); }
    return true;
  }
  return false;
}
module.exports = { handle };
