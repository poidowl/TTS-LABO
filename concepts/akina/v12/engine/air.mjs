// Render spectral targets to an FS01 score. Texture comes from a seeded
// stochastic process. No reference phases, raw sound or pitch tracking.
import { sharpen } from "./power.mjs";
import { buildFs01Bytes, FS01_RES_BIN_RANGES as bins } from "../../../../neon/fs01/fs01_codec.mjs";
export function stream(seed = 29) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state + 0.5) / 4294967296;
  };
}
const tau = 2 * Math.PI;
function bank(f) {
  const n = f.length,
    idx = [],
    frac = [],
    gain = Array(n).fill(0);
  let j = 0;
  for (let k = 1; k < 240; k++) {
    while (j + 1 < n - 1 && f[j + 1] < 50 * k) j++;
    const r = (50 * k - f[j]) / (f[j + 1] - f[j]);
    idx[k] = j;
    frac[k] = r;
    gain[j] += 1 - r;
    gain[j + 1] += r;
  }
  return (p) => {
    const y = p.map((x, b) => (x * x) / gain[b]);
    const z = new Float64Array(241);
    for (let k = 1; k < 240; k++)
      z[k] = (1 - frac[k]) * y[idx[k]] + frac[k] * y[idx[k] + 1];
    return z;
  };
}
function residual(z) {
  const levels = Array(12);
  for (let j = 0; j < 12; j++) {
    let q = 0;
    for (const k of bins[j]) q += z[k];
    levels[j] = Math.sqrt(q);
  }
  return levels;
}
export function emit(
  curve,
  centres,
  {
    seed = 1785,
    detail = 1,
    scale = 1,
    dispersion = 1,
    focus = 0,
    radius = 5,
    spread = 2,
    coherence = 0,
    budget = 1,
    ceiling = 186,
    air = 1,
    localRows,
    phaseReset,
  } = {},
) {
  let uniform = stream(seed);
  let inPhrase = false;
  const spectrum = bank(centres);
  const rows = [];
  for (let t = 0; t < curve.length; t++) {
    const r = curve[t];
    if (r.every((x) => x === 0)) {
      rows.push({ atoms: [], resLevels: Array(12).fill(0) });
      inPhrase = false;
      continue;
    }
    const start = localRows?.[t];
    if (start) {
      const key = (seed ^ Math.imul(start, 0x9e3779b9)) >>> 0;
      uniform = stream(key ^ (key >>> 16));
      inPhrase = true;
    } else if (!inPhrase) {
      uniform = stream(seed);
      // Leave the same initial random state as four rows of leading silence.
      for (let i = 0; i < 4 * (ceiling - 1); i++) uniform();
      inPhrase = true;
    }
    const z = sharpen(spectrum(r), focus, radius);
    const peaks = [];
    for (let k = 2; k <= ceiling; k++) {
      const u = -Math.log(uniform());
      const w =
        0.72 +
        0.28 * Math.min(1, k / 33) +
        0.23 * Math.exp(-Math.pow((k - 68) / 50, 2));
      peaks.push({ k, s: z[k] * Math.pow(u, dispersion) * w * w });
    }
    peaks.sort((a, b) => b.s - a.s);
    const atoms = [],
      occupied = new Set();
    if (detail > 0)
      for (const { k, s } of peaks) {
        if (atoms.length === 10 || s <= 1e-10) break;
        if (occupied.has(k)) continue;
        const h = spread;
        let power = 0;
        for (let l = -h; l <= h; l++) {
          if (k + l < 1) continue;
          const take = detail * (1 - Math.abs(l) / (h + 1));
          power += z[k + l] * take;
          z[k + l] *= 1 - take;
          occupied.add(k + l);
        }
        const f = 50 * (k + uniform() - 0.5);
        let phase = tau * uniform();
        if (coherence > 0 && rows.length > 0 && !start && !phaseReset?.[t]) {
          const last = rows
            .at(-1)
            .atoms.filter((a) => Math.abs(a.freqHz - f) < 60)
            .sort((a, b) => Math.abs(a.freqHz - f) - Math.abs(b.freqHz - f))[0];
          if (last)
            phase =
              last.phaseRad +
              tau * 0.005 * (last.freqHz + f) +
              (phase - Math.PI) * (1 - coherence);
        }
        atoms.push({
          freqHz: f,
          mag: Math.sqrt(2 * power) * scale * budget,
          phaseRad: phase,
        });
      }
    // An empty atom slot cannot move the draw sequence of the next row.
    for (let j = atoms.length; j < 10; j++) {
      uniform();
      uniform();
    }
    const resLevels = residual(z).map((x) => x * scale * air);
    rows.push({ atoms, resLevels });
  }
  return buildFs01Bytes(rows);
}
