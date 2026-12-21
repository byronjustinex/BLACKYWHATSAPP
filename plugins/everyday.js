const fs = require("fs");
const path = require("path");
const ui = require("../lib/ui");

const CMDS = ["remind", "reminders", "calc", "wiki", "define"];
const REMIND_FILE = path.join(__dirname, "..", "data", "reminders.json");
const fetchT = (url) => fetch(url, { signal: AbortSignal.timeout(10000) });

let activeSock = null;
const timers = new Map();

function loadReminders() {
  try { return JSON.parse(fs.readFileSync(REMIND_FILE, "utf8")); } catch { return []; }
}
function saveReminders(list) {
  try {
    fs.mkdirSync(path.dirname(REMIND_FILE), { recursive: true });
    fs.writeFileSync(REMIND_FILE, JSON.stringify(list, null, 2));
  } catch {}
}
function parseDuration(str) {
  const m = /^(\d+)\s*(s|sec|secs|m|min|mins|h|hr|hrs|d|day|days)$/i.exec(str || "");
  if (!m) return null;
  const n = parseInt(m[1], 10);
  const u = m[2].toLowerCase();
  if (u.startsWith("s")) return n * 1000;
  if (u.startsWith("m")) return n * 60000;
  if (u.startsWith("h")) return n * 3600000;
  if (u.startsWith("d")) return n * 86400000;
  return null;
}
function scheduleOne(r) {
  if (!activeSock || timers.has(r.id)) return;
  const delay = Math.max(1000, r.at - Date.now());
  const t = setTimeout(async () => {
    timers.delete(r.id);
    const list = loadReminders().filter((x) => x.id !== r.id);
    saveReminders(list);
    try {
      const mention = r.sender ? [r.sender] : [];
      const tag = r.sender ? `@${r.sender.split("@")[0]} ` : "";
      await activeSock.sendMessage(r.jid, {
        text: `⏰ *REMINDER*\n${tag}${r.text}`,
        mentions: mention,
      });
    } catch {}
  }, delay);
  timers.set(r.id, t);
}
function init(sock) {
  activeSock = sock;
  for (const r of loadReminders()) scheduleOne(r);
}

async function handle({ cmd, arg, jid, msg, reply, sock }) {
  if (!CMDS.includes(cmd)) return false;
  if (sock && !activeSock) init(sock);
  const q = (arg || "").trim();
  const sender = (msg?.key?.participant || msg?.key?.remoteJid || "").split(":")[0];

  // --- REMIND ---
  if (cmd === "remind") {
    const m = q.match(/^(\d+\s*(?:s|sec|secs|m|min|mins|h|hr|hrs|d|day|days))\s+([\s\S]+)$/i);
    if (!m) {
      await reply(ui.info("USAGE", "Example: `.remind 30m check the oven` or `.remind 2h call John`"));
      return true;
    }
    const ms = parseDuration(m[1].replace(/\s+/g, ""));
    if (!ms || ms < 5000 || ms > 30 * 86400000) {
      await reply(ui.info("INVALID TIME", "Use between `5s` and `30d`."));
      return true;
    }
    const r = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      jid,
      sender,
      text: m[2].trim(),
      at: Date.now() + ms,
    };
    const list = loadReminders();
    list.push(r);
    saveReminders(list);
    scheduleOne(r);
    await reply(ui.ok("REMINDER SET", `I'll remind you in *${m[1]}*: _${r.text}_`));
    return true;
  }

  if (cmd === "reminders") {
    const mine = loadReminders().filter((r) => r.jid === jid);
    if (!mine.length) {
      await reply(ui.info("REMINDERS", "No active reminders in this chat."));
      return true;
    }
    const lines = mine.map((r, i) => {
      const mins = Math.max(1, Math.ceil((r.at - Date.now()) / 60000));
      return `${i + 1}. *${r.text}* (in ~${mins}m)`;
    });
    await reply(ui.card("⏰ *ACTIVE REMINDERS*", [{ lines }]));
    return true;
  }

  // --- CALCULATOR ---
  if (cmd === "calc") {
    if (!q) { await reply(ui.info("USAGE", "Example: `.calc (25 * 4) + 10` or `.calc 15% of 4500`")); return true; }
    let expr = q.replace(/,/g, "").replace(/(\d+(?:\.\d+)?)\s*%\s*of\s*(\d+(?:\.\d+)?)/gi, "(($1/100)*$2)").replace(/×/g, "*").replace(/÷/g, "/").replace(/\^/g, "**");
    if (!/^[0-9+\-*/().\s%]+$/.test(expr)) {
      await reply(ui.info("INVALID", "Only numbers and math operators (`+ - * / ( ) % ^`) are allowed."));
      return true;
    }
    try {
      const res = Function(`"use strict"; return (${expr});`)();
      if (typeof res !== "number" || !Number.isFinite(res)) throw new Error("Invalid math result");
      await reply(ui.card("🧮 *CALCULATOR*", [{ lines: [`\`${q}\` = *${res.toLocaleString("en-US", { maximumFractionDigits: 6 })}*`] }]));
    } catch {
      await reply(ui.err("CALC", "Could not evaluate that expression."));
    }
    return true;
  }

  // --- WIKIPEDIA ---
  if (cmd === "wiki") {
    if (!q) { await reply(ui.info("USAGE", "Example: `.wiki Nairobi`")); return true; }
    try {
      const r = await fetchT(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(q.replace(/\s+/g, "_"))}`);
      if (!r.ok) throw new Error("Topic not found.");
      const d = await r.json();
      if (!d.extract) throw new Error("No summary available.");
      const url = d.content_urls?.desktop?.page || "";
      await reply(ui.card(`📚 *${d.title}*`, [{ lines: [d.extract.slice(0, 1200), ...(url ? ["", url] : [])] }]));
    } catch (e) {
      await reply(ui.err("WIKI", e.message));
    }
    return true;
  }

  // --- DICTIONARY ---
  if (cmd === "define") {
    if (!q) { await reply(ui.info("USAGE", "Example: `.define resilience`")); return true; }
    try {
      const word = q.split(/\s+/)[0].toLowerCase();
      const r = await fetchT(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`);
      if (!r.ok) throw new Error(`No definition found for *${word}*.`);
      const d = (await r.json())?.[0];
      const meaning = d?.meanings?.[0];
      const def = meaning?.definitions?.[0];
      if (!def?.definition) throw new Error("Definition unavailable.");
      const lines = [
        `_${meaning.partOfSpeech || "word"}_ ${d.phonetic ? `· \`${d.phonetic}\`` : ""}`,
        def.definition,
        ...(def.example ? ["", `Example: _"${def.example}"_`] : []),
      ];
      await reply(ui.card(`📖 *${(d.word || word).toUpperCase()}*`, [{ lines }]));
    } catch (e) {
      await reply(ui.err("DEFINE", e.message));
    }
    return true;
  }

  return true;
}

module.exports = { handle, init };
