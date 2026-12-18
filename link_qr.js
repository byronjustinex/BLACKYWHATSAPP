if (!globalThis.crypto) globalThis.crypto = require("crypto").webcrypto;
const http = require("http");
const path = require("path");
const pino = require("pino");
const QRCode = require("qrcode");
const qrcodeTerminal = require("qrcode-terminal");
const baileys = require("@whiskeysockets/baileys");

const makeWASocket = baileys.default || baileys;
const { useMultiFileAuthState, fetchLatestWaWebVersion, makeCacheableSignalKeyStore } = baileys;

let latestQrDataUrl = "";
let connected = false;

http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  if (connected) {
    res.end("<html><body style='font-family:sans-serif;text-align:center;padding:50px'><h2>WhatsApp Linked!</h2><p>Return to your terminal, press Ctrl+C, and start blackywhatsapp.</p></body></html>");
  } else if (latestQrDataUrl) {
    res.end(`<html><head><meta http-equiv="refresh" content="3"></head><body style="background:#111;color:#fff;font-family:sans-serif;text-align:center;padding:40px"><h2>Scan with WhatsApp</h2><p>WhatsApp &rarr; Linked Devices &rarr; Link a Device</p><div style="background:#fff;display:inline-block;padding:20px;border-radius:16px;margin-top:12px"><img src="${latestQrDataUrl}" width="300" height="300"/></div></body></html>`);
  } else {
    res.end("<html><head><meta http-equiv='refresh' content='2'></head><body style='font-family:sans-serif;text-align:center;padding:50px'><h3>Generating WhatsApp QR code...</h3></body></html>");
  }
}).listen(8089, "127.0.0.1");

async function run() {
  const { state, saveCreds } = await useMultiFileAuthState(path.join(__dirname, "auth"));
  let version = [2, 3000, 1033846690];
  try {
    const v = await fetchLatestWaWebVersion({});
    if (v?.version) version = v.version;
  } catch (_) {}

  const logger = pino({ level: "silent" });
  const sock = makeWASocket({
    version,
    logger,
    auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logger) },
    browser: ["Ubuntu", "Chrome", "20.0.04"],
    printQRInTerminal: false,
    syncFullHistory: false,
  });

  sock.ev.on("creds.update", saveCreds);
  sock.ev.on("connection.update", async ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      latestQrDataUrl = await QRCode.toDataURL(qr, { width: 320, margin: 2 });
      console.log("\n📱 Scan this QR Code (or open the browser URL printed above):\n");
      qrcodeTerminal.generate(qr, { small: true });
    }
    if (connection === "open") {
      connected = true;
      console.log("\n✅ WHATSAPP LINKED SUCCESSFULLY! Press Ctrl+C now.\n");
    }
    if (connection === "close") {
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code === 401) {
        console.log("❌ Session rejected (401). Run again to get a fresh QR.");
        process.exit(1);
      }
      setTimeout(run, 2000);
    }
  });
}
run();
