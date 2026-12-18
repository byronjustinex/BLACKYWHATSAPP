const { getCfg } = require("./config_store");
const PACKS = {
  en: require("../data/Languages/en"),
  sw: require("../data/Languages/sw"),
};

function t(key, langOverride) {
  const lang = langOverride || getCfg().lang || "en";
  return (PACKS[lang] && PACKS[lang][key]) || PACKS.en[key] || key;
}

module.exports = { t, PACKS };
