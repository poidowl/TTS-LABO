import {parseWisp} from "./wisp.mjs";
// One final contour over the voiced portion of the last two moras.
// SETTLE lowers the penultimate anchor. INVITE leaves a rising exit.
// When both apply the speaker can land first, then reopen the turn.
export function ending(p, goals) {
  const { SETTLE = 0, INVITE = 0 } = goals;
  const start = p.moras.at(-2)?.b ?? p.moras.at(-1).a;
  const rows = [];
  for (let t = 0; t < p.n; t += 2)
    if (p.voiced[t] && (t+1)/200 >= start) rows.push(t);
  const offsets = new Float64Array(p.n);
  if ((!SETTLE && !INVITE) || rows.length < 5) return offsets;
  const smooth = x => x*x*(3-2*x);
  for (let i=0; i<rows.length; i++) {
    const u = i/(rows.length-1);
    const land = smooth(Math.min(1,u/0.6));
    const rise = smooth(Math.max(0,(u-0.55)/0.45));
    offsets[rows[i]] = -2.6*SETTLE*land*(1-0.8*INVITE*rise) + 5*INVITE*rise;
  }
  return offsets;
}

export function score(src) {
  const lines = src.trim().split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  const header = lines.shift();
  if (!/^AKINA VOICED [12]$/.test(header ?? "")) throw Error("Expected AKINA VOICED 1 or 2");
  const say = /^SAY ([ぁ-ゖァ-ヴー]+)[。！]?$/u.exec(lines.pop() ?? "");
  if (!say) throw Error("Expected one kana phrase");
  const goals = {}, wisps = [];
  for (const line of lines) {
    if (header.endsWith("2") && line.startsWith("WISP ")) { wisps.push(line); continue; }
    const m = /^INTENT (SETTLE|INVITE)(?: (0(?:\.\d+)?|1(?:\.0+)?))?$/.exec(line);
    if (!m || Object.hasOwn(goals,m[1])) throw Error(line);
    goals[m[1]] = Number(m[2] ?? 1);
  }
  return { goals, kana: say[1], ...(header.endsWith("2") ? {rules:parseWisp(wisps)} : {}) };
}
