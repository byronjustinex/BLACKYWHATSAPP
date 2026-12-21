const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const pino = require("pino");
const QRCode = require("qrcode");
const {
  default: makeWASocket,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason,
  Browsers,
} = require("@whiskeysockets/baileys");
const { encodeSessionFile } = require("../lib/session_id");

const PORT = Number(process.env.PAIR_WEB_PORT || process.env.PORT || 3000);
const HOST = process.env.PAIR_WEB_HOST || "127.0.0.1";
const HTML = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
const MAX_JOBS = 5, JOB_TTL = 180000, DONE_TTL = 120000, MAX_RESTARTS = 3;
const jobs = new Map();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function detachSock(sock) {
  if (!sock) return;
  try { sock.ev?.removeAllListeners?.("creds.update"); } catch (_) {}
  try { sock.ev?.removeAllListeners?.("connection.update"); } catch (_) {}
  try { sock.end?.(undefined); } catch (_) {}
}

function cleanup(id) {
  const j = jobs.get(id);
  if (!j || j.cleaned) return;
  j.cleaned = true;
  const sock = j.sock;
  j.sock = null;
  detachSock(sock);
  const dir = j.dir;
  Promise.resolve(j.saveQueue)
    .catch(() => {})
    .finally(() => {
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
    });
}

function dropJob(id) { cleanup(id); jobs.delete(id); }

function findBannerImage() {
  const assetsDir = path.join(__dirname, "..", "assets");
  if (!fs.existsSync(assetsDir)) return null;
  const imgs = fs.readdirSync(assetsDir).filter((f) => /\.(png|jpe?g)$/i.test(f)).sort();
  if (!imgs.length) return null;
  const preferred = imgs.find((f) => /logo|blacky|banner|menu/i.test(f)) || imgs[0];
  return path.join(assetsDir, preferred);
}

function buildOwnerCardText() {
  const botName = process.env.BOT_NAME || "BLACKY BOT";
  const version = process.env.BOT_VERSION || "2.0.0";
  const owner = process.env.CARD_OWNER_NAME || "𝖁𝖞𝖗𝖔𝖓 𝕵𝖚𝖘𝖙𝖎𝖓𝖊𓅓";
  const contact = process.env.CARD_OWNER_CONTACT || "https://wa.me/17282260157";
  const aiLine = process.env.CARD_AI_ENGINE || "*qwen2.5:7b* + Offline Whisper";
  return [
    "⚡ *" + botName + "*",
    "",
    "> Version: *" + version + "* · Node *" + process.version + "*",
    "> Owner: " + owner,
    "> Contact: " + contact,
    "> AI Engine: " + aiLine,
    "> Features: Music · Stickers (`.s/.sv/.ttstk/.take`) · Status · Anti-Delete · Group Admin",
    "",
    "*COMMUNITY & LINKS*",
    "> 📢 *WhatsApp Channel:* https://whatsapp.com/channel/0029VbBlYJI3AzNJtZ2Ud01r",
    "> ✈️ *Telegram Channel:* https://t.me/blackytechx",
    "> 💬 *Telegram Group:* https://t.me/blackytechh",
    "> ▶️ *YouTube:* https://www.youtube.com/@byronjustinex",
    "> 🐙 *GitHub:* https://github.com/byronjustinex",
    "> 💻 *GitHub Repo:* https://github.com/byronjustinex/BLACKYWHATSAPP",
  ].join("\n");
}

async function sendSelfDmWithRetry(sock, jid, payload, label, jobId) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await sock.sendMessage(jid, payload);
      console.log(`[pair-web] sent ${label} (${jobId}) attempt ${attempt}`);
      return true;
    } catch (err) {
      const code = err?.output?.statusCode ?? "";
      const stackTop = (err?.stack || "").split("\n").slice(0, 6).join(" | "); console.error(`[pair-web] failed ${label} (${jobId}) attempt ${attempt}:`, { jid, status: code, data: err?.data, msg: err?.message, stack: stackTop });
      if (attempt < 2) await new Promise((r) => setTimeout(r, 2500));
    }
  }
  return false;
}

const jsonRes = (res, code, data) => {
  res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
};

