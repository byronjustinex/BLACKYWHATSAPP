const fs = require("fs");
const path = require("path");
const { execFile, execSync } = require("child_process");
const axios = require("axios");
const { startPresence, editOrReply } = require("./presence");
const ui = require("./ui");

const TMP = path.join(__dirname, "..", "tmp");
const FFMPEG = process.env.FFMPEG_BIN || "/usr/bin/ffmpeg";
const YTDLP = ["/home/ubuntu/yukki-musicbot/.miniapp_venv/bin/yt-dlp", "/usr/local/bin/yt-dlp", "/usr/bin/yt-dlp"].find((p) => fs.existsSync(p)) || "yt-dlp";
const TT_COOKIES = path.join(__dirname, "..", "tiktok_cookies.txt");
const SQUARE_VF = "scale=512:512:force_original_aspect_ratio=increase,crop=512:512,setsar=1";
const FIT_VF = "format=rgba,scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,setsar=1";
const FIT_MP4_VF = "scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,format=yuv420p";
const SOUND_RE = /\b(?:sound|audio|withsound|sfx|voice|vid|video|clip|mp4)\b/i;
const FLAG_G_RE = /\b(?:fit|crop|sound|audio|withsound|sfx|voice|vid|video|clip|mp4)\b/gi;
const SESSION_TTL = 15 * 60 * 1000;
const MAX_BATCH = 20;

