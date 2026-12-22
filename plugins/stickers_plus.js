const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const { downloadContentFromMessage } = require("@whiskeysockets/baileys");
const ui = require("../lib/ui");

const CMDS = ["quotely", "qc", "attp", "smeme"];

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    execFile("ffmpeg", args, { timeout: 25000 }, (err, _out, stderr) => {
      if (err) return reject(new Error(stderr || err.message));
      resolve();
    });
  });
}

function getQuotedText(msg) {
  const q = msg?.message?.extendedTextMessage?.contextInfo?.quotedMessage;
  if (!q) return "";
  return (
    q.conversation ||
    q.extendedTextMessage?.text ||
    q.imageMessage?.caption ||
    q.videoMessage?.caption ||
    ""
  ).trim();
}

async function downloadQuotedImage(msg) {
  const q = msg?.message?.extendedTextMessage?.contextInfo?.quotedMessage;
  const inner = q?.ephemeralMessage?.message || q?.viewOnceMessage?.message || q;
  if (!inner?.imageMessage) return null;
  const stream = await downloadContentFromMessage(inner.imageMessage, "image");
  const chunks = [];
  for await (const c of stream) chunks.push(c);
  return Buffer.concat(chunks);
}

async function imageToSticker(buf, sock, jid, msg) {
  const tmpIn = path.join(os.tmpdir(), `stk_in_${Date.now()}.png`);
  const tmpOut = path.join(os.tmpdir(), `stk_out_${Date.now()}.webp`);
  try {
    fs.writeFileSync(tmpIn, buf);
    await runFfmpeg([
      "-y", "-i", tmpIn,
      "-vf", "scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000",
      "-c:v", "libwebp", "-lossless", "1", "-q:v", "75", "-loop", "0", "-an", tmpOut,
    ]);
    await sock.sendMessage(jid, { sticker: fs.readFileSync(tmpOut) }, { quoted: msg });
  } finally {
    try { fs.unlinkSync(tmpIn); } catch {}
    try { fs.unlinkSync(tmpOut); } catch {}
  }
}

async function handle({ cmd, arg, jid, msg, reply, sock }) {
  if (!CMDS.includes(cmd)) return false;

  // --- .quotely / .qc ---
  if (cmd === "quotely" || cmd === "qc") {
    const text = (arg || "").trim() || getQuotedText(msg);
    if (!text) {
      await reply(ui.info("USAGE", "Reply to a message with `.qc` or type `.qc Hello world`."));
      return true;
    }
    try {
      const ctx = msg?.message?.extendedTextMessage?.contextInfo;
      const authorName = ctx?.participant
        ? ctx.participant.split("@")[0]
        : (msg?.pushName || "User");
      const r = await fetch("https://bot.lyo.su/quote/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(12000),
        body: JSON.stringify({
          type: "quote",
          format: "png",
          backgroundColor: "#1b1429",
          width: 512,
          height: 512,
          scale: 2,
          messages: [{
            entities: [],
            avatar: true,
            from: { id: 1, name: authorName, photo: { url: "" } },
            text: text.slice(0, 220),
            replyMessage: {},
          }],
        }),
      });
      const json = await r.json();
      const b64 = json?.result?.image;
      if (!b64) throw new Error("Quote API did not return an image.");
      await imageToSticker(Buffer.from(b64, "base64"), sock, jid, msg);
    } catch (e) {
      await reply(ui.err("QUOTELY FAILED", e.message));
    }
    return true;
  }

  // --- .attp <text> ---
  if (cmd === "attp") {
    const text = (arg || "").trim();
    if (!text) {
      await reply(ui.info("USAGE", "Example: `.attp BLACKY BOT`"));
      return true;
    }
    const tmpOut = path.join(os.tmpdir(), `attp_${Date.now()}.webp`);
    try {
      const safe = text.slice(0, 40).replace(/[':\\]/g, "");
      await runFfmpeg([
        "-y", "-f", "lavfi", "-i", "color=c=black@0.0:s=512x512:d=2:r=10",
        "-vf", `format=rgba,drawtext=text='${safe}':fontsize=58:fontcolor=white:x=(w-text_w)/2:y=(h-text_h)/2:borderw=4:bordercolor=0x00ffff`,
        "-c:v", "libwebp", "-lossless", "0", "-q:v", "70", "-loop", "0", "-an", tmpOut,
      ]);
      await sock.sendMessage(jid, { sticker: fs.readFileSync(tmpOut) }, { quoted: msg });
    } catch (e) {
      await reply(ui.err("ATTP FAILED", e.message, "Ensure ffmpeg has libfreetype (drawtext) enabled."));
    } finally {
      try { fs.unlinkSync(tmpOut); } catch {}
    }
    return true;
  }

  // --- .smeme <top|bottom> ---
  if (cmd === "smeme") {
    const raw = (arg || "").trim();
    const imgBuf = await downloadQuotedImage(msg);
    if (!imgBuf || !raw) {
      await reply(ui.info("USAGE", "Reply to an *image* with `.smeme Top text|Bottom text`."));
      return true;
    }
    const [topRaw, botRaw] = raw.split("|").map((s) => (s || "").trim().slice(0, 32).replace(/[':\\]/g, ""));
    const tmpIn = path.join(os.tmpdir(), `smeme_in_${Date.now()}.jpg`);
    const tmpOut = path.join(os.tmpdir(), `smeme_out_${Date.now()}.webp`);
    try {
      fs.writeFileSync(tmpIn, imgBuf);
      const filters = ["scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000"];
      if (topRaw) filters.push(`drawtext=text='${topRaw}':fontsize=44:fontcolor=white:borderw=3:bordercolor=black:x=(w-text_w)/2:y=24`);
      if (botRaw) filters.push(`drawtext=text='${botRaw}':fontsize=44:fontcolor=white:borderw=3:bordercolor=black:x=(w-text_w)/2:y=h-text_h-24`);
      await runFfmpeg(["-y", "-i", tmpIn, "-vf", filters.join(","), "-c:v", "libwebp", "-lossless", "1", "-q:v", "75", "-loop", "0", "-an", tmpOut]);
      await sock.sendMessage(jid, { sticker: fs.readFileSync(tmpOut) }, { quoted: msg });
    } catch (e) {
      await reply(ui.err("SMEME FAILED", e.message));
    } finally {
      try { fs.unlinkSync(tmpIn); } catch {}
      try { fs.unlinkSync(tmpOut); } catch {}
    }
    return true;
  }

  return true;
}

module.exports = { handle };
