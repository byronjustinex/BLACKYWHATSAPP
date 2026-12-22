const ui = require("../lib/ui");

const CMDS = ["news", "localnews", "worldnews", "headlines"];

function decodeXml(s = "") {
  return String(s)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .trim();
}

function parseRssItems(xml = "", limit = 5) {
  const items = [];
  const matches = xml.match(/<item>[\s\S]*?<\/item>/g) || [];
  for (const block of matches.slice(0, limit)) {
    const titleRaw = (block.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || "";
    const linkRaw = (block.match(/<link>([\s\S]*?)<\/link>/) || [])[1] || "";
    const srcRaw = (block.match(/<source[^>]*>([\s\S]*?)<\/source>/) || [])[1] || "";
    const title = decodeXml(titleRaw);
    const source = decodeXml(srcRaw);
    const link = decodeXml(linkRaw);
    if (!title) continue;
    items.push({ title, source, link });
  }
  return items;
}

async function fetchFeed(url, limit = 5) {
  const r = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0" },
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw new Error(`Feed returned HTTP ${r.status}`);
  const xml = await r.text();
  return parseRssItems(xml, limit);
}

function formatItems(items) {
  if (!items.length) return ["No headlines available right now."];
  return items.map((it, i) => {
    const src = it.source ? ` _(${it.source})_` : "";
    return `*${i + 1}.* ${it.title}${src}`;
  });
}

async function handle({ cmd, arg, reply }) {
  if (!CMDS.includes(cmd)) return false;

  const q = (arg || "").trim().toLowerCase();

  try {
    // --- Local Kenya News ---
    if (cmd === "localnews" || q === "local" || q === "kenya" || q === "ke") {
      const items = await fetchFeed(
        "https://news.google.com/rss?hl=en-KE&gl=KE&ceid=KE:en",
        8
      );
      await reply(ui.card("📰 *LOCAL NEWS (KENYA)*", [{ lines: formatItems(items) }], "Tip: .news world | .news <topic>"));
      return true;
    }

    // --- International World News ---
    if (cmd === "worldnews" || q === "world" || q === "intl" || q === "international" || q === "global") {
      const items = await fetchFeed(
        "https://news.google.com/rss/headlines/section/topic/WORLD?hl=en-US&gl=US&ceid=US:en",
        8
      );
      await reply(ui.card("🌍 *INTERNATIONAL NEWS*", [{ lines: formatItems(items) }], "Tip: .news local | .news <topic>"));
      return true;
    }

    // --- Specific Topic Search ---
    if (q) {
      const items = await fetchFeed(
        `https://news.google.com/rss/search?q=${encodeURIComponent(arg.trim())}&hl=en-KE&gl=KE&ceid=KE:en`,
        6
      );
      if (!items.length) {
        await reply(ui.info("NO RESULTS", `No recent news found for *${arg.trim()}*.`));
        return true;
      }
      await reply(ui.card(`🔎 *NEWS: ${arg.trim().toUpperCase()}*`, [{ lines: formatItems(items) }]));
      return true;
    }

    // --- Default: Both Local (Kenya) + International ---
    const [localItems, worldItems] = await Promise.all([
      fetchFeed("https://news.google.com/rss?hl=en-KE&gl=KE&ceid=KE:en", 5),
      fetchFeed("https://news.google.com/rss/headlines/section/topic/WORLD?hl=en-US&gl=US&ceid=US:en", 5),
    ]);

    await reply(ui.card(
      "📰 *DAILY NEWS*",
      [
        { title: "🇰🇪 KENYA (LOCAL)", lines: formatItems(localItems) },
        { title: "🌍 INTERNATIONAL", lines: formatItems(worldItems) },
      ],
      "Use .news local | .news world | .news <topic>"
    ));
  } catch (e) {
    await reply(ui.err("NEWS FAILED", e.message, "Try again in a moment."));
  }

  return true;
}

module.exports = { handle };