const sessions = new Map();
const byMsgId = new Map();
const keyOf = (jid, uid) => `${jid}:${uid}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (bin, args, ms = 60000) => new Promise((res, rej) =>
  execFile(bin, args, { timeout: ms, maxBuffer: 15 * 1024 * 1024 }, (e, out, err) => e ? rej(new Error((err || e.message).slice(-220))) : res((out || "").trim()))
);
const cleanStamp = (stamp) => {
  try { for (const f of fs.readdirSync(TMP).filter((x) => x.startsWith(stamp))) { try { fs.unlinkSync(path.join(TMP, f)); } catch (_) {} } } catch (_) {}
};
const getWarpArgs = () => {
  try {
    const ip = execSync("docker inspect -f '{{range .NetworkSettings.Networks}}{{println .IPAddress}}{{end}}' yukki-musicbot-warp-1 2>/dev/null", { encoding: "utf8", timeout: 3000 }).split(/\r?\n/).map((s) => s.trim()).find(Boolean);
    return ip ? ["--proxy", `http://${ip}:1080`] : [];
  } catch (_) { return []; }
};
const getCookieArgs = (url = "") => /tiktok\.com/i.test(url) && fs.existsSync(TT_COOKIES) ? ["--cookies", TT_COOKIES] : [];
const absTikwm = (u) => (!u ? "" : /^https?:\/\//i.test(u) ? u : `https://www.tikwm.com${u.startsWith("/") ? "" : "/"}${u}`);

async function downloadToFile(url, filePath, timeout = 60000) {
  const dl = await axios.get(url, {
    responseType: "arraybuffer", timeout, maxRedirects: 5, maxContentLength: 60 * 1024 * 1024,
    headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36", Referer: "https://www.tiktok.com/" },
  });
  fs.mkdirSync(TMP, { recursive: true });
  fs.writeFileSync(filePath, Buffer.from(dl.data));
  return filePath;
}

async function fetchTikwmMeta(url) {
  const res = await axios.get("https://www.tikwm.com/api/", {
    params: { url, hd: 1 }, timeout: 20000,
    headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" },
  });
  const d = res.data?.data;
  if (res.data?.code !== 0 || !d) throw new Error(res.data?.msg || "TikWM could not fetch this post.");
  const images = Array.isArray(d.images) ? d.images.map(absTikwm).filter(Boolean) : [];
  const videoUrl = absTikwm(d.hdplay || d.play || d.wmplay);
  const title = String(d.title || "").replace(/\s+/g, " ").trim().slice(0, 80);
  const duration = Number(d.duration) || 0;
  if (images.length) return { kind: "images", images, videoUrl: "", title, duration: 0 };
  if (videoUrl) return { kind: "video", images: [], videoUrl, title, duration };
  throw new Error("No downloadable media returned.");
}

async function fetchTikwm(url, stamp) {
  const meta = await fetchTikwmMeta(url);
  if (meta.kind === "images") return { filePath: await downloadToFile(meta.images[0], path.join(TMP, `${stamp}.jpg`), 30000), isVid: false };
  return { filePath: await downloadToFile(meta.videoUrl, path.join(TMP, `${stamp}.mp4`), 60000), isVid: true };
}

function buildVideoClips(durationSec, clipLen = 4) {
  const dur = Math.floor(Number(durationSec) || 0);
  if (dur < clipLen * 2) return [{ start: 0, len: Math.min(6, Math.max(1, dur || 6)), label: `0–${Math.min(6, dur || 6)}s` }];
  const clips = [];
  for (let s = 0; s < dur; s += clipLen) {
    const rem = dur - s;
    if (rem < 2 && clips.length) {
      const last = clips[clips.length - 1];
      last.len += rem;
      last.label = `${last.start}–${last.start + last.len}s`;
      break;
    }
    const len = Math.min(clipLen, rem);
    clips.push({ start: s, len, label: `${s}–${s + len}s` });
  }
  return clips;
}

async function makeSticker(inF, outF, { isVid = false, fit = false, startSec = 0, clipLen = 6 } = {}) {
  const vf = fit ? FIT_VF : SQUARE_VF;
  if (!isVid) {
    await run(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-i", inF, "-vf", `${vf},format=rgba`, "-frames:v", "1", "-c:v", "libwebp", "-lossless", "0", "-q:v", "78", outF], 25000);
    if (fs.existsSync(outF) && fs.statSync(outF).size > 490 * 1024) {
      await run(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-i", inF, "-vf", `${vf},format=yuv420p`, "-frames:v", "1", "-c:v", "libwebp", "-lossless", "0", "-q:v", "50", outF], 25000);
    }
    if (!fs.existsSync(outF) || fs.statSync(outF).size < 200) throw new Error("Sticker encoding produced empty output.");
    return;
  }
  const vidVf = fit ? vf : `${vf},format=yuv420p`;
  const ss = startSec > 0 ? ["-ss", String(startSec)] : [];
  const capT = Math.min(6, Math.max(1, clipLen));
  const passes = [
    { t: String(capT), r: "12", q: "45" },
    { t: String(Math.min(4, capT)), r: "10", q: "28" },
    { t: String(Math.min(3, capT)), r: "8", q: "16" },
    { t: String(Math.min(2, capT)), r: "6", q: "10" },
  ];
  for (const p of passes) {
    await run(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", ...ss, "-i", inF, "-t", p.t, "-r", p.r, "-vf", vidVf, "-c:v", "libwebp", "-compression_level", "6", "-loop", "0", "-preset", "default", "-q:v", p.q, "-an", outF], 45000);
    if (fs.existsSync(outF) && fs.statSync(outF).size > 500 && fs.statSync(outF).size <= 480 * 1024) return;
  }
  if (!fs.existsSync(outF) || fs.statSync(outF).size < 500) throw new Error("Video clip too short or start time is past end.");
}

async function makeVideoWithSound(inF, outF, { fit = false, startSec = 0, clipLen = 6 } = {}) {
  const same = path.resolve(inF) === path.resolve(outF);
  const dst = same ? `${outF}.tmp.mp4` : outF;
  const vf = fit ? FIT_MP4_VF : `${SQUARE_VF},format=yuv420p`;
  const ss = startSec > 0 ? ["-ss", String(startSec)] : [];
  const dur = Math.min(15, Math.max(1, Number(clipLen) || 6));
  await run(FFMPEG, [
    "-hide_banner", "-loglevel", "error", "-y",
    ...ss, "-i", inF, "-t", String(dur),
    "-map", "0:v:0", "-map", "0:a:0?",
    "-vf", vf,
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "96k", "-ar", "44100", "-ac", "2",
    "-movflags", "+faststart",
    dst,
  ], 45000);
  if (!fs.existsSync(dst) || fs.statSync(dst).size < 1000) throw new Error("Video clip too short or start time is past end.");
  if (same) fs.renameSync(dst, outF);
}

function parseRange(raw, max) {
  const s = String(raw || "").trim().toLowerCase().replace(/^[./!]+/, "").replace(/\s*\+\s*/g, " ");
  const fit = /\bfit\b/.test(s);
  const sound = SOUND_RE.test(s);
  const clean = s.replace(FLAG_G_RE, " ").replace(/[–—]/g, "-").trim();
  if (!clean) return null;
  if (/^(?:cancel|exit|stop|none)$/.test(clean)) return { cancel: true };
  if (clean === "all") return { indices: Array.from({ length: max }, (_, i) => i + 1), fit, sound };
  const norm = clean.replace(/\s+to\s+/g, "-").replace(/\s*-\s*/g, "-");
  if (!/^\d+(?:-\d+)?(?:[\s,]+\d+(?:-\d+)?)*$/.test(norm)) return null;
  const picked = [], seen = new Set();
  for (const part of norm.split(/[\s,]+/).filter(Boolean)) {
    const m = part.match(/^(\d+)(?:-(\d+))?$/);
    if (!m) return null;
    let a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
    if (a > b) [a, b] = [b, a];
    for (let i = a; i <= b; i++) if (i >= 1 && i <= max && !seen.has(i)) { seen.add(i); picked.push(i); }
  }
  return picked.length ? { indices: picked, fit, sound } : { empty: true };
}

function isExplicitRangeOrCancel(raw) {
  const base = String(raw || "").trim().replace(/^[./!]+/, "").replace(/\s*\+\s*/g, " ");
  const hasFlag = /\b(?:fit|crop)\b/i.test(base) || SOUND_RE.test(base);
  const s = base.replace(FLAG_G_RE, "").trim();
  if (/^(?:all|cancel|exit|stop)$/i.test(s)) return true;
  if (hasFlag && /^\d+$/.test(s)) return true;
  return /[-–—,]|\bto\b/i.test(s) && /^\d+(?:\s*(?:[-–—]|to)\s*\d+)?(?:\s*,\s*\d+(?:\s*(?:[-–—]|to)\s*\d+)?)*$/i.test(s);
}

function saveTtstkSession(jid, uid, sentMsg, data) {
  const sess = { ...data, jid, uid, msgId: sentMsg?.key?.id || "", ts: Date.now() };
  sessions.set(keyOf(jid, uid), sess);
  if (sess.msgId) {
    byMsgId.set(sess.msgId, sess);
    if (byMsgId.size > 200) byMsgId.delete(byMsgId.values().next().value);
  }
  return sess;
}

function getTtstkSession(jid, uid, quotedId) {
  const s = (quotedId && byMsgId.get(quotedId)) || sessions.get(keyOf(jid, uid));
  if (!s) return null;
  if (Date.now() - s.ts > SESSION_TTL) {
    sessions.delete(keyOf(jid, uid));
    if (s.msgId) byMsgId.delete(s.msgId);
    return null;
  }
  return s;
}

function clearTtstkSession(jid, uid, sess) {
  sessions.delete(keyOf(jid, uid));
  if (sess?.msgId) byMsgId.delete(sess.msgId);
}

async function deliverSelection({ sock, jid, msg, sess, indices, fit, sound, trackSent }) {
  const react = (e) => sock.sendMessage(jid, { react: { text: e, key: msg.key } }).catch(() => {});
  const totalAvail = sess.kind === "images" ? sess.images.length : sess.clips.length;
  const chosen = indices.slice(0, MAX_BATCH);
  const capped = indices.length > MAX_BATCH;
  const stamp = `ttpk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const useFit = fit || sess.defaultFit;
  const isSound = Boolean((sound || sess.defaultSound) && sess.kind === "video");
  const label = isSound ? "VIDEO STICKER" : "STICKER";

  await react("⏳");
  const stop = startPresence(sock, jid, "composing");
  const statusMsg = trackSent(await sock.sendMessage(jid, {
    text: `🎯 *DOWNLOADING ${chosen.length} ${label}${chosen.length > 1 ? "S" : ""}*\n⚡ _Preparing ${chosen[0]}–${chosen[chosen.length - 1]} of ${totalAvail}${isSound ? " (with sound)" : ""}..._`,
  }, { quoted: msg }).catch(() => null));
  stop.ping();

  let sent = 0, failed = 0;
  try {
    fs.mkdirSync(TMP, { recursive: true });
    let sharedVid = "";
    if (sess.kind === "video") {
      if (sess.videoUrl) {
        sharedVid = await downloadToFile(sess.videoUrl, path.join(TMP, `${stamp}_src.mp4`), 60000);
      } else {
        const warpArgs = getWarpArgs();
        const ytArgs = [...getCookieArgs(sess.url), "--no-playlist", "--no-warnings", "-f", "best[ext=mp4]/bestvideo[ext=mp4]+bestaudio[ext=m4a]/best", "--merge-output-format", "mp4", "-o", path.join(TMP, `${stamp}_src.%(ext)s`), sess.url];
        try { await run(YTDLP, [...warpArgs, ...ytArgs], 90000); }
        catch (e) { if (warpArgs.length) await run(YTDLP, ytArgs, 90000); else throw e; }
        const f = fs.readdirSync(TMP).find((x) => x.startsWith(`${stamp}_src.`) && !x.endsWith(".part"));
        if (!f) throw new Error("Could not download source video.");
        sharedVid = path.join(TMP, f);
      }
    }

    for (let k = 0; k < chosen.length; k++) {
      const idx = chosen[k];
      try {
        if (isSound) {
          const outMp4 = path.join(TMP, `${stamp}_${idx}.mp4`);
          const clip = sess.clips[idx - 1];
          await makeVideoWithSound(sharedVid, outMp4, { fit: useFit, startSec: clip.start, clipLen: clip.len });
          trackSent(await sock.sendMessage(jid, { video: fs.readFileSync(outMp4), mimetype: "video/mp4" }, { quoted: msg }));
        } else if (sess.kind === "images") {
          const inF = await downloadToFile(sess.images[idx - 1], path.join(TMP, `${stamp}_${idx}.jpg`), 30000);
          const outF = path.join(TMP, `${stamp}_${idx}.webp`);
          await makeSticker(inF, outF, { isVid: false, fit: useFit });
          trackSent(await sock.sendMessage(jid, { sticker: fs.readFileSync(outF) }, { quoted: msg }));
        } else {
          const clip = sess.clips[idx - 1];
          const outF = path.join(TMP, `${stamp}_${idx}.webp`);
          await makeSticker(sharedVid, outF, { isVid: true, fit: useFit, startSec: clip.start, clipLen: clip.len });
          trackSent(await sock.sendMessage(jid, { sticker: fs.readFileSync(outF) }, { quoted: msg }));
        }
        sent++;
        if (chosen.length > 1 && (k + 1) % 3 === 0 && k + 1 < chosen.length) {
          await editOrReply(sock, jid, trackSent, msg, statusMsg, `📤 *SENDING ${label}S* (${sent}/${chosen.length})...`);
          stop.ping();
        }
        if (k + 1 < chosen.length) await sleep(550);
      } catch (_) { failed++; }
    }

    const imgNote = sound && sess.kind === "images" ? "\n_(Photo slides have no audio — sent as normal stickers.)_" : "";
    const note = capped ? `\n_(Max ${MAX_BATCH} per batch — reply the next range for more.)_` : "";
    const summary = sent
      ? `✅ *SENT ${sent}/${chosen.length} ${label}${chosen.length > 1 ? "S" : ""}*${failed ? ` (${failed} failed)` : ""}${imgNote}${note}`
      : `❌ Failed to convert selected ${label.toLowerCase()}s.`;
    await editOrReply(sock, jid, trackSent, msg, statusMsg, summary);
    await react(sent ? "✅" : "❌");
  } catch (e) {
    await react("❌");
    await editOrReply(sock, jid, trackSent, msg, statusMsg, `❌ Sticker pack error: _${e.message.slice(0, 150)}_`);
  } finally {
    stop();
    cleanStamp(stamp);
  }
}

async function sendPackCard({ sock, jid, numericUid, msg, reply, sessData }) {
  const isImgs = sessData.kind === "images";
  const count = isImgs ? sessData.images.length : sessData.clips.length;
  const maxEx = Math.min(count, 5);
  const secs = [
    { lines: [isImgs ? `📸 *Found:* ${count} sticker${count > 1 ? "s/slides" : ""}` : `🎬 *Found:* ${count} clip${count > 1 ? "s" : ""} (${sessData.duration}s • 4s each)`, sessData.title ? `📝 _${sessData.title}_` : ""] },
  ];
  if (!isImgs) {
    const preview = sessData.clips.slice(0, 8).map((c, i) => `${i + 1}: ${c.label}`).join(" • ");
    secs.push({ title: "⏱️ *TIMESTAMPS*", lines: [`${preview}${count > 8 ? ` • ...+${count - 8} more` : ""}`] });
  }
  secs.push({
    title: "📥 *REPLY WITH RANGE*",
    lines: [
      `• *1-${maxEx}* → Stickers 1–${maxEx}${isImgs ? "" : `  • *1-${maxEx} sound* → With sound`}`,
      `• *1,3${count >= 5 ? ",5" : ""}* → Specific picks  • *1* → Just #1`,
      `• *all* → All (1–${count})${isImgs ? "" : "  • *all sound* → With sound"}`,
      "• *cancel* → Close selection",
    ],
  });
  const sent = await reply(ui.card(isImgs ? "🎯 *TIKTOK STICKER PACK*" : "🎯 *TIKTOK VIDEO STICKERS*", secs, "_Dot prefix (.all) works • Add fit to skip crop_"));
  saveTtstkSession(jid, numericUid, sent, sessData);
}

async function maybeHandleTtstkReply({ sock, jid, numericUid, msg, quotedId, text, reply, trackSent, hasMusicChoice }) {
  const sess = getTtstkSession(jid, numericUid, quotedId);
  if (!sess) return false;
  const isQuotedMatch = Boolean(quotedId && sess.msgId === quotedId);
  if (quotedId && !isQuotedMatch) return false;
  const max = sess.kind === "images" ? sess.images.length : sess.clips.length;
  const parsed = parseRange(text, max);
  if (!parsed) return false;

  if (!isQuotedMatch && !isExplicitRangeOrCancel(text)) {
    if (hasMusicChoice && parsed.indices && parsed.indices.every((n) => n <= 5)) return false;
  }
  if (parsed.cancel) {
    clearTtstkSession(jid, numericUid, sess);
    await reply("❎ Sticker pack selection closed.");
    return true;
  }
  if (parsed.empty) {
    await reply(`ℹ️ Pick numbers between *1* and *${max}* (e.g. *1-${Math.min(5, max)}*, *all*, or *all sound*).`);
    return true;
  }
  await deliverSelection({ sock, jid, msg, sess, indices: parsed.indices, fit: parsed.fit, sound: parsed.sound, trackSent });
  return true;
}

module.exports = {
  TMP, FFMPEG, YTDLP, TT_COOKIES, run, cleanStamp, getWarpArgs, getCookieArgs,
  downloadToFile, fetchTikwmMeta, fetchTikwm, buildVideoClips, makeSticker, makeVideoWithSound,
  parseRange, saveTtstkSession, getTtstkSession, deliverSelection, sendPackCard, maybeHandleTtstkReply,
};
