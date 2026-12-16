// Each edge goes from inside a vowel (or closure) to inside the next.
// Look-ahead selects the outgoing motion, without a written pitch track.
import fs from "node:fs";
import assert from "node:assert/strict";
import { unpackFs01Level } from "../../../../neon/fs01/fs01_codec.mjs";
export function loadAtlas(base = "atlas") {
  const a = JSON.parse(fs.readFileSync(base + ".json"));
  const env = fs.readFileSync(base + ".env");
  return indexAtlas(a, env);
}
export function indexAtlas(a, env) {
  const dim = a.centres.length;
  assert(a.format === "whisper/0.5" && dim >= 32 && dim <= 128);
  if (a.tie?.bytes) {
    const off = a.tie.offset;
    const width = a.tie.V.length * a.tie.C.length * 23 * dim;
    assert(
      Number.isSafeInteger(off) &&
        off >= 0 &&
        a.tie.bytes === 2 * width &&
        off + a.tie.bytes === env.length,
      "Invalid trajectory bank",
    );
    a.tie.data = env.subarray(off);
    env = env.subarray(0, off);
  }
  const pool = [];
  if (a.compressed) {
    const stride = dim + 1;
    const tab = Float64Array.from({ length: 256 }, (_, i) =>
      unpackFs01Level(i),
    );
    let count = 0;
    for (const e of a.edges) {
      const off = e[4] * stride,
        m = e[12];
      assert(
        m >= 1 &&
          m <= e[5] &&
          e[4] === count &&
          off + m * stride <= env.length &&
          env[off] === 0 &&
          env[off + (m - 1) * stride] === e[5] - 1,
      );
      e[4] = pool.length;
      count += m;
      let left = off;
      for (let t = 0; t < e[5]; t++) {
        if (left + stride < off + m * stride && env[left + stride] <= t)
          left += stride;
        const right = left + stride < off + m * stride ? left + stride : left;
        const z =
          right === left ? 0 : (t - env[left]) / (env[right] - env[left]);
        const row = new Float32Array(dim);
        for (let b = 1; b <= dim; b++) {
          const u = tab[env[left + b]];
          row[b - 1] = u + z * (tab[env[right + b]] - u);
        }
        pool.push(row);
      }
    }
    assert(count * stride === env.length);
  }
  const phone = (g) => (g === "#" ? ["#", "#"] : a.phones[g]);
  const subset = new Map();
  const read = a.compressed
    ? (t) => pool[t]
    : (t) =>
        Float64Array.from(
          env.subarray(t * dim, t * dim + dim),
          unpackFs01Level,
        );
  function local(start, end) {
    const v = Array(dim).fill(0);
    for (let i = start; i < end; i++)
      read(i).forEach((x, j) => {
        v[j] += (x * x) / (end - start);
      });
    const amp = Math.sqrt(v.reduce((a, b) => a + b, 0));
    return { amp, dir: v.map((x) => Math.sqrt(x) / (amp + 0.000005)) };
  }
  // Measured closure and release from one unbroken trajectory. New pairs
  // are kept out of ordinary choices, including all legacy scores.
  const closures = new Map();
  let preceding;
  let ix = 0;
  for (const [
    prev,
    l,
    r,
    next,
    t,
    len,
    probe,
    luk,
    ruk,
    i,
    n,
    file,
  ] of a.edges) {
    assert(
      t >= 0 &&
        len > 0 &&
        t + len <= (a.compressed ? pool.length : env.length / dim),
    );
    const penalty = a.penalty?.[ix] ?? [0, 0];

    ix += 1;
    const e = {
      edge: ix - 1,
      penalty,

      prev,
      l,
      r,
      next,
      t,
      len,
      probe,
      luk,
      ruk,
      i,
      n,
      file,
    };
    if (
      preceding?.r === "ッ" &&
      l === "ッ" &&
      preceding.next === r &&
      preceding.t + preceding.len === t &&
      preceding.probe === probe &&
      preceding.file === file &&
      preceding.i + 1 === i
    ) {
      const contact = phone(preceding.l)[1] + r;
      if (!closures.has(contact)) closures.set(contact, []);
      closures.get(contact).push([preceding, e]);
    }
    preceding = e;
    if (probe === 4) continue;
    const key = r === "#" ? "/" + phone(l)[1] : r;
    if (!subset.has(key)) subset.set(key, []);
    subset.get(key).push(e);
  }
  return { ...a, phone, read, subset, local, closures };
}
const voiceless = new Set([
  "k",
  "s",
  "sh",
  "t",
  "ch",
  "ts",
  "h",
  "f",
  "p",
  "ky",
  "hy",
  "py",
]);
const dur = {
  k: 5,
  t: 4,
  g: 4,
  d: 4,
  n: 6,
  s: 8,
  sh: 9,
  j: 7,
  h: 7,
  b: 5,
  f: 7,
  m: 6,
  r: 4,
  ch: 7,
  y: 6,
  w: 5,
  z: 6,
  ts: 6,
  p: 5,
  "": 0,
  "#": 0,
};
const vd = { a: 6, i: 5, u: 4, e: 6, o: 6, N: 7, cl: 6, "#": 0 };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
function diff(a, b) {
  const d = Math.log((a.amp + 0.005) / (b.amp + 0.005));
  let dot = 0;
  for (let i = 0; i < a.dir.length; i++) dot += a.dir[i] * b.dir[i];
  return 0.85 * clamp(d * d, 0, 3) + 4.4 * (1 - dot);
}
export function plan(
  g,
  a,
  {
    bind = false,
    aim = 1,
    link = 1,
    prefer = 1,
    natural = true,
    center = 1,
    carrier = 0.85,
    tail = 1,
    match = 1,
    onset = 1,
    vc = 0,
    articulate = 0,
    source = 0,
    fricative = 0,
  } = {},
) {
  const { subset, phone, local } = a;
  const seq = ["#", "#", ...g, "#", "#"];
  const v = (g) => phone(g)[1],
    c = (g) => phone(g)[0];
  const weak = (i) =>
    ["i", "u"].includes(v(seq[i])) &&
    voiceless.has(c(seq[i])) &&
    voiceless.has(c(seq[i + 1]));
  const n = g.length;
  let layers = [];
  for (let j = 0; j <= n; j++) {
    const [prev, l, r, next] = seq.slice(j, j + 4);
    const pool = subset.get(r === "#" ? "/" + v(l) : r);
    assert(pool?.length, "no transition " + l + ">" + r);
    const L = weak(j + 1),
      R = weak(j + 2),
      init = l === "#",
      end = r === "#",
      last = next === "#" && !end;
    const lc = L ? 3 : vd[v(l)],
      rc = R ? 3 : vd[v(r)];
    const vowelPair = !c(r) && !init && v(r) !== "cl" && v(r) !== "N";
    const step = end
      ? 14
      : (init ? 3 : lc / 2) +
        (dur[c(r)] ?? 7) +
        (last ? 6 : rc / 2) +
        (vowelPair ? vc : 0);
    function cost(e) {
      const left = e.l,
        el = v(left);
      if (end && e.r !== "#") return 1e5;
      if (!end && (left === "#") !== init) return 1e4;
      let score =
        articulate *
        ((L || init ? 0 : e.penalty[0]) + (R || end ? 0 : e.penalty[1]));
      if (el !== v(l)) {
        score += source;
        if (el === "cl" || v(l) === "cl") score += 7;
        else
          score += ["t", "k", "d", "p", "b", "g", "s", "sh", "ch"].includes(
            c(r),
          )
            ? 1.75
            : 4.6;
      }
      if (!init && left !== l)
        score += match * (c(left) === c(l) ? 0.25 : 0.74);
      if (!init && L !== e.luk) score += 0.7;
      if (!end && R !== e.ruk) score += 1.2;
      if (!end) {
        const lastE = e.next === "#";
        if (last !== lastE) score += tail * (last ? 1.95 : 1.45);
        if (e.next !== next)
          score += aim * (c(e.next) === c(next) ? 0.22 : 0.65);
        if (v(e.next) !== v(next)) score += aim * 0.3;
      }
      if (!init && v(prev) !== v(e.prev)) score += 0.14;
      if (e.probe && natural) score += e.probe === 2 ? carrier * 0.7 : carrier;
      const fric = ["s", "sh", "h", "f", "hy"].includes(c(r));
      if (init && e.probe) score += fric ? fricative : 0;
      const drift = Math.log(Math.max(1, e.len) / step);
      score += center * 1.6 * drift * drift;
      if (e.len < 2) score += 2;
      score += 0.18 * Math.abs(e.i / e.n - j / n);
      if ((e.i === 1) !== (j === 1)) score += onset * 0.25;
      return score;
    }
    const cand = pool
      .map((e) => ({ e, score: cost(e) }))
      .sort((a, b) => a.score - b.score);
    let best = cand[0].score;
    if (best >= 1e4) throw Error("uncovered initial " + r);
    const layer = cand.filter((p) => p.score < best + 4.8).slice(0, 22);
    for (const t of layer) {
      const e = t.e;
      const m = Math.min(3, e.len);
      e.start ??= local(e.t, e.t + m);
      e.end ??= local(e.t + e.len - m, e.t + e.len);
      t.target = step;
      t.left = l;
      t.right = r;
      if (!j) {
        t.total = t.score;
        continue;
      }
      t.total = Infinity;
      for (const s of layers[j - 1]) {
        const same =
          s.e.t + s.e.len === e.t &&
          s.e.file === e.file &&
          s.e.probe === e.probe;
        const join = same ? -0.8 * prefer : link * diff(s.e.end, e.start);
        const value = t.score + s.total + join;
        if (value < t.total) {
          t.total = value;
          t.from = s;
        }
      }
    }
    layers.push(layer);
  }
  let a0 = layers.at(-1).reduce((x, y) => (y.total < x.total ? y : x));
  const out = [];
  while (a0) {
    const { from, ...info } = a0;
    out.unshift(info);
    a0 = from;
  }
  if (bind) bindClosures(out, a);
  return out;
}