function makeSafeSaveCreds(job, saveCreds) {
  return () => {
    if (job.cleaned || !fs.existsSync(job.dir)) return Promise.resolve();
    job.saveQueue = job.saveQueue
      .then(async () => {
        if (job.cleaned || !fs.existsSync(job.dir)) return;
        await saveCreds();
      })
      .catch((err) => {
        if (err?.code !== "ENOENT") {
          console.error(`[pair-web] saveCreds error (${job.id}):`, err?.message || err);
        }
      });
    return job.saveQueue;
  };
}

function failJob(job, message, err) {
  if (job.state === "done" || job.cleaned) return;
  if (err) {
    console.error(`[pair-web] job ${job.id} error:`, message, err?.output?.statusCode ?? "", err?.message || err);
  }
  job.state = "error";
  job.error = message;
  cleanup(job.id);
}

async function withTimeout(promise, ms, label) {
  let t;
  try {
    return await Promise.race([
      promise,
      new Promise((_, rej) => { t = setTimeout(() => rej(new Error(label || "timeout")), ms); }),
    ]);
  } finally {
    clearTimeout(t);
  }
}

async function resolveWaVersion(baileysPkg) {
  const fallback = [2, 3000, 1033846690];
  const candidates = [{ ver: fallback, src: "fallback", latest: false }];
  const add = (ver, src, latest) => {
    if (Array.isArray(ver) && ver.length === 3 && ver.every((n) => Number.isFinite(Number(n)))) {
      candidates.push({ ver: ver.map(Number), src, latest: Boolean(latest) });
    }
  };
  if (typeof baileysPkg.fetchLatestWaWebVersion === "function") {
    try {
      const r = await withTimeout(baileysPkg.fetchLatestWaWebVersion({}), 6000, "waWeb timeout");
      if (r?.version) add(r.version, "waWeb", r.isLatest !== false && !r.error);
      if (r?.error) console.warn("[pair-web] waWeb fetch err:", r.error?.message || r.error);
    } catch (e) { console.warn("[pair-web] waWeb fetch err:", e?.message || e); }
  }
  try {
    const r = await withTimeout(fetchLatestBaileysVersion(), 6000, "baileysVer timeout");
    if (r?.version) add(r.version, "baileys", r.isLatest !== false && !r.error);
    if (r?.error) console.warn("[pair-web] baileysVer err:", r.error?.message || r.error);
  } catch (e) { console.warn("[pair-web] baileysVer err:", e?.message || e); }
  if (typeof fetch === "function") {
    try {
      const res = await fetch("https://web.whatsapp.com/sw.js", {
        headers: { "User-Agent": "Mozilla/5.0" },
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const txt = await res.text();
        const m = txt.match(/client_revision\\?"?\s*[:=]\s*(\d{7,12})/);
        if (m) add([2, 3000, Number(m[1])], "sw.js", true);
      }
    } catch (e) { console.warn("[pair-web] sw.js err:", e?.message || e); }
  }
  const verified = candidates.filter((c) => c.latest);
  const pool = verified.length ? verified : candidates;
  pool.sort((a, b) => b.ver[0] - a.ver[0] || b.ver[1] - a.ver[1] || b.ver[2] - a.ver[2]);
  const best = pool[0];
  console.log(`[pair-web] WA version=${best.ver.join(".")} src=${best.src} verified=${best.latest} candidates=${candidates.map((c) => `${c.src}:${c.ver[2]}${c.latest ? "*" : ""}`).join(",")}`);
  return best.ver;
}

async function runSocket(job) {
  if (job.cleaned || job.state === "done" || job.state === "error" || !jobs.has(job.id)) return;

  const { state, saveCreds } = await useMultiFileAuthState(job.dir);
  const safeSaveCreds = makeSafeSaveCreds(job, saveCreds);

  const baileysPkg = require("@whiskeysockets/baileys");
  const sockLogger = pino(
    { level: "debug" },
    {
      write(line) {
        if (
          line.includes("fetching sessions") ||
          line.includes('"level":50') ||
          line.includes('"level":60') ||
          (line.includes('"level":40') && !line.includes("link-preview-js") && !line.includes("No image processing"))
        ) {
          process.stdout.write(line);
        }
      },
    }
  );
  let baileysVer = "unknown";
  try { baileysVer = require("@whiskeysockets/baileys/package.json").version; } catch (_) {}
  const version = await resolveWaVersion(baileysPkg);
  job.waVersion = version.join(".");
  if (job.cleaned || job.state === "done" || job.state === "error" || !jobs.has(job.id)) return;

  const sock = makeWASocket({
    version,
    auth: { creds: state.creds, keys: baileysPkg.makeCacheableSignalKeyStore(state.keys, sockLogger) },
    logger: sockLogger,
    browser: ["Ubuntu", "Chrome", "20.0.04"],
    printQRInTerminal: false,
    markOnlineOnConnect: true,
    syncFullHistory: false,
  });
  job.sock = sock;
  sock.ev.on("creds.update", safeSaveCreds);

  sock.ev.on("connection.update", async ({ connection, lastDisconnect, qr }) => {
    if (job.cleaned || job.sock !== sock || job.state === "done" || job.state === "error" || !jobs.has(job.id)) return;

    if (qr) {
      if (job.mode === "code" && !job.codeRequested && !state.creds.registered) {
        job.codeRequested = true;
        try {
          const raw = await sock.requestPairingCode(job.phone);
          if (job.cleaned || job.sock !== sock) return;
          job.code = raw.length === 8 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw;
          job.state = "code";
        } catch (e) {
          failJob(job, e?.message || "Pairing code failed", e);
          return;
        }
      } else if (job.mode === "qr") {
        try {
          job.qrDataUrl = await QRCode.toDataURL(qr, { width: 280, margin: 1 });
          job.state = "qr";
        } catch (e) {
          console.error(`[pair-web] QR render error (${job.id}):`, e?.message || e);
        }
      }
    }

    if (connection === "open") {
      if (job.opened) return;
      job.opened = true;
      try {
        await new Promise((r) => setTimeout(r, 1500));
        if (job.cleaned || !jobs.has(job.id)) return;
        await safeSaveCreds();
        const sid = encodeSessionFile(path.join(job.dir, "creds.json"));

        job.sessionId = sid;
        job.state = "done";
        setTimeout(() => dropJob(job.id), DONE_TTL);

        const rawId = sock.user?.id || state.creds?.me?.id || "";
        const self = String(rawId).replace(/:\d+@/, "@");
        const lid = sock.user?.lid || state.creds?.me?.lid || "";
        console.log(`[pair-web] open (${job.id}): self=${self || "EMPTY"} lid=${lid || "none"} ver=${JSON.stringify(version)} baileys=${baileysVer} node=${process.version} meKeys=${Object.keys(sock.user || {}).join(",")}`);
        if (self) {
          await new Promise((r) => setTimeout(r, 2000));
          if (!job.cleaned) {
            let target = self;
            let sidOk = await sendSelfDmWithRetry(sock, target, { text: sid }, "SESSION_ID", job.id);
            const liveLid = String(sock.user?.lid || state.creds?.me?.lid || "").replace(/:\d+@/, "@");
            if (!sidOk && liveLid && liveLid !== target) {
              console.log(`[pair-web] retrying via LID (${job.id}): ${liveLid}`);
              target = liveLid;
              sidOk = await sendSelfDmWithRetry(sock, target, { text: sid }, "SESSION_ID-lid", job.id);
            }
            if (!sidOk) {
              console.error(`[pair-web] self-DM aborted (${job.id}):`, {
                self,
                liveLid: liveLid || "none",
                ver: version,
                baileys: baileysVer,
                node: process.version,
              });
            } else {
              await new Promise((r) => setTimeout(r, 500));
              await sendSelfDmWithRetry(
                sock,
                target,
                { text: "Keep this SESSION_ID private. Paste it as SESSION_ID in your .env file to start your bot." },
                "warning",
                job.id
              );
              await new Promise((r) => setTimeout(r, 500));
              const caption = buildOwnerCardText();
              const imgPath = findBannerImage();
              let cardOk = false;
              if (imgPath) {
                try {
                  cardOk = await sendSelfDmWithRetry(
                    sock,
                    target,
                    { image: fs.readFileSync(imgPath), caption },
                    "owner-card-image",
                    job.id
                  );
                } catch (readErr) {
                  console.error(`[pair-web] image read failed (${job.id}):`, readErr?.message || readErr);
                }
              }
              if (!cardOk) {
                await sendSelfDmWithRetry(sock, target, { text: caption }, "owner-card-text", job.id);
              }
            }
          }
        } else {
          console.error(`[pair-web] skipped self-DM (${job.id}): no user id on socket`);
        }
        setTimeout(() => cleanup(job.id), 5000);
      } catch (e) {
        failJob(job, e?.message || "Failed to export session", e);
      }
      return;
    }

    if (connection === "close") {
      const code = lastDisconnect?.error?.output?.statusCode;
      const reason = lastDisconnect?.error?.message || "";
      console.error(`[pair-web] close (${job.id}): code=${code ?? "unknown"} reason=${reason}`);

      if (code === DisconnectReason.restartRequired || code === 515) {
        job.restarts = (job.restarts || 0) + 1;
        if (job.restarts > MAX_RESTARTS) {
          failJob(job, "Too many restarts during pairing");
          return;
        }
        job.sock = null;
        detachSock(sock);
        await safeSaveCreds();
        runSocket(job).catch((e) => failJob(job, e?.message || "Failed to restart pairing socket", e));
      } else if (job.state !== "done") {
        const verTag = job.waVersion ? ` · ver=${job.waVersion}` : "";
        const errDetail = `code=${code ?? "unknown"}${reason ? ` · ${reason}` : ""}${verTag}`;
        failJob(job, code === DisconnectReason.loggedOut ? `Logged out (${errDetail})` : `Connection closed before pairing finished (${errDetail})`);
      }
    }
  });
}

setInterval(() => {
  const now = Date.now();
  for (const [id, j] of jobs) if (j.state !== "done" && now - j.ts > JOB_TTL) dropJob(id);
}, 30000).unref();

const server = http.createServer((req, res) => {
  const u = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  if (req.method === "GET" && u.pathname === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    return res.end(HTML);
  }
  if (req.method === "POST" && u.pathname === "/api/start") {
    const active = [...jobs.values()].filter((j) => j.state !== "done" && j.state !== "error").length;
    if (active >= MAX_JOBS) return jsonRes(res, 429, { error: "Server busy. Try again in a minute." });
    let body = "";
    req.on("data", (c) => { body += c; if (body.length > 2048) req.destroy(); });
    req.on("end", () => {
      try {
        const d = JSON.parse(body || "{}");
        const mode = d.mode === "code" ? "code" : "qr";
        const phone = String(d.phone || "").replace(/\D/g, "");
        if (mode === "code" && (phone.length < 7 || phone.length > 15 || phone.startsWith("0"))) {
          return jsonRes(res, 400, { error: "Use country code digits only (no + or leading 0)." });
        }
        const id = crypto.randomUUID();
        const dir = path.join(os.tmpdir(), `blacky_pair_${id}`);
        fs.mkdirSync(dir, { recursive: true });
        const job = {
          id,
          dir,
          mode,
          phone,
          state: "starting",
          ts: Date.now(),
          codeRequested: false,
          cleaned: false,
          opened: false,
          restarts: 0,
          saveQueue: Promise.resolve(),
        };
        jobs.set(id, job);
        runSocket(job).catch((e) => failJob(job, e?.message || "Failed to start pairing", e));
        return jsonRes(res, 200, { jobId: id });
      } catch (_) { return jsonRes(res, 400, { error: "Invalid request" }); }
    });
    return;
  }
  if (req.method === "GET" && u.pathname === "/api/status") {
    const id = u.searchParams.get("id") || "";
    if (!UUID_RE.test(id) || !jobs.has(id)) return jsonRes(res, 404, { state: "expired", error: "Session expired." });
    const j = jobs.get(id);
    return jsonRes(res, 200, { state: j.state, qrDataUrl: j.qrDataUrl, code: j.code, sessionId: j.sessionId, error: j.error });
  }
  res.writeHead(404); res.end("Not found");
});

server.listen(PORT, HOST, () => console.log(`[pair-web] listening on http://${HOST}:${PORT}`));
