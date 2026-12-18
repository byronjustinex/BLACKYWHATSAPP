function startPresence(sock, jid, type = "composing", intervalMs = 5000) {
  let stopped = false;
  const ping = () => {
    if (!stopped) Promise.resolve(sock.sendPresenceUpdate(type, jid)).catch(() => {});
  };
  ping();
  const nudge = setTimeout(ping, 1200);
  const timer = setInterval(ping, intervalMs);
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(nudge);
    clearInterval(timer);
    Promise.resolve(sock.sendPresenceUpdate("paused", jid)).catch(() => {});
  };
  stop.ping = ping;
  return stop;
}

async function editOrReply(sock, jid, trackSent, msg, statusMsg, text) {
  if (statusMsg?.key) {
    try {
      await sock.sendMessage(jid, { text, edit: statusMsg.key });
      return statusMsg;
    } catch (_) {}
  }
  return trackSent(await sock.sendMessage(jid, { text }, { quoted: msg }));
}

module.exports = { startPresence, editOrReply };
