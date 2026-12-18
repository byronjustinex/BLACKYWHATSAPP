const { unwrap, getCfg, setCfg, extractStatus, listStatuses } = require("../lib/status");
const ui = require("../lib/ui");

const CMDS = ["status", "statusmenu", "autoview", "statusview", "autolike", "statuslike", "statusemoji", "statuses", "liststatus", "recentstatus", "save", "savestatus", "dlstatus", "statusdl"];
const ICON = { image: "📷", video: "🎬", audio: "🎙️", text: "📝" };
const age = (ts) => { const m = Math.floor((Date.now() - ts) / 60000); return m < 1 ? "now" : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h`; };
const getCtx = (m) => { const u = unwrap(m); return u?.extendedTextMessage?.contextInfo || u?.imageMessage?.contextInfo || u?.videoMessage?.contextInfo || null; };

async function sendSaved(ctx, targetJid, quoteMsg, mediaMsg, info, label) {
  const { sock, trackSent, downloadMediaMessage, logger } = ctx;
  const opts = quoteMsg ? { quoted: quoteMsg } : undefined;
  const head = label ? `💾 *${label}*` : "";
  if (info.type === "text") {
    trackSent(await sock.sendMessage(targetJid, { text: head ? `${head}\n\n${info.text}` : info.text }, opts));
    return;
  }
  const buf = await downloadMediaMessage(mediaMsg, "buffer", {}, { logger, reuploadRequest: sock.updateMediaMessage });
  const cap = [head, info.text].filter(Boolean).join("\n\n");
  if (info.type === "image") {
    trackSent(await sock.sendMessage(targetJid, { image: buf, caption: cap || undefined }, opts));
  } else if (info.type === "video") {
    const mime = mediaMsg.message.videoMessage?.mimetype || "video/mp4";
    trackSent(await sock.sendMessage(targetJid, { video: buf, mimetype: mime, caption: cap || undefined }, opts));
  } else if (info.type === "audio") {
    const mime = mediaMsg.message.audioMessage?.mimetype || "audio/ogg; codecs=opus";
    trackSent(await sock.sendMessage(targetJid, { audio: buf, mimetype: mime, ptt: !!mediaMsg.message.audioMessage?.ptt }, opts));
  }
}

async function handle(ctx) {
  const { cmd, arg, jid, isPriv, msg, reply, sock } = ctx;
  if (!CMDS.includes(cmd)) return false;
  if (!isPriv) { await reply("👑 Only the bot owner/sudoers can use status commands."); return true; }

  const ci = getCtx(msg.message);
  const isStatusReply = ci?.remoteJid === "status@broadcast";
  const selfJid = sock.user?.id ? sock.user.id.replace(/:\d+@/, "@") : "";
  if (!jid.endsWith("@g.us") && !isStatusReply && (!msg.key.fromMe || jid === selfJid)) {
    if (getCfg().ownerJid !== jid) setCfg({ ownerJid: jid });
  }

  if (cmd === "status" || cmd === "statusmenu") {
    const c = getCfg(), count = listStatuses(60).length;
    await reply(ui.card("📌 *WHATSAPP STATUS CONTROLS*", [
      { title: "⚙️ *CURRENT STATE*", lines: [`• Auto View: *${c.autoView ? "ON" : "OFF"}*`, `• Auto Like: *${c.autoLike ? "ON" : "OFF"}* (${c.likeEmoji})`, `• Cached Statuses: *${count}*`] },
      { title: "📋 *COMMANDS*", lines: ["• *.autoview on/off* — Mark viewed", "• *.autolike on/off* — React to new", "• *.statusemoji* <emoji> — Change reaction", "• *.statuses* — List • *.save* <#> / reply"] },
    ], "_Both auto-actions stay OFF until enabled._"));
    return true;
  }

  if (cmd === "autoview" || cmd === "statusview") {
    const v = arg.trim().toLowerCase();
    if (v !== "on" && v !== "off") { await reply(`👁️ Auto View is *${getCfg().autoView ? "ON" : "OFF"}*.\nUsage: *.autoview on* or *.autoview off*`); return true; }
    setCfg({ autoView: v === "on" });
    await reply(`👁️ Status Auto View turned *${v.toUpperCase()}*.`);
    return true;
  }

  if (cmd === "autolike" || cmd === "statuslike") {
    const v = arg.trim().toLowerCase();
    if (v !== "on" && v !== "off") { const c = getCfg(); await reply(`${c.likeEmoji} Auto Like is *${c.autoLike ? "ON" : "OFF"}*.\nUsage: *.autolike on* or *.autolike off*`); return true; }
    const c = setCfg({ autoLike: v === "on" });
    await reply(`${c.likeEmoji} Status Auto Like turned *${v.toUpperCase()}*.`);
    return true;
  }

  if (cmd === "statusemoji") {
    const e = arg.trim();
    if (!e || e.length > 12) { await reply(`Usage: *.statusemoji <emoji>* (current: ${getCfg().likeEmoji})`); return true; }
    setCfg({ likeEmoji: e });
    await reply(`✅ Status like emoji set to ${e}`);
    return true;
  }

  if (cmd === "statuses" || cmd === "liststatus" || cmd === "recentstatus") {
    const items = listStatuses(20);
    if (!items.length) { await reply("📭 No contact statuses cached yet.\nNew statuses received by this bot will appear here automatically."); return true; }
    const lines = items.map((s, i) => `${i + 1}. ${ICON[s.type] || "📄"} *${s.name}* (${age(s.ts)})${s.text ? ` — _${s.text.slice(0, 35)}_` : ""}`);
    await reply(`📌 *RECENT STATUSES (${items.length})*\n\n${lines.join("\n")}\n\nSend *.save <#>* (e.g. *.save 1*) to save one here.`);
    return true;
  }

  if (["save", "savestatus", "dlstatus", "statusdl"].includes(cmd)) {
    const react = (e) => sock.sendMessage(jid, { react: { text: e, key: msg.key } }).catch(() => {});
    if (arg.trim()) {
      const items = listStatuses(60);
      if (!items.length) { await reply("📭 No statuses cached yet."); return true; }
      const q = arg.trim();
      const pick = /^\d+$/.test(q) ? items[Number(q) - 1] : items.find((s) => s.name.toLowerCase().includes(q.toLowerCase()) || s.digits.endsWith(q.replace(/\D/g, "") || "___"));
      if (!pick) { await reply(`❌ Status *"${q}"* not found. Check *.statuses*.`); return true; }
      await react("⏳");
      try {
        await sendSaved(ctx, jid, msg, pick.msg, { type: pick.type, text: pick.text }, `STATUS • ${pick.name}`);
        await react("✅");
      } catch (e) { await react("❌"); await reply(`❌ Could not save status (may be expired/deleted): _${e.message.slice(0, 120)}_`); }
      return true;
    }

    const qm = unwrap(ci?.quotedMessage);
    if (!qm) { await reply("💾 *HOW TO SAVE*\n• Reply *.save* to any status, photo, video, or view-once\n• Or run *.statuses* then *.save <number>*"); return true; }
    const info = extractStatus(qm);
    if (!info) { await reply("❌ Quoted message has no savable media or text."); return true; }

    const c = getCfg();
    const targetJid = isStatusReply && msg.key.fromMe && (c.ownerJid || selfJid) ? (c.ownerJid || selfJid) : jid;
    const quoteMsg = targetJid === jid ? msg : null;
    const mediaMsg = { key: { remoteJid: ci.remoteJid || jid, id: ci.stanzaId, participant: ci.participant }, message: qm };
    const label = isStatusReply ? `SAVED STATUS${ci.participant ? ` • +${ci.participant.replace(/\D/g, "")}` : ""}` : "SAVED MEDIA";

    await react("⏳");
    try {
      await sendSaved(ctx, targetJid, quoteMsg, mediaMsg, info, label);
      await react("✅");
    } catch (e) { await react("❌"); await reply(`❌ Could not save (may be expired/deleted): _${e.message.slice(0, 120)}_`); }
    return true;
  }

  return false;
}

module.exports = { handle };
