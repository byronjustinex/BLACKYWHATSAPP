const ui = require("../lib/ui");

const CMDS = ["quiz", "trivia", "ans"];
const active = new Map(); // jid -> { answer, letter, timer }

function decodeHtml(s) {
  return String(s || "")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

async function handle({ cmd, arg, jid, reply }) {
  if (!CMDS.includes(cmd)) return false;

  if (cmd === "ans") {
    const game = active.get(jid);
    if (!game) {
      await reply(ui.info("NO ACTIVE QUIZ", "Start one with `.quiz`."));
      return true;
    }
    const guess = (arg || "").trim().toUpperCase();
    if (!["A", "B", "C", "D"].includes(guess)) {
      await reply(ui.info("USAGE", "Reply with `.ans A`, `.ans B`, `.ans C`, or `.ans D`."));
      return true;
    }
    clearTimeout(game.timer);
    active.delete(jid);
    if (guess === game.letter) {
      await reply(ui.ok("CORRECT!", `Answer: *${game.letter}. ${game.answer}*`));
    } else {
      await reply(ui.err("WRONG ANSWER", `Correct answer was *${game.letter}. ${game.answer}*`));
    }
    return true;
  }

  if (active.has(jid)) {
    await reply(ui.info("QUIZ RUNNING", "Answer the current question first with `.ans A|B|C|D`."));
    return true;
  }

  try {
    const r = await fetch("https://opentdb.com/api.php?amount=1&type=multiple", { signal: AbortSignal.timeout(10000) });
    const data = await r.json();
    const q = data?.results?.[0];
    if (!q) throw new Error("No trivia question returned.");

    const correct = decodeHtml(q.correct_answer);
    const choices = shuffle([correct, ...q.incorrect_answers.map(decodeHtml)]);
    const letters = ["A", "B", "C", "D"];
    const letter = letters[choices.indexOf(correct)];

    const timer = setTimeout(() => {
      if (active.has(jid)) {
        active.delete(jid);
        reply(ui.info("TIME'S UP", `The correct answer was *${letter}. ${correct}*`)).catch(() => {});
      }
    }, 30000);

    active.set(jid, { answer: correct, letter, timer });

    await reply(ui.card("🧠 *TRIVIA QUIZ*", [
      { title: decodeHtml(q.question), lines: choices.map((c, i) => `*${letters[i]}.* ${c}`) },
    ], `Category: ${decodeHtml(q.category)} · 30s · Reply with .ans A/B/C/D`));
  } catch (e) {
    await reply(ui.err("QUIZ FAILED", e.message));
  }
  return true;
}

module.exports = { handle };
