// Exact inverse image on the continuous box, relaxed over event histories.
// A witness is a possible control tuple, not necessarily a reachable history.
// Units precede focus, duration quantisation and acoustic conversions.
import { drives, fresh, decision } from "./mind.mjs";

const eps = 1e-10;
const clip = (x, a, b) => Math.min(b, Math.max(a, x));

export function reach(request, { speak = true, ending = false, delivery = false } = {}) {
  const { height: h, level: g, slope: s, bow: b, length: d, repair: r = 0 } = request;
  const reasons = [];
  function range(x, a, b, cause) {
    if (!Number.isFinite(x)) throw Error("Finite, normalised contrasts required");
    if (x < a - eps || x > b + eps) reasons.push(cause);
  }
  for (const [v, k] of [
    [h, "height"],
    [g, "level"],
    [s, "slope"],
    [b, "bow"],
  ])
    range(v, -1, 1, k + "_range");
  range(r, 0, 1, "repair_range");
  if (d !== undefined) range(d, -1, 1, "length_range");
  if (!ending && s < -eps) reasons.push("falling");
  const cap = speak ? 0.5 : 1;
  if (!delivery) {
    if (h < -cap - eps) reasons.push("needs_rest");
    if (g > h + eps) reasons.push("level_above_height");
    if (h - g > 1 + eps) reasons.push("reduction_range");
  }
  if (reasons.length) return { possible: false, reasons };
  // gap = repeat * (1-load). Find the range of repeat FIRST. Checking
  // length in its original units avoids division by a near-zero 1-slope.
  const gap = clip(h - g, 0, 1);
  const lo = delivery ? 0 : clip(-h, 0, cap);
  const hi = delivery ? 0 : clip(Math.min(1 - h, 1 - gap), lo, cap);
  const min = delivery || lo === 1 ? 0 : clip(gap / (1 - lo), 0, 1);
  const max = delivery || hi === 1 ? 1 : clip(gap / (1 - hi), min, 1);
  let repeat = min,
    seek = ending ? 0 : clip(s, 0, 1);
  if (d !== undefined) {
    if (ending) {
      range(d, -max, 1, "length_vs_level");
      repeat = clip(-d, min, max);
      seek = (d + repeat) / (1 + repeat);
    } else {
      range(d, 2 * seek - 1, seek, "length_vs_slope");
      range(d, seek - max * (1 - seek), seek - min * (1 - seek), "length_vs_level");
      if (seek < 1) repeat = clip((seek - d) / (1 - seek), min, max);
    }
  }
  if (reasons.length) return { possible: false, reasons };
  const load = delivery || repeat === 0 ? lo : clip(1 - gap / repeat, lo, hi);
  const state = {
    ...fresh(),
    text: "あ",
    last: "あ",
    stage: "ready",
    want: 1,
    contact: 1,
    arousal: delivery ? 0 : clip(h + load, 0, 1),
    load,
    echo: repeat,
    doubt: clip(seek, 0, 1),
    repair: clip(r, 0, 1),
    valence: clip(b, -1, 1),
    endings: ending ? { 0: clip(s, -1, 1) } : {},
    delivery: delivery ? { 0: { height: clip(h, -1, 1), level: clip(g, -1, 1) } } : {},
  };
  const u = drives(state);
  const actual = {
    height: state.delivery[0]?.height ?? u.height,
    level: state.delivery[0]?.level ?? u.level,
    slope: state.endings[0] ?? u.slope,
    bow: u.bow,
    length: u.length,
    repair: u.repair,
  };
  for (const k of Object.keys(actual))
    if (request[k] !== undefined && Math.abs(actual[k] - request[k]) > 6 * eps)
      throw Error("Inconsistent reach proof for " + k);
  if (speak && decision(state) !== "speak") throw Error("Unvoiced witness");
  return { possible: true, reasons, state, actual };
}

// Exact nearest point at equal cost per normalised axis when length is
// unobserved. Report all offsets; this distance has no perceptual meaning.
export function nearest(q) {
  const { height: h, level: g, slope, bow } = q;
  const check = reach({ height: h, level: g, slope, bow });
  let best = { height: h, level: g },
    error = 0;
  if (h < -0.5 || h > 1 || g < -1 || g > h || h - g > 1) {
    const corners = [
      [-0.5, -1],
      [0, -1],
      [1, 0],
      [1, 1],
      [-0.5, -0.5],
    ];
    error = Infinity;
    for (const [i, [a, b]] of corners.entries()) {
      const [u, v] = corners[(i + 1) % corners.length],
        x = u - a,
        y = v - b;
      const t = clip(((h - a) * x + (g - b) * y) / (x * x + y * y), 0, 1);
      const height = a + t * x,
        level = b + t * y;
      const d = (height - h) ** 2 + (level - g) ** 2;
      if (d < error) {
        best = { height, level };
        error = d;
      }
    }
  }
  const fit = { ...best, slope: clip(slope, 0, 1), bow: clip(bow, -1, 1) };
  const witness = reach(fit);
  if (!witness.possible) throw Error("Bad projection");
  return {
    reasons: check.reasons,
    fit,
    witness: witness.state,
    squared: error + (fit.slope - slope) ** 2 + (fit.bow - bow) ** 2,
  };
}
