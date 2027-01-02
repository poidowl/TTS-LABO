/**
 * test/e2e/dm02_e2e_tier3.test.mjs
 *
 * Tier 3 — Cross-Feature Pairwise Integration E2E Suite (36 tests, 9 suites: 3A..3I).
 * Tests interacting feature pairs across F1–F15 strictly through public APIs, DM02 wire
 * contracts, Air-Caress 1D, and self-contained pure-JS DSP / synthetic WTW waveforms.
 *
 * Zero recorded audio. Zero neural weights. Zero external dependencies. 100% deterministic.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  DM02_HEADER_BYTES,
  DM02_ROW_BYTES,
  DM02_SR,
  DM02_HOP,
  DM02_F0_MIN,
  DM02_F0_MAX,
  buildDm02Bytes,
  parseDm02Bytes,
  buildDm02FromGestures,
  decodeDm02,
  encodeDm02,
} from "../../neon/dm01/dm02_body_codec.mjs";
import {
  resolveDemonDm02,
  synthesizeDemonDm02,
} from "../../neon/dm01/demon_dm02_resolver.mjs";
import { measureAirCaress1D } from "../../src/air_caress.mjs";

// ---------------------------------------------------------------------------
// Self-Contained Pure-JS Zero-Dependency DSP & Synthetic WTW Helpers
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
    const wLenRe = Math.cos(ang), wLenIm = Math.sin(ang);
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

function assertDm02Wire(buf, expectedMinRows = 1, label = "dm02") {
  const parsed = parseDm02Bytes(buf);
  assert.equal(buf.length, DM02_HEADER_BYTES + parsed.rows.length * DM02_ROW_BYTES, `${label}: wire size mismatch`);
  assert.equal(parsed.version, 1, `${label}: version`);
  assert.equal(parsed.sr, 48000, `${label}: sr`);
  assert.equal(parsed.hop, 480, `${label}: hop`);
  assert.ok(parsed.rows.length >= expectedMinRows, `${label}: nRows=${parsed.rows.length} < ${expectedMinRows}`);
  for (const r of parsed.rows) {
    if (r.f0 > 0) {
      assert.ok(r.f0 >= DM02_F0_MIN && r.f0 <= DM02_F0_MAX, `${label}: f0=${r.f0} out of [${DM02_F0_MIN}, ${DM02_F0_MAX}]`);
    }
  }
  return parsed;
}

function assertPcmBasics(pcm, expectedLen, label = "pcm") {
  assert.ok(pcm instanceof Float32Array, `${label}: expected Float32Array`);
  assert.equal(pcm.length, expectedLen, `${label}: length mismatch`);
  let peak = 0, sum = 0;
  for (let i = 0; i < pcm.length; i++) {
    const v = pcm[i];
    assert.ok(Number.isFinite(v), `${label}: non-finite sample at ${i}`);
    const a = Math.abs(v);
    if (a > peak) peak = a;
    sum += v;
  }
  assert.ok(peak > 0.005 && peak <= 0.99, `${label}: peak=${peak.toFixed(4)} outside (0.005, 0.99]`);
  const dc = Math.abs(sum / Math.max(1, pcm.length));
  assert.ok(dc < 1e-3, `${label}: |DC|=${dc.toExponential(2)} >= 1e-3`);
}

function segmentPowerSpectrum(pcm, t0Ms, t1Ms, sr = DM02_SR, nfft = 2048) {
  const i0 = clamp(Math.round((t0Ms * sr) / 1000), 0, pcm.length);
  const i1 = clamp(Math.round((t1Ms * sr) / 1000), i0, pcm.length);
  const segLen = i1 - i0;
  const half = nfft >> 1;
  const pow = new Float64Array(half + 1);
  if (segLen < 16) return pow;
  const winLen = Math.min(nfft, segLen);
  const hop = Math.max(64, winLen >> 2);
  const re = new Float64Array(nfft);
  const im = new Float64Array(nfft);
  let nFr = 0;
  for (let s = i0; s + winLen <= i1 || nFr === 0; s += hop) {
    re.fill(0); im.fill(0);
    const L = Math.min(winLen, i1 - s);
    for (let j = 0; j < L; j++) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * j) / Math.max(1, L - 1));
      re[j] = pcm[s + j] * w;
    }
    fftInPlace(re, im, false);
    for (let k = 0; k <= half; k++) pow[k] += re[k] * re[k] + im[k] * im[k];
    nFr++;
    if (s + winLen >= i1) break;
  }
  for (let k = 0; k <= half; k++) pow[k] /= nFr;
  return pow;
}

function bandDb(pow, fLo, fHi, sr = DM02_SR, nfft = 2048) {
  const half = pow.length - 1;
  const df = sr / nfft;
  const b0 = clamp(Math.floor(fLo / df), 0, half);
  const b1 = clamp(Math.ceil(fHi / df), b0, half);
  let sum = 0;
  for (let k = b0; k <= b1; k++) sum += pow[k];
  return 10 * Math.log10(sum + 1e-18);
}

function spectralCentroidHz(pow, fLo, fHi, sr = DM02_SR, nfft = 2048) {
  const half = pow.length - 1;
  const df = sr / nfft;
  const b0 = clamp(Math.floor(fLo / df), 1, half);
  const b1 = clamp(Math.ceil(fHi / df), b0, half);
  let wSum = 0, pSum = 0;
  for (let k = b0; k <= b1; k++) {
    wSum += k * df * pow[k];
    pSum += pow[k];
  }
  return pSum > 1e-20 ? wSum / pSum : NaN;
}

const THIRD_OCT_CENTERS = [
  ...Array.from({ length: 19 }, (_, i) => 200 * Math.pow(2, i / 3)),
  14500,
];
function thirdOctProfile(pow, sr = DM02_SR, nfft = 2048) {
  const factor = Math.pow(2, 1 / 6);
  return Float64Array.from(THIRD_OCT_CENTERS, (fc) => bandDb(pow, fc / factor, fc * factor, sr, nfft));
}
function thirdOctRmse(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; }
  return Math.sqrt(s / a.length);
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
  const M = Math.min(L, NFFT);
  for (let i = 0; i < M; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / Math.max(1, M - 1));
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
  return 10 * Math.log10(pwr / (NFFT * Math.max(1e-12, winSq)) + 1e-24);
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

function estimateFrameF0(pcm, t0Ms, t1Ms, sr = DM02_SR, x16Cache = null) {
  const x16 = x16Cache || decimate3LP(pcm);
  const midMs = 0.5 * (t0Ms + t1Ms);
  const y = yinFrame16k(x16, Math.round((midMs * (sr / 3)) / 1000));
  return { f0Hz: y.f0, corr: Math.max(0, 1 - y.ap), ap: y.ap };
}

function frameDynamics(pcm, sr = DM02_SR) {
  const hop = Math.round(0.01 * sr);
  const nF = Math.floor(pcm.length / hop);
  const rmsDb = new Float64Array(nF);
  for (let f = 0; f < nF; f++) {
    let sq = 0;
    const s0 = f * hop;
    for (let i = 0; i < hop; i++) sq += pcm[s0 + i] * pcm[s0 + i];
    rmsDb[f] = 10 * Math.log10(sq / hop + 1e-16);
  }
  const p95 = nF ? quantile(rmsDb, 0.95) : -120;
  const actMask = new Uint8Array(nF);
  const actVals = [];
  for (let f = 0; f < nF; f++) {
    if (rmsDb[f] > p95 - 35 && rmsDb[f] > -75) {
      actMask[f] = 1;
      actVals.push(rmsDb[f]);
    }
  }
  const dRms = [];
  for (let f = 1; f < nF; f++) {
    if (actMask[f] && actMask[f - 1]) dRms.push(Math.abs(rmsDb[f] - rmsDb[f - 1]));
  }
  return {
    rmsDb,
    p95,
    dynRangeDb: actVals.length >= 4 ? quantile(actVals, 0.95) - quantile(actVals, 0.10) : NaN,
    medAbsDRmsDb: median(dRms),
  };
}

function measurePiriformAndAirRebound(pcm, sr = DM02_SR) {
  const NFFT = 4096;
  const half = NFFT >> 1;
  const df = sr / NFFT;
  const WIN = 1920, HOP = 480;
  const nF = Math.max(0, Math.floor((pcm.length - WIN) / HOP) + 1);
  const levs = new Float64Array(nF);
  for (let f = 0; f < nF; f++) {
    let sq = 0;
    const s0 = f * HOP;
    for (let i = 0; i < WIN; i++) sq += pcm[s0 + i] * pcm[s0 + i];
    levs[f] = 10 * Math.log10(sq / WIN + 1e-16);
  }
  const p95 = nF ? quantile(levs, 0.95) : -120;
  const x16 = decimate3LP(pcm);
  const avgP = new Float64Array(half + 1);
  const re = new Float64Array(NFFT), im = new Float64Array(NFFT);
  let cnt = 0;
  for (let f = 0; f < nF; f++) {
    if (levs[f] <= p95 - 25 || levs[f] <= -65) continue;
    const est = estimateFrameF0(pcm, f * 10, f * 10 + 40, sr, x16);
    if (est.ap >= 0.25) continue;
    re.fill(0); im.fill(0);
    const s0 = f * HOP;
    for (let i = 0; i < WIN; i++) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WIN - 1));
      re[i] = pcm[s0 + i] * w;
    }
    fftInPlace(re, im, false);
    for (let k = 0; k <= half; k++) avgP[k] += re[k] * re[k] + im[k] * im[k];
    cnt++;
  }
  if (!cnt) return { piriDropDb: NaN, airRebDb: NaN };
  const ltas = new Float64Array(half + 1);
  for (let k = 0; k <= half; k++) ltas[k] = 10 * Math.log10(avgP[k] / cnt + 1e-20);
  const box = Math.max(1, Math.round(250 / df));
  const hw = box >> 1;
  const ps = new Float64Array(half + 1);
  for (let k = 0; k <= half; k++) {
    let s = 0;
    for (let d = -hw; d <= hw; d++) {
      const idx = k + d;
      if (idx >= 0 && idx <= half) s += ltas[idx];
    }
    ps[k] = s / (2 * hw + 1);
  }
  let cmin = Infinity, piriMax = -Infinity, airMax = -Infinity;
  for (let k = 0; k <= half; k++) {
    const f = k * df;
    if (f >= 6500 && f <= 8200 && ps[k] < cmin) cmin = ps[k];
    if (f >= 3500 && f <= 6200 && ps[k] > piriMax) piriMax = ps[k];
    if (f >= 8500 && f <= 14500 && ps[k] > airMax) airMax = ps[k];
  }
  return { piriDropDb: piriMax - cmin, airRebDb: airMax - cmin };
}

function measureCepstralFormantContrastDb(pcm, sr = DM02_SR) {
  const NFFT = 4096, half = NFFT >> 1, df = sr / NFFT;
  const WIN = 1920, HOP = 480;
  const nF = Math.max(0, Math.floor((pcm.length - WIN) / HOP) + 1);
  const levs = new Float64Array(nF);
  for (let f = 0; f < nF; f++) {
    let sq = 0;
    for (let i = 0; i < WIN; i++) sq += pcm[f * HOP + i] * pcm[f * HOP + i];
    levs[f] = 10 * Math.log10(sq / WIN + 1e-16);
  }
  const p95 = nF ? quantile(levs, 0.95) : -120;
  const x16 = decimate3LP(pcm);
  const vals = [];
  const re = new Float64Array(NFFT), im = new Float64Array(NFFT);
  const Lc = Math.floor(0.002 * sr);
  for (let f = 0; f < nF; f++) {
    if (levs[f] <= p95 - 25 || levs[f] <= -65) continue;
    if (estimateFrameF0(pcm, f * 10, f * 10 + 40, sr, x16).ap >= 0.25) continue;
    re.fill(0); im.fill(0);
    for (let i = 0; i < WIN; i++) re[i] = pcm[f * HOP + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WIN - 1)));
    fftInPlace(re, im, false);
    const cre = new Float64Array(NFFT), cim = new Float64Array(NFFT);
    for (let k = 0; k <= half; k++) {
      const v = 10 * Math.log10(re[k] * re[k] + im[k] * im[k] + 1e-12);
      cre[k] = v;
      if (k > 0 && k < half) cre[NFFT - k] = v;
    }
    fftInPlace(cre, cim, true);
    for (let q = Lc; q <= NFFT - Lc; q++) { cre[q] = 0; cim[q] = 0; }
    fftInPlace(cre, cim, false);
    const xs = [], ys = [];
    for (let k = 1; k <= half; k++) {
      const fq = k * df;
      if (fq >= 200 && fq <= 4500) { xs.push(Math.log2(fq)); ys.push(cre[k]); }
    }
    const m = xs.length;
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (let i = 0; i < m; i++) { sx += xs[i]; sy += ys[i]; sxx += xs[i] * xs[i]; sxy += xs[i] * ys[i]; }
    const sl = (m * sxy - sx * sy) / (m * sxx - sx * sx + 1e-18);
    const ic = (sy - sl * sx) / m;
    const res = Float64Array.from(ys, (y, i) => y - (ic + sl * xs[i]));
    vals.push(quantile(res, 0.95) - quantile(res, 0.05));
  }
  return median(vals);
}

function measureHirBandDb(pcm, fLo, fHi, sr = DM02_SR) {
  const NFFT = 8192, half = NFFT >> 1, df = sr / NFFT;
  const WIN = 1920, HOP = 480;
  const nF = Math.max(0, Math.floor((pcm.length - WIN) / HOP) + 1);
  const levs = new Float64Array(nF);
  for (let f = 0; f < nF; f++) {
    let sq = 0;
    for (let i = 0; i < WIN; i++) sq += pcm[f * HOP + i] * pcm[f * HOP + i];
    levs[f] = 10 * Math.log10(sq / WIN + 1e-16);
  }
  const p95 = nF ? quantile(levs, 0.95) : -120;
  const x16 = decimate3LP(pcm);
  const vals = [];
  const re = new Float64Array(NFFT), im = new Float64Array(NFFT);
  for (let f = 0; f < nF; f++) {
    if (levs[f] <= p95 - 25 || levs[f] <= -65) continue;
    const est = estimateFrameF0(pcm, f * 10, f * 10 + 40, sr, x16);
    if (est.ap >= 0.25 || est.f0Hz < 75 || est.f0Hz > 800) continue;
    re.fill(0); im.fill(0);
    for (let i = 0; i < WIN; i++) re[i] = pcm[f * HOP + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WIN - 1)));
    fftInPlace(re, im, false);
    const hw = Math.max(1, Math.round((0.2 * est.f0Hz) / df));
    let hs = 0, vs = 0;
    for (let k = 1; k * est.f0Hz < fHi; k++) {
      if (k * est.f0Hz < fLo) continue;
      const ch = Math.round((k * est.f0Hz) / df);
      const cv = Math.round(((k + 0.5) * est.f0Hz) / df);
      for (let d = -hw; d <= hw; d++) {
        const ih = clamp(ch + d, 0, half), iv = clamp(cv + d, 0, half);
        hs += re[ih] * re[ih] + im[ih] * im[ih];
        vs += re[iv] * re[iv] + im[iv] * im[iv];
      }
    }
    vals.push(10 * Math.log10((hs + 1e-18) / (vs + 1e-18)));
  }
  return median(vals);
}

function measureGlottalKurtosis(pcm, sr = DM02_SR) {
  const x16 = decimate3LP(pcm);
  const n16 = x16.length;
  const W = 512, P = 16;
  const hamm = Float64Array.from({ length: W }, (_, i) => 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (W - 1)));
  const kurts = [];
  const hop48 = 480;
  const nF = Math.max(0, Math.floor((pcm.length - 1920) / hop48) + 1);
  for (let f = 0; f < nF; f++) {
    if (segRmsDb(pcm, f * 10, f * 10 + 40, sr) < -50) continue;
    if (estimateFrameF0(pcm, f * 10, f * 10 + 40, sr, x16).ap >= 0.25) continue;
    const c16 = Math.round((f * hop48 + 960) / 3);
    const s0 = c16 - (W >> 1);
    const xf = new Float64Array(W);
    for (let i = 0; i < W; i++) xf[i] = s0 + i >= 0 && s0 + i < n16 ? x16[s0 + i] : 0;
    const xp = new Float64Array(W);
    xp[0] = xf[0];
    for (let i = 1; i < W; i++) xp[i] = xf[i] - 0.95 * xf[i - 1];
    const xw = new Float64Array(W);
    for (let i = 0; i < W; i++) xw[i] = xp[i] * hamm[i];
    const R = new Float64Array(P + 1);
    for (let k = 0; k <= P; k++) {
      let acc = 0;
      for (let i = 0; i < W - k; i++) acc += xw[i] * xw[i + k];
      R[k] = acc;
    }
    if (R[0] < 1e-16) continue;
    R[0] = R[0] * (1 + 1e-9) + 1e-18;
    const a = new Float64Array(P + 1), aN = new Float64Array(P + 1);
    a[0] = 1;
    let E = R[0];
    for (let m = 1; m <= P; m++) {
      let acc = R[m];
      for (let k = 1; k < m; k++) acc += a[k] * R[m - k];
      const rc = -acc / (E + 1e-18);
      aN[0] = 1;
      for (let k = 1; k < m; k++) aN[k] = a[k] + rc * a[m - k];
      aN[m] = rc;
      for (let k = 0; k <= m; k++) a[k] = aN[k];
      E *= Math.max(1e-9, 1 - rc * rc);
    }
    const nRes = W - P;
    const res = new Float64Array(nRes);
    let mu = 0;
    for (let n = P; n < W; n++) {
      let v = xp[n];
      for (let k = 1; k <= P; k++) v += a[k] * xp[n - k];
      res[n - P] = v;
      mu += v;
    }
    mu /= nRes;
    let m2 = 0, m4 = 0;
    for (let i = 0; i < nRes; i++) { const d = res[i] - mu; m2 += d * d; m4 += d * d * d * d; }
    m2 /= nRes; m4 /= nRes;
    if (m2 > 1e-24) kurts.push(m4 / (m2 * m2));
  }
  return { resKurt: median(kurts) };
}

/**
 * Deterministic 0-byte-asset pure-JS multi-mora synthetic waveform (760 ms @ 48 kHz):
 * 0-50 sil | 50-190 /e/ | 190-290 /sh/ | 290-430 soft /u/ | 430-530 nasal /m/ | 530-710 quiet /o/ | 710-760 sil
 */
