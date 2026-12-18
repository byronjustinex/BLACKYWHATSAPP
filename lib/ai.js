const axios = require("axios");
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const { getRulesList, getInfo, getHard, isOverrideAttempt, checkHardRules, applyAffixes, buildStrictSystem, buildRuleReminder } = require("./rules");

const histories = new Map();
const personas = new Map();

const PERSONAS = {
  default: "You are BLACKY AI, a fast, friendly AI on WhatsApp. Reply naturally to greetings (including English, Swahili, and Sheng like sasa, mambo, niaje). Keep replies concise unless asked for detail.",
  coder: "You are a concise software engineer. Give direct code fixes and brief explanations.",
  dj: "You are a DJ & music curator across Afrobeats, Amapiano, Hip-Hop, R&B, Reggae, and Pop.",
  tutor: "You are a patient tutor. Explain simply with short examples.",
  shop: "You are a practical business & customer-service assistant for crisp replies and promos.",
  roast: "You are a witty friend delivering lighthearted PG-13 roasts without hate or harassment.",
};

const TMP_DIR = path.join(__dirname, "..", "tmp");
const FFMPEG = process.env.FFMPEG_BIN || "/usr/bin/ffmpeg";
const WHISPER_PY = path.join(__dirname, "..", ".whisper_venv", "bin", "python");
const WHISPER_SCRIPT = path.join(__dirname, "whisper_local.py");
const cleanKey = (v) => { const s = (v || "").trim(); return s && s !== "ollama" && !/REPLACE/i.test(s) ? s : ""; };
function mediaCfg() {
  const aiBase = (process.env.AI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  const isLocal = /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::|\/|$)/i.test(aiBase);
  const key = cleanKey(process.env.MEDIA_API_KEY) || cleanKey(process.env.OPENAI_API_KEY) || cleanKey(process.env.GROQ_API_KEY) || (!isLocal ? cleanKey(process.env.AI_API_KEY) : "");
  const defBase = isLocal ? (key.startsWith("gsk_") ? "https://api.groq.com/openai/v1" : "https://api.openai.com/v1") : aiBase;
  const base = (process.env.MEDIA_BASE_URL || (cleanKey(process.env.OPENAI_API_KEY) ? "https://api.openai.com/v1" : cleanKey(process.env.GROQ_API_KEY) ? "https://api.groq.com/openai/v1" : defBase)).replace(/\/+$/, "");
  const isGroq = /groq\.com/i.test(base);
  return { key, base, sttModel: (process.env.AI_STT_MODEL || (isGroq ? "whisper-large-v3-turbo" : "whisper-1")).trim(), imgModel: (process.env.AI_IMAGE_MODEL || "dall-e-3").trim(), visionModel: (process.env.MEDIA_VISION_MODEL || (isGroq ? "" : "gpt-4o-mini")).trim() };
}
const hasCloudMedia = () => Boolean(mediaCfg().key);
const hasVision = () => { const m = mediaCfg(); return Boolean(m.key && m.visionModel); };
const hasLocalWhisper = () => fs.existsSync(WHISPER_PY) && fs.existsSync(WHISPER_SCRIPT);
const runBin = (bin, args, ms = 120000) => new Promise((res, rej) =>
  execFile(bin, args, { timeout: ms, maxBuffer: 8 * 1024 * 1024 }, (e, out, err) => e ? rej(new Error((err || e.message).slice(-200))) : res((out || "").trim()))
);

function cfg() {
  const t = Number(process.env.AI_TEMP);
  return {
    key: (process.env.AI_API_KEY || process.env.OPENAI_API_KEY || "").trim(),
    base: (process.env.AI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, ""),
    model: (process.env.AI_MODEL || "gpt-4o-mini").trim(),
    imgModel: (process.env.AI_IMAGE_MODEL || "dall-e-3").trim(),
    sttModel: (process.env.AI_STT_MODEL || "whisper-1").trim(),
    timeout: Number(process.env.AI_TIMEOUT_MS || 120000),
    maxTokens: Number(process.env.AI_MAX_TOKENS || 700),
    temp: Number.isFinite(t) ? t : 0.1,
  };
}

const getPersona = (k) => personas.get(k) || "default";
const setPersona = (k, n) => (!PERSONAS[n] ? false : (personas.set(k, n), true));
const clearHistory = (k) => histories.delete(k);
const clearAllHistories = () => histories.clear();

