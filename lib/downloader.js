const fs = require("fs");
const path = require("path");
const { execFile, execSync } = require("child_process");
const axios = require("axios");

const PLAYER_API = (process.env.PLAYER_API || "http://127.0.0.1:8088").replace(/\/+$/, "");
const PLAYER_API_KEY = (process.env.PLAYER_API_KEY || "").trim();
const apiHeaders = () => (PLAYER_API_KEY ? { Authorization: "Bearer " + PLAYER_API_KEY } : {});
console.log("[PLAYER_API] url=" + (PLAYER_API || "(empty)") + " key=" + (PLAYER_API_KEY ? "set" : "missing"));
const YTDLP_BIN = ["/home/ubuntu/yukki-musicbot/.miniapp_venv/bin/yt-dlp", "/usr/local/bin/yt-dlp", "/usr/bin/yt-dlp"].find((p) => fs.existsSync(p)) || "yt-dlp";
const PYTHON_BIN = ["/home/ubuntu/yukki-musicbot/.miniapp_venv/bin/python", "/usr/bin/python3"].find((p) => fs.existsSync(p)) || "python3";
const FFMPEG_BIN = process.env.FFMPEG_BIN || ["/usr/bin/ffmpeg","/usr/local/bin/ffmpeg"].find((x) => fs.existsSync(x)) || "ffmpeg";
const TMP_DIR = path.join(__dirname, "..", "tmp");
try { fs.mkdirSync(TMP_DIR, { recursive: true }); } catch (_) {}
let _cookiesLoaded = false;
function resolveCookiesPath() {
  const f = (process.env.YTDLP_COOKIES || "").trim();
  if (f && fs.existsSync(f)) return f;
  const b64 = (process.env.YTDLP_COOKIES_B64 || "").trim();
  if (!b64) return "";
  const out = path.join(TMP_DIR, "yt_cookies.txt");
  try {
    if (!_cookiesLoaded || !fs.existsSync(out)) {
      fs.writeFileSync(out, Buffer.from(b64, "base64").toString("utf8"), { mode: 0o600 });
      _cookiesLoaded = true;
    }
    return out;
  } catch (_) { return ""; }
}
const HAS_DOCKER = ["/usr/bin/docker","/usr/local/bin/docker"].some((x) => fs.existsSync(x));
let apiDownUntil = 0;
const isPlayerApiUp = () => Boolean(PLAYER_API) && Date.now() >= apiDownUntil;
function markApiDown(e) {
  if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT/.test((e && e.code) || "")) apiDownUntil = Date.now() + 30000;
}

let netCache = { ts: 0, warpIp: "", bgutilIp: "", hasYukki: false };
function getDockerBypassArgs() {
  if (Date.now() - netCache.ts > 60000) {
    let warpIp = "", bgutilIp = "", hasYukki = false;
    if (HAS_DOCKER) {
    try { warpIp = execSync("docker inspect -f '{{range .NetworkSettings.Networks}}{{println .IPAddress}}{{end}}' yukki-musicbot-warp-1 2>/dev/null", { encoding: "utf8", timeout: 3000 }).split(/\r?\n/).map((s) => s.trim()).find(Boolean) || ""; } catch (_) {}
    try { bgutilIp = execSync("docker inspect -f '{{range .NetworkSettings.Networks}}{{println .IPAddress}}{{end}}' yukki-musicbot-bgutil-provider-1 2>/dev/null", { encoding: "utf8", timeout: 3000 }).split(/\r?\n/).map((s) => s.trim()).find(Boolean) || ""; } catch (_) {}
      try { hasYukki = execSync("docker inspect -f '{{.State.Running}}' yukkimusicbot 2>/dev/null", { encoding: "utf8", timeout: 3000 }).trim() === "true"; } catch (_) {}
    }
    netCache = { ts: Date.now(), warpIp, bgutilIp, hasYukki };
  }
  const args = [];
  const ep = (process.env.YTDLP_PROXY || "").trim();
  const bgUrl = (process.env.YTDLP_BGUTIL_URL || "").trim().replace(/\/+$/, "");
  const extArg = (process.env.YTDLP_EXTRACTOR_ARGS || "").trim();
  if (ep) args.push("--proxy", ep);
  else if (netCache.warpIp) args.push("--proxy", "http://" + netCache.warpIp + ":1080");
  if (extArg) args.push("--extractor-args", extArg);
  else if (bgUrl) args.push("--extractor-args", "youtube:player_client=mweb,tv;youtubepot-bgutilhttp:base_url=" + bgUrl);
  else if (netCache.bgutilIp) args.push("--extractor-args", "youtube:player_client=mweb,tv;youtubepot-bgutilhttp:base_url=http://" + netCache.bgutilIp + ":4416");
  else if (netCache.warpIp) args.push("--extractor-args", "youtube:player_client=mweb,tv");
  const ck = resolveCookiesPath();
  if (ck) args.push("--cookies", ck);
  return args;
}