function synthMultiMoraTestWaveform(sr = DM02_SR) {
  const totalN = Math.round(0.76 * sr);
  const out = new Float32Array(totalN);
  const rng = mulberry32(20260419);

  function addVoiced(t0Ms, t1Ms, f0A, f0B, targetDb, formants, tilt, breathRelDb, nasalCutHz = 0) {
    const i0 = Math.round((t0Ms * sr) / 1000);
    const i1 = Math.round((t1Ms * sr) / 1000);
    const len = i1 - i0;
    const buf = new Float64Array(len);
    const noise = new Float64Array(len);
    let ph = 0;
    const fade = Math.round(0.004 * sr);
    for (let i = 0; i < len; i++) {
      const u = i / Math.max(1, len - 1);
      const f0 = f0A + (f0B - f0A) * u;
      ph += (2 * Math.PI * f0) / sr;
      let v = 0;
      const maxH = Math.min(24, Math.floor(8500 / f0));
      for (let h = 1; h <= maxH; h++) {
        const f = h * f0;
        let g = Math.pow(h, -tilt * 0.5);
        for (const [fc, bw] of formants) {
          const r = f / fc;
          const q = fc / bw;
          g /= Math.hypot(1 - r * r, r / q);
        }
        if (nasalCutHz > 0 && f > nasalCutHz) g *= Math.pow(nasalCutHz / f, 2.2);
        v += g * Math.sin(h * ph);
      }
      buf[i] = v;
      noise[i] = rng() * 2 - 1;
    }
    // 2-pole HF breath shaping around 2.8 kHz (preserves low-band voicing while exercising F2 tracking!)
    let b1 = 0, b2 = 0;
    const rB = Math.exp((-Math.PI * 1100) / sr);
    const a1B = -2 * rB * Math.cos((2 * Math.PI * 2850) / sr);
    const a2B = rB * rB;
    for (let i = 0; i < len; i++) {
      const y = noise[i] - a1B * b1 - a2B * b2;
      b2 = b1; b1 = y;
      noise[i] = y;
    }
    let eV = 0, eN = 0;
    for (let i = 0; i < len; i++) { eV += buf[i] * buf[i]; eN += noise[i] * noise[i]; }
    const targetRms = Math.pow(10, targetDb / 20);
    const sV = targetRms / Math.sqrt(eV / len + 1e-18);
    const sN = (targetRms * Math.pow(10, breathRelDb / 20)) / Math.sqrt(eN / len + 1e-18);
    for (let i = 0; i < len; i++) {
      const env = i < fade ? 0.5 - 0.5 * Math.cos((Math.PI * i) / fade)
        : i >= len - fade ? 0.5 - 0.5 * Math.cos((Math.PI * (len - 1 - i)) / fade) : 1;
      out[i0 + i] += env * (buf[i] * sV + noise[i] * sN);
    }
  }

  function addFricative(t0Ms, t1Ms, targetDb, fc, bw) {
    const i0 = Math.round((t0Ms * sr) / 1000);
    const i1 = Math.round((t1Ms * sr) / 1000);
    const len = i1 - i0;
    const buf = new Float64Array(len);
    const r = Math.exp((-Math.PI * bw) / sr);
    const a1 = -2 * r * Math.cos((2 * Math.PI * fc) / sr);
    const a2 = r * r;
    let y1 = 0, y2 = 0;
    for (let i = 0; i < len; i++) {
      const x = rng() * 2 - 1;
      const y = x - a1 * y1 - a2 * y2;
      y2 = y1; y1 = y;
      buf[i] = y;
    }
    let e = 0;
    for (let i = 0; i < len; i++) e += buf[i] * buf[i];
    const scale = Math.pow(10, targetDb / 20) / Math.sqrt(e / len + 1e-18);
    const fade = Math.round(0.004 * sr);
    for (let i = 0; i < len; i++) {
      const env = i < fade ? i / fade : i >= len - fade ? (len - 1 - i) / fade : 1;
      out[i0 + i] += env * buf[i] * scale;
    }
  }

  addVoiced(50, 190, 315, 295, -27, [[720, 90], [2780, 180], [3450, 240]], 2.0, -22);
  addFricative(190, 290, -46, 4200, 1000);
  addVoiced(290, 430, 290, 275, -39, [[485, 80], [2020, 170], [3100, 220]], 2.8, -24);
  addVoiced(430, 530, 275, 265, -34, [[310, 70], [1180, 150], [2880, 220]], 2.6, -28, 550);
  addVoiced(530, 710, 262, 245, -42, [[640, 85], [1180, 160], [2780, 220]], 2.5, -14);
  return out;
}

