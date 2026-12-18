const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const { chat, genImage, transcribe, hasCloudMedia, hasLocalWhisper } = require("../lib/ai");
const { startPresence, editOrReply } = require("../lib/presence");

const TMP = path.join(__dirname, "..", "tmp");
const FFMPEG = process.env.FFMPEG_BIN || "/usr/bin/ffmpeg";
const isLocalOllama = () => (process.env.AI_API_KEY || "").trim() === "ollama" && /127\.0\.0\.1|localhost/i.test(process.env.AI_BASE_URL || "");
const toMp3 = (inF, outF) => new Promise((res, rej) =>
  execFile(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-i", inF, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "32k", outF], { timeout: 30000 }, (e) => e ? rej(e) : res())
);

async function handle(ctx) {
  const { cmd, arg, jid, numericUid, msg, reply, sock, trackSent, downloadMediaMessage, saveChoice, buildSearchCard, logger } = ctx;
  const react = (e) => sock.sendMessage(jid, { react: { text: e, key: msg.key } }).catch(() => {});
  const ci = msg.message?.extendedTextMessage?.contextInfo;
  const qm = ci?.quotedMessage?.ephemeralMessage?.message || ci?.quotedMessage;

  if (cmd === "transcribe" || cmd === "stt") {
    if (!hasCloudMedia() && !hasLocalWhisper()) { await reply("ℹ️ *.transcribe* needs local Whisper or MEDIA_API_KEY in .env."); return true; }
    const target = qm ? { message: qm, key: { remoteJid: jid, id: ci.stanzaId, participant: ci.participant } } : msg;
    const isVid = !!target.message?.videoMessage, isAud = !!target.message?.audioMessage;
    if (!isVid && !isAud) { await reply("🎙️ Reply *.transcribe* to any voice note, audio, or video."); return true; }
    await react("⏳");
    const stop = startPresence(sock, jid, "recording");
    const thinkMsg = trackSent(await sock.sendMessage(jid, { text: "🎙️ *BLACKY AI*\n_Listening & transcribing..._" }, { quoted: msg }).catch(() => null));
    stop.ping();
    const stamp = `stt_${Date.now()}`, inF = path.join(TMP, `${stamp}.${isVid ? "mp4" : "ogg"}`), mp3F = path.join(TMP, `${stamp}.mp3`);
    try {
      const buf = await downloadMediaMessage(target, "buffer", {}, { logger, reuploadRequest: sock.updateMediaMessage });
      let sendBuf = buf, ext = "ogg", mime = target.message?.audioMessage?.mimetype || "audio/ogg";
      if (isVid) { fs.writeFileSync(inF, buf); await toMp3(inF, mp3F); sendBuf = fs.readFileSync(mp3F); ext = "mp3"; mime = "audio/mpeg"; }
      const text = await transcribe(sendBuf, ext, mime);
      await editOrReply(sock, jid, trackSent, msg, thinkMsg, text ? `🎙️ *TRANSCRIPT*\n\n${text.slice(0, 3800)}` : "❌ No speech detected.");
      await react("✅");
    } catch (e) { await react("❌"); await editOrReply(sock, jid, trackSent, msg, thinkMsg, `❌ Transcribe error: _${e.message.slice(0, 180)}_`); }
    finally { stop(); for (const f of [inF, mp3F]) { try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch (_) {} } }
    return true;
  }

  if (["aiimg", "imagine", "dalle"].includes(cmd)) {
    if (isLocalOllama() && !hasCloudMedia()) { await reply("ℹ️ *.aiimg* needs MEDIA_API_KEY (or OPENAI_API_KEY) in .env."); return true; }
    if (!arg) { await reply("🎨 Usage: *.aiimg <image description>*"); return true; }
    await react("🧠");
    const stop = startPresence(sock, jid, "composing");
    const thinkMsg = trackSent(await sock.sendMessage(jid, { text: "🎨 *BLACKY AI*\n_Thinking & generating image..._" }, { quoted: msg }).catch(() => null));
    stop.ping();
    try {
      const img = await genImage(arg);
      trackSent(await sock.sendMessage(jid, { image: img, caption: `🎨 *BLACKY AI*\n_${arg}_` }, { quoted: msg }));
      await editOrReply(sock, jid, trackSent, msg, thinkMsg, `✅ *Image ready!*`);
      await react("✅");
    } catch (e) { await react("❌"); await editOrReply(sock, jid, trackSent, msg, thinkMsg, `❌ Image error: _${e.message.slice(0, 180)}_`); }
    finally { stop(); }
    return true;
  }

  if (["vibe", "mood", "recommend"].includes(cmd)) {
    if (!arg) { await reply("🎶 Usage: *.vibe <mood or activity>* (e.g. *.vibe late night drive afrobeats*)"); return true; }
    await react("🧠");
    const stop = startPresence(sock, jid, "composing");
    const thinkMsg = trackSent(await sock.sendMessage(jid, { text: `🧠 *BLACKY AI*\n_Thinking of songs for "${arg}"..._` }, { quoted: msg }).catch(() => null));
    stop.ping();
    try {
      const raw = await chat({ prompt: arg, useHistory: false, system: "Recommend exactly 5 real, popular songs matching the user's vibe. Output ONLY 5 lines in the exact format: Artist - Song Title. No numbering, no quotes, no extra text." });
      const items = raw.split(/\r?\n/).map((l) => l.replace(/^\s*(?:\d+[.)]\s*|[-*•]\s*)/, "").replace(/^["']|["']$/g, "").trim()).filter(Boolean).slice(0, 5).map((title) => ({ title, duration: "", url: "" }));
      if (!items.length) throw new Error("Could not parse song list.");
      const sent = await editOrReply(sock, jid, trackSent, msg, thinkMsg, `🤖 *AI VIBE PICKER*\n\n${buildSearchCard(arg, items, "audio")}`);
      saveChoice(jid, numericUid, sent, { type: "search", items, defaultMode: "audio" });
      await react("✅");
    } catch (e) { await react("❌"); await editOrReply(sock, jid, trackSent, msg, thinkMsg, `❌ Vibe error: _${e.message.slice(0, 180)}_`); }
    finally { stop(); }
    return true;
  }
  return false;
}
module.exports = { handle };
