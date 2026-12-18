const fs = require("fs");
const path = require("path");
const axios = require("axios");
const { startPresence, editOrReply } = require("../lib/presence");
const ui = require("../lib/ui");
const {
  TMP, FFMPEG, YTDLP, run, cleanStamp, getWarpArgs, getCookieArgs,
  fetchTikwmMeta, fetchTikwm, buildVideoClips, makeSticker, makeVideoWithSound,
  parseRange, getTtstkSession, deliverSelection, sendPackCard,
} = require("../lib/ttstk");

const SOUND_FLAG_RE = /\b(?:sound|audio|withsound|sfx|voice|vid|video|clip|mp4)\b/i;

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
  return u?.extendedTextMessage?.contextInfo || u?.imageMessage?.contextInfo || u?.videoMessage?.contextInfo || u?.documentMessage?.contextInfo || null;
}

async function handle(ctx) {
  const { cmd, arg, jid, numericUid, msg, reply, sock, trackSent, downloadMediaMessage, logger } = ctx;
  const react = (e) => sock.sendMessage(jid, { react: { text: e, key: msg.key } }).catch(() => {});
  const curMsg = unwrap(msg.message);
  const ci = getCtx(msg.message);
  const qm = unwrap(ci?.quotedMessage);
  const ownMedia = !!(curMsg?.imageMessage || curMsg?.videoMessage);
  const target = ownMedia ? { message: curMsg, key: msg.key } : qm ? { message: qm, key: { remoteJid: ci.remoteJid || jid, id: ci.stanzaId, participant: ci.participant } } : { message: curMsg, key: msg.key };
  const stamp = `tool_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  if (["sticker", "s", "stk", "scrop", "sfit", "sv", "svid", "sstk", "soundstk", "vstk", "vidstk"].includes(cmd)) {
    const docMime = target.message?.documentMessage?.mimetype || "";
    const isImg = !!target.message?.imageMessage || /^image\//i.test(docMime);
    const isVid = !!target.message?.videoMessage || /^video\//i.test(docMime) || /gif/i.test(docMime);
    const wantSound = ["sv", "svid", "sstk", "soundstk", "vstk", "vidstk"].includes(cmd) || SOUND_FLAG_RE.test(arg);

    if (!isImg && !isVid) {
      await reply(ui.card("🎯 *STICKER STUDIO*", [{
        lines: [
          "• *.s* — Full-square silent sticker",
          "• *.sv* — 512×512 video clip *with sound*",
          "• *.sv 4 8* — Start at 4s, 8s long (max 15s)",
          "• Add *fit* to keep original framing",
        ],
      }], "_Caption media or reply to a message._"));
      return true;
    }
    if (wantSound && !isVid) {
      await reply(ui.info("VIDEO REQUIRED", "Photos don't have audio — reply *.sv* to a video, or use *.s* for a photo sticker."));
      return true;
    }
    await react("⏳"); const stop = startPresence(sock, jid, "composing");
    fs.mkdirSync(TMP, { recursive: true });
    const ext = /gif/i.test(docMime) ? "gif" : isVid ? "mp4" : "jpg";
    const inF = path.join(TMP, `${stamp}_in.${ext}`);
    try {
      fs.writeFileSync(inF, await downloadMediaMessage(target, "buffer", {}, { logger, reuploadRequest: sock.updateMediaMessage }));
      const fit = cmd === "sfit" || /\bfit\b/i.test(arg);
      const nums = arg.match(/\d+(?:\.\d+)?/g) || [];
      const startSec = isVid && nums[0] ? Math.max(0, Number(nums[0])) : 0;
      const clipLen = isVid && nums[1] ? Math.min(15, Math.max(1, Number(nums[1]))) : 6;
      if (wantSound) {
        const outMp4 = path.join(TMP, `${stamp}_snd.mp4`);
        await makeVideoWithSound(inF, outMp4, { fit, startSec, clipLen });
        trackSent(await sock.sendMessage(jid, { video: fs.readFileSync(outMp4), mimetype: "video/mp4" }, { quoted: msg }));
      } else {
        const outF = path.join(TMP, `${stamp}_stk.webp`);
        await makeSticker(inF, outF, { isVid, fit, startSec, clipLen: 6 });
        trackSent(await sock.sendMessage(jid, { sticker: fs.readFileSync(outF) }, { quoted: msg }));
      }
      await react("✅");
    } catch (e) { await react("❌"); await reply(ui.err("STICKER FAILED", e.message, "Try *.sv 0* or a shorter clip.")); }
    finally { stop(); cleanStamp(stamp); }
    return true;
  }

  if (["ttstk", "ttsticker", "tikstk", "stktt", "urlstk", "webstk"].includes(cmd)) {
    const quotedText = qm?.conversation || qm?.extendedTextMessage?.text || qm?.imageMessage?.caption || qm?.videoMessage?.caption || "";
    const urlMatch = `${arg} ${quotedText}`.match(/https?:\/\/\S+/i);
    const argNoUrl = arg.replace(/https?:\/\/\S+/gi, " ").trim();

    if (!urlMatch) {
      const sess = getTtstkSession(jid, numericUid, ci?.stanzaId);
      if (sess && argNoUrl) {
        const max = sess.kind === "images" ? sess.images.length : sess.clips.length;
        const p = parseRange(argNoUrl, max);
        if (p?.indices) { await deliverSelection({ sock, jid, msg, sess, indices: p.indices, fit: p.fit, sound: p.sound, trackSent }); return true; }
      }
      await reply(ui.card("🎯 *TIKTOK → STICKER PACK*", [{
        lines: [
          "• *.ttstk <link>* — Detect slides/clips & pick range",
          "• *.ttstk <link> 1-5* — Grab range instantly",
          "• *.ttstk <link> all sound* — Clips *with sound*",
          "• *.ttstk <link> 5s sound* — 1 clip from 5s",
          "• Add *fit* to skip square cropping",
        ],
      }], "_Reply to any link or paste directly._"));
      return true;
    }

    const url = urlMatch[0];
    const fit = /\bfit\b/i.test(argNoUrl);
    const sound = SOUND_FLAG_RE.test(argNoUrl);
    const cleanArgs = argNoUrl.replace(/\b(?:fit|crop|sound|audio|withsound|sfx|voice|vid|video|clip|mp4)\b/gi, "").trim();
    const secStart = cleanArgs.match(/^(\d+(?:\.\d+)?)s$/i);
    const inlineRangeArg = secStart ? "" : cleanArgs;

    await react("⏳"); const stop = startPresence(sock, jid, "composing");
    fs.mkdirSync(TMP, { recursive: true });
    const outF = path.join(TMP, `${stamp}_stk.webp`);
    try {
      const isDirectHint = /\.(?:webp|png|jpe?g|gif|mp4|webm)(?:\?|$)/i.test(url) || /tiktokcdn|ibytedtos|byteimg|muscdn/i.test(url);
      if (isDirectHint) {
        const res = await axios.get(url, {
          responseType: "arraybuffer", timeout: 25000, maxRedirects: 5, maxContentLength: 25 * 1024 * 1024,
          headers: { "User-Agent": "Mozilla/5.0", Referer: "https://www.tiktok.com/" },
        });
        const ct = String(res.headers["content-type"] || "").toLowerCase();
        const buf = Buffer.from(res.data || []);
        const ext = ct.includes("gif") || /\.gif(?:\?|$)/i.test(url) ? "gif"
          : ct.includes("webp") || /\.webp(?:\?|$)/i.test(url) ? "webp"
          : ct.includes("video") || /\.(?:mp4|webm)(?:\?|$)/i.test(url) ? "mp4"
          : ct.includes("png") ? "png" : "jpg";
        const isVid = ext === "gif" || ext === "mp4";
        const inF = path.join(TMP, `${stamp}_in.${ext}`);
        fs.writeFileSync(inF, buf);
        if (sound && isVid) {
          const outMp4 = path.join(TMP, `${stamp}_snd.mp4`);
          await makeVideoWithSound(inF, outMp4, { fit, startSec: secStart ? Number(secStart[1]) : 0, clipLen: 6 });
          trackSent(await sock.sendMessage(jid, { video: fs.readFileSync(outMp4), mimetype: "video/mp4" }, { quoted: msg }));
        } else {
          const rawWebp = ext === "webp" && buf.includes(Buffer.from("ANIM")) ? buf : null;
          try {
            await makeSticker(inF, outF, { isVid, fit, startSec: secStart ? Number(secStart[1]) : 0, clipLen: 6 });
            trackSent(await sock.sendMessage(jid, { sticker: fs.readFileSync(outF) }, { quoted: msg }));
          } catch (e) {
            if (rawWebp && rawWebp.length <= 495 * 1024) trackSent(await sock.sendMessage(jid, { sticker: rawWebp }, { quoted: msg }));
            else throw e;
          }
        }
        await react("✅");
        return true;
      }

      let meta = null;
      if (/tiktok\.com/i.test(url)) {
        try { meta = await fetchTikwmMeta(url); } catch (_) {}
      }
      if (meta) {
        if (meta.kind === "images") {
          const sessData = { kind: "images", images: meta.images, title: meta.title, url, defaultFit: fit, defaultSound: false };
          if (meta.images.length === 1) {
            stop(); await deliverSelection({ sock, jid, msg, sess: sessData, indices: [1], fit, sound, trackSent }); return true;
          }
          if (inlineRangeArg) {
            const p = parseRange(inlineRangeArg, meta.images.length);
            if (p?.indices) { stop(); await deliverSelection({ sock, jid, msg, sess: sessData, indices: p.indices, fit: p.fit || fit, sound: p.sound || sound, trackSent }); return true; }
          }
          stop(); await sendPackCard({ sock, jid, numericUid, msg, reply, sessData }); await react("✅"); return true;
        }
        const clips = buildVideoClips(meta.duration, 4);
        if (secStart) {
          const sess = { kind: "video", videoUrl: meta.videoUrl, url, title: meta.title, duration: meta.duration, clips: [{ start: Number(secStart[1]), len: 6, label: `${secStart[1]}s` }], defaultFit: fit, defaultSound: sound };
          stop(); await deliverSelection({ sock, jid, msg, sess, indices: [1], fit, sound, trackSent }); return true;
        }
        const sessData = { kind: "video", videoUrl: meta.videoUrl, url, title: meta.title, duration: meta.duration, clips, defaultFit: fit, defaultSound: sound };
        if (clips.length === 1) {
          stop(); await deliverSelection({ sock, jid, msg, sess: sessData, indices: [1], fit, sound, trackSent }); return true;
        }
        if (inlineRangeArg) {
          const p = parseRange(inlineRangeArg, clips.length);
          if (p?.indices) { stop(); await deliverSelection({ sock, jid, msg, sess: sessData, indices: p.indices, fit: p.fit || fit, sound: p.sound || sound, trackSent }); return true; }
        }
        stop(); await sendPackCard({ sock, jid, numericUid, msg, reply, sessData }); await react("✅"); return true;
      }

      const warpArgs = getWarpArgs();
      const ytArgs = [...getCookieArgs(url), "--no-playlist", "--no-warnings", "-f", "best[ext=mp4]/bestvideo[ext=mp4]+bestaudio[ext=m4a]/best", "--merge-output-format", "mp4", "-o", path.join(TMP, `${stamp}_src.%(ext)s`), url];
      try {
        try { await run(YTDLP, [...warpArgs, ...ytArgs], 90000); }
        catch (e) { if (warpArgs.length) await run(YTDLP, ytArgs, 90000); else throw e; }
      } catch (e) {
        if (/log in|sign in|cookies|comfortable|private/i.test(e.message)) throw new Error("TikTok requires login for this post (age-restricted or private).");
        throw e;
      }
      const file = fs.readdirSync(TMP).find((f) => f.startsWith(`${stamp}_src.`) && !f.endsWith(".part"));
      if (!file) throw new Error("No media found at that link.");
      const isVid = /\.(?:mp4|mkv|webm|mov|gif)$/i.test(file);
      if (sound && isVid) {
        const outMp4 = path.join(TMP, `${stamp}_snd.mp4`);
        await makeVideoWithSound(path.join(TMP, file), outMp4, { fit, startSec: secStart ? Number(secStart[1]) : 0, clipLen: 6 });
        trackSent(await sock.sendMessage(jid, { video: fs.readFileSync(outMp4), mimetype: "video/mp4" }, { quoted: msg }));
      } else {
        await makeSticker(path.join(TMP, file), outF, { isVid, fit, startSec: secStart ? Number(secStart[1]) : 0, clipLen: 6 });
        trackSent(await sock.sendMessage(jid, { sticker: fs.readFileSync(outF) }, { quoted: msg }));
      }
      await react("✅");
    } catch (e) {
      await react("❌");
      await reply(ui.err("TIKTOK STICKER FAILED", e.message, "Private/comment sticker? Save the clip & send with *.s* or *.sv*."));
    } finally { stop(); cleanStamp(stamp); }
    return true;
  }

  if (cmd === "toimg") {
    if (!target.message?.stickerMessage) { await reply(ui.info("TO IMAGE", "Reply *.toimg* to any sticker.")); return true; }
    await react("⏳"); const stop = startPresence(sock, jid, "composing");
    fs.mkdirSync(TMP, { recursive: true });
    const inF = path.join(TMP, `${stamp}_in.webp`), outF = path.join(TMP, `${stamp}_out.png`);
    try {
      fs.writeFileSync(inF, await downloadMediaMessage(target, "buffer", {}, { logger, reuploadRequest: sock.updateMediaMessage }));
      await run(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-i", inF, outF], 20000);
      trackSent(await sock.sendMessage(jid, { image: fs.readFileSync(outF), caption: "✅ *STICKER → PNG*" }, { quoted: msg })); await react("✅");
    } catch (_) { await react("❌"); await reply(ui.err("CONVERT FAILED", "Could not convert sticker (static stickers work best).")); }
    finally { stop(); cleanStamp(stamp); }
    return true;
  }

  if (cmd === "tomp3") {
    const isAud = !!target.message?.audioMessage, isVid = !!target.message?.videoMessage;
    if (!isAud && !isVid) { await reply(ui.info("EXTRACT MP3", "Reply *.tomp3* to a video or voice note.")); return true; }
    await react("⏳"); const stop = startPresence(sock, jid, "recording");
    fs.mkdirSync(TMP, { recursive: true });
    const inF = path.join(TMP, `${stamp}_in.${isVid ? "mp4" : "ogg"}`), outF = path.join(TMP, `${stamp}_out.mp3`);
    try {
      fs.writeFileSync(inF, await downloadMediaMessage(target, "buffer", {}, { logger, reuploadRequest: sock.updateMediaMessage }));
      await run(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-i", inF, "-vn", "-acodec", "libmp3lame", "-b:a", "128k", outF], 60000);
      trackSent(await sock.sendMessage(jid, { audio: fs.readFileSync(outF), mimetype: "audio/mpeg", fileName: "BLACKY_extracted.mp3" }, { quoted: msg })); await react("✅");
    } catch (e) { await react("❌"); await reply(ui.err("EXTRACT FAILED", e.message)); }
    finally { stop(); cleanStamp(stamp); }
    return true;
  }

  if (["tt", "tiktok", "ig", "insta", "fb", "x", "twitter", "social"].includes(cmd)) {
    if (!/^https?:\/\//i.test(arg)) { await reply(ui.info(`${cmd.toUpperCase()} DOWNLOADER`, `Usage: *.${cmd} <video URL>*`)); return true; }
    await react("⏳"); const stop = startPresence(sock, jid, "recording");
    const statusMsg = trackSent(await sock.sendMessage(jid, { text: ui.status("⬇️", `DOWNLOADING ${cmd.toUpperCase()}`, "Fetching stream...") }, { quoted: msg }).catch(() => null));
    stop.ping();
    try {
      fs.mkdirSync(TMP, { recursive: true });
      let fp = "";
      if (/tiktok\.com/i.test(arg)) {
        try {
          const tw = await fetchTikwm(arg, `${stamp}_tw`);
          if (tw.isVid) fp = tw.filePath;
          else { try { fs.unlinkSync(tw.filePath); } catch (_) {} }
        } catch (_) {}
      }
      if (!fp) {
        const warpArgs = getWarpArgs();
        const ytArgs = [...getCookieArgs(arg), "--no-playlist", "--no-warnings", "-f", "best[ext=mp4]/bestvideo[ext=mp4]+bestaudio[ext=m4a]/best", "--merge-output-format", "mp4", "-o", path.join(TMP, `${stamp}_src.%(ext)s`), arg];
        try { await run(YTDLP, [...warpArgs, ...ytArgs], 120000); }
        catch (e) { if (warpArgs.length) await run(YTDLP, ytArgs, 120000); else throw e; }
        const file = fs.readdirSync(TMP).find((f) => f.startsWith(`${stamp}_src.`) && !f.endsWith(".part"));
        if (!file) throw new Error("No video downloaded.");
        fp = path.join(TMP, file);
      }
      const sz = fs.statSync(fp).size, buf = fs.readFileSync(fp), mb = (sz / (1024 * 1024)).toFixed(1);
      await editOrReply(sock, jid, trackSent, msg, statusMsg, ui.status("📤", `UPLOADING ${cmd.toUpperCase()}`, `${mb} MB...`));
      stop.ping();
      const payload = sz > 60 * 1024 * 1024 ? { document: buf, mimetype: "video/mp4", fileName: `${cmd}_${stamp}.mp4` } : { video: buf, mimetype: "video/mp4", caption: `📥 *BLACKY • ${cmd.toUpperCase()}* (${mb} MB)` };
      trackSent(await sock.sendMessage(jid, payload, { quoted: msg }));
      await editOrReply(sock, jid, trackSent, msg, statusMsg, ui.ok(`${cmd.toUpperCase()} DELIVERED`, `Size: *${mb} MB*`));
      await react("✅");
    } catch (e) { await react("❌"); await editOrReply(sock, jid, trackSent, msg, statusMsg, ui.err("DOWNLOAD FAILED", e.message)); }
    finally { stop(); cleanStamp(stamp); }
    return true;
  }
  return false;
}
module.exports = { handle };
