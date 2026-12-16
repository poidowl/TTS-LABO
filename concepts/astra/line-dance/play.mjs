// Line Dance · one 48 kHz player. No preset, text, speaker label or auxiliary track.
import {
  parseKoeBytes,
  computeMinimumPhaseGrid,
  HEADER_BYTES,
  FRAME_BYTES,
  VOICED_HZ_GRID as V,
  AIR_HZ_GRID as A,
} from "../../koe/src/koe_codec.mjs";

export const SR = 48000,
  HOP = 480;
const TAU = Math.PI * 2;
const H = 64;
export const C = [680, 860, 1080, 1340, 1650, 2020, 2450, 2950, 3520, 4180, 4950, 5950, 7350, 9200];
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const amp = (db) => (db <= -95 ? 0 : 10 ** (db / 20));
const lerp = (a, b, t) => a + (b - a) * t;
export const wrap = (p) => p - TAU * Math.floor(p / TAU + 0.5);
export function at(grid, values, f) {
  let j = 1;
  while (j < grid.length - 1 && grid[j] < f) j++;
  const t = clamp(Math.log(f / grid[j - 1]) / Math.log(grid[j] / grid[j - 1]), 0, 1);
  return lerp(values[j - 1], values[j], t);
}
export function minimumPhase(row, sr) {
  const mp = computeMinimumPhaseGrid(row.voicedDb, sr);
  return Array.from({ length: 8 }, (_, i) => {
    const k = Math.min(mp.length - 1, ((i + 1) * row.f0 * 2 * (mp.length - 1)) / sr);
    return lerp(mp[Math.floor(k)], mp[Math.ceil(k)], k % 1);
  });
}
export function read(bytes) {
  if (!(bytes instanceof Uint8Array || bytes instanceof ArrayBuffer)) throw Error("Expected KOE1 bytes");
  if (bytes.byteLength > HEADER_BYTES + FRAME_BYTES * 60000) throw Error("Maximum 10 minutes per score");
  const p = parseKoeBytes(bytes);
  if (
    !p.nFrames ||
    (p.byteLength - HEADER_BYTES) % FRAME_BYTES ||
    p.hop * 100 !== p.sr ||
    p.totalSamples !== p.hop * p.nFrames
  )
    throw Error("Expected complete 10 ms KOE1 rows with matching length");
  return p;
}
// Map each fine aspiration channel to its nearest coarse air bin, in ERB.
export const group = C.map((f) =>
  A.reduce(
    (i, a, j) =>
      Math.abs(Math.log((a + 229) / (f + 229))) < Math.abs(Math.log((A[i] + 229) / (f + 229))) ? j : i,
    0,
  ),
);
function rng(seed) {
  let s = seed;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 2147483648 - 1;
  };
}
// Complex double pole, unit white-drive RMS. Cf. Neon V11.
function bank(grid, width, min) {
  const n = grid.length,
    norm = new Float64Array(n),
    cr = norm.slice(),
    si = norm.slice();
  const zr = norm.slice(),
    zi = norm.slice(),
    wr = norm.slice(),
    wi = norm.slice();
  for (let i = 0; i < n; i++) {
    const w = (TAU * grid[i]) / SR;
    const r = Math.exp((-TAU * Math.max(min, width * 24.7 * (1 + 0.00437 * grid[i]))) / SR);
    cr[i] = r * Math.cos(w);
    si[i] = r * Math.sin(w);
    norm[i] = Math.sqrt((2 * (1 - r * r) ** 3) / (1 + r * r));
  }
  return (x, g0, g1, t) => {
    let y = 0;
    for (let i = 0; i < n; i++) {
      const first = cr[i] * zr[i] - si[i] * zi[i] + norm[i] * x;
      zi[i] = si[i] * zr[i] + cr[i] * zi[i];
      zr[i] = first;
      const second = cr[i] * wr[i] - si[i] * wi[i] + first;
      wi[i] = si[i] * wr[i] + cr[i] * wi[i] + zi[i];
      wr[i] = second;
      y += (i % 2 ? -1 : 1) * lerp(g0[i], g1[i], t) * second;
    }
    return y;
  };
}

