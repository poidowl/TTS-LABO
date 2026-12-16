// A destination is not a vowel waveform. It is the difference made by
// a later phone in the *current* vowel, at the same scheduled time.
// Only the level bytes of existing FS01 slots are editable here.
import { unpackFs01Level, FS01_RES_BIN_RANGES } from "../../../../neon/fs01/fs01_codec.mjs";

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
function destination(g, a) {
  if (!g || g === "#") return -1;
  const [c, v] = a.phone(g);
  if (v === "N" || v === "cl") return -2;
  const all = a.anticipation.targets;
  const j = all.findIndex(([k]) => k === g);
  if (j >= 0) return j;
  return c ? all.findIndex(([, cc]) => c === cc) : -2;
}
const weights = Array.from({ length: 256 }, (_, q) => unpackFs01Level(q) ** 2);
const db = 40 / Math.LN10;
export function changeRow(buf, r, a, delta) {
  const at = 16 + 52 * r;
  const items = [];
  // Same knots as the stored power analysis.
  const knots = a.centres;
  function atHz(f) {
    let lo = 0;
    for (; lo < knots.length - 2 && knots[lo + 1] < f; lo++) {}
    const t = clamp((f - knots[lo]) / (knots[lo + 1] - knots[lo]), 0, 1);
    return delta[lo] * (1 - t) + delta[lo + 1] * t;
  }
  function add(p, w, d) {
    const q = buf[p];
    if (q) items.push({ p, q, w, d, energy: w * weights[q] });
  }
  for (let i = at; i < at + 40; i += 4) {
    const f = (buf[i] + 256 * buf[i + 1]) / 4;
    if (f) add(i + 2, 0.5, atHz(f));
  }
  for (let j = 0; j < 12; j++) {
    const band = FS01_RES_BIN_RANGES[j];
    let avg = 0;
    for (const k of band) avg += Math.exp(2 * atHz(k * 50));
    add(at + 40 + j, 0.85 ** 2, 0.5 * Math.log(avg / band.length));
  }
  if (items.length < 2) return false;
  const power = items.reduce((s, x) => s + x.energy, 0);
  const next = items.reduce((s, x) => s + x.energy * Math.exp(2 * x.d), 0);
  const normal = 0.5 * Math.log(power / next);
  // Preserve power in the unquantized score. Round to the closest code,
  // then adjust a rounding decision if the next code bounds the target.
  let gap = -power;
  for (const x of items) {
    x.z = clamp(x.q + db * (x.d + normal), 1, 255);
    x.out = Math.round(x.z);
    gap += x.w * weights[x.out];
  }
  for (
    let step = 0;
    step < items.length && Math.abs(gap) > 0.002 * power;
    step++
  ) {
    let best,
      off = 0,
      error = Math.abs(gap);
    for (const x of items) {
      const z = x.out - Math.sign(gap);
      if (z < 1 || z > 255 || Math.abs(x.z - z) >= 1 || x.locked) continue;
      const diff = x.w * (weights[z] - weights[x.out]);
      if (Math.abs(gap + diff) < error) {
        best = x;
        off = diff;
        error = Math.abs(gap + diff);
      }
    }
    if (!best) break;
    best.out -= Math.sign(gap);
    best.locked = true;
    gap += off;
  }
  let changed = false;
  for (const x of items) {
    if (x.q !== x.out) changed = true;
    buf[x.p] = x.out;
  }
  return changed;
}

export function point(koe, trace, a, { direction = 1 } = {}) {
  const model = a.anticipation;
  for (let k = 0; k < trace.length; k++) {
    const e = trace[k];
    const stop = !!e.toward;
    const gain = stop ? e.toward.amount : e.lean;
    if (stop && gain && e.weak)
      throw Error("語尾母音が短いためTOWARDを適用できません");
    if ((!gain && !stop) || e.r === "#" || e.weak || !direction) continue;
    if (!model) throw Error("先回り表の入ったプロファイルが必要です");
    const v = model.v.indexOf(a.phone(e.r)[1]);
    const to = destination(stop ? e.toward.g : e.next, a);
    const from = destination(e.donorNext, a);
    if (v < 0 || to < 0 || (!stop && (from < 0 || to === from))) {
      if (stop) throw Error("この組み合わせにはTOWARDを使えません");
      continue;
    }
    if (!gain) continue;
    const [until, since] = model.steps[e.edge];
    const end = e.from + e.n;
    const diff = model.delta[v];
    const touched = [];
    function update(row, lag, elapsed, src, depth) {
      if (lag < 18 || lag > 83 || elapsed < 10) return;
      const t = clamp((80 - lag) / 10, 0, 7);
      const j = Math.floor(t),
        h = Math.min(j + 1, 7),
        f = t - j;
      const scale = (gain * depth * direction) / model.units;
      const delta = diff[to][j].map((x, u) => {
        const one = x - (src < 0 ? 0 : diff[src][j][u]);
        const two = diff[to][h][u] - (src < 0 ? 0 : diff[src][h][u]);
        return clamp((one + f * (two - one)) * scale, -0.81, 0.81);
      });
      if (changeRow(koe, row, a, delta)) touched.push(row);
    }
    // The next edge already moves toward the intended phone. Never touch
    // it for normal LEAN. The last incoming row includes some crossfade.
    for (let i = Math.max(e.from, end - 7); i < end; i++) {
      const offset = ((end - 1 - i) * 10 * e.n0) / e.n;
      const depth = stop ? 0.84 : i === end - 1 ? 0.54 : 0.84;
      update(i, until + offset, since - offset, from, depth);
    }
    if (stop) {
      // For a withheld phone the final edge releases this same vowel.
      // Anchor the release to its own stored time grid.
      const tail = trace[k + 1];
      if (!tail || tail.r !== "#" || tail.l !== e.r)
        throw Error("TOWARDは句の末尾だけです");
      const [last, duration] = model.steps[tail.edge];
      for (let j = 0; j < tail.n; j++) {
        const offset = ((tail.n - 1 - j) * 10 * tail.n0) / tail.n;
        update(tail.from + j, last + offset, duration - offset, -1, 0.84);
      }
      if (!touched.length && e.toward.amount > 0 && e.level > 0)
        throw Error("この読みと速さでは動かせる母音区間がありません");
    }
    if (touched.length) e.edited = touched;
  }
  return koe;
}
