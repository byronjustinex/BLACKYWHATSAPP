const fs = require("fs");
const path = require("path");

const FILE = path.join(__dirname, "..", "ops_state.json");
const DEF_G = { welcome: false, goodbye: false, antilink: "off", antibadword: false, badwords: [] };
const DEF = () => ({ autoRead: false, autoTyping: false, autoRecord: false, antiVo: false, afk: {}, groups: {}, warns: {} });
const norm = (j) => String(j || "").replace(/:\d+@/, "@").trim();
const cooldowns = new Map();

function loadOps() {
  try {
    const r = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, "utf8")) : {};
    return { ...DEF(), ...r, afk: r.afk || {}, groups: r.groups || {}, warns: r.warns || {} };
  } catch (_) { return DEF(); }
}

function saveOps(s) {
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(s, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, FILE);
}

const setOps = (patch) => { const s = { ...loadOps(), ...patch }; saveOps(s); return s; };
const getGroupCfg = (jid) => ({ ...DEF_G, ...(loadOps().groups[norm(jid)] || {}) });
const setGroupCfg = (jid, patch) => {
  const s = loadOps(), k = norm(jid);
  s.groups[k] = { ...DEF_G, ...(s.groups[k] || {}), ...patch };
  saveOps(s); return s.groups[k];
};

function addWarn(jid, user) {
  const s = loadOps(), g = norm(jid), u = norm(user);
  s.warns[g] = s.warns[g] || {};
  s.warns[g][u] = (s.warns[g][u] || 0) + 1;
  saveOps(s); return s.warns[g][u];
}
const getWarns = (jid, user) => (loadOps().warns[norm(jid)] || {})[norm(user)] || 0;
const resetWarns = (jid, user) => { const s = loadOps(), g = norm(jid); if (s.warns[g]) { delete s.warns[g][norm(user)]; saveOps(s); } };
const setAfk = (u, reason) => { const s = loadOps(); s.afk[norm(u)] = { reason: String(reason || "Away").slice(0, 120), ts: Date.now() }; saveOps(s); };
const clearAfk = (u) => { const s = loadOps(), k = norm(u); if (!s.afk[k]) return false; delete s.afk[k]; saveOps(s); return true; };
const getAfk = (u) => loadOps().afk[norm(u)] || null;

function checkCooldown(user, ms = Number(process.env.COOLDOWN_MS || 2000)) {
  if (!user || !Number.isFinite(ms) || ms <= 0) return 0;
  const k = norm(user), now = Date.now(), left = (cooldowns.get(k) || 0) + ms - now;
  if (left > 0) return Math.ceil(left / 1000);
  cooldowns.set(k, now);
  if (cooldowns.size > 2000) for (const [ck, t] of cooldowns) if (now - t > 60000) cooldowns.delete(ck);
  return 0;
}

module.exports = { norm, loadOps, setOps, getGroupCfg, setGroupCfg, addWarn, getWarns, resetWarns, setAfk, clearAfk, getAfk, checkCooldown };
