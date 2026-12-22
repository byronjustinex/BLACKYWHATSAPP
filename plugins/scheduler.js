const fs = require("fs");
const path = require("path");
const ui = require("../lib/ui");
const { isAdminCached } = require("../lib/groupCache");

const FILE = path.join(__dirname, "../data/scheduler.json");
const CMDS = ["automute", "autounmute", "schedules", "delschedule"];

let started = false;
let activeSock = null;

function load() {
  try {
    if (fs.existsSync(FILE)) return JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch {}
  return {};
}

function save(data) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
}

function nowHHMM() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date());
  return parts;
}

function startLoop(sock) {
  activeSock = sock;
  if (started) return;
  started = true;
  let lastMinute = "";
  setInterval(async () => {
    const hhmm = nowHHMM();
    if (hhmm === lastMinute || !activeSock) return;
    lastMinute = hhmm;
    const db = load();
    for (const [jid, cfg] of Object.entries(db)) {
      try {
        if (cfg.mute === hhmm) {
          await activeSock.groupSettingUpdate(jid, "announcement");
          await activeSock.sendMessage(jid, { text: ui.info("AUTO-MUTE", `Group closed automatically at *${hhmm} EAT*.`) });
        }
        if (cfg.unmute === hhmm) {
          await activeSock.groupSettingUpdate(jid, "not_announcement");
          await activeSock.sendMessage(jid, { text: ui.ok("AUTO-UNMUTE", `Group opened automatically at *${hhmm} EAT*.`) });
        }
      } catch {}
    }
  }, 15000);
}

async function handle({ cmd, arg, jid, msg, reply, sock }) {
  if (sock) startLoop(sock);
  if (!CMDS.includes(cmd)) return false;

  if (!jid.endsWith("@g.us")) {
    await reply(ui.info("GROUP ONLY", "Group scheduler only works inside groups."));
    return true;
  }

  const db = load();
  if (cmd === "schedules") {
    const cfg = db[jid] || {};
    await reply(ui.card("⏰ *GROUP SCHEDULE (EAT)*", [{
      lines: [
        `Auto-Mute: *${cfg.mute || "OFF"}*`,
        `Auto-Unmute: *${cfg.unmute || "OFF"}*`,
        `Current Time: *${nowHHMM()} EAT*`,
      ],
    }]));
    return true;
  }

  const sender = msg?.key?.participant || msg?.key?.remoteJid || "";
  if (!(await isAdminCached(sock, jid, sender))) {
    await reply(ui.err("ADMIN ONLY", "Only group admins can manage group schedules."));
    return true;
  }

  if (cmd === "delschedule") {
    delete db[jid];
    save(db);
    await reply(ui.ok("SCHEDULE CLEARED", "Auto-mute and auto-unmute disabled for this group."));
    return true;
  }

  const t = (arg || "").trim();
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) {
    await reply(ui.info("USAGE", `Example: \`.${cmd} 23:00\` (24-hour EAT format)`));
    return true;
  }

  db[jid] = db[jid] || {};
  if (cmd === "automute") db[jid].mute = t;
  if (cmd === "autounmute") db[jid].unmute = t;
  save(db);

  await reply(ui.ok("SCHEDULE SAVED", `Group *${cmd === "automute" ? "auto-mute" : "auto-unmute"}* set to *${t} EAT*.`));
  return true;
}

module.exports = { handle };
