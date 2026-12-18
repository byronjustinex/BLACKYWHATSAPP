const pendingByUser = new Map();
const pendingByMsgId = new Map();
const TTL_MS = 10 * 60 * 1000;

function saveChoice(jid, uid, botMsg, choiceObj) {
  const data = { ...choiceObj, ts: Date.now() };
  pendingByUser.set(`${jid}:${uid}`, data);
  const msgId = botMsg?.key?.id;
  if (msgId) {
    pendingByMsgId.set(msgId, data);
    if (pendingByMsgId.size > 400) pendingByMsgId.delete(pendingByMsgId.keys().next().value);
  }
}

function getChoice(jid, uid, quotedMsgId) {
  const now = Date.now();
  if (quotedMsgId && pendingByMsgId.has(quotedMsgId)) {
    const c = pendingByMsgId.get(quotedMsgId);
    if (now - c.ts < TTL_MS) return c;
    pendingByMsgId.delete(quotedMsgId);
  }
  const key = `${jid}:${uid}`;
  if (pendingByUser.has(key)) {
    const c = pendingByUser.get(key);
    if (now - c.ts < TTL_MS) return c;
    pendingByUser.delete(key);
  }
  return null;
}

function parseChoiceReply(rawText, choice) {
  const clean = (rawText || "").replace(/^[.!/]+/, "").trim().toLowerCase();
  if (!clean || !choice) return null;

  if (choice.type === "link") {
    const map = {
      "1": { mode: "audio" }, audio: { mode: "audio" }, mp3: { mode: "audio" },
      "2": { mode: "video" }, video: { mode: "video" }, mp4: { mode: "video" },
      "3": { action: "lyrics" }, lyrics: { action: "lyrics" },
      "4": { mode: "audio", fx: "slowed" }, slowed: { mode: "audio", fx: "slowed" },
      "5": { mode: "audio", fx: "bass" }, bass: { mode: "audio", fx: "bass" },
    };
    return map[clean] ? { ...map[clean], target: choice.target, title: choice.title } : null;
  }

  if (choice.type === "search") {
    const m = clean.match(/^([1-5])\s*(a|audio|mp3|v|video|mp4|l|lyrics|s|slowed|b|bass|n|nightcore)?$/);
    if (!m) return null;
    const item = choice.items[Number(m[1]) - 1];
    if (!item) return null;
    const mod = m[2] || (choice.defaultMode === "video" ? "v" : "a");
    const target = item.url || item.title;
    if (mod === "l" || mod === "lyrics") return { action: "lyrics", target, title: item.title };
    if (mod === "v" || mod === "video" || mod === "mp4") return { mode: "video", target, title: item.title };
    if (mod === "s" || mod === "slowed") return { mode: "audio", fx: "slowed", target, title: item.title };
    if (mod === "b" || mod === "bass") return { mode: "audio", fx: "bass", target, title: item.title };
    if (mod === "n" || mod === "nightcore") return { mode: "audio", fx: "nightcore", target, title: item.title };
    return { mode: "audio", target, title: item.title };
  }
  return null;
}

function buildSearchCard(query, items, defaultMode = "audio") {
  const nums = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣"];
  const list = items.map((r, i) => `${nums[i] || `${i + 1}.`} *${r.title}*${r.duration ? ` (${r.duration})` : ""}`).join("\n");
  const primary = defaultMode === "video"
    ? "• *1* – *5* → Download *MP4 Video*\n• *1a* – *5a* → Download *MP3 Audio*"
    : "• *1* – *5* → Download *MP3 Audio*\n• *1v* – *5v* → Download *MP4 Video*";
  return `🎧 *BLACKY MUSIC • CHOOSE WHAT TO DOWNLOAD*\nQuery: _${query}_\n\n${list}\n\n━━━━━━━━━━━━━━━━━━━━\n👇 *Reply with your choice:*\n${primary}\n• *1l* – *5l* → Get *Lyrics*\n• *1s* – *5s* → *Slowed + Reverb* MP3\n• *1b* – *5b* → *Bass Boosted* MP3`;
}

function buildLinkCard(title) {
  return `🎵 *BLACKY MUSIC • FORMAT CHOOSER*\nTrack: *${title}*\n\n👇 *Reply with what you want to download:*\n• *1* or *audio* → 🎵 MP3 Audio\n• *2* or *video* → 🎬 MP4 Video (720p)\n• *3* or *lyrics* → 🎤 Song Lyrics\n• *4* or *slowed* → 🌊 Slowed + Reverb MP3\n• *5* or *bass* → 🔊 Bass Boosted MP3`;
}

module.exports = { saveChoice, getChoice, parseChoiceReply, buildSearchCard, buildLinkCard };
