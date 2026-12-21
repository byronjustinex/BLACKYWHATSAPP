const { getCfg, setCfg } = require("./config_store");

const normNum = (v) => String(v || "")
  .split("@")[0].split(":")[0].replace(/\D/g, "");
const coreNum = (v) => normNum(v).replace(/^0+/, "");

function sameNum(a, b) {
  const x = coreNum(a), y = coreNum(b);
  if (x.length < 7 || y.length < 7) return false;
  if (x === y) return true;
  return Math.min(x.length, y.length) >= 9
    && (x.endsWith(y) || y.endsWith(x));
}

const envSudo = () => String(process.env.SUDO_NUMBERS || "")
  .split(/[\s,;]+/).map(normNum).filter((x) => x.length >= 7);

function isSudo(digits) {
  return [...getCfg().sudoList, ...envSudo()].some((s) => sameNum(s, digits));
}

function addSudo(num) {
  const d = normNum(num);
  if (d.length < 7 || d.length > 15)
    return { ok: false, reason: "Invalid phone number." };
  const list = getCfg().sudoList;
  if (list.some((s) => sameNum(s, d)))
    return { ok: false, reason: `+${d} is already a sudo user.` };
  list.push(d);
  setCfg({ sudoList: list });
  return { ok: true, number: d, count: list.length };
}

function delSudo(num) {
  const d = normNum(num);
  const list = getCfg().sudoList;
  const next = list.filter((s) => !sameNum(s, d));
  if (next.length === list.length)
    return { ok: false, reason: `+${d} not found in sudo list.` };
  setCfg({ sudoList: next });
  return { ok: true, number: d, count: next.length };
}

const listSudo = () => [...new Set([...getCfg().sudoList, ...envSudo()])];
module.exports = { normNum, sameNum, isSudo, addSudo, delSudo, listSudo };
