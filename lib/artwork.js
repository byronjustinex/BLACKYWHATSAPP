const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const axios = require("axios");

const TMP = path.join(__dirname, "..", "tmp");
const FFMPEG = process.env.FFMPEG_BIN || "/usr/bin/ffmpeg";
const isJpeg = (b) => b && b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
const isPng = (b) => b && b.length > 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;

const cleanTitle = (raw = "") => String(raw || "")
  .replace(/[\(\[\{]\s*(?:official|music|lyric|lyrics|audio|video|hd|4k|hq|visualizer|live|remastered|mv|explicit|clean|prod\.?[^)\]\}]*|feat\.?[^)\]\}]*|ft\.?[^)\]\}]*)[^)\]\}]*[\)\]\}]/gi, " ")
  .replace(/\b(?:official\s+(?:music\s+)?video|official\s+audio|lyric\s+video|lyrics|visualizer|hd|4k)\b/gi, " ")
  .replace(/[|•]/g, " ").replace(/\s+/g, " ").trim();

const getYtId = (url = "") => (String(url || "").match(/(?:youtu\.be\/|[?&]v=|\/shorts\/|\/embed\/)([A-Za-z0-9_-]{11})/) || [])[1] || "";
const runFf = (args, timeout = 15000) => new Promise((res, rej) =>
  execFile(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", ...args], { timeout }, (e) => (e ? rej(e) : res()))
);

async function fetchBuf(url, timeout = 6000) {
  if (!/^https?:\/\//i.test(url || "")) return null;
  try {
    const res = await axios.get(url, { responseType: "arraybuffer", timeout, maxContentLength: 5 * 1024 * 1024, headers: { "User-Agent": "Mozilla/5.0" } });
    const buf = Buffer.from(res.data || []);
    return buf.length > 2048 ? buf : null;
  } catch (_) { return null; }
}

async function ensureJpeg(buf) {
  if (!buf || !buf.length) return null;
  if (isJpeg(buf)) return buf;
  fs.mkdirSync(TMP, { recursive: true });
  const stamp = `art_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const inF = path.join(TMP, `${stamp}.${isPng(buf) ? "png" : "img"}`), outF = path.join(TMP, `${stamp}.jpg`);
  try {
    fs.writeFileSync(inF, buf);
    await runFf(["-i", inF, "-vf", "scale='min(800,iw)':-2", "-q:v", "3", outF], 12000);
    return fs.existsSync(outF) ? fs.readFileSync(outF) : null;
  } catch (_) { return isPng(buf) ? buf : null; }
  finally { for (const f of [inF, outF]) { try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch (_) {} } }
}

async function fetchItunesArt(title = "", artist = "") {
  const term = cleanTitle([artist, title].filter(Boolean).join(" "));
  if (!term) return null;
  try {
    const res = await axios.get("https://itunes.apple.com/search", { params: { term, entity: "song", limit: 1 }, timeout: 5500 });
    const art = res.data?.results?.[0]?.artworkUrl100;
    if (!art) return null;
    return (await fetchBuf(art.replace(/100x100bb\.(jpg|png)/i, "600x600bb.$1"), 6000)) || (await fetchBuf(art, 5000));
  } catch (_) { return null; }
}

async function fetchArtwork({ title = "", artist = "", url = "", thumbnail = "" } = {}) {
  let raw = await fetchItunesArt(title, artist);
  if (!raw && thumbnail && fs.existsSync(thumbnail)) { try { raw = fs.readFileSync(thumbnail); } catch (_) {} }
  if (!raw && thumbnail) raw = await fetchBuf(thumbnail, 6000);
  const ytId = getYtId(url);
  if (!raw && ytId) raw = (await fetchBuf(`https://i.ytimg.com/vi/${ytId}/maxresdefault.jpg`, 5000)) || (await fetchBuf(`https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`, 5000));
  return raw ? ensureJpeg(raw) : null;
}

async function embedCoverArt(audioPath, jpgBuf) {
  if (!audioPath || !isJpeg(jpgBuf) || !/\.mp3$/i.test(audioPath) || !fs.existsSync(audioPath)) return audioPath;
  fs.mkdirSync(TMP, { recursive: true });
  const stamp = `tag_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const covF = path.join(TMP, `${stamp}.jpg`), outF = path.join(TMP, `${stamp}.mp3`);
  try {
    fs.writeFileSync(covF, jpgBuf);
    await runFf(["-i", audioPath, "-i", covF, "-map", "0:a", "-map", "1:v", "-c:a", "copy", "-c:v", "copy", "-id3v2_version", "3", "-metadata:s:v", "title=Album cover", "-metadata:s:v", "comment=Cover (front)", "-disposition:v:0", "attached_pic", outF], 15000);
    if (fs.existsSync(outF) && fs.statSync(outF).size > 1000) fs.copyFileSync(outF, audioPath);
  } catch (_) {}
  finally { for (const f of [covF, outF]) { try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch (_) {} } }
  return audioPath;
}

module.exports = { fetchArtwork, embedCoverArt, cleanTitle, getYtId };
