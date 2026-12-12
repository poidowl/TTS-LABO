// Kana -> 5 ms articulatory controls -> 10 ms KOE1. No guide PCM.
import { tracksFromKana, f0Rule } from '../../../src/engines/hitofude.mjs';
import { buildVowelArea } from '../../../src/engines/kuda.mjs';
import { attnTransport } from '../../../src/engines/hikkoshi.mjs';
import { normalizeJapaneseToHiragana } from '../../../src/engines/haruko.mjs';
import {
  VOICED_HZ_GRID as V,
  AIR_HZ_GRID as A,
  FRAME_BYTES,
  HEADER_BYTES,
} from '../../koe/src/koe_codec.mjs';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const bell = (x) => Math.exp(-0.5 * x * x);
const db = (power) => 10 * Math.log10(Math.max(1e-12, power));
const q = (d) => {
  if (!Number.isFinite(d)) throw new Error('Non-finite band');
  return clamp(Math.round(2 * (95 + d)), 0, 255);
};
const defaults = {
  hz: 281,
  rate: 1.08,
  tract: 0.6,
  jet: 1,
  routing: 'overlay',
  onset: 1,
  breath: 1,
  pitch: [],
};
function options(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new TypeError('Expected controls');
  const o = { ...defaults, ...input };
  if (!['overlay', 'move', 'single'].includes(o.routing)) throw new Error('Invalid routing');
  for (const k of Object.keys(input))
    if (!Object.hasOwn(defaults, k)) throw new Error('Unknown control ' + k);
  for (const [key, [a, b]] of Object.entries({
    hz: [90, 440],
    rate: [0.75, 1.5],
    tract: [0, 1],
    jet: [0, 1],
    onset: [0, 1],
    breath: [0, 1],
  })) {
    if (!Number.isFinite(o[key]) || o[key] < a || o[key] > b) throw new RangeError(key);
  }
  if (
    !Array.isArray(o.pitch) ||
    o.pitch.length > 400 ||
    Array.from(o.pitch).some((x) => !Number.isFinite(x) || Math.abs(x) > 8)
  )
    throw new RangeError('pitch');
  return o;
}

// Frequency response of a lossy, one-branch approximation of KUDA's oral tube.
// Start at the lips with unit volume velocity and a small resistive load.
// Carry complex pressure and volume velocity up the tube, then remove broad gain.
function colour(vowel) {
  const tube = buildVowelArea(vowel);
  const response = V.map((f) => {
    const w = (2 * Math.PI * f) / 88200,
      loss = 0.007 + (0.005 * f) / 10800;
    const cr = Math.cos(w) * Math.cosh(loss),
      ci = Math.sin(w) * Math.sinh(loss);
    const sr = Math.cos(w) * Math.sinh(loss),
      si = Math.sin(w) * Math.cosh(loss);
    let p = 0.08,
      r = 0,
      u = 1,
      v = 0;
    for (let i = tube.length - 1; i >= 0; i--) {
      const a = tube[i];
      [p, r, u, v] = [
        cr * p - ci * r + (sr * u - si * v) / a,
        ci * p + cr * r + (si * u + sr * v) / a,
        cr * u - ci * v + a * (sr * p - si * r),
        ci * u + cr * v + a * (si * p + sr * r),
      ];
    }
    return -db(u * u + v * v);
  });
  const mean = response.reduce((a, b) => a + b) / V.length;
  return response.map((x) => clamp((x - mean) * 0.42, -4, 4));
}
const colours = Object.fromEntries(Array.from('aiueo', (v) => [v, colour(v)]));

// Astra Solo's additive spectral lobes, evaluated on moving Tsukinami targets.
function body(f, a, b, c, g) {
  const lobe = (centre, width, power) => (1 + ((f - centre) / width) ** 2) ** -power;
  return db(
    (370 / Math.max(370, f)) ** 6.5 +
      0.44 * g * lobe(a, 190, 4.3) +
      0.09 * lobe(b, 248, 3.8) +
      0.009 * lobe(c, 350, 3.5) +
      0.0006 * lobe(4520, 600, 3.3),
  );
}