function makeMegaTriad() {
  const dumb4Dm = buildDm02FromGestures([
    { ms: 60, sym: "m", f0: 336, f0End: 314 },
    { ms: 80, sym: "e", f0: 314, f0End: 298 },
    { ms: 50, sym: "g", f0: 294, f0End: 274 },
    { ms: 70, sym: "a", f0: 268, f0End: 258 },
  ], { leadMs: 50, tailMs: 50 });
  const flatDm = buildDm02FromGestures([
    { ms: 60, sym: "m" },
    { ms: 80, sym: "e" },
    { ms: 50, sym: "g" },
    { ms: 70, sym: "a" },
  ], { leadMs: 50, tailMs: 50 });
  const tts = synthesizeDemonDm02("めが");
  return {
    dumb4: { dm02: dumb4Dm, pcm: decodeDm02(dumb4Dm, { seed: 20260419 }), parsed: parseDm02Bytes(dumb4Dm) },
    flat: { dm02: flatDm, pcm: decodeDm02(flatDm, { seed: 20260419 }), parsed: parseDm02Bytes(flatDm) },
    tts: { ...tts, parsed: parseDm02Bytes(tts.dm02) },
  };
}

function spanFromIndices(idxs) {
  assert.ok(idxs.length >= 2, `Expected >=2 rows for segment, got ${idxs.length}`);
  return [idxs[0] * 10, (idxs[idxs.length - 1] + 1) * 10];
}

function partitionMegaRows(rows) {
  const mIdx = [], eIdx = [], gIdx = [], aIdx = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.f0 <= 0 || r.driveDb <= -80) continue;
    if (r.nasal > 0.35) mIdx.push(i);
    else if (r.constr > 0.25) gIdx.push(i);
    else if (r.f2 > 2200) eIdx.push(i);
    else if (r.f1 > 800) aIdx.push(i);
  }
  return { mIdx, eIdx, gIdx, aIdx };
}

function findUnvoicedRuns(rows) {
  const runs = [];
  let i = 0;
  while (i < rows.length) {
    if (rows[i].f0 === 0 && rows[i].driveDb > -80) {
      const s = i;
      while (i < rows.length && rows[i].f0 === 0 && rows[i].driveDb > -80) i++;
      runs.push([s, i]);
    } else i++;
  }
  return runs;
}

function findInteriorSilenceRuns(rows) {
  const act = rows.map((r, i) => (r.driveDb > -80 ? i : -1)).filter((i) => i >= 0);
  if (act.length < 2) return [];
  const lo = act[0], hi = act[act.length - 1];
  const runs = [];
  let i = lo;
  while (i <= hi) {
    if (rows[i].driveDb <= -80) {
      const s = i;
      while (i <= hi && rows[i].driveDb <= -80) i++;
      runs.push([s, i]);
    } else i++;
  }
  return runs;
}

function isClausePauseRow(r) {
  return r.driveDb <= -80 || (r.f0 === 0 && r.constr < 0.50 && r.driveDb <= -42);
}

function findInteriorClausePauseRuns(rows, minRows = 10) {
  const voicedIdx = rows.map((r, i) => (r.f0 > 0 ? i : -1)).filter((i) => i >= 0);
  if (voicedIdx.length < 2) return [];
  const lo = voicedIdx[0], hi = voicedIdx[voicedIdx.length - 1];
  const runs = [];
  for (let i = lo; i <= hi;) {
    const canStart = rows[i].driveDb <= -80 || (isClausePauseRow(rows[i]) && i > lo && rows[i - 1].f0 > 0);
    if (canStart) {
      const s = i;
      let silCount = 0;
      while (i <= hi && isClausePauseRow(rows[i])) {
        if (rows[i].driveDb <= -80) silCount++;
        i++;
      }
      if (i - s >= minRows && silCount >= 4) runs.push([s, i]);
    } else {
      i++;
    }
  }
  return runs;
}

// ===========================================================================
// Suite 3A — めが Anti-Whack-a-Mole Cross-Path Consistency & Lock (5 Tests)
// ===========================================================================

test("T3-01 [3A] mega 3-path triad: DUMB4, FLAT285, and resolveDemonDm02('めが') wire, bounds & Air-Caress", () => {
  const triad = makeMegaTriad();
  for (const [name, obj] of Object.entries(triad)) {
    const p = assertDm02Wire(obj.dm02, 20, name);
    assertPcmBasics(obj.pcm, p.rows.length * DM02_HOP, name);
    const ac = measureAirCaress1D(obj.pcm, DM02_SR);
    assert.equal(ac.electricClickFlag, false, `${name}: electricClickFlag=true`);
    assert.equal(ac.vacuumPauseFlag, false, `${name}: vacuumPauseFlag=true`);
  }
});

test("T3-02 [3A] mega m/e/g/a acoustic differentiation across DUMB4, FLAT285, and TTS('めが')", () => {
  const triad = makeMegaTriad();
  for (const [name, obj] of Object.entries(triad)) {
    const { mIdx, eIdx, gIdx, aIdx } = partitionMegaRows(obj.parsed.rows);
    const [m0, m1] = spanFromIndices(mIdx);
    const [e0, e1] = spanFromIndices(eIdx);
    const [g0, g1] = spanFromIndices(gIdx);
    const [a0, a1] = spanFromIndices(aIdx);
    const pM = segmentPowerSpectrum(obj.pcm, m0, m1);
    const pE = segmentPowerSpectrum(obj.pcm, e0, e1);
    const pA = segmentPowerSpectrum(obj.pcm, a0, a1);
    const eBell = bandDb(pE, 2400, 3200) - bandDb(pE, 1100, 1800);
    const aJaw = bandDb(pA, 900, 1800) - bandDb(pA, 2400, 3200);
    const mNas = bandDb(pM, 200, 600) - bandDb(pM, 1800, 3500);
    const gDip = segRmsDb(obj.pcm, g0, g1) - segRmsDb(obj.pcm, e0, e1);
    assert.ok(eBell >= 5.0, `${name}: /e/ bell=${eBell.toFixed(2)} dB < 5.0`);
    assert.ok(aJaw >= 12.0, `${name}: /a/ jaw=${aJaw.toFixed(2)} dB < 12.0`);
    assert.ok(mNas >= 25.0, `${name}: /m/ nasal=${mNas.toFixed(2)} dB < 25.0`);
    assert.ok(gDip >= -8.0 && gDip <= -0.5, `${name}: soft voiced /g/ dip=${gDip.toFixed(2)} dB outside [-8.0, -0.5]`);
  }
});

test("T3-03 [3A] resolveDemonDm02('めが') falling F0 and -2..-4 dB e->a balance", () => {
  const { tts } = makeMegaTriad();
  const { eIdx, gIdx, aIdx } = partitionMegaRows(tts.parsed.rows);
  const [e0, e1] = spanFromIndices(eIdx);
  const [g0, g1] = spanFromIndices(gIdx);
  const [a0, a1] = spanFromIndices(aIdx);
  const medE = median(eIdx.map((i) => tts.parsed.rows[i].f0));
  const medA = median(aIdx.map((i) => tts.parsed.rows[i].f0));
  const aStart = tts.parsed.rows[aIdx[0]].f0;
  const aLast = tts.parsed.rows[aIdx[aIdx.length - 1]].f0;
  assert.ok(medA < medE - 15, `Expected medF0(a) < medF0(e)-15 Hz, got e=${medE.toFixed(1)}, a=${medA.toFixed(1)}`);
  assert.ok(aLast <= aStart + 5, `Expected non-rising /a/ end, got ${aStart.toFixed(1)} -> ${aLast.toFixed(1)} Hz`);
  const aRms = segRmsDb(tts.pcm, a0, a1);
  const eRms = segRmsDb(tts.pcm, e0, e1);
  const gRms = segRmsDb(tts.pcm, g0, g1);
  assert.ok(aRms - eRms >= -5.0 && aRms - eRms <= -0.5, `aRms-eRms=${(aRms - eRms).toFixed(2)} dB outside [-5.0, -0.5]`);
  assert.ok(gRms - eRms >= -8.0, `gRms-eRms=${(gRms - eRms).toFixed(2)} dB < -8.0 dB`);
});

test("T3-04 [3A] FLAT285 pitch rescue + piriform canyon & softened organic air rebound lock", () => {
  const { flat } = makeMegaTriad();
  const reEnc = parseDm02Bytes(encodeDm02(flat.pcm, DM02_SR)).rows.filter((r) => r.f0 > 0);
  assert.ok(reEnc.length >= 12, `Expected >=12 re-encoded voiced rows, got ${reEnc.length}`);
  const sts = reEnc.map((r) => 12 * Math.log2(r.f0 / 100));
  const swing = quantile(sts, 0.9) - quantile(sts, 0.1);
  const q1 = median(reEnc.slice(0, Math.max(2, Math.floor(reEnc.length / 4))).map((r) => r.f0));
  const q4 = median(reEnc.slice(Math.floor((reEnc.length * 3) / 4)).map((r) => r.f0));
  assert.ok(swing > 2.0, `FLAT285 rescued F0 swing=${swing.toFixed(2)} st <= 2.0 st`);
  assert.ok(q1 > q4 + 15, `FLAT285 falling arc Q1(${q1.toFixed(1)}) - Q4(${q4.toFixed(1)}) <= 15 Hz`);
  const { piriDropDb, airRebDb } = measurePiriformAndAirRebound(flat.pcm);
  assert.ok(piriDropDb >= 12.0, `FLAT285 piriDrop=${piriDropDb.toFixed(2)} dB < 12.0`);
  assert.ok(airRebDb >= 7.0 && airRebDb <= 16.5, `FLAT285 airReb=${airRebDb.toFixed(2)} dB outside [7.0, 16.5]`);
});

test("T3-05 [3A] mega bit-exact determinism and living mucosal Parseval seed invariance", () => {
  const { dumb4 } = makeMegaTriad();
  const pA = decodeDm02(dumb4.dm02, { seed: 20260419 });
  const pB = decodeDm02(dumb4.dm02, { seed: 20260419 });
  const pC = decodeDm02(dumb4.dm02, { seed: 99991 });
  assert.deepEqual(pA, pB);
  let diff = 0, eA = 0, eC = 0;
  for (let i = 0; i < pA.length; i++) {
    diff += Math.abs(pA[i] - pC[i]);
    eA += pA[i] * pA[i];
    eC += pC[i] * pC[i];
  }
  assert.ok(diff / pA.length > 0.001, `Seeds identical: mean|Δ|=${(diff / pA.length).toFixed(5)}`);
  assert.ok(Math.abs(10 * Math.log10((eA + 1e-18) / (eC + 1e-18))) < 1.0, `Parseval RMS drift >= 1 dB`);
});

// ===========================================================================
// Suite 3B — Sibilant + Geminate Combinations (4 Tests)
// ===========================================================================

