const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const { promisify } = require("util");
const ui = require("../lib/ui");
const { norm, loadOps, setOps, setAfk, clearAfk } = require("../lib/ops");

const run = promisify(execFile);
const ROOT = path.join(__dirname, "..");
const TOGGLES = { autoread: "autoRead", autotyping: "autoTyping", autorecord: "autoRecord", antivo: "antiVo" };
const CMDS = ["setppbot", "setnamebot", "setbio", "cleartmp", "update", "afk", ...Object.keys(TOGGLES)];
const unwrap = (m) => { let c = m; for (let i = 0; i < 5 && c; i++) { const n = c.ephemeralMessage?.message || c.viewOnceMessage?.message || c.viewOnceMessageV2?.message || c.viewOnceMessageV2Extension?.message; if (!n) break; c = n; } return c; };
const getDl = () => { try { return require("@whiskeysockets/baileys").downloadMediaMessage; } catch (_) { return require("baileys").downloadMediaMessage; } };

async function handle({ cmd, arg, jid, isPriv, msg, reply, sock }) {
  if (!CMDS.includes(cmd)) return false;
  const sender = norm(jid.endsWith("@g.us") ? (msg.key.participantAlt || msg.key.participant || jid) : (msg.key.remoteJidAlt || jid));

  if (cmd === "afk") {
    if (arg.trim().toLowerCase() === "off") { clearAfk(sender); await reply(ui.ok("AFK OFF", "Welcome back!")); }
    else { setAfk(sender, arg.trim() || "Busy right now"); await reply(ui.ok("AFK ON", `Reason: _${arg.trim() || "Busy right now"}_`)); }
    return true;
  }
  if (!isPriv) { await reply(ui.info("OWNER ONLY", "Only the bot owner/sudoers can use this command.")); return true; }

  if (TOGGLES[cmd]) {
    const key = TOGGLES[cmd], v = arg.trim().toLowerCase();
    if (v !== "on" && v !== "off") { await reply(ui.info(cmd.toUpperCase(), `Status: *${loadOps()[key] ? "ON" : "OFF"}*\nUsage: \`.${cmd} on\` or \`off\``)); return true; }
    setOps({ [key]: v === "on" });
    await reply(ui.ok(cmd.toUpperCase(), `Turned *${v.toUpperCase()}*.`));
    return true;
  }
  if (cmd === "setnamebot" || cmd === "setbio") {
    if (!arg.trim()) { await reply(ui.info("USAGE", `Send \`.${cmd} <text>\``)); return true; }
    try {
      if (cmd === "setnamebot") await sock.updateProfileName(arg.trim());
      else await sock.updateProfileStatus(arg.trim());
      await reply(ui.ok("UPDATED", `Bot ${cmd === "setnamebot" ? "name" : "bio"} updated.`));
    } catch (e) { await reply(ui.err("FAILED", e.message)); }
    return true;
  }
  if (cmd === "setppbot") {
    const inner = unwrap(msg.message), q = unwrap(inner?.extendedTextMessage?.contextInfo?.quotedMessage);
    const imgMsg = q?.imageMessage || inner?.imageMessage;
    if (!imgMsg) { await reply(ui.info("REPLY TO IMAGE", "Reply to a photo with `.setppbot` (or send a photo with `.setppbot` caption).")); return true; }
    try {
      const buf = await getDl()({ key: msg.key, message: { imageMessage: imgMsg } }, "buffer", {}, { reuploadRequest: sock.updateMediaMessage });
      await sock.updateProfilePicture(norm(sock.user?.id), buf);
      await reply(ui.ok("BOT DP UPDATED", "Profile picture changed."));
    } catch (e) { await reply(ui.err("FAILED", e.message)); }
    return true;
  }
  if (cmd === "cleartmp") {
    const dir = path.join(ROOT, "tmp"); let n = 0, bytes = 0;
    if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      try { const st = fs.lstatSync(p); if (st.isFile()) { bytes += st.size; fs.unlinkSync(p); n++; } } catch (_) {}
    }
    await reply(ui.ok("TMP CLEARED", `Removed *${n}* file(s) (*${(bytes / 1048576).toFixed(2)} MB* freed).`));
    return true;
  }
  if (cmd === "update") {
    try {
      const { stdout } = await run("git", ["pull", "--ff-only"], { cwd: ROOT, timeout: 30000 });
      await run("node", ["-c", "index.js"], { cwd: ROOT, timeout: 10000 });
      await reply(ui.ok("UPDATE CHECK", [stdout.trim().slice(0, 600) || "Up to date.", "_Run `sudo systemctl restart blackywhatsapp` if new files pulled._"]));
    } catch (e) { await reply(ui.err("UPDATE FAILED", (e.stderr || e.message || "").slice(0, 500))); }
    return true;
  }
  return false;
}
module.exports = { handle };
