function getFakeVCard() {
  const ownerNumber = String(process.env.OWNER_NUMBER || "").replace(/\D/g, "");
  const botName = (process.env.BOT_NAME || "BLACKY BOT").trim();
  const lines = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `FN:${botName}`,
    `ORG:${botName};`,
    ...(ownerNumber ? [`TEL;type=CELL;type=VOICE;waid=${ownerNumber}:${ownerNumber}`] : []),
    "END:VCARD",
  ];
  return {
    key: { fromMe: false, participant: "0@s.whatsapp.net", remoteJid: "status@broadcast" },
    message: { contactMessage: { displayName: botName, vcard: lines.join("\n") } },
  };
}

module.exports = { getFakeVCard };