// Wide friction filters. Unit RMS for unit white input.
function frictionBank() {
  const list = A.map((f) => Math.sin((TAU * Math.max(80, f)) / SR) / 4.4);
  const b = list.map((x) => x / (1 + x)),
    a1 = A.map((f, i) => (-2 * Math.cos((TAU * Math.max(80, f)) / SR)) / (1 + list[i]));
  const a2 = list.map((x) => (1 - x) / (1 + x)),
    norm = b.map((x) => Math.sqrt(x));
  const y1 = new Float64Array(A.length),
    y2 = y1.slice();
  let x1 = 0,
    x2 = 0;
  return (x, g0, g1, t) => {
    let y = 0;
    for (let i = 0; i < A.length; i++) {
      const z = norm[i] * (x - x2) - a1[i] * y1[i] - a2[i] * y2[i];
      y2[i] = y1[i];
      y1[i] = z;
      y += lerp(g0[i], g1[i], t) * z;
    }
    x2 = x1;
    x1 = x;
    return y;
  };
}
// Share mid-band aspiration over finer channels using the voiced envelope.
// With zero air the harmonic envelope alone cannot create a breathy source.
function aperture(row) {
  if (row.f0 <= 60) return null;
  const a = row.airBinDb.map(amp),
    c = new Float64Array(C.length);
  const energy = new Float64Array(A.length);
  for (let i = 0; i < C.length; i++) {
    c[i] = amp(at(V, row.voicedDb, C[i]));
    energy[group[i]] += c[i] * c[i];
  }
  let air = 0,
    voice = 0;
  for (let i = 3; i <= 7; i++) {
    air += a[i] * a[i];
    voice += energy[i];
  }
  // More aperiodic energy filling the troughs calls for less harmonic spread.
  const ratio = Math.sqrt(air / (voice + 1e-20));
  const width = 1 / (1 + (ratio / 0.065) ** 4);
  for (let i = 0; i < c.length; i++) {
    const k = group[i];
    c[i] = energy[k] ? c[i] * a[k] * Math.sqrt((1 - width) / energy[k]) : 0;
  }
  for (let k = 0; k < a.length; k++) if (energy[k]) a[k] *= Math.sqrt(width);
  return { a, c, width };
}
function prepare(row, sr, profile) {
  const on = row.f0 > 60,
    f = on ? row.f0 : 0;
  const h = new Float64Array(H + 1),
    p = new Float64Array(9);
  const { a, c } = profile ?? { a: row.airBinDb.map(amp), c: new Float64Array(C.length) };
  if (on) {
    const mp = minimumPhase(row, sr);
    for (let i = 1; i <= 8; i++) p[i] = wrap(row.lowPhase[i - 1] + mp[i - 1]);
    for (let i = 1; i <= H && f * i <= 10800; i++) h[i] = amp(at(V, row.voicedDb, i * f));
  }
  return { on, f, h, p, a, c, shim: row.shimmer };
}