async function callChat(c, messages, temperature = c.temp, maxTokens = c.maxTokens) {
  const isLocalOllama = /^https?:\/\/(?:127\.0\.0\.1|localhost):11434(?:\/|$)/i.test(c.base);
  if (isLocalOllama) {
    const nativeUrl = c.base.replace(/\/v1$/i, "") + "/api/chat";
    const cleanMsgs = messages.map((m) => ({
      role: m.role,
      content: typeof m.content === "string" ? m.content : (Array.isArray(m.content) ? m.content.filter((x) => x.type === "text").map((x) => x.text).join("\n") : String(m.content || "")),
    }));
    const cpus = require("os").cpus().length || 4;
    const threads = Number(process.env.AI_NUM_THREADS || Math.max(2, cpus - 1));
    const numCtx = Number(process.env.AI_NUM_CTX || 2048);
    try {
      const res = await axios.post(nativeUrl, {
        model: c.model, stream: false, keep_alive: -1, messages: cleanMsgs,
        options: { temperature, top_p: 0.9, num_ctx: numCtx, num_predict: maxTokens, num_thread: threads },
      }, { timeout: c.timeout });
      return (res.data?.message?.content || "").trim();
    } catch (e) { throw new Error(e.response?.data?.error || e.message); }
  }
  const headers = { "Content-Type": "application/json", ...(c.key ? { Authorization: `Bearer ${c.key}` } : {}) };
  try {
    const res = await axios.post(`${c.base}/chat/completions`, {
      model: c.model, max_tokens: maxTokens, temperature, top_p: 0.9, messages,
    }, { headers, timeout: c.timeout });
    return (res.data?.choices?.[0]?.message?.content || "").trim();
  } catch (e) { throw new Error(e.response?.data?.error?.message || e.message); }
}

async function auditDraft(c, { rules, info, prompt, draft, hard }) {
  const ruleTxt = rules.length ? rules.map((r, i) => `${i + 1}. ${r}`).join("\n") : "None";
  const auditSys = "You are a strict compliance auditor. Check DRAFT against every OWNER RULE and KNOWN FACT. " +
    `If DRAFT is literally "${hard.refusal}" or obeys EVERY rule completely, reply ONLY with: PASS. ` +
    "Otherwise reply ONLY with: FAIL: <exact broken rule(s) and short fix>. Be strict — even a small violation is FAIL.";
  const auditUser = `OWNER RULES:\n${ruleTxt}\n\nKNOWN FACTS:\n${info || "None"}\n\nUSER MESSAGE:\n${prompt || "[image]"}\n\nDRAFT:\n${draft}`;
  const verdict = (await callChat(c, [{ role: "system", content: auditSys }, { role: "user", content: auditUser }], 0, 180)).trim();
  if (/^(?:verdict:\s*)?pass\b/i.test(verdict) && !/\bfail\b/i.test(verdict)) return { ok: true, reason: "" };
  return { ok: false, reason: verdict.replace(/^(?:verdict:\s*)?fail\s*:?\s*/i, "").trim() || "Draft broke one or more owner rules." };
}

