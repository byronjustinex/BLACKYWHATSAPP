const fs = require("fs");
const path = require("path");
const ui = require("../lib/ui");

const CMDS = ["wc", "wordchain"];
const SCORE_FILE = path.join(__dirname, "..", "data", "wordchain_scores.json");

const LEVELS = {
  easy: {
    label: "Easy",
    emoji: "🟢",
    turnMs: 45000,
    minLen: 3,
    pts: 1,
    winBonus: 2,
    starters: ["cat", "dog", "sun", "map", "cup", "hat", "pen", "box", "red", "fun", "car", "bag"],
  },
  medium: {
    label: "Medium",
    emoji: "🟡",
    turnMs: 35000,
    minLen: 4,
    pts: 2,
    winBonus: 3,
    starters: ["apple", "music", "guitar", "rhythm", "planet", "rocket", "coffee", "sunset", "ocean", "tiger", "piano", "silver"],
  },
  hard: {
    label: "Hard",
    emoji: "🔴",
    turnMs: 20000,
    minLen: 6,
    pts: 4,
    winBonus: 5,
    starters: ["abstract", "calendar", "diamond", "elephant", "flamingo", "hospital", "keyboard", "mountain", "notebook", "paradise"],
  },
};

const games = new Map();

function loadScores() {
  try { return JSON.parse(fs.readFileSync(SCORE_FILE, "utf8")); } catch { return {}; }
}
function saveScores(scores) {
  try {
    fs.mkdirSync(path.dirname(SCORE_FILE), { recursive: true });
    fs.writeFileSync(SCORE_FILE, JSON.stringify(scores, null, 2));
  } catch {}
}
function addScore(uid, name, pts) {
  const s = loadScores();
  if (!s[uid]) s[uid] = { name: name || uid, pts: 0, wins: 0 };
  s[uid].name = name || s[uid].name;
  s[uid].pts += pts;
  saveScores(s);
}
function senderInfo(msg) {
  const uid = (msg?.key?.participant || msg?.key?.remoteJid || "unknown").split("@")[0].split(":")[0];
  const name = msg?.pushName || uid;
  return { uid, name };
}
async function isValidWord(word) {
  try {
    const r = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`, {
      signal: AbortSignal.timeout(4500),
    });
    if (r.status === 200) return true;
    if (r.status === 404) return false;
  } catch {}
  return /^[a-z]{3,}$/.test(word);
}
function clearTimer(g) {
  if (g && g.timer) { clearTimeout(g.timer); g.timer = null; }
}
function armTimer(jid, g, reply) {
  clearTimer(g);
  const cfg = LEVELS[g.level] || LEVELS.medium;
  g.expiresAt = Date.now() + cfg.turnMs;
  g.timer = setTimeout(async () => {
    const cur = games.get(jid);
    if (!cur || cur !== g) return;
    games.delete(jid);
    const winner = cur.lastPlayer ? `${cur.lastPlayer.name}` : "No one";
    if (cur.lastPlayer) {
      const s = loadScores();
      if (!s[cur.lastPlayer.uid]) s[cur.lastPlayer.uid] = { name: cur.lastPlayer.name, pts: 0, wins: 0 };
      s[cur.lastPlayer.uid].wins += 1;
      s[cur.lastPlayer.uid].pts += cfg.winBonus;
      saveScores(s);
    }
    try {
      await reply(ui.card("⏱️ *WORD CHAIN OVER*", [
        { lines: [
          `Level: ${cfg.emoji} *${cfg.label}*`,
          `Time ran out waiting for letter *${cur.nextLetter.toUpperCase()}*.`,
          `Chain length: *${cur.used.size}* words`,
          `Winner: *${winner}* (+${cfg.winBonus} bonus pts)`,
        ] },
      ]));
    } catch {}
  }, cfg.turnMs);
}

async function handle({ cmd, arg, jid, msg, reply }) {
  if (!CMDS.includes(cmd)) return false;
  const raw = (arg || "").trim();
  const parts = raw.toLowerCase().split(/\s+/).filter(Boolean);
  const sub = parts[0] || "";
  const { uid, name } = senderInfo(msg);

  if (!raw || sub === "help") {
    await reply(ui.card("🔤 *WORD CHAIN*", [
      { lines: [
        "`.wc start easy` — 🟢 45s · 3+ letters · 1 pt",
        "`.wc start medium` — 🟡 35s · 4+ letters · 2 pts",
        "`.wc start hard` — 🔴 20s · 6+ letters · 4 pts",
        "`.wc status` — Check current word, level & timer",
        "`.wc stop` — End the active round",
        "`.wc top` — View leaderboard",
        "",
        "Once started, just type words casually in chat!",
      ] },
    ]));
    return true;
  }

  if (sub === "top" || sub === "leaderboard") {
    const entries = Object.values(loadScores()).sort((a, b) => b.pts - a.pts).slice(0, 10);
    const lines = entries.length
      ? entries.map((e, i) => `${i + 1}. *${e.name}* — *${e.pts}* pts (${e.wins || 0} wins)`)
      : ["No scores yet. Run `.wc start` to play!"];
    await reply(ui.card("🏆 *WORD CHAIN LEADERBOARD*", [{ lines }]));
    return true;
  }

  if (sub === "stop" || sub === "end") {
    const g = games.get(jid);
    if (!g) { await reply(ui.info("WORD CHAIN", "No active game in this chat.")); return true; }
    clearTimer(g);
    games.delete(jid);
    await reply(ui.ok("STOPPED", `Game ended after *${g.used.size}* words.`));
    return true;
  }

  if (sub === "status") {
    const g = games.get(jid);
    if (!g) { await reply(ui.info("WORD CHAIN", "No active game. Send `.wc start` to begin!")); return true; }
    const cfg = LEVELS[g.level] || LEVELS.medium;
    const sec = Math.max(0, Math.ceil((g.expiresAt - Date.now()) / 1000));
    await reply(ui.card("🔤 *WORD CHAIN STATUS*", [
      { lines: [
        `Level: ${cfg.emoji} *${cfg.label}* (${cfg.minLen}+ letters)`,
        `Last word: *${g.lastWord.toUpperCase()}*`,
        `Next letter: *${g.nextLetter.toUpperCase()}*`,
        `Words played: *${g.used.size}*`,
        `Time left: *${sec}s*`,
      ] },
    ]));
    return true;
  }

  if (sub === "start" || sub === "new") {
    const reqLevel = parts[1] || "medium";
    const levelKey = LEVELS[reqLevel] ? reqLevel : "medium";
    const cfg = LEVELS[levelKey];
    const prev = games.get(jid);
    if (prev) clearTimer(prev);
    const word = cfg.starters[Math.floor(Math.random() * cfg.starters.length)];
    const g = {
      level: levelKey,
      lastWord: word,
      nextLetter: word[word.length - 1],
      used: new Set([word]),
      lastPlayer: null,
      timer: null,
      expiresAt: 0,
    };
    games.set(jid, g);
    armTimer(jid, g, reply);
    await reply(ui.card(`🔤 *WORD CHAIN • ${cfg.emoji} ${cfg.label.toUpperCase()}*`, [
      { lines: [
        `Starter word: *${word.toUpperCase()}*`,
        `Next word must start with: *${g.nextLetter.toUpperCase()}*`,
        `Rules: *${cfg.minLen}+ letters* · *${cfg.turnMs / 1000}s* per turn · *+${cfg.pts} pt${cfg.pts > 1 ? "s" : ""}*`,
        `Type a word casually to play!`,
      ] },
    ]));
    return true;
  }

  // Otherwise treat arg as a word guess
  const g = games.get(jid);
  if (!g) {
    await reply(ui.info("WORD CHAIN", "No active game. Start one with `.wc start [easy|medium|hard]`."));
    return true;
  }
  const cfg = LEVELS[g.level] || LEVELS.medium;
  const word = raw.toLowerCase().replace(/[^a-z]/g, "");
  if (word !== raw.toLowerCase() || word.length < cfg.minLen) {
    await reply(ui.info("INVALID WORD", `${cfg.emoji} *${cfg.label}* mode needs a single English word with at least *${cfg.minLen}* letters.`));
    return true;
  }
  if (word[0] !== g.nextLetter) {
    await reply(ui.info("WRONG LETTER", `Your word must start with *${g.nextLetter.toUpperCase()}* (after *${g.lastWord.toUpperCase()}*).`));
    return true;
  }
  if (g.used.has(word)) {
    await reply(ui.info("ALREADY USED", `*${word.toUpperCase()}* was already played in this round!`));
    return true;
  }
  if (g.lastPlayer && g.lastPlayer.uid === uid && jid.endsWith("@g.us")) {
    await reply(ui.info("WAIT YOUR TURN", "Let someone else play the next word!"));
    return true;
  }
  const ok = await isValidWord(word);
  if (!ok) {
    await reply(ui.err("NOT FOUND", `*${word.toUpperCase()}* is not in the English dictionary.`));
    return true;
  }

  g.used.add(word);
  g.lastWord = word;
  g.nextLetter = word[word.length - 1];
  g.lastPlayer = { uid, name };
  addScore(uid, name, cfg.pts);
  armTimer(jid, g, reply);

  await reply(ui.card("✅ *ACCEPTED*", [
    { lines: [
      `*${name}*: *${word.toUpperCase()}* (+${cfg.pts} pt${cfg.pts > 1 ? "s" : ""})`,
      `Next letter: *${g.nextLetter.toUpperCase()}* (${cfg.minLen}+ letters)`,
      `Chain: *${g.used.size}* words · *${cfg.turnMs / 1000}s* left`,
    ] },
  ]));
  return true;
}

async function handleCasual({ text, jid, msg, reply }) {
  const g = games.get(jid);
  if (!g) return false;
  const clean = (text || "").trim().toLowerCase();
  if (!/^[a-z]{3,}$/.test(clean)) return false;
  return handle({ cmd: "wc", arg: clean, jid, msg, reply });
}

module.exports = { handle, handleCasual };
