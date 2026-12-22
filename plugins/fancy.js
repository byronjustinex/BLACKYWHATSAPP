const ui = require("../lib/ui");
const { fancytext, listall } = require("../lib/stylish-font");

const CMDS = ["fancy", "style"];

async function handle({ cmd, arg, reply }) {
  if (!CMDS.includes(cmd)) return false;
  const raw = (arg || "").trim();
  if (!raw) {
    await reply(ui.info("USAGE", [
      "`.fancy Hello World` — Preview 15+ stylish fonts",
      "`.fancy 5 Hello World` — Get one specific font style",
    ]));
    return true;
  }

  const m = raw.match(/^(\d+)\s+([\s\S]+)$/);
  if (m) {
    const idx = parseInt(m[1], 10);
    const text = m[2].trim();
    const out = typeof fancytext === "function" ? fancytext(text, idx) : text;
    await reply(out || text);
    return true;
  }

  try {
    const styles = typeof listall === "function" ? listall(raw) : [];
    if (!styles.length) throw new Error("No styles returned.");
    const lines = styles.slice(0, 18).map((s, i) => `*${i + 1}.* ${s}`);
    await reply(ui.card("✨ *FANCY FONTS*", [{ lines }], "Tip: `.fancy <number> <text>`"));
  } catch (e) {
    await reply(ui.err("FANCY FAILED", e.message));
  }
  return true;
}

module.exports = { handle };
