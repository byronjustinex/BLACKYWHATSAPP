const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const HTML_FILE = path.join(__dirname, "..", "pair.html");

function safeEq(a, b) {
  const ba = Buffer.from(String(a || "")), bb = Buffer.from(String(b || ""));
  return ba.length === bb.length && ba.length > 0 && crypto.timingSafeEqual(ba, bb);
}

function startPairServer(getSock) {
  const port = Number(process.env.PAIR_PORT || 0);
  if (!port || global.__blackyPairServer) return;
  const host = (process.env.PAIR_HOST || "127.0.0.1").trim();
  const token = (process.env.PAIR_TOKEN || "").trim();
  if (!token) {
    console.warn("[pair] PAIR_PORT set without PAIR_TOKEN — web pairing server skipped for safety.");
    return;
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url || "/", `http://127.0.0.1:${port}`);
    if (url.pathname === "/ping") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, service: "blacky-pair" }));
      return;
    }
    if (req.method === "GET" && url.pathname === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(fs.existsSync(HTML_FILE) ? fs.readFileSync(HTML_FILE) : "pair.html missing");
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/pair") {
      const provided = req.headers["x-pair-token"] || url.searchParams.get("token") || "";
      if (!safeEq(provided, token)) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Invalid PAIR_TOKEN" }));
        return;
      }
      let body = "";
      req.on("data", (chunk) => { body += chunk; if (body.length > 4096) req.destroy(); });
      req.on("end", async () => {
        try {
          const { phone } = JSON.parse(body || "{}");
          const digits = String(phone || "").replace(/\D/g, "");
          if (digits.length < 7 || digits.length > 15) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "Enter a valid number with country code." }));
            return;
          }
          const sock = getSock();
          if (!sock) throw new Error("Bot socket not ready.");
          if (sock.authState?.creds?.registered) {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ message: "Already linked" }));
            return;
          }
          const code = await sock.requestPairingCode(digits);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ code }));
        } catch (e) {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: e.message }));
        }
      });
      return;
    }
    res.writeHead(404); res.end("Not found");
  });

  server.on("error", (e) => console.error("[pair] Server error:", e.message));
  server.listen(port, host, () => console.log(`[pair] Web pairing listening on http://${host}:${port}`));
  global.__blackyPairServer = server;
}

module.exports = { startPairServer };
