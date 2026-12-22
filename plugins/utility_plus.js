const ui = require("../lib/ui");

const CMDS = ["movie", "advice", "apk"];

async function handle({ cmd, arg, jid, msg, reply }) {
  if (!CMDS.includes(cmd)) return false;

  // --- .advice ---
  if (cmd === "advice") {
    try {
      const r = await fetch("https://api.adviceslip.com/advice", { signal: AbortSignal.timeout(8000) });
      const data = await r.json();
      const text = data?.slip?.advice || "Stay curious and keep building.";
      await reply(ui.card("💡 *ADVICE*", [{ lines: [`_${text}_`] }]));
    } catch (e) {
      await reply(ui.err("ADVICE FAILED", e.message));
    }
    return true;
  }

  // --- .movie <title> ---
  if (cmd === "movie") {
    const q = (arg || "").trim();
    if (!q) return (await reply(ui.info("USAGE", "Example: `.movie Interstellar`")), true);
    try {
      const key = process.env.OMDB_API_KEY || "trilogy";
      const r = await fetch(`https://www.omdbapi.com/?t=${encodeURIComponent(q)}&apikey=${key}`, {
        signal: AbortSignal.timeout(10000),
      });
      const m = await r.json();
      if (m.Response === "False") {
        await reply(ui.info("NOT FOUND", `No movie found for *${q}*.`));
        return true;
      }
      await reply(ui.card(`🎬 *${m.Title} (${m.Year})*`, [
        { lines: [
          `Rating: *${m.imdbRating || "N/A"}/10* · Runtime: *${m.Runtime || "N/A"}*`,
          `Genre: *${m.Genre || "N/A"}*`,
          `Director: *${m.Director || "N/A"}*`,
          `Plot: _${m.Plot || "No summary."}_`,
        ] },
      ]));
    } catch (e) {
      await reply(ui.err("MOVIE FAILED", e.message));
    }
    return true;
  }

  // --- .apk <app name> ---
  if (cmd === "apk") {
    const q = (arg || "").trim();
    if (!q) return (await reply(ui.info("USAGE", "Example: `.apk Spotify`")), true);
    try {
      const r = await fetch(
        `https://ws75.aptoide.com/api/7/apps/search?query=${encodeURIComponent(q)}&limit=3`,
        { signal: AbortSignal.timeout(10000) }
      );
      const data = await r.json();
      const apps = data?.datalist?.list || [];
      if (!apps.length) {
        await reply(ui.info("NOT FOUND", `No APK found for *${q}*.`));
        return true;
      }
      const top = apps[0];
      const sizeMb = top.size ? `${(top.size / (1024 * 1024)).toFixed(1)} MB` : "N/A";
      await reply(ui.card("📦 *APK SEARCH*", [
        { lines: [
          `App: *${top.name}*`,
          `Package: \`${top.package}\``,
          `Version: *${top.file?.vername || "N/A"}* · Size: *${sizeMb}*`,
          `Download: ${top.file?.path || top.uname || "Unavailable"}`,
        ] },
      ]));
    } catch (e) {
      await reply(ui.err("APK SEARCH FAILED", e.message));
    }
    return true;
  }

  return true;
}

module.exports = { handle };
