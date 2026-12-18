const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const pino = require("pino");
const QRCode = require("qrcode");
const { default: makeWASocket, useMultiFileAuthState, fetchLatestBaileysVersion, DisconnectReason, Browsers } = require("@whiskeysockets/baileys");
const { encodeSessionFile } = require("../lib/session_id");

const PORT = Number(process.env.PAIR_WEB_PORT || process.env.PORT || 3000);
const HOST = process.env.PAIR_WEB_HOST || "127.0.0.1";
const HTML = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
const MAX_JOBS = 5, JOB_TTL = 180000, DONE_TTL = 120000;
const jobs = new Map();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function cleanup(id) {
  const j = jobs.get(id);
  if (!j) return;
  try { j.sock?.end?.(undefined); } catch (_) {}
  try { fs.rmSync(j.dir, { recursive: true, force: true }); } catch (_) {}
  j.sock = null;
}

function dropJob(id) { cleanup(id); jobs.delete(id); }
const jsonRes = (res, code, data) => { res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(data)); };

async function runSocket(job) {
  const { state, saveCreds } = await useMultiFileAuthState(job.dir);
  const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }));
  const sock = makeWASocket({
    ...(version ? { version } : {}),
    auth: state,
    logger: pino({ level: "silent" }),
    browser: Browsers.ubuntu("Chrome"),
    printQRInTerminal: false,
    markOnlineOnConnect: false,
  });
  job.sock = sock;
  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", async ({ connection, lastDisconnect, qr }) => {
    if (job.state === "done" || job.state === "error" || !jobs.has(job.id)) return;
    if (qr) {
      if (job.mode === "code" && !job.codeRequested && !state.creds.registered) {
        job.codeRequested = true;
        try {
          const raw = await sock.requestPairingCode(job.phone);
          job.code = raw.length === 8 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw;
          job.state = "code";
        } catch (e) { job.state = "error"; job.error = e.message || "Pairing code failed"; cleanup(job.id); }
      } else if (job.mode === "qr") {
        job.qrDataUrl = await QRCode.toDataURL(qr, { width: 280, margin: 1 });
        job.state = "qr";
      }
    }
    if (connection === "open") {
      try {
        await new Promise((r) => setTimeout(r, 1500));
        await saveCreds();
        const sid = encodeSessionFile(path.join(job.dir, "creds.json"));
        const self = String(sock.user?.id || "").replace(/:\d+@/, "@");
        if (self) {
          await sock.sendMessage(self, { text: sid });
          await sock.sendMessage(self, { text: "Keep this SESSION_ID private. Paste it as SESSION_ID in your .env file to start your bot." });
        }
        job.sessionId = sid;
        job.state = "done";
        setTimeout(() => cleanup(job.id), 1000);
        setTimeout(() => dropJob(job.id), DONE_TTL);
      } catch (e) { job.state = "error"; job.error = e.message || "Failed to export session"; cleanup(job.id); }
    }
    if (connection === "close") {
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code === DisconnectReason.restartRequired || code === 515) {
        runSocket(job).catch((e) => { job.state = "error"; job.error = e.message; cleanup(job.id); });
      } else if (job.state !== "done") {
        job.state = "error";
        job.error = code === DisconnectReason.loggedOut ? "Logged out" : "Connection closed before pairing finished";
        cleanup(job.id);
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
        const job = { id, dir, mode, phone, state: "starting", ts: Date.now(), codeRequested: false };
        jobs.set(id, job);
        runSocket(job).catch((e) => { job.state = "error"; job.error = e.message; cleanup(id); });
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
