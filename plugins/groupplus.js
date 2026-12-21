const ui = require("../lib/ui");

const CMDS = ["tagall", "hidetag", "poll", "afk"];
const afkMap = new Map();

async function handle({ cmd, arg, jid, msg, reply, sock }) {
  if (!CMDS.includes(cmd)) return false;
  const isGroup = jid.endsWith("@g.us");
  const sender = (msg?.key?.participant || msg?.key?.remoteJid || "").split(":")[0];

  if (cmd === "afk") {
    const reason = (arg || "Away from keyboard").trim();
    afkMap.set(sender, { reason, since: Date.now() });
    await reply(ui.ok("AFK ON", `You're now AFK: _${reason}_`));
    return true;
  }

  if (cmd === "poll") {
    const parts = (arg || "").split("|").map((x) => x.trim()).filter(Boolean);
    if (parts.length < 3) {
      await reply(ui.info("POLL USAGE", "Example:\n`.poll Best genre? | Hip-Hop | Afrobeats | R&B`"));
      return true;
    }
    const name = parts[0];
    const values = parts.slice(1, 13);
    await sock.sendMessage(jid, { poll: { name, values, selectableCount: 1 } }, { quoted: msg });
    return true;
  }

  if (!isGroup) {
    await reply(ui.info("GROUP ONLY", `Use \`.${cmd}\` inside a group chat.`));
    return true;
  }

  const meta = await sock.groupMetadata(jid);
  const participants = (meta.participants || []).map((p) => p.id);
  const note = (arg || "Attention everyone!").trim();

  if (cmd === "hidetag") {
    await sock.sendMessage(jid, { text: note, mentions: participants }, { quoted: msg });
    return true;
  }

  if (cmd === "tagall") {
    const list = participants.map((id) => `• @${id.split("@")[0]}`).join("\n");
    await sock.sendMessage(
      jid,
      { text: ui.card(`📢 *${note}*`, [{ lines: [list] }]), mentions: participants },
      { quoted: msg }
    );
    return true;
  }
  return true;
}

module.exports = { handle, afkMap };
