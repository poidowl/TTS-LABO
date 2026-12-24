// Read-only PCM probe. 48 kHz mono, 10 ms hop, centered 30 ms Hann.
// As in concepts/live/bane_style.py on Astra-long-panel-07, omit DC and
// sum DFT bins 1..240 (through 8 kHz) into 24 equal-width power bands.
const hop = 480, size = 3 * hop;
const hann = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (size - 1)));
const coef = Float64Array.from({ length: 240 }, (_, k) => 2 * Math.cos(2 * Math.PI * (k + 1) / size));

function spectrum(audio, center) {
  // Goertzel recurrences in parallel for the required bins only.
  let a = new Float64Array(240), b = new Float64Array(240);
  for (let i = 0; i < size; i++) {
    const x = (audio[center + i - size / 2] ?? 0) * hann[i];
    for (let k = 0; k < 240; k++) b[k] = x + coef[k] * a[k] - b[k];
    const temp = a; a = b; b = temp;
  }
  const bands = new Float64Array(24);
  for (let k = 0; k < 240; k++)
    bands[Math.floor(k / 10)] += a[k] ** 2 + b[k] ** 2 - coef[k] * a[k] * b[k];
  return bands.map(Math.sqrt);
}

function normalize(v) {
  const level = Math.hypot(...v);
  for (let i = 0; i < v.length; i++) v[i] /= Math.max(level, 1e-10);
  return level;
}

// Participation ratio of the Gram matrix of 12 unit step directions.
// The 13-frame median level must reach 3% of the recording peak.
function dimension(steps, levels, start, floor) {
  if (levels.slice(start, start + 13).sort((a,b) => a-b)[6] < floor) return null;
  let trace = 0, sum = 0;
  for (let i = start; i < start + 12; i++) {
    for (let j = start; j <= i; j++) {
      let dot = 0;
      for (let k = 0; k < 24; k++) dot += steps[i][k] * steps[j][k];
      if (i === j) trace += dot;
      sum += (i === j ? 1 : 2) * dot ** 2;
    }
  }
  return trace ** 2 / Math.max(sum, 1e-10);
}

// One sample per 10 ms frame. Derivatives use 30 ms as the unit of time.
export function kinematics(dimensions) {
  return Array.from(dimensions, (d, t) => {
    const point = { d: Number.isFinite(d) ? d : null, v: null, a: null, j: null };
    if (point.d === null) return point;
    // Check every intervening frame, including those between stencil taps.
    for (let r = 1; r <= 6; r++) {
      const left = dimensions[t-r], right = dimensions[t+r];
      if (!Number.isFinite(left) || !Number.isFinite(right)) break;
      if (r === 3) {
        point.v = (right - left) / 2;
        point.a = right - 2*d + left;
      }
      if (r === 6) point.j = (right - 2*dimensions[t+3] + 2*dimensions[t-3] - left) / 2;
    }
    return point;
  });
}

export function witness(audio, events = [], { kinematics: includeKinematics = false } = {}) {
  const n = Math.floor(audio.length / hop);
  const bands = Array.from({ length: n + 1 }, (_, i) => spectrum(audio, i * hop));
  const levels = bands.map(normalize);
  const floor = Math.max(1e-10, 0.03 * Math.max(...levels));
  // Flux is the Euclidean distance between consecutive unit spectra.
  const steps = bands.slice(1).map((v, i) => v.map((x, k) => x - bands[i][k]));
  const hops = steps.map((v, i) => {
    const flux = normalize(v);
    return { flux: Math.min(levels[i], levels[i+1]) < floor ? null : flux, vane: null };
  });
  // The difference between centers j+6 and j+9 belongs at j+7.5,
  // the same time as the spectral step from frame j+7 to frame j+8.
  const d = Array.from({ length: n - 11 }, (_, j) => dimension(steps, levels, j, floor));
  for (let j = 0; j + 3 < d.length; j++) {
    if (d[j] !== null && d[j+3] !== null) hops[j+7].vane = Math.abs(d[j+3] - d[j]);
  }

  const boundaries = [];
  for (let i = 1; i < events.length; i++) {
    const left = events[i-1], right = events[i], at = right.lo;
    if (left.hi !== at || left.silent || right.silent || !(left.vowel || right.vowel)) continue;
    const peak = key => {
      const pair = [hops[at-1]?.[key], hops[at]?.[key]].filter(Number.isFinite);
      return pair.length ? Math.max(...pair) : null;
    };
    boundaries.push({ at, flux: peak("flux"), vane: peak("vane") });
  }
  const report = { hops, boundaries };
  if (includeKinematics) {
    // A window starting at j is centered at frame j+6. A zero Gram trace
    // means there was no direction to measure, even above the level floor.
    const aligned = levels.map((_, t) => d[t-6] > 0 ? d[t-6] : null);
    report.trajectory = kinematics(aligned);
  }
  return report;
}