// Pressure is a dimensionless proxy. The transport distributes a release
// over adjacent 5 ms bins. Suppress releases without a preceding closure.
function airScore(r, jet, routing) {
  // Short Tsukinami bursts on p/t/k are already releases. The single route
  // moves their budget rather than injecting a second, independent event.
  const stops = r.moras.filter((m) => /^[ptk]$/.test(m.c));
  const moved = new Map();
  const air = Array.from({ length: r.n }, () => new Float64Array(A.length));
  const releases = [];
  function inject(j, centre, strength, width) {
    if (j < 0 || j >= air.length) return;
    for (let k = 0; k < A.length; k++) {
      const f = A[k];
      air[j][k] += strength * bell(Math.log2(f / centre) / width) * Math.min(1, (f / 900) ** 4);
    }
  }
  for (const [a, b, f, g] of r.bands) {
    const first = Math.round(a * 200),
      end = Math.round(b * 200);
    const short = end - first <= 3;
    const owner =
      short && routing !== 'overlay'
        ? stops.find((m) => first >= Math.round(m.a * 200) && first < Math.round(m.b * 200))
        : null;
    if (owner) moved.set(owner, (end - first) * 1.5e-5 * (g / 4) ** 2);
    for (let i = first; i < end; i++) {
      const edge = Math.min(i - first + 0.5, end - i - 0.5);
      const w = short ? 1 : 1 - jet + jet * Math.sin((Math.min(1, edge / 3) * Math.PI) / 2) ** 2;
      inject(
        i,
        f,
        (owner ? 1 - jet : 1) * w * (g / 4) ** 2 * (short ? 1.5e-5 : 9e-6),
        short ? 0.68 : 0.46,
      );
    }
  }
  const weights = new Float64Array(4),
    phases = new Float64Array(4);
  attnTransport(4, 0.5, 0.095, weights, phases);
  let previous = null;
  for (const m of r.moras) {
    if (/^[ptkbdg]$/.test(m.c)) {
      const closure = m.b - m.a + (previous?.kind === 'Q' ? previous.e - previous.a : 0);
      const pressure = (1 - Math.exp(-closure / 0.035)) * (/[bdg]/.test(m.c) ? 0.55 : 1);
      const j = Math.round(m.b * 200) - 1;
      const f = /[pb]/.test(m.c) ? 1250 : /[td]/.test(m.c) ? 4100 : /[ie]/.test(m.v) ? 3000 : 1900;
      const power = jet * (moved.get(m) ?? 2.5e-5 * pressure ** 3);
      if (routing === 'single') {
        // Adapt the phase-distance rule from the jet-attention experiment
        // to time bins. This is a heuristic mapping, not a pressure solver.
        const desired = 0.76 - 0.34 * pressure;
        let z = 0;
        for (let k = 0; k < 4; k++) {
          const phase = Math.sqrt(phases[k]) * (0.86 + 0.14 * phases[k]);
          weights[k] = Math.exp(-((phase - desired) ** 2) / 0.095);
          z += weights[k];
        }
        for (let k = 0; k < 4; k++) weights[k] /= z;
      }
      for (let k = 0; k < weights.length; k++) inject(j + k, f, power * weights[k], 0.66);
      releases.push({ mora: m.t, startMs: j * 5, closureMs: Math.round(closure * 1000), power });
    }
    previous = m;
  }
  return { air, releases };
}

