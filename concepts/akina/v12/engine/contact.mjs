// Optional experiments at two kinds of articulation boundary. Work only
// on the spectral trajectory, before any FS01 peak or phase is selected.
const norm = x => Math.hypot(...x);
const dot = (x, y) => x.reduce((s, v, j) => s + v * y[j], 0);
const sibilant = new Set(["s", "sh", "ts", "ch", "z", "j"]);
const stop = new Set(["k", "t", "p", "ch", "ts"]);
const aspiration = new Set([...sibilant, "f", "h", "hy"]);

// The best *timed* path can import the tail of an unrelated fricative
// through the left half of a closure. Borrow just the spectral direction
// of a compatible approach. Keep the duration and release of the path.
export function approach(route, i, atlas, rows, tied, level) {
  const { left, right, e } = route[i];
  if (right !== "ッ" || left === e.l || !route[i + 1]) return;
  const [c, v] = atlas.phone(left), [from, origin] = atlas.phone(e.l);
  const next = route[i + 1].right;
  if (v !== origin || aspiration.has(c) || !sibilant.has(from) ||
      !stop.has(atlas.phone(next)[0])) return;
  const pool = atlas.closures.get(v + next);
  if (!pool) return;
  const head = x => atlas.local(x.t, x.t + Math.min(3, x.len));
  const fraction = x => x.dir.reduce((p, z, j) =>
    p + (atlas.centres[j] > 4500 ? z * z : 0), 0);
  const start = head(e);
  // Only a strongly treble-dominated entrance. An unrestricted swap
  // also damaged perfectly ordinary closures after weak vowels.
  if (fraction(start) < 0.8) return;
  const target = atlas.targets?.[v];
  let best, cost = Infinity;
  for (const [x] of pool) {
    if (x.luk !== e.luk || aspiration.has(atlas.phone(x.l)[0])) continue;
    const p = head(x);
    if (p.amp <= 0 || fraction(p) >= fraction(start)) continue;
    const distance = Math.abs(Math.log(p.amp / start.amp))
      + (target ? 4 * (1 - dot(target, p.dir)) : 0);
    if (x.l === left) { best = x; break; }
    if (distance < cost) { best = x; cost = distance; }
  }
  if (!best) return;
  // With no exact donor, do not replace an entrance that is already
  // continuous with the preceding unit. Compare the unmatched RMS
  // (the part perpendicular to its last three rows) to that unit's RMS.
  const borrowed = best.l !== left;
  if (borrowed) {
    const prev = route[i - 1]?.e;
    if (!prev || tied || prev.r !== left) return;
    const tail = atlas.local(prev.t + Math.max(0, prev.len - 3), prev.t + prev.len);
    const cos = dot(tail.dir, start.dir);
    const mismatch = start.amp * Math.sqrt(Math.max(0, 1 - cos ** 2));
    if (!tail.amp || mismatch <= 2 * tail.amp || dot(tail.dir, head(best).dir) <= cos)
      return;
  }
  const reentry = tied && !c && !borrowed;
  for (let j = 0; j < rows.length; j++) {
    const pos = (best.len - 1) * j / Math.max(1, rows.length - 1);
    const l = Math.floor(pos), r = Math.ceil(pos);
    const a = atlas.read(best.t + l), b = atlas.read(best.t + r);
    const y = Array.from(a, (x, k) => x + (pos - l) * (b[k] - x));
    const amp = norm(y);
    if (!(amp > 0)) continue;
    const old = norm(rows[j]);
    // A vowel re-entering immediately before a stop can be much weaker.
    const size = reentry ? Math.min(old, amp * level) : old;
    rows[j] = y.map(x => x * (size / amp));
  }
  return { edge: best.edge, reentry, borrowed };
}

// Preview a borrowed closure from inside the preceding nasal. Keep the
// last closed row, the release and all timing decisions unchanged.
export function anticipate(curve, trace, atlas) {
  for (const [i, e] of trace.entries()) {
    if (!e.entry?.borrowed || e.tie || e.spell || e.n < 3 ||
        !["m", "n"].includes(atlas.phone(e.l)[0])) continue;
    const p = trace[i - 1];
    if (!p || p.tie || p.comma || p.spell || p.r !== e.l ||
        p.n < 3 || p.from + p.n !== e.from) continue;
    const last = e.from + e.n - 1;
    for (let t = e.from - 3; t < Math.min(last, e.from + 4); t++) {
      // Walk forward. The future row has not yet been edited.
      const next = curve[Math.min(last, t + 2)];
      curve[t] = curve[t].map((x, k) => Math.sqrt(0.75 * x * x + 0.25 * next[k] ** 2));
    }
    e.entry.leadRows = 2;
  }
}

// Share excess power in a single short low ridge across the release.
// This keeps the per-band sum of squares in the five affected input rows.
// It is not a claim of exact energy conservation after peak selection.
export function redistribute(curve, trace, atlas) {
  const low = atlas.centres.flatMap((f, i) => f >= 180 && f < 1200 ? [i] : []);
  const power = t => low.reduce((s, j) => s + curve[t][j] ** 2, 0);
  for (const [i, e] of trace.entries()) {
    if (e.tie || e.comma || e.l === "#" || e.r === "#" ||
        !sibilant.has(atlas.phone(e.l)[0]) ||
        !["n", "m"].includes(atlas.phone(e.r)[0])) continue;
    const prev = trace[i - 1];
    if (!prev || prev.r !== e.l || prev.from + prev.n !== e.from || prev.tie) continue;
    const first = Math.max(e.from - 2, prev.from + 2);
    const end = Math.min(e.from + 3, e.from + e.n - 2);
    for (let t = first; t < end; t++) {
      if (power(t) <= 3 * Math.max(power(t - 1), power(t + 1), 1e-12)) continue;
      for (const j of low) {
        const floor = (curve[t - 1][j] ** 2 + curve[t + 1][j] ** 2) / 2;
        const spill = 0.6 * Math.max(0, curve[t][j] ** 2 - floor);
        for (let d = -2; d <= 2; d++) {
          const row = curve[t + d];
          const w = d === 0 ? -1 : Math.abs(d) === 1 ? 0.35 : 0.15;
          row[j] = Math.sqrt(Math.max(0, row[j] ** 2 + w * spill));
        }
      }
      e.spreadRow = t;
      break;
    }
  }
}
