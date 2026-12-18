const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const PREFIX = "BLACKY~";

function encodeSessionFile(credsPath) {
  const raw = fs.readFileSync(credsPath);
  return PREFIX + zlib.gzipSync(raw, { level: 9 }).toString("base64");
}

function decodeSessionId(input) {
  let s = String(input || "").trim();
  if (!s) return null;
  if (s.startsWith(PREFIX)) s = s.slice(PREFIX.length).trim();
  if (s.startsWith("{")) {
    JSON.parse(s);
    return Buffer.from(s, "utf8");
  }
  const buf = Buffer.from(s, "base64");
  if (!buf.length) throw new Error("Empty SESSION_ID");
  const out = buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b ? zlib.gunzipSync(buf) : buf;
  const parsed = JSON.parse(out.toString("utf8"));
  if (!parsed || typeof parsed !== "object" || !parsed.noiseKey) {
    throw new Error("Invalid WhatsApp creds payload");
  }
  return out;
}

function restoreSessionFromEnv(authDir = path.join(__dirname, "..", "auth")) {
  const sid = (process.env.SESSION_ID || "").trim();
  const credsPath = path.join(authDir, "creds.json");
  if (!sid || fs.existsSync(credsPath)) return false;
  fs.mkdirSync(authDir, { recursive: true });
  const tmp = `${credsPath}.tmp`;
  fs.writeFileSync(tmp, decodeSessionId(sid), { mode: 0o600 });
  fs.renameSync(tmp, credsPath);
  console.log("[session] restored auth/creds.json from SESSION_ID");
  return true;
}

module.exports = { PREFIX, encodeSessionFile, decodeSessionId, restoreSessionFromEnv };