// A written ッ constrains both motions. Do not replace an existing joint
// reading. If there is a choice, prefer a short seam on either side.
function bindClosures(route, atlas) {
  const sustained = (g) =>
    ["s", "sh", "h", "f", "hy"].includes(atlas.phone(g)[0]);
  for (let i = 1; i + 2 < route.length; i++) {
    const x = route[i],
      y = route[i + 1];
    if (x.right !== "ッ") continue;
    const key = atlas.phone(x.left)[1] + y.right;
    const pool = atlas.closures.get(key);
    if (!pool) {
      x.unbound = true;
      continue;
    }
    // A stop can be spliced inside an actual closure. Replacing a valid
    // release may import an unrelated tail. Repair a missing release or
    // the wrong kind of constriction (gap vs sustained frication).
    if (y.e.l === "ッ" && sustained(x.e.next) === sustained(y.right)) continue;
    const before = route[i - 1].e.end,
      after = route[i + 2].e.start;
    let best,
      score = Infinity;
    for (const pair of pool) {
      if (pair[1].next === "#" && route[i + 2].right !== "#") continue;
      const [u, v] = pair;
      for (const part of pair) {
        const k = Math.min(3, part.len);
        part.start ??= atlas.local(part.t, part.t + k);
        part.end ??= atlas.local(part.t + part.len - k, part.t + part.len);
      }
      const cost =
        diff(before, u.start) +
        diff(v.end, after) +
        Math.abs(Math.log(u.len / x.e.len)) +
        Math.abs(Math.log(v.len / y.e.len)) +
        (u.l !== x.left ? 0.7 : 0) +
        (v.next !== route[i + 2].right ? 1 : 0);
      if (cost < score) {
        best = pair;
        score = cost;
      }
    }
    if (!best) {
      x.unbound = true;
      continue;
    }
    for (let j = 0; j < 2; j++) {
      const unit = route[i + j];
      unit.prior = unit.e.edge;
      unit.schedule = unit.e.len;
      unit.e = best[j];
    }
  }
}
