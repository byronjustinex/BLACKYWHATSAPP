const ui = require("../lib/ui");
const CMDS = ["qr", "weather", "currency", "fx", "lyrics"];
const fetchT = (url) => fetch(url, { signal: AbortSignal.timeout(10000) });

async function handle({ cmd, arg, jid, msg, reply, sock, trackSent }) {
  if (!CMDS.includes(cmd)) return false;
  const q = arg.trim();
  if (!q) {
    const hints = { qr: ".qr <text or link>", weather: ".weather Nairobi", currency: ".currency 100 USD KES", fx: ".fx 100 USD KES", lyrics: ".lyrics <song title>" };
    await reply(ui.info("USAGE", `Send \`${hints[cmd]}\``)); return true;
  }
  try {
    if (cmd === "qr") {
      if (q.length > 500) { await reply(ui.info("TOO LONG", "Keep QR text under 500 characters.")); return true; }
      const r = await fetchT(`https://api.qrserver.com/v1/create-qr-code/?size=500x500&data=${encodeURIComponent(q)}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      trackSent(await sock.sendMessage(jid, { image: Buffer.from(await r.arrayBuffer()), caption: ui.ok("QR READY", `\`${q.slice(0, 120)}\``) }, { quoted: msg }));
      return true;
    }
    if (cmd === "weather") {
      const r = await fetchT(`https://wttr.in/${encodeURIComponent(q)}?format=j1`);
      if (!r.ok) throw new Error(`City not found (HTTP ${r.status})`);
      const d = await r.json(), c = d.current_condition?.[0], a = d.nearest_area?.[0];
      if (!c) throw new Error("No weather data returned.");
      const place = [a?.areaName?.[0]?.value, a?.country?.[0]?.value].filter(Boolean).join(", ") || q;
      await reply(ui.card(`🌤️ *WEATHER • ${place}*`, [{ lines: [`Condition: *${c.weatherDesc?.[0]?.value || "—"}*`, `Temp: *${c.temp_C}°C* (feels *${c.FeelsLikeC}°C*)`, `Humidity: *${c.humidity}%* · Wind: *${c.windspeedKmph} km/h*`] }]));
      return true;
    }
    if (cmd === "currency" || cmd === "fx") {
      const m = q.match(/^([\d.,]+)\s+([a-z]{3})\s+(?:to\s+)?([a-z]{3})$/i);
      if (!m) { await reply(ui.info("USAGE", "Example: `.currency 100 USD KES`")); return true; }
      const amt = Number(m[1].replace(/,/g, "")), from = m[2].toUpperCase(), to = m[3].toUpperCase();
      if (!Number.isFinite(amt) || amt <= 0) throw new Error("Invalid amount.");
      const r = await fetchT(`https://open.er-api.com/v6/latest/${from}`);
      const d = await r.json();
      if (d.result !== "success" || typeof d.rates?.[to] !== "number") throw new Error(`Rate unavailable for ${from} → ${to}.`);
      const out = (amt * d.rates[to]).toLocaleString("en-US", { maximumFractionDigits: 2 });
      await reply(ui.card("💱 *CURRENCY CONVERTER*", [{ lines: [`*${amt.toLocaleString("en-US")} ${from}* = *${out} ${to}*`, `Rate: 1 ${from} = ${d.rates[to].toFixed(4)} ${to}`] }]));
      return true;
    }
    if (cmd === "lyrics") {
      const r = await fetchT(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const list = await r.json();
      const hit = Array.isArray(list) ? list.find((x) => x.plainLyrics) : null;
      if (!hit) { await reply(ui.info("NOT FOUND", `No lyrics found for _${q}_.`)); return true; }
      const body = hit.plainLyrics.length > 3500 ? hit.plainLyrics.slice(0, 3500) + "\n…" : hit.plainLyrics;
      await reply(ui.card(`🎵 *${hit.trackName}*`, [{ lines: [`Artist: *${hit.artistName}*`, "", body] }]));
      return true;
    }
  } catch (e) { await reply(ui.err(cmd.toUpperCase(), e.message)); }
  return true;
}
module.exports = { handle };