export function resolve(text, controls = {}) {
  const o = options(controls);
  if (typeof text !== 'string' || !text.trim() || text.length > 400)
    throw new RangeError('Expected a short kana reading');
  // Keep the existing phrase and vowel-length rules for kana.
  const raw = text.normalize('NFKC').trim().replace(/\s+/gu, ' ');
  const reading = /\p{Script=Han}/u.test(raw) ? normalizeJapaneseToHiragana(raw) : raw;
  if (!/^[ぁ-ゖァ-ヶー、。!?.,\s]+$/u.test(reading) || !/[ぁ-ゖァ-ヶ]/u.test(reading))
    throw new Error('Supply a kana reading for unsupported text');
  const r = tracksFromKana(reading, 0.06, 0.1, { rate: o.rate, pau: 0.22 });
  if (!r.moras.some((m) => m.kind === 'CV' || m.kind === 'N')) throw new Error('No speech');
  const speech = r.moras.filter((m) => m.kind !== 'pau');
  const offsets = new Map(speech.map((m, i) => [m, o.pitch[i] ?? 0]));
  if (o.pitch.length && o.pitch.length !== speech.length)
    throw new Error('One pitch offset per non-pause mora');
  const pitch = f0Rule(r.moras, r.n, { reg: o.hz, question: /[?]$/.test(reading), rng: 6 });
  const { air, releases } = airScore(r, o.jet, o.routing);
  const n = Math.ceil(r.n / 2),
    bytes = new Uint8Array(HEADER_BYTES + FRAME_BYTES * n);
  bytes.set([75, 79, 69, 49, 1, 0]);
  const dv = new DataView(bytes.buffer);
  dv.setUint32(6, 24000, true);
  dv.setUint32(10, r.n * 120, true);
  dv.setUint16(14, 240, true);
  const frames = [];
  let mi = 0,
    load = 0,
    lastColour = new Float64Array(V.length);
  for (let i = 0; i < n; i++) {
    const k = 2 * i,
      j = Math.min(r.n - 1, k + 1),
      t = j / 200,
      pos = HEADER_BYTES + FRAME_BYTES * i;
    while (mi < r.moras.length && t >= r.moras[mi].e) mi++;
    const m = r.moras[mi],
      active = m && t >= m.a && m.kind !== 'pau' && m.kind !== 'Q';
    const voiced = !!(active && r.voiced[j]);
    // Air expenditure follows voicing and consonants. Recover in pauses.
    load =
      !m || m.kind === 'pau'
        ? load * Math.exp(-0.01 / 0.075)
        : Math.min(1, load + (voiced ? 0.002 : 0.0026));
    const age = active ? t - m.b : -1;
    const polarity =
      active && /^(p|t|k|s|sh|ch|ts)$/.test(m.c) ? 1 : active && /^[bdgzj]$/.test(m.c) ? -1 : 0;
    const onset = age >= 0 ? polarity * 0.32 * o.onset * Math.max(0, 1 - age / 0.024) : 0;
    const offset = active ? offsets.get(m) : 0;
    const f0 = voiced
      ? clamp(pitch[j] * 2 ** ((onset + offset - 0.65 * load * o.breath) / 12), 55, 1100)
      : 0;
    if (!Number.isFinite(f0)) throw new Error('Invalid F0');
    dv.setUint16(pos, Math.round(f0 * 32), true);
    bytes[pos + 3] = voiced ? 32 : 0;
    bytes.fill(128, pos + 32, pos + 40);
    const nasal = active && (m.kind === 'N' || (age < 0 && /^[mn]$/.test(m.c)));
    const target = active ? colours[m.v] : null;
    const pressureDb = 2.4 * load * o.breath;
    for (let b = 0; b < V.length; b++) {
      const f = V[b];
      lastColour[b] += 0.38 * ((target?.[b] ?? 0) - lastColour[b]);
      if (!voiced) continue;
      const shape = body(f, r.F1[j], r.F2[j], r.F3[j], r.G1[j]);
      const gain = -20 + r.loud[j] + r.dl[j] - pressureDb;
      const velum = nasal ? -3.5 * bell((f - 1050) / 430) : 0;
      bytes[pos + 4 + b] = q(gain + shape + velum + lastColour[b] * o.tract);
    }
    let left = 0,
      right = 0;
    for (let b = 0; b < A.length; b++) {
      const x = air[k][b],
        y = air[j][b];
      left += x;
      right += y;
      bytes[pos + 40 + b] = q(db(0.5 * (x + y)) - pressureDb);
    }
    bytes[pos + 2] = Math.round(255 * clamp((left + 1e-12) / (left + right + 2e-12), 0.2, 0.8));
    frames.push({
      ms: 10 * i,
      mora: m && t >= m.a ? mi : null,
      f0: dv.getUint16(pos, true) / 32,
      airPower: (left + right) / 2,
      load,
      onset,
    });
  }
  return { bytes, trace: { reading, controls: o, moras: r.moras, releases, frames } };
}