export function play(bytes) {
  const { frames, sr, nFrames } = read(bytes);
  const out = new Float32Array(nFrames * HOP);
  const free = frictionBank(),
    narrow = bank(A, 1.02, 65),
    breath = bank(C, 0.78, 55);
  // Consonants share the aperture of adjacent vowels, limited by pauses.
  // Crossfade with a lookahead of up to 15 rows for unvoiced intervals.
  const profiles = frames.map(aperture);
  const widths = profiles.map((p) => p?.width ?? null);
  let anchor = -1;
  for (let i = 0; i < widths.length; i++) {
    if (widths[i] !== null) {
      anchor = i;
      continue;
    }
    const start = i;
    while (i + 1 < widths.length && widths[i + 1] === null) i++;
    const next = i + 1;
    for (let j = start; j <= i; j++) {
      const left = anchor >= 0 ? Math.max(0, 16 - (j - anchor)) : 0;
      const right = next < nFrames ? Math.max(0, 16 - (next - j)) : 0;
      widths[j] =
        left + right > 0
          ? ((widths[anchor] ?? 0) * left + (widths[next] ?? 0) * right) / (left + right)
          : 1;
    }
  }
  const white = rng(0x51a7c319),
    flow = rng(0x82ad39ce),
    cycle = rng(0x931a9b02);
  const dPhase = new Float64Array(9),
    disp = new Float64Array(H + 1);
  const rate = disp.slice(),
    angle = disp.slice();
  for (let h = 1; h <= H; h++) {
    disp[h] = (h * 2.399963229728653 + h * h * 0.41887902) % TAU;
    rate[h] = (TAU * 42 * (0.7 + (0.6 * ((h * 7919) % 97)) / 97)) / SR;
    angle[h] = TAU * ((h * 1.61803398875) % 1);
  }
  let phase = 0,
    gate = 0,
    jit = 0,
    trem = 0,
    lp = 0,
    last = 0,
    dc = 0,
    pk = 0,
    sq = 0;
  const lo = 1 - Math.exp((-TAU * 11500) / SR),
    hi = 1 - Math.exp((-TAU * 13800) / SR);
  let a = prepare(frames[0], sr, profiles[0]);
  for (let i = 0; i < nFrames; i++) {
    const b = i + 1 < nFrames ? prepare(frames[i + 1], sr, profiles[i + 1]) : a;
    const f1 = a.f || b.f,
      f2 = b.f || a.f;
    const max = Math.min(H, Math.floor(10800 / (Math.min(f1, f2) || 200)));
    const w0 = widths[i],
      w1 = widths[i + 1] ?? w0;
    const base = a.on ? a.p : b.p;
    for (let j = 1; j <= 8; j++) dPhase[j] = a.on && b.on ? wrap(b.p[j] - a.p[j]) : 0;
    const coeff = 1 - Math.exp(-1 / (SR * (a.on ? lerp(0.005, 0.0034, w0) : lerp(0.015, 0.0098, w0))));
    for (let s = 0; s < HOP; s++) {
      const t = s / HOP,
        n = i * HOP + s;
      const f = lerp(f1, f2, t);
      const w = lerp(w0, w1, t);
      const shim = lerp(a.shim, b.shim, t);
      gate += coeff * (Number(a.on) - gate);
      const vib =
        1 +
        lerp(0.002 * Math.sin((TAU * 4.9 * (n + 1)) / SR), 0.0018 * Math.sin((TAU * 5.2 * n) / SR), w);
      phase += (TAU * f * vib * (1 + jit)) / SR;
      if (phase >= TAU) {
        phase -= TAU;
        jit = 0.4 * jit + 0.6 * cycle() * 0.012 * shim;
        trem = 0.36 * trem + 0.64 * cycle() * 0.25 * shim;
      }
      let v = 0;
      if (f > 0 && gate > 1e-5) {
        for (let h = 1; h <= max; h++) {
          const g = lerp(a.h[h], b.h[h], t);
          if (g <= 1e-8 || h * f >= 21500) continue;
          let p = h * phase + (h <= 8 ? base[h] + t * dPhase[h] : disp[h]);
          if (h * f > 2300)
            p += w * 1.85 * clamp((h * f - 2300) / 2200, 0, 1) * Math.sin(n * rate[h] + angle[h]);
          v += g * Math.cos(p);
        }
      }
      const open = (0.5 - 0.5 * Math.cos(phase)) ** 2;
      const aspiration = breath(flow() * Math.sqrt(3) * gate * (0.14 + 1.45 * open), a.c, b.c, t);
      const airDrive = white() * Math.sqrt(3);
      const friction = lerp(narrow(airDrive, a.a, b.a, t), free(airDrive, a.a, b.a, t), w);
      const y = v * gate * (1 + trem) + aspiration + friction;
      lp += lerp(hi, lo, w) * (y - lp);
      dc = lp - last + 0.996 * dc;
      last = lp;
      out[n] = dc;
      pk = Math.max(pk, Math.abs(dc));
      sq += dc * dc;
    }
    a = b;
  }
  const gain = Math.min(0.15 / Math.max(1e-8, Math.sqrt(sq / out.length)), 0.87 / Math.max(1e-8, pk));
  for (let i = 0; i < out.length; i++) out[i] *= gain;
  return { samples: out, sr: SR, sampleRate: SR, gain };
}
