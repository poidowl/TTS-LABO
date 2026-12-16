// CARRY writes into the existing empty rows of a comma. The prefix and
// suffix are untouched. Leave one empty row so the next phrase still
// starts in exactly the same state in the Sparkless decoder.
import { emit } from "./air.mjs";
import { changeRow } from "./point.mjs";

const norm = (x) => Math.hypot(...x);
function unit(x) {
  const n = Math.max(1e-12, norm(x));
  return x.map((v) => v / n);
}
const mix = (a, b, w) => a.map((v, i) => v + w * (b[i] - v));

function direction(table, u) {
  const i = Math.floor(u);
  return unit(mix(table[i], table[Math.ceil(u)], u - i));
}
function level(table, u) {
  const i = Math.floor(u);
  return Math.exp((table[i] + (u - i) * (table[Math.ceil(u)] - table[i])) / 32);
}
function onset(c) {
  const key = c === "sh" ? "s" : c.replace(/(.)y$/, "$1");
  return ["", "k", "s", "n", "m", "r", "w", "h"].indexOf(key);
}
// Phase, frequency and occupied slots are identical for all destinations.
// The displacement is relative to the pooled release at this position.
function aim(koe, row, atlas, u, dest, amount) {
  const model = atlas.carry;
  const base = direction(model.any, u);
  const goal = direction(model.after[dest], u);
  const d = base.map(
    (x, i) => amount * Math.log((goal[i] + 0.015) / (x + 0.015)),
  );
  return changeRow(koe, row, atlas, d);
}
export function carry(koe, curve, trace, a, opt) {
  for (const [i, e] of trace.entries()) {
    const p = e.comma;
    if (!p?.amount) continue;
    if (!a.carry || !a.anticipation) throw Error("つなぎの測定表がありません");
    const t = e.from + e.n;
    const next = trace[i + 1];
    if (e.r !== "#" || !next || next.l !== "#" || next.from !== t + p.gap)
      throw Error("読点の位置を特定できません");
    const v = a.phone(e.l)[1];
    const index = "aiueo".indexOf(v);
    const length = Math.min(p.gap - 1, 15);
    if (length < 1 || e.level === 0 || index < 0) {
      p.skip = !length ? "短い間" : !e.level ? "無音" : "撥音または促音";
      continue;
    }
    const stop = t + 0.5 + (a.anticipation.steps[e.edge][0] / 10) * (e.n / e.n0);
    const head = Math.max(e.from - 1, Math.floor(stop - 6));
    const src = curve.slice(head, Math.min(t, head + 5));
    const root = Math.sqrt(src.reduce((s, x) => s + norm(x) ** 2, 0) / src.length);
    if (!(root > 1e-6)) {
      p.skip = "語尾の強さ不足";
      continue;
    }
    // The inventory starts about six rows before a scheduled consonant.
    // Use this constant, never any samples from the destination, to line up
    // the measured trajectory. A long pause still has a silent middle.
    const span = Math.max(t + length + 7 - stop, 4);
    const at = (k) => {
      const z = k + 0.5 - stop;
      return Math.max(0, Math.min(13, 3 + (z < 0 ? z / 2 : (10 * z) / span)));
    };
    const table = a.carry.level[v] ?? a.carry.level.any;
    const volume = (k) => root * level(table, at(k));
    const tail = curve[t - 1];
    const start = unit(tail);
    const first = volume(t - 1);
    const ext = [];
    for (let j = 0; j < length; j++) {
      const to = direction(a.carry.before[index], at(t + j));
      const dir = unit(mix(start, to, Math.min(1, (j + 1) / 3)));
      const want = volume(t + j);
      const near = (norm(tail) * want) / Math.max(1e-6, first);
      const w = Math.min(1, ((j + 1) / (length + 1)) * 2);
      const mag = Math.min(root * 0.72, near + w * (want - near));
      const fade = Math.sin((Math.min(1, (length - j) / 4) * Math.PI) / 2);
      ext.push(dir.map((x) => x * mag * fade * p.amount));
    }
    const seed = (opt.seed ?? 1785) ^ Math.imul(e.edge + 1, 0x45d9f3b);
    const tmp = emit(ext, a.centres, { ...opt, localRows: undefined, seed });
    const c = a.phone(next.r)[0];
    const dest = onset(c);
    let edits = 0;
    for (let j = 0; j < length; j++) {
      const k = t + j, off = 16 + 52 * k;
      if (koe.subarray(off, off + 52).some(Boolean))
        throw Error("読点と発声が重なっています");
      koe.set(tmp.subarray(16 + j * 52, 68 + j * 52), off);
      const u = at(k);
      const amount = (opt.purpose ?? 1) * p.amount * Math.max(0, Math.min((u - 3) / 2, 1));
      if (dest >= 0 && amount && aim(koe, k, a, u, dest, amount)) edits++;
    }
    Object.assign(p, { start: t, end: t + length, vowel: v, onset: c, edits });
  }
}
