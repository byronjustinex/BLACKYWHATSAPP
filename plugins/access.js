const ui = require("../lib/ui");
const { t } = require("../lib/i18n");
const { VALID_MODES, getCfg, setCfg } = require("../lib/config_store");
const { addSudo, delSudo, listSudo, normNum } = require("../lib/sudo");

const CMDS = ["mode", "worktype", "anticall", "rejectmsg", "addsudo", "delsudo", "listsudo", "sudo", "pair"];
const getCtx = (m) => m?.extendedTextMessage?.contextInfo || null;

function pickNumber(msg, arg) {
  const ci = getCtx(msg.message);
  if (ci?.mentionedJid?.[0]) return normNum(ci.mentionedJid[0]);
  if (ci?.participant) return normNum(ci.participant);
  return normNum(arg);
}

async function handle(ctx) {
  const { cmd, arg, jid, isPriv, msg, reply, sock } = ctx;
  if (!CMDS.includes(cmd)) return false;
  if (!isPriv) { await reply(ui.info("OWNER ONLY", t("owner_only"))); return true; }

  if (cmd === "mode" || cmd === "worktype") {
    const v = arg.trim().toLowerCase();
    if (!VALID_MODES.includes(v)) {
      await reply(ui.card("🔐 *WORK MODE*", [{
        lines: [
          `Current: *${getCfg().workMode.toUpperCase()}*`,
          "Options: `private` (owner only) · `public` (all users) · `group` · `inbox`",
          "Usage: `.mode group`",
        ],
      }]));
      return true;
    }
    setCfg({ workMode: v });
    await reply(ui.ok("WORK MODE UPDATED", `Now set to *${v.toUpperCase()}*.`));
    return true;
  }

  if (cmd === "anticall") {
    const v = arg.trim().toLowerCase();
    if (v === "on" || v === "off") {
      setCfg({ antiCall: v === "on" });
      await reply(ui.ok("ANTI-CALL", `Turned *${v.toUpperCase()}*.\nReject reply: _${getCfg().rejectMsg}_`));
      return true;
    }
    const c = getCfg();
    await reply(ui.card("📵 *ANTI-CALL*", [{
      lines: [
        `Status: *${c.antiCall ? "ON" : "OFF"}*`,
        `Reply: _${c.rejectMsg}_`,
        "Usage: `.anticall on/off` · `.rejectmsg <text>`",
      ],
    }]));
    return true;
  }

  if (cmd === "rejectmsg") {
    if (!arg.trim()) { await reply(ui.info("REJECT MESSAGE", `Current: _${getCfg().rejectMsg}_\nUsage: \`.rejectmsg <text>\``)); return true; }
    setCfg({ rejectMsg: arg.trim().slice(0, 300) });
    await reply(ui.ok("REJECT MESSAGE SAVED", arg.trim().slice(0, 300)));
    return true;
  }

  if (cmd === "addsudo") {
    const num = pickNumber(msg, arg);
    const res = addSudo(num);
    await reply(res.ok ? ui.ok("SUDO ADDED", `+${res.number} (total: ${res.count})`) : ui.err("SUDO FAILED", res.reason));
    return true;
  }
  if (cmd === "delsudo") {
    const num = pickNumber(msg, arg);
    const res = delSudo(num);
    await reply(res.ok ? ui.ok("SUDO REMOVED", `+${res.number} (total: ${res.count})`) : ui.err("SUDO FAILED", res.reason));
    return true;
  }
  if (cmd === "listsudo" || cmd === "sudo") {
    const list = listSudo();
    await reply(ui.card("👑 *DYNAMIC SUDO LIST*", [{
      lines: list.length ? list.map((n, i) => `${i + 1}. +${n}`) : ["_(No extra sudo numbers added yet.)_"],
    }], "_Use `.addsudo <number>` or `.delsudo <number>`_"));
    return true;
  }

  if (cmd === "pair") {
    const port = Number(process.env.PAIR_PORT || 0);
    const lines = [
      port ? `Web page active on port *${port}* (requires \`PAIR_TOKEN\` from \`.env\`).` : "Web page `pair.html` is ready — set `PAIR_PORT=8091` and `PAIR_TOKEN=<secret>` in `.env` to turn it on.",
      "SSH tunnel example: `ssh -L 8091:127.0.0.1:8091 ubuntu@YOUR_VPS_IP`",
    ];
    const num = normNum(arg);
    if (num.length >= 7 && !sock.authState?.creds?.registered) {
      try {
        const code = await sock.requestPairingCode(num);
        lines.unshift(`Pairing code for +${num}: \`${code}\``);
      } catch (e) {
        lines.unshift(`Pairing error: ${e.message}`);
      }
    } else if (sock.authState?.creds?.registered) {
      lines.unshift("This WhatsApp session is already linked & registered.");
    }
    await reply(ui.card("🔗 *WEB PAIRING*", [{ lines }]));
    return true;
  }

  return false;
}

module.exports = { handle };