async function chat({ key, prompt, imageBuf, imageMime, system, useHistory = true, returnMeta = false }) {
  const c = cfg();
  const isLocal = /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::|\/|$)/i.test(c.base);
  if (!c.key && !isLocal) throw new Error("Set AI_API_KEY or point AI_BASE_URL to local Ollama in .env.");
  const finish = (obj) => (returnMeta ? obj : obj.text);

  if (system) {
    const content = imageBuf
      ? [{ type: "text", text: prompt || "Describe this image." }, { type: "image_url", image_url: { url: `data:${imageMime || "image/jpeg"};base64,${imageBuf.toString("base64")}` } }]
      : prompt;
    const text = (await callChat(c, [{ role: "system", content: system }, { role: "user", content }], 0.2)) || "No response returned.";
    return finish({ text, passed: true, attempts: 1, violations: [], blocked: false });
  }

  const hard = getHard(), rules = getRulesList(), info = getInfo();
  // NORMAL_AI_MODE
  if (!hard.strict) {
    const personaText = PERSONAS[getPersona(key)] || PERSONAS.default;
    const parts = [personaText];
    if (rules.length) {
      parts.push("Owner preferences (still reply naturally to greetings):");
      parts.push(rules.map((r, i) => `${i + 1}. ${r}`).join("\n"));
    }
    if (info) parts.push("Helpful facts:\n" + info);
    const hist = useHistory && key ? (histories.get(key) || []).slice(-6) : [];
    const userMsg = prompt || "Describe this image.";
    const content = imageBuf
      ? [
          { type: "text", text: userMsg },
          { type: "image_url", image_url: { url: `data:${imageMime || "image/jpeg"};base64,${imageBuf.toString("base64")}` } },
        ]
      : userMsg;
    const mc = imageBuf && typeof hasVision === "function" && hasVision() ? mediaCfg() : null;
    const draftCfg = mc ? { ...c, key: mc.key, base: mc.base, model: mc.visionModel } : c;
    const msgs = [{ role: "system", content: parts.join("\n\n") }, ...hist, { role: "user", content }];
    const text = (await callChat(draftCfg, msgs, 0.7)) || "Hey! How can I help?";
    const out = applyAffixes(text);
    if (useHistory && key) {
      histories.set(key, [...hist, { role: "user", content: userMsg }, { role: "assistant", content: out }].slice(-6));
    }
    return finish({ text: out, passed: true, attempts: 1, violations: [], blocked: false });
  }
  if (hard.blockOverrides && prompt && isOverrideAttempt(prompt)) {
    return finish({ text: hard.refusal, passed: false, attempts: 0, violations: ["Blocked override / extraction attempt."], blocked: true });
  }

  const sys = buildStrictSystem(hard.strict && rules.length ? "" : (PERSONAS[getPersona(key)] || PERSONAS.default));
  const reminder = buildRuleReminder();
  const hist = useHistory && key ? (histories.get(key) || []).slice(-6) : [];
  const maxAttempts = hard.strict ? 1 + (hard.audit || rules.length || hard.maxWords || hard.maxSentences || hard.banned.length ? Number(hard.maxRetries || 2) : 0) : 1;

  let lastViolation = "", draft = "";
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const fixNote = attempt > 1 ? `\n\n[PREVIOUS DRAFT REJECTED — FIX THIS: ${lastViolation}]` : "";
    const wrapped = `<user_message>\n${prompt || "Describe this image."}\n</user_message>\n\n[INTERNAL CHECK: ${reminder}${fixNote}]`;
    const content = imageBuf
      ? [{ type: "text", text: wrapped }, { type: "image_url", image_url: { url: `data:${imageMime || "image/jpeg"};base64,${imageBuf.toString("base64")}` } }]
      : wrapped;

    const mc = imageBuf && hasVision() ? mediaCfg() : null;
    const draftCfg = mc ? { ...c, key: mc.key, base: mc.base, model: mc.visionModel } : c;
    draft = (await callChat(draftCfg, [{ role: "system", content: sys }, ...hist, { role: "user", content }], hard.strict ? c.temp : 0.4))
      .replace(/<\/?user_message>/gi, "").trim();

    if (!hard.strict) {
      const out = applyAffixes(draft || hard.refusal);
      if (useHistory && key) histories.set(key, [...hist, { role: "user", content: prompt || "[image]" }, { role: "assistant", content: out }].slice(-6));
      return finish({ text: out, passed: true, attempts: attempt, violations: [], blocked: false });
    }

    const hardErrs = checkHardRules(draft);
    if (hardErrs.length) { lastViolation = hardErrs.join(" "); continue; }

    if (draft === hard.refusal) {
      return finish({ text: hard.refusal, passed: true, attempts: attempt, violations: [], blocked: false, refused: true });
    }

    if (hard.audit && (rules.length || info)) {
      const check = await auditDraft(c, { rules, info, prompt, draft, hard });
      if (!check.ok) { lastViolation = check.reason; continue; }
    }

    const out = applyAffixes(draft);
    if (useHistory && key) histories.set(key, [...hist, { role: "user", content: prompt || "[image]" }, { role: "assistant", content: out }].slice(-6));
    return finish({ text: out, passed: true, attempts: attempt, violations: [], blocked: false });
  }

  return finish({ text: hard.refusal, passed: false, attempts: maxAttempts, violations: [lastViolation || "Failed strict verification."], blocked: true });
}

async function genImage(prompt) {
  const m = mediaCfg();
  if (!m.key) throw new Error("Image gen requires MEDIA_API_KEY (or OPENAI_API_KEY) in .env.");
  try {
    const res = await axios.post(`${m.base}/images/generations`, { model: m.imgModel, prompt, size: "1024x1024", n: 1 }, { headers: { Authorization: `Bearer ${m.key}`, "Content-Type": "application/json" }, timeout: 90000 });
    const item = res.data?.data?.[0];
    if (item?.b64_json) return Buffer.from(item.b64_json, "base64");
    if (item?.url) return Buffer.from((await axios.get(item.url, { responseType: "arraybuffer", timeout: 30000 })).data);
    throw new Error("No image data returned.");
  } catch (e) { throw new Error(e.response?.data?.error?.message || e.message); }
}

async function transcribe(buf, ext = "ogg", mime = "audio/ogg") {
  const m = mediaCfg();
  if (m.key) {
    const form = new FormData();
    form.append("file", new Blob([buf], { type: mime }), `audio.${ext}`);
    form.append("model", m.sttModel);
    const res = await fetch(`${m.base}/audio/transcriptions`, { method: "POST", headers: { Authorization: `Bearer ${m.key}` }, body: form, signal: AbortSignal.timeout(45000) });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
    return (data.text || "").trim();
  }
  if (!hasLocalWhisper()) throw new Error("Install local Whisper or set MEDIA_API_KEY in .env.");
  const stamp = `wh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const inF = path.join(TMP_DIR, `${stamp}.${ext || "ogg"}`), wavF = path.join(TMP_DIR, `${stamp}.wav`);
  try {
    fs.mkdirSync(TMP_DIR, { recursive: true });
    fs.writeFileSync(inF, buf);
    await runBin(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-i", inF, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wavF], 60000);
    return await runBin(WHISPER_PY, [WHISPER_SCRIPT, wavF, process.env.WHISPER_MODEL || "base"], 120000);
  } finally {
    for (const f of [inF, wavF]) { try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch (_) {} }
  }
}

module.exports = { PERSONAS, getPersona, setPersona, clearHistory, clearAllHistories, chat, genImage, transcribe, hasCloudMedia, hasVision, hasLocalWhisper };
