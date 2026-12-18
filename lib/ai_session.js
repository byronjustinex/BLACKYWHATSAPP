const aiMsgIds = new Set();
const lastActive = new Map();
const autoChats = new Set();
const SESSION_TTL_MS = 15 * 60 * 1000;
const keyOf = (jid, uid) => `${jid}:${uid}`;

function markAiMsg(jid, uid, sentMsg) {
  const id = sentMsg?.key?.id;
  if (id) {
    aiMsgIds.add(id);
    if (aiMsgIds.size > 500) aiMsgIds.delete(aiMsgIds.values().next().value);
  }
  lastActive.set(keyOf(jid, uid), Date.now());
}
const isAiReply = (quotedId) => Boolean(quotedId && aiMsgIds.has(quotedId));
const isAutoChat = (jid, uid) => autoChats.has(keyOf(jid, uid));

function setAutoChat(jid, uid, on) {
  const k = keyOf(jid, uid);
  if (on) { autoChats.add(k); lastActive.set(k, Date.now()); }
  else { autoChats.delete(k); lastActive.delete(k); }
}
function clearSession(jid, uid) {
  const k = keyOf(jid, uid);
  const was = autoChats.has(k) || lastActive.has(k);
  autoChats.delete(k); lastActive.delete(k);
  return was;
}
function shouldAutoReply(jid, uid, isGroup, quotedId) {
  if (isAiReply(quotedId)) return true;
  const k = keyOf(jid, uid);
  if (autoChats.has(k)) return true;
  if (isGroup) return false;
  return Date.now() - (lastActive.get(k) || 0) < SESSION_TTL_MS;
}
module.exports = { markAiMsg, isAiReply, isAutoChat, setAutoChat, clearSession, shouldAutoReply };
