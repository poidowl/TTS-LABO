/**
 * test/e2e/dm02_e2e_tier1.test.mjs
 *
 * Tier 1 — Requirement-Driven Opaque-Box Feature Coverage E2E Suite (60 tests, 8 areas).
 * Covers F1–F15 and psychoacoustic Gates G1–G15 strictly through public APIs, DM02 wire
 * contracts, Air-Caress 1D, and deterministic zero-dependency pure-JS DSP measurement.
 *
 * Zero recorded audio. Zero neural weights. Zero external dependencies. 100% deterministic.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as codec from "../../neon/dm01/dm02_body_codec.mjs";
import * as resolver from "../../neon/dm01/demon_dm02_resolver.mjs";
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
  DM02_GESTURES,
  clampDemonBodyF0,
  evalDemonBodyHarmDb,
  evalDemonBodyVoicedAirPsdDb,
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
const RESOLVER_PATH = path.join(REPO_ROOT, "neon/dm01/demon_dm02_resolver.mjs");

const TEXT_KURI = "めがくりくりのこ";
const TEXT_TALK1 = "ねえねえ、きょうもいっしょにあそぼうよ？";
const TEXT_TALK2 = "おはよー、よくねむれた？またあしたも、おしゃべりしようね。";

// ---------------------------------------------------------------------------
// Self-Contained Pure-JS Zero-Dependency DSP Measurement Helpers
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
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nwRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nwRe;
      }
    }
  }
  if (inv) {
    const invN = 1 / n;
    for (let i = 0; i < n; i++) {
      re[i] *= invN;
      im[i] *= invN;
    }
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
  const W = 640;
  const tmin = 20;
  const tmax = 228;
  const N = 2048;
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
  const ra = new Float64Array(N);
  const ia = new Float64Array(N);
  const rb = new Float64Array(N);
  const ib = new Float64Array(N);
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
  const rc = new Float64Array(N);
  const ic = new Float64Array(N);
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
    for (let t = tmin + 1; t < tmax; t++) {
      if (dn[t] < dn[best]) best = t;
    }
  }
  let tRef = best;
  if (best > tmin && best < tmax - 1) {
    const denom = 2 * (dn[best - 1] + dn[best + 1] - 2 * dn[best]);
    const off = Math.abs(denom) > 1e-12 ? clamp((dn[best - 1] - dn[best + 1]) / denom, -0.5, 0.5) : 0;
    tRef = best + off;
  }
  return { f0: 16000 / Math.max(1, tRef), ap: dn[best] };
}

function applyBiquadZeroPhase(x, b0, b1, b2, a1, a2) {
  const n = x.length;
  const y = new Float64Array(n);
  let z1 = 0, z2 = 0;
  for (let i = 0; i < n; i++) {
    const xi = x[i];
    const yi = b0 * xi + z1;
    z1 = b1 * xi - a1 * yi + z2;
    z2 = b2 * xi - a2 * yi;
    y[i] = yi;
  }
  const out = new Float64Array(n);
  z1 = 0; z2 = 0;
  for (let i = n - 1; i >= 0; i--) {
    const xi = y[i];
    const yi = b0 * xi + z1;
    z1 = b1 * xi - a1 * yi + z2;
    z2 = b2 * xi - a2 * yi;
    out[i] = yi;
  }
  return out;
}

const BUTTER4_QS = [0.541196100146197, 1.3065629648763766];
function biquadBP(pcm, sr, fLo, fHi) {
  let sig = Float64Array.from(pcm);
  const wLo = (2 * Math.PI * fLo) / sr;
  const cLo = Math.cos(wLo);
  const sLo = Math.sin(wLo);
  for (const Q of BUTTER4_QS) {
    const alpha = sLo / (2 * Q);
    const a0 = 1 + alpha;
    sig = applyBiquadZeroPhase(
      sig,
      (1 + cLo) / (2 * a0),
      -(1 + cLo) / a0,
      (1 + cLo) / (2 * a0),
      (-2 * cLo) / a0,
      (1 - alpha) / a0
    );
  }
  const wHi = (2 * Math.PI * fHi) / sr;
  const cHi = Math.cos(wHi);
  const sHi = Math.sin(wHi);
  for (const Q of BUTTER4_QS) {
    const alpha = sHi / (2 * Q);
    const a0 = 1 + alpha;
    sig = applyBiquadZeroPhase(
      sig,
      (1 - cHi) / (2 * a0),
      (1 - cHi) / a0,
      (1 - cHi) / (2 * a0),
      (-2 * cHi) / a0,
      (1 - alpha) / a0
    );
  }
  return sig;
}

function bandHir(P, f0, df, loHz, hiHz) {
  const nBins = P.length;
  const hw = Math.max(1, Math.round((0.2 * f0) / df));
  let hs = 0;
  let vs = 0;
  for (let k = 1; k * f0 < hiHz; k++) {
    const fk = k * f0;
    if (fk < loHz) continue;
    const ch = Math.round(fk / df);
    const cv = Math.round(((k + 0.5) * f0) / df);
    for (let d = -hw; d <= hw; d++) {
      const ih = clamp(ch + d, 0, nBins - 1);
      const iv = clamp(cv + d, 0, nBins - 1);
      hs += P[ih];
      vs += P[iv];
    }
  }
  return 10 * Math.log10((hs + 1e-18) / (vs + 1e-18));
}

function bandHnr(pcm, xb, s0, WIN, lag0) {
  const n = pcm.length;
  let bestWide = -2;
  let lagr = lag0;
  let e0w = 0;
  for (let i = 0; i < WIN; i++) {
    const idx = s0 + i;
    const v = idx >= 0 && idx < n ? pcm[idx] : 0;
    e0w += v * v;
  }
  for (let d = -3; d <= 3; d++) {
    const L = lag0 + d;
    let num = 0;
    let e1w = 0;
    for (let i = 0; i < WIN; i++) {
      const i0 = s0 + i;
      const i1 = s0 + L + i;
      const v0 = i0 >= 0 && i0 < n ? pcm[i0] : 0;
      const v1 = i1 >= 0 && i1 < n ? pcm[i1] : 0;
      num += v0 * v1;
      e1w += v1 * v1;
    }
    const c = num / Math.sqrt(e0w * e1w + 1e-18);
    if (c > bestWide) {
      bestWide = c;
      lagr = L;
    }
  }
  let e0b = 0;
  for (let i = 0; i < WIN; i++) {
    const idx = s0 + i;
    const v = idx >= 0 && idx < n ? xb[idx] : 0;
    e0b += v * v;
  }
  let bestR = -1;
  for (let d = -2; d <= 2; d++) {
    const L = lagr + d;
    let num = 0;
    let e1b = 0;
    for (let i = 0; i < WIN; i++) {
      const i0 = s0 + i;
      const i1 = s0 + L + i;
      const v0 = i0 >= 0 && i0 < n ? xb[i0] : 0;
      const v1 = i1 >= 0 && i1 < n ? xb[i1] : 0;
      num += v0 * v1;
      e1b += v1 * v1;
    }
    const c = num / Math.sqrt(e0b * e1b + 1e-18);
    if (c > bestR) bestR = c;
  }
  const r = clamp(bestR, 1e-3, 0.999);
  return 10 * Math.log10(r / (1 - r));
}

function frameAmBand(xb, s0, WIN, lag0) {
  const n = xb.length;
  if (lag0 <= 0 || lag0 >= WIN - 4) return NaN;
  const env = new Float64Array(WIN);
  let mean = 0;
  for (let i = 0; i < WIN; i++) {
    const idx = s0 + i;
    const v = idx >= 0 && idx < n ? Math.abs(xb[idx]) : 0;
    env[i] = v;
    mean += v;
  }
  mean /= WIN;
  let num = 0;
  let den = 0;
  for (let i = 0; i < WIN; i++) {
    const e = env[i] - mean;
    den += e * e;
    if (i >= lag0) num += (env[i - lag0] - mean) * e;
  }
  return num / (den + 1e-18);
}

function formantContrastDb(P, sr, NFFT = 8192) {
  const half = NFFT >> 1;
  const re = new Float64Array(NFFT);
  const im = new Float64Array(NFFT);
  for (let k = 0; k <= half; k++) {
    const v = 10 * Math.log10(P[k] + 1e-12);
    re[k] = v;
    if (k > 0 && k < half) re[NFFT - k] = v;
  }
  fftInPlace(re, im, true);
  const Lc = Math.floor(0.002 * sr);
  for (let q = Lc; q <= NFFT - Lc; q++) {
    re[q] = 0;
    im[q] = 0;
  }
  fftInPlace(re, im, false);
  const df = sr / NFFT;
  const xs = [];
  const ys = [];
  for (let k = 1; k <= half; k++) {
    const f = k * df;
    if (f >= 200 && f <= 4500) {
      xs.push(Math.log2(f));
      ys.push(re[k]);
    }
  }
  const m = xs.length;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let i = 0; i < m; i++) {
    sx += xs[i];
    sy += ys[i];
    sxx += xs[i] * xs[i];
    sxy += xs[i] * ys[i];
  }
  const slope = (m * sxy - sx * sy) / (m * sxx - sx * sx + 1e-18);
  const intercept = (sy - slope * sx) / m;
  const res = new Float64Array(m);
  for (let i = 0; i < m; i++) res[i] = ys[i] - (intercept + slope * xs[i]);
  return quantile(res, 0.95) - quantile(res, 0.05);
}

const LPC_W = 512;
const LPC_P = 16;
const LPC_PRE = 0.95;
const LPC_HAMM = Float64Array.from(
  { length: LPC_W },
  (_, i) => 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (LPC_W - 1))
);

function lpcResidualStats(x16, center16) {
  const s0 = center16 - (LPC_W >> 1);
  const len = x16.length;
  const xf = new Float64Array(LPC_W);
  for (let i = 0; i < LPC_W; i++) {
    const idx = s0 + i;
    xf[i] = idx >= 0 && idx < len ? x16[idx] : 0;
  }
  const xp = new Float64Array(LPC_W);
  xp[0] = xf[0];
  for (let i = 1; i < LPC_W; i++) xp[i] = xf[i] - LPC_PRE * xf[i - 1];
  const xw = new Float64Array(LPC_W);
  for (let i = 0; i < LPC_W; i++) xw[i] = xp[i] * LPC_HAMM[i];

  const R = new Float64Array(LPC_P + 1);
  for (let k = 0; k <= LPC_P; k++) {
    let acc = 0;
    for (let i = 0; i < LPC_W - k; i++) acc += xw[i] * xw[i + k];
    R[k] = acc;
  }
  if (R[0] < 1e-16) return { kurt: NaN, skew: NaN, asymP99: NaN };
  R[0] = R[0] * (1 + 1e-9) + 1e-18;

  const a = new Float64Array(LPC_P + 1);
  const aNext = new Float64Array(LPC_P + 1);
  a[0] = 1;
  let E = R[0];
  for (let m = 1; m <= LPC_P; m++) {
    let acc = R[m];
    for (let k = 1; k < m; k++) acc += a[k] * R[m - k];
    const rc = -acc / (E + 1e-18);
    aNext[0] = 1;
    for (let k = 1; k < m; k++) aNext[k] = a[k] + rc * a[m - k];
    aNext[m] = rc;
    for (let k = 0; k <= m; k++) a[k] = aNext[k];
    E *= Math.max(1e-9, 1 - rc * rc);
  }

  const nRes = LPC_W - LPC_P;
  const res = new Float64Array(nRes);
  let mean = 0;
  for (let n = LPC_P; n < LPC_W; n++) {
    let v = xp[n];
    for (let k = 1; k <= LPC_P; k++) v += a[k] * xp[n - k];
    res[n - LPC_P] = v;
    mean += v;
  }
  mean /= nRes;
  let m2 = 0, m3 = 0, m4 = 0;
  const centered = new Array(nRes);
  for (let i = 0; i < nRes; i++) {
    const d = res[i] - mean;
    centered[i] = d;
    const d2 = d * d;
    m2 += d2;
    m3 += d2 * d;
    m4 += d2 * d2;
  }
  m2 /= nRes;
  m3 /= nRes;
  m4 /= nRes;
  if (m2 < 1e-24) return { kurt: NaN, skew: NaN, asymP99: NaN };
  centered.sort((u, v) => u - v);
  // Robust P99/P1 tail positive-vs-negative ratio (mean of top 1% = 5 samples vs bottom 1% = 5 samples)
  const kTail = Math.max(1, Math.round(0.01 * nRes));
  let posTail = 0;
  let negTail = 0;
  for (let i = 0; i < kTail; i++) {
    negTail += -centered[i];
    posTail += centered[nRes - 1 - i];
  }
  const p99 = Math.max(1e-12, posTail / kTail);
  const absP01 = Math.max(1e-12, negTail / kTail);
  return {
    kurt: m4 / (m2 * m2),
    skew: Math.abs(m3) / Math.pow(m2, 1.5),
    asymP99: Math.max(p99 / absP01, absP01 / p99),
  };
}

function lpcResidualClosureAsymmetry(pcm, startMs, endMs, sr = DM02_SR) {
  const x16 = decimate3LP(pcm);
  const sr16 = sr / 3;
  const asyms = [];
  const skews = [];
  for (let ms = startMs; ms <= endMs; ms += 10) {
    const st = lpcResidualStats(x16, Math.round((ms * sr16) / 1000));
    if (Number.isFinite(st.asymP99) && Number.isFinite(st.skew)) {
      asyms.push(st.asymP99);
      skews.push(st.skew);
    }
  }
  return { asym: median(asyms), absSkew: median(skews) };
}

const THIRD_OCT_CENTERS = [
  ...Array.from({ length: 19 }, (_, i) => 200 * Math.pow(2, i / 3)),
  14500,
];
const HANN_960 = Float64Array.from(
  { length: 960 },
  (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / 959)
);
const HANN_1920 = Float64Array.from(
  { length: 1920 },
  (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / 1919)
);

function segmentSpecStats(pcm, startMs, endMs, sr = DM02_SR) {
  const i0 = clamp(Math.round((startMs * sr) / 1000), 0, pcm.length);
  const i1 = clamp(Math.round((endMs * sr) / 1000), i0, pcm.length);
  const segLen = i1 - i0;
  if (segLen < 16) {
    return {
      rmsDb: -160,
      cent1_12k: NaN,
      cent1_6k: NaN,
      bandDb: () => -160,
      thirdOctDb: new Float64Array(THIRD_OCT_CENTERS.length).fill(-160),
    };
  }
  let sq = 0;
  for (let i = i0; i < i1; i++) sq += pcm[i] * pcm[i];
  const rmsDb = 10 * Math.log10(sq / segLen + 1e-16);

  const NFFT = 4096;
  const half = NFFT >> 1;
  const df = sr / NFFT;
  const P = new Float64Array(half + 1);
  const winLen = Math.min(960, segLen);
  const hop = Math.max(64, winLen >> 2);
  let nFr = 0;
  const re = new Float64Array(NFFT);
  const im = new Float64Array(NFFT);
  for (let s = i0; s + winLen <= i1 || nFr === 0; s += hop) {
    re.fill(0);
    im.fill(0);
    const L = Math.min(winLen, i1 - s);
    for (let j = 0; j < L; j++) {
      const w = winLen === 960 ? HANN_960[j] : 0.5 - 0.5 * Math.cos((2 * Math.PI * j) / Math.max(1, L - 1));
      re[j] = pcm[s + j] * w;
    }
    fftInPlace(re, im, false);
    for (let k = 0; k <= half; k++) P[k] += re[k] * re[k] + im[k] * im[k];
    nFr++;
    if (s + winLen >= i1) break;
  }
  for (let k = 0; k <= half; k++) P[k] /= nFr;

  const bandDb = (fA, fB) => {
    const b0 = clamp(Math.floor(fA / df), 0, half);
    const b1 = clamp(Math.ceil(fB / df), b0, half);
    let sum = 0;
    for (let k = b0; k <= b1; k++) sum += P[k];
    return 10 * Math.log10(sum + 1e-18);
  };
  const centroid = (fA, fB) => {
    const b0 = clamp(Math.floor(fA / df), 1, half);
    const b1 = clamp(Math.ceil(fB / df), b0, half);
    let wSum = 0, pSum = 0;
    for (let k = b0; k <= b1; k++) {
      wSum += k * df * P[k];
      pSum += P[k];
    }
    return pSum > 1e-20 ? wSum / pSum : NaN;
  };
  const thirdOctDb = new Float64Array(THIRD_OCT_CENTERS.length);
  const factor = Math.pow(2, 1 / 6);
  for (let bi = 0; bi < THIRD_OCT_CENTERS.length; bi++) {
    const fc = THIRD_OCT_CENTERS[bi];
    thirdOctDb[bi] = bandDb(fc / factor, fc * factor);
  }
  return {
    rmsDb,
    cent1_12k: centroid(1000, 12000),
    cent1_6k: centroid(1000, 6000),
    bandDb,
    thirdOctDb,
  };
}

function thirdOctRmse(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    s += d * d;
  }
  return Math.sqrt(s / a.length);
}

function activeThirdOctShape(pcm, sr = DM02_SR) {
  const NFFT = 1024;
  const hop = 256;
  const half = NFFT >> 1;
  const df = sr / NFFT;
  const hann = Float64Array.from({ length: NFFT }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (NFFT - 1)));
  const nFr = Math.max(1, Math.floor((pcm.length - NFFT) / hop) + 1);
  const frames = [];
  const energies = new Float64Array(nFr);
  const re = new Float64Array(NFFT);
  const im = new Float64Array(NFFT);
  let maxE = 0;
  for (let f = 0; f < nFr; f++) {
    re.fill(0);
    im.fill(0);
    const s0 = f * hop;
    for (let i = 0; i < NFFT && s0 + i < pcm.length; i++) re[i] = pcm[s0 + i] * hann[i];
    fftInPlace(re, im, false);
    const p = new Float64Array(half + 1);
    let e = 0;
    for (let k = 0; k <= half; k++) {
      const pk = re[k] * re[k] + im[k] * im[k];
      p[k] = pk;
      e += pk;
    }
    frames.push(p);
    energies[f] = e;
    if (e > maxE) maxE = e;
  }
  const avgP = new Float64Array(half + 1);
  let cnt = 0;
  for (let f = 0; f < nFr; f++) {
    if (energies[f] > maxE * 1e-4) {
      const p = frames[f];
      for (let k = 0; k <= half; k++) avgP[k] += p[k];
      cnt++;
    }
  }
  if (!cnt) {
    cnt = nFr;
    for (const p of frames) for (let k = 0; k <= half; k++) avgP[k] += p[k];
  }
  for (let k = 0; k <= half; k++) avgP[k] = avgP[k] / cnt + 1e-18;
  const factor = Math.pow(2, 1 / 6);
  const v = new Float64Array(THIRD_OCT_CENTERS.length);
  let mean20 = 0;
  for (let bi = 0; bi < THIRD_OCT_CENTERS.length; bi++) {
    const fc = THIRD_OCT_CENTERS[bi];
    const lo = fc / factor;
    const hi = fc * factor;
    let s = 0;
    let any = false;
    for (let k = 0; k <= half; k++) {
      const fq = k * df;
      if (fq >= lo && fq < hi) {
        s += avgP[k];
        any = true;
      }
    }
    v[bi] = any ? 10 * Math.log10(s + 1e-18) : -120;
    mean20 += v[bi];
  }
  mean20 /= v.length;
  return Float64Array.from(v, (x) => x - mean20);
}

function analyzePcmJs(pcm, sr = DM02_SR) {
  const WIN = 1920;
  const HOP = 480;
  const NFFT = 8192;
  const half = NFFT >> 1;
  const df = sr / NFFT;
  const nF = Math.max(0, Math.floor((pcm.length - WIN) / HOP) + 1);
  const lev = new Float64Array(nF);
  const lev20 = new Float64Array(nF);
  const f0Arr = new Float64Array(nF);
  const apArr = new Float64Array(nF);
  const x16 = decimate3LP(pcm);

  for (let f = 0; f < nF; f++) {
    const s0 = f * HOP;
    let sq = 0;
    for (let i = 0; i < WIN; i++) sq += pcm[s0 + i] * pcm[s0 + i];
    lev[f] = 10 * Math.log10(sq / WIN + 1e-16);
    let sq20 = 0;
    const s20 = s0 + 480;
    for (let i = 0; i < 960; i++) {
      const v = pcm[s20 + i] * HANN_960[i];
      sq20 += v * v;
    }
    lev20[f] = 10 * Math.log10(sq20 / 360 + 1e-16);
    const cen16 = Math.round((s0 + (WIN >> 1)) / 3);
    const y = yinFrame16k(x16, cen16);
    f0Arr[f] = y.f0;
    apArr[f] = y.ap;
  }

  const p95 = nF ? quantile(lev, 0.95) : -120;
  const act = new Uint8Array(nF);
  const voiced = new Uint8Array(nF);
  const actLevs = [];
  const voicedF0 = [];
  let nAct = 0;
  let nV = 0;
  for (let f = 0; f < nF; f++) {
    if (lev[f] > p95 - 35 && lev[f] > -75) {
      act[f] = 1;
      nAct++;
      actLevs.push(lev[f]);
      if (apArr[f] < 0.25 && f0Arr[f] >= 75 && f0Arr[f] <= 800) {
        voiced[f] = 1;
        nV++;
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
      voicedF0.push(f0Arr[f]);
    }
  }

  const xbMid = biquadBP(pcm, sr, 1500, 4000);
  const xbHi = biquadBP(pcm, sr, 3500, 5500);
  const ltasV = new Float64Array(half + 1);
  const hir01 = [];
  const hir3555 = [];
  const hir48 = [];
  const hnrMid = [];
  const hnrHi = [];
  const am3555 = [];
  const fcArr = [];
  const kurtArr = [];
  const skewArr = [];
  const re = new Float64Array(NFFT);
  const im = new Float64Array(NFFT);
  const P = new Float64Array(half + 1);

  for (let f = 0; f < nF; f++) {
    if (!voiced[f]) continue;
    const s0 = f * HOP;
    const f0 = f0Arr[f];
    re.fill(0);
    im.fill(0);
    for (let i = 0; i < WIN; i++) re[i] = pcm[s0 + i] * HANN_1920[i];
    fftInPlace(re, im, false);
    for (let k = 0; k <= half; k++) {
      const pk = re[k] * re[k] + im[k] * im[k];
      P[k] = pk;
      ltasV[k] += pk;
    }
    hir01.push(bandHir(P, f0, df, 150, 1000));
    hir3555.push(bandHir(P, f0, df, 3500, 5500));
    hir48.push(bandHir(P, f0, df, 4000, 8000));
    fcArr.push(formantContrastDb(P, sr, NFFT));

    const lag0 = Math.round(sr / f0);
    hnrMid.push(bandHnr(pcm, xbMid, s0, WIN, lag0));
    hnrHi.push(bandHnr(pcm, xbHi, s0, WIN, lag0));
    am3555.push(frameAmBand(xbHi, s0, WIN, lag0));

    const lpc = lpcResidualStats(x16, Math.round((s0 + (WIN >> 1)) / 3));
    if (Number.isFinite(lpc.kurt)) kurtArr.push(lpc.kurt);
    if (Number.isFinite(lpc.skew)) skewArr.push(lpc.skew);
  }

  let airReb = NaN;
  let piriDrop = NaN;
  const voicedBandDb = (fA, fB) => {
    if (!nV) return NaN;
    const b0 = clamp(Math.floor(fA / df), 0, half);
    const b1 = clamp(Math.ceil(fB / df), b0, half);
    let s = 0;
    for (let k = b0; k <= b1; k++) s += ltasV[k] / nV;
    return 10 * Math.log10(s + 1e-20);
  };
  if (nV > 0) {
    const ltasDb = new Float64Array(half + 1);
    for (let k = 0; k <= half; k++) ltasDb[k] = 10 * Math.log10(ltasV[k] / nV + 1e-20);
    const boxW = Math.max(1, Math.round(250 / df));
    const halfW = boxW >> 1;
    const ps = new Float64Array(half + 1);
    for (let k = 0; k <= half; k++) {
      let s = 0;
      for (let d = -halfW; d <= halfW; d++) {
        const idx = k + d;
        if (idx >= 0 && idx <= half) s += ltasDb[idx];
      }
      ps[k] = s / (2 * halfW + 1);
    }
    let cmin = Infinity;
    let piriMax = -Infinity;
    let airMax = -Infinity;
    for (let k = 0; k <= half; k++) {
      const f = k * df;
      if (f >= 6500 && f <= 8200 && ps[k] < cmin) cmin = ps[k];
      if (f >= 3500 && f <= 6000 && ps[k] > piriMax) piriMax = ps[k];
      if (f >= 8500 && f <= 14500 && ps[k] > airMax) airMax = ps[k];
    }
    airReb = airMax - cmin;
    piriDrop = piriMax - cmin;
  }

  const dRms20 = [];
  const df0Dt = [];
  for (let f = 1; f < nF; f++) {
    if (voiced[f] && voiced[f - 1]) {
      dRms20.push(Math.abs(lev20[f] - lev20[f - 1]));
      df0Dt.push(Math.abs(12 * Math.log2(f0Arr[f] / f0Arr[f - 1])) * 100);
    }
  }

  // Edge F0 micro-flutter (first/last 6 frames of voiced runs >= 6 frames, 5-frame MA residual std)
  const edgeRes = [];
  for (let f = 0; f < nF;) {
    if (!voiced[f]) { f++; continue; }
    let e = f;
    while (e < nF && voiced[e]) e++;
    const runLen = e - f;
    if (runLen >= 6) {
      const st = new Float64Array(runLen);
      for (let i = 0; i < runLen; i++) st[i] = 12 * Math.log2(f0Arr[f + i] / 100);
      for (let i = 0; i < runLen; i++) {
        if (i < 6 || i >= runLen - 6) {
          let sum = 0;
          for (let d = -2; d <= 2; d++) {
            const j = clamp(i + d, 0, runLen - 1);
            sum += st[j];
          }
          edgeRes.push(st[i] - sum / 5);
        }
      }
    }
    f = e;
  }
  let fltEdgeSt = NaN;
  if (edgeRes.length >= 4) {
    const mu = edgeRes.reduce((a, b) => a + b, 0) / edgeRes.length;
    const v = edgeRes.reduce((a, b) => a + (b - mu) * (b - mu), 0) / edgeRes.length;
    fltEdgeSt = Math.sqrt(v);
  }

  // Welch envelope modulation share 0.5-4 Hz / (0.5-50 Hz) at fs = 100 Hz
  let modShare054Hz = NaN;
  if (nF >= 32) {
    const env = new Float64Array(nF);
    let mu = 0;
    for (let f = 0; f < nF; f++) {
      env[f] = Math.pow(10, lev[f] / 20);
      mu += env[f];
    }
    mu /= nF;
    for (let f = 0; f < nF; f++) env[f] -= mu;
    const segLen = nF >= 256 ? 256 : nF >= 128 ? 128 : 64;
    const step = segLen >> 1;
    const pm = new Float64Array((segLen >> 1) + 1);
    const mre = new Float64Array(segLen);
    const mim = new Float64Array(segLen);
    let nSeg = 0;
    for (let s = 0; s + segLen <= nF || nSeg === 0; s += step) {
      mre.fill(0);
      mim.fill(0);
      const L = Math.min(segLen, nF - s);
      for (let i = 0; i < L; i++) {
        const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / Math.max(1, segLen - 1));
        mre[i] = env[s + i] * w;
      }
      fftInPlace(mre, mim, false);
      for (let k = 0; k <= segLen >> 1; k++) pm[k] += mre[k] * mre[k] + mim[k] * mim[k];
      nSeg++;
      if (s + segLen >= nF) break;
    }
    const dfM = 100 / segLen;
    let num = 0, tot = 0;
    for (let k = 0; k <= segLen >> 1; k++) {
      const f = k * dfM;
      if (f >= 0.5 && f < 50) tot += pm[k];
      if (f >= 0.5 && f < 4.0) num += pm[k];
    }
    if (tot > 0) modShare054Hz = num / tot;
  }

  const voicedSt = voicedF0.map((f) => 12 * Math.log2(f / 100));
  const f0IqrSt = voicedSt.length >= 4 ? quantile(voicedSt, 0.75) - quantile(voicedSt, 0.25) : NaN;

  return {
    nF,
    nAct,
    nV,
    vFrac: nAct > 0 ? nV / nAct : NaN,
    f0Med: median(voicedF0),
    f0IqrSt,
    hir01: median(hir01),
    hir3555: median(hir3555),
    hir48: median(hir48),
    hnrMid: median(hnrMid),
    hnrHi: median(hnrHi),
    am3555: median(am3555),
    formantContrast: median(fcArr),
    resKurt: median(kurtArr),
    resSkew: median(skewArr),
    airReb,
    piriDrop,
    voicedBandDb,
    shapeThirdOct: activeThirdOctShape(pcm, sr),
    dynRangeP95P10: actLevs.length >= 4 ? quantile(actLevs, 0.95) - quantile(actLevs, 0.10) : NaN,
    dRms20Med: median(dRms20),
    fltEdgeSt,
    df0DtMedSt: median(df0Dt),
    modShare054Hz,
    f0Arr,
    voiced,
  };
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
  let prevKind = "start"; // start | op | kw_re | ctrl_paren | ident | val
  let prevIdent = "";
  let prevNonWs = "";
  const parenStack = [];     // boolean: true if '(' belongs to if/while/for/with header
  const tmplBraceStack = []; // open brace depths inside template `${ ... }`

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

function isClausePauseRow(r) {
  return r.driveDb <= -80 || (r.f0 === 0 && r.constr < 0.50 && r.driveDb <= -42);
}

function findInteriorClausePauseRuns(rows, minRows = 10) {
  const voicedIdx = rows.map((r, i) => (r.f0 > 0 ? i : -1)).filter((i) => i >= 0);
  if (voicedIdx.length < 2) return [];
  const lo = voicedIdx[0];
  const hi = voicedIdx[voicedIdx.length - 1];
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

// Lazy per-fixture memoization (independent per test, keeps full Tier 1 fast)
const _fx = new Map();
function getFixture(key) {
  if (_fx.has(key)) return _fx.get(key);
  let val;
  if (key === "kuri") {
    const out = synthesizeDemonDm02(TEXT_KURI);
    val = { ...out, parsed: parseDm02Bytes(out.dm02), stats: analyzePcmJs(out.pcm, out.sr) };
  } else if (key === "talk1") {
    const out = synthesizeDemonDm02(TEXT_TALK1);
    val = { ...out, parsed: parseDm02Bytes(out.dm02), stats: analyzePcmJs(out.pcm, out.sr) };
  } else if (key === "talk2") {
    const out = synthesizeDemonDm02(TEXT_TALK2);
    val = { ...out, parsed: parseDm02Bytes(out.dm02), stats: analyzePcmJs(out.pcm, out.sr) };
  } else if (key.startsWith("vowel:")) {
    const sym = key.slice(6);
    const dm02 = buildDm02FromGestures([{ ms: 180, sym, f0: 280, driveDb: -28 }], { leadMs: 40, tailMs: 40 });
    const pcm = decodeDm02(dm02, { seed: 20260419 });
    val = { dm02, pcm, spec: segmentSpecStats(pcm, 70, 190) };
  } else {
    throw new Error(`Unknown fixture: ${key}`);
  }
  _fx.set(key, val);
  return val;
}

// ===========================================================================
// Area 1A: DM02 Wire Format, Public Exports & Unvoiced Manner Bits (8 tests)
// ===========================================================================

test("T1.01 [1A] Public export contract & 6.4 kbps constants", () => {
  const codecConstants = [
    "DM02_MAGIC", "DM02_VERSION", "DM02_HEADER_BYTES", "DM02_ROW_BYTES",
    "DM02_SR", "DM02_HOP", "DM02_WIN",
    "DM02_F0_MIN", "DM02_F0_MAX", "DM02_DRIVE_MIN", "DM02_DRIVE_MAX",
    "DM02_F1_MIN", "DM02_F1_MAX", "DM02_F2_MIN", "DM02_F2_MAX",
    "DM02_F3_MIN", "DM02_F3_MAX", "DM02_GESTURES",
  ];
  const codecFns = [
    "clampDemonBodyF0", "evalDemonBodyHarmDb", "evalDemonBodyChinkAlpha",
    "evalDemonBodyVoicedAirPsdDb", "evalDemonBodyUnvoicedPsdDb",
    "buildDm02Bytes", "parseDm02Bytes", "buildDm02FromGestures",
    "decodeDm02", "encodeDm02",
  ];
  const resolverFns = ["kanaToMoras", "resolveDemonDm02", "synthesizeDemonDm02"];
  for (const k of codecConstants) assert.ok(k in codec, `Missing codec constant export: ${k}`);
  for (const k of codecFns) assert.equal(typeof codec[k], "function", `Missing codec function export: ${k}`);
  for (const k of resolverFns) assert.equal(typeof resolver[k], "function", `Missing resolver export: ${k}`);
  assert.equal(DM02_MAGIC, "DM02");
  assert.equal(DM02_VERSION, 1);
  assert.equal(DM02_HEADER_BYTES, 16);
  assert.equal(DM02_ROW_BYTES, 8);
  assert.equal(DM02_SR, 48000);
  assert.equal(DM02_HOP, 480);
  const bitrateBps = (DM02_ROW_BYTES * 8) / (DM02_HOP / DM02_SR);
  assert.equal(bitrateBps, 6400, `Expected 6400 bps, got ${bitrateBps}`);
});

test("T1.02 [1A] Header & 8 B/10 ms row binary roundtrip", () => {
  const inputRows = [
    { f0: 298.5, driveDb: -27.2, f1: 720, f2: 2740, f3: 3420, nasal: 0.0, constr: 0.0, place: 0.8 },
    { f0: 312.0, driveDb: -34.5, f1: 310, f2: 1200, f3: 2880, nasal: 0.92, constr: 0.4, place: 0.13 },
    { f0: 0, driveDb: -43.0, f1: 420, f2: 2450, f3: 3350, nasal: 0.0, constr: 0.6, place: 0.87 },
    { f0: 0, driveDb: -96.0, f1: 500, f2: 1500, f3: 3000, nasal: 0.0, constr: 0.0, place: 0.5 },
  ];
  const buf = buildDm02Bytes(inputRows, DM02_SR, DM02_HOP);
  assert.equal(buf.length, DM02_HEADER_BYTES + inputRows.length * DM02_ROW_BYTES);
  const parsed = parseDm02Bytes(buf);
  assert.equal(parsed.version, 1);
  assert.equal(parsed.sr, 48000);
  assert.equal(parsed.hop, 480);
  assert.equal(parsed.rows.length, 4);
  for (let i = 0; i < 3; i++) {
    const a = inputRows[i];
    const b = parsed.rows[i];
    assert.ok(Math.abs(b.f0 - a.f0) < 0.01, `Row ${i} f0 err=${Math.abs(b.f0 - a.f0)}`);
    assert.ok(Math.abs(b.driveDb - a.driveDb) < 0.3, `Row ${i} drive err=${Math.abs(b.driveDb - a.driveDb)}`);
    assert.ok(Math.abs(b.f1 - a.f1) < 9, `Row ${i} f1 err=${Math.abs(b.f1 - a.f1)}`);
    assert.ok(Math.abs(b.f2 - a.f2) < 9, `Row ${i} f2 err=${Math.abs(b.f2 - a.f2)}`);
    assert.ok(Math.abs(b.f3 - a.f3) < 9, `Row ${i} f3 err=${Math.abs(b.f3 - a.f3)}`);
    assert.ok(Math.abs(b.nasal - a.nasal) < 0.005, `Row ${i} nasal err=${Math.abs(b.nasal - a.nasal)}`);
    assert.ok(Math.abs(b.constr - a.constr) <= 1 / 15 + 1e-6, `Row ${i} constr err`);
    assert.ok(Math.abs(b.place - a.place) <= 1 / 15 + 1e-6, `Row ${i} place err`);
  }
  assert.equal(parsed.rows[3].f0, 0);
  assert.equal(parsed.rows[3].driveDb, -96);
});

test("T1.03 [1A] clampDemonBodyF0 octave-folding manifold lock", () => {
  for (const hz of [65, 110, 140, 215, 285, 420, 600, 880]) {
    const c = clampDemonBodyF0(hz);
    assert.ok(c >= DM02_F0_MIN && c <= DM02_F0_MAX, `clampDemonBodyF0(${hz})=${c} outside [${DM02_F0_MIN}, ${DM02_F0_MAX}]`);
  }
  assert.equal(clampDemonBodyF0(110), 220);
  assert.equal(clampDemonBodyF0(285), 285);
  assert.equal(clampDemonBodyF0(880), 220);
  assert.equal(clampDemonBodyF0(0), 0);
});

test("T1.04 [1A] Unvoiced 4-bit constr manner bits (0..15) lossless roundtrip", () => {
  const rows = [];
  for (let c = 0; c < 16; c++) {
    rows.push({ f0: 0, driveDb: -42, f1: 450, f2: 2200, f3: 3200, nasal: 0, constr: c / 15, place: (15 - c) / 15 });
  }
  const parsed = parseDm02Bytes(buildDm02Bytes(rows));
  assert.equal(parsed.rows.length, 16);
  for (let c = 0; c < 16; c++) {
    const r = parsed.rows[c];
    assert.equal(r.f0, 0, `Row ${c} expected unvoiced f0===0`);
    assert.equal(Math.round(r.constr * 15), c, `Row ${c} constr nibble mismatch`);
    assert.equal(Math.round(r.place * 15), 15 - c, `Row ${c} place nibble mismatch`);
  }
});

test("T1.05 [1A] buildDm02FromGestures full 24-symbol & f0End sweep coverage", () => {
  const syms = Object.keys(DM02_GESTURES);
  assert.ok(syms.length >= 24, `Expected >=24 gesture symbols, got ${syms.length}`);
  const events = syms.map((sym) =>
    sym === "a" ? { ms: 30, sym, f0: 320, f0End: 260 } : { ms: 30, sym }
  );
  events.push({ ms: 30, sym: "sil" }, { ms: 30, sym: "_" });
  const parsed = parseDm02Bytes(buildDm02FromGestures(events, { leadMs: 40, tailMs: 60 }));
  assert.equal(parsed.rows.length, (40 + events.length * 30 + 60) / 10);
  const aIdx = syms.indexOf("a");
  const base = 4 + aIdx * 3;
  assert.ok(parsed.rows[base].f0 > parsed.rows[base + 1].f0 && parsed.rows[base + 1].f0 > parsed.rows[base + 2].f0,
    `Expected /a/ f0End monotonic sweep 320->260, got [${parsed.rows[base].f0.toFixed(1)}, ${parsed.rows[base + 1].f0.toFixed(1)}, ${parsed.rows[base + 2].f0.toFixed(1)}]`);
  const silBase = 4 + syms.length * 3;
  for (let j = 0; j < 6; j++) {
    assert.equal(parsed.rows[silBase + j].f0, 0);
    assert.equal(parsed.rows[silBase + j].driveDb, -96);
  }
});

test("T1.06 [1A] buildDm02FromGestures voiced/unvoiced overrides", () => {
  const buf = buildDm02FromGestures([
    { ms: 30, sym: "r", voiced: true, f0: 280 },
    { ms: 40, sym: "i", unvoiced: true, driveDb: -48 },
  ], { leadMs: 20, tailMs: 20 });
  const { rows } = parseDm02Bytes(buf);
  for (let i = 2; i < 5; i++) {
    assert.ok(rows[i].f0 > DM02_F0_MIN, `Expected voiced /r/ row ${i} f0 > ${DM02_F0_MIN}, got ${rows[i].f0}`);
  }
  for (let i = 5; i < 9; i++) {
    assert.equal(rows[i].f0, 0, `Expected devoiced /i/ row ${i} f0 === 0, got ${rows[i].f0}`);
    assert.ok(rows[i].driveDb > -80, `Expected devoiced /i/ row ${i} active aspiration driveDb > -80, got ${rows[i].driveDb}`);
  }
});

test("T1.07 [1A] decodeDm02 output length, type & seed determinism", () => {
  const dm02 = buildDm02FromGestures([
    { ms: 60, sym: "m", f0: 320 },
    { ms: 90, sym: "e", f0: 300 },
  ], { leadMs: 40, tailMs: 40 });
  const parsed = parseDm02Bytes(dm02);
  const pcmA = decodeDm02(dm02, { seed: 20260419 });
  const pcmB = decodeDm02(dm02, { seed: 20260419 });
  assert.ok(pcmA instanceof Float32Array);
  assert.equal(pcmA.length, parsed.rows.length * DM02_HOP);
  assert.deepEqual(pcmA, pcmB);
});

test("T1.08 [1A] encodeDm02 -> decodeDm02 WTW roundtrip integrity", () => {
  const srcDm02 = buildDm02FromGestures([
    { ms: 100, sym: "a", f0: 295, driveDb: -27 },
    { ms: 100, sym: "e", f0: 280, driveDb: -27 },
    { ms: 100, sym: "o", f0: 260, driveDb: -29 },
  ], { leadMs: 20, tailMs: 20 });
  const srcPcm = decodeDm02(srcDm02, { seed: 20260419 });
  const encBin = encodeDm02(srcPcm, DM02_SR);
  const parsed = parseDm02Bytes(encBin);
  const voiced = parsed.rows.filter((r) => r.f0 > 0);
  assert.ok(voiced.length >= 15, `Expected >=15 voiced WTW rows, got ${voiced.length}`);
  for (const r of voiced) {
    assert.ok(r.f0 >= DM02_F0_MIN && r.f0 <= DM02_F0_MAX, `WTW f0=${r.f0} outside [${DM02_F0_MIN}, ${DM02_F0_MAX}]`);
  }
  const outPcm = decodeDm02(encBin, { seed: 20260419 });
  for (let i = 0; i < outPcm.length; i++) assert.ok(Number.isFinite(outPcm[i]), `Non-finite PCM at ${i}`);
  const ac = measureAirCaress1D(outPcm, DM02_SR);
  assert.equal(ac.electricClickFlag, false, `WTW roundtrip electricClickFlag=true (crest=${ac.cochlearClickCrest.toFixed(2)}, jerk=${ac.jerkToVelRatio.toFixed(2)})`);
});

// ===========================================================================
// Area 1B: Coherent Glottal Source & Closure Asymmetry (7 tests)
// ===========================================================================

test("T1.09 [1B] High-band harmonic continuity HIR 3.5-5.5 kHz (F1, G1)", () => {
  const { stats } = getFixture("kuri");
  assert.ok(
    stats.hir3555 >= 1.8 && stats.hir3555 <= 4.5,
    `Expected kuri HIR 3.5-5.5 kHz in [1.8, 4.5] dB (REAL=2.45), got ${stats.hir3555.toFixed(2)} dB`
  );
});

test("T1.10 [1B] Upper-band harmonic continuity HIR 4.0-8.0 kHz (F1, G2)", () => {
  const { stats } = getFixture("kuri");
  assert.ok(
    stats.hir48 >= 1.1 && stats.hir48 <= 4.0,
    `Expected kuri HIR 4.0-8.0 kHz in [1.1, 4.0] dB (REAL=1.43), got ${stats.hir48.toFixed(2)} dB`
  );
});

test("T1.11 [1B] Low-band mucosal warmth HIR 0.15-1.0 kHz (F1, G10)", () => {
  const k = getFixture("kuri").stats.hir01;
  const t1 = getFixture("talk1").stats.hir01;
  assert.ok(k >= 24.0 && k <= 32.0, `Expected kuri HIR 0.15-1k in [24.0, 32.0] dB, got ${k.toFixed(2)} dB`);
  assert.ok(t1 >= 24.0 && t1 <= 32.0, `Expected talk1 HIR 0.15-1k in [24.0, 32.0] dB, got ${t1.toFixed(2)} dB`);
});

test("T1.12 [1B] Coherent GCI — LPC residual kurtosis ResKurt (F1, G8)", () => {
  const { stats } = getFixture("talk1");
  assert.ok(
    stats.resKurt >= 4.3 && stats.resKurt <= 8.5,
    `Expected Talk1 LPC ResKurt in [4.3, 8.5] (REAL=4.8-5.9), got ${stats.resKurt.toFixed(2)}`
  );
});

test("T1.13 [1B] Asymmetric LF closing snap — LPC residual |Skewness| (F1, G9)", () => {
  const ks = getFixture("kuri").stats.resSkew;
  const t1s = getFixture("talk1").stats.resSkew;
  assert.ok(ks >= 0.30 && ks <= 0.75, `Expected kuri LPC Res|Skew| in [0.30, 0.75], got ${ks.toFixed(3)}`);
  assert.ok(t1s >= 0.30 && t1s <= 0.75, `Expected talk1 LPC Res|Skew| in [0.30, 0.75], got ${t1s.toFixed(3)}`);
});

test("T1.14 [1B] Glottal closure asymmetry on 16 kHz LPC residual P99/P1 & |skew| (F1)", () => {
  for (const sym of ["e", "a"]) {
    // Non-flat anchor (340 Hz) ensures flatPitchAmt === 0 on the steady 285 Hz target vowel
    // 0..40 lead | 40..130 o(340) | 130..170 sil | 170..370 sym(285) | 370..410 tail
    const pcm = decodeDm02(
      buildDm02FromGestures([
        { ms: 90, sym: "o", f0: 340, driveDb: -27 },
        { ms: 40, sym: "sil" },
        { ms: 200, sym, f0: 285, driveDb: -27 },
      ], { leadMs: 40, tailMs: 40 }),
      { seed: 20260419 }
    );
    const { asym, absSkew } = lpcResidualClosureAsymmetry(pcm, 205, 335);
    assert.ok(
      asym >= 1.20 && absSkew >= 0.30,
      `Expected /${sym}/ LPC residual closure asymmetry >=1.20 & |skew|>=0.30, got asym=${asym.toFixed(3)}, absSkew=${absSkew.toFixed(3)}`
    );
  }
});

test("T1.15 [1B] Living mucosal micro-life & Parseval energy conservation across seeds (F1)", () => {
  const dm02 = buildDm02FromGestures([{ ms: 240, sym: "a", f0: 280, driveDb: -27 }], { leadMs: 40, tailMs: 40 });
  const p1 = decodeDm02(dm02, { seed: 11111 });
  const p2 = decodeDm02(dm02, { seed: 22222 });
  let diffSum = 0, e1 = 0, e2 = 0;
  for (let i = 0; i < p1.length; i++) {
    diffSum += Math.abs(p1[i] - p2[i]);
    e1 += p1[i] * p1[i];
    e2 += p2[i] * p2[i];
  }
  const meanDiff = diffSum / p1.length;
  const eDeltaDb = Math.abs(10 * Math.log10((e1 + 1e-18) / (e2 + 1e-18)));
  assert.ok(meanDiff > 0.001, `Expected living seed micro-life mean|Δ|>0.001, got ${meanDiff.toFixed(5)}`);
  assert.ok(eDeltaDb < 1.0, `Expected Parseval energy conservation <1.0 dB across seeds, got ${eDeltaDb.toFixed(3)} dB`);
});

// ===========================================================================
// Area 1C: Cascade Vocal Tract, Vowel Separation & Mid-Band Aperiodicity (8 tests)
// ===========================================================================

test("T1.16 [1C] Cascade vocal-tract detrended FormantContrast (F2, G5)", () => {
  const kFc = getFixture("kuri").stats.formantContrast;
  const t1Fc = getFixture("talk1").stats.formantContrast;
  assert.ok(kFc >= 18.5 && kFc <= 24.5, `Expected kuri FormantContrast in [18.5, 24.5] dB, got ${kFc.toFixed(2)} dB`);
  assert.ok(t1Fc >= 18.5 && t1Fc <= 24.5, `Expected talk1 FormantContrast in [18.5, 24.5] dB, got ${t1Fc.toFixed(2)} dB`);
});

test("T1.17 [1C] Pairwise 5-vowel acoustic separation a, i, u, e, o (F2)", () => {
  const vowels = ["a", "i", "u", "e", "o"];
  const specs = Object.fromEntries(vowels.map((v) => [v, getFixture(`vowel:${v}`).spec.thirdOctDb]));
  for (let i = 0; i < vowels.length; i++) {
    for (let j = i + 1; j < vowels.length; j++) {
      const rmse = thirdOctRmse(specs[vowels[i]], specs[vowels[j]]);
      assert.ok(rmse > 4.5, `Vowel pair /${vowels[i]}/ vs /${vowels[j]}/ RMSE=${rmse.toFixed(2)} dB <= 4.5 dB`);
    }
  }
});

test("T1.18 [1C] Canonical vowel spectral landmarks /a, i, u, e, o/ (F2)", () => {
  const sA = getFixture("vowel:a").spec;
  const sI = getFixture("vowel:i").spec;
  const sE = getFixture("vowel:e").spec;
  const sO = getFixture("vowel:o").spec;
  const eBell = sE.bandDb(2200, 3400) - sE.bandDb(1100, 2000);
  const eoDiff = sE.bandDb(2200, 4500) - sO.bandDb(2200, 4500);
  const iBell = sI.bandDb(2600, 3800) - sI.bandDb(1000, 2000);
  const aiJaw = sA.bandDb(800, 2000) - sI.bandDb(800, 2000);
  assert.ok(eBell > 5, `/e/ 2.2-3.4k - 1.1-2.0k=${eBell.toFixed(2)} dB <= 5 dB`);
  assert.ok(eoDiff > 15, `/e/ - /o/ in 2.2-4.5k=${eoDiff.toFixed(2)} dB <= 15 dB`);
  assert.ok(iBell > 8, `/i/ 2.6-3.8k - 1.0-2.0k=${iBell.toFixed(2)} dB <= 8 dB`);
  assert.ok(aiJaw > 10, `/a/ - /i/ in 0.8-2.0k=${aiJaw.toFixed(2)} dB <= 10 dB`);
});

test("T1.19 [1C] Vowel-independent mid-band aperiodicity HNR 1.5-4 kHz (F3)", () => {
  const t1Mid = getFixture("talk1").stats.hnrMid;
  const eStats = analyzePcmJs(getFixture("vowel:e").pcm);
  assert.ok(
    t1Mid >= -2.5 && t1Mid <= 2.0,
    `Expected Talk1 HNR 1.5-4 kHz in [-2.5, +2.0] dB (REAL=-1.3..+0.4), got ${t1Mid.toFixed(2)} dB`
  );
  assert.ok(
    eStats.hnrMid <= 3.5,
    `Expected sustained /e/ HNR 1.5-4 kHz <= +3.5 dB, got ${eStats.hnrMid.toFixed(2)} dB`
  );
});

test("T1.20 [1C] High-band harmonic/aspiration balance HNR 3.5-5.5 kHz (F3, G3)", () => {
  const hnrHi = getFixture("kuri").stats.hnrHi;
  assert.ok(
    hnrHi >= -6.8 && hnrHi <= -3.2,
    `Expected kuri HNR 3.5-5.5 kHz in [-6.8, -3.2] dB (REAL=-4.8..-6.2), got ${hnrHi.toFixed(2)} dB`
  );
});

test("T1.21 [1C] Glottal-synchronized aspiration AM_F0 3.5-5.5 kHz (F2, G4)", () => {
  const am = getFixture("kuri").stats.am3555;
  assert.ok(
    am >= 0.14 && am <= 0.35,
    `Expected kuri AM_F0 3.5-5.5 kHz in [0.14, 0.35] (REAL=0.19-0.21), got ${am.toFixed(3)}`
  );
});

test("T1.22 [1C] 4.0-6.5 kHz continuity (zero crossover hole) (F3)", () => {
  const { stats } = getFixture("kuri");
  const ratio = stats.voicedBandDb(4000, 6500) - stats.voicedBandDb(200, 500);
  assert.ok(
    ratio >= -30.5 && ratio <= -21.0,
    `Expected kuri 4.0-6.5k rel 200-500 Hz in [-30.5, -21.0] dB (REAL=-28.3), got ${ratio.toFixed(2)} dB`
  );
});

test("T1.23 [1C] Dual-anchor 2.5-3.2 kHz shape balance & mega anatomical locks (F5)", () => {
  const t1 = getFixture("talk1").stats;
  const t2 = getFixture("talk2").stats;
  for (const [nm, shp] of [["Talk1", t1.shapeThirdOct], ["Talk2", t2.shapeThirdOct]]) {
    const v11 = shp[11]; // 2540 Hz rel mean20
    const v12 = shp[12]; // 3200 Hz rel mean20
    const avg = 0.5 * (v11 + v12);
    assert.ok(
      avg <= -3.5 && v11 <= -3.0 && v12 <= -3.5,
      `${nm} 2.5-3.2 kHz shape excess (Teto brightness bias!): v2540=${v11.toFixed(2)}, v3200=${v12.toFixed(2)}, avg=${avg.toFixed(2)} dB (need avg<=-3.5, v2540<=-3.0, v3200<=-3.5)`
    );
  }
  const gA = DM02_GESTURES.a;
  const h1 = evalDemonBodyHarmDb(265, 265, -28.5, gA.f1, gA.f2, gA.f3, 0, 0, gA.place);
  const h2 = evalDemonBodyHarmDb(530, 265, -28.5, gA.f1, gA.f2, gA.f3, 0, 0, gA.place) - h1;
  assert.ok(h2 >= -21 && h2 <= -13, `/a/ H2-H1=${h2.toFixed(2)} dB outside [-21, -13] dB`);
  for (const f of [6500, 7500, 9000, 10500]) {
    const hpc = evalDemonBodyHarmDb(f, 285, -27, gA.f1, gA.f2, gA.f3, 0, 0, gA.place) - h1;
    assert.ok(hpc < -25, `HPC at ${f} Hz = ${hpc.toFixed(2)} dB >= -25 dB`);
  }
});

// ===========================================================================
// Area 1D: Softened Piriform/Air Rebound & Phrase-Final Creak/Exhale (6 tests)
// ===========================================================================

test("T1.24 [1D] Softened piriform canyon-to-air rebound AirReb (F4, G7)", () => {
  const kAir = getFixture("kuri").stats.airReb;
  const t1Air = getFixture("talk1").stats.airReb;
  assert.ok(kAir >= 7.5 && kAir <= 15.0, `Expected kuri AirReb in [7.5, 15.0] dB, got ${kAir.toFixed(2)} dB`);
  assert.ok(t1Air >= 7.5 && t1Air <= 15.0, `Expected talk1 AirReb in [7.5, 15.0] dB, got ${t1Air.toFixed(2)} dB`);
});

test("T1.25 [1D] Preserved anatomical piriform fossa canyon PiriDrop (F4)", () => {
  const kP = getFixture("kuri").stats.piriDrop;
  const t1P = getFixture("talk1").stats.piriDrop;
  assert.ok(kP >= 14.0 && kP <= 26.5, `Expected kuri PiriDrop in [14.0, 26.5] dB, got ${kP.toFixed(2)} dB`);
  assert.ok(t1P >= 14.0 && t1P <= 26.5, `Expected talk1 PiriDrop in [14.0, 26.5] dB, got ${t1P.toFixed(2)} dB`);
});

test("T1.26 [1D] Dark rounded /o/ HF air suppression (F4)", () => {
  const sE = getFixture("vowel:e").spec;
  const sO = getFixture("vowel:o").spec;
  const diff = sE.bandDb(5000, 12000) - sO.bandDb(5000, 12000);
  assert.ok(diff > 12, `Expected decoded /e/-/o/ 5-12 kHz > 12 dB, got ${diff.toFixed(2)} dB`);
  const gE = DM02_GESTURES.e;
  const gO = DM02_GESTURES.o;
  const airE55 = evalDemonBodyVoicedAirPsdDb(5500, -28, gE.f1, gE.f2, gE.f3, 0, 0, gE.place);
  const airO55 = evalDemonBodyVoicedAirPsdDb(5500, -28, gO.f1, gO.f2, gO.f3, 0, 0, gO.place);
  assert.ok(airE55 - airO55 > 12, `Expected evalDemonBodyVoicedAirPsdDb(5500) /e/-/o/ > 12 dB, got ${(airE55 - airO55).toFixed(2)} dB`);
});

test("T1.27 [1D] Effort-coupled phrase-final creak & breathy exhale driveDb < -37 dB (F6)", () => {
  const lowPcm = decodeDm02(buildDm02FromGestures([
    { ms: 120, sym: "e", f0: 300, driveDb: -27 },
    { ms: 160, sym: "o", f0: 250, driveDb: -42 },
  ], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
  const modPcm = decodeDm02(buildDm02FromGestures([
    { ms: 120, sym: "e", f0: 300, driveDb: -27 },
    { ms: 160, sym: "o", f0: 250, driveDb: -27 },
  ], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
  const lowSpec = segmentSpecStats(lowPcm, 185, 305);
  const modSpec = segmentSpecStats(modPcm, 185, 305);
  const lowTilt = lowSpec.bandDb(1500, 4500) - lowSpec.bandDb(200, 1000);
  const modTilt = modSpec.bandDb(1500, 4500) - modSpec.bandDb(200, 1000);
  const subLow = lowSpec.bandDb(105, 155) - lowSpec.bandDb(215, 285);
  const subMod = modSpec.bandDb(105, 155) - modSpec.bandDb(215, 285);
  const lowSlice = lowPcm.subarray(Math.round(0.18 * DM02_SR), Math.round(0.31 * DM02_SR));
  const modSlice = modPcm.subarray(Math.round(0.18 * DM02_SR), Math.round(0.31 * DM02_SR));
  const fullHnr = (x) => {
    const L = Math.round(DM02_SR / 250);
    let best = 0;
    const W = Math.min(1920, x.length - L - 6);
    if (W < 400) return 0;
    for (let d = -4; d <= 4; d++) {
      let num = 0, e0 = 0, e1 = 0;
      for (let i = 0; i < W; i++) {
        const a = x[i], b = x[i + L + d];
        num += a * b; e0 += a * a; e1 += b * b;
      }
      best = Math.max(best, num / Math.sqrt(e0 * e1 + 1e-18));
    }
    const r = clamp(best, 1e-3, 0.999);
    return 10 * Math.log10(r / (1 - r));
  };
  const hnrDrop = fullHnr(modSlice) - fullHnr(lowSlice);
  assert.ok(
    modTilt - lowTilt >= 2.5,
    `Expected low-drive (-42 dB) /o/ HF tilt >=2.5 dB darker than -27 dB control, got ${(modTilt - lowTilt).toFixed(2)} dB`
  );
  assert.ok(
    subLow - subMod >= 6.0 || hnrDrop >= 3.0,
    `Expected low-drive /o/ subharmonic lift >=6 dB (got ${(subLow - subMod).toFixed(2)} dB) OR HNR drop >=3 dB (got ${hnrDrop.toFixed(2)} dB)`
  );
});

test("T1.28 [1D] Zero overlap of low-drive creak with loud mega driveDb > -37 dB (F6)", () => {
  // Non-flat 2-mora loud gesture (f0Spread=50 Hz, matching めが so flat-pitch rescue is inactive)
  const pcm = decodeDm02(buildDm02FromGestures([
    { ms: 160, sym: "e", f0: 305, f0End: 295, driveDb: -26.0 },
    { ms: 160, sym: "a", f0: 268, f0End: 255, driveDb: -28.5 },
  ], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
  const x16 = decimate3LP(pcm);
  const xbLo = biquadBP(pcm, DM02_SR, 100, 1500);
  for (const [sym, t0, t1, centerMs] of [["e", 75, 175, 125], ["a", 230, 330, 280]]) {
    const f0 = yinFrame16k(x16, Math.round((centerMs * 16000) / 1000)).f0;
    assert.ok(f0 >= 215 && f0 <= 420, `Loud /${sym}/ YIN f0=${f0.toFixed(1)} Hz out of range`);
    const sp = segmentSpecStats(pcm, t0, t1);
    const subRatio = sp.bandDb(0.42 * f0, 0.58 * f0) - sp.bandDb(0.85 * f0, 1.15 * f0);
    const hnrLo = bandHnr(pcm, xbLo, Math.round(((centerMs - 20) * DM02_SR) / 1000), 1920, Math.round(DM02_SR / f0));
    assert.ok(subRatio < -18, `Loud /${sym}/ subharmonic ratio=${subRatio.toFixed(2)} dB >= -18 dB`);
    assert.ok(hnrLo > 14, `Loud /${sym}/ low-band HNR=${hnrLo.toFixed(2)} dB <= 14 dB (f0=${f0.toFixed(1)} Hz)`);
  }
});

test("T1.29 [1D] Effort-coupled non-rectangular 8-13 kHz air (F4)", () => {
  const loud = decodeDm02(buildDm02FromGestures([{ ms: 180, sym: "e", f0: 290, driveDb: -26 }], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
  const soft = decodeDm02(buildDm02FromGestures([{ ms: 180, sym: "e", f0: 290, driveDb: -39 }], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
  const diff = segmentSpecStats(loud, 70, 190).bandDb(8000, 13000) - segmentSpecStats(soft, 70, 190).bandDb(8000, 13000);
  assert.ok(diff >= 8.0, `Expected 8-13 kHz air(-26 dB) - air(-39 dB) >= 8.0 dB, got ${diff.toFixed(2)} dB`);
});

// ===========================================================================
// Area 1E: Non-Colliding Consonant Acoustics & Voiced/Unvoiced Manner (10 tests)
// ===========================================================================

test("T1.30 [1E] Anterior sibilant /s/ exempt from 7.25 kHz piriform canyon (F10)", () => {
  const pcm = decodeDm02(buildDm02FromGestures([
    { ms: 80, sym: "s" },
    { ms: 120, sym: "a", f0: 280, driveDb: -28 },
  ], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
  const sp = segmentSpecStats(pcm, 45, 115);
  const diff = sp.bandDb(6200, 8500) - sp.bandDb(3600, 5000);
  assert.ok(sp.cent1_12k >= 6300 && sp.cent1_12k <= 7900, `Expected /s/ centroid in [6300, 7900] Hz, got ${sp.cent1_12k.toFixed(0)} Hz`);
  assert.ok(diff >= -4.0, `Expected /s/ b(6.2-8.5k)-b(3.6-5.0k) >= -4.0 dB (exempt from piriform canyon!), got ${diff.toFixed(2)} dB`);
});

test("T1.31 [1E] Postalveolar sibilant /sh/ clean 3.8-4.6 kHz peak (F10)", () => {
  const pcm = decodeDm02(buildDm02FromGestures([
    { ms: 80, sym: "sh" },
    { ms: 120, sym: "a", f0: 280, driveDb: -28 },
  ], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
  const sp = segmentSpecStats(pcm, 45, 115);
  const peakToMud = sp.bandDb(3500, 5000) - sp.bandDb(300, 800);
  assert.ok(sp.cent1_12k >= 3700 && sp.cent1_12k <= 4800, `Expected /sh/ centroid in [3700, 4800] Hz, got ${sp.cent1_12k.toFixed(0)} Hz`);
  assert.ok(peakToMud > 12.0, `Expected /sh/ b(3.5-5.0k)-b(0.3-0.8k) > 12 dB, got ${peakToMud.toFixed(2)} dB`);
});

test("T1.32 [1E] Sibilant spectral separation /s/ vs /sh/ (F10)", () => {
  const pS = decodeDm02(buildDm02FromGestures([{ ms: 80, sym: "s" }, { ms: 120, sym: "a", f0: 280, driveDb: -28 }], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
  const pSh = decodeDm02(buildDm02FromGestures([{ ms: 80, sym: "sh" }, { ms: 120, sym: "a", f0: 280, driveDb: -28 }], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
  const sep = segmentSpecStats(pS, 45, 115).cent1_12k - segmentSpecStats(pSh, 45, 115).cent1_12k;
  assert.ok(sep > 1600, `Expected cent(s) - cent(sh) > 1600 Hz, got ${sep.toFixed(0)} Hz`);
});

test("T1.33 [1E] Affricates /ch, ts/ distinct from fricatives /sh, s/ (F10)", () => {
  for (const [aff, fri] of [["ch", "sh"], ["ts", "s"]]) {
    const pA = decodeDm02(buildDm02FromGestures([{ ms: 70, sym: aff }, { ms: 120, sym: "a", f0: 280, driveDb: -28 }], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
    const pF = decodeDm02(buildDm02FromGestures([{ ms: 70, sym: fri }, { ms: 120, sym: "a", f0: 280, driveDb: -28 }], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
    let maxDiff = 0;
    for (let i = 0; i < pA.length; i++) maxDiff = Math.max(maxDiff, Math.abs(pA[i] - pF[i]));
    assert.ok(maxDiff > 1e-4, `/${aff}/ and /${fri}/ produced identical PCM!`);
    const rmse = thirdOctRmse(segmentSpecStats(pA, 40, 105).thirdOctDb, segmentSpecStats(pF, 40, 105).thirdOctDb);
    const onsetDiff = Math.abs(segmentSpecStats(pA, 40, 60).rmsDb - segmentSpecStats(pF, 40, 60).rmsDb);
    assert.ok(
      rmse > 1.5 || onsetDiff > 2.0,
      `Expected /${aff}/ vs /${fri}/ distinct acoustics (RMSE>1.5 dB or onset jump>2 dB), got RMSE=${rmse.toFixed(2)} dB, onsetDiff=${onsetDiff.toFixed(2)} dB`
    );
  }
});

test("T1.34 [1E] Alveolar plosive /t/ crisp 3.3-3.8 kHz burst & /t/ != /r/ (F10, F11)", () => {
  const pT = decodeDm02(buildDm02FromGestures([{ ms: 30, sym: "t" }, { ms: 120, sym: "a", f0: 280, driveDb: -28 }], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
  const pR = decodeDm02(buildDm02FromGestures([{ ms: 80, sym: "a", f0: 280 }, { ms: 20, sym: "r" }, { ms: 80, sym: "a", f0: 280 }], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
  const spT = segmentSpecStats(pT, 40, 70);
  const spR = segmentSpecStats(pR, 120, 140);
  const tDiff = spT.bandDb(2800, 4500) - spT.bandDb(300, 800);
  assert.ok(tDiff >= -4.0, `Expected /t/ b(2.8-4.5k) >= b(0.3-0.8k)-4 dB, got ${tDiff.toFixed(2)} dB`);
  assert.ok(spT.cent1_12k >= 3100 && spT.cent1_12k <= 4800, `Expected /t/ centroid in [3100, 4800] Hz, got ${spT.cent1_12k.toFixed(0)} Hz`);
  const rmseTR = thirdOctRmse(spT.thirdOctDb, spR.thirdOctDb);
  assert.ok(rmseTR > 4.0, `Expected /t/ vs /r/ distinct (RMSE > 4.0 dB), got ${rmseTR.toFixed(2)} dB`);
});

test("T1.35 [1E] Voiced intervocalic alveolar tap /r/ (F11)", () => {
  const ara = synthesizeDemonDm02("あら");
  const { rows } = parseDm02Bytes(ara.dm02);
  const unv = rows.filter((r) => r.f0 === 0 && r.driveDb > -80);
  assert.equal(unv.length, 0, `Expected voiced intervocalic /r/ in "あら" (0 unvoiced rows), got ${unv.length} unvoiced rows`);
});

test("T1.36 [1E] Glottal aspirate /h/ vs labial plosive /p/ & soft manner 0..3 acoustics (F10)", () => {
  const pH = decodeDm02(buildDm02FromGestures([{ ms: 60, sym: "h" }, { ms: 120, sym: "i", f0: 280, driveDb: -28 }], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
  const pP = decodeDm02(buildDm02FromGestures([{ ms: 60, sym: "p" }, { ms: 120, sym: "i", f0: 280, driveDb: -28 }], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
  const hEarly = segmentSpecStats(pH, 50, 70).rmsDb;
  const hLate = segmentSpecStats(pH, 70, 90).rmsDb;
  assert.ok(hLate >= hEarly - 6.0, `Expected sustained /h/ breath (30-50ms >= 10-30ms - 6 dB), got early=${hEarly.toFixed(2)}, late=${hLate.toFixed(2)} dB`);
  const hiDiff = segmentSpecStats(pH, 45, 95).bandDb(1800, 4200) - segmentSpecStats(pP, 45, 95).bandDb(1800, 4200);
  assert.ok(hiDiff > 8.0, `Expected [h,i] b(1.8-4.2k) > [p,i] by >8 dB, got ${hiDiff.toFixed(2)} dB`);

  // Unvoiced manner code 0..3 (constr < 0.25 soft closure/exhale): finite, click-free, quieter than plosive/sibilant at same driveDb
  const makeManner = (constr, place) => {
    const rows = [
      ...Array.from({ length: 4 }, () => ({ f0: 0, driveDb: -96 })),
      ...Array.from({ length: 6 }, () => ({ f0: 0, driveDb: -42, f1: 450, f2: 2200, f3: 3200, nasal: 0, constr, place })),
      ...Array.from({ length: 8 }, () => ({ f0: 280, driveDb: -28, f1: 900, f2: 1450, f3: 3050, nasal: 0, constr: 0, place: 0.5 })),
      ...Array.from({ length: 4 }, () => ({ f0: 0, driveDb: -96 })),
    ];
    return decodeDm02(buildDm02Bytes(rows), { seed: 20260419 });
  };
  const pSoft = makeManner(2 / 15, 0.5);
  const pSib = makeManner(9 / 15, 0.85);
  const pPlo = makeManner(1.0, 0.55);
  for (let i = 0; i < pSoft.length; i++) assert.ok(Number.isFinite(pSoft[i]), `Manner 0..3 non-finite sample at ${i}`);
  assert.equal(measureAirCaress1D(pSoft, DM02_SR).electricClickFlag, false, `Manner 0..3 soft exhale triggered electricClickFlag`);
  const softRms = segmentSpecStats(pSoft, 45, 95).rmsDb;
  const refRms = Math.max(segmentSpecStats(pSib, 45, 95).rmsDb, segmentSpecStats(pPlo, 45, 95).rmsDb);
  assert.ok(
    softRms <= refRms - 3.0,
    `Expected manner 0..3 soft closure/exhale quieter than plosive/sibilant by >=3 dB at same drive, got soft=${softRms.toFixed(2)} vs ref=${refRms.toFixed(2)} dBFS`
  );
});

test("T1.37 [1E] Velar plosive /k/ coarticulation & high-band tail (F10)", () => {
  const pKi = decodeDm02(buildDm02FromGestures([{ ms: 30, sym: "k" }, { ms: 120, sym: "i", f0: 280, driveDb: -28 }], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
  const pKo = decodeDm02(buildDm02FromGestures([{ ms: 30, sym: "k" }, { ms: 120, sym: "o", f0: 280, driveDb: -28 }], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
  const pKu = decodeDm02(buildDm02FromGestures([{ ms: 30, sym: "k" }, { ms: 120, sym: "u", f0: 280, driveDb: -28 }], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
  const cKi = segmentSpecStats(pKi, 40, 70).cent1_6k;
  const cKo = segmentSpecStats(pKo, 40, 70).cent1_6k;
  const spKu = segmentSpecStats(pKu, 40, 70);
  const tailDiff = spKu.bandDb(5500, 12000) - spKu.bandDb(1500, 2500);
  assert.ok(cKi - cKo > 400, `Expected cent1_6k(ki) - cent1_6k(ko) > 400 Hz, got ki=${cKi.toFixed(0)}, ko=${cKo.toFixed(0)}`);
  assert.ok(tailDiff > -26, `Expected [k,u] HF tail b(5.5-12k)-b(1.5-2.5k) > -26 dB, got ${tailDiff.toFixed(2)} dB`);
});

test("T1.38 [1E] Nasal /n/ alveolar F2 protection vs labial /m/ (の != も) (F11)", () => {
  const pNo = decodeDm02(buildDm02FromGestures([{ ms: 50, sym: "n", f0: 280, driveDb: -28 }, { ms: 120, sym: "o", f0: 280, driveDb: -28 }], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
  const pMo = decodeDm02(buildDm02FromGestures([{ ms: 50, sym: "m", f0: 280, driveDb: -28 }, { ms: 120, sym: "o", f0: 280, driveDb: -28 }], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
  const diff = segmentSpecStats(pNo, 45, 105).bandDb(1500, 2800) - segmentSpecStats(pMo, 45, 105).bandDb(1500, 2800);
  assert.ok(diff >= 4.0, `Expected [n,o] - [m,o] in 1.5-2.8 kHz >= 4.0 dB, got ${diff.toFixed(2)} dB`);
});

test("T1.39 [1E] Voiced obstruents /b, d, g, z, j/ voicing & place/manner separation (F11)", () => {
  const specs = {};
  for (const sym of ["b", "d", "g", "z", "j"]) {
    const dm02 = buildDm02FromGestures([{ ms: 50, sym, f0: 280, driveDb: -28 }, { ms: 120, sym: "a", f0: 280, driveDb: -28 }], { leadMs: 40, tailMs: 40 });
    const { rows } = parseDm02Bytes(dm02);
    for (let i = 4; i < 9; i++) {
      assert.ok(rows[i].f0 >= DM02_F0_MIN, `Expected voiced /${sym}/ row ${i} f0 >= ${DM02_F0_MIN}, got ${rows[i].f0}`);
    }
    specs[sym] = segmentSpecStats(decodeDm02(dm02, { seed: 20260419 }), 45, 90);
  }
  assert.ok(specs.d.cent1_12k > specs.b.cent1_12k + 400, `Expected cent(d) > cent(b)+400 Hz, got d=${specs.d.cent1_12k.toFixed(0)}, b=${specs.b.cent1_12k.toFixed(0)}`);
  const fricAvg = 0.5 * (specs.z.bandDb(3500, 8500) + specs.j.bandDb(3500, 8500));
  const stopAvg = 0.5 * (specs.b.bandDb(3500, 8500) + specs.g.bandDb(3500, 8500));
  assert.ok(fricAvg - stopAvg >= 3.0, `Expected voiced fricatives z/j 3.5-8.5k >= b/g + 3 dB, got ${(fricAvg - stopAvg).toFixed(2)} dB`);
});

// ===========================================================================
// Area 1F: Local Aerodynamics, Microprosody & Coarticulation (6 tests)
// ===========================================================================

test("T1.40 [1F] Kill global flatDriveAmt — local edge ramp & spin-down survive dynamic utterances (F8)", () => {
  const dm02B = buildDm02FromGestures([
    { ms: 80, sym: "e", f0: 300, driveDb: -24 },
    { ms: 80, sym: "o", f0: 260, driveDb: -38 },
    { ms: 50, sym: "sil" },
    { ms: 100, sym: "a", f0: 280, driveDb: -26 },
    { ms: 50, sym: "sil" },
  ], { leadMs: 40, tailMs: 40 });
  const pcmB = decodeDm02(dm02B, { seed: 20260419 });
  // Trailing /a/ starts at 40+80+80+50 = 250 ms, ends at 350 ms
  const onset10 = segmentSpecStats(pcmB, 250, 260).rmsDb;
  const midCore = segmentSpecStats(pcmB, 285, 315).rmsDb;
  const spinTail = segmentSpecStats(pcmB, 350, 365).rmsDb;
  const ac = measureAirCaress1D(pcmB, DM02_SR);
  assert.equal(ac.electricClickFlag, false, `Dynamic utterance triggered electricClickFlag`);
  assert.ok(midCore - onset10 >= 3.0, `Expected smooth local onset ramp (mid - first10ms >= 3 dB) at driveSpread=14 dB, got ${(midCore - onset10).toFixed(2)} dB`);
  assert.ok(spinTail > -65.0, `Expected laryngeal spin-down release tail > -65 dBFS in [350..365 ms], got ${spinTail.toFixed(2)} dBFS`);
});

test("T1.41 [1F] Active dynamic range P95 - P10 on continuous TTS (F8, G11)", () => {
  for (const name of ["kuri", "talk1", "talk2"]) {
    const dr = getFixture(name).stats.dynRangeP95P10;
    assert.ok(dr >= 22.0 && dr <= 34.0, `Expected ${name} active DynR in [22.0, 34.0] dB, got ${dr.toFixed(2)} dB`);
  }
});

test("T1.42 [1F] Living |dRMS| & 0.5-4 Hz phrase envelope modulation (F8, G15)", () => {
  const s1 = getFixture("talk1").stats;
  const s2 = getFixture("talk2").stats;
  assert.ok(s1.dRms20Med >= 0.48 && s1.dRms20Med <= 1.80, `Talk1 dRms20Med=${s1.dRms20Med.toFixed(3)} outside [0.48, 1.80]`);
  assert.ok(s2.dRms20Med >= 0.48 && s2.dRms20Med <= 1.80, `Talk2 dRms20Med=${s2.dRms20Med.toFixed(3)} outside [0.48, 1.80]`);
  assert.ok(s2.modShare054Hz >= 0.72 && s2.modShare054Hz <= 0.90, `Talk2 modShare054Hz=${s2.modShare054Hz.toFixed(3)} outside [0.72, 0.90]`);
});

test("T1.43 [1F] Universal laryngeal microprosody (voiced obstruent dip & post-stop onset lift) (F9)", () => {
  // Prepend non-flat 340 Hz anchor (>25% voiced rows, spread=3.36 st > 1.6 st) so flatPitchAmt === 0!
  // aga layout: 0..40 lead | 40..140 e(340) | 140..200 sil | 200..280 a1(280) | 280..330 g(280) | 330..410 a2(280) | 410..450 tail
  const aga = decodeDm02(buildDm02FromGestures([
    { ms: 100, sym: "e", f0: 340, driveDb: -27 },
    { ms: 60, sym: "sil" },
    { ms: 80, sym: "a", f0: 280, driveDb: -27 },
    { ms: 50, sym: "g", f0: 280, driveDb: -27 },
    { ms: 80, sym: "a", f0: 280, driveDb: -27 },
  ], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
  // ka layout: 0..40 lead | 40..120 e(340) | 120..180 sil | 180..210 k | 210..330 a(280) | 330..370 tail
  const ka = decodeDm02(buildDm02FromGestures([
    { ms: 80, sym: "e", f0: 340, driveDb: -27 },
    { ms: 60, sym: "sil" },
    { ms: 30, sym: "k" },
    { ms: 120, sym: "a", f0: 280, driveDb: -27 },
  ], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
  const x16Aga = decimate3LP(aga);
  const f0A1 = yinFrame16k(x16Aga, Math.round(0.240 * 16000)).f0;
  const f0G = yinFrame16k(x16Aga, Math.round(0.305 * 16000)).f0;
  const f0A2 = yinFrame16k(x16Aga, Math.round(0.370 * 16000)).f0;
  assert.ok(
    f0G <= Math.min(f0A1, f0A2) - 1.0 && f0G <= 0.5 * (f0A1 + f0A2) - 1.5,
    `Expected voiced obstruent /g/ true F0 dip below BOTH neighbors (<=min-1 & <=avg-1.5 Hz), got a1=${f0A1.toFixed(1)}, g=${f0G.toFixed(1)}, a2=${f0A2.toFixed(1)}`
  );

  const x16Ka = decimate3LP(ka);
  const f0On = yinFrame16k(x16Ka, Math.round(0.228 * 16000)).f0;
  const f0Mid = yinFrame16k(x16Ka, Math.round(0.290 * 16000)).f0;
  assert.ok(f0On >= f0Mid + 1.5, `Expected post-voiceless-stop /k+a/ onset F0 lift >= +1.5 Hz, got onset=${f0On.toFixed(1)}, mid=${f0Mid.toFixed(1)}`);
});

test("T1.44 [1F] Post-unvoiced CV formant locus glide (zero UTAU seam) (F9)", () => {
  // Prepend non-flat 340 Hz anchor so flatPitchAmt === 0; measure post-OLA onset [+8..+30 ms]
  // 0..40 lead | 40..120 o(340) | 120..170 sil | 170..200 stop | 200..320 a(280) | 320..360 tail
  const onsets = {};
  for (const stop of ["p", "t", "k"]) {
    const pcm = decodeDm02(buildDm02FromGestures([
      { ms: 80, sym: "o", f0: 340, driveDb: -28 },
      { ms: 50, sym: "sil" },
      { ms: 30, sym: stop },
      { ms: 120, sym: "a", f0: 280, driveDb: -28 },
    ], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
    const on = segmentSpecStats(pcm, 208, 232).thirdOctDb;
    const st = segmentSpecStats(pcm, 265, 305).thirdOctDb;
    const rmse = thirdOctRmse(on, st);
    assert.ok(rmse >= 1.5, `Expected [${stop},a] CV onset-to-steady glide RMSE >= 1.5 dB, got ${rmse.toFixed(2)} dB`);
    onsets[stop] = on;
  }
  const ptSep = thirdOctRmse(onsets.p, onsets.t);
  assert.ok(ptSep >= 1.5, `Expected [p,a] vs [t,a] onset locus separation >= 1.5 dB, got ${ptSep.toFixed(2)} dB`);
});

test("T1.45 [1F] Edge F0 micro-flutter fltE on voiced spans (F8, G13)", () => {
  const f1 = getFixture("talk1").stats.fltEdgeSt;
  const f2 = getFixture("talk2").stats.fltEdgeSt;
  assert.ok(f1 >= 0.11 && f1 <= 0.40, `Talk1 fltEdgeSt=${f1.toFixed(3)} st outside [0.11, 0.40]`);
  assert.ok(f2 >= 0.11 && f2 <= 0.40, `Talk2 fltEdgeSt=${f2.toFixed(3)} st outside [0.11, 0.40]`);
});

// ===========================================================================
// Area 1G: Ultra-Thin EQ-Free Resolver Discipline (6 tests)
// ===========================================================================

test("T1.46 [1G] Resolver line-count hard ceiling <= 250 lines (F13)", () => {
  const { totalLines, files } = auditResolverTree(RESOLVER_PATH);
  for (const f of files) {
    assert.equal(f.unclosedComment, false, `${path.basename(f.filePath)} has unclosed /* block comment`);
  }
  assert.ok(totalLines <= 250, `Resolver tree (${files.length} file(s)) has ${totalLines} lines > 250 ceiling`);
});

test("T1.47 [1G] Resolver import allowlist (zero external / legacy codec / dynamic imports) (F13)", () => {
  const { files } = auditResolverTree(RESOLVER_PATH);
  const rootFile = files[0];
  assert.ok(
    rootFile.imports.some((s) => s.replace(/[?#].*$/, "") === "./dm02_body_codec.mjs"),
    `Resolver must import ./dm02_body_codec.mjs`
  );
  for (const f of files) {
    assert.equal(f.unclosedComment, false, `${path.basename(f.filePath)} has unclosed /* block comment`);
    assert.equal(f.missingImports.length, 0, `${path.basename(f.filePath)} has missing relative import(s): ${f.missingImports.join(", ")}`);
    assert.ok(!/\bimport\s*\(/.test(f.code), `Forbidden dynamic import() in ${path.basename(f.filePath)}`);
    for (const s of f.imports) {
      const cleanS = s.replace(/[?#].*$/, "");
      assert.ok(cleanS.startsWith("./") || cleanS.startsWith("../"), `Non-relative import in ${path.basename(f.filePath)}: ${s}`);
      assert.ok(!/manifold|pca|koe_codec|fs01|dm01_codec|air_caress/i.test(cleanS), `Forbidden legacy/DSP import: ${s}`);
    }
  }
});

test("T1.48 [1G] Zero EQ / spectral / HNR / tilt / air / formant overrides in resolver (F13)", () => {
  const { files } = auditResolverTree(RESOLVER_PATH);
  const eqRe = /evalDemonBody|biquad|fft|stft|poleDb|fantHpc|airPsd|hnr|formant|canyon|angelAir|piriform|chinkAlpha|resM1/i;
  const formantRe = /\b(?:f1|f2|f3|nasal|constr|place)\s*:|\.\s*(?:f1|f2|f3|nasal|constr|place)\b|["'`](?:f1|f2|f3|nasal|constr|place)["'`]|\{(?:(?:[^{}()\[\];]|\([^()]*\)|\[[^\[\]]*\])*,)?\s*(?:f1|f2|f3|nasal|constr|place)\s*[,}]|\b(?:get|set)\s+(?:f1|f2|f3|nasal|constr|place)\s*\(/;
  for (const f of files) {
    assert.equal(f.unclosedComment, false, `${path.basename(f.filePath)} has unclosed /* block comment`);
    assert.ok(!eqRe.test(f.code), `${path.basename(f.filePath)} contains forbidden spectral/EQ/HNR/air identifier`);
    assert.ok(!formantRe.test(f.code), `${path.basename(f.filePath)} contains manual formant/nasal/constr/place override`);
  }
});

test("T1.49 [1G] Zero manual consonant drive hacks & +4 Hz pitch spikes in resolver (F13)", () => {
  const { files } = auditResolverTree(RESOLVER_PATH);
  for (const f of files) {
    assert.equal(f.unclosedComment, false, `${path.basename(f.filePath)} has unclosed /* block comment`);
    assert.ok(!/f0A\s*\+\s*4/.test(f.code), `Resolver still contains manual +4 Hz consonant pitch spike`);
    assert.ok(!/sym\s*===\s*["']m["']\s*\?\s*vDrive\s*-/.test(f.code), `Resolver still contains manual m/n/N/g/d/b drive hack chain`);
  }
  const { rows } = parseDm02Bytes(resolveDemonDm02("めが"));
  const eRows = rows.filter((r) => r.f0 > 0 && r.nasal < 0.2 && r.constr < 0.15 && r.f2 > 2200);
  const gRows = rows.filter((r) => r.f0 > 0 && r.nasal < 0.2 && r.constr >= 0.2);
  assert.ok(eRows.length >= 2 && gRows.length >= 2, `Failed to partition /e/ (${eRows.length}) and /g/ (${gRows.length}) rows in "めが"`);
  const eLast = eRows[eRows.length - 1].f0;
  const gMax = Math.max(...gRows.map((r) => r.f0));
  assert.ok(gMax <= eLast + 1.5, `Resolver emits upward /g/ F0 spike: eLast=${eLast.toFixed(1)}, gMax=${gMax.toFixed(1)}`);

  // Behavioral check (immune to variable renaming & partial-hack retention): medial /m/, /d/, AND /n/ must not be slashed >= 3.5 dB below their own mora vowel
  const amedanea = parseDm02Bytes(resolveDemonDm02("あめだねあ")).rows;
  const findCvPair = (allRows, isCons, isVow) => {
    let cs = -1, ce = -1;
    for (let i = 0; i < allRows.length; i++) {
      if (isCons(allRows[i])) {
        if (cs < 0) cs = i;
        ce = i + 1;
      } else if (cs >= 0) {
        break;
      }
    }
    if (cs < 0) return { cRows: [], vRows: [] };
    let vs = -1, ve = -1;
    for (let i = ce; i < allRows.length; i++) {
      if (isVow(allRows[i])) {
        if (vs < 0) vs = i;
        ve = i + 1;
      } else if (vs >= 0) {
        break;
      }
    }
    return { cRows: allRows.slice(cs, ce), vRows: vs >= 0 ? allRows.slice(vs, ve) : [] };
  };
  const isVowE = (r) => r.f0 > 0 && r.nasal < 0.15 && r.constr < 0.15 && r.f2 > 2200;
  const isVowA = (r) => r.f0 > 0 && r.nasal < 0.15 && r.constr < 0.15 && r.f1 > 800 && r.f2 < 2100;
  const cvChecks = [
    ["/m/->/e/", findCvPair(amedanea, (r) => r.f0 > 0 && r.nasal > 0.70, isVowE)],
    ["/d/->/a/", findCvPair(amedanea, (r) => r.f0 > 0 && r.nasal < 0.15 && r.constr >= 0.40, isVowA)],
    ["/n/->/e/", findCvPair(amedanea, (r) => r.f0 > 0 && r.nasal >= 0.30 && r.nasal <= 0.70, isVowE)],
  ];
  for (const [lbl, { cRows, vRows }] of cvChecks) {
    assert.ok(cRows.length >= 2 && vRows.length >= 2, `Failed to partition ${lbl} (c=${cRows.length}, v=${vRows.length}) in "あめだねあ"`);
    const cDrv = median(cRows.map((r) => r.driveDb));
    const vDrv = median(vRows.map((r) => r.driveDb));
    assert.ok(cDrv >= vDrv - 3.5, `Resolver applies manual consonant drive hack on ${lbl}: cDrv=${cDrv.toFixed(2)} vs vDrv=${vDrv.toFixed(2)} dB`);
  }
});

test("T1.50 [1G] resolveDemonDm02 wire compliance across canonical texts (F13)", () => {
  for (const name of ["kuri", "talk1", "talk2"]) {
    const { dm02, parsed } = getFixture(name);
    assert.equal(parsed.version, 1);
    assert.equal(dm02.length, DM02_HEADER_BYTES + parsed.rows.length * DM02_ROW_BYTES);
    for (const r of parsed.rows) {
      if (r.f0 > 0) assert.ok(r.f0 >= DM02_F0_MIN && r.f0 <= DM02_F0_MAX, `${name}: f0=${r.f0} out of range`);
      assert.ok(r.driveDb === -96 || (r.driveDb >= DM02_DRIVE_MIN - 0.5 && r.driveDb <= DM02_DRIVE_MAX + 0.5), `${name}: driveDb=${r.driveDb} out of range`);
    }
  }
});

test("T1.51 [1G] synthesizeDemonDm02 end-to-end Air-Caress contract (F13)", () => {
  for (const name of ["kuri", "talk1", "talk2"]) {
    const fx = getFixture(name);
    assert.equal(fx.sr, 48000);
    assert.equal(fx.hop, 480);
    let peak = 0;
    for (let i = 0; i < fx.pcm.length; i++) {
      assert.ok(Number.isFinite(fx.pcm[i]), `${name}: non-finite sample at ${i}`);
      const a = Math.abs(fx.pcm[i]);
      if (a > peak) peak = a;
    }
    assert.ok(peak > 0.02 && peak <= 0.96, `${name}: peak=${peak.toFixed(3)} outside (0.02, 0.96]`);
    const ac = measureAirCaress1D(fx.pcm, fx.sr);
    assert.equal(ac.electricClickFlag, false, `${name}: electricClickFlag=true`);
    assert.equal(ac.vacuumPauseFlag, false, `${name}: vacuumPauseFlag=true`);
  }
});

// ===========================================================================
// Area 1H: Japanese Phonology & Multi-AP Tokyo Prosody (9 tests)
// ===========================================================================

test("T1.52 [1H] Long-vowel coalescence おう->おー and えい->えー (F15)", () => {
  const rKou = parseDm02Bytes(resolveDemonDm02("こう")).rows.filter((r) => r.f0 > 0);
  const rSei = parseDm02Bytes(resolveDemonDm02("せい")).rows.filter((r) => r.f0 > 0);
  assert.ok(rKou.length >= 6 && rSei.length >= 6);
  const maxF2Kou = Math.max(...rKou.map((r) => r.f2));
  const minF1Sei = Math.min(...rSei.map((r) => r.f1));
  assert.ok(maxF2Kou < 1550, `Expected "こう" coalesced /o:/ max(f2) < 1550 Hz (no /u/ jump), got ${maxF2Kou.toFixed(0)} Hz`);
  assert.ok(minF1Sei > 580, `Expected "せい" coalesced /e:/ min(f1) > 580 Hz (no /i/ drop), got ${minF1Sei.toFixed(0)} Hz`);
});

test("T1.53 [1H] Geminate っ assimilation: fricative lengthening vs single stop hold (F15)", () => {
  const rowsIssho = parseDm02Bytes(resolveDemonDm02("いっしょ")).rows;
  const actIdx = rowsIssho.map((r, i) => (r.driveDb > -80 ? i : -1)).filter((i) => i >= 0);
  const interiorSil = rowsIssho.slice(actIdx[0], actIdx[actIdx.length - 1] + 1).filter((r) => r.driveDb === -96).length;
  const unvSh = rowsIssho.filter((r) => r.f0 === 0 && r.driveDb > -80).length;
  assert.equal(interiorSil, 0, `Expected 0 dead stop-silence rows inside "いっしょ", got ${interiorSil}`);
  assert.ok(unvSh >= 10, `Expected geminate /sh/ >= 10 rows (100 ms) in "いっしょ", got ${unvSh}`);

  const rowsKitte = parseDm02Bytes(resolveDemonDm02("きって")).rows;
  const actK = rowsKitte.map((r, i) => (r.driveDb > -80 ? i : -1)).filter((i) => i >= 0);
  const kitteSil = rowsKitte.slice(actK[0], actK[actK.length - 1] + 1).filter((r) => r.driveDb === -96).length;
  assert.ok(kitteSil >= 9 && kitteSil <= 16, `Expected single geminate stop hold 9..16 silent rows in "きって", got ${kitteSil}`);
});

test("T1.54 [1H] Tokyo high-vowel devoicing あした, です/ます & Vfrac (F15, G12)", () => {
  const rows = parseDm02Bytes(resolveDemonDm02("あしたです")).rows;
  const active = rows.filter((r) => r.driveDb > -80);
  const voiced = active.filter((r) => r.f0 > 0);
  const wireVfrac = voiced.length / Math.max(1, active.length);
  assert.ok(wireVfrac < 0.65, `Expected devoiced "あしたです" wire voiced fraction < 0.65, got ${wireVfrac.toFixed(2)}`);
  const t2Vfrac = getFixture("talk2").stats.vFrac;
  assert.ok(t2Vfrac >= 0.55 && t2Vfrac <= 0.76, `Expected Talk2 active vFrac in [0.55, 0.76], got ${t2Vfrac.toFixed(3)}`);
});

test("T1.55 [1H] Moraic ん place assimilation あんぱ / あんた / あんか (F15)", () => {
  const nasPlace = (txt) => {
    const nr = parseDm02Bytes(resolveDemonDm02(txt)).rows.filter((r) => r.nasal > 0.30);
    assert.ok(nr.length >= 2, `Expected >=2 nasal rows in "${txt}", got ${nr.length}`);
    return median(nr.map((r) => r.place));
  };
  const pPa = nasPlace("あんぱ");
  const pTa = nasPlace("あんた");
  const pKa = nasPlace("あんか");
  assert.ok(pPa < 0.25, `Expected labial ん in "あんぱ" place < 0.25, got ${pPa.toFixed(3)}`);
  assert.ok(pTa > 0.55, `Expected alveolar ん in "あんた" place > 0.55, got ${pTa.toFixed(3)}`);
  assert.ok(pKa >= 0.20 && pKa <= 0.55, `Expected uvular/velar ん in "あんか" place in [0.20, 0.55], got ${pKa.toFixed(3)}`);
});

test("T1.56 [1H] Extended katakana ふぁ/ふぇ/てぃ/でぃ/しぇ/じぇ/ちぇ/ゔ (F15)", () => {
  const mAll = kanaToMoras("ふぁふぇてぃでぃしぇじぇちぇゔ").filter((m) => m.type === "mora");
  assert.equal(mAll.length, 8, `Expected 8 distinct extended-katakana moras, got ${mAll.length}`);
  const mCafe = kanaToMoras("カフェラテ").filter((m) => m.type === "mora");
  assert.equal(mCafe.length, 4, `Expected 4 moras for "カフェラテ", got ${mCafe.length}`);
  const feRows = parseDm02Bytes(resolveDemonDm02("カフェ")).rows.filter((r) => r.f0 > 0);
  assert.ok(feRows.some((r) => r.f1 > 650 && r.f2 > 2400), `Expected /e/ formant after ふぇ in "カフェ"`);
  const tiRows = parseDm02Bytes(resolveDemonDm02("てぃ")).rows.filter((r) => r.f0 > 0);
  assert.ok(tiRows.length > 0 && tiRows.some((r) => r.f1 < 550 && r.f2 > 2800), `Expected /i/ formant at end of "てぃ"`);
});

test("T1.57 [1H] Grammatical particle reading は->わ, へ->え with lexical controls (F15)", () => {
  const unvCount = (txt) => parseDm02Bytes(resolveDemonDm02(txt)).rows.filter((r) => r.f0 === 0 && r.driveDb > -80).length;
  // Comma-free phrase ensures F14 clause-boundary inhalation breath never confounds particle は->わ
  assert.equal(unvCount("みんなはあめ"), 0, `Particle は in "みんなはあめ" emitted unvoiced /h/`);
  assert.equal(unvCount("うみへおいで"), 0, `Particle へ in "うみへおいで" emitted unvoiced /h/`);
  const konRows = parseDm02Bytes(resolveDemonDm02("こんにちは")).rows;
  const activeIdx = konRows.map((r, i) => (r.driveDb > -80 ? i : -1)).filter((i) => i >= 0);
  const tailRows = konRows.slice(Math.max(0, activeIdx[activeIdx.length - 1] - 12), activeIdx[activeIdx.length - 1] + 1);
  assert.equal(tailRows.filter((r) => r.f0 === 0 && r.driveDb > -80).length, 0, `"こんにちは" final は should be voiced /w,a/`);
  assert.ok(unvCount("はな") >= 2, `Lexical control "はな" lost unvoiced /h/`);
  assert.ok(unvCount("へや") >= 2, `Lexical control "へや" lost unvoiced /h/`);
});

test("T1.58 [1H] Declarative 。 falling F0 vs interrogative ？ rising F0 (F13)", () => {
  const voicedF0 = (txt) => parseDm02Bytes(resolveDemonDm02(txt)).rows.filter((r) => r.f0 > 0).map((r) => r.f0);
  const dF0 = voicedF0("あそぼうよ。");
  const qF0 = voicedF0("あそぼうよ？");
  const dLastStart = dF0[Math.max(0, dF0.length - 8)];
  const dLastEnd = dF0[dF0.length - 1];
  assert.ok(dLastEnd <= dLastStart + 3.0, `Declarative 。 rises at end: ${dLastStart.toFixed(1)} -> ${dLastEnd.toFixed(1)} Hz`);
  assert.ok(dLastEnd < dF0[0], `Declarative 。 end (${dLastEnd.toFixed(1)}) not below start (${dF0[0].toFixed(1)})`);
  const qLastStart = qF0[Math.max(0, qF0.length - 10)];
  const qLastEnd = qF0[qF0.length - 1];
  assert.ok(qLastEnd >= qLastStart + 25.0, `Interrogative ？ final rise < +25 Hz: ${qLastStart.toFixed(1)} -> ${qLastEnd.toFixed(1)} Hz`);
});

test("T1.59 [1H] Multi-AP Tokyo F0 dynamics IQR, |dF0/dt|, clause variety & ' accent marks (F14, G14)", () => {
  const s1 = getFixture("talk1").stats;
  const s2 = getFixture("talk2").stats;
  assert.ok(s2.f0IqrSt >= 2.5, `Expected Talk2 F0 IQR >= 2.5 st, got ${s2.f0IqrSt.toFixed(2)} st`);
  assert.ok(s1.df0DtMedSt >= 8.5 && s1.df0DtMedSt <= 18.0, `Talk1 |dF0/dt|=${s1.df0DtMedSt.toFixed(2)} outside [8.5, 18.0] st/s`);
  assert.ok(s2.df0DtMedSt >= 8.5 && s2.df0DtMedSt <= 18.0, `Talk2 |dF0/dt|=${s2.df0DtMedSt.toFixed(2)} outside [8.5, 18.0] st/s`);

  // Check clause onsets in Talk2 are not identical clones (F14-breath-aware pause detection; zero silent skip!)
  const rows = getFixture("talk2").parsed.rows;
  const pauses = findInteriorClausePauseRuns(rows, 10);
  const clauseStarts = [];
  const firstV = rows.find((r) => r.f0 > 0);
  if (firstV) clauseStarts.push(firstV.f0);
  for (const [, pEnd] of pauses) {
    const nextV = rows.slice(pEnd).find((r) => r.f0 > 0);
    if (nextV) clauseStarts.push(nextV.f0);
  }
  assert.ok(clauseStarts.length >= 2, `Expected >=2 clause onsets in Talk2, got ${clauseStarts.length}`);
  const spread = Math.max(...clauseStarts) - Math.min(...clauseStarts);
  assert.ok(spread > 3.0, `Talk2 clause starting F0s appear cloned: [${clauseStarts.map((x) => x.toFixed(1)).join(", ")}]`);

  // Explicit ' pitch-accent contrast check ("あ'め" H-L rain vs "あめ'" L-H candy — 100% voiced, immune to devoicing)
  const vF0 = (txt) => parseDm02Bytes(resolveDemonDm02(txt)).rows.filter((r) => r.f0 > 0).map((r) => r.f0);
  const fHL = vF0("あ'め");
  const fLH = vF0("あめ'");
  assert.ok(fHL.length >= 6 && fLH.length >= 6, `Accent test moras too short: HL=${fHL.length}, LH=${fLH.length}`);
  const minL = Math.min(fHL.length, fLH.length);
  let maxDiff = 0;
  for (let i = 0; i < minL; i++) maxDiff = Math.max(maxDiff, Math.abs(fHL[i] - fLH[i]));
  const slopeHL = median(fHL.slice(0, Math.max(2, Math.floor(fHL.length * 0.4)))) - median(fHL.slice(Math.floor(fHL.length * 0.6)));
  const slopeLH = median(fLH.slice(0, Math.max(2, Math.floor(fLH.length * 0.4)))) - median(fLH.slice(Math.floor(fLH.length * 0.6)));
  assert.ok(
    maxDiff >= 12.0 && slopeHL > slopeLH + 10.0,
    `Expected distinct ' pitch-accent contours ("あ'め" vs "あめ'"), got maxDiff=${maxDiff.toFixed(1)} Hz, slopeHL=${slopeHL.toFixed(1)}, slopeLH=${slopeLH.toFixed(1)}`
  );
});

test("T1.60 [1H] speed scaling & clause-boundary soft inhalation breath (F14)", () => {
  const fast = resolveDemonDm02(TEXT_KURI, { speed: 1.3 });
  const slow = resolveDemonDm02(TEXT_KURI, { speed: 0.8 });
  assert.ok(fast.length < slow.length * 0.72, `Expected len(1.3)=${fast.length} < len(0.8)*0.72=${(slow.length * 0.72).toFixed(0)}`);
  const t2 = getFixture("talk2");
  const ac = measureAirCaress1D(t2.pcm, t2.sr);
  assert.equal(ac.vacuumPauseFlag, false, `Talk2 clause boundary triggered vacuumPauseFlag`);

  // Verify F14: soft 30-70 ms (3..7 rows) inhalation breath inside Talk2's inter-sentence/clause boundary pause
  const rows = t2.parsed.rows;
  const pauses = findInteriorClausePauseRuns(rows, 10);
  assert.ok(pauses.length >= 1, `Talk2 missing interior clause/sentence boundary pause`);
  let foundBreath = false;
  for (const [ps, pe] of pauses) {
    let run = 0;
    for (let i = ps; i < pe; i++) {
      const r = rows[i];
      if (r.f0 === 0 && r.constr < 0.50 && r.driveDb >= -72 && r.driveDb <= -42) {
        run++;
      } else {
        if (run >= 3 && run <= 7) foundBreath = true;
        run = 0;
      }
    }
    if (run >= 3 && run <= 7) foundBreath = true;
  }
  assert.ok(
    foundBreath,
    `Talk2 missing F14 30-70 ms soft inhalation breath (f0===0, constr<0.50, driveDb in [-72,-42]) inside boundary pause`
  );
});
