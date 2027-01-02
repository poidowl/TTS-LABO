/**
 * test/e2e/dm02_e2e_tier2.test.mjs
 *
 * Tier 2 — Boundary Value Analysis, Corner, Negative & Robustness E2E Suite (60 tests, 9 areas).
 * 100% opaque-box: exercises only public exports of dm02_body_codec.mjs, demon_dm02_resolver.mjs,
 * src/air_caress.mjs, and tools/repo_guard.mjs. Zero private internals. Zero audio/weight assets.
 */

import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

import * as dm02Mod from "../../neon/dm01/dm02_body_codec.mjs";
import {
  DM02_MAGIC,
  DM02_VERSION,
  DM02_HEADER_BYTES,
  DM02_ROW_BYTES,
  DM02_SR,
  DM02_HOP,
  DM02_F0_MIN,
  DM02_F0_MAX,
  DM02_DRIVE_MIN,
  DM02_DRIVE_MAX,
  DM02_F1_MIN,
  DM02_F1_MAX,
  DM02_F2_MIN,
  DM02_F2_MAX,
  DM02_F3_MIN,
  DM02_F3_MAX,
  clampDemonBodyF0,
  evalDemonBodyHarmDb,
  evalDemonBodyChinkAlpha,
  evalDemonBodyVoicedAirPsdDb,
  evalDemonBodyUnvoicedPsdDb,
  buildDm02Bytes,
  parseDm02Bytes,
  buildDm02FromGestures,
  decodeDm02,
  encodeDm02,
} from "../../neon/dm01/dm02_body_codec.mjs";
import {
  kanaToMoras,
  resolveDemonDm02,
  synthesizeDemonDm02,
} from "../../neon/dm01/demon_dm02_resolver.mjs";
import { measureAirCaress1D } from "../../src/air_caress.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");

// ---------------------------------------------------------------------------
// Self-Contained Pure-JS DSP & Signal Helpers
// ---------------------------------------------------------------------------

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function quantile(arr, q) {
  if (!arr.length) return NaN;
  const s = Array.from(arr).sort((a, b) => a - b);
  const pos = clamp(q, 0, 1) * (s.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return lo === hi ? s[lo] : s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

function median(arr) {
  const f = arr.filter(Number.isFinite);
  return f.length ? quantile(f, 0.5) : NaN;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fftInPlace(re, im, inv = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  const sign = inv ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (sign * 2 * Math.PI) / len;
    const wLenRe = Math.cos(ang);
    const wLenIm = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let wRe = 1, wIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j], uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe; im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe; im[i + j + half] = uIm - vIm;
        const nwRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nwRe;
      }
    }
  }
  if (inv) {
    const invN = 1 / n;
    for (let i = 0; i < n; i++) { re[i] *= invN; im[i] *= invN; }
  }
}

const DEC3_HALF = 15;
const DEC3_SINC = (() => {
  const N = 2 * DEC3_HALF + 1;
  const h = new Float64Array(N);
  const fc = 0.148;
  let sum = 0;
  for (let i = 0; i < N; i++) {
    const m = i - DEC3_HALF;
    const sinc = m === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * m) / (Math.PI * m);
    const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)) + 0.08 * Math.cos((4 * Math.PI * i) / (N - 1));
    h[i] = sinc * w;
    sum += h[i];
  }
  for (let i = 0; i < N; i++) h[i] /= sum;
  return h;
})();

function decimate3LP(pcm) {
  const nOut = Math.floor(pcm.length / 3);
  const out = new Float64Array(nOut);
  const len = pcm.length;
  for (let i = 0; i < nOut; i++) {
    const c = i * 3;
    let s = 0;
    for (let k = -DEC3_HALF; k <= DEC3_HALF; k++) {
      const idx = c + k;
      if (idx >= 0 && idx < len) s += pcm[idx] * DEC3_SINC[k + DEC3_HALF];
    }
    out[i] = s;
  }
  return out;
}

function yinFrame16k(x16, center) {
  const W = 640, tmin = 20, tmax = 228, N = 2048;
  const L = W + tmax;
  const s0 = center - (W >> 1);
  const len = x16.length;
  const buf = new Float64Array(L);
  let mean = 0;
  for (let i = 0; i < L; i++) {
    const v = len > 0 ? x16[clamp(s0 + i, 0, len - 1)] : 0;
    buf[i] = v;
    mean += v;
  }
  mean /= L;
  const ra = new Float64Array(N), ia = new Float64Array(N);
  const rb = new Float64Array(N), ib = new Float64Array(N);
  const cs = new Float64Array(L + 1);
  for (let i = 0; i < L; i++) {
    const v = buf[i] - mean;
    rb[i] = v;
    if (i < W) ra[i] = v;
    cs[i + 1] = cs[i] + v * v;
  }
  const eA = cs[W];
  if (eA < 1e-14) return { f0: 0, ap: 1 };
  fftInPlace(ra, ia, false);
  fftInPlace(rb, ib, false);
  const rc = new Float64Array(N), ic = new Float64Array(N);
  for (let k = 0; k < N; k++) {
    rc[k] = ra[k] * rb[k] + ia[k] * ib[k];
    ic[k] = ra[k] * ib[k] - ia[k] * rb[k];
  }
  fftInPlace(rc, ic, true);
  const dn = new Float64Array(tmax);
  dn[0] = 1;
  let run = 0;
  for (let t = 1; t < tmax; t++) {
    const d = Math.max(0, eA + (cs[t + W] - cs[t]) - 2 * rc[t]);
    run += d;
    dn[t] = run > 1e-18 ? (d * t) / run : 1;
  }
  let best = -1;
  for (let t = tmin; t < tmax; t++) {
    if (dn[t] < 0.15) {
      while (t + 1 < tmax && dn[t + 1] < dn[t]) t++;
      best = t;
      break;
    }
  }
  if (best < 0) {
    best = tmin;
    for (let t = tmin + 1; t < tmax; t++) if (dn[t] < dn[best]) best = t;
  }
  let tRef = best;
  if (best > tmin && best < tmax - 1) {
    const denom = 2 * (dn[best - 1] + dn[best + 1] - 2 * dn[best]);
    const off = Math.abs(denom) > 1e-12 ? clamp((dn[best - 1] - dn[best + 1]) / denom, -0.5, 0.5) : 0;
    tRef = best + off;
  }
  return { f0: 16000 / Math.max(1, tRef), ap: dn[best] };
}

function pcmStats(pcm) {
  let peak = 0, sum = 0, sq = 0, maxDx = 0;
  for (let i = 0; i < pcm.length; i++) {
    const v = pcm[i];
    if (!Number.isFinite(v)) return { finite: false, peak: NaN, mean: NaN, rmsDb: NaN, maxDx: NaN };
    const a = Math.abs(v);
    if (a > peak) peak = a;
    sum += v;
    sq += v * v;
    if (i > 0) {
      const dx = Math.abs(v - pcm[i - 1]);
      if (dx > maxDx) maxDx = dx;
    }
  }
  const n = Math.max(1, pcm.length);
  return {
    finite: true,
    peak,
    mean: sum / n,
    rmsDb: 10 * Math.log10(sq / n + 1e-24),
    maxDx,
  };
}

function segRmsDb(pcm, t0Ms, t1Ms, sr = DM02_SR) {
  const i0 = clamp(Math.round((t0Ms * sr) / 1000), 0, pcm.length);
  const i1 = clamp(Math.round((t1Ms * sr) / 1000), i0, pcm.length);
  if (i1 <= i0) return -240;
  let sq = 0;
  for (let i = i0; i < i1; i++) sq += pcm[i] * pcm[i];
  return 10 * Math.log10(sq / (i1 - i0) + 1e-24);
}

