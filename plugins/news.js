const ui = require("../lib/ui");
const CMDS = ["news", "localnews", "worldnews", "headlines", "read"];
const CACHE_TTL_MS = 30 * 60 * 1000;
const newsCache = new Map();

function decodeXml(s = "") {
  return String(s).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'").replace(/&nbsp;/g, " ").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).trim();
}

function stripHtml(html = "") {
  return decodeXml(String(html).replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
}

function cleanTitle(title = "", source = "") {
  let t = decodeXml(title);
  const s = decodeXml(source);
  if (s && t.toLowerCase().endsWith(` - ${s.toLowerCase()}`)) t = t.slice(0, -(s.length + 3)).trim();
  return t;
}

function parseRssItems(xml = "", limit = 5) {
  const items = [];
  for (const block of (xml.match(/<item>[\s\S]*?<\/item>/g) || []).slice(0, limit)) {
    const source = decodeXml((block.match(/<source[^>]*>([\s\S]*?)<\/source>/) || [])[1] || "");
    const title = cleanTitle((block.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || "", source);
    const link = decodeXml((block.match(/<link>([\s\S]*?)<\/link>/) || [])[1] || "");
    const summary = stripHtml((block.match(/<description>([\s\S]*?)<\/description>/) || [])[1] || "");
    const pubDate = decodeXml((block.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1] || "");
    if (title) items.push({ title, source, link, summary, pubDate });
  }
  return items;
}

async function fetchFeed(url, limit = 5) {
  const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`Feed HTTP ${r.status}`);
  return parseRssItems(await r.text(), limit);
}

const formatItems = (items, start = 1) =>
  items.length ? items.map((it, i) => `*${start + i}.* ${it.title}${it.source ? ` _(${it.source})_` : ""}`) : ["No headlines right now."];

async function fetchArticleText(url) {
  try {
    const r = await fetch(url, { redirect: "follow", headers: { "User-Agent": "Mozilla/5.0 Chrome/120.0.0.0" }, signal: AbortSignal.timeout(12000) });
    const html = await r.text();
    const scope = (html.match(/<article[^>]*>([\s\S]*?)<\/article>/i) || [])[1] || html;
    const paras = (scope.match(/<p[^>]*>([\s\S]*?)<\/p>/gi) || []).map(stripHtml).filter((t) => t.length >= 60 && !/cookie|subscribe|privacy policy/i.test(t));
    const metaDesc = decodeXml((html.match(/<meta[^>]+(?:property=["']og:description["']|name=["']description["'])[^>]+content=["']([^"']+)["']/i) || [])[1] || "");
    return { body: (paras.slice(0, 6).join("\n\n") || metaDesc).slice(0, 2200), finalUrl: r.url || url };
  } catch { return { body: "", finalUrl: url }; }
}

async function sendFullStory(jid, num, reply) {
  const entry = newsCache.get(jid);
  if (!entry || Date.now() - entry.at > CACHE_TTL_MS || !entry.items.length) return (await reply(ui.info("NO NEWS CACHE", "Run `.news` first, then reply `.read 1`.")), true);
  const item = entry.items[num - 1];
  if (!item) return (await reply(ui.info("INVALID NUMBER", `Pick *1* to *${entry.items.length}*.`)), true);
  const { body, finalUrl } = await fetchArticleText(item.link);
  const lines = [
    item.source ? `Source: *${item.source}*` : "",
    item.pubDate ? `Published: _${item.pubDate}_` : "",
    "",
    body || item.summary || "Open the link below for the full article.",
    "",
    `🔗 *Read more:* ${finalUrl}`,
  ].filter((l, i, arr) => l !== "" || (i > 0 && arr[i - 1] !== ""));
  await reply(ui.card(`📰 *${item.title}*`, [{ lines }], "Reply .read <n> for another story"));
  return true;
}

async function handle({ cmd, arg, jid, reply }) {
  if (!CMDS.includes(cmd)) return false;
  if (cmd === "read") {
    const n = parseInt((arg || "").trim(), 10);
    return n >= 1 ? sendFullStory(jid, n, reply) : (await reply(ui.info("USAGE", "Example: `.read 1`")), true);
  }
  const q = (arg || "").trim().toLowerCase();
  try {
    if (cmd === "localnews" || q === "local" || q === "kenya" || q === "ke") {
      const items = await fetchFeed("https://news.google.com/rss?hl=en-KE&gl=KE&ceid=KE:en", 8);
      newsCache.set(jid, { items, at: Date.now() });
      return (await reply(ui.card("📰 *LOCAL NEWS (KENYA)*", [{ lines: formatItems(items, 1) }], "Reply .read <n> for full story")), true);
    }
    if (cmd === "worldnews" || q === "world" || q === "intl" || q === "international" || q === "global") {
      const items = await fetchFeed("https://news.google.com/rss/headlines/section/topic/WORLD?hl=en-US&gl=US&ceid=US:en", 8);
      newsCache.set(jid, { items, at: Date.now() });
      return (await reply(ui.card("🌍 *INTERNATIONAL NEWS*", [{ lines: formatItems(items, 1) }], "Reply .read <n> for full story")), true);
    }
    if (q) {
      const items = await fetchFeed(`https://news.google.com/rss/search?q=${encodeURIComponent(arg.trim())}&hl=en-KE&gl=KE&ceid=KE:en`, 6);
      if (!items.length) return (await reply(ui.info("NO RESULTS", `No news found for *${arg.trim()}*.`)), true);
      newsCache.set(jid, { items, at: Date.now() });
      return (await reply(ui.card(`🔎 *NEWS: ${arg.trim().toUpperCase()}*`, [{ lines: formatItems(items, 1) }], "Reply .read <n> for full story")), true);
    }
    const [localItems, worldItems] = await Promise.all([
      fetchFeed("https://news.google.com/rss?hl=en-KE&gl=KE&ceid=KE:en", 5),
      fetchFeed("https://news.google.com/rss/headlines/section/topic/WORLD?hl=en-US&gl=US&ceid=US:en", 5),
    ]);
    newsCache.set(jid, { items: [...localItems, ...worldItems], at: Date.now() });
    await reply(ui.card("📰 *DAILY NEWS*", [{ title: "🇰🇪 KENYA (LOCAL)", lines: formatItems(localItems, 1) }, { title: "🌍 INTERNATIONAL", lines: formatItems(worldItems, localItems.length + 1) }], "Reply .read 1–10 for full story"));
  } catch (e) { await reply(ui.err("NEWS FAILED", e.message, "Try again in a moment.")); }
  return true;
}

async function handleCasual({ text, jid, msg, reply }) {
  const raw = (text || "").trim();
  if (!/^\d{1,2}$/.test(raw)) return false;
  const entry = newsCache.get(jid);
  if (!entry || Date.now() - entry.at > CACHE_TTL_MS) return false;
  const q = msg?.message?.extendedTextMessage?.contextInfo?.quotedMessage;
  if (!q) {
    if (Date.now() - entry.at > 5 * 60 * 1000) return false;
    const n = parseInt(raw, 10);
    return n >= 1 && n <= entry.items.length ? sendFullStory(jid, n, reply) : false;
  }
  const qText = q.conversation || q.extendedTextMessage?.text || q.imageMessage?.caption || "";
  if (!/NEWS|KENYA \(LOCAL\)|INTERNATIONAL/i.test(qText)) return false;
  const n = parseInt(raw, 10);
  return n >= 1 && n <= entry.items.length ? sendFullStory(jid, n, reply) : false;
}

module.exports = { handle, handleCasual };
