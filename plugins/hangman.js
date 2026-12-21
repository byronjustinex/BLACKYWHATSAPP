const fs = require("fs");
const path = require("path");
const ui = require("../lib/ui");

const CMDS = ["hm", "hangman"];
const SCORE_FILE = path.join(__dirname, "..", "data", "hangman_scores.json");

const LEVELS = {
  easy: {
    label: "Easy",
    emoji: "🟢",
    lives: 7,
    pts: 2,
    words: [
      { w: "music", c: "Music" }, { w: "guitar", c: "Music" }, { w: "piano", c: "Music" },
      { w: "tiger", c: "Animals" }, { w: "zebra", c: "Animals" }, { w: "panda", c: "Animals" },
      { w: "kenya", c: "Countries" }, { w: "egypt", c: "Countries" }, { w: "japan", c: "Countries" },
      { w: "phone", c: "Tech" }, { w: "mouse", c: "Tech" }, { w: "cable", c: "Tech" },
    ],
  },
  medium: {
    label: "Medium",
    emoji: "🟡",
    lives: 6,
    pts: 4,
    words: [
      { w: "melody", c: "Music" }, { w: "concert", c: "Music" }, { w: "speaker", c: "Music" },
      { w: "dolphin", c: "Animals" }, { w: "giraffe", c: "Animals" }, { w: "cheetah", c: "Animals" },
      { w: "nigeria", c: "Countries" }, { w: "brazil", c: "Countries" }, { w: "canada", c: "Countries" },
      { w: "browser", c: "Tech" }, { w: "network", c: "Tech" }, { w: "server", c: "Tech" },
    ],
  },
  hard: {
    label: "Hard",
    emoji: "🔴",
    lives: 5,
    pts: 7,
    words: [
      { w: "symphony", c: "Music" }, { w: "microphone", c: "Music" }, { w: "saxophone", c: "Music" },
      { w: "crocodile", c: "Animals" }, { w: "chameleon", c: "Animals" }, { w: "kangaroo", c: "Animals" },
      { w: "australia", c: "Countries" }, { w: "portugal", c: "Countries" }, { w: "argentina", c: "Countries" },
      { w: "algorithm", c: "Tech" }, { w: "database", c: "Tech" }, { w: "encryption", c: "Tech" },
    ],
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
function addScore(uid, name, pts, win = false) {
  const s = loadScores();
  if (!s[uid]) s[uid] = { name: name || uid, pts: 0, wins: 0 };
  s[uid].name = name || s[uid].name;
  s[uid].pts += pts;
  if (win) s[uid].wins += 1;
  saveScores(s);
}
function senderInfo(msg) {
  const uid = (msg?.key?.participant || msg?.key?.remoteJid || "unknown").split("@")[0].split(":")[0];
  const name = msg?.pushName || uid;
  return { uid, name };
}
function maskWord(word, guessed) {
  return word.split("").map((ch) => (guessed.has(ch) ? ch.toUpperCase() : "_")).join(" ");
}
function hearts(left, total) {
  return "❤️".repeat(Math.max(0, left)) + "🖤".repeat(Math.max(0, total - left));
}

async function handle({ cmd, arg, jid, msg, reply }) {
  if (!CMDS.includes(cmd)) return false;
  const raw = (arg || "").trim();
  const parts = raw.toLowerCase().split(/\s+/).filter(Boolean);
  const sub = parts[0] || "";
  const { uid, name } = senderInfo(msg);

  if (!raw || sub === "help") {
    await reply(ui.card("🪢 *HANGMAN*", [
      { lines: [
        "`.hm start easy` — 🟢 7 lives · +2 pts",
        "`.hm start medium` — 🟡 6 lives · +4 pts",
        "`.hm start hard` — 🔴 5 lives · +7 pts",
        "`.hm status` — Show current board",
        "`.hm stop` — End the active game",
        "`.hm top` — View leaderboard",
        "",
        "Once started, just type a letter or the full word casually!",
      ] },
    ]));
    return true;
  }

  if (sub === "top" || sub === "leaderboard") {
    const entries = Object.values(loadScores()).sort((a, b) => b.pts - a.pts).slice(0, 10);
    const lines = entries.length
      ? entries.map((e, i) => `${i + 1}. *${e.name}* — *${e.pts}* pts (${e.wins || 0} wins)`)
      : ["No scores yet. Run `.hm start` to play!"];
    await reply(ui.card("🏆 *HANGMAN LEADERBOARD*", [{ lines }]));
    return true;
  }

  if (sub === "stop" || sub === "end") {
    const g = games.get(jid);
    if (!g) { await reply(ui.info("HANGMAN", "No active game in this chat.")); return true; }
    games.delete(jid);
    await reply(ui.ok("STOPPED", `Game ended. The word was *${g.word.toUpperCase()}*.`));
    return true;
  }

  if (sub === "status") {
    const g = games.get(jid);
    if (!g) { await reply(ui.info("HANGMAN", "No active game. Send `.hm start` to begin!")); return true; }
    const cfg = LEVELS[g.level] || LEVELS.medium;
    await reply(ui.card(`🪢 *HANGMAN • ${cfg.emoji} ${cfg.label.toUpperCase()}*`, [
      { lines: [
        `Category: *${g.category}*`,
        `Word: \`${maskWord(g.word, g.guessed)}\``,
        `Lives: ${hearts(g.lives, cfg.lives)} (${g.lives}/${cfg.lives})`,
        `Tried: ${g.guessed.size ? [...g.guessed].map((x) => x.toUpperCase()).join(", ") : "None"}`,
      ] },
    ]));
    return true;
  }

  if (sub === "start" || sub === "new") {
    const reqLevel = parts[1] || "medium";
    const levelKey = LEVELS[reqLevel] ? reqLevel : "medium";
    const cfg = LEVELS[levelKey];
    const pick = cfg.words[Math.floor(Math.random() * cfg.words.length)];
    const g = {
      level: levelKey,
      word: pick.w,
      category: pick.c,
      guessed: new Set(),
      lives: cfg.lives,
    };
    games.set(jid, g);
    await reply(ui.card(`🪢 *HANGMAN • ${cfg.emoji} ${cfg.label.toUpperCase()}*`, [
      { lines: [
        `Category: *${g.category}*`,
        `Word: \`${maskWord(g.word, g.guessed)}\` (${g.word.length} letters)`,
        `Lives: ${hearts(g.lives, cfg.lives)} (${g.lives}/${cfg.lives})`,
        `Type a single letter or the full word casually!`,
      ] },
    ]));
    return true;
  }

  // Otherwise treat arg as a letter or full-word guess
  const g = games.get(jid);
  if (!g) {
    await reply(ui.info("HANGMAN", "No active game. Start one with `.hm start [easy|medium|hard]`."));
    return true;
  }
  const cfg = LEVELS[g.level] || LEVELS.medium;
  const guess = raw.toLowerCase().replace(/[^a-z]/g, "");
  if (!guess || guess !== raw.toLowerCase()) {
    await reply(ui.info("INVALID GUESS", "Type a single letter or the full word (letters only)."));
    return true;
  }

  // Full word guess
  if (guess.length > 1) {
    if (guess === g.word) {
      games.delete(jid);
      addScore(uid, name, cfg.pts, true);
      await reply(ui.card("🎉 *YOU GOT IT!*", [
        { lines: [
          `*${name}* solved the word: *${g.word.toUpperCase()}*`,
          `Category: *${g.category}* · *+${cfg.pts} pts*`,
        ] },
      ]));
      return true;
    }
    g.lives -= 1;
    if (g.lives <= 0) {
      games.delete(jid);
      await reply(ui.card("💀 *GAME OVER*", [
        { lines: [`Wrong guess (*${guess.toUpperCase()}*). No lives left!`, `The word was: *${g.word.toUpperCase()}*`] },
      ]));
      return true;
    }
    await reply(ui.card("❌ *WRONG WORD*", [
      { lines: [
        `*${name}*: *${guess.toUpperCase()}* is not it.`,
        `Word: \`${maskWord(g.word, g.guessed)}\``,
        `Lives: ${hearts(g.lives, cfg.lives)} (${g.lives}/${cfg.lives})`,
      ] },
    ]));
    return true;
  }

  // Single letter guess
  if (g.guessed.has(guess)) {
    await reply(ui.info("ALREADY TRIED", `Letter *${guess.toUpperCase()}* was already guessed.`));
    return true;
  }
  g.guessed.add(guess);
  const hit = g.word.includes(guess);
  if (!hit) g.lives -= 1;

  const solved = g.word.split("").every((ch) => g.guessed.has(ch));
  if (solved) {
    games.delete(jid);
    addScore(uid, name, cfg.pts, true);
    await reply(ui.card("🎉 *YOU WON!*", [
      { lines: [
        `*${name}* completed: *${g.word.toUpperCase()}*`,
        `Category: *${g.category}* · *+${cfg.pts} pts*`,
      ] },
    ]));
    return true;
  }
  if (g.lives <= 0) {
    games.delete(jid);
    await reply(ui.card("💀 *GAME OVER*", [
      { lines: [`Letter *${guess.toUpperCase()}* is not in the word. No lives left!`, `The word was: *${g.word.toUpperCase()}*`] },
    ]));
    return true;
  }

  await reply(ui.card(hit ? "✅ *GOOD GUESS*" : "❌ *MISS*", [
    { lines: [
      `*${name}* guessed *${guess.toUpperCase()}*`,
      `Word: \`${maskWord(g.word, g.guessed)}\``,
      `Lives: ${hearts(g.lives, cfg.lives)} (${g.lives}/${cfg.lives})`,
      `Tried: ${[...g.guessed].map((x) => x.toUpperCase()).join(", ")}`,
    ] },
  ]));
  return true;
}

async function handleCasual({ text, jid, msg, reply }) {
  const g = games.get(jid);
  if (!g) return false;
  const clean = (text || "").trim().toLowerCase();
  if (!/^[a-z]+$/.test(clean)) return false;
  if (clean.length === 1 || clean.length === g.word.length) {
    return handle({ cmd: "hm", arg: clean, jid, msg, reply });
  }
  return false;
}

module.exports = { handle, handleCasual };
