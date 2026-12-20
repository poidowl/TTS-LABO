/**
 * test/e2e/dm02_e2e_tier4.test.mjs
 *
 * Tier 4 — Real-World Full-Utterance Workload & System Invariant E2E Suite (32 tests).
 * Exercises 9 diverse Japanese workloads (W1..W9 x 2 tests = 18) plus 14 cross-workload
 * system invariants (T4-19..T4-32) strictly through public APIs and self-contained pure-JS DSP.
 *
 * Zero recorded audio. Zero neural weights. Zero external dependencies. 100% deterministic.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  DM02_HEADER_BYTES,
  DM02_ROW_BYTES,
  DM02_SR,
  DM02_HOP,
  DM02_F0_MIN,
  DM02_F0_MAX,
  parseDm02Bytes,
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
const RESOLVER_PATH = path.join(REPO_ROOT, "neon/dm01/demon_dm02_resolver.mjs");

// ---------------------------------------------------------------------------
// Master 9-Workload Table (W1..W9)
// ---------------------------------------------------------------------------

const WORKLOADS = [
  { id: "W1", label: "mega", text: "めが", parityText: null },
  { id: "W2", label: "kurikuri", text: "めがくりくりのこ", parityText: null },
  { id: "W3", label: "talk1", text: "ねえねえ、きょうもいっしょにあそぼうよ？", parityText: "ねえねえ、今日も一緒に遊ぼうよ？" },
  { id: "W4", label: "talk2", text: "おはよー、よくねむれた？またあしたも、おしゃべりしようね。", parityText: "おはよう、よく眠れた？また明日もおしゃべりしようね。" },
  { id: "W5", label: "cafe_kanji", text: "今日はいい天気ですね。カフェラテをください。", parityText: "きょうはいいてんきですね。かふぇらてをください。" },
  { id: "W6", label: "casual_gem", text: "こんにちは、ちょっとまってね。", parityText: "こんにちわ、ちょっとまってね。" },
  { id: "W7", label: "moraic_n_fric", text: "あんま、あんな、あんか。ざわざわした風だね。", parityText: "あんま、あんな、あんか。ざわざわしたかぜだね。" },
  { id: "W8", label: "fast_polite_dev", text: "あしたは、すきな本をよみます。", parityText: "あしたわ、すきなほんをよみます。" },
  { id: "W9", label: "ext_katakana_q", text: "ふぁんとむ・てぃーてぃーえす、しぇあしていい？", parityText: null },
];
const W_BY_ID = Object.fromEntries(WORKLOADS.map((w) => [w.id, w]));

// ---------------------------------------------------------------------------
// Self-Contained Pure-JS DSP Measurement Helpers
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

function mean(arr) {
  const f = arr.filter(Number.isFinite);
  return f.length ? f.reduce((a, b) => a + b, 0) / f.length : NaN;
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

function assertDm02Wire(buf, label = "dm02") {
  const parsed = parseDm02Bytes(buf);
  assert.equal(buf.length, DM02_HEADER_BYTES + parsed.rows.length * DM02_ROW_BYTES, `${label}: wire byte length`);
  assert.equal(parsed.version, 1, `${label}: version`);
  assert.equal(parsed.sr, 48000, `${label}: sr`);
  assert.equal(parsed.hop, 480, `${label}: hop`);
  assert.ok(parsed.rows.length >= 10, `${label}: too few rows (${parsed.rows.length})`);
  for (const r of parsed.rows) {
    if (r.f0 > 0) assert.ok(r.f0 >= DM02_F0_MIN && r.f0 <= DM02_F0_MAX, `${label}: f0=${r.f0} out of bounds`);
  }
  return parsed;
}

function assertPcmBasics(pcm, expectedLen, label = "pcm") {
  assert.ok(pcm instanceof Float32Array, `${label}: Float32Array`);
  assert.equal(pcm.length, expectedLen, `${label}: sample length`);
  let peak = 0, sum = 0;
  for (let i = 0; i < pcm.length; i++) {
    const v = pcm[i];
    assert.ok(Number.isFinite(v), `${label}: non-finite at ${i}`);
    const a = Math.abs(v);
    if (a > peak) peak = a;
    sum += v;
  }
  assert.ok(peak >= 0.02 && peak <= 0.99, `${label}: peak=${peak.toFixed(4)} outside [0.02, 0.99]`);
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
  const re = new Float64Array(nfft), im = new Float64Array(nfft);
  let nFr = 0;
  for (let s = i0; s + winLen <= i1 || nFr === 0; s += hop) {
    re.fill(0); im.fill(0);
    const L = Math.min(winLen, i1 - s);
    for (let j = 0; j < L; j++) re[j] = pcm[s + j] * (0.5 - 0.5 * Math.cos((2 * Math.PI * j) / Math.max(1, L - 1)));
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
  for (let k = b0; k <= b1; k++) { wSum += k * df * pow[k]; pSum += pow[k]; }
  return pSum > 1e-20 ? wSum / pSum : NaN;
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
  const NFFT = 4096, half = NFFT >> 1, df = sr / NFFT;
  const re = new Float64Array(NFFT), im = new Float64Array(NFFT);
  const M = Math.min(L, NFFT);
  let winSq = 0;
  for (let i = 0; i < M; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / Math.max(1, M - 1));
    re[i] = pcm[i0 + i] * w;
    winSq += w * w;
  }
  fftInPlace(re, im, false);
  const b0 = clamp(Math.floor(fLo / df), 1, half);
  const b1 = clamp(Math.ceil(fHi / df), b0, half);
  let pwr = 0;
  for (let k = b0; k <= b1; k++) pwr += (k === 0 || k === half ? 1 : 2) * (re[k] * re[k] + im[k] * im[k]);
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
  let meanVal = 0;
  for (let i = 0; i < L; i++) {
    const v = len > 0 ? x16[clamp(s0 + i, 0, len - 1)] : 0;
    buf[i] = v;
    meanVal += v;
  }
  meanVal /= L;
  const ra = new Float64Array(N), ia = new Float64Array(N);
  const rb = new Float64Array(N), ib = new Float64Array(N);
  const cs = new Float64Array(L + 1);
  for (let i = 0; i < L; i++) {
    const v = buf[i] - meanVal;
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

const THIRD_OCT = [...Array.from({ length: 19 }, (_, i) => 200 * Math.pow(2, i / 3)), 14500];
const HANN_960 = Float64Array.from({ length: 960 }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / 959));
const HANN_1920 = Float64Array.from({ length: 1920 }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / 1919));

function analyzeWorkloadPcm(pcm, sr = DM02_SR) {
  const WIN = 1920, HOP = 480, NFFT = 4096, half = NFFT >> 1, df = sr / NFFT;
  const nF = Math.max(0, Math.floor((pcm.length - WIN) / HOP) + 1);
  const x16 = decimate3LP(pcm);
  const lev = new Float64Array(nF);
  const f0Arr = new Float64Array(nF);
  const apArr = new Float64Array(nF);
  for (let f = 0; f < nF; f++) {
    const s0 = f * HOP;
    let sq = 0;
    for (let i = 0; i < WIN; i++) sq += pcm[s0 + i] * pcm[s0 + i];
    lev[f] = 10 * Math.log10(sq / WIN + 1e-16);
    const y = yinFrame16k(x16, Math.round((s0 + (WIN >> 1)) / 3));
    f0Arr[f] = y.f0;
    apArr[f] = y.ap;
  }
  const p95 = nF ? quantile(lev, 0.95) : -120;
  const act = new Uint8Array(nF), voiced = new Uint8Array(nF);
  const actLevs = [], vF0 = [];
  let nAct = 0, nV = 0;
  for (let f = 0; f < nF; f++) {
    if (lev[f] > p95 - 35 && lev[f] > -75) {
      act[f] = 1; nAct++; actLevs.push(lev[f]);
      if (apArr[f] < 0.25 && f0Arr[f] >= 75 && f0Arr[f] <= 800) {
        voiced[f] = 1; nV++;
      }
    }
  }
  // 2-pass octave-jump correction against running median (matching metrics77.py:282-288)
  const lf = new Float64Array(nF);
  for (let f = 0; f < nF; f++) lf[f] = voiced[f] ? Math.log2(f0Arr[f]) : NaN;
  for (let pass = 0; pass < 2; pass++) {
    for (let f = 0; f < nF; f++) {
      if (!voiced[f]) continue;
      const nb = [];
      for (let j = Math.max(0, f - 10); j <= Math.min(nF - 1, f + 10); j++) if (voiced[j]) nb.push(lf[j]);
      if (nb.length >= 5) {
        const m = median(nb);
        if (lf[f] - m > 0.75) lf[f] -= 1;
        else if (m - lf[f] > 0.75) lf[f] += 1;
      }
    }
  }
  for (let f = 0; f < nF; f++) {
    if (voiced[f]) {
      f0Arr[f] = Math.pow(2, lf[f]);
      vF0.push(f0Arr[f]);
    }
  }

  // 10 ms frame RMS for |dRMS|
  const n10 = Math.floor(pcm.length / HOP);
  const rms10 = new Float64Array(n10);
  for (let f = 0; f < n10; f++) {
    let sq = 0;
    for (let i = 0; i < HOP; i++) sq += pcm[f * HOP + i] * pcm[f * HOP + i];
    rms10[f] = 10 * Math.log10(sq / HOP + 1e-16);
  }
  const p95_10 = n10 ? quantile(rms10, 0.95) : -120;
  const dRms = [];
  for (let f = 1; f < n10; f++) {
    if (rms10[f] > p95_10 - 35 && rms10[f - 1] > p95_10 - 35 && rms10[f] > -75) {
      dRms.push(Math.abs(rms10[f] - rms10[f - 1]));
    }
  }

  // Voiced spectrum, formant contrast, HIR 3.5-5.5k, 20 ms Hann active spectral flux (WIN_FLUX=960, NFFT=1024)
  const avgP = new Float64Array(half + 1);
  const re = new Float64Array(NFFT), im = new Float64Array(NFFT);
  const NFFT_FLUX = 1024, halfF = NFFT_FLUX >> 1, dfF = sr / NFFT_FLUX;
  const reF = new Float64Array(NFFT_FLUX), imF = new Float64Array(NFFT_FLUX);
  const Lc = Math.floor(0.002 * sr);
  const fcVals = [], hirVals = [], fluxVals = [];
  const factor = Math.pow(2, 1 / 6);
  let prevBand = null;
  let prevF = -10;
  const unvHfPow = [];
  const actTotPow = [];

  for (let f = 0; f < nF; f++) {
    if (!act[f]) continue;
    re.fill(0); im.fill(0);
    const s0 = f * HOP;
    for (let i = 0; i < WIN; i++) re[i] = pcm[s0 + i] * HANN_1920[i];
    fftInPlace(re, im, false);
    const P = new Float64Array(half + 1);
    let tot = 0, hf = 0;
    for (let k = 0; k <= half; k++) {
      const pk = re[k] * re[k] + im[k] * im[k];
      P[k] = pk;
      const fq = k * df;
      if (fq >= 200 && fq <= 12000) tot += pk;
      if (fq >= 3500 && fq <= 8500) hf += pk;
    }
    actTotPow.push(tot);
    if (!voiced[f]) unvHfPow.push(hf);

    // 20 ms Hann window (WIN_FLUX=960, 10 ms hop) 20-band 1/3-oct flux across active speech (Survey 2/3 parity)
    if (lev[f] > p95 - 30 && lev[f] > -70) {
      reF.fill(0); imF.fill(0);
      const s20 = s0 + 480;
      for (let i = 0; i < 960; i++) reF[i] = pcm[s20 + i] * HANN_960[i];
      fftInPlace(reF, imF, false);
      const curBand = new Float64Array(THIRD_OCT.length);
      for (let bi = 0; bi < THIRD_OCT.length; bi++) {
        const fc = THIRD_OCT[bi];
        const b0 = clamp(Math.floor(fc / factor / dfF), 0, halfF);
        const b1 = clamp(Math.ceil((fc * factor) / dfF), b0, halfF);
        let s = 0;
        for (let k = b0; k <= b1; k++) s += reF[k] * reF[k] + imF[k] * imF[k];
        curBand[bi] = 10 * Math.log10(s + 1e-18);
      }
      if (prevBand && f === prevF + 1) {
        let sq = 0;
        for (let bi = 0; bi < curBand.length; bi++) { const d = curBand[bi] - prevBand[bi]; sq += d * d; }
        fluxVals.push(Math.sqrt(sq / curBand.length));
      }
      prevBand = curBand;
      prevF = f;
    }

    if (voiced[f]) {
      for (let k = 0; k <= half; k++) avgP[k] += P[k];
      // Cepstral FormantContrast
      const cre = new Float64Array(NFFT), cim = new Float64Array(NFFT);
      for (let k = 0; k <= half; k++) {
        const v = 10 * Math.log10(P[k] + 1e-12);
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
      fcVals.push(quantile(res, 0.95) - quantile(res, 0.05));

      // HIR 3.5-5.5 kHz
      const f0 = f0Arr[f];
      const hw = Math.max(1, Math.round((0.2 * f0) / df));
      let hs = 0, vs = 0;
      for (let k = 1; k * f0 < 5500; k++) {
        if (k * f0 < 3500) continue;
        const ch = Math.round((k * f0) / df);
        const cv = Math.round(((k + 0.5) * f0) / df);
        for (let d = -hw; d <= hw; d++) {
          hs += P[clamp(ch + d, 0, half)];
          vs += P[clamp(cv + d, 0, half)];
        }
      }
      hirVals.push(10 * Math.log10((hs + 1e-18) / (vs + 1e-18)));
    }
  }

  let piriDropDb = NaN, airRebDb = NaN;
  if (nV > 0) {
    const ltas = new Float64Array(half + 1);
    for (let k = 0; k <= half; k++) ltas[k] = 10 * Math.log10(avgP[k] / nV + 1e-20);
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
      const fq = k * df;
      if (fq >= 6500 && fq <= 8200 && ps[k] < cmin) cmin = ps[k];
      if (fq >= 3500 && fq <= 6200 && ps[k] > piriMax) piriMax = ps[k];
      if (fq >= 8500 && fq <= 14500 && ps[k] > airMax) airMax = ps[k];
    }
    piriDropDb = piriMax - cmin;
    airRebDb = airMax - cmin;
  }

  const vSt = vF0.map((f) => 12 * Math.log2(f / 100));
  const totActSum = actTotPow.reduce((a, b) => a + b, 0) + 1e-18;
  const unvHfSum = unvHfPow.reduce((a, b) => a + b, 0) + 1e-24;
  return {
    vFrac: nAct > 0 ? nV / nAct : NaN,
    dynRangeDb: actLevs.length >= 4 ? quantile(actLevs, 0.95) - quantile(actLevs, 0.10) : NaN,
    medAbsDRmsDb: median(dRms),
    voicedFluxDb: median(fluxVals),
    formantContrastDb: median(fcVals),
    hir3555Db: median(hirVals),
    piriDropDb,
    airRebDb,
    f0IqrSt: vSt.length >= 4 ? quantile(vSt, 0.75) - quantile(vSt, 0.25) : NaN,
    unvHfShareDb: 10 * Math.log10(unvHfSum / totActSum),
  };
}

function findUnvoicedRuns(rows) {
  const runs = [];
  for (let i = 0; i < rows.length;) {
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
  for (let i = lo; i <= hi;) {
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

function splitSentences(rows) {
  // Clause-pause detector bridges F14 40-60 ms soft inhalation breath flanked by silence
  const pauses = findInteriorClausePauseRuns(rows, 12);
  if (!pauses.length) return [rows];
  const lens = pauses.map(([s, e]) => e - s);
  const maxLen = Math.max(...lens);
  const minLen = Math.min(...lens);
  let splits;
  if (maxLen > minLen) {
    // Split ONLY on sentence-level pauses (strictly longest interior pauses) so 140-160 ms F14 comma pauses never false-split
    const thresh = Math.max(14, maxLen - (maxLen - minLen >= 3 ? 1 : 0));
    const sentPauses = pauses.filter(([s, e]) => (e - s) >= thresh);
    splits = sentPauses.length
      ? sentPauses
      : [pauses.reduce((best, p) => ((p[1] - p[0]) > (best[1] - best[0]) ? p : best))];
  } else {
    // All pauses equal length (e.g. single sentence pause): split at the middle pause
    splits = [pauses[Math.floor((pauses.length - 1) / 2)]];
  }
  const out = [];
  let prev = 0;
  for (const [s, e] of splits) {
    out.push(rows.slice(prev, s));
    prev = e;
  }
  out.push(rows.slice(prev));
  return out.filter((seg) => seg.some((r) => r.f0 > 0));
}

const JS_RE_KEYWORDS = new Set([
  "return", "throw", "case", "typeof", "void", "delete",
  "in", "of", "yield", "await", "else", "do", "new", "instanceof",
]);
const JS_CTRL_PARENS = new Set(["if", "while", "for", "with"]);
const JS_RE_OP_CHARS = new Set("([{,;=?:!&|^+-*%<>~}".split(""));

function isJsIdentStart(ch) {
  const c = ch.charCodeAt(0);
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || ch === "_" || ch === "$";
}

function isJsIdentPart(ch) {
  const c = ch.charCodeAt(0);
  return isJsIdentStart(ch) || (c >= 48 && c <= 57);
}

function stripJsComments(src) {
  let out = "";
  const n = src.length;
  let state = "code";
  let inReClass = false;
  let prevKind = "start";
  let prevIdent = "";
  let prevNonWs = "";
  const parenStack = [];
  const tmplBraceStack = [];

  for (let i = 0; i < n;) {
    const ch = src[i];
    const nxt = i + 1 < n ? src[i + 1] : "";
    if (state === "code") {
      if (ch === "/" && nxt === "/") {
        state = "line";
        out += "  ";
        i += 2;
        continue;
      }
      if (ch === "/" && nxt === "*") {
        state = "block";
        out += "  ";
        i += 2;
        continue;
      }
      if (ch === "/" && (prevKind === "start" || prevKind === "op" || prevKind === "kw_re" || prevKind === "ctrl_paren")) {
        state = "regex";
        inReClass = false;
        out += ch;
        prevNonWs = ch;
        i++;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === "`") {
        state = ch;
        out += ch;
        prevNonWs = ch;
        prevIdent = "";
        i++;
        continue;
      }
      if (isJsIdentStart(ch)) {
        let j = i + 1;
        while (j < n && isJsIdentPart(src[j])) j++;
        const ident = src.slice(i, j);
        out += ident;
        if (prevNonWs === ".") {
          prevKind = "val";
          prevIdent = "";
        } else if (JS_RE_KEYWORDS.has(ident)) {
          prevKind = "kw_re";
          prevIdent = ident;
        } else {
          prevKind = "ident";
          prevIdent = ident;
        }
        prevNonWs = ident[ident.length - 1];
        i = j;
        continue;
      }
      if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
        out += ch;
        i++;
        continue;
      }
      if ((ch === "+" && nxt === "+") || (ch === "-" && nxt === "-")) {
        out += ch + nxt;
        prevKind = (prevKind === "ident" || prevKind === "val") ? "val" : "op";
        prevIdent = "";
        prevNonWs = nxt;
        i += 2;
        continue;
      }
      if (ch === "(") {
        parenStack.push(JS_CTRL_PARENS.has(prevIdent));
        out += ch;
        prevKind = "op";
        prevIdent = "";
        prevNonWs = ch;
        i++;
        continue;
      }
      if (ch === ")") {
        const isCtrl = parenStack.length ? parenStack.pop() : false;
        out += ch;
        prevKind = isCtrl ? "ctrl_paren" : "val";
        prevIdent = "";
        prevNonWs = ch;
        i++;
        continue;
      }
      if (ch === "{") {
        if (tmplBraceStack.length) tmplBraceStack[tmplBraceStack.length - 1]++;
        out += ch;
        prevKind = "op";
        prevIdent = "";
        prevNonWs = ch;
        i++;
        continue;
      }
      if (ch === "}") {
        out += ch;
        if (tmplBraceStack.length) {
          tmplBraceStack[tmplBraceStack.length - 1]--;
          if (tmplBraceStack[tmplBraceStack.length - 1] === 0) {
            tmplBraceStack.pop();
            state = "`";
            prevIdent = "";
            prevNonWs = ch;
            i++;
            continue;
          }
        }
        prevKind = "op";
        prevIdent = "";
        prevNonWs = ch;
        i++;
        continue;
      }
      out += ch;
      prevKind = (JS_RE_OP_CHARS.has(ch) || ch === "/") ? "op" : "val";
      prevIdent = "";
      prevNonWs = ch;
      i++;
    } else if (state === "line") {
      if (ch === "\n") {
        state = "code";
        out += "\n";
      } else {
        out += " ";
      }
      i++;
    } else if (state === "block") {
      if (ch === "*" && nxt === "/") {
        state = "code";
        out += "  ";
        i += 2;
        continue;
      }
      out += ch === "\n" ? "\n" : " ";
      i++;
    } else if (state === "regex") {
      out += ch;
      if (ch === "\\" && i + 1 < n) {
        out += nxt;
        i += 2;
        continue;
      }
      if (ch === "[") inReClass = true;
      else if (ch === "]") inReClass = false;
      else if (ch === "/" && !inReClass) { state = "code"; prevKind = "val"; prevIdent = ""; prevNonWs = "/"; }
      else if (ch === "\n") { state = "code"; prevKind = "op"; prevIdent = ""; }
      i++;
    } else if (state === "`") {
      if (ch === "\\" && i + 1 < n) {
        out += ch + nxt;
        i += 2;
        continue;
      }
      if (ch === "$" && nxt === "{") {
        out += "${";
        tmplBraceStack.push(1);
        state = "code";
        prevKind = "op";
        prevIdent = "";
        prevNonWs = "{";
        i += 2;
        continue;
      }
      out += ch;
      if (ch === "`") { state = "code"; prevKind = "val"; prevIdent = ""; prevNonWs = ch; }
      i++;
    } else {
      out += ch;
      if (ch === "\\" && i + 1 < n) {
        out += nxt;
        i += 2;
        continue;
      }
      if (ch === state) { state = "code"; prevKind = "val"; prevIdent = ""; prevNonWs = ch; }
      i++;
    }
  }
  if (state === "block") {
    throw new Error("Unclosed /* block comment in resolver source");
  }
  return out;
}

const CODEC_REALPATH = fs.realpathSync(path.join(REPO_ROOT, "neon/dm01/dm02_body_codec.mjs"));

function auditResolverTree(entryPath) {
  const visited = new Set();
  const queue = [fs.realpathSync(entryPath)];
  const files = [];
  let totalLines = 0;
  const sideImpRe = /\bimport\s*["']([^"']+)["']/g;
  const fromImpRe = /\bimport\b(?:\s*(?=[*{])|\s+)(?:\{[^};]*\}|[^;"'])*?\bfrom\s*["']([^"']+)["']/g;
  const reexpRe = /\bexport(?:\s*\*(?:\s*as\s+(?:[\w$]+|["'][^"']+["']))?|\s*\{[^};]*\})\s*from\s*["']([^"']+)["']/g;
  while (queue.length) {
    const cur = queue.shift();
    if (visited.has(cur)) continue;
    visited.add(cur);
    const raw = fs.readFileSync(cur, "utf8");
    const lines = raw.trimEnd().split(/\r?\n/).length;
    let code;
    let unclosedComment = false;
    try {
      code = stripJsComments(raw);
    } catch {
      unclosedComment = true;
      code = raw;
    }
    const imports = [
      ...[...code.matchAll(sideImpRe)].map((m) => m[1]),
      ...[...code.matchAll(fromImpRe)].map((m) => m[1]),
      ...[...code.matchAll(reexpRe)].map((m) => m[1]),
    ];
    const missingImports = [];
    totalLines += lines;
    for (const sp of imports) {
      const cleanSp = sp.replace(/[?#].*$/, "");
      if (cleanSp.startsWith("./") || cleanSp.startsWith("../")) {
        const tgt = path.resolve(path.dirname(cur), cleanSp);
        if (fs.existsSync(tgt) && fs.statSync(tgt).isFile()) {
          const real = fs.realpathSync(tgt);
          if (real !== CODEC_REALPATH) queue.push(real);
        } else {
          missingImports.push(sp);
        }
      }
    }
    files.push({ filePath: cur, raw, code, lines, imports, missingImports, unclosedComment });
  }
  return { totalLines, files };
}

const _wCache = new Map();
function getWorkload(id) {
  if (_wCache.has(id)) return _wCache.get(id);
  const w = W_BY_ID[id];
  const res = synthesizeDemonDm02(w.text);
  const parsed = parseDm02Bytes(res.dm02);
  const ac = measureAirCaress1D(res.pcm, res.sr);
  const stats = analyzeWorkloadPcm(res.pcm, res.sr);
  const entry = { ...w, ...res, parsed, ac, stats };
  _wCache.set(id, entry);
  return entry;
}

// ===========================================================================
// Per-Workload End-to-End Tests (T4-01..T4-18 — 9 Workloads x 2 Tests)
// ===========================================================================

for (let idx = 0; idx < WORKLOADS.length; idx++) {
  const w = WORKLOADS[idx];
  const oddNum = String(idx * 2 + 1).padStart(2, "0");
  test(`T4-${oddNum} [${w.id} ${w.label}] wire bitrate, PCM safety, determinism & Air-Caress 1D`, () => {
    const resA = getWorkload(w.id);
    const resB = synthesizeDemonDm02(w.text);
    const p = assertDm02Wire(resA.dm02, `${w.id}:${w.label}`);
    assertPcmBasics(resA.pcm, p.rows.length * DM02_HOP, `${w.id}:${w.label}`);
    assert.ok(resA.dm02.equals(resB.dm02), `${w.id}: non-deterministic DM02 bytes`);
    assert.deepEqual(resA.pcm, resB.pcm, `${w.id}: non-deterministic PCM`);
    assert.equal(resA.ac.electricClickFlag, false, `${w.id}: electricClickFlag=true (crest=${resA.ac.cochlearClickCrest.toFixed(2)}, jerk=${resA.ac.jerkToVelRatio.toFixed(2)})`);
    assert.equal(resA.ac.vacuumPauseFlag, false, `${w.id}: vacuumPauseFlag=true (pauseFloor=${resA.ac.pauseFloorRelDb})`);
  });
}

test("T4-02 [W1 mega] workload-specific acoustic, phonological & prosodic fidelity", () => {
  const w = getWorkload("W1");
  const rows = w.parsed.rows;
  const eIdx = rows.map((r, i) => (r.f0 > 0 && r.nasal < 0.2 && r.constr < 0.2 && r.f2 > 2200 ? i : -1)).filter((i) => i >= 0);
  const gIdx = rows.map((r, i) => (r.f0 > 0 && r.nasal < 0.2 && r.constr >= 0.2 ? i : -1)).filter((i) => i >= 0);
  const aIdx = rows.map((r, i) => (r.f0 > 0 && r.nasal < 0.2 && r.constr < 0.2 && r.f1 > 800 ? i : -1)).filter((i) => i >= 0);
  assert.ok(eIdx.length >= 3 && gIdx.length >= 2 && aIdx.length >= 3);
  const medE = median(eIdx.map((i) => rows[i].f0));
  const medA = median(aIdx.map((i) => rows[i].f0));
  const aLast = rows[aIdx[aIdx.length - 1]].f0;
  const aStart = rows[aIdx[0]].f0;
  assert.ok(medA < medE - 15, `W1 falling F0 failed: medE=${medE.toFixed(1)}, medA=${medA.toFixed(1)}`);
  assert.ok(aLast <= aStart + 5, `W1 /a/ end jump: ${aStart.toFixed(1)} -> ${aLast.toFixed(1)} Hz`);
  const eRms = segRmsDb(w.pcm, eIdx[0] * 10, (eIdx[eIdx.length - 1] + 1) * 10);
  const gRms = segRmsDb(w.pcm, gIdx[0] * 10, (gIdx[gIdx.length - 1] + 1) * 10);
  const aRms = segRmsDb(w.pcm, aIdx[0] * 10, (aIdx[aIdx.length - 1] + 1) * 10);
  assert.ok(aRms - eRms >= -5.0 && aRms - eRms <= -0.5, `W1 aRms-eRms=${(aRms - eRms).toFixed(2)} dB outside [-5, -0.5]`);
  assert.ok(gRms - eRms >= -8.0, `W1 gRms-eRms=${(gRms - eRms).toFixed(2)} dB < -8`);
  const pE = segmentPowerSpectrum(w.pcm, eIdx[0] * 10, (eIdx[eIdx.length - 1] + 1) * 10);
  const pA = segmentPowerSpectrum(w.pcm, aIdx[0] * 10, (aIdx[aIdx.length - 1] + 1) * 10);
  assert.ok(bandDb(pE, 2400, 3200) - bandDb(pE, 1100, 1800) >= 5.0, `W1 /e/ 2.8k bell missing`);
  assert.ok(bandDb(pA, 900, 1800) - bandDb(pA, 2400, 3200) >= 12.0, `W1 /a/ 1.4k jaw peak missing`);
});

test("T4-04 [W2 kurikuri] workload-specific acoustic, phonological & prosodic fidelity", () => {
  const w = getWorkload("W2");
  const rows = w.parsed.rows;
  assert.ok(rows.length >= 110, `W2 nRows=${rows.length} < 110`);
  const uRuns = findUnvoicedRuns(rows);
  // Expect at most 3 unvoiced /k/ bursts (zero unvoiced /r/ blasts -> would be 5 runs!)
  assert.ok(uRuns.length <= 3, `W2 has ${uRuns.length} unvoiced runs (>3 implies unvoiced /r/ blasts!)`);
  const vRows = rows.filter((r) => r.f0 > 0);
  const q1F0 = median(vRows.slice(0, Math.floor(vRows.length / 4)).map((r) => r.f0));
  const lastF0 = vRows[vRows.length - 1].f0;
  assert.ok(lastF0 < q1F0 - 15, `W2 declarative tail did not fall: q1=${q1F0.toFixed(1)}, last=${lastF0.toFixed(1)}`);
  assert.ok(w.stats.medAbsDRmsDb >= 0.48 && w.stats.medAbsDRmsDb <= 1.80, `W2 medAbsDRmsDb=${w.stats.medAbsDRmsDb.toFixed(3)}`);
  assert.ok(w.stats.dynRangeDb >= 20.0, `W2 dynRangeDb=${w.stats.dynRangeDb.toFixed(2)} < 20`);
  assert.ok(w.stats.voicedFluxDb >= 3.2, `W2 voicedFluxDb=${w.stats.voicedFluxDb.toFixed(2)} < 3.2`);
});

test("T4-06 [W3 talk1] workload-specific acoustic, phonological & prosodic fidelity", () => {
  const w = getWorkload("W3");
  const rows = w.parsed.rows;
  const uRuns = findUnvoicedRuns(rows);
  const longestSh = uRuns.sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0];
  assert.ok(longestSh && (longestSh[1] - longestSh[0]) >= 10, `W3 geminate /sh/ < 100 ms: ${longestSh ? (longestSh[1] - longestSh[0]) * 10 : 0} ms`);
  // Zero dead silence immediately before /sh/
  const beforeSh = rows[Math.max(0, longestSh[0] - 1)];
  assert.ok(beforeSh.driveDb > -80, `W3 dead silence row directly before geminate /sh/ in いっしょ`);
  const shPow = segmentPowerSpectrum(w.pcm, longestSh[0] * 10 + 5, longestSh[1] * 10 - 5);
  const shCent = spectralCentroidHz(shPow, 1000, 10000);
  assert.ok(shCent >= 3700 && shCent <= 4700, `W3 /sh/ centroid=${shCent.toFixed(0)} Hz outside [3700, 4700]`);
  // Question rise at end
  const vRows = rows.filter((r) => r.f0 > 0);
  const riseSt = 12 * Math.log2(vRows[vRows.length - 1].f0 / vRows[Math.max(0, vRows.length - 10)].f0);
  assert.ok(riseSt >= 1.5, `W3 final ？ rise=${riseSt.toFixed(2)} st < 1.5 st`);
  assert.ok(w.stats.dynRangeDb >= 21.0, `W3 dynRangeDb=${w.stats.dynRangeDb.toFixed(2)} < 21`);
  assert.ok(w.stats.medAbsDRmsDb >= 0.48 && w.stats.medAbsDRmsDb <= 1.80, `W3 medAbsDRmsDb=${w.stats.medAbsDRmsDb.toFixed(3)}`);
  assert.ok(w.stats.vFrac >= 0.52 && w.stats.vFrac <= 0.78, `W3 vFrac=${w.stats.vFrac.toFixed(3)} outside [0.52, 0.78]`);
});

test("T4-08 [W4 talk2] workload-specific acoustic, phonological & prosodic fidelity", () => {
  const w = getWorkload("W4");
  const rows = w.parsed.rows;
  const pauses = findInteriorClausePauseRuns(rows, 10);
  assert.ok(pauses.length >= 2, `W4 expected >=2 interior clause pauses >=100 ms, got ${pauses.length}`);
  const sents = splitSentences(rows);
  assert.ok(sents.length >= 2, `W4 expected >=2 sentences`);
  const s1V = sents[0].filter((r) => r.f0 > 0);
  const s2V = sents[sents.length - 1].filter((r) => r.f0 > 0);
  const qRise = 12 * Math.log2(s1V[s1V.length - 1].f0 / s1V[Math.max(0, s1V.length - 10)].f0);
  assert.ok(qRise >= 1.5, `W4 sent-1 ？ rise=${qRise.toFixed(2)} st < 1.5 st`);
  const s2Peak = Math.max(...s2V.slice(0, Math.max(8, Math.floor(s2V.length / 2))).map((r) => r.f0));
  const s2Decl = 12 * Math.log2(s2Peak / s2V[s2V.length - 1].f0);
  assert.ok(s2Decl >= 1.5, `W4 sent-2 。 decline=${s2Decl.toFixed(2)} st < 1.5 st`);
  assert.ok(w.stats.f0IqrSt >= 2.2 && w.stats.f0IqrSt <= 6.0, `W4 F0 IQR=${w.stats.f0IqrSt.toFixed(2)} st outside [2.2, 6.0]`);
  assert.ok(w.stats.dynRangeDb >= 22.0, `W4 dynRangeDb=${w.stats.dynRangeDb.toFixed(2)} < 22`);
  assert.ok(w.stats.medAbsDRmsDb >= 0.48 && w.stats.medAbsDRmsDb <= 1.80, `W4 medAbsDRmsDb=${w.stats.medAbsDRmsDb.toFixed(3)}`);
  assert.ok(w.stats.vFrac >= 0.52 && w.stats.vFrac <= 0.78, `W4 vFrac=${w.stats.vFrac.toFixed(3)} outside [0.52, 0.78]`);
  assert.ok(w.ac.pauseFloorRelDb >= -65 && w.ac.pauseFloorRelDb <= -40, `W4 pauseFloorRelDb=${w.ac.pauseFloorRelDb} outside [-65, -40]`);
});

test("T4-10 [W5 cafe_kanji] workload-specific acoustic, phonological & prosodic fidelity", () => {
  const w = getWorkload("W5");
  const kanaRows = parseDm02Bytes(resolveDemonDm02(w.parityText)).rows.length;
  const rows = w.parsed.rows;
  assert.ok(rows.length >= 220, `W5 nRows=${rows.length} < 220 (kanji dropped!)`);
  assert.ok(Math.abs(rows.length - kanaRows) / kanaRows <= 0.15, `W5 kanji len (${rows.length}) differs >15% from kana (${kanaRows})`);
  // Sentence 2 declarative decline & /s/ high-band energy present
  const sents = splitSentences(rows);
  const s2V = sents[sents.length - 1].filter((r) => r.f0 > 0);
  const s2Peak = Math.max(...s2V.slice(0, Math.max(8, Math.floor(s2V.length / 2))).map((r) => r.f0));
  assert.ok(12 * Math.log2(s2Peak / s2V[s2V.length - 1].f0) >= 1.0, `W5 sent-2 declarative decline missing`);
  const uRuns = findUnvoicedRuns(rows);
  const sCents = uRuns.filter(([s, e]) => e - s >= 4).map(([s, e]) => spectralCentroidHz(segmentPowerSpectrum(w.pcm, s * 10, e * 10), 1000, 12000));
  assert.ok(sCents.some((c) => c >= 6000 && c <= 8000), `W5 missing /s/ 6.3-7.8 kHz sibilant (got [${sCents.map((c) => c.toFixed(0)).join(",")}])`);
});

test("T4-12 [W6 casual_gem] workload-specific acoustic, phonological & prosodic fidelity", () => {
  const w = getWorkload("W6");
  const rows = w.parsed.rows;
  const silRuns = findInteriorSilenceRuns(rows);
  // Two single geminate stop closures (ちょっと, まって) in 90..180 ms preceding unvoiced plosive/affricate bursts
  const gemStops = silRuns.filter(
    ([s, e]) => (e - s) >= 9 && (e - s) <= 18 && e < rows.length && rows[e].f0 === 0 && rows[e].driveDb > -80 && rows[e].constr >= 0.70
  );
  assert.ok(gemStops.length >= 2, `W6 expected >=2 geminate stop closures (90..180 ms), got ${gemStops.length}`);
  // こんにちは -> こんにちわ: inspect rows strictly BEFORE the first clause-pause span (never swallowing ちょ or post-は breath!)
  const clausePauses = findInteriorClausePauseRuns(rows, 10);
  assert.ok(clausePauses.length >= 1, `W6 missing clause pause after "こんにちは、"`);
  const firstClauseEnd = clausePauses[0][0];
  const konClause = rows.slice(0, firstClauseEnd);
  const konUnvRuns = findUnvoicedRuns(konClause);
  // Expect 2 unvoiced runs (k in こ, ch in ち) in こんにちわ — NOT 3 (k + ch + h)!
  assert.ok(konUnvRuns.length <= 2, `W6 "こんにちは" emitted ${konUnvRuns.length} unvoiced runs (は leaked as /h/ instead of わ!)`);
  const vRows = rows.filter((r) => r.f0 > 0);
  const peak = Math.max(...vRows.slice(0, Math.floor(vRows.length / 2)).map((r) => r.f0));
  const endF0 = vRows[vRows.length - 1].f0;
  const preEnd = vRows[Math.max(0, vRows.length - 10)].f0;
  assert.ok(12 * Math.log2(peak / endF0) >= 1.0, `W6 declarative decline missing`);
  assert.ok(endF0 <= preEnd + 6.0, `W6 declarative final mora spiked up: ${preEnd.toFixed(1)} -> ${endF0.toFixed(1)} Hz`);
  assert.ok(w.stats.dynRangeDb >= 20.0, `W6 dynRangeDb=${w.stats.dynRangeDb.toFixed(2)} < 20`);
});

test("T4-14 [W7 moraic_n_fric] workload-specific acoustic, phonological & prosodic fidelity", () => {
  const w = getWorkload("W7");
  const rows = w.parsed.rows;
  const kanaLen = parseDm02Bytes(resolveDemonDm02(w.parityText)).rows.length;
  assert.ok(Math.abs(rows.length - kanaLen) / kanaLen <= 0.15, `W7 kanji 風 dropped: len=${rows.length} vs kana=${kanaLen}`);
  // Collect first 3 nasal clusters (あんま, あんな, あんか)
  const nasPlaces = [];
  for (let i = 0; i < rows.length;) {
    if (rows[i].nasal > 0.35) {
      const s = i;
      while (i < rows.length && rows[i].nasal > 0.35) i++;
      nasPlaces.push(median(rows.slice(s, i).map((r) => r.place)));
    } else i++;
  }
  assert.ok(nasPlaces.length >= 3, `W7 expected >=3 nasal clusters, got ${nasPlaces.length}`);
  const first3 = nasPlaces.slice(0, 3);
  assert.ok(Math.min(...first3) <= 0.25 && Math.max(...first3) >= 0.55, `W7 moraic ん place assimilation missing: [${first3.map((x) => x.toFixed(2)).join(", ")}]`);
  const sents = splitSentences(rows);
  const s2V = sents[sents.length - 1].filter((r) => r.f0 > 0);
  const s2Peak = Math.max(...s2V.slice(0, Math.max(6, Math.floor(s2V.length / 2))).map((r) => r.f0));
  assert.ok(12 * Math.log2(s2Peak / s2V[s2V.length - 1].f0) >= 1.0, `W7 sent-2 declarative decline missing`);
});

test("T4-16 [W8 fast_polite_dev] workload-specific acoustic, phonological & prosodic fidelity", () => {
  const w = getWorkload("W8");
  const rows = w.parsed.rows;
  const kanaLen = parseDm02Bytes(resolveDemonDm02(w.parityText)).rows.length;
  assert.ok(Math.abs(rows.length - kanaLen) / kanaLen <= 0.15, `W8 kanji 本 dropped: len=${rows.length} vs kana=${kanaLen}`);
  assert.ok(w.stats.vFrac >= 0.48 && w.stats.vFrac <= 0.75, `W8 triple-devoiced vFrac=${w.stats.vFrac.toFixed(3)} outside [0.48, 0.75]`);
  const uRuns = findUnvoicedRuns(rows);
  const sCents = uRuns.filter(([s, e]) => e - s >= 4).map(([s, e]) => spectralCentroidHz(segmentPowerSpectrum(w.pcm, s * 10, e * 10), 1000, 12000));
  assert.ok(sCents.some((c) => c >= 6200 && c <= 8000), `W8 missing /s/ centroid 6.3-7.8 kHz (got [${sCents.map((c) => c.toFixed(0)).join(",")}])`);
  const vRows = rows.filter((r) => r.f0 > 0);
  const peak = Math.max(...vRows.slice(0, Math.floor(vRows.length / 2)).map((r) => r.f0));
  assert.ok(12 * Math.log2(peak / vRows[vRows.length - 1].f0) >= 1.0, `W8 declarative decline missing`);
});

test("T4-18 [W9 ext_katakana_q] workload-specific acoustic, phonological & prosodic fidelity", () => {
  const w = getWorkload("W9");
  const moras = kanaToMoras(w.text).filter((m) => m.type === "mora");
  assert.ok(moras.length >= 13, `W9 expected >=13 moras (extended katakana preserved), got ${moras.length}`);
  assert.ok(w.parsed.rows.length >= 200, `W9 nRows=${w.parsed.rows.length} < 200`);
  assert.equal(w.ac.electricClickFlag, false, `W9 middle-dot/extended-kana click!`);
  const vRows = w.parsed.rows.filter((r) => r.f0 > 0);
  const rise = 12 * Math.log2(vRows[vRows.length - 1].f0 / vRows[Math.max(0, vRows.length - 10)].f0);
  assert.ok(rise >= 1.5, `W9 final ？ rise=${rise.toFixed(2)} st < 1.5 st`);
});

// ===========================================================================
// Cross-Workload System-Level Invariants (T4-19..T4-32 — 14 Tests)
// ===========================================================================

test("T4-19 [SYS] resolver EQ-free & ultra-thin architectural contract (<=250 lines, zero spectral overrides)", () => {
  const { totalLines, files } = auditResolverTree(RESOLVER_PATH);
  assert.ok(totalLines <= 250, `Resolver tree (${files.length} file(s)) exceeds 250-line ceiling: total=${totalLines}`);
  const rootFile = files[0];
  assert.ok(
    rootFile.imports.some((s) => s.replace(/[?#].*$/, "") === "./dm02_body_codec.mjs"),
    `Resolver must import ./dm02_body_codec.mjs`
  );
  const eqRe = /evalDemonBody|biquad|fft|stft|poleDb|fantHpc|airPsd|hnr|formant|canyon|angelAir|piriform|chinkAlpha|resM1/i;
  const formantRe = /\b(?:f1|f2|f3|nasal|constr|place)\s*:|\.\s*(?:f1|f2|f3|nasal|constr|place)\b|["'`](?:f1|f2|f3|nasal|constr|place)["'`]|\{(?:(?:[^{}()\[\];]|\([^()]*\)|\[[^\[\]]*\])*,)?\s*(?:f1|f2|f3|nasal|constr|place)\s*[,}]|\b(?:get|set)\s+(?:f1|f2|f3|nasal|constr|place)\s*\(/;
  for (const f of files) {
    assert.equal(f.unclosedComment, false, `${path.basename(f.filePath)} has unclosed /* block comment`);
    assert.equal(f.missingImports.length, 0, `${path.basename(f.filePath)} has missing relative import(s): ${f.missingImports.join(", ")}`);
    assert.ok(!eqRe.test(f.code), `${path.basename(f.filePath)} contains forbidden spectral/DSP token`);
    assert.ok(!formantRe.test(f.code), `${path.basename(f.filePath)} contains manual formant/tract override`);
    assert.ok(!/\bimport\s*\(/.test(f.code), `${path.basename(f.filePath)} contains forbidden dynamic import()`);
    for (const imp of f.imports) {
      const cleanImp = imp.replace(/[?#].*$/, "");
      assert.ok(cleanImp.startsWith("./") || cleanImp.startsWith("../"), `Non-relative import: ${imp}`);
      assert.ok(!/manifold|pca|koe_codec|fs01|dm01_codec|air_caress/i.test(cleanImp), `Forbidden import: ${imp}`);
    }
  }
});

test("T4-20 [SYS] cross-workload living dynamics (|dRMS|, DynR, vFlux) across W2-W9", () => {
  const ws = ["W2", "W3", "W4", "W5", "W6", "W7", "W8", "W9"].map(getWorkload);
  const medDrms = median(ws.map((w) => w.stats.medAbsDRmsDb));
  const meanDr = mean(ws.map((w) => w.stats.dynRangeDb));
  const meanFlux = mean(ws.map((w) => w.stats.voicedFluxDb));
  assert.ok(medDrms >= 0.48 && medDrms <= 1.80, `Cross-workload median |dRMS|=${medDrms.toFixed(3)} outside [0.48, 1.80]`);
  assert.ok(meanDr >= 22.0, `Cross-workload mean DynR=${meanDr.toFixed(2)} dB < 22.0 dB`);
  assert.ok(meanFlux >= 3.2, `Cross-workload mean vFlux=${meanFlux.toFixed(2)} dB/10ms < 3.2`);
});

test("T4-21 [SYS] cross-workload vocal-tract FormantContrast & 3.5-5.5 kHz HIR across W2-W8", () => {
  const ws = ["W2", "W3", "W4", "W5", "W6", "W7", "W8"].map(getWorkload);
  const meanFc = mean(ws.map((w) => w.stats.formantContrastDb));
  const meanHir = mean(ws.map((w) => w.stats.hir3555Db));
  assert.ok(meanFc >= 17.0, `Cross-workload mean FormantContrast=${meanFc.toFixed(2)} dB < 17.0 dB`);
  assert.ok(meanHir >= 1.4, `Cross-workload mean HIR 3.5-5.5 kHz=${meanHir.toFixed(2)} dB < 1.4 dB`);
});

test("T4-22 [SYS] cross-workload piriform canyon depth & softened organic air rebound across W2-W8", () => {
  for (const id of ["W2", "W3", "W4", "W5", "W6", "W7", "W8"]) {
    const { piriDropDb, airRebDb } = getWorkload(id).stats;
    assert.ok(piriDropDb >= 12.0, `${id} piriDropDb=${piriDropDb.toFixed(2)} dB < 12.0`);
    assert.ok(airRebDb >= 7.5 && airRebDb <= 16.0, `${id} airRebDb=${airRebDb.toFixed(2)} dB outside [7.5, 16.0]`);
  }
});

test("T4-23 [SYS] global declarative vs interrogative prosody separation", () => {
  for (const id of ["W1", "W2", "W5", "W6", "W7", "W8"]) {
    const vRows = getWorkload(id).parsed.rows.filter((r) => r.f0 > 0);
    const peak = Math.max(...vRows.slice(0, Math.max(4, Math.floor(vRows.length / 2))).map((r) => r.f0));
    const endF0 = vRows[vRows.length - 1].f0;
    const preEnd = vRows[Math.max(0, vRows.length - 11)].f0;
    assert.ok(12 * Math.log2(peak / endF0) >= 1.0, `Declarative ${id} failed >=1 st fall (peak=${peak.toFixed(1)}, end=${endF0.toFixed(1)})`);
    assert.ok(endF0 <= preEnd + 6.0, `Declarative ${id} final-mora end-spike: ${preEnd.toFixed(1)} -> ${endF0.toFixed(1)} Hz (+${(endF0 - preEnd).toFixed(1)} Hz)`);
  }
  for (const id of ["W3", "W9"]) {
    const vRows = getWorkload(id).parsed.rows.filter((r) => r.f0 > 0);
    const rise = 12 * Math.log2(vRows[vRows.length - 1].f0 / vRows[Math.max(0, vRows.length - 10)].f0);
    assert.ok(rise >= 1.5, `Question ${id} failed >=1.5 st rise (got ${rise.toFixed(2)} st)`);
  }
});

test("T4-24 [SYS] multi-sentence AP reset & F0 diversity (W4, W5, W7 — anti-drone)", () => {
  for (const id of ["W4", "W5", "W7"]) {
    const sents = splitSentences(getWorkload(id).parsed.rows);
    assert.ok(sents.length >= 2, `${id}: expected >=2 sentences, got ${sents.length}`);
    const s1V = sents[0].filter((r) => r.f0 > 0);
    const s2V = sents[1].filter((r) => r.f0 > 0);
    const s1Trail = median(s1V.slice(Math.max(0, s1V.length - 12), Math.max(1, s1V.length - 4)).map((r) => r.f0));
    const s2On = Math.max(...s2V.slice(0, Math.min(10, s2V.length)).map((r) => r.f0));
    assert.ok(12 * Math.log2(s2On / s1Trail) >= 1.0, `${id} sent-2 onset (${s2On.toFixed(1)}) did not reset +1 st above sent-1 trail (${s1Trail.toFixed(1)})`);
  }
  assert.ok(getWorkload("W4").stats.f0IqrSt >= 2.4, `W4 F0 IQR=${getWorkload("W4").stats.f0IqrSt.toFixed(2)} st < 2.4 st`);
});

test("T4-25 [SYS] sibilant energy enrichment on sibilant workloads vs sibilant-free kurikuri", () => {
  const base = getWorkload("W2").stats.unvHfShareDb;
  for (const id of ["W3", "W4", "W5", "W8", "W9"]) {
    const share = getWorkload(id).stats.unvHfShareDb;
    assert.ok(share >= base + 6.0, `${id} unvoiced 3.5-8.5k share (${share.toFixed(2)} dB) not >= W2 (${base.toFixed(2)} dB) + 6 dB`);
  }
});

test("T4-26 [SYS] speaking-rate scaling contract (speed = 0.8, 1.0, 1.25) on Talk1 & Talk2", () => {
  for (const id of ["W3", "W4"]) {
    const txt = W_BY_ID[id].text;
    const sSlow = synthesizeDemonDm02(txt, { speed: 0.8 });
    const sMid = getWorkload(id);
    const sFast = synthesizeDemonDm02(txt, { speed: 1.25 });
    for (const [sp, out] of [[0.8, sSlow], [1.25, sFast]]) {
      assertDm02Wire(out.dm02, `${id}@${sp}`);
      const ac = measureAirCaress1D(out.pcm, out.sr);
      assert.equal(ac.electricClickFlag, false, `${id}@${sp} click`);
      assert.equal(ac.vacuumPauseFlag, false, `${id}@${sp} vacuum`);
    }
    assert.ok(sFast.pcm.length < sMid.pcm.length && sMid.pcm.length < sSlow.pcm.length, `${id} non-monotonic speed lengths`);
    const ratio = sSlow.pcm.length / sFast.pcm.length;
    assert.ok(ratio >= 1.35 && ratio <= 1.75, `${id} len(0.8)/len(1.25)=${ratio.toFixed(2)} outside [1.35, 1.75]`);
  }
});

test("T4-27 [SYS] flat-input rescue ({ flat: true }) across W2 (kurikuri) & W3 (Talk1)", () => {
  for (const id of ["W2", "W3"]) {
    const out = synthesizeDemonDm02(W_BY_ID[id].text, { flat: true });
    const p = assertDm02Wire(out.dm02, `${id}:flat`);
    assertPcmBasics(out.pcm, p.rows.length * DM02_HOP, `${id}:flat`);
    const ac = measureAirCaress1D(out.pcm, out.sr);
    assert.equal(ac.electricClickFlag, false);
    assert.equal(ac.vacuumPauseFlag, false);
    // Measure rescued F0 swing directly via pure-JS YIN on PCM (fast & opaque-box!)
    const x16 = decimate3LP(out.pcm);
    const f0St = [];
    const totalMs = (out.pcm.length / out.sr) * 1000;
    for (let ms = 80; ms + 40 < totalMs - 80; ms += 15) {
      if (segRmsDb(out.pcm, ms, ms + 40, out.sr) < -48) continue;
      const y = yinFrame16k(x16, Math.round(((ms + 20) * 16000) / 1000));
      if (y.ap < 0.25 && y.f0 >= 150 && y.f0 <= 500) f0St.push(12 * Math.log2(y.f0 / 100));
    }
    const swing = quantile(f0St, 0.9) - quantile(f0St, 0.1);
    assert.ok(swing > 2.0, `${id} flat:true rescued F0 swing=${swing.toFixed(2)} st <= 2.0 st`);
  }
});

test("T4-28 [SYS] kanji vs pure-kana semantic parity across W3, W4, W5, W7, W8", () => {
  for (const id of ["W3", "W4", "W5", "W7", "W8"]) {
    const w = W_BY_ID[id];
    const base = getWorkload(id);
    const alt = synthesizeDemonDm02(w.parityText);
    const acAlt = measureAirCaress1D(alt.pcm, alt.sr);
    assert.equal(acAlt.electricClickFlag, false, `${id} parityText click`);
    assert.equal(acAlt.vacuumPauseFlag, false, `${id} parityText vacuum`);
    const diff = Math.abs(base.pcm.length - alt.pcm.length) / Math.max(base.pcm.length, alt.pcm.length);
    assert.ok(diff <= 0.15, `${id} kanji/kana duration mismatch=${(100 * diff).toFixed(1)}% > 15% (base=${base.pcm.length}, alt=${alt.pcm.length})`);
  }
});

test("T4-29 [SYS] full-buffer continuous velvet room floor (zero -240 dB digital vacuum) across W2-W9", () => {
  const mustHaveShortStops = new Set(["W2", "W4", "W5", "W6", "W7", "W8"]);
  for (const id of ["W2", "W3", "W4", "W5", "W6", "W7", "W8", "W9"]) {
    const w = getWorkload(id);
    const totalMs = (w.pcm.length / w.sr) * 1000;
    const leadDb = segRmsDb(w.pcm, 10, 45);
    const tailDb = segRmsDb(w.pcm, totalMs - 55, totalMs - 10);
    assert.ok(leadDb >= -92 && leadDb <= -55, `${id} lead floor=${leadDb.toFixed(1)} dBFS outside [-92, -55]`);
    assert.ok(tailDb >= -92 && tailDb <= -55, `${id} tail floor=${tailDb.toFixed(1)} dBFS outside [-92, -55]`);
    const rows = w.parsed.rows;
    const shortStops = findInteriorSilenceRuns(rows).filter(
      ([s, e]) => (e - s) >= 4 && (e - s) <= 12 && e < rows.length && rows[e].f0 === 0 && rows[e].driveDb > -80 && rows[e].constr >= 0.70
    );
    if (mustHaveShortStops.has(id)) {
      assert.ok(shortStops.length >= 1, `${id}: expected >=1 short voiceless stop closure (40..120 ms)`);
    }
    if (shortStops.length >= 1) {
      const [s, e] = shortStops[0];
      const mid = ((s + e) * 10) / 2;
      const stopHi = segBandRmsDb(w.pcm, mid - 15, mid + 15, 600, 14000);
      assert.ok(stopHi < -72.0, `${id} short stop occlusion >600Hz=${stopHi.toFixed(1)} dBFS >= -72 dBFS`);
    }
  }
});

test("T4-30 [SYS] conversational active voiced fraction realism (Vfrac in [0.50, 0.78])", () => {
  for (const id of ["W3", "W4", "W5", "W8"]) {
    const vf = getWorkload(id).stats.vFrac;
    assert.ok(vf >= 0.50 && vf <= 0.78, `${id} active Vfrac=${vf.toFixed(3)} outside [0.50, 0.78]`);
  }
});

test("T4-31 [SYS] seed Parseval stability & living mucosal micro-variation on W2 & W4", () => {
  for (const id of ["W2", "W4"]) {
    const dm02 = getWorkload(id).dm02;
    const p1 = decodeDm02(dm02, { seed: 1001 });
    const p2 = decodeDm02(dm02, { seed: 2002 });
    let e1 = 0, e2 = 0, d = 0;
    for (let i = 0; i < p1.length; i++) { e1 += p1[i] * p1[i]; e2 += p2[i] * p2[i]; d += Math.abs(p1[i] - p2[i]); }
    const rmsDelta = Math.abs(10 * Math.log10((e1 + 1e-18) / (e2 + 1e-18)));
    assert.ok(rmsDelta < 0.8, `${id} seed RMS delta=${rmsDelta.toFixed(3)} dB >= 0.8 dB`);
    assert.ok(d / p1.length > 0.0008, `${id} seeds frozen: mean|Δ|=${(d / p1.length).toFixed(5)}`);
    for (const p of [p1, p2]) {
      const ac = measureAirCaress1D(p, DM02_SR);
      assert.equal(ac.electricClickFlag, false);
      assert.equal(ac.vacuumPauseFlag, false);
    }
  }
});

test("T4-32 [SYS] end-to-end WTW re-encoding stability across W2, W3, W5", () => {
  for (const id of ["W2", "W3", "W5"]) {
    const src = getWorkload(id).pcm;
    // Cap encode slice to 1.0 s active span on longer workloads to keep total Tier 4 runtime snappy
    const sliceLen = Math.min(src.length, DM02_SR);
    const clip = src.subarray(0, sliceLen);
    const enc = encodeDm02(clip, DM02_SR);
    const parsed = assertDm02Wire(enc, `${id}:reWTW`);
    const rePcm = decodeDm02(enc, { seed: 20260419 });
    assertPcmBasics(rePcm, parsed.rows.length * DM02_HOP, `${id}:reWTW`);
    const ac = measureAirCaress1D(rePcm, DM02_SR);
    assert.equal(ac.electricClickFlag, false, `${id}:reWTW electricClickFlag=true`);
    assert.equal(ac.vacuumPauseFlag, false, `${id}:reWTW vacuumPauseFlag=true`);
    const srcRms = segRmsDb(clip, 60, (clip.length / DM02_SR) * 1000 - 60);
    const reRms = segRmsDb(rePcm, 60, (rePcm.length / DM02_SR) * 1000 - 60);
    assert.ok(Math.abs(reRms - srcRms) <= 3.0, `${id}:reWTW active RMS drift=${(reRms - srcRms).toFixed(2)} dB > ±3.0 dB`);
  }
});