function getProxyStatus() {
  getDockerBypassArgs();
  return { warp: (process.env.YTDLP_PROXY || "").trim() ? "Custom Proxy" : netCache.warpIp ? `Online (${netCache.warpIp}:1080)` : "Direct", bgutil: netCache.bgutilIp ? `Online (${netCache.bgutilIp}:4416)` : "Off" };
}

function cleanTitle(raw) {
  return (raw || "Unknown Track").replace(/\s*[\(\[](?:official\s*(?:music\s*)?(?:video|audio|lyric(?:s)?|visualizer)|lyrics?|hd|4k|hq|explicit|remastered)[\)\]]/gi, "").replace(/\s{2,}/g, " ").trim();
}

function runBin(bin, args, timeoutMs = 300000) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: timeoutMs, maxBuffer: 25 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        const raw = (stderr || err.message || "").trim();
        let out = raw;
        if (/Failed to extract any player response|HTTP Error 429|Too Many Requests/i.test(raw)) {
          out = "YouTube blocked this server IP (HTTP 429/403). Set YTDLP_PROXY or YTDLP_COOKIES_B64, or run on a VPS with WARP/bgutil.";
        } else if (/Sign in to confirm|not a bot/i.test(raw)) {
          out = "YouTube bot check triggered. Set YTDLP_PROXY or YTDLP_COOKIES_B64.";
        } else {
          const errLine = raw.split(/\r?\n/).find((l) => /^ERROR:/i.test(l.trim()));
          out = (errLine || raw).replace(/;\s*please report this issue[\s\S]*$/i, "").trim().slice(0, 260);
        }
        return reject(new Error(out));
      }
      resolve((stdout || "").trim());
    });
  });
}

async function runYtDlp(args, t = 300000) {
  try { return await runBin(YTDLP_BIN, args, t); }
  catch (e) {
    if (/ENOENT|not found/i.test(String((e && e.message) || ""))) return runBin(PYTHON_BIN, ["-m", "yt_dlp", ...args], t);
    throw e;
  }
}

async function searchTracks(query, limit = 5) {
  if (isPlayerApiUp()) try {
    const res = await axios.get(`${PLAYER_API}/api/search`, { params: { q: query }, headers: apiHeaders(), timeout: 25000 });
    const items = res.data?.results || res.data?.tracks || (Array.isArray(res.data) ? res.data : []);
    if (items.length > 0) {
      return items.slice(0, limit).map((t) => {
        const vid = String(t.videoId || t.id || t.video_id || t.file_id || "").trim().replace(/^yt_/, "");
        const title = cleanTitle(t.title || query);
        const artist = t.artist || t.channel || "";
        return { vid, title: artist && !title.toLowerCase().includes(artist.toLowerCase()) ? `${artist} - ${title}` : title, duration: t.duration || t.duration_str || "", url: /^[A-Za-z0-9_-]{11}$/.test(vid) ? `https://www.youtube.com/watch?v=${vid}` : "" };
      });
    }
  } catch (e) { console.warn("[PLAYER_API search]", e.response?.status || e.code || e.message); markApiDown(e); }
  const raw = await runYtDlp( [...getDockerBypassArgs(), "--flat-playlist", "--print", "%(id)s\t%(title)s\t%(duration_string)s", `ytsearch${limit}:${query}`], 30000);
  return raw.split(/\r?\n/).filter(Boolean).map((line) => {
    const [vid, title, duration] = line.split("\t");
    return { vid: (vid || "").trim(), title: cleanTitle(title || query), duration: (duration || "").trim(), url: `https://www.youtube.com/watch?v=${(vid || "").trim()}` };
  });
}