test("T3-06 [3B] geminate postalveolar sibilant いっしょ: continuous extended /sh/ with zero dead stop-silence", () => {
  const gem = synthesizeDemonDm02("いっしょ");
  const sng = synthesizeDemonDm02("いしょ");
  const rGem = parseDm02Bytes(gem.dm02).rows;
  const rSng = parseDm02Bytes(sng.dm02).rows;
  const silRuns = findInteriorSilenceRuns(rGem);
  const totalSil = silRuns.reduce((a, [s, e]) => a + (e - s), 0);
  assert.equal(totalSil, 0, `"いっしょ" has ${totalSil} interior dead silent rows`);
  const uGem = findUnvoicedRuns(rGem);
  const uSng = findUnvoicedRuns(rSng);
  assert.ok(uGem.length >= 1 && uSng.length >= 1);
  const lenGem = Math.max(...uGem.map(([s, e]) => e - s));
  const lenSng = Math.max(...uSng.map(([s, e]) => e - s));
  assert.ok(lenGem >= 10, `"いっしょ" /sh/ run=${lenGem} rows < 10`);
  assert.ok(lenGem >= lenSng + 3, `"いっしょ" /sh/ (${lenGem}) not >= singleton+3 (${lenSng + 3})`);
  const ac = measureAirCaress1D(gem.pcm, gem.sr);
  assert.equal(ac.electricClickFlag, false);
  assert.equal(ac.vacuumPauseFlag, false);
});

test("T3-07 [3B] geminate いっしょ /sh/ spectral centroid (3.7-4.7 kHz) and anti-mud loPop suppression", () => {
  const gem = synthesizeDemonDm02("いっしょ");
  const rows = parseDm02Bytes(gem.dm02).rows;
  const runs = findUnvoicedRuns(rows);
  assert.ok(runs.length >= 1);
  const [s, e] = runs.sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0];
  const pow = segmentPowerSpectrum(gem.pcm, s * 10 + 5, e * 10 - 5);
  const cent = spectralCentroidHz(pow, 1000, 10000);
  const peakToMud = bandDb(pow, 3500, 5000) - bandDb(pow, 200, 900);
  assert.ok(cent >= 3700 && cent <= 4700, `いっしょ /sh/ centroid=${cent.toFixed(0)} Hz outside [3700, 4700]`);
  assert.ok(peakToMud >= 12.0, `いっしょ /sh/ b(3.5-5k)-b(0.2-0.9k)=${peakToMud.toFixed(2)} dB < 12.0 dB`);
});

test("T3-08 [3B] geminate alveolar sibilant いっさ vs singleton いさ: continuous /s/ exempt from 7.25 kHz piriform canyon", () => {
  const issa = synthesizeDemonDm02("いっさ");
  const isa = synthesizeDemonDm02("いさ");
  const issho = synthesizeDemonDm02("いっしょ");
  const rIssa = parseDm02Bytes(issa.dm02).rows;
  const rIsa = parseDm02Bytes(isa.dm02).rows;
  const rIssho = parseDm02Bytes(issho.dm02).rows;
  const deadSil = findInteriorSilenceRuns(rIssa).reduce((a, [s, e]) => a + (e - s), 0);
  assert.equal(deadSil, 0, `"いっさ" has ${deadSil} interior dead silent rows`);
  const [sS, eS] = findUnvoicedRuns(rIssa)[0];
  const [sSng, eSng] = findUnvoicedRuns(rIsa)[0];
  const [sSh, eSh] = findUnvoicedRuns(rIssho)[0];
  assert.ok(eS - sS >= 10 && eS - sS >= (eSng - sSng) + 3, `/s/ geminate len=${eS - sS} vs singleton=${eSng - sSng}`);
  const sPow = segmentPowerSpectrum(issa.pcm, sS * 10 + 5, eS * 10 - 5);
  const shPow = segmentPowerSpectrum(issho.pcm, sSh * 10 + 5, eSh * 10 - 5);
  const sCent = spectralCentroidHz(sPow, 1000, 12000);
  const shCent = spectralCentroidHz(shPow, 1000, 12000);
  assert.ok(sCent >= 6300 && sCent <= 7800, `/s/ centroid=${sCent.toFixed(0)} Hz outside [6300, 7800]`);
  assert.ok(sCent >= shCent + 1600, `/s/ (${sCent.toFixed(0)}) not >= /sh/ (${shCent.toFixed(0)}) + 1600 Hz`);
  const canyonDrop = bandDb(sPow, 6500, 8200) - bandDb(sPow, 4500, 6000);
  assert.ok(canyonDrop >= -8.0, `Anterior /s/ cut by 7.25 kHz piriform canyon: b(6.5-8.2k)-b(4.5-6k)=${canyonDrop.toFixed(2)} dB < -8 dB`);
});

test("T3-09 [3B] geminate stop かって vs geminate sibilant いっしょ manner contrast", () => {
  const katte = synthesizeDemonDm02("かって");
  const kata = synthesizeDemonDm02("かた");
  const rKatte = parseDm02Bytes(katte.dm02).rows;
  const rKata = parseDm02Bytes(kata.dm02).rows;
  const silKatte = findInteriorSilenceRuns(rKatte);
  const silKata = findInteriorSilenceRuns(rKata);
  assert.equal(silKatte.length, 1, `"かって" should have 1 interior stop closure, got ${silKatte.length}`);
  const holdKatte = (silKatte[0][1] - silKatte[0][0]) * 10;
  const holdKata = silKata.length ? (silKata[0][1] - silKata[0][0]) * 10 : 0;
  assert.ok(holdKatte >= 90 && holdKatte <= 160, `"かって" stop hold=${holdKatte} ms outside [90, 160] ms`);
  assert.ok(holdKatte >= holdKata + 30, `"かって" hold (${holdKatte}) not >= "かた"+30 (${holdKata + 30})`);
  const uRuns = findUnvoicedRuns(rKatte);
  const [t0, t1] = uRuns[uRuns.length - 1];
  const tPow = segmentPowerSpectrum(katte.pcm, t0 * 10, t1 * 10);
  const tCent = spectralCentroidHz(tPow, 1000, 8000);
  const tPeak = bandDb(tPow, 3000, 4200) - bandDb(tPow, 200, 800);
  assert.ok(tCent >= 2900 && tCent <= 4400, `/t/ release centroid=${tCent.toFixed(0)} Hz outside [2900, 4400]`);
  assert.ok(tPeak > 4.0, `/t/ b(3.0-4.2k)-b(0.2-0.8k)=${tPeak.toFixed(2)} dB <= 4.0 dB`);
});

// ===========================================================================
// Suite 3C — Stop + Palatal/Close Vowel Coarticulation & /r/ vs /t/ (5 Tests)
// ===========================================================================

test("T3-10 [3C] velar /k/ coarticulation across こ, く, き + 6-14 kHz frication tail", () => {
  const cents = {};
  const tails = {};
  for (const [k, txt] of [["ko", "こ"], ["ku", "く"], ["ki", "き"]]) {
    const out = synthesizeDemonDm02(txt);
    const runs = findUnvoicedRuns(parseDm02Bytes(out.dm02).rows);
    assert.ok(runs.length >= 1, `Missing /k/ unvoiced run in "${txt}"`);
    const [s, e] = runs[0];
    const pow = segmentPowerSpectrum(out.pcm, s * 10, e * 10);
    cents[k] = spectralCentroidHz(pow, 1000, 8000);
    tails[k] = bandDb(pow, 6000, 12000) - bandDb(pow, 1500, 3200);
  }
  assert.ok(cents.ko < cents.ku && cents.ku < cents.ki, `Ordering failed: ko=${cents.ko.toFixed(0)}, ku=${cents.ku.toFixed(0)}, ki=${cents.ki.toFixed(0)}`);
  assert.ok(cents.ko < 1800, `cent(こ)=${cents.ko.toFixed(0)} >= 1800 Hz`);
  assert.ok(cents.ku >= 1600 && cents.ku <= 2500, `cent(く)=${cents.ku.toFixed(0)} outside [1600, 2500] Hz`);
  assert.ok(cents.ki > 2200, `cent(き)=${cents.ki.toFixed(0)} <= 2200 Hz`);
  assert.ok(tails.ku >= -24 && tails.ki >= -24, `/k/ 6-12 kHz tail starved: ku=${tails.ku.toFixed(2)}, ki=${tails.ki.toFixed(2)} dB`);
});