function segBandRmsDb(pcm, t0Ms, t1Ms, fLo, fHi, sr = DM02_SR) {
  const i0 = clamp(Math.round((t0Ms * sr) / 1000), 0, pcm.length);
  const i1 = clamp(Math.round((t1Ms * sr) / 1000), i0, pcm.length);
  const L = i1 - i0;
  if (L < 32) return -240;
  const NFFT = 4096;
  const half = NFFT >> 1;
  const df = sr / NFFT;
  const re = new Float64Array(NFFT);
  const im = new Float64Array(NFFT);
  let winSq = 0;
  for (let i = 0; i < Math.min(L, NFFT); i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / Math.max(1, Math.min(L, NFFT) - 1));
    re[i] = pcm[i0 + i] * w;
    winSq += w * w;
  }
  fftInPlace(re, im, false);
  const b0 = clamp(Math.floor(fLo / df), 1, half);
  const b1 = clamp(Math.ceil(fHi / df), b0, half);
  let pwr = 0;
  for (let k = b0; k <= b1; k++) {
    const mag2 = re[k] * re[k] + im[k] * im[k];
    pwr += (k === 0 || k === half ? 1 : 2) * mag2;
  }
  const meanSq = pwr / (NFFT * Math.max(1e-12, winSq));
  return 10 * Math.log10(meanSq + 1e-24);
}

function speechP95Db(pcm, sr = DM02_SR) {
  const W = 1920, H = 480;
  const levs = [];
  for (let s = 0; s + W <= pcm.length; s += H) {
    let sq = 0;
    for (let i = 0; i < W; i++) sq += pcm[s + i] * pcm[s + i];
    levs.push(10 * Math.log10(sq / W + 1e-24));
  }
  return levs.length ? quantile(levs, 0.95) : -240;
}

function makeRawHeader(nRows, version = DM02_VERSION, magic = DM02_MAGIC, extraBytes = 0) {
  const b = Buffer.alloc(DM02_HEADER_BYTES + extraBytes);
  b.write(magic, 0, 4, "ascii");
  b.writeUInt16LE(version, 4);
  b.writeUInt32LE(DM02_SR, 6);
  b.writeUInt16LE(DM02_HOP, 10);
  b.writeUInt32LE(nRows >>> 0, 12);
  return b;
}

function makeChaosDm02(nRows, seed) {
  const rng = mulberry32(seed);
  const b = makeRawHeader(nRows, DM02_VERSION, DM02_MAGIC, nRows * DM02_ROW_BYTES);
  for (let i = DM02_HEADER_BYTES; i < b.length; i++) b[i] = Math.floor(rng() * 256);
  return b;
}

// ===========================================================================
// Area 2A: F0 Boundary Value Analysis & Invalid Pitch Handling (8 tests)
// ===========================================================================

test("T2.01 [2A] Exact F0 manifold endpoints 215 & 420 Hz", () => {
  assert.equal(clampDemonBodyF0(215), 215);
  assert.equal(clampDemonBodyF0(420), 420);
});

test("T2.02 [2A] Just-outside F0 boundaries 214 & 421 Hz", () => {
  for (const hz of [214, 421]) {
    const out = clampDemonBodyF0(hz);
    assert.ok(Number.isFinite(out) && out >= DM02_F0_MIN && out <= DM02_F0_MAX, `clampDemonBodyF0(${hz})=${out}`);
  }
});

test("T2.03 [2A] Extreme low & high F0 octave-folding (1, 50, 110, 840, 900, 1e6 Hz)", () => {
  for (const hz of [1, 50, 110, 840, 900, 1e6]) {
    const out = clampDemonBodyF0(hz);
    assert.ok(Number.isFinite(out) && out >= DM02_F0_MIN && out <= DM02_F0_MAX, `clampDemonBodyF0(${hz})=${out}`);
  }
  assert.equal(clampDemonBodyF0(50), 400);
  assert.equal(clampDemonBodyF0(110), 220);
  assert.equal(clampDemonBodyF0(900), 225);
});

test("T2.04 [2A] Zero, negative & non-finite F0 inputs", () => {
  for (const hz of [0, -0.001, -100, NaN, Infinity, -Infinity]) {
    assert.equal(clampDemonBodyF0(hz), 0, `clampDemonBodyF0(${hz}) must return 0`);
  }
});

test("T2.05 [2A] Wire roundtrip & decode across full F0 edge set", () => {
  const edges = [0, 50, 110, 214, 215, 420, 421, 900];
  const rows = edges.map((f0) => ({ f0, driveDb: f0 > 0 ? -28 : -44, f1: 700, f2: 2000, f3: 3200, nasal: 0, constr: 0, place: 0.5 }));
  const buf = buildDm02Bytes(rows);
  const parsed = parseDm02Bytes(buf);
  assert.equal(parsed.rows[0].f0, 0);
  for (let i = 1; i < parsed.rows.length; i++) {
    assert.ok(parsed.rows[i].f0 >= DM02_F0_MIN && parsed.rows[i].f0 <= DM02_F0_MAX, `row ${i} f0=${parsed.rows[i].f0}`);
  }
  const pcm = decodeDm02(buf, { seed: 20260419 });
  assert.equal(pcmStats(pcm).finite, true);
  assert.equal(measureAirCaress1D(pcm, DM02_SR).electricClickFlag, false);
});

