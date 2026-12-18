const { getRulesList, setRules, clearRules, addRule, delRule, getInfo, addInfo, clearInfo, getHard, setHard } = require("../lib/rules");
const { chat, clearHistory, clearAllHistories } = require("../lib/ai");
const { startPresence, editOrReply } = require("../lib/presence");
const { markAiMsg } = require("../lib/ai_session");

const CMDS = ["rules", "airules", "setrules", "addrule", "delrule", "clearrules", "info", "addinfo", "clearinfo", "hardrule", "guard", "strict", "audit", "banword", "unbanword", "maxsent", "maxwords", "prefix", "suffix", "setrefusal", "testai"];

async function handle(ctx) {
  const { cmd, arg, jid, numericUid, isPriv, reply, sock, msg, trackSent } = ctx;
  if (!CMDS.includes(cmd)) return false;
  if (!isPriv) { await reply("👑 Only the bot owner/sudoers can manage AI rules."); return true; }

  const fmtHard = () => {
    const h = getHard();
    return `🛡️ *HARD GUARDRAILS*\n• Strict: *${h.strict ? "ON" : "OFF"}*  • Auditor: *${h.audit ? "ON" : "OFF"}*  • Retries: *${h.maxRetries}*\n• Override Filter: *${h.blockOverrides ? "ON" : "OFF"}*\n• Max Sentences: *${h.maxSentences || "Off"}*  • Max Words: *${h.maxWords || "Off"}*\n• Banned: *${h.banned.length ? h.banned.join(", ") : "None"}*\n• Prefix: *${h.prefix || "None"}*  • Suffix: *${h.suffix || "None"}*\n• Refusal: _${h.refusal}_\n\n• *.strict on/off* • *.audit on/off*\n• *.maxsent <#>* • *.maxwords <#>* (0 = off)\n• *.banword <word>* • *.unbanword <word>*\n• *.prefix <txt|off>* • *.suffix <txt|off>*\n• *.setrefusal <msg>*`;
  };

  if (cmd === "hardrule" || cmd === "guard") { await reply(fmtHard()); return true; }
  if (cmd === "strict" || cmd === "audit") {
    const v = arg.toLowerCase();
    if (v !== "on" && v !== "off") { await reply(`Usage: *.${cmd} on* or *.${cmd} off*`); return true; }
    setHard({ [cmd]: v === "on" }); clearAllHistories();
    await reply(`🛡️ *${cmd.toUpperCase()}* set to *${v.toUpperCase()}* (all AI chat histories reset).`); return true;
  }
  if (cmd === "maxsent" || cmd === "maxwords") {
    const n = Number(arg);
    if (!Number.isInteger(n) || n < 0) { await reply(`Usage: *.${cmd} <number>* (0 to disable)`); return true; }
    setHard({ [cmd === "maxsent" ? "maxSentences" : "maxWords"]: n }); clearAllHistories();
    await reply(`✅ ${cmd === "maxsent" ? "Max sentences" : "Max words"} set to *${n || "OFF"}*.`); return true;
  }
  if (cmd === "banword") {
    const w = arg.trim().toLowerCase(); if (!w) { await reply("Usage: *.banword <word or phrase>*"); return true; }
    const h = getHard(); if (!h.banned.includes(w)) setHard({ banned: [...h.banned, w] }); clearAllHistories();
    await reply(`🚫 Banned *"${w}"*. Replies containing it will be blocked or rewritten.`); return true;
  }
  if (cmd === "unbanword") {
    const w = arg.trim().toLowerCase(); if (!w) { await reply("Usage: *.unbanword <word or phrase>*"); return true; }
    setHard({ banned: getHard().banned.filter((x) => x !== w) }); clearAllHistories();
    await reply(`✅ Removed *"${w}"* from banned list.`); return true;
  }
  if (cmd === "prefix" || cmd === "suffix") {
    const v = arg.toLowerCase() === "off" ? "" : arg.trim();
    if (!arg) { await reply(`Usage: *.${cmd} <text>* or *.${cmd} off*`); return true; }
    setHard({ [cmd]: v }); clearAllHistories();
    await reply(v ? `✅ ${cmd} set to *${v}*` : `✅ ${cmd} cleared.`); return true;
  }
  if (cmd === "setrefusal") {
    if (!arg) { await reply("Usage: *.setrefusal <exact refusal message>*"); return true; }
    setHard({ refusal: arg.trim() }); clearAllHistories();
    await reply(`✅ Refusal message updated:\n_${arg.trim()}_`); return true;
  }

  if (cmd === "rules" || cmd === "airules") {
    const list = getRulesList();
    if (!list.length) { await reply(`📋 No custom rules set yet.\nUse *.addrule <rule>* or *.setrules <rules>*\n\n${fmtHard()}`); return true; }
    await reply(`📋 *AI RULES (${list.length})*\n\n${list.map((r, i) => `${i + 1}. ${r}`).join("\n")}\n\n• *.addrule <rule>* • *.delrule <#>* • *.clearrules*\n• *.guard* — view/set hard code limits`); return true;
  }
  if (cmd === "setrules") {
    if (!arg) { await reply("✍️ Usage: *.setrules* followed by your rules (one per line)."); return true; }
    setRules(arg); clearAllHistories();
    await reply(`✅ Saved *${getRulesList().length}* rule(s) and reset chat memory.`); return true;
  }
  if (cmd === "addrule") {
    const n = addRule(arg); if (n) clearAllHistories();
    await reply(n ? `✅ Added rule #${n} (memory reset so it takes full effect).` : "Usage: *.addrule <rule>*"); return true;
  }
  if (cmd === "delrule") {
    const r = delRule(arg); if (r) clearAllHistories();
    await reply(r ? `🗑️ Removed: _${r}_` : "Usage: *.delrule <number>* (check *.rules*)"); return true;
  }
  if (cmd === "clearrules") { clearRules(); clearAllHistories(); await reply("🧹 All custom AI rules cleared."); return true; }
  if (cmd === "info") { const info = getInfo(); await reply(info ? `📚 *AI KNOWLEDGE BASE*\n\n${info.slice(0, 3500)}` : "📚 Empty. Add facts with *.addinfo <fact>*"); return true; }
  if (cmd === "addinfo") { const ok = addInfo(arg); if (ok) clearAllHistories(); await reply(ok ? "✅ Added to AI knowledge base." : "Usage: *.addinfo <fact>*"); return true; }
  if (cmd === "clearinfo") { clearInfo(); clearAllHistories(); await reply("🧹 AI knowledge base cleared."); return true; }

  if (cmd === "testai") {
    if (!arg) { await reply("Usage: *.testai <prompt>*"); return true; }
    const key = `${jid}:${numericUid}`;
    clearHistory(key);
    await sock.sendMessage(jid, { react: { text: "🧠", key: msg.key } }).catch(() => {});
    const stop = startPresence(sock, jid, "composing");
    const thinkMsg = trackSent(await sock.sendMessage(jid, { text: "🧠 *BLACKY AI*\n_Thinking & auditing against your rules..._" }, { quoted: msg }).catch(() => null));
    stop.ping();
    try {
      const res = await chat({ key, prompt: arg, returnMeta: true });
      const tag = res.blocked ? `🚫 *BLOCKED* — _${(res.violations || []).join(" ")}_` : res.refused ? `🛡️ *REFUSED per rules* (try ${res.attempts})` : `✅ *PASSED STRICT AUDIT* (try ${res.attempts})`;
      markAiMsg(jid, numericUid, await editOrReply(sock, jid, trackSent, msg, thinkMsg, `🧪 *RULE TEST*\n\n${res.text.slice(0, 3500)}\n\n_${tag}_`));
      await sock.sendMessage(jid, { react: { text: res.blocked ? "🚫" : "✅", key: msg.key } }).catch(() => {});
    } catch (e) {
      await editOrReply(sock, jid, trackSent, msg, thinkMsg, `❌ AI error: _${e.message.slice(0, 180)}_`);
      await sock.sendMessage(jid, { react: { text: "❌", key: msg.key } }).catch(() => {});
    } finally { stop(); }
    return true;
  }
  return false;
}
module.exports = { handle };