async function resolveQueryToTarget(query) {
  if (/^https?:\/\//i.test(query)) {
    if (/open\.spotify\.com|music\.apple\.com/i.test(query)) {
      try {
        const res = await axios.get(query, { timeout: 8000, headers: { "User-Agent": "Mozilla/5.0" } });
        const tm = res.data.match(/<title[^>]*>([^<]+)<\/title>/i);
        if (tm) {
          const parsed = tm[1].replace(/\s*[-|]\s*(?:song and lyrics by|Spotify|Apple Music).*$/i, "").trim();
          const found = await searchTracks(parsed, 1);
          if (found[0]?.url) return { target: found[0].url, vid: found[0].vid, title: found[0].title };
          return { target: `ytsearch1:${parsed}`, vid: "", title: cleanTitle(parsed) };
        }
      } catch (_) {}
    }
    const m = query.match(/(?:v=|youtu\.be\/|shorts\/)([A-Za-z0-9_-]{11})/);
    return { target: query, vid: m ? m[1] : "", title: "" };
  }
  const results = await searchTracks(query, 1);
  return results[0]?.url ? { target: results[0].url, vid: results[0].vid, title: results[0].title } : { target: `ytsearch1:${query}`, vid: "", title: cleanTitle(query) };
}
const FX_FILTERS = {
  slowed: "asetrate=44100*0.85,aresample=44100,aecho=0.8:0.88:60:0.4",
  bass: "bass=g=13:f=110:w=0.6",
  nightcore: "asetrate=44100*1.25,aresample=44100",
  "8d": "apulsator=hz=0.125",
  vaporwave: "asetrate=44100*0.80,aresample=44100,lowpass=f=3500",
};

