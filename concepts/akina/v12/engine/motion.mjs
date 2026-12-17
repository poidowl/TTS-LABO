import { allocate } from "./intent.mjs";
import { approach, redistribute, anticipate } from "./contact.mjs";
import { articulate } from "./spell.mjs";
import { intervals } from "./rhythm.mjs";
import { clarify } from "./shape.mjs";
import { plan } from "./path.mjs";
import { tie } from "./tie.mjs";
import { parse } from "./score.mjs";
const lerp = (a, b, t) => a.map((x, j) => x + t * (b[j] - x));
const smooth = (t) => t * t * (3 - 2 * t);
const stretch = (curve, n) => {
  if (curve.length === n) return curve;
  return Array.from({ length: n }, (_, i) => {
    const pos = ((curve.length - 1) * i) / Math.max(n - 1, 1),
      lo = Math.floor(pos);
    return lerp(curve[lo], curve[Math.min(curve.length - 1, lo + 1)], pos - lo);
  });
};
const pad = (n, k) => Array.from({ length: n }, () => Array(k).fill(0));
export function motion(src, a, options = {}) {
  const {
    balance = 0.45,
    ease = 0.6,
    soft = 0.13,
    length = 0.1,
    tempo = 1,
    pads = 1,
  } = options;
  const ops = parse(src, a.phones);
  const localRows = [];
  const dim = a.centres.length;
  const total = pad(4 * pads, dim);
  const trace = [];
  for (const op of ops) {
    if (op.op === "rest") {
      if (op.carry && trace.length) {
        const last = trace.at(-1);
        last.comma = { amount: op.carry, gap: op.n };
      }
      total.push(...pad(op.n, dim));
      continue;
    }
    const reading = op.g.slice();
    if (options.long)
      for (let k = 1; k < reading.length; k++) {
        if (
          reading[k] === "ウ" &&
          (reading[k - 1].endsWith("ョ") || reading[k - 1] === "ヨ")
        )
          reading[k] = "オ";
      }
    const route = plan(reading, a, { ...options, aim: op.aim, bind: op.bind });
    const wish = op.rhythm ? intervals(reading, a) : [];
    const joined = [],
      nuclei = [];
    for (let k = 0; k < route.length; k++) {
      const { e, target, left, right } = route[k];
      let c = Array.from({ length: e.len }, (_, i) =>
        Array.from(a.read(e.t + i), (v) => v * op.level),
      );
      const entry = options.contact && op.bind && !op.spell
        ? approach(route, k, a, c, !!op.ties?.includes(k - 1), op.level)
        : undefined;
      const count = route[k].schedule ?? e.len;
      const local = (count + (target - count) * length) / tempo;
      const goal = wish[k] || local;
      const rows = Math.max(0.65 * local, Math.min(1.65 * local, goal));
      const countRows = Math.max(
        1,
        Math.round(
          !op.rhythm
            ? (count + (target - count) * length) / (op.rate * tempo)
            : (local + op.rhythm * (rows - local)) / op.rate,
        ),
      );
      const min = 12 / (op.rate * tempo);
      const n = !op.spell
        ? countRows
        : Math.max(
            countRows,
            Math.round(k === 0 || right === "#" ? min / 2 : min),
          );
      c = stretch(c, n);
      if (k) {
        const prev = route[k - 1].e;
        const consecutive =
          prev.t + prev.len === e.t &&
          prev.file === e.file &&
          prev.probe === e.probe;
        if (!consecutive) {
          const m = Math.min(joined.length, c.length, 3);
          const p = joined.length;
          const anchorA = joined[p - m],
            anchorB = c[m - 1];
          const A = prev.end.amp,
            B = e.start.amp;
          const d = Math.min(
            0.55,
            Math.max(-0.55, 0.5 * Math.log((A + 0.001) / (B + 0.001))),
          );
          for (let j = 0; j < m; j++) {
            const x = balance * d * smooth(1 - j / m);
            joined[p - 1 - j] = joined[p - 1 - j].map((y) => y * Math.exp(-x));
            c[j] = c[j].map((y) => y * Math.exp(x));
          }
          if (m > 1)
            for (let j = 1; j < m; j++) {
              const t = j / (2 * m - 1);
              joined[p - m + j] = lerp(
                joined[p - m + j],
                lerp(anchorA, anchorB, smooth(t)),
                (ease * j) / (m - 1),
              );
              c[m - 1 - j] = lerp(
                c[m - 1 - j],
                lerp(anchorB, anchorA, smooth(t)),
                (ease * j) / (m - 1),
              );
            }
        }
      }
      if (options.localRows) {
        // An observation has a local address within its current gesture.
        // A change in duration elsewhere must not advance this sequence.
        const offset = total.length + joined.length;
        localRows[offset] = e.edge + 1 + 10007 * k;
      }
      trace.push({
        ...(!k && op.goals ? { goals: op.goals } : {}),
        ...(op.ties?.includes(k)
          ? {
              tie: {
                rate: op.rate,
                ...(op.intents?.[k] ? { intent: op.intents[k] } : {}),
                ...(op.scope
                  ? { context: op.scope, before: k, after: reading.length - k }
                  : {}),
              },
            }
          : {}),
        ...(op.spell ? { spell: true } : {}),
        l: left,
        r: right,
        from: total.length + joined.length,
        n,
        prior: route[k].prior,
        unbound: route[k].unbound,
        src: e.t,
        n0: e.len,
        probe: e.probe,
        edge: e.edge,
        ...(entry ? { entry } : {}),
        donorNext: e.next,
        next: reading[k + 1] ?? "#",
        weak: e.ruk,
        level: op.level,
        lean: op.lean,
        toward: k === reading.length - 1 ? op.toward : undefined,
      });
      joined.push(...c);
      if ((!e.ruk || op.spell) && right !== "#")
        nuclei.push({
          v: a.phone(right)[1],
          anchor: joined.length,
          range: Math.max(1, Math.floor(n / 2)),
        });
    }
    if (options.shape) clarify(joined, a, nuclei, options.shape);
    if (op.spell) articulate(joined, a, nuclei);
    total.push(...joined);
  }
  total.push(...pad(5 * pads, dim));
  tie(total, trace, localRows, a, options);
  const curve = total.map((x, i) =>
    !i || i + 1 === total.length || x.every((v) => v === 0)
      ? x
      : lerp(x, lerp(total[i - 1], total[i + 1], 0.5), soft),
  );
  if (options.contact) {
    redistribute(curve, trace, a);
    anticipate(curve, trace, a);
  }
  for (let i = 0; i < trace.length; i++) {
    const e = trace[i];
    if (!e.goals) continue;
    let j = i;
    while (trace[j].r !== "#") j++;
    e.allocation = allocate(curve, e.from, trace[j].from + trace[j].n, e.goals);
  }
  return { curve, trace, localRows };
}