test("T3-11 [3C] post-unvoiced CV formant locus glide across stop->vowel boundary (directional [t,o] vs [p,o])", () => {
  // Non-flat anchor (k+a at 340 Hz = 50% voiced rows, spread=3.36 st > 1.6 st) keeps flatPitchAmt === 0!
  // 0..40 lead | 40..70 k | 70..190 a(340) | 190..230 sil | 230..260 {t|p} | 260..380 o(280) | 380..420 tail
  const makeStopO = (stop) => decodeDm02(buildDm02FromGestures([
    { ms: 30, sym: "k" },
    { ms: 120, sym: "a", f0: 340 },
    { ms: 40, sym: "sil" },
    { ms: 30, sym: stop },
    { ms: 120, sym: "o", f0: 280 },
  ], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
  const pcmTo = makeStopO("t");
  const pcmPo = makeStopO("p");
  // Measure post-OLA onset window [+8..+35 ms] after stop boundary (260 ms) so 20 ms OLA tail clears
  const toOn = segmentPowerSpectrum(pcmTo, 268, 295);
  const toSt = segmentPowerSpectrum(pcmTo, 325, 360);
  const poOn = segmentPowerSpectrum(pcmPo, 268, 295);
  const centToOn = spectralCentroidHz(toOn, 1000, 3500);
  const centToSt = spectralCentroidHz(toSt, 1000, 3500);
  const centPoOn = spectralCentroidHz(poOn, 1000, 3500);
  const placeRmse = thirdOctRmse(thirdOctProfile(toOn), thirdOctProfile(poOn));
  assert.ok(
    centToOn > centToSt + 60,
    `Expected directional alveolar /t+o/ upward F2 locus pull > +60 Hz, got onset=${centToOn.toFixed(0)} vs steady=${centToSt.toFixed(0)} Hz`
  );
  assert.ok(
    centToOn > centPoOn + 80 || placeRmse >= 1.5,
    `Expected /t+o/ vs /p+o/ onset place separation (Δcent>80 Hz or RMSE>=1.5 dB), got t=${centToOn.toFixed(0)}, p=${centPoOn.toFixed(0)} Hz, RMSE=${placeRmse.toFixed(2)} dB`
  );
  const onFlux = thirdOctRmse(thirdOctProfile(segmentPowerSpectrum(pcmTo, 268, 283)), thirdOctProfile(segmentPowerSpectrum(pcmTo, 283, 298)));
  const stFlux = thirdOctRmse(thirdOctProfile(segmentPowerSpectrum(pcmTo, 325, 340)), thirdOctProfile(segmentPowerSpectrum(pcmTo, 340, 355)));
  assert.ok(onFlux > stFlux, `Expected post-OLA onset flux (${onFlux.toFixed(2)}) > steady flux (${stFlux.toFixed(2)})`);
  const ac = measureAirCaress1D(pcmTo, DM02_SR);
  assert.equal(ac.electricClickFlag, false);
});

test("T3-12 [3C] intervocalic voiced alveolar tap /r/ (あら, くり) vs voiceless alveolar stop /t/ (あた)", () => {
  const ara = synthesizeDemonDm02("あら");
  const rAra = parseDm02Bytes(ara.dm02).rows;
  assert.equal(findUnvoicedRuns(rAra).length, 0, `"あら" emitted unvoiced /r/ blast`);
  assert.equal(findInteriorSilenceRuns(rAra).length, 0, `"あら" emitted silence gap around /r/`);
  const tapRows = rAra.map((r, i) => (r.f0 > 0 && r.constr > 0.15 ? i : -1)).filter((i) => i >= 0);
  assert.ok(tapRows.length >= 1 && tapRows.length <= 4, `"あら" voiced tap len=${tapRows.length} rows outside 1..4`);
  const vBefore = segRmsDb(ara.pcm, Math.max(0, (tapRows[0] - 4) * 10), tapRows[0] * 10);
  const rTap = segRmsDb(ara.pcm, tapRows[0] * 10, (tapRows[tapRows.length - 1] + 1) * 10);
  const dip = vBefore - rTap;
  assert.ok(dip >= 2.0 && dip <= 12.0, `Voiced /r/ tap dip=${dip.toFixed(2)} dB outside [2, 12] dB`);

  const ata = synthesizeDemonDm02("あた");
  const rAta = parseDm02Bytes(ata.dm02).rows;
  assert.ok(findInteriorSilenceRuns(rAta).length >= 1, `"あた" missing voiceless stop closure`);
  assert.ok(findUnvoicedRuns(rAta).length >= 1, `"あた" missing unvoiced /t/ burst`);
});

test("T3-13 [3C] /r+i/ (くり, おり) anti-2kHz-blast and palatal /i/ clarity", () => {
  for (const txt of ["くり", "おり"]) {
    const out = synthesizeDemonDm02(txt);
    const rows = parseDm02Bytes(out.dm02).rows;
    const iIdxs = rows.map((r, i) => (r.f0 > 0 && r.f2 > 2500 && r.constr < 0.2 ? i : -1)).filter((i) => i >= 0);
    assert.ok(iIdxs.length >= 3, `"${txt}" missing palatal /i/ rows`);
    const iStart = iIdxs[0] * 10;
    const iEnd = (iIdxs[iIdxs.length - 1] + 1) * 10;
    const rPow = segmentPowerSpectrum(out.pcm, Math.max(0, iStart - 30), iStart + 10);
    const iPow = segmentPowerSpectrum(out.pcm, iStart, iEnd);
    const blast = bandDb(rPow, 1600, 2300) - bandDb(iPow, 2500, 3800);
    const iClarity = bandDb(iPow, 2600, 3800) - bandDb(iPow, 1100, 1900);
    assert.ok(blast <= 8.0, `"${txt}" /r/ 1.6-2.3k blast above /i/=${blast.toFixed(2)} dB > 8.0 dB`);
    assert.ok(iClarity >= 10.0, `"${txt}" palatal /i/ clarity=${iClarity.toFixed(2)} dB < 10.0 dB`);
  }
});

test("T3-14 [3C] glottal aspirate /h/ (は, ひ) vs bilabial stop /p/ (ぱ, ぴ) non-collision", () => {
  const hi = synthesizeDemonDm02("ひ");
  const pi = synthesizeDemonDm02("ぴ");
  const rHi = parseDm02Bytes(hi.dm02).rows;
  const rPi = parseDm02Bytes(pi.dm02).rows;
  const uHi = findUnvoicedRuns(rHi);
  const uPi = findUnvoicedRuns(rPi);
  assert.ok(uHi.length >= 1 && uPi.length >= 1);
  const [hs, he] = uHi[0];
  const [ps, pe] = uPi[0];
  assert.ok((he - hs) * 10 >= 30, `/h/ duration=${(he - hs) * 10} ms < 30 ms`);
  const hPow = segmentPowerSpectrum(hi.pcm, hs * 10, he * 10);
  const pPow = segmentPowerSpectrum(pi.pcm, ps * 10, pe * 10);
  const hRatio = bandDb(hPow, 2000, 4500) - bandDb(hPow, 200, 800);
  const pRatio = bandDb(pPow, 2000, 4500) - bandDb(pPow, 200, 800);
  assert.ok(hRatio - pRatio >= 8.0, `/h/ vs /p/ on ひ/ぴ spectral diff=${(hRatio - pRatio).toFixed(2)} dB < 8.0 dB`);
  const hConstr = median(rHi.slice(hs, he).map((r) => r.constr));
  const pConstr = median(rPi.slice(ps, pe).map((r) => r.constr));
  assert.ok(hConstr >= 0.25 && hConstr < 0.50, `/h/ manner constr=${hConstr.toFixed(2)} outside [0.25, 0.50)`);
  assert.ok(pConstr >= 0.90, `/p/ manner constr=${pConstr.toFixed(2)} < 0.90`);
});

// ===========================================================================
// Suite 3D — Nasal + Rounded Vowel & Nasal Place Contrast (3 Tests)
// ===========================================================================

test("T3-15 [3D] alveolar の vs bilabial も: asymmetric F2 protection and mid-body preservation", () => {
  for (const [txtN, txtM] of [["の", "も"], ["あなの", "あまも"]]) {
    const outN = synthesizeDemonDm02(txtN);
    const outM = synthesizeDemonDm02(txtM);
    const rN = parseDm02Bytes(outN.dm02).rows;
    const rM = parseDm02Bytes(outM.dm02).rows;
    const nasN = rN.map((r, i) => (r.nasal > 0.35 ? i : -1)).filter((i) => i >= 0);
    const nasM = rM.map((r, i) => (r.nasal > 0.35 ? i : -1)).filter((i) => i >= 0);
    const nStart = nasN[nasN.length - 1] * 10 - 30;
    const mStart = nasM[nasM.length - 1] * 10 - 30;
    const pN = segmentPowerSpectrum(outN.pcm, Math.max(0, nStart), nStart + 60);
    const pM = segmentPowerSpectrum(outM.pcm, Math.max(0, mStart), mStart + 60);
    const nRel = bandDb(pN, 1500, 2400) - bandDb(pN, 200, 600);
    const mRel = bandDb(pM, 1500, 2400) - bandDb(pM, 200, 600);
    assert.ok(nRel - mRel >= 4.0, `${txtN} vs ${txtM} alveolar F2 margin=${(nRel - mRel).toFixed(2)} dB < 4.0 dB`);
    const midDip = bandDb(pN, 1000, 1600) - bandDb(pN, 200, 800);
    assert.ok(midDip >= -26.0, `${txtN} 1.0-1.6k mid-body drop=${midDip.toFixed(2)} dB < -26 dB`);
  }
});

test("T3-16 [3D] rounded /o/ HF air cut on の, こ vs bright unrounded ね, き", () => {
  const hfRel = (txt) => {
    const out = synthesizeDemonDm02(txt);
    const rows = parseDm02Bytes(out.dm02).rows;
    const vIdx = rows.map((r, i) => (r.f0 > 0 && r.nasal < 0.2 && r.constr < 0.2 ? i : -1)).filter((i) => i >= 0);
    const [t0, t1] = spanFromIndices(vIdx);
    const p = segmentPowerSpectrum(out.pcm, t0 + 10, Math.max(t0 + 25, t1 - 10));
    return bandDb(p, 4500, 12000) - bandDb(p, 200, 1000);
  };
  const darkO = Math.max(hfRel("の"), hfRel("こ"));
  const brightFront = Math.min(hfRel("ね"), hfRel("き"));
  assert.ok(brightFront - darkO >= 10.0, `Expected rounded /o/ >=10 dB darker in 4.5-12k than /e,i/, got diff=${(brightFront - darkO).toFixed(2)} dB`);
});

test("T3-17 [3D] nasal release transient (なの, まめ) without electric click", () => {
  for (const txt of ["なの", "まめ"]) {
    const out = synthesizeDemonDm02(txt);
    const rows = parseDm02Bytes(out.dm02).rows;
    const nas = rows.map((r, i) => (r.nasal > 0.35 ? i : -1)).filter((i) => i >= 0);
    const vow = rows.map((r, i) => (r.f0 > 0 && r.nasal < 0.15 && r.constr < 0.15 ? i : -1)).filter((i) => i >= 0);
    const nasRms = segRmsDb(out.pcm, nas[0] * 10, (nas[0] + 3) * 10);
    const vowRms = segRmsDb(out.pcm, vow[0] * 10, (vow[0] + 5) * 10);
    assert.ok(vowRms > nasRms + 3.0, `"${txt}" vowel RMS (${vowRms.toFixed(1)}) not > nasal (${nasRms.toFixed(1)}) + 3 dB`);
    const ac = measureAirCaress1D(out.pcm, out.sr);
    assert.equal(ac.electricClickFlag, false);
    assert.equal(ac.vacuumPauseFlag, false);
  }
});

// ===========================================================================
// Suite 3E — Voiced Obstruent + Microprosody + Place-Tracking Release (4 Tests)
// ===========================================================================

test("T3-18 [3E] voiced obstruent F0 microprosody dip (あが, あだ, あば — zero +4 Hz pitch spike!)", () => {
  // Non-flat anchor (340 Hz = 31% voiced rows, spread=3.05 st > 1.6 st) ensures flatPitchAmt === 0!
  // 0..40 lead | 40..140 e(340) | 140..200 sil | 200..290 a1(285) | 290..330 g(285) | 330..420 a2(285) | 420..460 tail
  const flatPcm = decodeDm02(buildDm02FromGestures([
    { ms: 100, sym: "e", f0: 340, driveDb: -27 },
    { ms: 60, sym: "sil" },
    { ms: 90, sym: "a", f0: 285, driveDb: -27 },
    { ms: 40, sym: "g", f0: 285, driveDb: -27 },
    { ms: 90, sym: "a", f0: 285, driveDb: -27 },
  ], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
  const x16Flat = decimate3LP(flatPcm);
  const fA1 = estimateFrameF0(flatPcm, 225, 265, DM02_SR, x16Flat).f0Hz;
  const fG = estimateFrameF0(flatPcm, 290, 330, DM02_SR, x16Flat).f0Hz;
  const fA2 = estimateFrameF0(flatPcm, 355, 395, DM02_SR, x16Flat).f0Hz;
  assert.ok(
    fG <= Math.min(fA1, fA2) - 1.0 && fG <= 0.5 * (fA1 + fA2) - 1.5,
    `Constant-F0 /a-g-a/ obstruent dip missing (must dip below BOTH neighbors): a1=${fA1.toFixed(1)}, g=${fG.toFixed(1)}, a2=${fA2.toFixed(1)}`
  );

  for (const txt of ["あが", "あだ", "あば"]) {
    const rows = parseDm02Bytes(resolveDemonDm02(txt)).rows;
    const cIdx = rows.map((r, i) => (r.f0 > 0 && r.constr > 0.2 ? i : -1)).filter((i) => i >= 0);
    assert.ok(cIdx.length >= 1, `"${txt}" missing voiced obstruent rows`);
    const prevF0 = rows[cIdx[0] - 1]?.f0 ?? rows[cIdx[0]].f0;
    const maxConF0 = Math.max(...cIdx.map((i) => rows[i].f0));
    assert.ok(maxConF0 <= prevF0 + 1.0, `"${txt}" resolver emitted upward consonant F0 spike: prev=${prevF0.toFixed(1)}, conMax=${maxConF0.toFixed(1)}`);
  }
});

test("T3-19 [3E] post-voiceless-stop F0 onset lift (あか, あた) vs post-voiced-stop (あが, あだ)", () => {
  for (const [vl, vd] of [["k", "g"], ["t", "d"]]) {
    // Non-flat anchor (340 Hz > 30% voiced rows, spread=3.36 st > 1.6 st) keeps flatPitchAmt === 0!
    // Voiceless: lead 40 | e 100 | sil 60 | a 80 | sil 60 | stop 30 | a 100 -> 2nd /a/ starts at 370 ms
    const pVl = decodeDm02(buildDm02FromGestures([
      { ms: 100, sym: "e", f0: 340 },
      { ms: 60, sym: "sil" },
      { ms: 80, sym: "a", f0: 280 },
      { ms: 60, sym: "sil" },
      { ms: 30, sym: vl },
      { ms: 100, sym: "a", f0: 280 },
    ], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
    // Voiced: lead 40 | e 100 | sil 60 | a 80 | obs 40 | a 100 -> 2nd /a/ starts at 320 ms
    const pVd = decodeDm02(buildDm02FromGestures([
      { ms: 100, sym: "e", f0: 340 },
      { ms: 60, sym: "sil" },
      { ms: 80, sym: "a", f0: 280 },
      { ms: 40, sym: vd, f0: 280 },
      { ms: 100, sym: "a", f0: 280 },
    ], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
    const x16Vl = decimate3LP(pVl);
    const x16Vd = decimate3LP(pVd);
    const vlOn = estimateFrameF0(pVl, 375, 405, DM02_SR, x16Vl).f0Hz;
    const vlMid = estimateFrameF0(pVl, 425, 455, DM02_SR, x16Vl).f0Hz;
    const vdOn = estimateFrameF0(pVd, 325, 355, DM02_SR, x16Vd).f0Hz;
    assert.ok(vlOn >= vlMid + 2.0 && vlOn <= vlMid + 14.0, `/${vl}+a/ onset lift=${(vlOn - vlMid).toFixed(1)} Hz outside [+2, +14] Hz`);
    assert.ok(vlOn > vdOn + 1.5, `Post-voiceless /${vl}/ onset (${vlOn.toFixed(1)}) not > post-voiced /${vd}/ onset (${vdOn.toFixed(1)}) + 1.5 Hz`);
  }
});

test("T3-20 [3E] place-tracking voiced release burst: labial あば < alveolar あだ & あば vs nasal あま release", () => {
  const probeC = (txt, isNasal = false) => {
    const out = synthesizeDemonDm02(txt);
    const rows = parseDm02Bytes(out.dm02).rows;
    const cIdx = rows.map((r, i) => (r.f0 > 0 && (isNasal ? r.nasal > 0.35 : r.constr > 0.2) ? i : -1)).filter((i) => i >= 0);
    assert.ok(cIdx.length >= 1, `Missing consonant in "${txt}"`);
    const t0 = cIdx[0] * 10;
    const tEnd = (cIdx[cIdx.length - 1] + 1) * 10;
    return {
      cloPow: segmentPowerSpectrum(out.pcm, t0, t0 + 40),
      relPow: segmentPowerSpectrum(out.pcm, tEnd - 5, tEnd + 12),
      stPow: segmentPowerSpectrum(out.pcm, tEnd + 35, tEnd + 75),
    };
  };
  const b = probeC("あば", false);
  const d = probeC("あだ", false);
  const m = probeC("あま", true);
  const cB = spectralCentroidHz(b.cloPow, 700, 4500);
  const cD = spectralCentroidHz(d.cloPow, 700, 4500);
  assert.ok(cB < cD - 180, `Expected cent(あば) < cent(あだ)-180 Hz, got b=${cB.toFixed(0)}, d=${cD.toFixed(0)}`);
  const bTilt = bandDb(b.cloPow, 700, 1400) - bandDb(b.cloPow, 2200, 4000);
  const dTilt = bandDb(d.cloPow, 700, 1400) - bandDb(d.cloPow, 2200, 4000);
  assert.ok(bTilt > dTilt + 2.5, `Expected labial /b/ lower tilt than alveolar /d/: bTilt=${bTilt.toFixed(2)}, dTilt=${dTilt.toFixed(2)}`);
  // Labial stop /b/ C->V release transient lift (2-5 kHz rel steady /a/) must exceed labial nasal /m/
  const bRelLift = bandDb(b.relPow, 2000, 5000) - bandDb(b.stPow, 2000, 5000);
  const mRelLift = bandDb(m.relPow, 2000, 5000) - bandDb(m.stPow, 2000, 5000);
  assert.ok(
    bRelLift - mRelLift >= 2.5,
    `Expected labial /b/ C->V release burst transient >= nasal /m/ + 2.5 dB in 2-5 kHz, got bLift=${bRelLift.toFixed(2)} vs mLift=${mRelLift.toFixed(2)} dB (diff=${(bRelLift - mRelLift).toFixed(2)})`
  );
});

test("T3-21 [3E] voiced fricatives (あざ, あじ): simultaneous voicing + HF turbulence + /z/ > /j/ brightness", () => {
  const aza = synthesizeDemonDm02("あざ");
  const aji = synthesizeDemonDm02("あじ");
  const aa = synthesizeDemonDm02("ああ");
  const getFric = (out) => {
    const rows = parseDm02Bytes(out.dm02).rows;
    const cIdx = rows.map((r, i) => (r.f0 > 0 && r.constr > 0.2 ? i : -1)).filter((i) => i >= 0);
    assert.ok(cIdx.length >= 2, `Expected voiced fricative rows (f0>0 & constr>0.2)`);
    return segmentPowerSpectrum(out.pcm, cIdx[0] * 10, (cIdx[cIdx.length - 1] + 1) * 10);
  };
  const pZ = getFric(aza);
  const pJ = getFric(aji);
  const pA = segmentPowerSpectrum(aa.pcm, 90, 170);
  const baseHf = bandDb(pA, 4000, 9000);
  assert.ok(bandDb(pZ, 4000, 9000) >= baseHf + 3.5, `/z/ 4-9 kHz turbulence below /a/+3.5 dB`);
  assert.ok(bandDb(pJ, 4000, 9000) >= baseHf + 3.5, `/j/ 4-9 kHz turbulence below /a/+3.5 dB`);
  const cZ = spectralCentroidHz(pZ, 2500, 9000);
  const cJ = spectralCentroidHz(pJ, 2500, 9000);
  assert.ok(cZ > cJ + 300, `Expected /z/ brighter than /j/: cZ=${cZ.toFixed(0)}, cJ=${cJ.toFixed(0)}`);
});

// ===========================================================================
// Suite 3F — Low-Drive Creak/Exhale vs Loud Phrase-Initial Orthogonality (4 Tests)
// ===========================================================================

test("T3-22 [3F] low-drive phrase-final /o/ (-41 dB, 245 Hz) engages subharmonic creak & breathy tilt", () => {
  // Non-flat anchor (310/340 Hz > 30% voiced rows) keeps flatPitchAmt === 0 so /o/ stays at exact 245 / 290 Hz!
  // 0..50 lead | 50..130 e(anchor) | 130..170 sil | 170..350 o(target) | 350..400 tail
  const softKo = decodeDm02(buildDm02FromGestures([
    { ms: 80, sym: "e", f0: 310, driveDb: -27 },
    { ms: 40, sym: "sil" },
    { ms: 180, sym: "o", f0: 245, driveDb: -41 },
  ], { leadMs: 50, tailMs: 50 }), { seed: 20260419 });
  const loudO = decodeDm02(buildDm02FromGestures([
    { ms: 80, sym: "e", f0: 340, driveDb: -27 },
    { ms: 40, sym: "sil" },
    { ms: 180, sym: "o", f0: 290, driveDb: -27 },
  ], { leadMs: 50, tailMs: 50 }), { seed: 20260419 });
  const pS = segmentPowerSpectrum(softKo, 200, 320, DM02_SR, 4096);
  const pL = segmentPowerSpectrum(loudO, 200, 320, DM02_SR, 4096);
  const subS = bandDb(pS, 75, 185, DM02_SR, 4096) - bandDb(pS, 215, 310, DM02_SR, 4096);
  const subL = bandDb(pL, 75, 185, DM02_SR, 4096) - bandDb(pL, 215, 310, DM02_SR, 4096);
  const tiltS = bandDb(pS, 1800, 4000, DM02_SR, 4096) - bandDb(pS, 200, 1000, DM02_SR, 4096);
  const tiltL = bandDb(pL, 1800, 4000, DM02_SR, 4096) - bandDb(pL, 200, 1000, DM02_SR, 4096);
  assert.ok(subS - subL >= 5.0 && subS > -22.0, `Expected subharmonic lift >=5 dB & > -22 dB, got soft=${subS.toFixed(2)}, loud=${subL.toFixed(2)}`);
  assert.ok(tiltL - tiltS >= 4.0, `Expected steeper low-drive tilt >=4 dB, got diff=${(tiltL - tiltS).toFixed(2)} dB`);
  assert.equal(measureAirCaress1D(softKo, DM02_SR).electricClickFlag, false);
});

test("T3-23 [3F] strict orthogonality: loud めが (-26..-30 dB) untouched by < -37 dB creak law", () => {
  const { dumb4 } = makeMegaTriad();
  const { eIdx, aIdx } = partitionMegaRows(dumb4.parsed.rows);
  for (const [nm, idxs] of [["e", eIdx], ["a", aIdx]]) {
    const [t0, t1] = spanFromIndices(idxs);
    const p = segmentPowerSpectrum(dumb4.pcm, t0, t1, DM02_SR, 4096);
    const sub = bandDb(p, 75, 185, DM02_SR, 4096) - bandDb(p, 215, 350, DM02_SR, 4096);
    const est = estimateFrameF0(dumb4.pcm, t0, t1);
    assert.ok(sub < -20.0, `Loud mega /${nm}/ subharmonic leakage=${sub.toFixed(2)} dB >= -20 dB`);
    assert.ok(est.corr > 0.70, `Loud mega /${nm}/ periodicity corr=${est.corr.toFixed(3)} <= 0.70`);
  }
});

test("T3-24 [3F] phrase-final soft こ decays organically into studio velvet room floor", () => {
  const kuri = synthesizeDemonDm02("めがくりくりのこ");
  const rows = parseDm02Bytes(kuri.dm02).rows;
  let lastAct = rows.length - 1;
  while (lastAct > 0 && rows[lastAct].driveDb <= -80) lastAct--;
  const fadeStartMs = Math.max(0, (lastAct - 4) * 10);
  let maxDrop = 0;
  let prev = segRmsDb(kuri.pcm, fadeStartMs, fadeStartMs + 10);
  for (let ms = fadeStartMs + 10; ms <= (lastAct + 1) * 10; ms += 10) {
    const cur = segRmsDb(kuri.pcm, ms, ms + 10);
    maxDrop = Math.max(maxDrop, prev - cur);
    prev = cur;
  }
  assert.ok(maxDrop < 18.0, `Abrupt cliff during final こ fade: maxDrop=${maxDrop.toFixed(2)} dB/10ms >= 18 dB`);
  const totalMs = (kuri.pcm.length / kuri.sr) * 1000;
  const tailRms = segRmsDb(kuri.pcm, totalMs - 60, totalMs - 10);
  assert.ok(tailRms >= -90.0 && tailRms <= -50.0, `Trailing studio room floor=${tailRms.toFixed(1)} dBFS outside [-90, -50] dBFS`);
});

test("T3-25 [3F] airtight voiceless stop closure (<=130 ms) vs continuous phrase-pause velvet room air", () => {
  const kuri = synthesizeDemonDm02("めがくりくりのこ");
  const rKuri = parseDm02Bytes(kuri.dm02).rows;
  const stops = findInteriorSilenceRuns(rKuri).filter(
    ([s, e]) => (e - s) * 10 <= 130 && e < rKuri.length && rKuri[e].f0 === 0 && rKuri[e].driveDb > -80 && rKuri[e].constr >= 0.70
  );
  assert.ok(stops.length >= 1, `Expected short voiceless stop closures in "めがくりくりのこ"`);
  const p95 = frameDynamics(kuri.pcm).p95;
  const [s0, s1] = stops[0];
  const midMs = ((s0 + s1) * 10) / 2;
  const stopHi = segBandRmsDb(kuri.pcm, midMs - 15, midMs + 15, 600, 14000);
  assert.ok(stopHi < -72.0 && stopHi <= p95 - 40.0, `Stop closure >600Hz=${stopHi.toFixed(1)} dBFS (p95=${p95.toFixed(1)}) not airtight`);

  const talk2 = synthesizeDemonDm02("おはよー、よくねむれた？またあしたも、おしゃべりしようね。");
  const rT2 = parseDm02Bytes(talk2.dm02).rows;
  // Clause-pause detector bridges F14 40-60 ms soft inhalation breath flanked by silence
  const pauses = findInteriorClausePauseRuns(rT2, 12);
  assert.ok(pauses.length >= 1, `Expected >=1 phrase pause in Talk2`);
  const [ps0, ps1] = pauses[0];
  const pauseRms = segRmsDb(talk2.pcm, ps0 * 10 + 30, ps1 * 10 - 30);
  const leadRms = segRmsDb(talk2.pcm, 10, 50);
  assert.ok(pauseRms > -88.0, `Interior phrase pause=${pauseRms.toFixed(1)} dBFS <= -88 dBFS`);
  assert.ok(leadRms > -88.0, `Lead room floor=${leadRms.toFixed(1)} dBFS <= -88 dBFS`);
  assert.equal(measureAirCaress1D(talk2.pcm, talk2.sr).vacuumPauseFlag, false);
});

// ===========================================================================
// Suite 3G — Local Laryngeal Aerodynamics & Causality (4 Tests)
// ===========================================================================

test("T3-26 [3G] driveSpread invariance (0 dB vs 12 dB): local aerodynamics replace global flatDriveAmt switch", () => {
  const prefix = [
    { ms: 60, sym: "m", f0: 310, driveDb: -28 },
    { ms: 90, sym: "e", f0: 295, driveDb: -28 },
    { ms: 90, sym: "a", f0: 270, driveDb: -28 },
  ];
  const pcmA = decodeDm02(buildDm02FromGestures(prefix, { leadMs: 50, tailMs: 50 }), { seed: 99 });
  const pcmB = decodeDm02(buildDm02FromGestures([
    ...prefix,
    { ms: 80, sym: "sil" },
    { ms: 120, sym: "o", f0: 245, driveDb: -40 },
  ], { leadMs: 50, tailMs: 50 }), { seed: 99 });
  let sq = 0, maxD = 0, cnt = 0;
  for (let ms = 60; ms < 270; ms += 10) {
    const d = Math.abs(segRmsDb(pcmA, ms, ms + 10) - segRmsDb(pcmB, ms, ms + 10));
    sq += d * d;
    if (d > maxD) maxD = d;
    cnt++;
  }
  const rmse = Math.sqrt(sq / cnt);
  assert.ok(rmse < 1.0 && maxD < 2.0, `Global flatDriveAmt leakage across prefix: RMSE=${rmse.toFixed(2)} dB, max|ΔRMS|=${maxD.toFixed(2)} dB`);
});

test("T3-27 [3G] concatenation invariance across phrase boundary (Phrase A + 160 ms sil + Phrase B)", () => {
  const evA = [{ ms: 60, sym: "m", f0: 325, driveDb: -28 }, { ms: 90, sym: "e", f0: 300, driveDb: -27 }, { ms: 80, sym: "a", f0: 270, driveDb: -29 }];
  // Widen evB pitch spread to 305/270 (2.11 st > 1.6 st) so standalone pB also has flatPitchAmt === 0
  const evB = [{ ms: 30, sym: "k" }, { ms: 70, sym: "u", f0: 305, driveDb: -30 }, { ms: 80, sym: "i", f0: 270, driveDb: -32 }];
  const pA = decodeDm02(buildDm02FromGestures(evA, { leadMs: 60, tailMs: 60 }), { seed: 77 });
  const pB = decodeDm02(buildDm02FromGestures(evB, { leadMs: 60, tailMs: 60 }), { seed: 77 });
  const pAB = decodeDm02(buildDm02FromGestures([...evA, { ms: 160, sym: "sil" }, ...evB], { leadMs: 60, tailMs: 60 }), { seed: 77 });
  const rmseA = thirdOctRmse(thirdOctProfile(segmentPowerSpectrum(pA, 60, 290)), thirdOctProfile(segmentPowerSpectrum(pAB, 60, 290)));
  // Phrase B starts at 60 + 230 + 160 = 450 ms
  const rmseB = thirdOctRmse(thirdOctProfile(segmentPowerSpectrum(pB, 60, 240)), thirdOctProfile(segmentPowerSpectrum(pAB, 450, 630)));
  assert.ok(rmseA < 1.5, `Phrase A shifted under concatenation: RMSE=${rmseA.toFixed(2)} dB >= 1.5`);
  assert.ok(rmseB < 1.5, `Phrase B shifted under concatenation: RMSE=${rmseB.toFixed(2)} dB >= 1.5`);
});

test("T3-28 [3G] unconditional onset ramp, laryngeal spin-down tail & stop-burst decay at driveSpread = 12 dB", () => {
  // 0..50 lead | 50..140 a (-26) | 140..220 sil | 220..250 k (-43) | 250..340 a (-28) | 340..420 sil | 420..520 o (-38)
  const dm02 = buildDm02FromGestures([
    { ms: 90, sym: "a", f0: 290, driveDb: -26 },
    { ms: 80, sym: "sil" },
    { ms: 30, sym: "k", driveDb: -43 },
    { ms: 90, sym: "a", f0: 280, driveDb: -28 },
    { ms: 80, sym: "sil" },
    { ms: 100, sym: "o", f0: 255, driveDb: -38 },
  ], { leadMs: 50, tailMs: 50 });
  const pcm = decodeDm02(dm02, { seed: 20260419 });
  const on10 = segRmsDb(pcm, 50, 60);
  const core = segRmsDb(pcm, 90, 120);
  assert.ok(core - on10 >= 3.0, `Onset ramp missing at driveSpread=12 dB: core(${core.toFixed(1)}) - first10ms(${on10.toFixed(1)}) < 3 dB`);
  const vowRms = segRmsDb(pcm, 290, 330);
  const spinTail = segRmsDb(pcm, 350, 370);
  assert.ok(spinTail > -68.0 && spinTail < vowRms - 6.0, `Laryngeal spin-down tail=${spinTail.toFixed(1)} dBFS outside (-68, ${(vowRms - 6).toFixed(1)})`);
  const kF0 = segRmsDb(pcm, 220, 230);
  const kF2 = segRmsDb(pcm, 240, 250);
  assert.ok(kF0 > kF2 + 2.0, `/k/ stop-burst exponential decay missing: f0=${kF0.toFixed(1)}, f2=${kF2.toFixed(1)}`);
});

test("T3-29 [3G] living dynamics |dRMS| on dynamic TTS + C^1 soft clipper & 20 Hz DC blocker under overdrive", () => {
  const talk1 = synthesizeDemonDm02("ねえねえ、きょうもいっしょにあそぼうよ？");
  const dyn = frameDynamics(talk1.pcm);
  assert.ok(dyn.medAbsDRmsDb >= 0.48 && dyn.medAbsDRmsDb <= 1.80, `Talk1 medAbsDRmsDb=${dyn.medAbsDRmsDb.toFixed(3)} outside [0.48, 1.80]`);

  const ovRows = Array.from({ length: 30 }, () => ({ f0: 310, driveDb: -20.0, f1: 950, f2: 1150, f3: 2900, nasal: 0, constr: 0, place: 0.5 }));
  const ovPcm = decodeDm02(buildDm02Bytes(ovRows), { seed: 20260419 });
  assertPcmBasics(ovPcm, 30 * DM02_HOP, "overdrive");
  let maxDx = 0;
  for (let i = 1; i < ovPcm.length; i++) maxDx = Math.max(maxDx, Math.abs(ovPcm[i] - ovPcm[i - 1]));
  assert.ok(maxDx < 0.35, `Overdrive sample derivative cliff: max|dx|=${maxDx.toFixed(3)} >= 0.35`);
  assert.equal(measureAirCaress1D(ovPcm, DM02_SR).electricClickFlag, false);
});

// ===========================================================================
// Suite 3H — Multi-AP Prosody + Phonology Combinatorial Interactions (4 Tests)
// ===========================================================================

test("T3-30 [3H] おう->おー and えい->えー long-vowel coalescence combined with AP prosody", () => {
  const rows1 = parseDm02Bytes(resolveDemonDm02("きょうもあそぼうよ")).rows.filter((r) => r.f0 > 0);
  // Dynamically skip leading palatal /y/ (f2 > 2200) and isolate the coalesced /o:/ nucleus before /m/ (nasal > 0.25)
  let startKyo = 0;
  while (startKyo < rows1.length && rows1[startKyo].f2 > 2200) startKyo++;
  let endKyo = startKyo;
  while (endKyo < rows1.length && rows1[endKyo].nasal < 0.25 && rows1[endKyo].constr < 0.20) endKyo++;
  const kyoRows = rows1.slice(startKyo, endKyo);
  assert.ok(kyoRows.length >= 4, `Expected >=4 coalesced /o:/ rows in "きょう", got ${kyoRows.length}`);
  const maxF2Kyo = Math.max(...kyoRows.map((r) => r.f2));
  assert.ok(maxF2Kyo < 1550, `"きょう" failed おう->おー coalescence: max(f2)=${maxF2Kyo.toFixed(0)} Hz >= 1550`);

  const rows2 = parseDm02Bytes(resolveDemonDm02("せんせい")).rows.filter((r) => r.f0 > 0 && r.nasal < 0.2);
  const seiRows = rows2.slice(Math.floor(rows2.length / 2));
  const minF1Sei = Math.min(...seiRows.map((r) => r.f1));
  assert.ok(minF1Sei > 600, `"せんせい" failed えい->えー coalescence: min(f1)=${minF1Sei.toFixed(0)} Hz <= 600`);
});

test("T3-31 [3H] Tokyo high-vowel devoicing (あした, すきです) + consecutive-devoicing guard (くくり)", () => {
  // In あした (a-sh-[i]-t-a), devoicing /i/ leaves strictly 2 voiced spans (あ and た), not 3!
  const rAshita = parseDm02Bytes(resolveDemonDm02("あした")).rows;
  let vSpansAshita = 0, inV = false;
  for (const r of rAshita) {
    if (r.f0 > 0) { if (!inV) { vSpansAshita++; inV = true; } } else inV = false;
  }
  assert.ok(vSpansAshita <= 2, `"あした" failed /i/ devoicing between sh..t: found ${vSpansAshita} voiced spans (expected <=2)`);

  const rSuki = parseDm02Bytes(resolveDemonDm02("すきです")).rows;
  const actSuki = rSuki.filter((r) => r.driveDb > -80);
  const vFracSuki = actSuki.filter((r) => r.f0 > 0).length / Math.max(1, actSuki.length);
  assert.ok(vFracSuki < 0.62, `"すきです" high-vowel devoicing missing: wire vFrac=${vFracSuki.toFixed(2)} >= 0.62`);

  const rKukuri = parseDm02Bytes(resolveDemonDm02("くくり")).rows;
  const actK = rKukuri.filter((r) => r.driveDb > -80);
  const vFracK = actK.filter((r) => r.f0 > 0).length / Math.max(1, actK.length);
  assert.ok(vFracK >= 0.40, `"くくり" over-devoiced consecutive high vowels: wire vFrac=${vFracK.toFixed(2)} < 0.40`);
});

test("T3-32 [3H] moraic ん place assimilation (あんま / あんな / あんか) across vowel context", () => {
  const probe = (txt) => {
    const out = synthesizeDemonDm02(txt);
    const rows = parseDm02Bytes(out.dm02).rows;
    // Isolate first nasal run (the moraic ん)
    const nas = [];
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].nasal > 0.35) nas.push(i);
      else if (nas.length > 0) break;
    }
    assert.ok(nas.length >= 2, `Missing moraic ん rows in "${txt}"`);
    const p = segmentPowerSpectrum(out.pcm, nas[0] * 10, (nas[nas.length - 1] + 1) * 10);
    return {
      place: median(nas.map((i) => rows[i].place)),
      f2: median(nas.map((i) => rows[i].f2)),
      bandMid: bandDb(p, 1300, 2300),
    };
  };
  const m = probe("あんま");
  const n = probe("あんな");
  const k = probe("あんか");
  assert.ok(m.place <= 0.25, `"あんま" ん place=${m.place.toFixed(2)} > 0.25`);
  assert.ok(n.place >= 0.55 && n.f2 > 1650, `"あんな" ん place=${n.place.toFixed(2)}, f2=${n.f2.toFixed(0)}`);
  assert.ok(k.place >= 0.25 && k.place <= 0.55, `"あんか" ん place=${k.place.toFixed(2)} outside [0.25, 0.55]`);
  assert.ok(n.bandMid >= m.bandMid + 3.0, `Acoustic 1.3-2.3k あんな (${n.bandMid.toFixed(1)}) - あんま (${m.bandMid.toFixed(1)}) < 3.0 dB`);
});

test("T3-33 [3H] multi-clause AP reset + clause breath + question-vs-declarative contrast", () => {
  const out = synthesizeDemonDm02("おはよー、よくねむれた？またあしたも、おしゃべりしようね。");
  const rows = parseDm02Bytes(out.dm02).rows;
  // Split at longest interior sentence pause (F14-breath-aware pause detection)
  const pauses = findInteriorClausePauseRuns(rows, 10);
  assert.ok(pauses.length >= 2, `Expected >=2 clause pauses in Talk2, got ${pauses.length}`);
  const midPause = pauses.find(([s, e]) => s > rows.length * 0.25 && s < rows.length * 0.65) || pauses[0];
  const c1V = rows.slice(0, midPause[0]).filter((r) => r.f0 > 0);
  const c2V = rows.slice(midPause[1]).filter((r) => r.f0 > 0);
  const c1Last = c1V[c1V.length - 1].f0;
  const c1Prev = c1V[Math.max(0, c1V.length - 10)].f0;
  assert.ok(12 * Math.log2(c1Last / c1Prev) >= 1.5, `Clause 1 (？) failed +1.5 st rise: ${c1Prev.toFixed(1)} -> ${c1Last.toFixed(1)} Hz`);
  const c2Peak = Math.max(...c2V.slice(0, Math.max(8, Math.floor(c2V.length / 2))).map((r) => r.f0));
  const c2End = c2V[c2V.length - 1].f0;
  const c2FinalStart = c2V[Math.max(0, c2V.length - 10)].f0;
  assert.ok(12 * Math.log2(c2Peak / c2End) >= 1.5, `Clause 2 (。) failed -1.5 st decline: peak=${c2Peak.toFixed(1)}, end=${c2End.toFixed(1)} Hz`);
  assert.ok(c2End <= c2FinalStart + 5.0, `Clause 2 (。) spiked upward at end: ${c2FinalStart.toFixed(1)} -> ${c2End.toFixed(1)} Hz`);
  assert.equal(measureAirCaress1D(out.pcm, out.sr).vacuumPauseFlag, false);
});

// ===========================================================================
// Suite 3I — Pure-JS Synthetic Multi-Mora WTW Roundtrip (3 Tests)
// ===========================================================================

let _synthWtwCache = null;
function getSynthWtw() {
  if (_synthWtwCache) return _synthWtwCache;
  const pcmIn = synthMultiMoraTestWaveform();
  const dm02A = encodeDm02(pcmIn, DM02_SR);
  const dm02B = encodeDm02(pcmIn, DM02_SR);
  const pcmOutA = decodeDm02(dm02A, { seed: 20260419 });
  const pcmOutB = decodeDm02(dm02B, { seed: 20260419 });
  _synthWtwCache = { pcmIn, dm02A, dm02B, pcmOutA, pcmOutB, parsed: parseDm02Bytes(dm02A) };
  return _synthWtwCache;
}

test("T3-34 [3I] pure-JS synthetic multi-mora WTW roundtrip: 8 B/10 ms wire, determinism & Air-Caress", () => {
  const w = getSynthWtw();
  assertDm02Wire(w.dm02A, 70, "synthWTW");
  assertPcmBasics(w.pcmOutA, w.parsed.rows.length * DM02_HOP, "synthWTW");
  assert.ok(w.dm02A.equals(w.dm02B));
  assert.deepEqual(w.pcmOutA, w.pcmOutB);
  const ac = measureAirCaress1D(w.pcmOutA, DM02_SR);
  assert.equal(ac.electricClickFlag, false, `synthWTW electricClickFlag=true (crest=${ac.cochlearClickCrest.toFixed(2)}, jerk=${ac.jerkToVelRatio.toFixed(2)})`);
  assert.equal(ac.vacuumPauseFlag, false, `synthWTW vacuumPauseFlag=true`);
});

test("T3-35 [3I] WTW F12 anti-regression: quiet /o/ F2/F0 stability, zero /u/ false nasal, true /m/ & /sh/ tracking", () => {
  const { rows } = getSynthWtw().parsed;
  // 1) Quiet breathy /o/ (rows 55..69)
  const oVoiced = rows.slice(55, 70).filter((r) => r.f0 > 0);
  assert.ok(oVoiced.length >= 6, `Quiet /o/ lost voicing: only ${oVoiced.length} voiced rows`);
  const lowF2Frac = oVoiced.filter((r) => r.f2 < 1750).length / oVoiced.length;
  assert.ok(lowF2Frac >= 0.80, `Quiet /o/ F2 runaway: only ${(100 * lowF2Frac).toFixed(0)}% < 1750 Hz (maxF2=${Math.max(...oVoiced.map((r) => r.f2)).toFixed(0)})`);
  let maxDf0 = 0;
  for (let i = 1; i < oVoiced.length; i++) maxDf0 = Math.max(maxDf0, Math.abs(oVoiced[i].f0 - oVoiced[i - 1].f0));
  assert.ok(maxDf0 < 25, `Quiet /o/ F0 octave spike: max|Δf0|=${maxDf0.toFixed(1)} Hz/frame >= 25`);

  // 2) Soft close /u/ (rows 31..41)
  const uRows = rows.slice(31, 42).filter((r) => r.f0 > 0);
  assert.ok(uRows.length >= 5, `Soft /u/ lost voicing: ${uRows.length} rows`);
  const medUNas = median(uRows.map((r) => r.nasal));
  assert.ok(medUNas < 0.20, `Soft /u/ false-nasal trigger: median(nasal)=${medUNas.toFixed(3)} >= 0.20`);

  // 3) True bilabial /m/ (rows 45..51)
  const mRows = rows.slice(45, 52).filter((r) => r.f0 > 0);
  const medMNas = median(mRows.map((r) => r.nasal));
  assert.ok(medMNas >= 0.45, `True bilabial /m/ under-tracked: median(nasal)=${medMNas.toFixed(3)} < 0.45`);

  // 4) Unvoiced /sh/ (rows 20..28)
  const shUnv = rows.slice(20, 29).filter((r) => r.f0 === 0 && r.driveDb > -80).length;
  assert.ok(shUnv >= 6, `Unvoiced /sh/ under-tracked: ${shUnv} rows < 6`);
});

test("T3-36 [3I] WTW decoded glottal & cascade vocal-tract health (FormantContrast, HIR 3.5-5.5k, ResKurt)", () => {
  // Pure-JS synthetic loud /e/ + /a/ (400 ms) roundtripped through encodeDm02 -> decodeDm02
  const sr = DM02_SR;
  const n = Math.round(0.42 * sr);
  const sig = new Float32Array(n);
  const rng = mulberry32(12345);
  const renderV = (t0, t1, f0, formants) => {
    const i0 = Math.round((t0 * sr) / 1000), i1 = Math.round((t1 * sr) / 1000);
    let ph = 0;
    const tmp = new Float64Array(i1 - i0);
    let e = 0;
    for (let i = 0; i < tmp.length; i++) {
      ph += (2 * Math.PI * f0) / sr;
      let v = 0;
      for (let h = 1; h <= 22; h++) {
        const f = h * f0;
        let g = Math.pow(h, -1.0);
        for (const [fc, bw] of formants) g /= Math.hypot(1 - (f / fc) ** 2, (f * bw) / (fc * fc));
        v += g * Math.sin(h * ph);
      }
      tmp[i] = v + (rng() * 2 - 1) * 0.01;
      e += tmp[i] * tmp[i];
    }
    const sc = 0.05 / Math.sqrt(e / tmp.length + 1e-18);
    for (let i = 0; i < tmp.length; i++) sig[i0 + i] = tmp[i] * sc;
  };
  renderV(30, 200, 300, [[720, 90], [2740, 170], [3450, 230]]);
  renderV(200, 390, 270, [[950, 100], [1480, 150], [3120, 220]]);
  const out = decodeDm02(encodeDm02(sig, sr), { seed: 20260419 });
  const fc = measureCepstralFormantContrastDb(out, sr);
  const hir = measureHirBandDb(out, 3500, 5500, sr);
  const { resKurt } = measureGlottalKurtosis(out, sr);
  assert.ok(fc >= 17.5, `WTW FormantContrast=${fc.toFixed(2)} dB < 17.5 dB`);
  assert.ok(hir >= 1.5, `WTW HIR 3.5-5.5 kHz=${hir.toFixed(2)} dB < 1.5 dB`);
  assert.ok(resKurt >= 4.2, `WTW LPC ResKurt=${resKurt.toFixed(2)} < 4.2`);
});
