const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const { downloadContentFromMessage } = require("@whiskeysockets/baileys");
const ui = require("../lib/ui");

const CMDS = ["tovn", "tts"];

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    execFile("ffmpeg", args, { timeout: 30000 }, (err, _out, stderr) => {
      if (err) return reject(new Error(stderr || err.message));
      resolve();
    });
  });
}

async function downloadQuotedMedia(msg) {
  const ctx = msg?.message?.extendedTextMessage?.contextInfo;
  const q = ctx?.quotedMessage;
  if (!q) return null;
  const inner = q.ephemeralMessage?.message || q.viewOnceMessage?.message || q;
  let type = null;
  let media = null;
  if (inner.audioMessage) { type = "audio"; media = inner.audioMessage; }
  else if (inner.videoMessage) { type = "video"; media = inner.videoMessage; }
  if (!media) return null;
  const stream = await downloadContentFromMessage(media, type);
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return { buf: Buffer.concat(chunks), type };
}

async function handle({ cmd, arg, jid, msg, reply, sock }) {
  if (!CMDS.includes(cmd)) return false;

  // --- .tovn: Audio/Video -> WhatsApp Voice Note (PTT) ---
  if (cmd === "tovn") {
    const tmpIn = path.join(os.tmpdir(), `tovn_in_${Date.now()}`);
    const tmpOut = path.join(os.tmpdir(), `tovn_out_${Date.now()}.ogg`);
    try {
      const dl = await downloadQuotedMedia(msg);
      if (!dl) {
        await reply(ui.info("USAGE", "Reply to an *audio* or *video* message with `.tovn` to convert it into a voice note."));
        return true;
      }
      fs.writeFileSync(tmpIn, dl.buf);
      await runFfmpeg(["-y", "-i", tmpIn, "-vn", "-c:a", "libopus", "-b:a", "64k", "-ac", "1", "-ar", "48000", tmpOut]);
      const pttBuf = fs.readFileSync(tmpOut);
      await sock.sendMessage(jid, { audio: pttBuf, mimetype: "audio/ogg; codecs=opus", ptt: true }, { quoted: msg });
    } catch (e) {
      await reply(ui.err("TOVN FAILED", e.message, "Make sure ffmpeg is installed on the VPS."));
    } finally {
      try { fs.unlinkSync(tmpIn); } catch {}
      try { fs.unlinkSync(tmpOut); } catch {}
    }
    return true;
  }

  // --- .tts: Text -> WhatsApp Voice Note ---
  if (cmd === "tts") {
    const text = (arg || "").trim();
    if (!text) {
      await reply(ui.info("USAGE", "Example: `.tts Hello everyone, welcome to the group!`"));
      return true;
    }
    if (text.length > 200) {
      await reply(ui.info("TOO LONG", "Keep `.tts` text under *200 characters*."));
      return true;
    }
    const tmpMp3 = path.join(os.tmpdir(), `tts_${Date.now()}.mp3`);
    const tmpOgg = path.join(os.tmpdir(), `tts_${Date.now()}.ogg`);
    try {
      const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=en&q=${encodeURIComponent(text)}`;
      const r = await fetch(ttsUrl, { signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error("TTS service unavailable.");
      fs.writeFileSync(tmpMp3, Buffer.from(await r.arrayBuffer()));
      await runFfmpeg(["-y", "-i", tmpMp3, "-c:a", "libopus", "-b:a", "48k", "-ac", "1", "-ar", "48000", tmpOgg]);
      await sock.sendMessage(jid, { audio: fs.readFileSync(tmpOgg), mimetype: "audio/ogg; codecs=opus", ptt: true }, { quoted: msg });
    } catch (e) {
      await reply(ui.err("TTS FAILED", e.message));
    } finally {
      try { fs.unlinkSync(tmpMp3); } catch {}
      try { fs.unlinkSync(tmpOgg); } catch {}
    }
    return true;
  }

  return true;
}

module.exports = { handle };
