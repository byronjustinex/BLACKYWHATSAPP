const ui = require("../lib/ui");
const { sendConnectWelcome } = require("../lib/welcome");

const CMDS = ["testwelcome", "welcome", "onboard"];

async function handle(ctx) {
  const { cmd, jid, isPriv, msg, reply, sock, trackSent } = ctx;
  if (!CMDS.includes(cmd)) return false;
  if (!isPriv) {
    await reply(ui.info("OWNER ONLY", "Only the bot owner/sudoers can run this test."));
    return true;
  }
  const ok = await sendConnectWelcome(sock, { force: true, trackSent, delayMs: 0 });
  if (ok) {
    const selfJid = String(sock?.user?.id || "").replace(/:\d+@/, "@");
    if (selfJid && jid !== selfJid) {
      await sock.sendMessage(jid, { react: { text: "✅", key: msg.key } }).catch(() => {});
    }
  } else {
    await reply(ui.err("WELCOME FAILED", "Could not send to the linked account's Message Yourself chat."));
  }
  return true;
}

module.exports = { handle };
