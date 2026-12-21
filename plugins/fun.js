const ui = require("../lib/ui");

const CMDS = ["truth", "dare", "wyr", "ship", "joke"];

const TRUTHS = [
  "What's the most embarrassing song on your playlist right now?",
  "Who was the last person you searched for on social media?",
  "What's a secret talent nobody in this chat knows you have?",
  "Have you ever ghosted someone and later regretted it?",
  "What's the weirdest dream you've had recently?",
  "If you had to delete all apps except 3, which ones stay?",
  "What's the biggest lie you've told to get out of plans?",
  "Who in this group would survive longest on a deserted island?",
];

const DARES = [
  "Send a voice note singing the chorus of your favorite song.",
  "Change your WhatsApp bio to 'I lost a dare in this group' for 1 hour.",
  "Drop the last photo in your gallery (no cheating!).",
  "Type your next 3 messages using only emojis.",
  "Send a compliment to the last person who texted in this group.",
  "Share your screen time from today.",
  "Reply to the next 2 messages in all caps.",
];

const WYR = [
  ["Never listen to music again", "Never watch movies/videos again"],
  ["Have unlimited data forever", "Have unlimited battery forever"],
  ["Only speak in song lyrics for a day", "Only speak in whispers for a day"],
  ["Be famous with no privacy", "Be rich and completely unknown"],
  ["Always be 10 minutes late", "Always be 20 minutes early"],
  ["Live without WhatsApp", "Live without YouTube"],
];

const JOKES = [
  "Why don't programmers like nature? It has too many bugs.",
  "Why did the DJ go to school? To improve his turntable manners.",
  "I told my Wi-Fi we need to talk… now it won't even connect with me.",
  "Why was the smartphone wearing glasses? It lost its contacts.",
  "Parallel lines have so much in common. It's a shame they'll never meet.",
];

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

async function handle({ cmd, arg, jid, msg, reply, sock }) {
  if (!CMDS.includes(cmd)) return false;

  if (cmd === "truth") {
    await reply(ui.card("🎯 *TRUTH*", [{ lines: [pick(TRUTHS)] }]));
    return true;
  }
  if (cmd === "dare") {
    await reply(ui.card("🔥 *DARE*", [{ lines: [pick(DARES)] }]));
    return true;
  }
  if (cmd === "wyr") {
    const [a, b] = pick(WYR);
    await reply(ui.card("🤔 *WOULD YOU RATHER*", [{ lines: [`🅰️ ${a}`, "", `🅱️ ${b}`] }]));
    return true;
  }
  if (cmd === "joke") {
    await reply(ui.card("😂 *JOKE*", [{ lines: [pick(JOKES)] }]));
    return true;
  }
  if (cmd === "ship") {
    const mentioned = msg?.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
    let a = mentioned[0] ? `@${mentioned[0].split("@")[0]}` : (arg.split(/\s+/)[0] || "You");
    let b = mentioned[1] ? `@${mentioned[1].split("@")[0]}` : (arg.split(/\s+/)[1] || "Someone");
    const pct = Math.floor(Math.random() * 101);
    const bar = "❤️".repeat(Math.round(pct / 20)) + "🤍".repeat(5 - Math.round(pct / 20));
    const verdict = pct >= 80 ? "Soulmates! 💍" : pct >= 55 ? "Strong vibes! 🔥" : pct >= 30 ? "Could work 👀" : "Friendzone 😅";
    await sock.sendMessage(
      jid,
      {
        text: ui.card("💘 *SHIP METER*", [{ lines: [`${a} × ${b}`, `${bar} *${pct}%*`, verdict] }]),
        mentions: mentioned,
      },
      { quoted: msg }
    );
    return true;
  }
  return true;
}

module.exports = { handle };
