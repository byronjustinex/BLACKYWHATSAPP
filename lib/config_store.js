const fs = require("fs");
const path = require("path");

const CFG_FILE = path.join(__dirname, "..", "bot_config.json");
const VALID_MODES = ["public", "private", "group", "inbox"];
const VALID_LANGS = ["en", "sw"];

const norm = (j) => String(j || "").replace(/:\d+@/, "@").trim();
const isEnvTrue = (v) => /^(?:1|true|yes|on)$/i.test(String(v || "").trim());

function normalizeTarget(raw) {
  const s = String(raw || "").trim();
  if (!s || /^self$|^me$/i.test(s)) return "self";
  if (s.includes("@")) return norm(s);
  const digits = s.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15 ? `${digits}@s.whatsapp.net` : "self";
}

function sanitizeSubs(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = {};
  for (const [chatJid, list] of Object.entries(raw)) {
    const ck = norm(chatJid);
    if (!ck || !Array.isArray(list)) continue;
    const clean = [...new Set(list.map(norm).filter((x) => x.includes("@") && !x.endsWith("@g.us")))];
    if (clean.length) out[ck] = clean;
  }
  return out;
}

const defaults = () => {
  const envMode = String(process.env.WORK_TYPE || "").toLowerCase();
  const envLang = String(process.env.BOT_LANG || "").toLowerCase();
  return {
    workMode: VALID_MODES.includes(envMode) ? envMode : "private",
    antiCall: isEnvTrue(process.env.ANTI_CALL),
    rejectMsg: (process.env.REJECT_MSG || "Calls are not accepted on this bot number. Please send a text message instead.").trim(),
    antiDelete: isEnvTrue(process.env.ANTI_DELETE),
    antiDeleteJid: normalizeTarget(process.env.ANTI_DELETE_TARGET || "self"),
    antiDeleteAllowUsers: isEnvTrue(process.env.ALLOW_USER_ANTIDELETE),
    antiDeleteSubs: {},
    lang: VALID_LANGS.includes(envLang) ? envLang : "en",
    sudoList: [],
    ownerJid: "",
  };
};

function getCfg() {
  const def = defaults();
  try {
    const raw = fs.existsSync(CFG_FILE) ? JSON.parse(fs.readFileSync(CFG_FILE, "utf8")) : {};
    const wm = String(raw.workMode || "").toLowerCase();
    const lg = String(raw.lang || "").toLowerCase();
    return {
      workMode: VALID_MODES.includes(wm) ? wm : def.workMode,
      antiCall: typeof raw.antiCall === "boolean" ? raw.antiCall : def.antiCall,
      rejectMsg: typeof raw.rejectMsg === "string" && raw.rejectMsg.trim() ? raw.rejectMsg.trim() : def.rejectMsg,
      antiDelete: typeof raw.antiDelete === "boolean" ? raw.antiDelete : def.antiDelete,
      antiDeleteJid: raw.antiDeleteJid ? normalizeTarget(raw.antiDeleteJid) : def.antiDeleteJid,
      antiDeleteAllowUsers: typeof raw.antiDeleteAllowUsers === "boolean" ? raw.antiDeleteAllowUsers : def.antiDeleteAllowUsers,
      antiDeleteSubs: sanitizeSubs(raw.antiDeleteSubs),
      lang: VALID_LANGS.includes(lg) ? lg : def.lang,
      sudoList: Array.isArray(raw.sudoList) ? [...new Set(raw.sudoList.map((n) => String(n).replace(/\D/g, "")).filter(Boolean))] : [],
      ownerJid: typeof raw.ownerJid === "string" ? raw.ownerJid.trim() : "",
    };
  } catch (_) {
    return def;
  }
}

function setCfg(patch = {}) {
  const cur = getCfg();
  const next = { ...cur, ...patch };
  next.workMode = VALID_MODES.includes(String(next.workMode || "").toLowerCase()) ? String(next.workMode).toLowerCase() : "private";
  next.lang = VALID_LANGS.includes(String(next.lang || "").toLowerCase()) ? String(next.lang).toLowerCase() : "en";
  next.antiCall = next.antiCall === true;
  next.antiDelete = next.antiDelete === true;
  next.antiDeleteJid = normalizeTarget(next.antiDeleteJid || "self");
  next.antiDeleteAllowUsers = next.antiDeleteAllowUsers === true;
  next.antiDeleteSubs = sanitizeSubs(next.antiDeleteSubs);
  next.sudoList = Array.isArray(next.sudoList) ? [...new Set(next.sudoList.map((n) => String(n).replace(/\D/g, "")).filter(Boolean))] : [];
  next.ownerJid = typeof next.ownerJid === "string" ? next.ownerJid.trim() : "";
  const tmp = `${CFG_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, CFG_FILE);
  return next;
}

function getOwnerJid(sock) {
  const envOwner = String(process.env.OWNER_NUMBER || "").replace(/\D/g, "");
  if (envOwner.length >= 7) return `${envOwner}@s.whatsapp.net`;
  const selfJid = norm(sock?.user?.id || "");
  if (selfJid) return selfJid;
  return norm(getCfg().ownerJid || "");
}

function getAntiDeleteTargetInfo(sock) {
  const c = getCfg();
  const selfJid = norm(sock?.user?.id || "");
  const selfLid = norm(sock?.user?.lid || "");
  const matchesSelf = (j) => Boolean(j && ((selfJid && norm(j) === selfJid) || (selfLid && norm(j) === selfLid)));

  if (c.antiDeleteJid === "self") {
    return { jid: selfJid, source: "Message Yourself (linked account)", isSelf: true };
  }
  const locked = norm(c.antiDeleteJid);
  if (locked) {
    return { jid: locked, source: "Locked DM (.antidelete dm)", isSelf: matchesSelf(locked) };
  }
  return { jid: selfJid, source: "Message Yourself (default)", isSelf: true };
}

const getAntiDeleteJid = (sock) => getAntiDeleteTargetInfo(sock).jid;

function checkWorkMode(jid) {
  const mode = getCfg().workMode;
  if (mode === "public") return true;
  if (mode === "private") return false;
  if (mode === "group") return String(jid || "").endsWith("@g.us");
  if (mode === "inbox") return !String(jid || "").endsWith("@g.us") && jid !== "status@broadcast";
  return false;
}

module.exports = { VALID_MODES, VALID_LANGS, normalizeTarget, getCfg, setCfg, getOwnerJid, getAntiDeleteJid, getAntiDeleteTargetInfo, checkWorkMode };
