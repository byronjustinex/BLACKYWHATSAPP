const fs = require("fs");
const path = require("path");
const ui = require("../lib/ui");

const CMDS = ["scramble", "lyricquiz", "gamestop"];
const SCORE_FILE = path.join(__dirname, "..", "data", "wordgames_scores.json");

const WORDS = [
  { w: "guitar", h: "Music" }, { w: "melody", h: "Music" }, { w: "chorus", h: "Music" },
  { w: "speaker", h: "Music" }, { w: "concert", h: "Music" }, { w: "diamond", h: "Gem" },
  { w: "nairobi", h: "City" }, { w: "kenya", h: "Country" }, { w: "dolphin", h: "Animal" },
  { w: "network", h: "Tech" }, { w: "browser", h: "Tech" }, { w: "battery", h: "Tech" },
  { w: "sunrise", h: "Nature" }, { w: "thunder", h: "Nature" }, { w: "planet", h: "Space" },
  { w: "rocket", h: "Space" }, { w: "coffee", h: "Drink" }, { w: "pizza", h: "Food" },
];

const QUIZ_SONGS = [
  "Blinding Lights", "Shape of You", "Essence", "Last Last", "Calm Down",
  "As It Was", "Levitating", "Heat Waves", "Sunflower", "Someone Like You",
];

const games = new Map(); // jid -> { type, answer, hint, startedAt }

function loadScores() {
  try { return JSON.parse(fs.readFileSync(SCORE_FILE, "utf8")); } catch { return {}; }
}
function saveScores(s) {
  try {
    fs.mkdirSync(path.dirname(SCORE_FILE), { recursive: true });
    fs.writeFileSync(SCORE_FILE, JSON.stringify(s, null, 2));
  } catch {}
}
function addScore(uid, name, pts) {
  const s = loadScores();
  if (!s[uid]) s[uid] = { name: name || uid, pts: 0, wins: 0 };
  s[uid].name = name || s[uid].name;
  s[uid].pts += pts;
  s[uid].wins += 1;
  saveScores(s);
}
function scrambleWord(w) {
  const arr = w.toUpperCase().split("");
  for (let i = 0; i < 6; i++) {
    arr.sort(() => Math.random() - 0.5);
    if (arr.join("") !== w.toUpperCase()) break;
  }
  return arr.join(" ");
}
function senderInfo(msg) {
  const uid = (msg?.key?.participant || msg?.key?.remoteJid || "unknown").split("@")[0].split(":")[0];
  return { uid, name: msg?.pushName || uid };
}

async function fetchLyricQuiz() {
  const q = QUIZ_SONGS[Math.floor(Math.random() * QUIZ_SONGS.length)];
  const r = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error("Lyrics service unavailable");
  const list = await r.json();
  const hit = Array.isArray(list) ? list.find((x) => x.plainLyrics) : null;
  if (!hit) throw new Error("No lyrics found");
  const lines = hit.plainLyrics.split("\n").map((l) => l.trim()).filter((l) => l.length > 20 && l.length < 70 && !l.startsWith("["));
  const line = lines[Math.floor(Math.random() * Math.min(lines.length, 15))] || lines[0];
  const words = line.split(/\s+/).filter((w) => /^[a-zA-Z]{4,}$/.test(w));
  if (!words.length) throw new Error("Could not pick a word");
  const target = words[Math.floor(Math.random() * words.length)];
  const masked = line.replace(new RegExp(`\\b${target}\\b`, "i"), "_____");
  return { answer: target.toLowerCase(), masked, track: hit.trackName, artist: hit.artistName };
}

async function handle({ cmd, arg, jid, msg, reply }) {
  if (!CMDS.includes(cmd)) return false;
  const sub = (arg || "").trim().toLowerCase();

  if (cmd === "gamestop") {
    const entries = Object.values(loadScores()).sort((a, b) => b.pts - a.pts).slice(0, 10);
    const lines = entries.length
      ? entries.map((e, i) => `${i + 1}. *${e.name}* — *${e.pts}* pts (${e.wins} wins)`)
      : ["No scores yet. Play `.scramble` or `.lyricquiz`!"];
    await reply(ui.card("🏆 *GAME LEADERBOARD*", [{ lines }]));
    return true;
  }

  if (sub === "stop" || sub === "end") {
    const g = games.get(jid);
    if (!g) return (await reply(ui.info("GAME", "No active game in this chat.")), true);
    games.delete(jid);
    await reply(ui.ok("STOPPED", `Game ended. Answer was *${g.answer.toUpperCase()}*.`));
    return true;
  }

  if (cmd === "scramble") {
    const pick = WORDS[Math.floor(Math.random() * WORDS.length)];
    games.set(jid, { type: "scramble", answer: pick.w, hint: pick.h, pts: 3 });
    await reply(ui.card("🔀 *WORD SCRAMBLE*", [
      { lines: [
        `Unscramble: *${scrambleWord(pick.w)}*`,
        `Hint: _${pick.h}_ · *+3 pts*`,
        "",
        "Type the word casually in chat to win!",
      ] },
    ]));
    return true;
  }

  if (cmd === "lyricquiz") {
    try {
      const q = await fetchLyricQuiz();
      games.set(jid, { type: "lyricquiz", answer: q.answer, hint: `${q.track} — ${q.artist}`, pts: 5 });
      await reply(ui.card("🎤 *FINISH THE LYRIC*", [
        { lines: [
          `_${q.masked}_`,
          `Song: *${q.track}* (${q.artist}) · *+5 pts*`,
          "",
          "Type the missing word casually in chat!",
        ] },
      ]));
    } catch (e) {
      await reply(ui.err("LYRIC QUIZ", e.message));
    }
    return true;
  }
  return true;
}

async function handleCasual({ text, jid, msg, reply }) {
  const g = games.get(jid);
  if (!g) return false;
  const clean = (text || "").trim().toLowerCase().replace(/[^a-z]/g, "");
  if (clean !== g.answer) return false;
  const { uid, name } = senderInfo(msg);
  games.delete(jid);
  addScore(uid, name, g.pts);
  await reply(ui.card("🎉 *CORRECT!*", [
    { lines: [`*${name}* got it: *${g.answer.toUpperCase()}* (+${g.pts} pts)`] },
  ]));
  return true;
}

module.exports = { handle, handleCasual };
