const ui = require("../lib/ui");

const CMDS = ["url", "upload", "tourl", "link"];
const MAX_BYTES = 25 * 1024 * 1024;

function unwrap(m) {
  let cur = m;
  for (let i = 0; i < 6 && cur; i++) {
    const next = cur.ephemeralMessage?.message || cur.viewOnceMessage?.message || cur.viewOnceMessageV2?.message || cur.viewOnceMessageV2Extension?.message || cur.documentWithCaptionMessage?.message;
    if (!next) break;
    cur = next;
  }
  return cur;
}

function getCtx(m) {
  const u = unwrap(m);
  return u?.extendedTextMessage?.contextInfo || u?.imageMessage?.contextInfo || u?.videoMessage?.contextInfo || null;
}

function extFromMime(mime = "") {
  const m = mime.toLowerCase();
  if (m.includes("png")) return "png";
  if (m.includes("webp")) return "webp";
  if (m.includes("gif")) return "gif";
  if (m.includes("jpeg") || m.includes("jpg")) return "jpg";
  if (m.includes("mp4")) return "mp4";
  if (m.includes("mpeg") || m.includes("mp3")) return "mp3";
  if (m.includes("ogg")) return "ogg";
  if (m.includes("pdf")) return "pdf";
  return "bin";
}

async function uploadCatbox(buf, fileName, mime) {
  const form = new FormData();
  form.append("reqtype", "fileupload");
  form.append("fileToUpload", new Blob([buf], { type: mime }), fileName);
  const res = await fetch("https://catbox.moe/user/api.php", { method: "POST", body: form, signal: AbortSignal.timeout(45000) });
  const text = (await res.text()).trim();
  if (!res.ok || !/^https?:\/\//i.test(text)) throw new Error(text || `Catbox HTTP ${res.status}`);
  return { url: text, host: "catbox.moe" };
}

async function uploadTmpfiles(buf, fileName, mime) {
  const form = new FormData();
  form.append("file", new Blob([buf], { type: mime }), fileName);
  const res = await fetch("https://tmpfiles.org/api/v1/upload", { method: "POST", body: form, signal: AbortSignal.timeout(45000) });
  const data = await res.json();
  const rawUrl = data?.data?.url || "";
  if (!res.ok || !rawUrl) throw new Error("tmpfiles upload failed");
  return { url: rawUrl.replace("tmpfiles.org/", "tmpfiles.org/dl/"), host: "tmpfiles.org (temp)" };
}

async function handle(ctx) {
  const { cmd, jid, msg, reply, sock, downloadMediaMessage, logger } = ctx;
  if (!CMDS.includes(cmd)) return false;
  const react = (e) => sock.sendMessage(jid, { react: { text: e, key: msg.key } }).catch(() => {});

  const cur = unwrap(msg.message);
  const ci = getCtx(msg.message);
  const qm = unwrap(ci?.quotedMessage);
  const ownMedia = !!(cur?.imageMessage || cur?.videoMessage || cur?.audioMessage || cur?.documentMessage);
  const media = ownMedia ? cur : qm;
  const target = ownMedia ? { key: msg.key, message: cur } : qm ? { key: { remoteJid: ci.remoteJid || jid, id: ci.stanzaId, participant: ci.participant }, message: qm } : null;

  const node = media?.imageMessage || media?.videoMessage || media?.audioMessage || media?.stickerMessage || media?.documentMessage;
  if (!target || !node) {
    await reply(ui.info("MEDIA → PUBLIC LINK", "Reply `.url` to a photo, video, audio clip, sticker, or document (max 25 MB)."));
    return true;
  }

  await react("⏳");
  try {
    const buf = await downloadMediaMessage(target, "buffer", {}, { logger, reuploadRequest: sock.updateMediaMessage });
    if (buf.length > MAX_BYTES) throw new Error("File is larger than 25 MB.");
    const mime = node.mimetype || "application/octet-stream";
    const fileName = node.fileName || `blacky_${Date.now()}.${extFromMime(mime)}`;
    let uploaded;
    try { uploaded = await uploadCatbox(buf, fileName, mime); }
    catch (_) { uploaded = await uploadTmpfiles(buf, fileName, mime); }
    const mb = (buf.length / (1024 * 1024)).toFixed(2);
    await reply(ui.ok("LINK READY", [
      `*Host:* ${uploaded.host} · *Size:* ${mb} MB`,
      uploaded.url,
    ]));
    await react("✅");
  } catch (e) {
    await react("❌");
    await reply(ui.err("UPLOAD FAILED", e.message));
  }
  return true;
}

module.exports = { handle };
