const TTL_MS = 60 * 1000;
const cache = new Map(); // jid -> { meta, at }

async function getGroupMeta(sock, jid) {
  const now = Date.now();
  const hit = cache.get(jid);
  if (hit && now - hit.at < TTL_MS) return hit.meta;
  const meta = await sock.groupMetadata(jid);
  cache.set(jid, { meta, at: now });
  return meta;
}

async function isAdminCached(sock, jid, sender) {
  try {
    const meta = await getGroupMeta(sock, jid);
    const base = (sender || "").split(":")[0];
    const p = (meta.participants || []).find(
      (x) => x.id === sender || x.id.split(":")[0] === base
    );
    return Boolean(p && (p.admin === "admin" || p.admin === "superadmin"));
  } catch {
    return false;
  }
}

function invalidate(jid) {
  if (jid) cache.delete(jid);
  else cache.clear();
}

module.exports = { getGroupMeta, isAdminCached, invalidate };
