const ui = require("../lib/ui");

const CMDS = ["ttt", "tictactoe"];
const games = new Map();
const WINS = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];
const NUMS = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣"];

const render = (b) => [0, 3, 6].map((i) => b.slice(i, i + 3).map((v, k) => v || NUMS[i + k]).join(" ")).join("\n");
const checkWin = (b) => {
  for (const [a, c, d] of WINS) if (b[a] && b[a] === b[c] && b[a] === b[d]) return b[a];
  return b.every(Boolean) ? "draw" : null;
};

async function handle({ cmd, arg, jid, msg, reply }) {
  if (!CMDS.includes(cmd)) return false;
  const sub = (arg || "").trim().toLowerCase();
  const uid = (msg?.key?.participant || msg?.key?.remoteJid || "").split("@")[0].split(":")[0];
  const name = msg?.pushName || uid;

  if (sub === "stop" || sub === "end") {
    games.delete(jid);
    await reply(ui.ok("STOPPED", "Tic-Tac-Toe game ended."));
    return true;
  }

  if (!sub || sub === "start" || sub.startsWith("@")) {
    const mentioned = msg?.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
    const opp = mentioned[0] ? mentioned[0].split("@")[0].split(":")[0] : null;
    const g = { board: Array(9).fill(""), x: uid, xName: name, o: opp, oName: opp ? `@${opp}` : "Open", turn: "X" };
    games.set(jid, g);
    await reply(ui.card("🎮 *TIC-TAC-TOE*", [
      { lines: [render(g.board), "", `❌ *${g.xName}* vs ⭕ *${g.oName}*`, "Reply `.ttt 1` to `.ttt 9` to play!"] },
    ]));
    return true;
  }

  const pos = parseInt(sub, 10) - 1;
  const g = games.get(jid);
  if (!g) { await reply(ui.info("TIC-TAC-TOE", "No active game. Start one with `.ttt start`.")); return true; }
  if (isNaN(pos) || pos < 0 || pos > 8 || g.board[pos]) {
    await reply(ui.info("INVALID MOVE", "Pick an open spot from `1` to `9`."));
    return true;
  }
  if (!g.o && g.turn === "O" && uid !== g.x) { g.o = uid; g.oName = name; }
  if ((g.turn === "X" && uid !== g.x) || (g.turn === "O" && g.o && uid !== g.o)) {
    await reply(ui.info("NOT YOUR TURN", "Wait for the other player to move!"));
    return true;
  }

  g.board[pos] = g.turn === "X" ? "❌" : "⭕";
  const res = checkWin(g.board);
  if (res === "draw") {
    games.delete(jid);
    await reply(ui.card("🤝 *DRAW!*", [{ lines: [render(g.board), "", "Good game!"] }]));
    return true;
  }
  if (res) {
    games.delete(jid);
    await reply(ui.card("🏆 *WINNER!*", [{ lines: [render(g.board), "", `${res} *${name}* wins!`] }]));
    return true;
  }

  g.turn = g.turn === "X" ? "O" : "X";
  await reply(ui.card("🎮 *TIC-TAC-TOE*", [
    { lines: [render(g.board), "", `Next turn: *${g.turn === "X" ? "❌ " + g.xName : "⭕ " + g.oName}*`, "Play with `.ttt <1-9>`"] },
  ]));
  return true;
}

module.exports = { handle };
