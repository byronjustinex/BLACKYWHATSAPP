const { getCfg } = require("./config_store");

const seenCalls = new Set();

async function handleCalls(sock, calls) {
  try {
    const cfg = getCfg();
    if (!cfg.antiCall || !Array.isArray(calls)) return;
    for (const call of calls) {
      if (!call || call.status !== "offer" || !call.id || !call.from) continue;
      if (seenCalls.has(call.id)) continue;
      seenCalls.add(call.id);
      if (seenCalls.size > 200) seenCalls.delete(seenCalls.values().next().value);
      try { await sock.rejectCall(call.id, call.from); } catch (_) {}
      if (cfg.rejectMsg) {
        await sock.sendMessage(call.from, { text: `📵 *AUTO-REJECT*\n> ${cfg.rejectMsg}` }).catch(() => {});
      }
    }
  } catch (_) {}
}

module.exports = { handleCalls };