async function fetchArtworkBuffer(vid) {
  if (!vid || !/^[A-Za-z0-9_-]{11}$/.test(vid)) return null;
  const ytArt = `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
  const urls = isPlayerApiUp() ? [`${PLAYER_API}/api/artwork?id=${vid}`, ytArt] : [ytArt];
  for (const url of urls) {
    try { const res = await axios.get(url, { responseType: "arraybuffer", timeout: 10000, ...(url.startsWith(PLAYER_API) ? { headers: apiHeaders() } : {}) }); if (res.data?.byteLength > 1000) return Buffer.from(res.data); } catch (e) { if (url.startsWith(PLAYER_API)) markApiDown(e); }
  }
  return null;
}

async function downloadViaContainer(stamp, target, formatArgs, outPath) {
  const cTpl = `/tmp/${stamp}.%(ext)s`;
  await runBin("docker", ["exec", "yukkimusicbot", "python3", "-m", "yt_dlp", "--proxy", "http://warp:1080", "--extractor-args", "youtube:player_client=mweb,tv;youtubepot-bgutilhttp:base_url=http://bgutil-provider:4416", "--no-playlist", "--no-warnings", ...formatArgs, "-o", cTpl, target], 300000);
  const cFile = await runBin("docker", ["exec", "yukkimusicbot", "sh", "-c", `ls /tmp/${stamp}.* 2>/dev/null | head -n 1`], 10000);
  if (!cFile) throw new Error("Container download produced no file.");
  const finalLocal = outPath || path.join(TMP_DIR, `${stamp}${path.extname(cFile) || ".mp4"}`);
  await runBin("docker", ["cp", `yukkimusicbot:${cFile}`, finalLocal], 60000);
  await runBin("docker", ["exec", "yukkimusicbot", "rm", "-f", cFile], 10000).catch(() => {});
  return finalLocal;
}

async function downloadMedia(query, options = {}) {
  const mode = options.mode || "audio", fx = (options.fx || "").toLowerCase();
  const onProgress = typeof options.onProgress === "function" ? options.onProgress : async () => {};
  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const extraArgs = getDockerBypassArgs();

  await onProgress("🔎 *SEARCHING*", "Finding best stream match...", cleanTitle(query));
  const resolved = await resolveQueryToTarget(query);
  let { vid, title } = resolved;

  if (!vid || !title) {
    try {
      const [idPart, titlePart] = (await runYtDlp( [...extraArgs, "--no-playlist", "--print", "%(id)s\t%(title)s", resolved.target], 30000)).split("\n")[0].split("\t");
      if (!vid && idPart) vid = idPart.trim();
      if (!title && titlePart) title = cleanTitle(titlePart);
    } catch (_) {}
  }
  if (!title) title = cleanTitle(query);

  if (mode === "video") {
    await onProgress("⬇️ *DOWNLOADING VIDEO*", netCache.warpIp ? "Fetching MP4 video stream via WARP..." : "Fetching MP4 video stream...", title);
    const outTpl = path.join(TMP_DIR, `${stamp}.%(ext)s`);
    const vArgs = ["-f", "best[height<=720][ext=mp4]/bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best", "--merge-output-format", "mp4"];
    try {
      await runYtDlp( [...extraArgs, "--no-playlist", "--no-warnings", ...vArgs, "-o", outTpl, resolved.target], 300000);
    } catch (e) {
      if (HAS_DOCKER && netCache.hasYukki) await downloadViaContainer(stamp, resolved.target, vArgs, path.join(TMP_DIR, `${stamp}.mp4`));
      else throw e;
    }
    const files = fs.readdirSync(TMP_DIR).filter((f) => f.startsWith(stamp));
    if (!files.length) throw new Error("Video download produced no file.");
    const fp = path.join(TMP_DIR, files[0]);
    return { filePath: fp, title, vid, sizeBytes: fs.statSync(fp).size };
  }

  await onProgress("⬇️ *DOWNLOADING AUDIO*", "Streaming audio (supports full mixtapes)...", title);
  const rawTmp = path.join(TMP_DIR, `${stamp}.raw`), outMp3 = path.join(TMP_DIR, `${stamp}.mp3`);
  let gotRaw = false;

  if (isPlayerApiUp() && vid && /^[A-Za-z0-9_-]{11}$/.test(vid)) {
    try {
      const res = await axios.get(`${PLAYER_API}/api/stream/yt_${vid}`, { responseType: "arraybuffer", headers: apiHeaders(), timeout: 120000 });
      const ct = String(res.headers?.["content-type"] || "");
      if (res.data?.byteLength > 10000 && !ct.includes("text/") && !ct.includes("json")) {
        fs.writeFileSync(rawTmp, Buffer.from(res.data));
        gotRaw = true;
      } else { console.warn("[PLAYER_API stream] bad response", res.status, ct, res.data?.byteLength || 0); }
    } catch (e) { console.warn("[PLAYER_API stream]", e.response?.status || e.code || e.message); markApiDown(e); }
  }

  if (!gotRaw) {
    try {
      await runYtDlp( [...extraArgs, "--no-playlist", "-f", "bestaudio/best", "-o", path.join(TMP_DIR, `${stamp}_src.%(ext)s`), resolved.target], 300000);
      const srcFiles = fs.readdirSync(TMP_DIR).filter((f) => f.startsWith(`${stamp}_src`));
      if (!srcFiles.length) throw new Error("No host audio file.");
      fs.renameSync(path.join(TMP_DIR, srcFiles[0]), rawTmp);
    } catch (e) {
      if (HAS_DOCKER && netCache.hasYukki) await downloadViaContainer(stamp, resolved.target, ["-f", "bestaudio/best"], rawTmp);
      else throw e;
    }
  }

  if (!fs.existsSync(rawTmp) || fs.statSync(rawTmp).size < 2048) {
    throw new Error("Downloaded audio stream was empty or blocked.");
  }

  await onProgress("🎛️ *CONVERTING TO MP3*", "Encoding audio & embedding cover metadata...", title);
  const ffArgs = ["-hide_banner", "-loglevel", "error", "-y", "-i", rawTmp, ...(fx && FX_FILTERS[fx] ? ["-af", FX_FILTERS[fx]] : []), "-vn", "-acodec", "libmp3lame", "-b:a", "128k", "-threads", "0", "-metadata", `title=${title}`, "-metadata", "artist=BLACKY MUSIC", "-f", "mp3", outMp3];
  try {
    await runBin(FFMPEG_BIN, ffArgs, 300000);
  } finally {
    try { if (fs.existsSync(rawTmp)) fs.unlinkSync(rawTmp); } catch (_) {}
  }

  return { filePath: outMp3, title, vid, thumb: await fetchArtworkBuffer(vid), sizeBytes: fs.statSync(outMp3).size };
}

async function identifyAudioBuffer(mediaBuffer, ext = "ogg") {
  const stamp = `shazam_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const inFile = path.join(TMP_DIR, `${stamp}.${ext}`), clipFile = path.join(TMP_DIR, `${stamp}.wav`);
  fs.writeFileSync(inFile, mediaBuffer);
  try {
    await runBin(FFMPEG_BIN, ["-hide_banner", "-loglevel", "error", "-y", "-i", inFile, "-t", "12", "-ar", "44100", "-ac", "1", clipFile], 20000);
    const py = "import asyncio,json,sys\nasync def m():\n from shazamio import Shazam\n s=Shazam()\n fn=getattr(s,'recognize',None) or getattr(s,'recognize_song')\n o=await fn(sys.argv[1])\n t=o.get('track') or {}\n print(json.dumps({'title':t.get('title',''),'artist':t.get('subtitle','')}))\nasyncio.run(m())";
    return JSON.parse((await runBin(PYTHON_BIN, ["-c", py, clipFile], 25000)) || "{}");
  } finally { for (const f of [inFile, clipFile]) { try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch (_) {} } }
}

module.exports = { PLAYER_API, cleanTitle, searchTracks, downloadMedia, identifyAudioBuffer, getProxyStatus, FX_FILTERS };