test("T2.06 [2A] Sustained decoding at exact f0 = 215 Hz & f0 = 420 Hz", () => {
  for (const [target, anchor] of [[215, 275], [420, 355]]) {
    // Include secondary segment with different F0 so DM02's flat-tofu pitch rescuer stays inactive
    const pcm = decodeDm02(buildDm02FromGestures([
      { ms: 180, sym: "a", f0: target, driveDb: -27 },
      { ms: 60, sym: "e", f0: anchor, driveDb: -27 },
    ], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
    assert.equal(pcmStats(pcm).finite, true);
    assert.equal(measureAirCaress1D(pcm, DM02_SR).electricClickFlag, false);
    const x16 = decimate3LP(pcm);
    const f0s = [];
    for (let ms = 80; ms <= 180; ms += 15) {
      const y = yinFrame16k(x16, Math.round((ms * 16000) / 1000));
      if (y.ap < 0.30) f0s.push(y.f0);
    }
    const med = median(f0s);
    assert.ok(
      med >= target * 0.96 && med <= target * 1.04,
      `Expected YIN median F0 within ±4% of ${target} Hz, got ${med.toFixed(1)} Hz`
    );
  }
});

test("T2.07 [2A] Rapid extreme F0 step oscillation 215 <-> 420 Hz every 20 ms", () => {
  const events = Array.from({ length: 10 }, (_, i) => ({ ms: 20, sym: "e", f0: i % 2 === 0 ? 215 : 420, driveDb: -27 }));
  const pcm = decodeDm02(buildDm02FromGestures(events, { leadMs: 30, tailMs: 30 }), { seed: 20260419 });
  const st = pcmStats(pcm);
  assert.equal(st.finite, true);
  assert.ok(st.peak <= 0.98, `peak=${st.peak.toFixed(3)} > 0.98`);
  assert.equal(measureAirCaress1D(pcm, DM02_SR).electricClickFlag, false);
});

test("T2.08 [2A] WTW encodeDm02 on extreme external pitch (55 Hz bass & 900 Hz whistle)", () => {
  const n = Math.round(0.30 * DM02_SR);
  for (const freq of [55, 900]) {
    const sig = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const env = Math.min(1, i / 480, (n - 1 - i) / 480);
      const ph = ((i * freq) / DM02_SR) % 1;
      sig[i] = freq < 100 ? env * 0.15 * (2 * ph - 1) : env * 0.15 * Math.sin(2 * Math.PI * ph);
    }
    const bin = encodeDm02(sig, DM02_SR);
    const { rows } = parseDm02Bytes(bin);
    for (const r of rows) {
      if (r.f0 > 0) assert.ok(r.f0 >= DM02_F0_MIN && r.f0 <= DM02_F0_MAX, `${freq} Hz -> f0=${r.f0}`);
    }
    const dec = decodeDm02(bin, { seed: 20260419 });
    assert.equal(pcmStats(dec).finite, true);
    assert.equal(measureAirCaress1D(dec, DM02_SR).electricClickFlag, false);
  }
});

// ===========================================================================
// Area 2B: Drive Extremes, C^1 Soft Clipper Stress & DC Offset Bounds (8 tests)
// ===========================================================================

test("T2.09 [2B] Drive wire clamping (-100, -84, -38, -37, -20, +12 dB)", () => {
  const vals = [-100, -84, -38, -37, -20, 12];
  const vParsed = parseDm02Bytes(buildDm02Bytes(vals.map((driveDb) => ({ f0: 280, driveDb, f1: 700, f2: 1500, f3: 3000, nasal: 0, constr: 0, place: 0.5 }))));
  for (const r of vParsed.rows) {
    assert.ok(r.driveDb >= DM02_DRIVE_MIN - 0.3 && r.driveDb <= DM02_DRIVE_MAX + 0.3, `voiced driveDb=${r.driveDb}`);
  }
  assert.ok(Math.abs(vParsed.rows[2].driveDb - -38) < 0.3);
  assert.ok(Math.abs(vParsed.rows[3].driveDb - -37) < 0.3);
  assert.ok(Math.abs(vParsed.rows[5].driveDb - DM02_DRIVE_MAX) < 0.3);
  const uParsed = parseDm02Bytes(buildDm02Bytes([{ f0: 0, driveDb: -100 }, { f0: 0, driveDb: -84 }]));
  assert.equal(uParsed.rows[0].driveDb, -96);
  assert.equal(uParsed.rows[1].driveDb, -96);
});

test("T2.10 [2B] Drive ladder decoding & monotonic RMS (-100..-20 dB)", () => {
  const ladder = [-100, -84, -55, -38, -37, -28, -20];
  const rmsMap = new Map();
  for (const driveDb of ladder) {
    const pcm = decodeDm02(buildDm02FromGestures([{ ms: 120, sym: "a", f0: 280, driveDb }], { leadMs: 30, tailMs: 30 }), { seed: 20260419 });
    const st = pcmStats(pcm);
    assert.equal(st.finite, true, `driveDb=${driveDb} produced NaN`);
    assert.ok(st.peak <= 0.99, `driveDb=${driveDb} peak=${st.peak}`);
    rmsMap.set(driveDb, segRmsDb(pcm, 60, 130));
  }
  const mono = [-55, -38, -28, -20];
  for (let i = 1; i < mono.length; i++) {
    assert.ok(
      rmsMap.get(mono[i]) > rmsMap.get(mono[i - 1]),
      `Non-monotonic RMS: ${mono[i - 1]}dB->${rmsMap.get(mono[i - 1]).toFixed(2)} vs ${mono[i]}dB->${rmsMap.get(mono[i]).toFixed(2)}`
    );
  }
});

test("T2.11 [2B] Smooth continuity across -37 dB creak boundary (-39..-35 dB ramp)", () => {
  const events = [-39, -38, -37, -36, -35].map((driveDb) => ({ ms: 50, sym: "o", f0: 255, driveDb }));
  const pcm = decodeDm02(buildDm02FromGestures(events, { leadMs: 30, tailMs: 30 }), { seed: 20260419 });
  assert.equal(pcmStats(pcm).finite, true);
  assert.equal(measureAirCaress1D(pcm, DM02_SR).electricClickFlag, false);
  let maxStep = 0;
  let prev = segRmsDb(pcm, 50, 60);
  for (let ms = 60; ms <= 250; ms += 10) {
    const cur = segRmsDb(pcm, ms, ms + 10);
    maxStep = Math.max(maxStep, Math.abs(cur - prev));
    prev = cur;
  }
  assert.ok(maxStep < 4.0, `Step cliff across -37 dB boundary: max adjacent 10ms ΔRMS=${maxStep.toFixed(2)} dB >= 4.0 dB`);
});

test("T2.12 [2B] Max-drive (-20 dB) resonant pileup, realistic CV & alternating burst stress", () => {
  const cleanCases = [
    Array.from({ length: 16 }, () => ({ f0: 333, driveDb: -20, f1: 1000, f2: 1000, f3: 2500, nasal: 0, constr: 0, place: 0.5 })),
    Array.from({ length: 16 }, () => ({ f0: 350, driveDb: -20, f1: 700, f2: 2800, f3: 2800, nasal: 0, constr: 0, place: 0.8 })),
  ];
  for (const rows of cleanCases) {
    const pcm = decodeDm02(buildDm02Bytes(rows), { seed: 20260419 });
    const st = pcmStats(pcm);
    assert.equal(st.finite, true);
    assert.ok(st.peak <= 0.98, `peak=${st.peak.toFixed(3)} > 0.98`);
    assert.ok(st.maxDx < 0.65, `max|Δpcm|=${st.maxDx.toFixed(3)} >= 0.65`);
    assert.equal(measureAirCaress1D(pcm, DM02_SR).electricClickFlag, false);
  }
  // Realistic high-drive CV gesture transitions must remain click-free
  const cvPcm = decodeDm02(buildDm02FromGestures([
    { ms: 60, sym: "sil" },
    { ms: 30, sym: "k", driveDb: -34 },
    { ms: 100, sym: "a", f0: 320, f0End: 290, driveDb: -20 },
    { ms: 60, sym: "sil" },
    { ms: 25, sym: "t", driveDb: -34 },
    { ms: 100, sym: "e", f0: 300, f0End: 265, driveDb: -20 },
  ], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
  assert.equal(pcmStats(cvPcm).finite, true);
  assert.ok(pcmStats(cvPcm).peak <= 0.98);
  assert.equal(measureAirCaress1D(cvPcm, DM02_SR).electricClickFlag, false);

  // Extreme alternating 10 ms -20 dB burst/vowel fuzz stress: finite, bounded peak & bounded derivative
  const burstRows = Array.from({ length: 16 }, (_, i) => i % 2 === 0
    ? { f0: 0, driveDb: -20, f1: 500, f2: 2200, f3: 3200, nasal: 0, constr: 1.0, place: 0.6 }
    : { f0: 320, driveDb: -20, f1: 950, f2: 1200, f3: 3000, nasal: 0, constr: 0, place: 0.5 });
  const burstPcm = decodeDm02(buildDm02Bytes(burstRows), { seed: 20260419 });
  const bSt = pcmStats(burstPcm);
  assert.equal(bSt.finite, true);
  assert.ok(bSt.peak <= 0.99, `burst stress peak=${bSt.peak.toFixed(3)} > 0.99`);
  assert.ok(bSt.maxDx < 0.65, `burst stress max|Δpcm|=${bSt.maxDx.toFixed(3)} >= 0.65`);
});

test("T2.13 [2B] High-drive resonant pileup monotonicity & C^1 soft clipper safety above 0.85 (F7)", () => {
  // 1) Clean voiced high-drive resonant pileup ladder (-30..-20 dB): finite, monotonic peak/RMS, click-free
  const ladder = [-30, -26, -24, -22, -21, -20.5, -20.0];
  let prevPeak = -1;
  let prevRms = -999;
  for (const driveDb of ladder) {
    const rows = [];
    for (let i = 0; i < 4; i++) rows.push({ f0: 0, driveDb: -96 });
    for (let i = 0; i < 16; i++) {
      const f0 = 333.3 - (i / 15) * 48; // smooth non-flat contour so flatPitchAmt === 0
      rows.push({ f0, driveDb, f1: 1000, f2: 1000, f3: 2500, nasal: 0, constr: 0, place: 0.5 });
    }
    for (let i = 0; i < 4; i++) rows.push({ f0: 0, driveDb: -96 });
    const pcm = decodeDm02(buildDm02Bytes(rows), { seed: 20260419 });
    const st = pcmStats(pcm);
    const activeRms = segRmsDb(pcm, 50, 190);
    assert.equal(st.finite, true, `driveDb=${driveDb}: non-finite sample`);
    assert.ok(st.peak <= 0.99, `driveDb=${driveDb}: peak=${st.peak.toFixed(4)} > 0.99`);
    assert.ok(st.maxDx < 0.60, `driveDb=${driveDb}: derivative cliff max|x[i]-x[i-1]|=${st.maxDx.toFixed(4)} >= 0.60`);
    assert.ok(
      st.peak >= prevPeak - 0.03,
      `Peak cliff/collapse at driveDb=${driveDb}: peak=${st.peak.toFixed(4)} dropped sharply below prev=${prevPeak.toFixed(4)}`
    );
    assert.ok(
      activeRms >= prevRms - 0.25,
      `RMS collapse at driveDb=${driveDb}: rms=${activeRms.toFixed(2)} dB < prev=${prevRms.toFixed(2)} dB`
    );
    const ac = measureAirCaress1D(pcm, DM02_SR);
    assert.equal(ac.electricClickFlag, false, `driveDb=${driveDb}: electricClickFlag=true (crest=${ac.cochlearClickCrest.toFixed(2)}, jerk=${ac.jerkToVelRatio.toFixed(2)})`);
    prevPeak = st.peak;
    prevRms = activeRms;
  }

  // 2) Burst superposition max-drive stress (-20 dB): bounded peak & derivative
  const supRows = [
    ...Array.from({ length: 4 }, () => ({ f0: 0, driveDb: -96 })),
    ...Array.from({ length: 16 }, (_, i) => i % 5 === 0
      ? { f0: 0, driveDb: -20, f1: 1000, f2: 1000, f3: 2500, nasal: 0, constr: 1.0, place: 0.55 }
      : { f0: 333.3, driveDb: -20, f1: 1000, f2: 1000, f3: 2500, nasal: 0, constr: 0, place: 0.5 }),
    ...Array.from({ length: 4 }, () => ({ f0: 0, driveDb: -96 })),
  ];
  const supSt = pcmStats(decodeDm02(buildDm02Bytes(supRows), { seed: 20260419 }));
  assert.equal(supSt.finite, true);
  assert.ok(supSt.peak <= 0.99, `burst superposition peak=${supSt.peak.toFixed(4)} > 0.99`);
  assert.ok(supSt.maxDx < 0.60, `burst superposition maxDx=${supSt.maxDx.toFixed(4)} >= 0.60`);

  // 3) Direct opaque-box public-export verification of softClipC1 (prevents silent skip if unexported)
  assert.equal(
    typeof dm02Mod.softClipC1,
    "function",
    "Expected dm02_body_codec.mjs to export softClipC1 for C^1 >0.85 clipper continuity verification"
  );
  {
    const clip = dm02Mod.softClipC1;
    assert.equal(clip(0), 0, `softClipC1(0) must be 0`);
    assert.ok(Math.abs(clip(0.5) - 0.5) < 1e-9, `softClipC1(0.5)=${clip(0.5)} !== 0.5`);
    assert.ok(Math.abs(clip(0.85) - 0.85) < 1e-9, `softClipC1(0.85)=${clip(0.85)} !== 0.85`);
    for (const x of [0.1, 0.84, 0.85, 0.86, 1.0, 1.5, 2.0, 5.0]) {
      assert.ok(Math.abs(clip(-x) + clip(x)) < 1e-9, `Odd symmetry violated at x=${x}`);
    }
    // Strict monotonicity & zero 0.85->0.615 cliff across [0..2.0]
    let prev = clip(0);
    for (let step = 1; step <= 400; step++) {
      const x = step * 0.005;
      const y = clip(x);
      assert.ok(Number.isFinite(y), `softClipC1(${x}) non-finite`);
      assert.ok(y >= prev, `Non-monotonic cliff at x=${x.toFixed(3)}: ${y.toFixed(6)} < prev=${prev.toFixed(6)}`);
      if (x <= 1.2) assert.ok(y > prev, `Flat/collapsed region at x=${x.toFixed(3)}`);
      prev = y;
    }
    // C^1 derivative continuity across 0.85 knee ([0.84..0.86..2.0])
    const h = 1e-4;
    const dLeft = (clip(0.85) - clip(0.85 - h)) / h;
    const dRight = (clip(0.85 + h) - clip(0.85)) / h;
    assert.ok(Math.abs(dLeft - 1.0) < 0.02, `Left derivative at 0.85=${dLeft.toFixed(4)} != 1.0`);
    assert.ok(Math.abs(dRight - dLeft) < 0.02, `C^1 derivative discontinuity at 0.85: dLeft=${dLeft.toFixed(4)}, dRight=${dRight.toFixed(4)}`);
    for (let x = 0.84; x <= 2.0; x += 0.01) {
      const d = (clip(x + h) - clip(x - h)) / (2 * h);
      assert.ok(Number.isFinite(d) && d >= 0 && d <= 1.05, `Derivative out of [0, 1.05] at x=${x.toFixed(2)}: ${d.toFixed(4)}`);
    }
    assert.ok(clip(10.0) > 0.85 && clip(10.0) < 0.99, `Asymptotic ceiling violated at x=10: ${clip(10.0)}`);
    assert.ok(clip(100.0) > 0.85 && clip(100.0) < 0.99, `Asymptotic ceiling violated at x=100: ${clip(100.0)}`);
  }
});

test("T2.14 [2B] DC offset bound on isolated vowels a, i, u, e, o at -20 dB & -42 dB", () => {
  for (const sym of ["a", "i", "u", "e", "o"]) {
    for (const driveDb of [-20, -42]) {
      const pcm = decodeDm02(buildDm02FromGestures([{ ms: 160, sym, f0: 275, driveDb }], { leadMs: 30, tailMs: 30 }), { seed: 20260419 });
      const dc = Math.abs(pcmStats(pcm).mean);
      assert.ok(dc < 1e-3, `/${sym}/ @ ${driveDb} dB DC offset=${dc.toExponential(2)} >= 1e-3`);
    }
  }
});

test("T2.15 [2B] DC offset bound on full utterances & max-drive chaos", () => {
  const bufs = [
    synthesizeDemonDm02("めがくりくりのこ").pcm,
    synthesizeDemonDm02("ねえねえ、きょうもいっしょにあそぼうよ？").pcm,
    synthesizeDemonDm02("おはよー、よくねむれた？またあしたも、おしゃべりしようね。").pcm,
    decodeDm02(makeChaosDm02(40, 777), { seed: 20260419 }),
  ];
  for (let i = 0; i < bufs.length; i++) {
    const dc = Math.abs(pcmStats(bufs[i]).mean);
    assert.ok(dc < 1e-3, `Buffer #${i} DC offset=${dc.toExponential(2)} >= 1e-3`);
  }
});

test("T2.16 [2B] All-silence DM02 buffer (nRows = 50, all zeros)", () => {
  const rows = Array.from({ length: 50 }, () => ({ f0: 0, driveDb: -96 }));
  const pcm = decodeDm02(buildDm02Bytes(rows), { seed: 20260419 });
  assert.equal(pcm.length, 50 * DM02_HOP);
  const st = pcmStats(pcm);
  assert.equal(st.finite, true);
  assert.ok(st.peak < 0.01, `All-silence peak=${st.peak.toFixed(5)} >= 0.01`);
  assert.ok(Math.abs(st.mean) < 1e-4, `All-silence DC=${Math.abs(st.mean).toExponential(2)} >= 1e-4`);
});

// ===========================================================================
// Area 2C: Malformed DM02 Buffers & Negative Codec Validation (7 tests)
// ===========================================================================

test("T2.17 [2C] parseDm02Bytes rejects non-Buffer inputs", () => {
  for (const bad of [null, undefined, "DM02", new Uint8Array(32), {}]) {
    assert.throws(() => parseDm02Bytes(bad), Error, `Expected throw on non-Buffer input: ${String(bad)}`);
  }
});

test("T2.18 [2C] parseDm02Bytes rejects truncated headers (0, 1, 4, 15 bytes)", () => {
  for (const len of [0, 1, 4, 15]) {
    assert.throws(() => parseDm02Bytes(Buffer.alloc(len)), Error, `Expected throw on ${len}-byte header`);
  }
});

test("T2.19 [2C] parseDm02Bytes rejects invalid magic bytes", () => {
  for (const magic of ["DM01", "KOE1", "XXXX", "\0\0\0\0"]) {
    const b = makeRawHeader(1, DM02_VERSION, magic, DM02_ROW_BYTES);
    assert.throws(() => parseDm02Bytes(b), /magic/i, `Expected magic error for ${JSON.stringify(magic)}`);
  }
});

test("T2.20 [2C] parseDm02Bytes rejects invalid/unsupported version", () => {
  for (const ver of [0, 2, 99]) {
    const b = makeRawHeader(1, ver, DM02_MAGIC, DM02_ROW_BYTES);
    assert.throws(() => parseDm02Bytes(b), Error, `Expected parseDm02Bytes to reject version=${ver}`);
  }
});

test("T2.21 [2C] parseDm02Bytes rejects truncated row payloads", () => {
  for (const [nRows, totalLen] of [[1, 17], [1, 18], [1, 23], [5, 36]]) {
    const b = makeRawHeader(nRows, DM02_VERSION, DM02_MAGIC, totalLen - DM02_HEADER_BYTES);
    assert.throws(
      () => parseDm02Bytes(b),
      Error,
      `Expected parseDm02Bytes to reject truncated payload (nRows=${nRows}, bytes=${totalLen})`
    );
  }
});

test("T2.22 [2C] parseDm02Bytes rejects huge nRows header overflow (0xffffffff in 16 B) cleanly", () => {
  const b = makeRawHeader(0xffffffff, DM02_VERSION, DM02_MAGIC, 0);
  const t0 = performance.now();
  assert.throws(
    () => parseDm02Bytes(b),
    (err) => err instanceof Error && err.code !== "ERR_OUT_OF_RANGE",
    `Expected explicit DM02 bounds validation Error (not raw Buffer ERR_OUT_OF_RANGE) on nRows=0xffffffff`
  );
  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 50, `Overflow rejection took ${elapsed.toFixed(1)} ms >= 50 ms`);
});

test("T2.23 [2C] Zero-row valid DM02 buffer (nRows = 0, 16 bytes)", () => {
  const buf = buildDm02Bytes([]);
  assert.equal(buf.length, DM02_HEADER_BYTES);
  const parsed = parseDm02Bytes(buf);
  assert.equal(parsed.version, 1);
  assert.equal(parsed.rows.length, 0);
  const pcm = decodeDm02(buf);
  assert.ok(pcm instanceof Float32Array);
  assert.equal(pcm.length, 0);
});

// ===========================================================================
// Area 2D: Chaos / Fuzz DM02 Byte Resilience (6 tests)
// ===========================================================================

test("T2.24 [2D] Multi-seed chaos DM02 bytes (5 seeds x 40 rows)", () => {
  for (const seed of [101, 202, 303, 404, 505]) {
    const pcm = decodeDm02(makeChaosDm02(40, seed), { seed });
    const st = pcmStats(pcm);
    assert.equal(st.finite, true, `Chaos seed=${seed} non-finite`);
    assert.ok(st.peak <= 0.98, `Chaos seed=${seed} peak=${st.peak}`);
    const ac = measureAirCaress1D(pcm, DM02_SR);
    assert.equal(ac.electricClickFlag, false, `Chaos seed=${seed} electricClickFlag=true`);
    assert.equal(ac.vacuumPauseFlag, false, `Chaos seed=${seed} vacuumPauseFlag=true`);
  }
});

test("T2.25 [2D] Multi-length chaos DM02 bytes (nRows = 1, 2, 5, 17, 120)", () => {
  for (const nRows of [1, 2, 5, 17, 120]) {
    const pcm = decodeDm02(makeChaosDm02(nRows, 900 + nRows), { seed: 20260419 });
    assert.equal(pcm.length, nRows * DM02_HOP);
    const st = pcmStats(pcm);
    assert.equal(st.finite, true, `nRows=${nRows} non-finite`);
    assert.ok(st.peak <= 0.98, `nRows=${nRows} peak=${st.peak}`);
    if (nRows === 120) {
      const ac = measureAirCaress1D(pcm, DM02_SR);
      assert.equal(ac.electricClickFlag, false);
      assert.equal(ac.vacuumPauseFlag, false);
    }
  }
});

test("T2.26 [2D] Saturated all-0xFF DM02 payload (40 rows)", () => {
  const b = makeRawHeader(40, DM02_VERSION, DM02_MAGIC, 40 * DM02_ROW_BYTES);
  b.fill(0xff, DM02_HEADER_BYTES);
  const pcm = decodeDm02(b, { seed: 20260419 });
  const st = pcmStats(pcm);
  assert.equal(st.finite, true);
  assert.ok(st.peak <= 0.98, `all-0xFF peak=${st.peak}`);
  assert.ok(Math.abs(st.mean) < 1e-3, `all-0xFF DC=${st.mean}`);
  assert.equal(measureAirCaress1D(pcm, DM02_SR).electricClickFlag, false);
});

test("T2.27 [2D] Rapid 0x00 / 0xFF alternating frame chaos (40 rows)", () => {
  const b = makeRawHeader(40, DM02_VERSION, DM02_MAGIC, 40 * DM02_ROW_BYTES);
  for (let r = 0; r < 40; r++) {
    const off = DM02_HEADER_BYTES + r * DM02_ROW_BYTES;
    b.fill(r % 2 === 0 ? 0x00 : 0xff, off, off + DM02_ROW_BYTES);
  }
  const pcm = decodeDm02(b, { seed: 20260419 });
  const st = pcmStats(pcm);
  assert.equal(st.finite, true);
  assert.ok(st.peak <= 0.98);
  assert.equal(measureAirCaress1D(pcm, DM02_SR).electricClickFlag, false);
});

test("T2.28 [2D] Unvoiced-only chaos across all 16 constr manner codes (60 rows)", () => {
  const rng = mulberry32(424242);
  const rows = Array.from({ length: 60 }, (_, i) => ({
    f0: 0,
    driveDb: -52 + rng() * 24,
    f1: DM02_F1_MIN + rng() * (DM02_F1_MAX - DM02_F1_MIN),
    f2: DM02_F2_MIN + rng() * (DM02_F2_MAX - DM02_F2_MIN),
    f3: DM02_F3_MIN + rng() * (DM02_F3_MAX - DM02_F3_MIN),
    nasal: rng(),
    constr: (i % 16) / 15,
    place: rng(),
  }));
  const pcm = decodeDm02(buildDm02Bytes(rows), { seed: 20260419 });
  const st = pcmStats(pcm);
  assert.equal(st.finite, true);
  assert.ok(st.peak <= 0.98);
  const ac = measureAirCaress1D(pcm, DM02_SR);
  assert.equal(ac.electricClickFlag, false);
  assert.equal(ac.vacuumPauseFlag, false);
});

test("T2.29 [2D] Degenerate buildDm02FromGestures events clamp cleanly", () => {
  const buf = buildDm02FromGestures([
    { sym: "???", ms: 0, f1: -999, f2: 99999, f3: 99999, nasal: 5, constr: -2, place: 3, f0: 9999, driveDb: 50 },
    { sym: "a", ms: 40 },
  ], { leadMs: 20, tailMs: 20 });
  const parsed = parseDm02Bytes(buf);
  assert.ok(parsed.rows.length >= 5);
  const pcm = decodeDm02(buf, { seed: 20260419 });
  assert.equal(pcmStats(pcm).finite, true);
});

// ===========================================================================
// Area 2E: Resolver Text Edge Cases, Unicode & Robustness (8 tests)
// ===========================================================================

test("T2.30 [2E] Empty, whitespace-only, null & undefined text", () => {
  for (const inp of ["", "   \t\n  ", null, undefined]) {
    assert.deepEqual(kanaToMoras(inp), []);
    assert.throws(() => resolveDemonDm02(inp), Error);
  }
});

test("T2.31 [2E] Punctuation-only inputs (。, 、！？, ...)", () => {
  for (const inp of ["。", "、！？", "..."]) {
    try {
      const { pcm } = synthesizeDemonDm02(inp);
      const st = pcmStats(pcm);
      assert.equal(st.finite, true, `Punctuation ${inp} produced non-finite PCM`);
      assert.ok(st.peak < 0.01, `Punctuation ${inp} produced loud peak=${st.peak}`);
    } catch (err) {
      assert.ok(err instanceof Error);
    }
  }
});

test("T2.32 [2E] Pure ASCII, digits & symbols (hello 123 !@#, 2026)", () => {
  for (const inp of ["hello 123 !@#", "2026"]) {
    try {
      const { pcm, sr } = synthesizeDemonDm02(inp);
      assert.equal(pcmStats(pcm).finite, true);
      assert.equal(measureAirCaress1D(pcm, sr).electricClickFlag, false);
    } catch (err) {
      assert.ok(err instanceof Error && !(err instanceof TypeError) && !(err instanceof RangeError));
    }
  }
});

test("T2.33 [2E] Clean-room common Japanese kanji normalization (F15)", () => {
  for (const txt of ["今日はいい天気ですね", "目がくりくりのこ"]) {
    const moras = kanaToMoras(txt).filter((m) => m.type === "mora");
    assert.ok(moras.length >= 8, `Expected >=8 moras for "${txt}" (kanji not dropped!), got ${moras.length}`);
    const { pcm, sr } = synthesizeDemonDm02(txt);
    assert.equal(pcmStats(pcm).finite, true);
    assert.equal(measureAirCaress1D(pcm, sr).electricClickFlag, false);
  }
});

test("T2.34 [2E] Hiragana vs Katakana byte-exact equivalence", () => {
  const hira = resolveDemonDm02("めがくりくりのこ");
  const kata = resolveDemonDm02("メガクリクリノコ");
  assert.deepEqual(hira, kata);
});

test("T2.35 [2E] Leading/repeated special kana (ーーあ, っっあ, あーーー, っ)", () => {
  for (const txt of ["ーーあ", "っっあ", "あーーー", "っ"]) {
    const moras = kanaToMoras(txt);
    assert.ok(Array.isArray(moras));
    if (txt.includes("あ")) {
      const { pcm, sr } = synthesizeDemonDm02(txt);
      assert.equal(pcmStats(pcm).finite, true);
      assert.equal(measureAirCaress1D(pcm, sr).electricClickFlag, false);
    }
  }
});

test("T2.36 [2E] Very long multi-sentence Japanese input (~80 moras) < 2000 ms", () => {
  const longText = "おはよー、よくねむれた？またあしたも、おしゃべりしようね。ねえねえ、きょうもいっしょにあそぼうよ？めがくりくりのこ。";
  const t0 = performance.now();
  const { pcm, sr } = synthesizeDemonDm02(longText);
  const dt = performance.now() - t0;
  assert.ok(dt < 2000, `80-mora synthesis took ${dt.toFixed(0)} ms >= 2000 ms`);
  const st = pcmStats(pcm);
  assert.equal(st.finite, true);
  assert.ok(Math.abs(st.mean) < 1e-3, `DC=${st.mean}`);
  const ac = measureAirCaress1D(pcm, sr);
  assert.equal(ac.electricClickFlag, false);
  assert.equal(ac.vacuumPauseFlag, false);
});

test("T2.37 [2E] Extreme speed (0.5, 2.0) & zero leadMs/tailMs", () => {
  const slow = synthesizeDemonDm02("めがくりくりのこ", { speed: 0.5, leadMs: 0, tailMs: 0 });
  const fast = synthesizeDemonDm02("めがくりくりのこ", { speed: 2.0, leadMs: 0, tailMs: 0 });
  assert.equal(pcmStats(slow.pcm).finite, true);
  assert.equal(pcmStats(fast.pcm).finite, true);
  assert.equal(measureAirCaress1D(slow.pcm, slow.sr).electricClickFlag, false);
  assert.equal(measureAirCaress1D(fast.pcm, fast.sr).electricClickFlag, false);
  assert.ok(fast.pcm.length < slow.pcm.length * 0.45, `fast=${fast.pcm.length} not < 0.45*slow=${slow.pcm.length}`);
});

// ===========================================================================
// Area 2F: Consecutive High-Vowel Devoicing Guard & Phonological Corner Cases (5 tests)
// ===========================================================================

test("T2.38 [2F] Consecutive devoicing guard on きくち (ki-ku-chi)", () => {
  const { dm02, pcm } = synthesizeDemonDm02("きくち");
  const rows = parseDm02Bytes(dm02).rows;
  const act = rows.filter((r) => r.driveDb > -80);
  const voiced = act.filter((r) => r.f0 > 0);
  assert.ok(voiced.length >= 4, `"きくち" over-devoiced: only ${voiced.length} voiced rows`);
  assert.ok(voiced.length / Math.max(1, act.length) >= 0.25, `"きくち" active voiced ratio < 0.25`);
  assert.equal(pcmStats(pcm).finite, true);
});

test("T2.39 [2F] Consecutive devoicing guard on ふくしま (fu-ku-shi-ma)", () => {
  const rows = parseDm02Bytes(resolveDemonDm02("ふくしま")).rows;
  let spans = 0, inV = false;
  for (const r of rows) {
    if (r.f0 > 0) {
      if (!inV) { spans++; inV = true; }
    } else {
      inV = false;
    }
  }
  const voicedCount = rows.filter((r) => r.f0 > 0).length;
  assert.ok(spans >= 2 || voicedCount >= 18, `"ふくしま" consecutive whisper wipeout: voicedSpans=${spans}, voicedRows=${voicedCount}`);
});

test("T2.40 [2F] Consecutive devoicing guard on つつく & しきし", () => {
  for (const txt of ["つつく", "しきし"]) {
    const voiced = parseDm02Bytes(resolveDemonDm02(txt)).rows.filter((r) => r.f0 > 0);
    assert.ok(voiced.length >= 5, `"${txt}" collapsed to ${voiced.length} voiced rows (< 5)`);
  }
});

test("T2.41 [2F] Non-devoicing voiced context protection (みみ, ぬる, びじゅつ)", () => {
  for (const txt of ["みみ", "ぬる"]) {
    const rows = parseDm02Bytes(resolveDemonDm02(txt)).rows;
    const unvActive = rows.filter((r) => r.f0 === 0 && r.driveDb > -80);
    // For みみ / ぬる: no devoiced vowel rows (in WT /r/ is still unvoiced until M2/M3, so check pure-voiced みみ strictly and voiced rows on ぬる)
    if (txt === "みみ") {
      assert.equal(unvActive.length, 0, `"みみ" unexpectedly emitted ${unvActive.length} unvoiced rows`);
    } else {
      const voicedVowels = rows.filter((r) => r.f0 > 0 && r.nasal < 0.2 && r.constr < 0.2);
      assert.ok(voicedVowels.length >= 8, `"ぬる" lost voiced /u/ vowels: ${voicedVowels.length} rows`);
    }
  }
  const bij = parseDm02Bytes(resolveDemonDm02("びじゅつ")).rows.filter((r) => r.f0 > 0);
  assert.ok(bij.length >= 10, `"びじゅつ" over-devoiced: ${bij.length} voiced rows`);
});

test("T2.42 [2F] Geminate っ duration minimal pairs (いしょ/いっしょ, きて/きって)", () => {
  const nIsho = parseDm02Bytes(resolveDemonDm02("いしょ")).rows.length;
  const rIssho = parseDm02Bytes(resolveDemonDm02("いっしょ")).rows;
  assert.ok(rIssho.length >= nIsho + 3, `"いっしょ" (${rIssho.length}) not >= "いしょ"+3 (${nIsho + 3})`);
  const actIdx = rIssho.map((r, i) => (r.driveDb > -80 ? i : -1)).filter((i) => i >= 0);
  const deadSil = rIssho.slice(actIdx[0], actIdx[actIdx.length - 1] + 1).filter((r) => r.driveDb === -96).length;
  assert.equal(deadSil, 0, `"いっしょ" has ${deadSil} dead stop-silence rows before /sh/`);
  const nKite = parseDm02Bytes(resolveDemonDm02("きて")).rows.length;
  const nKitte = parseDm02Bytes(resolveDemonDm02("きって")).rows.length;
  assert.ok(nKitte >= nKite + 3, `"きって" (${nKitte}) not >= "きて"+3 (${nKite + 3})`);
});

// ===========================================================================
// Area 2G: Short-Word resolveDemonDm02("めが") Lock & Prosody Corner Cases (5 tests)
// ===========================================================================

test("T2.43 [2G] resolveDemonDm02('めが') falling F0 (NO +44 Hz rise!) (F13)", () => {
  const rows = parseDm02Bytes(resolveDemonDm02("めが")).rows;
  const eRows = rows.filter((r) => r.f0 > 0 && r.f1 >= 640 && r.f1 <= 820 && r.nasal < 0.2 && r.constr < 0.2);
  const aRows = rows.filter((r) => r.f0 > 0 && r.f1 > 840 && r.nasal < 0.2 && r.constr < 0.2);
  assert.ok(eRows.length >= 3 && aRows.length >= 3, `Failed to partition /e/ (${eRows.length}) and /a/ (${aRows.length})`);
  const medE = median(eRows.map((r) => r.f0));
  const medA = median(aRows.map((r) => r.f0));
  const aFirst = aRows[0].f0;
  const aLast = aRows[aRows.length - 1].f0;
  assert.ok(medA < medE - 10, `Expected medianF0(a) < medianF0(e)-10 Hz, got e=${medE.toFixed(1)}, a=${medA.toFixed(1)}`);
  assert.ok(aLast <= aFirst + 5, `Expected non-rising /a/ tail (<= +5 Hz), got ${aFirst.toFixed(1)} -> ${aLast.toFixed(1)} Hz (+${(aLast - aFirst).toFixed(1)} Hz)`);
});

test("T2.44 [2G] resolveDemonDm02('めが') natural e -> a balance (NO -11.8 dB drop!) (F13)", () => {
  const rows = parseDm02Bytes(resolveDemonDm02("めが")).rows;
  const eRows = rows.filter((r) => r.f0 > 0 && r.f1 >= 640 && r.f1 <= 820 && r.nasal < 0.2 && r.constr < 0.2);
  const aRows = rows.filter((r) => r.f0 > 0 && r.f1 > 840 && r.nasal < 0.2 && r.constr < 0.2);
  const diff = median(aRows.map((r) => r.driveDb)) - median(eRows.map((r) => r.driveDb));
  assert.ok(diff >= -5.0 && diff <= -0.5, `Expected drive(a)-drive(e) in [-5.0, -0.5] dB, got ${diff.toFixed(2)} dB`);
});

test("T2.45 [2G] resolveDemonDm02('めが') smooth /g/ bridge (NO -16.8 dB trench or +4 Hz spike) (F13)", () => {
  const rows = parseDm02Bytes(resolveDemonDm02("めが")).rows;
  const eRows = rows.filter((r) => r.f0 > 0 && r.f1 >= 640 && r.f1 <= 820 && r.nasal < 0.2 && r.constr < 0.2);
  const gRows = rows.filter((r) => r.f0 > 0 && r.nasal < 0.2 && r.constr > 0.2);
  assert.ok(eRows.length >= 3 && gRows.length >= 2, `Missing /e/ (${eRows.length}) or /g/ (${gRows.length}) rows`);
  const maxE = Math.max(...eRows.map((r) => r.f0));
  const maxG = Math.max(...gRows.map((r) => r.f0));
  const medE = median(eRows.map((r) => r.driveDb));
  const medG = median(gRows.map((r) => r.driveDb));
  assert.ok(maxG <= maxE + 1.0, `/g/ F0 spiked above /e/: maxG=${maxG.toFixed(1)}, maxE=${maxE.toFixed(1)}`);
  assert.ok(medG >= medE - 8.5, `/g/ drive trench too deep: medG-medE=${(medG - medE).toFixed(2)} dB < -8.5 dB`);
});

test("T2.46 [2G] Single-mora utterances (あ, ね, こ, ん)", () => {
  for (const txt of ["あ", "ね", "こ", "ん"]) {
    const { pcm, sr } = synthesizeDemonDm02(txt);
    const st = pcmStats(pcm);
    assert.equal(st.finite, true, `1-mora "${txt}" non-finite`);
    assert.ok(st.peak > 0.01 && st.peak <= 0.96, `1-mora "${txt}" peak=${st.peak}`);
    assert.equal(measureAirCaress1D(pcm, sr).electricClickFlag, false, `1-mora "${txt}" click`);
  }
});

test("T2.47 [2G] flat: true format-level prosody rescue on めがくりくりのこ", () => {
  const { pcm, sr } = synthesizeDemonDm02("めがくりくりのこ", { flat: true });
  const x16 = decimate3LP(pcm);
  const f0St = [];
  for (let ms = 80; ms + 40 < (pcm.length / sr) * 1000 - 80; ms += 10) {
    const r = segRmsDb(pcm, ms, ms + 40, sr);
    if (r < -48) continue;
    const y = yinFrame16k(x16, Math.round(((ms + 20) * 16000) / 1000));
    if (y.ap < 0.25 && y.f0 >= 150 && y.f0 <= 500) f0St.push(12 * Math.log2(y.f0 / 100));
  }
  const swing = quantile(f0St, 0.9) - quantile(f0St, 0.1);
  assert.ok(swing > 2.0, `Expected flat:true rescued F0 swing P90-P10 > 2.0 st, got ${swing.toFixed(2)} st`);
  const ac = measureAirCaress1D(pcm, sr);
  assert.equal(ac.electricClickFlag, false);
  assert.equal(ac.vacuumPauseFlag, false);
});

// ===========================================================================
// Area 2H: Airtight Stop Occlusion vs Studio Velvet Room Floor & Determinism (7 tests)
// ===========================================================================

function makeOcclusionFixture() {
  // Layout: lead 80 | a 100 [80..180] | sil 70 [180..250] | k 30 [250..280] | a 100 [280..380] | sil 200 [380..580] | e 100 [580..680] | tail 80 [680..760]
  const dm02 = buildDm02FromGestures([
    { ms: 100, sym: "a", f0: 285, driveDb: -27 },
    { ms: 70, sym: "sil" },
    { ms: 30, sym: "k" },
    { ms: 100, sym: "a", f0: 280, driveDb: -27 },
    { ms: 200, sym: "sil" },
    { ms: 100, sym: "e", f0: 275, driveDb: -27 },
  ], { leadMs: 80, tailMs: 80 });
  const pcm = decodeDm02(dm02, { seed: 20260419 });
  return { pcm, p95: speechP95Db(pcm) };
}

test("T2.48 [2H] Lead silence gentle studio velvet floor (NO -240 dB vacuum!) (F7)", () => {
  const { pcm, p95 } = makeOcclusionFixture();
  const rel = segRmsDb(pcm, 10, 60) - p95;
  assert.ok(rel >= -68.0 && rel <= -44.0, `Lead floor rel speechP95=${rel.toFixed(1)} dB outside [-68, -44] dB (raw=${segRmsDb(pcm, 10, 60).toFixed(1)} dBFS)`);
});

test("T2.49 [2H] Tail silence gentle studio velvet floor (NO -240 dB vacuum!) (F7)", () => {
  const { pcm, p95 } = makeOcclusionFixture();
  const totalMs = (pcm.length / DM02_SR) * 1000;
  const rel = segRmsDb(pcm, totalMs - 60, totalMs - 10) - p95;
  assert.ok(rel >= -68.0 && rel <= -44.0, `Tail floor rel speechP95=${rel.toFixed(1)} dB outside [-68, -44] dB`);
});

test("T2.50 [2H] Long phrase pause (200 ms) studio velvet floor & Air-Caress (F7)", () => {
  const { pcm, p95 } = makeOcclusionFixture();
  const rel = segRmsDb(pcm, 430, 530) - p95;
  assert.ok(rel >= -68.0 && rel <= -44.0, `Pause floor rel speechP95=${rel.toFixed(1)} dB outside [-68, -44] dB`);
  assert.equal(measureAirCaress1D(pcm, DM02_SR).vacuumPauseFlag, false);
});

test("T2.51 [2H] Airtight voiceless stop occlusion (70 ms gap before /k/) (F7)", () => {
  const { pcm } = makeOcclusionFixture();
  const stopHi = segBandRmsDb(pcm, 200, 230, 1000, 12000);
  const pauseHi = segBandRmsDb(pcm, 430, 530, 1000, 12000);
  assert.ok(stopHi < -84.0, `70 ms stop occlusion 1-12 kHz=${stopHi.toFixed(1)} dBFS >= -84 dBFS (not airtight!)`);
  assert.ok(stopHi <= pauseHi - 3.0, `Stop occlusion (${stopHi.toFixed(1)}) not >=3 dB quieter than phrase pause (${pauseHi.toFixed(1)})`);
});

test("T2.52 [2H] Occlusion boundary discrimination (110 ms before /t/ vs 200 ms phrase pause) (F7)", () => {
  // lead 60 | e 100 [60..160] | sil 110 [160..270] | t 25->30 [270..300] | a 100 [300..400] | sil 200 [400..600] | o 100
  const pcm = decodeDm02(buildDm02FromGestures([
    { ms: 100, sym: "e", f0: 290, driveDb: -27 },
    { ms: 110, sym: "sil" },
    { ms: 30, sym: "t" },
    { ms: 100, sym: "a", f0: 280, driveDb: -27 },
    { ms: 200, sym: "sil" },
    { ms: 100, sym: "o", f0: 265, driveDb: -27 },
  ], { leadMs: 60, tailMs: 60 }), { seed: 20260419 });
  const p95 = speechP95Db(pcm);
  const stopHi = segBandRmsDb(pcm, 195, 245, 1000, 12000);
  const pauseRel = segRmsDb(pcm, 450, 550) - p95;
  assert.ok(stopHi < -84.0, `110 ms stop closure 1-12 kHz=${stopHi.toFixed(1)} dBFS >= -84 dBFS`);
  assert.ok(pauseRel >= -68.0, `200 ms phrase pause rel speechP95=${pauseRel.toFixed(1)} dB < -68 dB`);
});

test("T2.53 [2H] Bit-exact determinism across full pipeline", () => {
  const b1 = resolveDemonDm02("めがくりくりのこ");
  const b2 = resolveDemonDm02("めがくりくりのこ");
  assert.ok(b1.equals(b2));
  const d1 = decodeDm02(b1, { seed: 20260419 });
  const d2 = decodeDm02(b2, { seed: 20260419 });
  assert.deepEqual(d1, d2);
  const shortPcm = d1.subarray(0, Math.round(0.25 * DM02_SR));
  const e1 = encodeDm02(shortPcm, DM02_SR);
  const e2 = encodeDm02(shortPcm, DM02_SR);
  assert.ok(e1.equals(e2));
  const s1 = synthesizeDemonDm02("めが", { seed: 20260419 });
  const s2 = synthesizeDemonDm02("めが", { seed: 20260419 });
  assert.ok(s1.dm02.equals(s2.dm02));
  assert.deepEqual(s1.pcm, s2.pcm);
});

test("T2.54 [2H] Seed variation Parseval energy consistency (4 seeds)", () => {
  const dm02 = resolveDemonDm02("めが");
  const seeds = [1, 42, 9999, 20260419];
  const pcms = seeds.map((seed) => decodeDm02(dm02, { seed }));
  const rmsList = pcms.map((p) => pcmStats(p).rmsDb);
  for (let i = 0; i < pcms.length; i++) {
    const ac = measureAirCaress1D(pcms[i], DM02_SR);
    assert.equal(ac.electricClickFlag, false);
    assert.equal(ac.vacuumPauseFlag, false);
    for (let j = i + 1; j < pcms.length; j++) {
      let d = 0;
      for (let k = 0; k < pcms[i].length; k++) d += Math.abs(pcms[i][k] - pcms[j][k]);
      assert.ok(d / pcms[i].length > 0.001, `Seeds ${seeds[i]} vs ${seeds[j]} identical/frozen`);
    }
  }
  const spread = Math.max(...rmsList) - Math.min(...rmsList);
  assert.ok(spread < 0.8, `RMS spread across 4 seeds=${spread.toFixed(3)} dB >= 0.8 dB`);
});

// ===========================================================================
// Area 2I: Repository Guardrails & encodeDm02 Robustness (6 tests)
// ===========================================================================

test("T2.55 [2I] npm run guard (tools/repo_guard.mjs) passes clean", () => {
  const out = execFileSync("node", ["tools/repo_guard.mjs"], { cwd: REPO_ROOT, encoding: "utf8" });
  assert.match(out, /RESULT:\s*PASS\s*\(0 errors,\s*0 warning\(s\)\)/, `repo_guard output:\n${out}`);
});

test("T2.56 [2I] encodeDm02 on degenerate PCM inputs (zeros, 100 samples, clipped square wave)", () => {
  const zeros = new Float32Array(Math.round(0.20 * DM02_SR));
  const tiny = new Float32Array(100);
  const sq = new Float32Array(Math.round(0.25 * DM02_SR));
  for (let i = 0; i < sq.length; i++) sq[i] = Math.sin((2 * Math.PI * 300 * i) / DM02_SR) >= 0 ? 1.0 : -1.0;
  for (const sig of [zeros, tiny, sq]) {
    const bin = encodeDm02(sig, DM02_SR);
    const parsed = parseDm02Bytes(bin);
    for (const r of parsed.rows) {
      assert.ok(Number.isFinite(r.f0) && Number.isFinite(r.driveDb) && Number.isFinite(r.f1) && Number.isFinite(r.f2));
    }
    const dec = decodeDm02(bin, { seed: 20260419 });
    assert.equal(pcmStats(dec).finite, true);
  }
});

test("T2.57 [2I] encodeDm02 quiet /o/ F2 & F0 stability guard (F12)", () => {
  // Prepend normal /e/ (305 Hz) so flat-pitch rescuer does not shift quiet /o/'s 250 Hz target
  const pcm = decodeDm02(buildDm02FromGestures([
    { ms: 80, sym: "e", f0: 305, driveDb: -27 },
    { ms: 220, sym: "o", f0: 250, driveDb: -45 },
  ], { leadMs: 20, tailMs: 20 }), { seed: 20260419 });
  const { rows } = parseDm02Bytes(encodeDm02(pcm, DM02_SR));
  const core = rows.slice(13, Math.max(15, rows.length - 5)).filter((r) => r.f0 > 0);
  assert.ok(core.length >= 6, `Expected >=6 voiced quiet /o/ rows, got ${core.length}`);
  const medF2 = median(core.map((r) => r.f2));
  const medF0 = median(core.map((r) => r.f0));
  assert.ok(medF2 < 1750, `Quiet /o/ F2 drifted to ${medF2.toFixed(0)} Hz (>= 1750 Hz)`);
  assert.ok(medF0 >= 225 && medF0 <= 290, `Quiet /o/ F0=${medF0.toFixed(1)} Hz outside [225, 290] Hz`);
});

test("T2.58 [2I] encodeDm02 close /u/ anti-nasal-misfire guard (F12)", () => {
  const pcm = decodeDm02(buildDm02FromGestures([{ ms: 250, sym: "u", f0: 280, driveDb: -30 }], { leadMs: 20, tailMs: 20 }), { seed: 20260419 });
  const { rows } = parseDm02Bytes(encodeDm02(pcm, DM02_SR));
  const core = rows.slice(5, Math.max(6, rows.length - 5)).filter((r) => r.f0 > 0);
  assert.ok(core.length >= 8, `Expected >=8 voiced /u/ rows, got ${core.length}`);
  const medNas = median(core.map((r) => r.nasal));
  assert.ok(medNas < 0.25, `Close /u/ false-nasal misfire: median(nasal)=${medNas.toFixed(3)} >= 0.25`);
});

test("T2.59 [2I] encodeDm02 pure white noise classification (F12)", () => {
  const rng = mulberry32(314159);
  const n = Math.round(0.25 * DM02_SR);
  const noise = new Float32Array(n);
  for (let i = 0; i < n; i++) noise[i] = (rng() * 2 - 1) * 0.0173; // ~ -40 dBFS RMS
  const bin = encodeDm02(noise, DM02_SR);
  const { rows } = parseDm02Bytes(bin);
  const active = rows.filter((r) => r.driveDb > -80);
  const unv = active.filter((r) => r.f0 === 0);
  assert.ok(active.length >= 10, `Expected >=10 active noise frames, got ${active.length}`);
  assert.ok(unv.length / active.length >= 0.85, `Expected >=85% unvoiced white noise, got ${((100 * unv.length) / active.length).toFixed(1)}%`);
  const dec = decodeDm02(bin, { seed: 20260419 });
  assert.equal(pcmStats(dec).finite, true);
  assert.equal(measureAirCaress1D(dec, DM02_SR).electricClickFlag, false);
});

test("T2.60 [2I] Transfer function numerical safety at extreme parameter corners", () => {
  for (const freq of [50, 22000]) {
    for (const driveDb of [DM02_DRIVE_MIN, DM02_DRIVE_MAX]) {
      for (const [f1, f2, f3] of [[DM02_F1_MIN, DM02_F2_MIN, DM02_F3_MIN], [DM02_F1_MAX, DM02_F2_MAX, DM02_F3_MAX]]) {
        for (const corner of [0, 1]) {
          const h = evalDemonBodyHarmDb(freq, 285, driveDb, f1, f2, f3, corner, corner, corner);
          const ch = evalDemonBodyChinkAlpha(freq, f1, corner, corner);
          const va = evalDemonBodyVoicedAirPsdDb(freq, driveDb, f1, f2, f3, corner, corner, corner);
          const ua = evalDemonBodyUnvoicedPsdDb(freq, driveDb, f2, corner);
          assert.ok(Number.isFinite(h), `evalDemonBodyHarmDb non-finite at corner`);
          assert.ok(Number.isFinite(ch) && ch >= 0 && ch <= 1, `evalDemonBodyChinkAlpha=${ch} out of [0,1]`);
          assert.ok(Number.isFinite(va), `evalDemonBodyVoicedAirPsdDb non-finite`);
          assert.ok(Number.isFinite(ua), `evalDemonBodyUnvoicedPsdDb non-finite`);
        }
      }
    }
  }
});
