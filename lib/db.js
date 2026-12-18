const fs = require("fs");
const path = require("path");
const DB_FILE = path.join(__dirname, "..", "bot_data.json");

let db = {
  users: {}, groups: {}, topTracks: {},
  sudoers: [], bannedUsers: [], bannedChats: [],
  maintenance: false, totalDownloads: 0,
};
try {
  if (fs.existsSync(DB_FILE)) db = { ...db, ...JSON.parse(fs.readFileSync(DB_FILE, "utf8")) };
} catch (_) {}

function saveDb() {
  try { fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2)); } catch (_) {}
}

function getUser(uid, name = "") {
  if (!db.users[uid]) {
    db.users[uid] = { name: name || uid, downloads: 0, history: [], favorites: [], lastSearch: [], lastTrack: null };
  }
  if (name && name !== uid) db.users[uid].name = name;
  return db.users[uid];
}

function getGroup(jid) {
  if (!db.groups[jid]) db.groups[jid] = { welcome: true, antilink: false, autoplay: false };
  return db.groups[jid];
}

function recordTrackPlay(uid, name, track) {
  const u = getUser(uid, name);
  u.downloads += 1;
  u.lastTrack = track;
  u.history = [track, ...u.history.filter((t) => t.title !== track.title)].slice(0, 20);
  db.totalDownloads = (db.totalDownloads || 0) + 1;
  if (!db.topTracks[track.title]) db.topTracks[track.title] = { title: track.title, vid: track.vid || "", count: 0 };
  db.topTracks[track.title].count += 1;
  saveDb();
}

module.exports = { db, saveDb, getUser, getGroup, recordTrackPlay };
