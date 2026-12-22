const HEAVY_CMDS = new Set(["song", "video", "tt", "ig", "fb", "x", "wiki", "lyricquiz", "tovn", "tts"]);
const COOLDOWN_MS = 3000;
const lastUsed = new Map();

function checkCooldown(sender, cmd) {
  if (!HEAVY_CMDS.has(cmd)) return 0;
  const key = `${sender}:${cmd}`;
  const now = Date.now();
  const prev = lastUsed.get(key) || 0;
  const rem = COOLDOWN_MS - (now - prev);
  if (rem > 0) return Math.ceil(rem / 1000);
  lastUsed.set(key, now);
  return 0;
}

module.exports = { checkCooldown };
