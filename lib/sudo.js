const { getCfg, setCfg } = require("./config_store");

const normNum = (v) => String(v || "").replace(/\D/g, "");

function isSudo(digits) {
  const d = normNum(digits);
  if (d.length < 7) return false;
  return getCfg().sudoList.some((s) => s === d || (d.length >= 10 && s.length >= 10 && (d.endsWith(s) || s.endsWith(d))));
}

function addSudo(num) {
  const d = normNum(num);
  if (d.length < 7 || d.length > 15) return { ok: false, reason: "Invalid phone number." };
  const list = getCfg().sudoList;
  if (list.includes(d)) return { ok: false, reason: `+${d} is already a sudo user.` };
  list.push(d);
  setCfg({ sudoList: list });
  return { ok: true, number: d, count: list.length };
}

function delSudo(num) {
  const d = normNum(num);
  const list = getCfg().sudoList;
  const next = list.filter((s) => s !== d && !(d.length >= 10 && s.endsWith(d)));
  if (next.length === list.length) return { ok: false, reason: `+${d} not found in sudo list.` };
  setCfg({ sudoList: next });
  return { ok: true, number: d, count: next.length };
}

const listSudo = () => getCfg().sudoList;

module.exports = { normNum, isSudo, addSudo, delSudo, listSudo };
