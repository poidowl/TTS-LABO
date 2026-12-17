// A written ~ replaces the two independent edges by one gesture.
// Operates on power envelopes before the FS01 writer, never on PCM.
import { unpackFs01Level as unpack } from "../../../../neon/fs01/fs01_codec.mjs";
const bound = (x, min, max) => Math.min(max, Math.max(min, x));
const mix = (a, b, x) => a.map((y, i) => y + x * (b[i] - y));
const ease = (x) => x * x * (3 - 2 * x);
function read(p, t) {
  const u = bound(t, 0, p.length - 1),
    i = Math.floor(u);
  return mix(p[i], p[Math.ceil(u)], u - i);
}
// The two teaching contexts have (left, right) lengths (2,3) and (5,5)
// in moras. Project the surrounding phrase onto that line, with no
// extrapolation. A writer may instead name one measured endpoint.
function context(p) {
  if (!p.context || p.context === "SHORT") return 0;
  if (p.context === "LONG") return 1;
  return bound(((p.before - 2) * 3 + (p.after - 3) * 2) / 13, 0, 1);
}
function measured(m, v, g, w, dim) {
  const offset = (v * m.C.length + g) * 23 * dim;
  const mem = m.data;
  const readAt = (j) => {
    const a = unpack(mem[offset + j]);
    if (w === 0) return a;
    const b = unpack(mem[m.bytes / 2 + offset + j]);
    return w === 1 ? b : a + w * (b - a);
  };
  return Array.from({ length: 23 }, (_, t) =>
    Array.from({ length: dim }, (_, k) => readAt(dim * t + k)),
  );
}
// Mean time of spectral movement, expressed as a fraction of this gesture.
// Each step is a Euclidean displacement in the same 52 amplitude coordinates.
function timing(rows) {
  let mass = 0, moment = 0;
  for (let i = 1; i < rows.length; i++) {
    const d = Math.hypot(...rows[i].map((x, j) => x - rows[i-1][j]));
    mass += d;
    moment += d * (i - 0.5);
  }
  return mass ? moment / mass / (rows.length - 1) : null;
}

// Ask for earlier or later movement. Choose the mildest equally good solution.
// Map [0,1] monotonically onto itself with slope in [0.25, 1.75].
function realize(rows, intent) {
  const before = timing(rows);
  const sign = intent.goal === "REACH" ? 1 : -1;
  const target = before === null ? null :
    bound(before - sign * 0.15 * intent.amount, 0, 1);
  let best = rows, achieved = before, warp = 0;
  if (before !== null && intent.amount > 0) {
    const last = rows.length - 1;
    for (let i = 1; i <= 24; i++) {
      const w = sign * i / 32;
      const trial = rows.map((row, t) => t === 0 || t === last
        ? row : read(rows, t + w * t * (1 - t / last)));
      const at = timing(trial);
      if (at !== null && Math.abs(at - target) < Math.abs(achieved - target)) {
        best = trial;
        achieved = at;
        warp = w;
      }
    }
  }
  Object.assign(intent, { before, target, achieved, warp });
  return best;
}

// One continuous reading path. Replace exactly one vowel-to-vowel gesture.
export function tie(rows, trace, local, a, opt) {
  for (let i = trace.length - 1; i >= 0; i--) {
    const e = trace[i],
      p = e.tie;
    if (!p) continue;
    const m = a.tie;
    if (!m) throw Error("~の発声表がありません");
    const v = a.phone(e.l)[1],
      k = m.V.indexOf(v),
      g = m.C.indexOf(e.r);
    if (k < 0 || g < 0) throw Error("未対応のつなぎ " + e.l + "~" + e.r);
    const rate = p.rate * (opt.tempo ?? 1);
    const start = e.from,
      was = e.n;
    // Allocate the pre-pause release, the joining period and the articulated
    // onset. Both nuclei use the same positions as the unbroken reading.
    const left = Math.round(8 / rate);
    const right = bound(
      Math.round(was - 3.5 / rate),
      Math.max(2, Math.round((m.on[g] * 0.35) / rate)),
      Math.round(20 / rate),
    );
    const span = Math.round((7 * 256) / 240 / rate);
    const n = left + span + right;
    const src = rows.slice(start, start + was);
    const orig = Array.from({ length: n }, (_, t) =>
      read(src, ((t + 0.5) * was) / n - 0.5),
    );
    const weight = context(p);
    if (p.context) p.weight = weight;
    const curve = measured(m, k, g, weight, a.centres.length);
    const mode = opt.bridgeMode ?? "both";
    const lift = 0.7;
    const gesture = orig.map((row, t) => {
      if (mode === "trim" || t === 0 || t === n - 1) return row;
      const at = t + 0.5;
      const u =
        at < left
          ? (7 * at) / left
          : at < left + span
            ? 7 + (7 * (at - left)) / span
            : 14 + (8 * (at - left - span)) / right;
      const to = read(curve, u).map((x) => x * e.level);
      const fade = ease(
        bound(Math.min(at, n - at) / Math.max(2, 3.5 / rate), 0, 1),
      );
      return mix(row, to, fade * lift);
    });
    rows.splice(start, was, ...(p.intent ? realize(gesture, p.intent) : gesture));
    if (opt.localRows) {
      const signs = Array(n);
      signs[0] = local[start];
      local.length = Math.max(local.length, start + was);
      local.splice(start, was, ...signs);
    }
    for (let j = i + 1; j < trace.length; j++) trace[j].from += n - was;
    e.n = n;
    Object.assign(p, {
      vowel: v,
      next: e.r,
      left,
      span,
      right,
      originalRows: was,
    });
  }
}
