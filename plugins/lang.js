const ui = require("../lib/ui");
const { getCfg, setCfg } = require("../lib/config_store");

const CMDS = ["lang", "language"];

async function handle(ctx) {
  const { cmd, arg, isPriv, reply } = ctx;
  if (!CMDS.includes(cmd)) return false;
  if (!isPriv) { await reply(ui.info("OWNER ONLY", "Only the bot owner/sudoers can change bot language.")); return true; }

  const v = arg.trim().toLowerCase();
  if (v === "en" || v === "english") {
    setCfg({ lang: "en" });
    await reply(ui.ok("LANGUAGE UPDATED", "Switched to *English (EN)*. Send `.menu` to preview."));
    return true;
  }
  if (v === "sw" || v === "swahili" || v === "kiswahili") {
    setCfg({ lang: "sw" });
    await reply(ui.ok("LUGHA IMEBADILISHWA", "Imebadilishwa kuwa *Kiswahili (SW)*. Tuma `.menu` kuona."));
    return true;
  }
  await reply(ui.card("🌍 *LANGUAGE / LUGHA*", [{
    lines: [`Current: *${getCfg().lang.toUpperCase()}*`, "Options: `.lang en` (English) · `.lang sw` (Kiswahili)"],
  }]));
  return true;
}

module.exports = { handle };
