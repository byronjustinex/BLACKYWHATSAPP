const crypto = require("crypto");
const ui = require("../lib/ui");

const CMDS = ["take", "steal", "wm", "rebrand"];

function unwrap(m) {
  let cur = m;
  for (let i = 0; i < 6 && cur; i++) {
    const next = cur.ephemeralMessage?.message || cur.viewOnceMessage?.message || cur.viewOnceMessageV2?.message || cur.viewOnceMessageV2Extension?.message;
    if (!next) break;
    cur = next;
  }
  return cur;
}

function getCtx(m) {
  const u = unwrap(m);
  return u?.extendedTextMessage?.contextInfo || null;
}

function getDims(chunks) {
  const vp8l = chunks.find((c) => c.id === "VP8L");
  if (vp8l && vp8l.data.length >= 5 && vp8l.data[0] === 0x2f) {
    const v = vp8l.data.readUInt32LE(1);
    return { width: (v & 0x3fff) + 1, height: ((v >> 14) & 0x3fff) + 1, hasAlpha: Boolean((v >> 28) & 1) };
  }
  const vp8 = chunks.find((c) => c.id === "VP8 ");
  if (vp8 && vp8.data.length >= 10 && vp8.data[3] === 0x9d && vp8.data[4] === 0x01 && vp8.data[5] === 0x2a) {
    return { width: vp8.data.readUInt16LE(6) & 0x3fff, height: vp8.data.readUInt16LE(8) & 0x3fff, hasAlpha: false };
  }
  return { width: 512, height: 512, hasAlpha: false };
}

function writeExif(webpBuf, pack, author, emojis = ["🔥"]) {
  if (webpBuf.length < 12 || webpBuf.subarray(0, 4).toString("ascii") !== "RIFF" || webpBuf.subarray(8, 12).toString("ascii") !== "WEBP") {
    throw new Error("Input is not a valid WebP sticker.");
  }
  const chunks = [];
  let off = 12;
  while (off + 8 <= webpBuf.length) {
    const id = webpBuf.subarray(off, off + 4).toString("ascii");
    const sz = webpBuf.readUInt32LE(off + 4);
    const start = off + 8;
    const end = Math.min(webpBuf.length, start + sz);
    if (id !== "EXIF") chunks.push({ id, data: Buffer.from(webpBuf.subarray(start, end)) });
    off = start + sz + (sz % 2);
  }

  let vp8x = chunks.find((c) => c.id === "VP8X");
  if (vp8x && vp8x.data.length >= 10) {
    vp8x.data[0] |= 0x08;
  } else {
    const { width, height, hasAlpha } = getDims(chunks);
    const d = Buffer.alloc(10);
    d[0] = 0x08 | (hasAlpha ? 0x10 : 0);
    const w = Math.max(0, Math.min(0xffffff, width - 1));
    const h = Math.max(0, Math.min(0xffffff, height - 1));
    d[4] = w & 0xff; d[5] = (w >> 8) & 0xff; d[6] = (w >> 16) & 0xff;
    d[7] = h & 0xff; d[8] = (h >> 8) & 0xff; d[9] = (h >> 16) & 0xff;
    chunks.unshift({ id: "VP8X", data: d });
  }

  const exifAttr = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
    0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
  ]);
  const json = Buffer.from(JSON.stringify({
    "sticker-pack-id": crypto.randomBytes(16).toString("hex"),
    "sticker-pack-name": String(pack || "BLACKY PACK").slice(0, 60),
    "sticker-pack-publisher": String(author || "BLACKY BOT").slice(0, 60),
    emojis,
  }), "utf8");
  exifAttr.writeUInt32LE(json.length, 14);
  chunks.push({ id: "EXIF", data: Buffer.concat([exifAttr, json]) });

  const parts = [];
  let payloadLen = 4;
  for (const c of chunks) {
    const hdr = Buffer.alloc(8);
    hdr.write(c.id.padEnd(4, " ").slice(0, 4), 0, 4, "ascii");
    hdr.writeUInt32LE(c.data.length, 4);
    const pad = c.data.length % 2 ? Buffer.from([0]) : Buffer.alloc(0);
    parts.push(hdr, c.data, pad);
    payloadLen += 8 + c.data.length + pad.length;
  }
  const riff = Buffer.alloc(12);
  riff.write("RIFF", 0, 4, "ascii");
  riff.writeUInt32LE(payloadLen, 4);
  riff.write("WEBP", 8, 4, "ascii");
  return Buffer.concat([riff, ...parts]);
}

async function handle(ctx) {
  const { cmd, arg, jid, msg, reply, sock, trackSent, downloadMediaMessage, logger } = ctx;
  if (!CMDS.includes(cmd)) return false;
  const react = (e) => sock.sendMessage(jid, { react: { text: e, key: msg.key } }).catch(() => {});

  const ci = getCtx(msg.message);
  const qm = unwrap(ci?.quotedMessage);
  if (!qm?.stickerMessage) {
    await reply(ui.info("STICKER REBRAND (.take)", [
      "Reply `.take Pack | Author` to any sticker.",
      "Example: `.take BLACKY | My Pack`",
      "Shortcut: `.take` alone uses default BLACKY branding.",
    ]));
    return true;
  }

  const raw = arg.trim();
  const [pPart, aPart] = raw.includes("|") ? raw.split("|") : [raw, ""];
  const pack = (pPart || "").trim() || (process.env.BOT_NAME || "BLACKY BOT").trim();
  const author = (aPart || "").trim() || (process.env.OWNER_NAME || "BLACKY").trim();

  await react("⏳");
  try {
    const target = { key: { remoteJid: ci.remoteJid || jid, id: ci.stanzaId, participant: ci.participant }, message: qm };
    const buf = await downloadMediaMessage(target, "buffer", {}, { logger, reuploadRequest: sock.updateMediaMessage });
    const out = writeExif(buf, pack, author);
    trackSent(await sock.sendMessage(jid, { sticker: out }, { quoted: msg }));
    await react("✅");
  } catch (e) {
    await react("❌");
    await reply(ui.err("REBRAND FAILED", e.message));
  }
  return true;
}

module.exports = { handle, writeExif };
