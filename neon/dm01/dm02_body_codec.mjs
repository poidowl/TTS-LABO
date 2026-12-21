/**
 * neon/dm01/dm02_body_codec.mjs
 *
 * DM02 — Pure Physical `demon`-Instrument Format (`8 B / 10 ms = 6.4 kbps`).
 *
 * Subtraction-first ("削ぎ落とし") format design:
 *   Instead of encoding arbitrary 69-D spectra (which lets clumsy resolvers write non-demon
 *   chest buzz, dark /e/, vertical trenches, and smears sharp formant bells via global PCA),
 *   DM02 hardwires `demon`'s measured physical vocal instrument directly into the decoder:
 *     - Fixed effort/jaw-coupled exact Newton-solved Fant (1995) LF glottal derivative & Ug(tau) flow
 *     - Fixed 5-pole DF2T cascade vocal tract (F1..F5 + trachea/nasal/piriform zeros)
 *     - Fixed upper anatomy: `F4` (~4.2 kHz angel bell), `F5` (~4.88 kHz), Fant higher-pole
 *       correction, and `demon`'s invariant `7.25 kHz` piriform fossa canyon + `8.5–15 kHz` studio air
 *     - Pitch-synchronous glottal open-phase aspiration (voice + air fused in every glottal cycle)
 *     - Built-in local articulatory inertia & laryngeal aerodynamics (zero utterance-global drive switches)
 *
 *   Each 8-byte row (`10 ms`) exposes ONLY physiological gestures inside `demon`'s anatomy:
 *     [0..1] f0Q16         : 0 (unvoiced/silence) or 1..65535 -> [215..420 Hz]
 *     [2]    driveU8       : 0 (silence) or 1..255 -> [-84..-20 dB]
 *     [3]    f1U8          : jaw opening [260..1050 Hz]
 *     [4]    f2U8          : tongue frontness [950..3100 Hz]
 *     [5]    f3U8          : lip/anterior cavity [2500..3800 Hz]
 *     [6]    nasalU8       : velopharyngeal nasal coupling [0..1]
 *     [7]    constrPlaceU8 : high 4b = place [0..1]; low 4b = voiced constriction [0..1] OR
 *                            unvoiced manner on f0Q16 === 0 && driveU8 > 0 (14..15 plosive,
 *                            11..13 affricate, 8..10 sibilant/fricative, 4..7 aspirate, 0..3 soft exhale)
 *
 * Zero neural weights. Zero recorded audio. Zero external dependencies. Deterministic JS.
 */

export const DM02_MAGIC = "DM02";
export const DM02_VERSION = 1;
export const DM02_HEADER_BYTES = 16;
export const DM02_ROW_BYTES = 8;
export const DM02_SR = 48000;
export const DM02_HOP = 480; // 10 ms @ 48 kHz
export const DM02_WIN = 960; // 20 ms Hann window (50% OLA)

export const DM02_F0_MIN = 215.0;
export const DM02_F0_MAX = 420.0;
export const DM02_DRIVE_MIN = -84.0;
export const DM02_DRIVE_MAX = -20.0;
export const DM02_F1_MIN = 260.0;
export const DM02_F1_MAX = 1050.0;
export const DM02_F2_MIN = 950.0;
export const DM02_F2_MAX = 3100.0;
export const DM02_F3_MIN = 2500.0;
export const DM02_F3_MAX = 3800.0;

// Canonical minimal phoneme gestures (ONLY textbook IPA vocal-tract coordinates — zero EQ!)
// Unvoiced 4-bit manner nibbles (round(constr*15)): 14..15 plosive, 11..13 affricate, 8..10 fricative, 4..7 aspirate, 0..3 exhale
export const DM02_GESTURES = Object.freeze({
  a:  Object.freeze({ f1: 950, f2: 1710, f3: 3200, nasal: 0.00, constr: 0.00, place: 0.30 }),
  i:  Object.freeze({ f1: 475, f2: 3060, f3: 3680, nasal: 0.00, constr: 0.00, place: 0.90 }),
  u:  Object.freeze({ f1: 485, f2: 2050, f3: 3080, nasal: 0.00, constr: 0.00, place: 0.25 }),
  e:  Object.freeze({ f1: 720, f2: 2790, f3: 3420, nasal: 0.00, constr: 0.00, place: 0.78 }),
  o:  Object.freeze({ f1: 650, f2: 1180, f3: 2780, nasal: 0.00, constr: 0.00, place: 0.15 }),
  N:  Object.freeze({ f1: 440, f2: 1580, f3: 2980, nasal: 0.64, constr: 0.08, place: 0.42 }),
  m:  Object.freeze({ f1: 305, f2: 1180, f3: 2880, nasal: 0.96, constr: 0.25, place: 0.05 }),
  n:  Object.freeze({ f1: 420, f2: 2050, f3: 3200, nasal: 0.54, constr: 0.14, place: 0.72 }),
  g:  Object.freeze({ f1: 645, f2: 2280, f3: 3380, nasal: 0.00, constr: 0.34, place: 0.42 }),
  d:  Object.freeze({ f1: 350, f2: 2260, f3: 3280, nasal: 0.00, constr: 0.72, place: 0.73 }),
  b:  Object.freeze({ f1: 360, f2: 1180, f3: 2880, nasal: 0.00, constr: 0.78, place: 0.08 }),
  r:  Object.freeze({ f1: 430, f2: 2450, f3: 3420, nasal: 0.00, constr: 0.55, place: 0.70 }),
  k:  Object.freeze({ f1: 420, f2: 2050, f3: 3150, nasal: 0.00, constr: 1.00, place: 0.40 }),
  t:  Object.freeze({ f1: 380, f2: 2260, f3: 3280, nasal: 0.00, constr: 1.00, place: 0.73 }),
  p:  Object.freeze({ f1: 360, f2: 1250, f3: 2900, nasal: 0.00, constr: 1.00, place: 0.13 }),
  ch: Object.freeze({ f1: 340, f2: 2780, f3: 3480, nasal: 0.00, constr: 0.80, place: 0.80 }),
  ts: Object.freeze({ f1: 340, f2: 2300, f3: 3320, nasal: 0.00, constr: 0.80, place: 0.93 }),
  s:  Object.freeze({ f1: 340, f2: 2340, f3: 3320, nasal: 0.00, constr: 0.60, place: 0.93 }),
  sh: Object.freeze({ f1: 340, f2: 2780, f3: 3480, nasal: 0.00, constr: 0.60, place: 0.80 }),
  f:  Object.freeze({ f1: 400, f2: 1650, f3: 3050, nasal: 0.00, constr: 0.60, place: 0.13 }),
  h:  Object.freeze({ f1: 480, f2: 1960, f3: 3200, nasal: 0.00, constr: 0.33, place: 0.20 }),
  br: Object.freeze({ f1: 520, f2: 1750, f3: 2950, nasal: 0.00, constr: 0.13, place: 0.20 }),
  y:  Object.freeze({ f1: 410, f2: 2860, f3: 3560, nasal: 0.00, constr: 0.00, place: 0.88 }),
  w:  Object.freeze({ f1: 440, f2: 1120, f3: 2820, nasal: 0.00, constr: 0.00, place: 0.12 }),
  z:  Object.freeze({ f1: 380, f2: 2300, f3: 3320, nasal: 0.00, constr: 0.58, place: 0.94 }),
  j:  Object.freeze({ f1: 380, f2: 2760, f3: 3480, nasal: 0.00, constr: 0.58, place: 0.84 }),
  v:  Object.freeze({ f1: 380, f2: 1220, f3: 2900, nasal: 0.00, constr: 0.53, place: 0.13 }),
});
const DEFAULT_UNVOICED_SYMS = new Set(["k", "t", "p", "ch", "ts", "s", "sh", "f", "h", "br"]);

const TWO_PI = Math.PI * 2;
const FFT_N = 1024;
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const mix = (a, b, u) => a + (b - a) * u;
const dbToLin = (db) => Math.pow(10, db / 20);
const bell = (x, c, w) => Math.exp(-0.5 * ((x - c) / w) ** 2);

const HANN_960 = new Float64Array(DM02_WIN);
let W1 = 0;
let W2 = 0;
for (let i = 0; i < DM02_WIN; i++) {
  const w = 0.5 - 0.5 * Math.cos((TWO_PI * i) / DM02_WIN);
  HANN_960[i] = w;
  W1 += w;
  W2 += w * w;
}
// Exact Parseval OLA scaling for 20ms Hann window @ 10ms hop, FFT_N=1024:
//   E[out_k^2] = (W2 / hop) * (2 * M^2 / FFT_N^2) = A^2  ==>  M = A * FFT_N * sqrt(hop / (2 * W2))
const PARSEVAL_OLA_SCALE = FFT_N * Math.sqrt(DM02_HOP / (2 * W2));

function makeRng(seed = 20260419) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fftInPlace(re, im, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let tmp = re[i]; re[i] = re[j]; re[j] = tmp;
      tmp = im[i]; im[i] = im[j]; im[j] = tmp;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (inverse ? 2 : -2) * Math.PI / len;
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
        const nextWRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextWRe;
      }
    }
  }
  if (inverse) {
    const invN = 1 / n;
    for (let i = 0; i < n; i++) { re[i] *= invN; im[i] *= invN; }
  }
}

export function clampDemonBodyF0(f0Hz) {
  if (!Number.isFinite(f0Hz) || f0Hz <= 0) return 0;
  let f = f0Hz;
  while (f < DM02_F0_MIN) f *= 2;
  while (f > DM02_F0_MAX) f *= 0.5;
  return clamp(f, DM02_F0_MIN, DM02_F0_MAX);
}

// ---------------------------------------------------------------------------
// Output Safety: C^1/C^2 Odd-Symmetric Soft Clipper (F7)
// ---------------------------------------------------------------------------
export function softClipC1(v, threshold = 0.85, headroom = 0.10) {
  if (!Number.isFinite(v)) return 0;
  const av = Math.abs(v);
  if (av <= threshold) return v;
  return (v < 0 ? -1 : 1) * (threshold + headroom * Math.tanh((av - threshold) / headroom));
}

// ---------------------------------------------------------------------------
// F1: Exact Fant (1995) LF Glottal Flow Derivative E(tau) & Flow Ug(tau)
//     Standard acoustic negative-GCI polarity: E(Te) = -1.0 before RMS norm
// ---------------------------------------------------------------------------
const LF_MAX_H = 64;
const LF_AM_BASE = 0.77; // Calibrated chink floor for U_g^2 aspiration AM (centers G4 cleanly inside [0.16, 0.28])
const LF_CACHE = new Map();

function solveLf(RdIn) {
  const Rd = clamp(RdIn, 0.35, 2.50);
  const Ra = (-1.0 + 4.8 * Rd) / 100.0;
  const Rk = (22.4 + 11.8 * Rd) / 100.0;
  const RgDen = 4.0 * Math.max(0.015, (0.11 * Rd) / (0.5 + 1.2 * Rk) - Ra);
  const Rg = clamp(Rk / RgDen, 0.55, 2.2);
  const Tp = 1.0 / (2.0 * Rg);
  const Te = Math.min(0.95, Tp * (1.0 + Rk));
  const Ta = Math.max(0.005, Ra);
  const D = 1.0 - Te;
  const wg = Math.PI / Tp;

  // 1. Return-phase decay eps solving eps * Ta = 1 - exp(-eps * D)
  let eps = (1.0 - Math.exp(-D / Ta)) / Ta;
  for (let it = 0; it < 8; it++) {
    const eD = Math.exp(-eps * D);
    const f = eps * Ta - 1.0 + eD;
    const df = Ta - D * eD;
    if (Math.abs(df) < 1e-14) break;
    eps -= f / df;
  }
  const eD = Math.exp(-eps * D);
  const invEpsTa = 1.0 / Math.max(1e-12, eps * Ta);
  const Aret = -invEpsTa * ((1.0 - eD) / eps - D * eD);

  // 2. Open-phase growth alpha enforcing exact zero-mean flow integral = 0
  const se = Math.sin(wg * Te);
  const ce = Math.cos(wg * Te);
  let alpha = 3.5 / Rd - 1.5;
  for (let it = 0; it < 10; it++) {
    const em = Math.exp(-alpha * Te);
    const N = -(alpha * se - wg * ce + wg * em);
    const M = se * (alpha * alpha + wg * wg);
    const Np = -(se - wg * Te * em);
    const Mp = 2.0 * alpha * se;
    const Aop = N / M;
    const dAop = (Np * M - N * Mp) / (M * M);
    if (Math.abs(dAop) < 1e-14) break;
    const step = (Aop + Aret) / dAop;
    alpha -= clamp(step, -4.0, 4.0);
    if (Math.abs(step) < 1e-12) break;
  }

  const E0 = -1.0 / (Math.exp(alpha * Te) * se);
  const a2w2 = alpha * alpha + wg * wg;
  const UgMax = (E0 * wg * (Math.exp(alpha * Tp) + 1.0)) / a2w2;
  const exp2 = Math.exp(2.0 * alpha * Te);
  const t1 = Math.abs(alpha) < 1e-6 ? Te : (exp2 - 1.0) / (2.0 * alpha);
  const t2 =
    (exp2 * (2.0 * alpha * Math.cos(2.0 * wg * Te) + 2.0 * wg * Math.sin(2.0 * wg * Te)) - 2.0 * alpha) /
    (4.0 * a2w2);
  const Pop = 0.5 * E0 * E0 * (t1 - t2);
  const Pret = invEpsTa * invEpsTa * ((1.0 - eD * eD) / (2.0 * eps) - (2.0 * eD * (1.0 - eD)) / eps + D * eD * eD);
  const Erms = Math.sqrt(Math.max(1e-18, Pop + Pret));
  const invErms = 1.0 / Erms;
  const invUgMax = 1.0 / Math.max(1e-12, UgMax);

  const lf = {
    Rd, Tp, Te, Ta, D, wg, eps, eD, invEpsTa, alpha, E0, a2w2, Erms, invErms, invUgMax,
    amRms: 0.44,
    exhAmRms: 0.65,
    cloudAmRms: 0.65,
    airAmRms: 0.65,
    harmAmp: new Float64Array(LF_MAX_H + 1),
    harmDb: new Float64Array(LF_MAX_H + 1),
  };

  // Exact RMS of flow-squared aspiration AM, linear-flow F6 exhale AM, and coherent cloud/air AM envelopes
  const NS = 64;
  let amSq = 0;
  let exhAmSq = 0;
  let cloudAmSq = 0;
  let airAmSq = 0;
  for (let i = 0; i < NS; i++) {
    const u = evalLfUg((i + 0.5) / NS, lf);
    const u2 = u * u;
    const m = LF_AM_BASE + (1.0 - LF_AM_BASE) * u2;
    amSq += m * m;
    const em = 0.50 + 0.50 * u;
    exhAmSq += em * em;
    const cm = 0.89 + 0.22 * u2;
    cloudAmSq += cm * cm;
    const am = 0.48 + 0.96 * u;
    airAmSq += am * am;
  }
  lf.amRms = Math.sqrt(amSq / NS);
  lf.exhAmRms = Math.sqrt(exhAmSq / NS);
  lf.cloudAmRms = Math.sqrt(cloudAmSq / NS);
  lf.airAmRms = Math.sqrt(airAmSq / NS);

  // Exact analytical Fourier cosine harmonic amplitudes A_k (sum 0.5 * A_k^2 = 1.0)
  const expATe = Math.exp(alpha * Te);
  for (let k = 1; k <= LF_MAX_H; k++) {
    const wk = TWO_PI * k;
    const bp = wg - wk;
    const bm = -wg - wk;
    const dp = alpha * alpha + bp * bp;
    const dm = alpha * alpha + bm * bm;
    const cbp = Math.cos(bp * Te), sbp = Math.sin(bp * Te);
    const cbm = Math.cos(bm * Te), sbm = Math.sin(bm * Te);
    const numPRe = expATe * cbp - 1.0, numPIm = expATe * sbp;
    const numMRe = expATe * cbm - 1.0, numMIm = expATe * sbm;
    const pRe = (numPRe * alpha + numPIm * bp) / dp;
    const pIm = (numPIm * alpha - numPRe * bp) / dp;
    const mRe = (numMRe * alpha + numMIm * bm) / dm;
    const mIm = (numMIm * alpha - numMRe * bm) / dm;
    const opRe = 0.5 * E0 * (pIm - mIm);
    const opIm = -0.5 * E0 * (pRe - mRe);

    const cTe = Math.cos(wk * Te), sTe = Math.sin(wk * Te);
    const denR = eps * eps + wk * wk;
    const r1Re = ((cTe - eD) * eps - sTe * wk) / denR;
    const r1Im = (-sTe * eps - (cTe - eD) * wk) / denR;
    const r2Re = (eD / wk) * sTe;
    const r2Im = -(eD / wk) * (1.0 - cTe);
    const retRe = -invEpsTa * (r1Re + r2Re);
    const retIm = -invEpsTa * (r1Im + r2Im);

    const ak = 2.0 * Math.hypot(opRe + retRe, opIm + retIm) * invErms;
    lf.harmAmp[k] = ak;
    lf.harmDb[k] = 20.0 * Math.log10(Math.max(1e-12, ak));
  }
  return lf;
}

function getLfCached(Rd) {
  const key = Math.round(clamp(Rd, 0.35, 2.50) * 200);
  let lf = LF_CACHE.get(key);
  if (!lf) {
    lf = solveLf(key / 200);
    LF_CACHE.set(key, lf);
  }
  return lf;
}

function evalLfE(tau, lf) {
  if (tau <= lf.Te) {
    return lf.E0 * Math.exp(lf.alpha * tau) * Math.sin(lf.wg * tau) * lf.invErms;
  }
  return -lf.invEpsTa * (Math.exp(-lf.eps * (tau - lf.Te)) - lf.eD) * lf.invErms;
}

function evalLfUg(tau, lf) {
  if (tau <= lf.Te) {
    const wt = lf.wg * tau;
    const u = (lf.E0 / lf.a2w2) * (Math.exp(lf.alpha * tau) * (lf.alpha * Math.sin(wt) - lf.wg * Math.cos(wt)) + lf.wg);
    return clamp(u * lf.invUgMax, 0.0, 1.0);
  }
  const u = lf.invEpsTa * ((Math.exp(-lf.eps * (tau - lf.Te)) - lf.eD) / lf.eps - (1.0 - tau) * lf.eD);
  return clamp(u * lf.invUgMax, 0.0, 1.0);
}

function evalLfHarmDbCont(lf, kReal) {
  if (kReal <= 1.0) return lf.harmDb[1];
  if (kReal >= LF_MAX_H) return lf.harmDb[LF_MAX_H] - 12.0 * Math.log2(kReal / LF_MAX_H);
  const k0 = Math.floor(kReal);
  const u = kReal - k0;
  return lf.harmDb[k0] * (1.0 - u) + lf.harmDb[k0 + 1] * u;
}

function computeModalRd(driveDb, F1, nasal, constr) {
  const soft = clamp((-25.5 - driveDb) / 12.0, 0.0, 1.5);
  const jaw = clamp((F1 - 710.0) / 240.0, 0.0, 1.2);
  return clamp(0.775 + 0.025 * soft + 0.03 * jaw + 0.02 * nasal + 0.03 * constr, 0.72, 0.99);
}

// ---------------------------------------------------------------------------
// F2: 48 kHz Direct Form II Transposed (DF2T) Biquad Primitives & Shared Cascade
// ---------------------------------------------------------------------------
function makeBiquad() {
  return { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0, z1: 0, z2: 0 };
}

function setIdentity(bq) {
  bq.b0 = 1; bq.b1 = 0; bq.b2 = 0; bq.a1 = 0; bq.a2 = 0;
}

function stepBiquad(bq, x) {
  const y = bq.b0 * x + bq.z1;
  bq.z1 = bq.b1 * x - bq.a1 * y + bq.z2;
  bq.z2 = bq.b2 * x - bq.a2 * y;
  return y;
}

function biquadMag2(bq, cosW, cos2W) {
  const num =
    bq.b0 * bq.b0 + bq.b1 * bq.b1 + bq.b2 * bq.b2 +
    2.0 * (bq.b0 * bq.b1 + bq.b1 * bq.b2) * cosW +
    2.0 * (bq.b0 * bq.b2) * cos2W;
  const den =
    1.0 + bq.a1 * bq.a1 + bq.a2 * bq.a2 +
    2.0 * (bq.a1 + bq.a1 * bq.a2) * cosW +
    2.0 * bq.a2 * cos2W;
  return Math.max(1e-18, num) / Math.max(1e-18, den);
}

function setRes(bq, F, B, sr = DM02_SR) {
  const fc = clamp(F, 120.0, sr * 0.44);
  const bw = clamp(B, 75.0, 3200.0);
  const r = Math.exp((-Math.PI * bw) / sr);
  const a1 = -2.0 * r * Math.cos((TWO_PI * fc) / sr);
  const a2 = r * r;
  bq.b0 = 1.0 + a1 + a2;
  bq.b1 = 0.0;
  bq.b2 = 0.0;
  bq.a1 = a1;
  bq.a2 = a2;
}

function setPeak(bq, F, Q, gainDb, sr = DM02_SR) {
  if (Math.abs(gainDb) < 0.02) {
    setIdentity(bq);
    return;
  }
  const A = Math.pow(10, gainDb / 40.0);
  const w0 = (TWO_PI * clamp(F, 120.0, sr * 0.45)) / sr;
  const cw = Math.cos(w0);
  const al = Math.sin(w0) / (2.0 * Math.max(0.25, Q));
  const invA0 = 1.0 / (1.0 + al / A);
  bq.b0 = (1.0 + al * A) * invA0;
  bq.b1 = -2.0 * cw * invA0;
  bq.b2 = (1.0 - al * A) * invA0;
  bq.a1 = bq.b1;
  bq.a2 = (1.0 - al / A) * invA0;
}

function setHighShelf1(bq, fc, gainDb, sr = DM02_SR) {
  if (Math.abs(gainDb) < 0.02) {
    setIdentity(bq);
    return;
  }
  const g = Math.pow(10, gainDb / 20.0);
  const K = Math.tan((Math.PI * clamp(fc, 60.0, sr * 0.45)) / sr);
  const Km = K * Math.sqrt(g);
  const invA0 = 1.0 / (Km + 1.0);
  bq.b0 = (Km + g) * invA0;
  bq.b1 = (Km - g) * invA0;
  bq.b2 = 0.0;
  bq.a1 = (Km - 1.0) * invA0;
  bq.a2 = 0.0;
}

function setLowShelf1(bq, fc, gainDb, sr = DM02_SR) {
  if (Math.abs(gainDb) < 0.02) {
    setIdentity(bq);
    return;
  }
  const g = Math.pow(10, gainDb / 20.0);
  const K = Math.tan((Math.PI * clamp(fc, 60.0, sr * 0.45)) / sr);
  const Km = K / Math.sqrt(g);
  const invA0 = 1.0 / (Km + 1.0);
  bq.b0 = (g * Km + 1.0) * invA0;
  bq.b1 = (g * Km - 1.0) * invA0;
  bq.b2 = 0.0;
  bq.a1 = (Km - 1.0) * invA0;
  bq.a2 = 0.0;
}

function setHighShelf2(bq, fc, gainDb, Q, sr = DM02_SR) {
  if (Math.abs(gainDb) < 0.02) {
    setIdentity(bq);
    return;
  }
  const A = Math.pow(10, gainDb / 40.0);
  const w0 = (TWO_PI * clamp(fc, 60.0, sr * 0.45)) / sr;
  const cw = Math.cos(w0);
  const al = Math.sin(w0) / (2.0 * Math.max(0.25, Q));
  const sq = 2.0 * Math.sqrt(A) * al;
  const invA0 = 1.0 / ((A + 1.0) - (A - 1.0) * cw + sq);
  bq.b0 = A * ((A + 1.0) + (A - 1.0) * cw + sq) * invA0;
  bq.b1 = -2.0 * A * ((A - 1.0) + (A + 1.0) * cw) * invA0;
  bq.b2 = A * ((A + 1.0) + (A - 1.0) * cw - sq) * invA0;
  bq.a1 = 2.0 * ((A - 1.0) - (A + 1.0) * cw) * invA0;
  bq.a2 = ((A + 1.0) - (A - 1.0) * cw - sq) * invA0;
}

function setHP2(bq, fc, Q = Math.SQRT1_2, sr = DM02_SR) {
  const w0 = (TWO_PI * clamp(fc, 40.0, sr * 0.45)) / sr;
  const cw = Math.cos(w0);
  const al = Math.sin(w0) / (2.0 * Q);
  const invA0 = 1.0 / (1.0 + al);
  const c = (1.0 + cw) * 0.5 * invA0;
  bq.b0 = c;
  bq.b1 = -2.0 * c;
  bq.b2 = c;
  bq.a1 = -2.0 * cw * invA0;
  bq.a2 = (1.0 - al) * invA0;
}

function setLP2(bq, fc, Q = Math.SQRT1_2, sr = DM02_SR) {
  const w0 = (TWO_PI * clamp(fc, 40.0, sr * 0.45)) / sr;
  const cw = Math.cos(w0);
  const al = Math.sin(w0) / (2.0 * Q);
  const invA0 = 1.0 / (1.0 + al);
  const c = (1.0 - cw) * 0.5 * invA0;
  bq.b0 = c;
  bq.b1 = 2.0 * c;
  bq.b2 = c;
  bq.a1 = -2.0 * cw * invA0;
  bq.a2 = (1.0 - al) * invA0;
}

function setBandpass(bq, fc, bw, sr = DM02_SR) {
  const f = clamp(fc, 120.0, sr * 0.44);
  const q = clamp(f / Math.max(80.0, bw), 0.5, 18.0);
  const w0 = (TWO_PI * f) / sr;
  const cw = Math.cos(w0);
  const al = Math.sin(w0) / (2.0 * q);
  const invA0 = 1.0 / (1.0 + al);
  bq.b0 = al * invA0;
  bq.b1 = 0.0;
  bq.b2 = -al * invA0;
  bq.a1 = -2.0 * cw * invA0;
  bq.a2 = (1.0 - al) * invA0;
}

function makeTractChain(sr = DM02_SR) {
  const ch = {
    f1: makeBiquad(),
    f2: makeBiquad(),
    f3: makeBiquad(),
    f4: makeBiquad(),
    f5: makeBiquad(),
    glTilt: makeBiquad(),
    glH1: makeBiquad(),
    prox: makeBiquad(),
    hpc: makeBiquad(),
    trachZ: makeBiquad(),
    trachP: makeBiquad(),
    hypo: makeBiquad(),
    nasZ: makeBiquad(),
    nasSh: makeBiquad(),
    closeV: makeBiquad(),
    piri: makeBiquad(),
    roundSh: makeBiquad(),
    conSh: makeBiquad(),
    midWarm: makeBiquad(),
    stages: null,
  };
  // Fixed upper-anatomy / close-mic stages for this sample rate (clean 5-pole low-phase-dispersion cascade!)
  setRes(ch.f5, 4880.0, 290.0, sr);
  setLowShelf1(ch.prox, 220.0, 4.5, sr);
  setHighShelf2(ch.hpc, 5150.0, 14.2, 0.72, sr);
  setPeak(ch.piri, 7520.0, 2.4, -20.2, sr);
  ch.stages = [
    ch.f1, ch.f2, ch.f3, ch.f4, ch.f5,
    ch.glTilt, ch.glH1, ch.prox, ch.hpc,
    ch.trachZ, ch.trachP, ch.hypo,
    ch.nasZ, ch.nasSh, ch.closeV, ch.piri, ch.roundSh, ch.conSh, ch.midWarm,
  ];
  return ch;
}

function updateTractChain(ch, driveDb, f0, F1, F2, F3, nasal, constr, place, sr = DM02_SR) {
  const soft = clamp((-25.5 - driveDb) / 12.0, 0.0, 1.5);
  const jaw = clamp((F1 - 710.0) / 240.0, 0.0, 1.2);
  const back = clamp((2780.0 - F2) / 1300.0, 0.0, 1.2);
  const nonNas = clamp((0.25 - nasal) / 0.25, 0.0, 1.0);
  const round = clamp((1500.0 - F2) / 420.0, 0.0, 1.0) * nonNas;
  const closeV = clamp((620.0 - F1) / 115.0, 0.0, 1.0) * nonNas;
  const highFrontH = closeV * clamp((F2 - 2450.0) / 450.0, 0.0, 1.0);
  const closeBackU = closeV * (1.0 - highFrontH);
  const softMelt = clamp((-30.5 - driveDb) / 11.0, 0.0, 1.0) * (1.0 - highFrontH);

  // Strictly orthogonal consonant-place acoustic indicators (all 0.000 on /m, e, g, a/!)
  const alvNas = clamp((place - 0.45) / 0.25, 0.0, 1.0) * clamp(nasal / 0.35, 0.0, 1.0);
  const labOcc = clamp((constr - 0.35) / 0.35, 0.0, 1.0) * clamp((0.25 - place) / 0.18, 0.0, 1.0) * nonNas;
  const alvStop =
    clamp((constr - 0.54) / 0.12, 0.0, 1.0) *
    clamp((place - 0.55) / 0.15, 0.0, 1.0) *
    clamp((0.80 - place) / 0.08, 0.0, 1.0) *
    nonNas;

  // Physical female cascade bandwidths (dual-anchored 2.5-3.2 kHz warmth + clean G5/G6/G8/G9!)
  const B1 = (134.0 + 84.0 * jaw + 14.0 * closeV) * (1.0 + 0.35 * nasal + 0.24 * constr + 0.14 * soft);
  const B2 =
    (92.0 + 46.0 * back) *
    (1.0 - 0.12 * round) *
    (1.0 - 0.20 * alvStop) *
    (1.0 + 0.38 * nasal + 0.26 * constr + 0.14 * soft);
  const B3 = (122.0 + 30.0 * back + 16.0 * jaw) * (1.0 + 0.28 * nasal + 0.20 * constr + 0.08 * soft);

  setRes(ch.f1, F1, B1, sr);
  setRes(ch.f2, F2, B2, sr);
  setRes(ch.f3, F3, B3, sr);
  const convEff = clamp((-29.5 - driveDb) / 9.0, 0.0, 1.2);
  setRes(ch.f4, 4200.0 + 35.0 * (1.0 - back), 365.0 + 185.0 * convEff + 155.0 * jaw, sr);

  // Effort-coupled glottal spectral tilt (Fant 1995) + F0-tracking H1 glottal formant
  setHighShelf1(ch.glTilt, 605.0, -15.6 - 5.2 * soft * (1.0 - 0.65 * alvNas), sr);
  setPeak(ch.glH1, clamp(f0, DM02_F0_MIN, DM02_F0_MAX), 1.32, 5.2 + 3.2 * soft + 7.3 * jaw - 4.0 * alvNas, sr);

  // Tracheal & hypopharyngeal anti-resonances (+ alveolar nasal FN2 ~ 1460 Hz)
  setPeak(ch.trachZ, 1255.0, 2.6, -2.6 * (1.0 - 0.50 * nasal) * (1.0 - alvNas), sr);
  setPeak(ch.trachP, mix(1560.0, 1460.0, alvNas), mix(2.2, 1.30, alvNas), mix(2.8 * (1.0 - 0.50 * jaw), 19.6, alvNas), sr);
  setPeak(ch.hypo, mix(3720.0, 3620.0, clamp(soft / 0.85, 0.0, 1.0)), mix(3.8, 3.4, clamp(soft / 0.85, 0.0, 1.0)), (-5.6 - 2.8 * soft - 1.6 * back * (1.0 - alvStop)) * (1.0 - 0.50 * closeBackU), sr);

  // Nasal side-branch
  if (nasal > 0.01) {
    const fNz = mix(690.0, 1020.0, clamp(place, 0.0, 1.0)) - 100.0 * alvNas;
    setPeak(ch.nasZ, fNz, 2.2, (-10.8 + 3.2 * alvNas) * nasal, sr);
    setHighShelf1(ch.nasSh, 1050.0, (-4.5 + 2.7 * alvNas) * nasal, sr);
  } else {
    setIdentity(ch.nasZ);
    setIdentity(ch.nasSh);
  }

  // Close-vowel oral-roof valley (/i, u/ only; strictly 0 on m/e/g/a)
  if (closeV > 0.01) {
    setPeak(ch.closeV, 1680.0, 1.25, -closeV * (3.8 + 4.8 * highFrontH), sr);
  } else {
    setIdentity(ch.closeV);
  }

  // Lip rounding (/o/) & soft effort shelf + place-aware voiced constriction shadow + effort-coupled epilaryngeal warmth
  const roundGain = -14.5 * round - 4.2 * softMelt * (1.0 - alvStop);
  setHighShelf1(ch.roundSh, round > 0.15 ? 2080.0 : 2150.0, roundGain, sr);
  const conFc = mix(3100.0, 1200.0, labOcc);
  const conGain = mix(-7.5, -2.5, alvStop) * constr - 10.5 * labOcc;
  setHighShelf1(ch.conSh, conFc, conGain, sr);
  setPeak(ch.midWarm, mix(2820.0, 3260.0, clamp(soft / 0.85, 0.0, 1.0)), 1.10, (-1.9 - 5.8 * soft - 1.1 * back * (1.0 - alvStop)) * (1.0 - 0.68 * highFrontH) + 7.5 * alvStop, sr);
}

function stepTractChain(ch, x) {
  const st = ch.stages;
  let y = x;
  for (let i = 0; i < st.length; i++) y = stepBiquad(st[i], y);
  return y;
}

function evalChainMag2(ch, freq, sr = DM02_SR) {
  const w = (TWO_PI * freq) / sr;
  const cw = Math.cos(w);
  const c2w = 2.0 * cw * cw - 1.0;
  const st = ch.stages;
  let m2 = 1.0;
  for (let i = 0; i < st.length; i++) m2 *= biquadMag2(st[i], cw, c2w);
  return m2;
}

// ---------------------------------------------------------------------------
// F10-TD: Continuous 48 kHz Causal 8-Stage DF2T Aerodynamic Unvoiced Cascade
//         (replaces 100 Hz random-phase STFT OLA — zero phasiness, zero pre-echo!)
// ---------------------------------------------------------------------------
function resetChainStates(ch) {
  const st = ch.stages;
  for (let i = 0; i < st.length; i++) {
    st[i].z1 = 0.0;
    st[i].z2 = 0.0;
  }
}

function makeUnvChain() {
  const hp1 = makeBiquad(), hp2 = makeBiquad();
  const pk1 = makeBiquad(), pk2 = makeBiquad(), pk3 = makeBiquad();
  const notch = makeBiquad();
  const lp1 = makeBiquad(), lp2 = makeBiquad();
  return {
    hp1, hp2, pk1, pk2, pk3, notch, lp1, lp2,
    stages: [hp1, hp2, pk1, pk2, pk3, notch, lp1, lp2],
  };
}

function updateUnvChain(ch, manner, f2, f3, place, isAffBurst, isPloVot, sr = DM02_SR) {
  if (manner === 0) {
    // Manner 0: Soft closure / residual exhale (br) — warm velvet exhale, zero >3 kHz hiss
    setHP2(ch.hp1, 220.0, Math.SQRT1_2, sr);
    setIdentity(ch.hp2);
    setPeak(ch.pk1, 460.0, 1.1, 5.5, sr);
    setPeak(ch.pk2, clamp(f2, 1000.0, 2800.0), 1.4, 5.0, sr);
    setIdentity(ch.pk3);
    setPeak(ch.notch, 7350.0, 2.4, -10.0, sr);
    setLP2(ch.lp1, 1500.0, BUTTER4_Q1, sr);
    setLP2(ch.lp2, 1500.0, BUTTER4_Q2, sr);
    return;
  }

  if (manner === 1) {
    // Manner 1: Glottal / palatal aspiration (/h/, devoiced /i, u/)
    const f2c = clamp(f2, 1100.0, 3100.0);
    const f3c = clamp(f3, 2500.0, 3800.0);
    const openH = clamp((2100.0 - f2c) / 500.0, 0.0, 1.0);
    const openBack = place < 0.55 ? clamp((f2c - 1250.0) / 500.0, 0.0, 1.0) : 1.0;
    setHP2(ch.hp1, mix(780.0, 420.0, openH), Math.SQRT1_2, sr);
    setIdentity(ch.hp2);
    setPeak(ch.pk1, f2c, clamp(f2c / 520.0, 1.8, 5.5), 13.0, sr);
    setPeak(ch.pk2, f3c, clamp(f3c / 650.0, 2.5, 5.5), place < 0.55 ? 6.5 * openBack : 9.5, sr);
    setPeak(ch.pk3, openH > 0.01 ? 860.0 : 4450.0, 2.2, openH > 0.01 ? 5.0 * openH : (place < 0.55 ? 0.0 : 2.5), sr);
    setPeak(ch.notch, 7350.0, 2.4, -10.0, sr);
    const lpFc = place < 0.26 && f2c < 1450.0 ? 1800.0 : 9500.0;
    setLP2(ch.lp1, lpFc, BUTTER4_Q1, sr);
    setLP2(ch.lp2, lpFc, BUTTER4_Q2, sr);
    return;
  }

  if (manner === 2 || manner === 3) {
    if (place < 0.55) {
      // Bilabial / labiodental fricative /f/
      setHP2(ch.hp1, 1050.0, Math.SQRT1_2, sr);
      setIdentity(ch.hp2);
      setPeak(ch.pk1, clamp(mix(1900.0, f2, 0.45), 1400.0, 2900.0), 1.6, 11.0, sr);
      setPeak(ch.pk2, 4200.0, 2.2, 5.5, sr);
      setIdentity(ch.pk3);
      setPeak(ch.notch, 7350.0, 2.4, -10.0, sr);
      setLP2(ch.lp1, 7200.0, BUTTER4_Q1, sr);
      setLP2(ch.lp2, 7200.0, BUTTER4_Q2, sr);
      return;
    }
    // Sibilants (/sh, s/) & affricates (/ch, ts/) — anterior /s/ strictly piriform-exempt!
    const isAntS = clamp((place - 0.84) / 0.08, 0.0, 1.0);
    if (isAffBurst) {
      setHP2(ch.hp1, 500.0, Math.SQRT1_2, sr);
      setIdentity(ch.hp2);
      setPeak(ch.pk1, mix(4180.0, 7050.0, isAntS), mix(3.4, 3.2, isAntS), mix(11.5, 11.0, isAntS), sr);
      setPeak(ch.pk2, mix(3200.0, 5100.0, isAntS), 2.2, 7.5, sr);
      setPeak(ch.pk3, 620.0, 1.5, 11.0, sr);
    } else {
      const hpFc = mix(3450.0, 5400.0, isAntS);
      setHP2(ch.hp1, hpFc, BUTTER4_Q1, sr);
      setHP2(ch.hp2, hpFc, BUTTER4_Q2, sr);
      setPeak(ch.pk1, mix(4180.0, 7050.0, isAntS), mix(3.4, 3.2, isAntS), mix(11.5, 11.0, isAntS), sr);
      if (isAntS < 0.99) setPeak(ch.pk2, 5250.0, 2.8, 3.0 * (1.0 - isAntS), sr);
      else setIdentity(ch.pk2);
      setIdentity(ch.pk3);
    }
    if (isAntS < 0.99) setPeak(ch.notch, 7350.0, 2.4, -10.0 * (1.0 - isAntS), sr);
    else setIdentity(ch.notch);
    const lpFc = mix(5900.0, 8800.0, isAntS);
    setLP2(ch.lp1, lpFc, BUTTER4_Q1, sr);
    setLP2(ch.lp2, lpFc, BUTTER4_Q2, sr);
    return;
  }

  // Manner 4: Plosive stop bursts (/p, k, t/)
  const votQ = isPloVot ? 0.7 : 1.0;
  const votGainDrop = isPloVot ? -3.5 : 0.0;
  if (place < 0.26) {
    const fc1 = clamp(mix(1050.0, f2 * 0.55, 0.35), 920.0, 1450.0);
    setHP2(ch.hp1, 260.0, Math.SQRT1_2, sr);
    setIdentity(ch.hp2);
    setPeak(ch.pk1, isPloVot ? mix(fc1, f2, 0.30) : fc1, 2.4 * votQ, 11.0 + votGainDrop, sr);
    setPeak(ch.pk2, 480.0, 1.3, 12.5, sr);
    setIdentity(ch.pk3);
    setPeak(ch.notch, 7450.0, 2.4, -9.0, sr);
    const lpFc = f2 >= 1450.0 ? 1550.0 : 1350.0;
    setLP2(ch.lp1, lpFc, BUTTER4_Q1, sr);
    setLP2(ch.lp2, lpFc, BUTTER4_Q2, sr);
  } else if (place < 0.58) {
    const fc1 = clamp(mix(1980.0, f2 * 0.88, 0.40), 1920.0, 2450.0);
    setHP2(ch.hp1, 340.0, Math.SQRT1_2, sr);
    setPeak(ch.hp2, 7450.0, 2.2, -13.0, sr);
    setPeak(ch.pk1, isPloVot ? mix(fc1, f2, 0.30) : fc1, 3.6 * votQ, 15.0 + votGainDrop, sr);
    setPeak(ch.pk2, 480.0, 1.4, 6.0, sr);
    setHighShelf1(ch.pk3, 2800.0, -10.5, sr);
    setPeak(ch.notch, 3650.0, 2.4, -14.0, sr);
    setLP2(ch.lp1, 9200.0, BUTTER4_Q1, sr);
    setLP2(ch.lp2, 9200.0, BUTTER4_Q2, sr);
  } else {
    const fc1 = mix(3780.0, 4080.0, clamp((place - 0.58) / 0.22, 0.0, 1.0));
    setHP2(ch.hp1, 1350.0, BUTTER4_Q1, sr);
    setHP2(ch.hp2, 1350.0, BUTTER4_Q2, sr);
    setPeak(ch.pk1, isPloVot ? mix(fc1, f2, 0.30) : fc1, 3.1 * votQ, 13.0 + votGainDrop, sr);
    setPeak(ch.pk2, 2150.0, 1.5, 6.5, sr);
    setIdentity(ch.pk3);
    setPeak(ch.notch, 7450.0, 2.4, -12.0, sr);
    setLP2(ch.lp1, 6400.0, BUTTER4_Q1, sr);
    setLP2(ch.lp2, 6400.0, BUTTER4_Q2, sr);
  }
}

// ---------------------------------------------------------------------------
// F4: Coherent Supraglottal 5.26-6.30 kHz Cloud Chain (LF + U_g^2-Locked Air)
//     + Smooth 9.95-10.95 kHz Anterior Studio Angel Air (ZERO ringing brickwall, low jerk!)
//     + Synchronized Analytical Voiced High-Band PSD for evalDemonBodyVoicedAirPsdDb / encodeDm02
// ---------------------------------------------------------------------------
const BUTTER4_Q1 = 0.541196100146197;
const BUTTER4_Q2 = 1.3065629648763766;

// Supraglottal 5.26-6.30 kHz laryngeal cloud resonator (4th-order Butterworth stops /i/ 1.8 kHz leak & >10 kHz jerk leak)
function makeCloudChain(sr = DM02_SR) {
  const hp1 = makeBiquad(), hp2 = makeBiquad();
  const cloud = makeBiquad(), piri = makeBiquad();
  const lp1 = makeBiquad(), lp2 = makeBiquad();
  setHP2(hp1, 5260.0, BUTTER4_Q1, sr);
  setHP2(hp2, 5260.0, BUTTER4_Q2, sr);
  setPeak(cloud, 5800.0, 2.2, 6.0, sr);
  setPeak(piri, 7450.0, 2.4, -20.8, sr);
  setLP2(lp1, 6300.0, BUTTER4_Q1, sr);
  setLP2(lp2, 6300.0, BUTTER4_Q2, sr);
  return { stages: [hp1, hp2, cloud, piri, lp1, lp2] };
}

// High-band anterior studio air chain (HP4 @ 9.95 kHz, piriform notch, LP4 @ 10.95 kHz -> smooth, low-jerk studio sheen!)
function makeHiAirChain(sr = DM02_SR) {
  const hp1 = makeBiquad(), hp2 = makeBiquad();
  const piri = makeBiquad(), angel = makeBiquad();
  const lp1 = makeBiquad(), lp2 = makeBiquad();
  setHP2(hp1, 9950.0, BUTTER4_Q1, sr);
  setHP2(hp2, 9950.0, BUTTER4_Q2, sr);
  setPeak(piri, 7450.0, 2.4, -20.0, sr);
  setPeak(angel, 10650.0, 1.40, 2.0, sr);
  setLP2(lp1, 10950.0, BUTTER4_Q1, sr);
  setLP2(lp2, 10950.0, BUTTER4_Q2, sr);
  return { stages: [hp1, hp2, piri, angel, lp1, lp2] };
}

function stepAirChain(ac, x) {
  const st = ac.stages;
  let y = x;
  for (let i = 0; i < st.length; i++) y = stepBiquad(st[i], y);
  return y;
}

const _evalCloudCh = makeCloudChain(DM02_SR);
let _cloudNoiPow = 0;
for (let b = 1; b < (FFT_N >> 1); b++) {
  _cloudNoiPow += evalChainMag2(_evalCloudCh, (b * DM02_SR) / FFT_N, DM02_SR);
}
const CLOUD_NOI_RMS = Math.sqrt(_cloudNoiPow / (FFT_N >> 1));
const _lfRefCloud = getLfCached(0.84);
let _cloudPerPow = 0;
for (let k = 1; k <= 36; k++) {
  const hm = _lfRefCloud.harmAmp[k];
  _cloudPerPow += 0.5 * hm * hm * evalChainMag2(_evalCloudCh, k * 290.0, DM02_SR);
}
const CLOUD_PER_RMS = Math.sqrt(Math.max(1e-18, _cloudPerPow));

const _evalHiAirCh = makeHiAirChain(DM02_SR);
let _hiAirPowSum = 0;
for (let b = 1; b < (FFT_N >> 1); b++) {
  _hiAirPowSum += evalChainMag2(_evalHiAirCh, (b * DM02_SR) / FFT_N, DM02_SR);
}
const HI_AIR_CHAIN_RMS = Math.sqrt(_hiAirPowSum / (FFT_N >> 1));
let _hiAirPerPow = 0;
for (let k = 25; k <= 44; k++) {
  const hm = _lfRefCloud.harmAmp[k];
  _hiAirPerPow += 0.5 * hm * hm * evalChainMag2(_evalHiAirCh, k * 290.0, DM02_SR);
}
const HI_AIR_PER_RMS = Math.sqrt(Math.max(1e-18, _hiAirPerPow));

// Analytical full-band canyon profile (>4.85 kHz) bridging makeCloudChain (5.55 kHz cloud) + 7.40 kHz piriform canyon + makeHiAirChain (10.65 kHz angel air)
function makeFullAirEvalChain(sr = DM02_SR) {
  const hp1 = makeBiquad(), hp2 = makeBiquad();
  const cloud = makeBiquad(), piri = makeBiquad(), angel = makeBiquad();
  const lp1 = makeBiquad(), lp2 = makeBiquad();
  setHP2(hp1, 4850.0, BUTTER4_Q1, sr);
  setHP2(hp2, 4850.0, BUTTER4_Q2, sr);
  setPeak(cloud, 5550.0, 2.4, 11.2, sr);
  setPeak(piri, 7400.0, 2.4, -22.2, sr);
  setPeak(angel, 10650.0, 1.40, 2.8, sr);
  setLP2(lp1, 10950.0, BUTTER4_Q1, sr);
  setLP2(lp2, 10950.0, BUTTER4_Q2, sr);
  return { stages: [hp1, hp2, cloud, piri, angel, lp1, lp2] };
}

const _evalAirCh = makeFullAirEvalChain(DM02_SR);
function evalAirChainMag2(freq, sr = DM02_SR) {
  return evalChainMag2(_evalAirCh, freq, sr);
}

let _airPowSum = 0;
for (let b = 1; b < (FFT_N >> 1); b++) {
  _airPowSum += evalAirChainMag2((b * DM02_SR) / FFT_N, DM02_SR);
}
const AIR_CHAIN_RMS = Math.sqrt(_airPowSum / (FFT_N >> 1));

function computeAirGainDb(driveDb, F1, F2, nasal, constr, withPalLift = true) {
  const nonNas = clamp((0.25 - nasal) / 0.25, 0.0, 1.0);
  const closeV = clamp((620.0 - F1) / 115.0, 0.0, 1.0) * nonNas;
  const highFront = closeV * clamp((F2 - 2820.0) / 220.0, 0.0, 1.0);
  const closeBack = closeV * clamp((2300.0 - F2) / 550.0, 0.0, 1.0);
  // Decoupled from nonNas so nasalized /no/ gets full dark HF suppression; strictly 0 on /e, g, a/ (F2 >= 1710)!
  const roundAir = clamp((1550.0 - F2) / 420.0, 0.0, 1.0) * clamp((850.0 - F1) / 120.0, 0.0, 1.0);
  const nasalCut = -17.5 * clamp((nasal - 0.15) / 0.55, 0.0, 1.0);
  const roundCut = -20.5 * roundAir;
  const darkCut = Math.max(-23.0, nasalCut + roundCut * (1.0 - 0.45 * nasal));
  const jawSoftAir = -3.8 * clamp((F1 - 760.0) / 200.0, 0.0, 1.0);
  const softMelt = clamp((-30.5 - driveDb) / 10.5, 0.0, 1.0) * (1.0 - highFront) * (1.0 - 0.5 * roundAir);
  const effortCut = (withPalLift ? -7.5 : -4.4) * softMelt;
  const palLift = withPalLift ? 5.5 * highFront : 0.0;
  const closeBackCut = -5.5 * closeBack;
  const conBoost = constr > 0.30 ? 2.5 * (constr - 0.30) : 0.0;
  return driveDb - 32.2 + darkCut + jawSoftAir + effortCut + palLift + closeBackCut + conBoost;
}

const _evalCh = makeTractChain(DM02_SR);

/**
 * Evaluate `demon`'s FIXED harmonic body transfer function (dB relative to H1 = 0 dB)
 * from ONLY physiological coordinates `(f0, driveDb, F1, F2, F3, nasal, constr, place)`.
 * Analytically exact match to the 48 kHz LF + DF2T cascade vocal tract!
 */
export function evalDemonBodyHarmDb(f, f0, driveDb, F1, F2, F3, nasal, constr, place) {
  const f0Safe = Math.max(DM02_F0_MIN, f0);
  const Rd = computeModalRd(driveDb, F1, nasal, constr);
  const lf = getLfCached(Rd);
  updateTractChain(_evalCh, driveDb, f0Safe, F1, F2, F3, nasal, constr, place, DM02_SR);
  const m1 = evalChainMag2(_evalCh, f0Safe, DM02_SR);
  const mf = evalChainMag2(_evalCh, f, DM02_SR);
  const lfRelDb = evalLfHarmDbCont(lf, f / f0Safe) - lf.harmDb[1];
  return lfRelDb + 10.0 * Math.log10((mf + 1e-18) / (m1 + 1e-18));
}

/**
 * Physiological glottal-chink aperiodicity fraction α ∈ [0, 0.72] (`1.0–6.2 kHz`):
 * Preserved calibrated diagnostic & jaw-coupling law (100% API/contract compatible).
 */
export function evalDemonBodyChinkAlpha(freq, F1, nasal, constr) {
  if (freq <= 950.0) return 0.0;
  const jaw = clamp((F1 - 710.0) / 240.0, 0, 1.2);
  const nonNas = clamp(1.0 - 0.88 * nasal, 0.12, 1.0);
  const uMid = clamp((freq - 950.0) / 850.0, 0, 1.0);
  const uHi = clamp((freq - 2600.0) / 3400.0, 0, 1.0);
  const aBase = 0.045 * uMid + 0.10 * uHi * uHi;
  const aJaw = jaw * (0.14 * uMid + 0.48 * clamp((freq - 1750.0) / 1400.0, 0, 1.0));
  const aCon = constr * 0.55 * uMid;
  const hiCap = 0.72 - 0.18 * clamp((freq - 3800.0) / 1600.0, 0, 1.0);
  return clamp((aBase + aJaw + aCon) * nonNas, 0.0, hiCap);
}

/**
 * Evaluate `demon`'s FIXED studio anterior air PSD per 1024-FFT bin (dB relative to voiced driveDb!)
 * Analytically matched to `makeCloudChain()` (5.26-6.30 kHz, with /i/ palatal lift) + `makeHiAirChain()`
 * (9.95-12.35 kHz, with frequency-decoupled /i/ palLift above 8 kHz) across the 7.35 kHz piriform canyon.
 */
export function evalDemonBodyVoicedAirPsdDb(freq, driveDb, F1, F2, F3, nasal, constr, place) {
  const gCloud = computeAirGainDb(driveDb, F1, F2, nasal, constr, true);
  const gHiAir = computeAirGainDb(driveDb, F1, F2, nasal, constr, false);
  const palW = clamp((8800.0 - freq) / 1600.0, 0.0, 1.0);
  const airRmsDb = gHiAir + (gCloud - gHiAir) * palW;
  const binOff = -20.0 * Math.log10(AIR_CHAIN_RMS) - 10.0 * Math.log10(FFT_N * 0.5);
  return airRmsDb + binOff + 10.0 * Math.log10(evalAirChainMag2(freq, DM02_SR) + 1e-18);
}

/**
 * Evaluate `demon`'s FIXED 5-manner unvoiced consonant relative spectral shape (dB) from
 * `(place, F2, constr, F3, isAffBurst)`.
 *
 * Wire-compatible 4-bit unvoiced manner codes (low nibble `constr = (cp & 0x0f)/15`):
 *   - Manner 0 (`constr < 0.25`, 0..3)   : Soft closure / residual exhale (`br`)
 *   - Manner 1 (`0.25 <= constr < 0.50`) : Glottal / palatal aspiration (`/h/`, devoiced `/i, u/`)
 *   - Manner 2 (`0.50 <= constr < 0.70`) : Fricatives & sibilants (`/f, sh, s/`; anterior `/s/` canyon-exempt!)
 *   - Manner 3 (`0.70 <= constr < 0.90`) : Affricates (`/ch, ts/`; frame-0 stop pop + clean sibilant tail)
 *   - Manner 4 (`constr >= 0.90`)        : Plosive stop bursts (`/p, k, t/`; legacy `place >= 0.78` routes to sibilant)
 * Note: 4-argument calls `(freq, driveDb, F2, place)` default `constr = 1.0` for 100% backward compatibility.
 */
export function evalDemonBodyUnvoicedPsdDb(freq, driveDb, F2, place, constr = 1.0, F3 = 3200.0, isAffBurst = false) {
  // Manner 0: Soft closure / residual exhale (0..3)
  if (constr < 0.25) {
    const f2c = clamp(F2, 1000.0, 2800.0);
    const warm = 6.0 * bell(freq, 460.0, 320.0) + 5.5 * bell(freq, f2c, 680.0);
    const hiRoll = freq > 1400.0 ? -34.0 * clamp((freq - 1400.0) / 1800.0, 0.0, 1.6) : 0.0;
    const piri = -8.0 * bell(freq, 7350.0, 750.0);
    return driveDb - 26.0 + warm + hiRoll + piri;
  }

  // Manner 1: Glottal / palatal aspiration (/h/, devoiced /i, u/) — gentle breath without sibilant glare
  if (constr < 0.50) {
    const f2c = clamp(F2, 1100.0, 3100.0);
    const f3c = clamp(F3, 2500.0, 3800.0);
    const openH = clamp((2100.0 - f2c) / 500.0, 0.0, 1.0);
    const loCut = (-10.0 + 7.0 * openH) * clamp((850.0 - freq) / 650.0, 0.0, 1.1);
    const warm = (3.0 + 5.0 * openH) * bell(freq, openH > 0.01 ? 860.0 : 720.0, openH > 0.01 ? 360.0 : 320.0);
    const openBack = place < 0.55 ? clamp((f2c - 1250.0) / 500.0, 0.0, 1.0) : 1.0;
    const pk2 = 12.5 * bell(freq, f2c, 480.0);
    const pk3 = (place < 0.55 ? 6.5 * openBack : 9.5) * bell(freq, f3c, 580.0);
    const pk4 = (place < 0.55 ? 1.5 * openBack : 4.0) * bell(freq, 4450.0, 880.0);
    const piri = -10.0 * bell(freq, 7350.0, 720.0);
    const topRoll = freq > 10500.0 ? -14.0 * clamp((freq - 10500.0) / 3600.0, 0.0, 1.2) : 0.0;
    const darkBackRoll = place < 0.26 && f2c < 1450.0 ? -32.0 * clamp((freq - 1500.0) / 1500.0, 0.0, 1.5) : 0.0;
    return driveDb - 26.0 + loCut + warm + pk2 + pk3 + pk4 + piri + topRoll + darkBackRoll;
  }

  // Manner 2 (Fricatives /s, sh, f/), Manner 3 (Affricates /ch, ts/), and legacy DM02 v1 sibilants (constr >= 0.90 && place >= 0.78)
  if (constr < 0.90 || place >= 0.78) {
    if (place < 0.55) {
      // Bilabial / labiodental fricative /f/
      const fc = clamp(mix(1900.0, F2, 0.45), 1400.0, 2900.0);
      const loCut = -14.0 * clamp((1100.0 - freq) / 850.0, 0.0, 1.1);
      const pk = 12.0 * bell(freq, fc, 950.0) + 6.0 * bell(freq, 4200.0, 1200.0);
      const piri = -10.0 * bell(freq, 7350.0, 720.0);
      const topRoll = freq > 7500.0 ? -18.0 * clamp((freq - 7500.0) / 3200.0, 0.0, 1.2) : 0.0;
      return driveDb - 26.0 + loCut + pk + piri + topRoll;
    }

    const isAntS = clamp((place - 0.84) / 0.08, 0.0, 1.0);
    // Anterior /s, ts/: STRICTLY EXEMPT from posterior 7.25 kHz piriform fossa canyon; clean >8.6 kHz ultrasonic rolloff!
    const sPeak = 22.0 * bell(freq, 7000.0, 950.0);
    const sLoCut = -34.0 * clamp((4800.0 - freq) / 2800.0, 0.0, 1.35);
    const sTop = freq > 8600.0 ? -34.0 * clamp((freq - 8600.0) / 1800.0, 0.0, 1.5) : 0.0;
    const sCurve = sPeak + sLoCut + sTop;

    // Postalveolar /sh, ch/: clean 4.18 kHz peak, zero loPop mud, clean 2.54/3.20/4.0 kHz restraint
    const shPeak = 22.0 * bell(freq, 4180.0, 620.0) + 4.5 * bell(freq, 5300.0, 700.0);
    const shLoCut = -34.0 * clamp((3340.0 - freq) / 1850.0, 0.0, 1.35);
    const shHiRoll = freq > 5600.0 ? -20.0 * clamp((freq - 5600.0) / 2600.0, 0.0, 1.3) : 0.0;
    const shPiri = -10.0 * bell(freq, 7350.0, 700.0);
    const shCurve = shPeak + shLoCut + shHiRoll + shPiri;

    let sib = mix(shCurve, sCurve, isAntS);
    if (isAffBurst) {
      const affFc = mix(3200.0, 5100.0, isAntS);
      sib += 11.5 * bell(freq, 620.0, 340.0) + 9.0 * bell(freq, affFc, 950.0);
    }
    return driveDb - 26.0 + sib;
  }

  // Manner 4: Plosive stop bursts (/p, k, t/)
  const isBack = clamp((0.26 - place) / 0.14, 0.0, 1.0);
  const isAlv = clamp((place - 0.56) / 0.12, 0.0, 1.0);
  const velarMask = (1.0 - isBack) * (1.0 - isAlv);
  const loPopGain = isBack > 0.4 ? 14.5 : isAlv > 0.5 ? 6.5 : 11.2;
  const loPop = loPopGain * bell(freq, 480.0, 360.0);

  let centerHz, bwHz, peakGain;
  if (place < 0.26) {
    centerHz = clamp(mix(1050.0, F2 * 0.55, 0.35), 920.0, 1450.0);
    bwHz = 380.0;
    peakGain = 11.5;
  } else if (place < 0.58) {
    centerHz = clamp(mix(1980.0, F2 * 0.88, 0.40), 1920.0, 2450.0);
    bwHz = 430.0;
    peakGain = 18.5;
  } else {
    centerHz = mix(4050.0, 4350.0, clamp((place - 0.58) / 0.22, 0.0, 1.0));
    bwHz = 560.0;
    peakGain = 19.5;
  }

  const mainPeak = peakGain * bell(freq, centerHz, bwHz);
  const backCutGain = F2 >= 1450.0 ? -14.0 : -26.0;
  const backCut = backCutGain * isBack * clamp((freq - 1650.0) / 1200.0, 0.0, 1.25);
  const midValley =
    -velarMask * 16.5 * bell(freq, 3650.0, 760.0) -
    velarMask * 9.5 * clamp((freq - 2600.0) / 3000.0, 0.0, 1.0);
  const alvLoCut = -isAlv * 7.5 * clamp((2400.0 - freq) / 1150.0, 0.0, 1.0);
  const airSheen =
    (1.0 - isBack) *
    (velarMask * (10.5 * bell(freq, 5800.0, 900.0)) +
      isAlv * (2.5 * bell(freq, 5400.0, 900.0)));
  const canyon72 = -mix(9.0, 11.5, isAlv) * bell(freq, 7450.0, 680.0);
  const topStart = isAlv > 0.5 ? 8800.0 : (isBack > 0.5 && F2 < 1450.0) ? 6500.0 : 10200.0;
  const topRoll = freq > topStart ? -18.0 * clamp((freq - topStart) / 2600.0, 0.0, 1.2) : 0.0;

  return driveDb - 26.0 + loPop + mainPeak + backCut + midValley + alvLoCut + airSheen + canyon72 + topRoll;
}

// ---------------------------------------------------------------------------
// Binary Pack / Parse (`8 B / 10 ms = 6.4 kbps`)
// ---------------------------------------------------------------------------
export function buildDm02Bytes(rows, sr = DM02_SR, hop = DM02_HOP) {
  const nRows = rows.length;
  const buf = Buffer.alloc(DM02_HEADER_BYTES + nRows * DM02_ROW_BYTES);
  buf.write(DM02_MAGIC, 0, 4, "ascii");
  buf.writeUInt16LE(DM02_VERSION, 4);
  buf.writeUInt32LE(sr, 6);
  buf.writeUInt16LE(hop, 10);
  buf.writeUInt32LE(nRows, 12);

  for (let i = 0; i < nRows; i++) {
    const r = rows[i] || {};
    const off = DM02_HEADER_BYTES + i * DM02_ROW_BYTES;
    const f0 = clampDemonBodyF0(r.f0 ?? 0);
    const driveDb = r.driveDb ?? -96;
    const isSilent = driveDb <= DM02_DRIVE_MIN + 0.5 && f0 === 0;

    if (isSilent) continue; // all-zero row = studio silence

    const f0Q = f0 > 0
      ? clamp(Math.round(1 + ((f0 - DM02_F0_MIN) / (DM02_F0_MAX - DM02_F0_MIN)) * 65534), 1, 65535)
      : 0;
    const driveU8 = clamp(Math.round(1 + ((clamp(driveDb, DM02_DRIVE_MIN, DM02_DRIVE_MAX) - DM02_DRIVE_MIN) / (DM02_DRIVE_MAX - DM02_DRIVE_MIN)) * 254), 1, 255);
    const f1U8 = clamp(Math.round(((clamp(r.f1 ?? 550, DM02_F1_MIN, DM02_F1_MAX) - DM02_F1_MIN) / (DM02_F1_MAX - DM02_F1_MIN)) * 255), 0, 255);
    const f2U8 = clamp(Math.round(((clamp(r.f2 ?? 1900, DM02_F2_MIN, DM02_F2_MAX) - DM02_F2_MIN) / (DM02_F2_MAX - DM02_F2_MIN)) * 255), 0, 255);
    const f3U8 = clamp(Math.round(((clamp(r.f3 ?? 3200, DM02_F3_MIN, DM02_F3_MAX) - DM02_F3_MIN) / (DM02_F3_MAX - DM02_F3_MIN)) * 255), 0, 255);
    const nasalU8 = clamp(Math.round(clamp(r.nasal ?? 0, 0, 1) * 255), 0, 255);
    const constrQ = clamp(Math.round(clamp(r.constr ?? 0, 0, 1) * 15), 0, 15);
    const placeQ = clamp(Math.round(clamp(r.place ?? 0.5, 0, 1) * 15), 0, 15);

    buf.writeUInt16LE(f0Q, off);
    buf[off + 2] = driveU8;
    buf[off + 3] = f1U8;
    buf[off + 4] = f2U8;
    buf[off + 5] = f3U8;
    buf[off + 6] = nasalU8;
    buf[off + 7] = (placeQ << 4) | constrQ;
  }
  return buf;
}

export function parseDm02Bytes(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < DM02_HEADER_BYTES) {
    throw new Error("DM02: invalid buffer");
  }
  const magic = buf.toString("ascii", 0, 4);
  if (magic !== DM02_MAGIC) throw new Error(`DM02: bad magic ${magic}`);
  const version = buf.readUInt16LE(4);
  if (version !== DM02_VERSION) {
    throw new Error(`DM02: unsupported version ${version}`);
  }
  const sr = buf.readUInt32LE(6);
  const hop = buf.readUInt16LE(10);
  if (sr < 8000 || sr > 192000 || hop < 1 || hop > sr) {
    throw new Error(`DM02: invalid header sr=${sr} hop=${hop}`);
  }
  const nRows = buf.readUInt32LE(12);
  const maxRowsInBuf = Math.floor((buf.length - DM02_HEADER_BYTES) / DM02_ROW_BYTES);
  if (nRows > maxRowsInBuf) {
    throw new Error(
      `DM02: truncated payload (header nRows=${nRows}, available rows=${maxRowsInBuf}, bytes=${buf.length})`
    );
  }
  const rows = new Array(nRows);

  for (let i = 0; i < nRows; i++) {
    const off = DM02_HEADER_BYTES + i * DM02_ROW_BYTES;
    const f0Q = buf.readUInt16LE(off);
    const driveU8 = buf[off + 2];
    const f0 = f0Q > 0 ? DM02_F0_MIN + ((f0Q - 1) / 65534) * (DM02_F0_MAX - DM02_F0_MIN) : 0;
    const driveDb = driveU8 > 0 ? DM02_DRIVE_MIN + ((driveU8 - 1) / 254) * (DM02_DRIVE_MAX - DM02_DRIVE_MIN) : -96;
    const f1 = DM02_F1_MIN + (buf[off + 3] / 255) * (DM02_F1_MAX - DM02_F1_MIN);
    const f2 = DM02_F2_MIN + (buf[off + 4] / 255) * (DM02_F2_MAX - DM02_F2_MIN);
    const f3 = DM02_F3_MIN + (buf[off + 5] / 255) * (DM02_F3_MAX - DM02_F3_MIN);
    const nasal = buf[off + 6] / 255;
    const cp = buf[off + 7];
    const constr = (cp & 0x0f) / 15;
    const place = ((cp >> 4) & 0x0f) / 15;
    rows[i] = { f0, driveDb, f1, f2, f3, nasal, constr, place };
  }
  return { version, sr, hop, rows };
}

/**
 * Build a DM02 binary from a dead-simple gesture list:
 *   e.g. [{ ms: 45, sym: "m", f0: 325 }, { ms: 95, sym: "e", f0: 312 }, ...]
 * The writer supplies ZERO EQ, ZERO glottal tilt, ZERO air, ZERO bandwidths, ZERO coarticulation!
 */
export function buildDm02FromGestures(events, options = {}) {
  const leadMs = options.leadMs ?? 40;
  const tailMs = options.tailMs ?? 60;
  const defaultF0 = options.f0 ?? 285;
  const defaultDrive = options.driveDb ?? -27.0;
  const rows = [];
  for (let i = 0; i < Math.round(leadMs / 10); i++) rows.push({ f0: 0, driveDb: -96 });

  const isEventUnvoiced = (ev) => {
    if (ev.unvoiced !== undefined) return Boolean(ev.unvoiced);
    if (ev.voiced !== undefined) return !ev.voiced;
    return DEFAULT_UNVOICED_SYMS.has(ev.sym);
  };

  for (let ei = 0; ei < events.length; ei++) {
    const ev = events[ei];
    const nF = Math.max(1, Math.round((ev.ms ?? 80) / 10));
    const g = DM02_GESTURES[ev.sym] || DM02_GESTURES.a;
    const isSil = ev.sym === "sil" || ev.sym === "_";
    const isUnv = isEventUnvoiced(ev);

    let constrVal = ev.constr ?? g.constr;
    if (isUnv && ev.constr === undefined && !DEFAULT_UNVOICED_SYMS.has(ev.sym)) {
      // Devoiced high vowel (/i, u/) -> Manner 1 glottal/palatal aspiration (5/15); devoiced /r/ -> tap burst (14/15)
      constrVal = ev.sym === "r" ? 14 / 15 : 5 / 15;
    }

    // Smooth F0 neighbor inheritance when a voiced consonant (e.g. default-voiced /r/) omits ev.f0
    let evF0A = ev.f0;
    let evF0B = ev.f0End;
    if (!isSil && !isUnv && evF0A === undefined) {
      let prevF0 = null;
      for (let p = ei - 1; p >= 0; p--) {
        const pe = events[p];
        if (pe.sym === "sil" || pe.sym === "_") break;
        if (!isEventUnvoiced(pe) && (pe.f0End !== undefined || pe.f0 !== undefined)) {
          prevF0 = pe.f0End ?? pe.f0;
          break;
        }
      }
      let nextF0 = null;
      for (let q = ei + 1; q < events.length; q++) {
        const qe = events[q];
        if (qe.sym === "sil" || qe.sym === "_") break;
        if (!isEventUnvoiced(qe) && qe.f0 !== undefined) {
          nextF0 = qe.f0;
          break;
        }
      }
      if (prevF0 !== null && nextF0 !== null) {
        evF0A = prevF0;
        evF0B = evF0B ?? nextF0;
      } else if (prevF0 !== null) {
        evF0A = prevF0;
      } else if (nextF0 !== null) {
        evF0A = nextF0;
      } else {
        evF0A = defaultF0;
      }
    }

    for (let j = 0; j < nF; j++) {
      if (isSil) {
        rows.push({ f0: 0, driveDb: -96 });
      } else {
        const u = nF > 1 ? j / (nF - 1) : 0.5;
        const f0 = isUnv ? 0 : (evF0B !== undefined ? mix(evF0A ?? defaultF0, evF0B, u) : (evF0A ?? defaultF0));
        const driveDb = ev.driveDb ?? (isUnv ? (constrVal < 0.25 ? -56.0 : -45.0) : defaultDrive);
        rows.push({
          f0,
          driveDb,
          f1: ev.f1 ?? g.f1,
          f2: ev.f2 ?? g.f2,
          f3: ev.f3 ?? g.f3,
          nasal: ev.nasal ?? g.nasal,
          constr: constrVal,
          place: ev.place ?? g.place,
        });
      }
    }
  }
  for (let i = 0; i < Math.round(tailMs / 10); i++) rows.push({ f0: 0, driveDb: -96 });
  return buildDm02Bytes(rows, DM02_SR, DM02_HOP);
}

function pctArr(arr, q) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  return s[clamp(Math.floor((s.length - 1) * q), 0, s.length - 1)];
}

/**
 * Decode DM02 (`8 B / 10 ms`) strictly through `demon`'s locked physical vocal instrument!
 *
 * Pass 1: Local Articulatory Inertia, Laryngeal Aerodynamics, Microprosody & Coarticulation (F8-F11)
 *   - Occlusion-aware asymmetric vocal-tract smoothing (`F1, F2, F3, nasal, constr`) + causal
 *     nasal-release & post-unvoiced CV formant locus glides (zero UTAU CV seams, zero global drive state!)
 *   - Local deficit nasal/constriction aerodynamics, local onset adduction, local 20 ms open-silence
 *     spin-down tail (strictly exempting airtight stop closures), and span-seeded 15-20 Hz edge F0 flutter
 *   - Universal laryngeal microprosody (voiced obstruent F0 dip & post-voiceless-stop F0 onset lift)
 * Pass 2: Analytical Parseval gain calibration of shared 48 kHz DF2T cascade + F6 exhale + per-frame cloud
 * Pass 3: Coherent 48 kHz LF glottal derivative + flow-modulated aspiration + F6 creak/exhale +
 *         5-pole cascade vocal tract + cloud/angel air + place-tracking release bursts + voiced fricatives
 *         + wire-compatible 5-manner unvoiced consonant engine
 * Pass 4: Continuous velvet room floor / airtight stop occlusion -> 20 Hz DC blocker -> C^1 soft clipper
 */
export function decodeDm02(buf, options = {}) {
  const { sr, hop, rows } = parseDm02Bytes(buf);
  const nRows = rows.length;
  const totalSamples = nRows * hop;
  const out = new Float32Array(totalSamples);
  const baseSeed = (options.seed ?? 20260419) >>> 0;
  const rng = makeRng(baseSeed);
  const floorRng = makeRng((baseSeed ^ 0x9e3779b9) >>> 0);
  const unvRng = makeRng((baseSeed ^ 0x7f4a7c15) >>> 0);

  const fVoiced = new Uint8Array(nRows);
  const fUnvoiced = new Uint8Array(nRows);
  const fF0 = new Float64Array(nRows);
  const fDrive = new Float64Array(nRows);
  const f1Arr = new Float64Array(nRows);
  const f2Arr = new Float64Array(nRows);
  const f3Arr = new Float64Array(nRows);
  const nasArr = new Float64Array(nRows);
  const conArr = new Float64Array(nRows);
  const plcArr = new Float64Array(nRows);

  const voicedF0St = [];
  for (let i = 0; i < nRows; i++) {
    const r = rows[i];
    fVoiced[i] = r.f0 > 0 && r.driveDb > DM02_DRIVE_MIN + 1 ? 1 : 0;
    fUnvoiced[i] = !fVoiced[i] && r.driveDb > DM02_DRIVE_MIN + 2 ? 1 : 0;
    fF0[i] = r.f0;
    fDrive[i] = r.driveDb;
    f1Arr[i] = r.f1;
    f2Arr[i] = r.f2;
    f3Arr[i] = r.f3;
    nasArr[i] = r.nasal;
    conArr[i] = r.constr;
    plcArr[i] = r.place;
    if (fVoiced[i]) {
      voicedF0St.push(12 * Math.log2(r.f0 / 285));
    }
  }

  // F7 + M1 Advisory #1: Classify airtight voiceless stop closures on raw silent spans <= 12 rows (<= 120 ms)
  // immediately preceding a plosive/affricate unvoiced frame (constr >= 0.70); purely local predicate!
  const isStopClosure = new Uint8Array(nRows);
  for (let a = 0; a < nRows; ) {
    if (fVoiced[a] || fUnvoiced[a]) { a++; continue; }
    let b = a + 1;
    while (b < nRows && !fVoiced[b] && !fUnvoiced[b]) b++;
    const spanLen = b - a;
    if (
      a > 0 &&
      b < nRows &&
      spanLen <= 12 &&
      fUnvoiced[b] === 1 &&
      rows[b].constr >= 0.70
    ) {
      for (let k = a; k < b; k++) isStopClosure[k] = 1;
    }
    a = b;
  }

  // Monotone-pitch rescue gate ONLY (preserved verbatim for FLAT285 / { flat: true }; zero drive globals!)
  const f0SpreadSt = pctArr(voicedF0St, 0.85) - pctArr(voicedF0St, 0.15);
  const flatPitchAmt = clamp((1.6 - f0SpreadSt) / 1.2, 0, 1);

  // Snapshot unmodified input arrays BEFORE Pass 1A smoothing/coarticulation
  const rawDrive = Float64Array.from(fDrive);
  const rawF1 = Float64Array.from(f1Arr);
  const rawF2 = Float64Array.from(f2Arr);
  const rawF3 = Float64Array.from(f3Arr);
  const rawNas = Float64Array.from(nasArr);
  const rawCon = Float64Array.from(conArr);
  const rawPlc = Float64Array.from(plcArr);

  // -------------------------------------------------------------------------
  // Pass 1: Local Vocal-Tract Inertia, Coarticulation, Aerodynamics & Microprosody
  // -------------------------------------------------------------------------
  // 1A) Physical jaw/tongue/velum inertia across contiguous voiced spans
  const smoothSpan = (arr, passes, alpha = 0.22) => {
    const tmp = new Float64Array(nRows);
    for (let p = 0; p < passes; p++) {
      tmp.set(arr);
      for (let i = 0; i < nRows; i++) {
        if (!fVoiced[i]) continue;
        const l = i > 0 && fVoiced[i - 1] ? arr[i - 1] : arr[i];
        const r = i + 1 < nRows && fVoiced[i + 1] ? arr[i + 1] : arr[i];
        tmp[i] = alpha * l + (1 - 2 * alpha) * arr[i] + alpha * r;
      }
      arr.set(tmp);
    }
  };
  // Occlusion-aware asymmetric F2 smoothing: blocks non-physical backward vowel -> closure F2 bleed!
  const smoothSpanF2 = (passes, alpha = 0.22) => {
    const tmp = new Float64Array(nRows);
    for (let p = 0; p < passes; p++) {
      tmp.set(f2Arr);
      for (let i = 0; i < nRows; i++) {
        if (!fVoiced[i]) continue;
        const l = i > 0 && fVoiced[i - 1] ? f2Arr[i - 1] : f2Arr[i];
        const blockRight =
          i + 1 < nRows &&
          fVoiced[i + 1] &&
          ((rawNas[i] > 0.25 && rawNas[i + 1] < 0.15) || (rawCon[i] > 0.45 && rawCon[i + 1] < 0.15));
        const r = i + 1 < nRows && fVoiced[i + 1] && !blockRight ? f2Arr[i + 1] : f2Arr[i];
        tmp[i] = alpha * l + (1 - 2 * alpha) * f2Arr[i] + alpha * r;
      }
      f2Arr.set(tmp);
    }
  };
  // Crisp nasal-release smoothing: prevents nasalization smearing forward into oral vowel (e.g. /n/ -> /o/)
  const smoothSpanNas = (passes, alpha = 0.16) => {
    const tmp = new Float64Array(nRows);
    for (let p = 0; p < passes; p++) {
      tmp.set(nasArr);
      for (let i = 0; i < nRows; i++) {
        if (!fVoiced[i]) continue;
        const blockLeft = i > 0 && fVoiced[i - 1] && rawNas[i] < 0.15 && rawNas[i - 1] > 0.30;
        const l = i > 0 && fVoiced[i - 1] && !blockLeft ? nasArr[i - 1] : nasArr[i];
        const r = i + 1 < nRows && fVoiced[i + 1] ? nasArr[i + 1] : nasArr[i];
        tmp[i] = alpha * l + (1 - 2 * alpha) * nasArr[i] + alpha * r;
      }
      nasArr.set(tmp);
    }
  };
  smoothSpan(f1Arr, 1, 0.22);
  smoothSpanF2(1, 0.18);
  smoothSpan(f3Arr, 1, 0.22);
  smoothSpanNas(1, 0.16);
  smoothSpan(conArr, 1, 0.16);
  smoothSpan(fF0, 2, 0.22);

  // Causal nasal-release F2 glide (/m/->/e/, /n/->/o/) + velar /g/ forward coarticulation (F11 + Adv #4)
  for (let i = 1; i < nRows; i++) {
    if (!fVoiced[i] || !fVoiced[i - 1]) continue;
    if (rawNas[i - 1] > 0.30 && rawNas[i] < 0.15) {
      f2Arr[i] = clamp(mix(rawF2[i - 1], f2Arr[i], 0.62), DM02_F2_MIN, DM02_F2_MAX);
      if (i + 1 < nRows && fVoiced[i + 1] && rawNas[i + 1] < 0.15) {
        f2Arr[i + 1] = clamp(mix(rawF2[i - 1], f2Arr[i + 1], 0.88), DM02_F2_MIN, DM02_F2_MAX);
      }
    } else if (
      rawCon[i - 1] < 0.15 &&
      rawNas[i - 1] < 0.15 &&
      rawNas[i] < 0.15 &&
      rawCon[i] >= 0.25 &&
      rawCon[i] <= 0.45 &&
      rawPlc[i] >= 0.30 &&
      rawPlc[i] <= 0.55
    ) {
      const prevF2 = rawF2[i - 1];
      f2Arr[i] = clamp(mix(f2Arr[i], prevF2, 0.55), DM02_F2_MIN, DM02_F2_MAX);
      if (
        i + 1 < nRows &&
        fVoiced[i + 1] &&
        rawCon[i + 1] >= 0.25 &&
        rawCon[i + 1] <= 0.45 &&
        rawPlc[i + 1] >= 0.30 &&
        rawPlc[i + 1] <= 0.55
      ) {
        f2Arr[i + 1] = clamp(mix(f2Arr[i + 1], prevF2, 0.25), DM02_F2_MIN, DM02_F2_MAX);
      }
    }
  }

  // 1A-bis) Anticipatory unvoiced coarticulation (k <= 10 frames):
  //         Plosives (/k, t, p/) and glottal/labial aspirates (/h, f/) track upcoming vowel F2 & F3!
  //         Velar /k/ before rounded /o/ (F2 < 1380) naturally shifts back-velar (place ~ 0.16).
  for (let i = 0; i < nRows; i++) {
    if (!fUnvoiced[i]) continue;
    let nextF2 = 0, nextF3 = 0;
    for (let k = 1; k <= 10 && i + k < nRows; k++) {
      if (fVoiced[i + k]) {
        nextF2 = f2Arr[i + k];
        nextF3 = f3Arr[i + k];
        break;
      }
    }
    if (nextF2 > 0) {
      const isPlo = conArr[i] >= 0.90 && plcArr[i] < 0.78;
      const isAspLab = conArr[i] >= 0.25 && conArr[i] < 0.70 && plcArr[i] <= 0.22;
      if (isPlo || isAspLab) {
        f2Arr[i] = nextF2;
        f3Arr[i] = nextF3;
        if (isPlo && plcArr[i] >= 0.28 && plcArr[i] <= 0.56 && nextF2 < 1380) {
          plcArr[i] = 0.16;
        }
      }
    }
  }

  // 1A-ter) F9 Post-unvoiced CV formant locus glides (reads pre-overwrite rawPlc[a - 1] & rawCon[a - 1]!)
  for (let a = 0, b; a < nRows; a = b) {
    if (!fVoiced[a]) { b = a + 1; continue; }
    b = a + 1;
    while (b < nRows && fVoiced[b]) b++;
    const len = b - a;
    if (a > 0 && fUnvoiced[a - 1] === 1 && rawCon[a - 1] >= 0.50 && len >= 2) {
      const refK = Math.min(b - 1, a + 2);
      const inF2Move = Math.abs(rawF2[refK] - rawF2[a]);
      const inF1Move = Math.abs(rawF1[refK] - rawF1[a]);
      const wCv = clamp((160.0 - inF2Move) / 120.0, 0.0, 1.0) * clamp((80.0 - inF1Move) / 60.0, 0.0, 1.0);
      if (wCv > 0.02) {
        const plc = clamp(rawPlc[a - 1], 0.0, 1.0);
        const f1Loc = 370.0;
        let f2Loc = clamp(920.0 + 1880.0 * Math.pow(plc, 1.05), 950.0, 2800.0);
        if (plc >= 0.26 && plc <= 0.56) {
          f2Loc = clamp(mix(f2Loc, rawF2[a], 0.40) + 180.0, 1150.0, 2750.0);
        } else if (plc >= 0.58 && plc <= 0.78) {
          f2Loc = clamp(mix(1960.0, rawF2[a], 0.12), 1820.0, 2120.0);
        }
        const f3Loc = mix(2680.0, 3420.0, plc);
        const nGlide = Math.min(5, len);
        for (let j = 0; j < nGlide; j++) {
          const idx = a + j;
          const taper = 1.0 - j / 5.0;
          const b1 = wCv * 0.58 * Math.exp(-j / 2.0) * taper;
          const b2 = wCv * 0.78 * Math.exp(-j / 2.2) * taper;
          const b3 = wCv * 0.50 * Math.exp(-j / 2.2) * taper;
          f1Arr[idx] = clamp(mix(f1Arr[idx], f1Loc, b1), DM02_F1_MIN, DM02_F1_MAX);
          f2Arr[idx] = clamp(mix(f2Arr[idx], f2Loc, b2), DM02_F2_MIN, DM02_F2_MAX);
          f3Arr[idx] = clamp(mix(f3Arr[idx], f3Loc, b3), DM02_F3_MIN, DM02_F3_MAX);
        }
      }
    }
  }

  // 1B) Strictly local physiological aerodynamics, microprosody, tap floor & release bursts (NO flatDriveAmt!)
  const unvMannerOf = (con, plc) => {
    if (con < 0.25) return 0;
    if (con < 0.50) return 1;
    if (con < 0.70 || (con >= 0.90 && plc >= 0.78)) return 2;
    if (con < 0.90) return 3;
    return 4;
  };
  const unvRunIdx = new Int32Array(nRows);
  const releaseBurst = new Float64Array(nRows);
  const releasePlace = new Float64Array(nRows);
  const releaseIsAlvNas = new Uint8Array(nRows);
  const releaseKind = new Uint8Array(nRows); // 1=alvNas, 2=labial /b/, 3=velar /g/, 4=alvStop /d/, 5=tap /r/
  const spanIsSynth = new Uint8Array(nRows);

  for (let a = 0, b; a < nRows; a = b) {
    if (!fVoiced[a]) {
      if (fUnvoiced[a]) {
        b = a + 1;
        while (b < nRows && fUnvoiced[b]) b++;
        for (let i = a; i < b; i++) unvRunIdx[i] = i - a;
        // Process contiguous same-manner sub-runs inside [a, b)
        for (let sa = a, sb; sa < b; sa = sb) {
          const m = unvMannerOf(rawCon[sa], rawPlc[sa]);
          sb = sa + 1;
          while (sb < b && unvMannerOf(rawCon[sb], rawPlc[sb]) === m) sb++;
          const uLen = sb - sa;
          if (m === 4) {
            // Plosive stop burst: smooth local aerodynamic decay (WTW-guarded across full unvoiced run!) + crisp non-blasting /t/ frame-0 snap
            if (uLen >= 2) {
              const rawDrop = rawDrive[sa] - rawDrive[b - 1];
              const wBurst = clamp((6.0 - rawDrop) / 5.0, 0.0, 1.0);
              for (let i = sa; i < sb; i++) {
                const k = i - sa;
                const maxDrv = rawPlc[sa] >= 0.58 ? (i === sa ? -52.5 : -55.5) : rawPlc[sa] < 0.26 ? (i === sa ? -40.5 : -45.5) : (i === sa ? -40.0 : -45.5);
                const delta = wBurst * (3.0 * Math.exp(-k / 0.85) - 8.5 * (1.0 - Math.exp(-k / 1.35)));
                fDrive[i] = clamp(fDrive[i] + delta, -74.0, maxDrv);
              }
            } else {
              const maxDrv = rawPlc[sa] >= 0.58 ? -52.5 : rawPlc[sa] < 0.26 ? -40.5 : -40.0;
              fDrive[sa] = clamp(fDrive[sa], -74.0, maxDrv);
            }
          } else if (m === 3) {
            // Affricate (/ch, ts/): crisp frame-0 stop release + continuous sibilant tail
            const nextIsV = sb < nRows && fVoiced[sb] === 1;
            for (let i = sa; i < sb; i++) {
              const k = i - sa;
              if (k === 0) {
                fDrive[i] = clamp(fDrive[i] + 2.0, -68.0, -47.5);
              } else {
                const sibCeil = -48.5;
                const tailFade = uLen >= 3 && k === uLen - 1 ? (nextIsV ? -6.5 : -3.5) : 0.0;
                fDrive[i] = clamp(Math.min(fDrive[i], sibCeil) + tailFade, -74.0, sibCeil);
              }
            }
          } else if (m === 2) {
            // Fricative / Sibilant (/s, sh, f/): smooth organic aerodynamic envelope & silky V<->sib handoffs
            const prevIsV = sa > 0 && fVoiced[sa - 1] === 1;
            const nextIsV = sb < nRows && fVoiced[sb] === 1;
            for (let i = sa; i < sb; i++) {
              const k = i - sa;
              const isAnt = plcArr[i] >= 0.85;
              const isSh = !isAnt && plcArr[i] >= 0.55;
              const ceil = isAnt ? -50.0 : isSh ? -50.5 : -50.0;
              const antFade = uLen >= 5 ? -16.5 : -13.5;
              const antFade2 = uLen >= 6 ? -12.5 : uLen >= 4 ? -8.5 : 0.0;
              const edgeEnv =
                uLen >= 3
                  ? k === 0
                    ? (prevIsV && isAnt ? antFade : prevIsV && isSh ? -4.5 : -4.0)
                    : k === 1 && prevIsV && isAnt && uLen >= 6
                      ? antFade2
                      : k === uLen - 1
                        ? (nextIsV && isAnt ? antFade : nextIsV && isSh ? -4.5 : -4.0)
                        : k === uLen - 2 && nextIsV && isAnt && uLen >= 6
                          ? antFade2
                          : 0.0
                  : 0.0;
              fDrive[i] = clamp(Math.min(fDrive[i], ceil) + edgeEnv, -74.0, ceil);
            }
          } else if (m === 1) {
            // Glottal / palatal aspiration (/h/, devoiced /i, u/, WTW VOT): sustained gentle breath
            for (let i = sa; i < sb; i++) {
              const k = i - sa;
              const edgeEnv = uLen >= 3 ? (k === 0 ? -2.5 : k === uLen - 1 ? -1.5 : 0.0) : 0.0;
              const isVotTail = sa > a && unvMannerOf(rawCon[sa - 1], rawPlc[sa - 1]) === 4;
              fDrive[i] = isVotTail
                ? clamp(fDrive[i], -74.0, -49.0)
                : clamp(Math.min(fDrive[i], -49.0) + edgeEnv, -74.0, -49.0);
            }
          } else {
            // Manner 0 soft closure / residual exhale
            for (let i = sa; i < sb; i++) {
              fDrive[i] = clamp(fDrive[i] - 7.4, -78.0, -49.8);
            }
          }
        }
        // Local intra-unvoiced-span upward slew guard (prevents chaos drive step clicks without touching frame a!)
        for (let i = a + 1; i < b; i++) {
          if (fDrive[i] > fDrive[i - 1] + 14.0) fDrive[i] = fDrive[i - 1] + 14.0;
        }
        continue;
      }
      b = a + 1;
      continue;
    }

    b = a + 1;
    while (b < nRows && fVoiced[b]) b++;
    const len = b - a;

    // Strictly local span metadata (zero global state!)
    let spanMinDrv = Infinity, spanMaxDrv = -Infinity;
    for (let i = a; i < b; i++) {
      if (rawDrive[i] < spanMinDrv) spanMinDrv = rawDrive[i];
      if (rawDrive[i] > spanMaxDrv) spanMaxDrv = rawDrive[i];
    }
    const spanSpread = spanMaxDrv - spanMinDrv;
    const localFlatSpan = clamp((3.5 - spanSpread) / 2.5, 0.0, 1.0);

    // Local onset hardness detector (strictly 0 on already-ramped WTW where early rise >= 2.2 dB!)
    const prevIsUnv = a > 0 && fUnvoiced[a - 1] === 1;
    const prevDrv = prevIsUnv ? rawDrive[a - 1] : -80.0;
    const peakEarlyRise = Math.max(
      rawDrive[Math.min(b - 1, a + 1)] - rawDrive[a],
      rawDrive[Math.min(b - 1, a + 2)] - rawDrive[a]
    );
    const entryJump = rawDrive[a] - prevDrv;
    const wOn =
      clamp((rawDrive[a] + 50.0) / 12.0, 0.0, 1.0) *
      clamp((2.2 - peakEarlyRise) / 1.8, 0.0, 1.0) *
      clamp((entryJump - 4.0) / 8.0, 0.0, 1.0);
    const nOn = Math.min(prevIsUnv || rawNas[a] > 0.30 ? 3 : 4, Math.max(1, Math.floor(len * 0.65)));
    const onDepth = prevIsUnv ? 12.5 : rawNas[a] > 0.30 ? 13.0 : 18.0;

    // Local offset hardness detector (strictly 0 on already-faded WTW where late drop >= 2.2 dB!)
    const nextIsSil = b < nRows && !fVoiced[b] && !fUnvoiced[b];
    const nextIsStopClo = nextIsSil && isStopClosure[b] === 1;
    const peakLateDrop = Math.max(
      rawDrive[Math.max(a, b - 2)] - rawDrive[b - 1],
      rawDrive[Math.max(a, b - 3)] - rawDrive[b - 1]
    );
    const wOff =
      clamp((rawDrive[b - 1] + 52.0) / 12.0, 0.0, 1.0) *
      clamp((2.2 - peakLateDrop) / 1.8, 0.0, 1.0);
    const isQuietOpenEnd = nextIsSil && !nextIsStopClo && rawDrive[b - 1] <= -31.5 && rawDrive[b - 1] >= -40.5;
    const isShortHigh = !isQuietOpenEnd && len <= 28;
    const nOff = isQuietOpenEnd && len >= 8 ? 7 : isShortHigh ? 2 : 4;
    const offDepth = isQuietOpenEnd && len >= 8 ? 12.5 : isShortHigh ? 5.5 : 9.0;
    if (wOn > 0.25 || wOff > 0.25) {
      for (let i = a; i < b; i++) spanIsSynth[i] = 1;
    }

    // F9 universal microprosody weight (1 - flatPitchAmt)
    const mpScale = 1.0 - flatPitchAmt;
    const prevStopLift =
      a > 0 && fUnvoiced[a - 1] === 1
        ? (rawCon[a - 1] >= 0.70 ? 1.0 : rawCon[a - 1] >= 0.50 ? 0.45 : 0.0)
        : 0.0;

    for (let i = a; i < b; i++) {
      const j = i - a;
      const rem = b - 1 - i;
      const u = len > 1 ? j / (len - 1) : 0.5;

      // 1) Deficit-based local nasal/constriction attenuation (±5 frames open-vowel reference!)
      let addLoss = 0.0;
      if (nasArr[i] > 0.06 || conArr[i] > 0.10) {
        let vowRef = -999.0;
        let vL = -999.0, vR = -999.0;
        const loK = Math.max(a, i - 5);
        const hiK = Math.min(b - 1, i + 5);
        for (let k = i - 1; k >= loK; k--) {
          if (rawNas[k] < 0.15 && rawCon[k] < 0.15) { vL = rawDrive[k]; break; }
        }
        for (let k = i + 1; k <= hiK; k++) {
          if (rawNas[k] < 0.15 && rawCon[k] < 0.15) { vR = rawDrive[k]; break; }
        }
        if (vL > -90.0 && vR > -90.0 && nasArr[i] < 0.15) {
          vowRef = 0.5 * (vL + vR);
        } else {
          for (let k = loK; k <= hiK; k++) {
            if (rawNas[k] < 0.15 && rawCon[k] < 0.15 && rawDrive[k] > vowRef) vowRef = rawDrive[k];
          }
        }
        if (vowRef > -90.0) {
          const targetLoss = 7.8 * Math.pow(nasArr[i], 1.15) + 9.5 * conArr[i] * (1.0 - nasArr[i]);
          const alreadyAtten = Math.max(0.0, vowRef - rawDrive[i]);
          addLoss = -Math.max(0.0, targetLoss - alreadyAtten);
        }
      }

      // 2) Local onset adduction ramp, offset damping/quiet-end melt & span-local breathArc / jawRad
      const onRamp = j < nOn ? -onDepth * wOn * Math.pow(1.0 - j / nOn, 1.75) : 0.0;
      const offRamp = rem < nOff && len >= 6 ? -offDepth * wOff * Math.pow(1.0 - rem / nOff, 1.55) : 0.0;
      const jawRad = localFlatSpan * 0.6 * clamp((f1Arr[i] - 630.0) / 280.0, -0.5, 1.0);
      const breathArc = localFlatSpan * (1.6 * Math.exp(-u / 0.45) - 1.8 * Math.pow(u, 1.35));
      fDrive[i] = clamp(fDrive[i] + addLoss + onRamp + offRamp + jawRad + breathArc, -78.0, -21.0);

      // 3) Place-tracking oral stop/tap release burst & alveolar nasal release transient (F11)
      if (i > a && rawNas[i - 1] < 0.25 && conArr[i - 1] > 0.18 && conArr[i] < conArr[i - 1] - 0.08) {
        releaseBurst[i] = clamp((conArr[i - 1] - conArr[i]) * 2.2, 0.0, 1.0);
        const rp = rawPlc[i - 1];
        releasePlace[i] = rp;
        let conRunLen = 0;
        for (let k = i - 1; k >= a && rawNas[k] < 0.25 && rawCon[k] > 0.18; k--) conRunLen++;
        if (rp < 0.25) releaseKind[i] = 2; // labial /b/
        else if (rp < 0.58) releaseKind[i] = 3; // velar /g/
        else if (rawCon[i - 1] < 0.62 || conRunLen <= 3) releaseKind[i] = 5; // intervocalic tap /r/
        else releaseKind[i] = 4; // alveolar stop /d/
      } else if (i > a && rawNas[i - 1] > 0.30 && rawNas[i] < 0.15 && rawPlc[i - 1] > 0.50) {
        releaseBurst[i] = 0.55;
        releasePlace[i] = rawPlc[i - 1];
        releaseIsAlvNas[i] = 1;
        releaseKind[i] = 1; // alveolar nasal /n/
      }

      // 4) Preserved monotone-pitch rescue (FLAT285 / { flat: true })
      if (flatPitchAmt > 0.05) {
        const targetHz = mix(326.0, 258.0, Math.pow(u, 0.95)) + (nasArr[i] > 0.5 && u < 0.25 ? 10.0 * (1 - u / 0.25) : 0);
        fF0[i] = clampDemonBodyF0(mix(fF0[i], targetHz, flatPitchAmt));
      }

      // 5) F9 Universal laryngeal microprosody (voiced obstruent dip & post-voiceless-stop onset lift)
      if (mpScale > 0.05) {
        let df0 = 0.0;
        const obsW =
          clamp((rawCon[i] - 0.18) / 0.16, 0.0, 1.0) *
          clamp((0.25 - rawNas[i]) / 0.15, 0.0, 1.0);
        if (obsW > 0.01) {
          df0 -= (4.5 + 1.5 * clamp((rawCon[i] - 0.34) / 0.45, 0.0, 1.0)) * obsW;
        }
        if (prevStopLift > 0.01 && j < 5 && (spanIsSynth[a] || fF0[a] <= fF0[Math.min(b - 1, a + 3)] + 3.0)) {
          df0 += 9.5 * prevStopLift * Math.exp(-j / 2.8);
        }
        if (Math.abs(df0) > 1e-4) {
          fF0[i] = clampDemonBodyF0(fF0[i] + mpScale * df0);
        }
      }
    }

    // Zero-mean slow intra-vowel chest-breath micro-swell on sustained flat vowel plateaus (>= 80 ms, <= 220 ms)
    const swellScale = 1.0 - localFlatSpan;
    if (swellScale > 0.05) {
      for (let p = a; p < b; ) {
        if (rawNas[p] >= 0.20 || rawCon[p] >= 0.20) { p++; continue; }
        let q = p + 1;
        while (
          q < b &&
          rawNas[q] < 0.20 &&
          rawCon[q] < 0.20 &&
          Math.abs(rawDrive[q] - rawDrive[p]) < 0.35
        ) q++;
        const pLen = q - p;
        if (pLen >= 8 && pLen <= 22) {
          for (let k = p; k < q; k++) {
            const up = (k - p) / (pLen - 1);
            const arc = 0.55 * Math.sin(Math.PI * up) - 0.35 - 0.32 * (2.0 * up - 1.0);
            fDrive[k] = clamp(fDrive[k] + swellScale * arc, -78.0, -21.0);
          }
        }
        p = q;
      }
    }

    // F11 Short intervocalic voiced /r/ tap subglottal aerodynamic floor (prevents excessive >11 dB tap dip)
    for (let s = a + 1; s < b - 1; ) {
      if (rawCon[s] >= 0.45 && rawNas[s] < 0.20) {
        let e = s + 1;
        while (e < b && rawCon[e] >= 0.45 && rawNas[e] < 0.20) e++;
        if (e < b && e - s <= 3) {
          const refVDrive = Math.max(fDrive[s - 1], fDrive[e]);
          const floorDrv = refVDrive - 11.0;
          for (let k = s; k < e; k++) {
            if (fDrive[k] < floorDrv) fDrive[k] = floorDrv;
          }
        }
        s = e;
      } else {
        s++;
      }
    }

    // Local intra-span voiced drive upward-slew guard (max +14 dB / 10 ms physiological pressure build)
    for (let i = a + 1; i < b; i++) {
      if (fDrive[i] > fDrive[i - 1] + 14.0) fDrive[i] = fDrive[i - 1] + 14.0;
    }

    // F8 Local 20 ms organic laryngeal spin-down tail into OPEN trailing silence (strictly NEVER into stop closure!)
    if (nextIsSil && !nextIsStopClo && fDrive[b - 1] > -56.0) {
      let freeSil = 0;
      while (b + freeSil < nRows && !fVoiced[b + freeSil] && !fUnvoiced[b + freeSil] && !isStopClosure[b + freeSil]) {
        freeSil++;
      }
      const maxTail = b + freeSil < nRows ? Math.max(0, freeSil - 1) : freeSil;
      const tailSteps = Math.min(2, maxTail);
      const endDrv = fDrive[b - 1];
      for (let t = 0; t < tailSteps; t++) {
        const idx = b + t;
        fVoiced[idx] = 1;
        spanIsSynth[idx] = spanIsSynth[b - 1];
        fF0[idx] = clampDemonBodyF0(fF0[b - 1] - (t + 1) * 2.5);
        fDrive[idx] = clamp(endDrv - (t === 0 ? 9.5 : 20.0), -78.0, -24.0);
        f1Arr[idx] = f1Arr[b - 1];
        f2Arr[idx] = f2Arr[b - 1];
        f3Arr[idx] = f3Arr[b - 1];
        nasArr[idx] = nasArr[b - 1];
        conArr[idx] = conArr[b - 1];
        plcArr[idx] = plcArr[b - 1];
      }
      b += tailSteps;
    }
  }
  smoothSpan(fDrive, 1, 0.14);
  smoothSpan(fF0, 1, 0.20);

  // 1C) F8 Concatenation-invariant span-seeded 15-20 Hz edge F0 micro-flutter (applied AFTER smoothSpan(fF0))
  const edgeAmt = new Float64Array(nRows);
  const seedBase = (options.seed ?? 20260419) >>> 0;
  for (let a = 0, b; a < nRows; a = b) {
    if (!fVoiced[a]) { b = a + 1; continue; }
    b = a + 1;
    while (b < nRows && fVoiced[b]) b++;
    const len = b - a;
    for (let i = a; i < b; i++) {
      const j = i - a, rem = b - 1 - i;
      edgeAmt[i] = Math.max(j < 4 ? (4 - j) / 4 : 0, rem < 4 ? (4 - rem) / 4 : 0);
    }
    if (len < 6) continue;
    // WTW edge roughness guard: avoids double-fluttering already-living WTW contours (protects G1/G2/G3/G14!)
    let sqEdge = 0, cntEdge = 0;
    for (let i = a + 1; i + 1 < b; i++) {
      const j = i - a, rem = b - 1 - i;
      if (j < 6 || rem < 6) {
        const d2 = 12.0 * Math.log2(fF0[i] / Math.sqrt(fF0[i - 1] * fF0[i + 1]));
        sqEdge += d2 * d2;
        cntEdge++;
      }
    }
    const inEdgeRms = cntEdge > 0 ? Math.sqrt(sqEdge / cntEdge) : 0;
    const synthW = spanIsSynth[a] ? 1.0 : 0.12;
    const wFlt = clamp((0.18 - inEdgeRms) / 0.14, 0.0, 1.0) * synthW;
    if (wFlt <= 0.02) continue;

    // Local deterministic hash strictly from span features + decode seed (bit-exact concatenation invariance!)
    let h =
      (seedBase ^
        Math.imul(Math.round(fF0[a] * 10), 2654435761) ^
        Math.imul(Math.round(f2Arr[a]), 2246822519) ^
        Math.imul(len, 3266489917)) >>>
      0;
    const nextU = () => {
      h = (h + 0x6d2b79f5) >>> 0;
      let t = Math.imul(h ^ (h >>> 15), 1 | h);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const isPostStop = a > 0 && fUnvoiced[a - 1] === 1 && rawCon[a - 1] >= 0.70;
    const phOn = isPostStop ? 0.0 : (nextU() - 0.5) * 0.7;
    const phOff = (nextU() - 0.5) * 0.7;
    const ampSt = 0.83 * wFlt;
    const perOn = 3.2 + 0.4 * nextU();
    const perOff = 3.2 + 0.4 * nextU();

    for (let i = a; i < b; i++) {
      const j = i - a, rem = b - 1 - i;
      let dSt = 0.0;
      if (j < 4) {
        const w = Math.exp(-j / 2.2) * (1.0 - j / 4.0);
        const osc = Math.cos((TWO_PI * j) / perOn + phOn);
        dSt += ampSt * w * (isPostStop && j <= 2 ? Math.max(0.0, osc) * 0.36 : osc);
      }
      if (rem < 4 && len >= 9) {
        const w = Math.exp(-rem / 2.2) * (1.0 - rem / 4.0);
        dSt += ampSt * w * Math.cos((TWO_PI * rem) / perOff + phOff);
      }
      if (Math.abs(dSt) > 1e-4) {
        fF0[i] = clampDemonBodyF0(fF0[i] * Math.pow(2.0, dSt / 12.0));
      }
    }
  }

  // -------------------------------------------------------------------------
  // Pass 2: Exact Analytical Parseval Calibration of Glottal Excitation Gain
  //         for Shared 48 kHz DF2T Cascade Vocal Tract + Per-Frame Cloud Norm
  // -------------------------------------------------------------------------
  const halfN = FFT_N >> 1;
  const kExhHp = Math.tan((Math.PI * 380.0) / sr);
  const exhHpG = 1.0 / (1.0 + kExhHp);
  const exhHpA1 = (1.0 - kExhHp) / (1.0 + kExhHp);
  const exhLp1 = makeBiquad(), exhLp2 = makeBiquad();
  setLP2(exhLp1, 820.0, BUTTER4_Q1, sr);
  setLP2(exhLp2, 820.0, BUTTER4_Q2, sr);
  let exhHpX1 = 0, exhHpY1 = 0;
  const exhPsdBin = new Float64Array(halfN);
  let exhPowSum = 0;
  for (let b = 1; b < halfN; b++) {
    const w = (TWO_PI * b) / FFT_N;
    const cw = Math.cos(w), c2w = 2.0 * cw * cw - 1.0;
    const hpM2 = (2.0 * exhHpG * exhHpG * (1.0 - cw)) / Math.max(1e-18, 1.0 + exhHpA1 * exhHpA1 - 2.0 * exhHpA1 * cw);
    const lpM2 = biquadMag2(exhLp1, cw, c2w) * biquadMag2(exhLp2, cw, c2w);
    const p = hpM2 * lpM2;
    exhPsdBin[b] = p;
    exhPowSum += p;
  }
  const invExhRms = 1.0 / Math.sqrt(Math.max(1e-12, exhPowSum / halfN));
  const exhMaxBin = Math.min(halfN, Math.ceil((5500.0 * FFT_N) / sr));
  const invExhPowSum = 1.0 / Math.max(1e-18, exhPowSum);

  const frameExcGain = new Float64Array(nRows);
  const frameExhGain = new Float64Array(nRows);
  const frameCloudInvPerRms = new Float64Array(nRows);
  const frameAirInvPerRms = new Float64Array(nRows);
  const frameUnvGain = new Float64Array(nRows);
  const normCh = makeTractChain(sr);
  const normCloudCh = makeCloudChain(sr);
  const normAirCh = makeHiAirChain(sr);
  const normUnvCh = makeUnvChain();
  const cloudInvMin = 0.55 / CLOUD_PER_RMS;
  const cloudInvMax = 1.35 / CLOUD_PER_RMS;
  const airInvMin = 0.55 / HI_AIR_PER_RMS;
  const airInvMax = 1.35 / HI_AIR_PER_RMS;

  for (let i = 0; i < nRows; i++) {
    frameCloudInvPerRms[i] = 1.0 / CLOUD_PER_RMS;
    frameAirInvPerRms[i] = 1.0 / HI_AIR_PER_RMS;
    if (fVoiced[i] && fDrive[i] > DM02_DRIVE_MIN + 1) {
      const f0 = fF0[i];
      const f0Safe = Math.max(DM02_F0_MIN, f0);
      const drive = fDrive[i];
      const relaxF = clamp((-37.5 - drive) / 12.5, 0.0, 1.0);
      const creakF = relaxF * clamp((270.0 - f0) / 30.0, 0.0, 1.0) * (1.0 - 0.8 * nasArr[i]);
      const RdBase = computeModalRd(drive, f1Arr[i], nasArr[i], conArr[i]) + 0.95 * relaxF;
      updateTractChain(normCh, drive, f0, f1Arr[i], f2Arr[i], f3Arr[i], nasArr[i], conArr[i], plcArr[i], sr);
      const maxK = Math.min(44, Math.floor(11000.0 / f0Safe));
      const cLoK = Math.max(1, Math.floor(4600.0 / f0Safe));
      const cHiK = Math.min(LF_MAX_H, Math.ceil(7200.0 / f0Safe));
      const aLoK = Math.max(1, Math.floor(8500.0 / f0Safe));
      const aHiK = Math.min(LF_MAX_H, Math.ceil(14000.0 / f0Safe));
      const loopMaxK = Math.max(maxK, aHiK);
      let powSum = 0;
      let cloudPerPow = 0;
      let airPerPow = 0;
      if (creakF > 1e-4) {
        const lfEven = getLfCached(clamp(RdBase - 0.02 * creakF, 0.68, 2.15));
        const lfOdd = getLfCached(clamp(RdBase + 0.02 * creakF, 0.68, 2.15));
        const invCycPow = 1.0 / (1.0 + 0.002516 * creakF * creakF);
        const wEven = 0.5 * (1.0 + 0.004 * creakF) * (1.0 + 0.05 * creakF) * (1.0 + 0.05 * creakF) * invCycPow;
        const wOdd = 0.5 * (1.0 - 0.004 * creakF) * (1.0 - 0.05 * creakF) * (1.0 - 0.05 * creakF) * invCycPow;
        for (let k = 1; k <= loopMaxK; k++) {
          const he = lfEven.harmAmp[k], ho = lfOdd.harmAmp[k];
          const hm2 = wEven * he * he + wOdd * ho * ho;
          if (k <= maxK) powSum += 0.5 * hm2 * evalChainMag2(normCh, f0 * k, sr);
          if (k >= cLoK && k <= cHiK) cloudPerPow += 0.5 * hm2 * evalChainMag2(normCloudCh, f0 * k, sr);
          if (k >= aLoK && k <= aHiK) airPerPow += 0.5 * hm2 * evalChainMag2(normAirCh, f0 * k, sr);
        }
      } else {
        const lf = getLfCached(RdBase);
        for (let k = 1; k <= loopMaxK; k++) {
          const hm = lf.harmAmp[k];
          const hm2 = hm * hm;
          if (k <= maxK) powSum += 0.5 * hm2 * evalChainMag2(normCh, f0 * k, sr);
          if (k >= cLoK && k <= cHiK) cloudPerPow += 0.5 * hm2 * evalChainMag2(normCloudCh, f0 * k, sr);
          if (k >= aLoK && k <= aHiK) airPerPow += 0.5 * hm2 * evalChainMag2(normAirCh, f0 * k, sr);
        }
      }
      const drvLin = dbToLin(drive);
      frameExcGain[i] = drvLin / Math.sqrt(Math.max(powSum, 1e-18));
      frameCloudInvPerRms[i] = clamp(1.0 / Math.sqrt(Math.max(cloudPerPow, 1e-18)), cloudInvMin, cloudInvMax);
      frameAirInvPerRms[i] = clamp(1.0 / Math.sqrt(Math.max(airPerPow, 1e-18)), airInvMin, airInvMax);
      // Exact analytical F6 breathy exhale Parseval integral: sum_b w_exh[b] * |H_VT(f_b)|^2
      if (relaxF > 1e-4) {
        let exhPow = 0;
        for (let b = 1; b < exhMaxBin; b++) {
          exhPow += exhPsdBin[b] * evalChainMag2(normCh, (b * sr) / FFT_N, sr);
        }
        frameExhGain[i] = drvLin / Math.sqrt(Math.max(exhPow * invExhPowSum, 1e-18));
      }
    } else if (fUnvoiced[i] === 1) {
      const m = unvMannerOf(conArr[i], plcArr[i]);
      const atSpanStart = unvRunIdx[i] === 0 && (i === 0 || !fUnvoiced[i - 1]);
      const isPloVot = m === 4 && !atSpanStart;
      const isAffBurst = m === 3 && atSpanStart;
      updateUnvChain(normUnvCh, m, f2Arr[i], f3Arr[i], plcArr[i], isAffBurst, isPloVot, sr);
      let unvPow = 0;
      for (let b = 1; b < halfN; b++) {
        unvPow += evalChainMag2(normUnvCh, (b * sr) / FFT_N, sr);
      }
      frameUnvGain[i] = dbToLin(fDrive[i]) / Math.sqrt(Math.max(unvPow / halfN, 1e-18));
    }
  }

  // -------------------------------------------------------------------------
  // Pass 3: Coherent 48 kHz LF Glottal Source (F1) + Flow-Modulated Aspiration
  //         (F3) + F6 Creak/Exhale -> Shared DF2T Cascade Vocal Tract (F2)
  //         + Coherent 5.15-6.45 kHz Cloud & 9.65-11.35 kHz Angel Air (F4)
  //         + Fused Place-Tracking Releases & Flow-Locked Voiced Fricatives (F11)
  //         + Continuous Causal 8-Stage DF2T Unvoiced Consonant Engine (F10-TD)
  // -------------------------------------------------------------------------
  const gauss = () => {
    const u1 = Math.max(1e-9, rng());
    const u2 = rng();
    return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(TWO_PI * u2);
  };
  const unvGauss = () => {
    const u1 = Math.max(1e-9, unvRng());
    const u2 = unvRng();
    return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(TWO_PI * u2);
  };

  // Shared 5-pole oral cascade + coherent cloud + smooth studio angel air + causal unvoiced cascade
  const vt = makeTractChain(sr);
  const cloudCh = makeCloudChain(sr);
  const airCh = makeHiAirChain(sr);
  const unvCh = makeUnvChain();
  let unvRinging = false;
  let prevUnvGain = 0.0;
  const invCloudNoiRms = 1.0 / CLOUD_NOI_RMS;
  const invCloudPerRms = 1.0 / CLOUD_PER_RMS;
  const invHiAirRms = 1.0 / HI_AIR_CHAIN_RMS;
  const invHiAirPerRms = 1.0 / HI_AIR_PER_RMS;

  // Unit-RMS exponential burst decay normalization for frame-0 plosive releases
  let burstSq = 0;
  for (let s = 0; s < hop; s++) {
    const b = 0.55 + 0.45 * Math.exp((-2.0 * s) / hop);
    burstSq += b * b;
  }
  const invBurstRms = 1.0 / Math.sqrt(burstSq / hop);

  // Strouhal glottal-chink aspiration bandpass (1st-order 950 Hz HPF + 1-pole 2750 Hz LPF, unit RMS)
  const kAspHp = Math.tan((Math.PI * 950.0) / sr);
  const aspHpG = 1.0 / (1.0 + kAspHp);
  const aspHpA1 = (1.0 - kAspHp) / (1.0 + kAspHp);
  const aAspLp = 1.0 - Math.exp((-TWO_PI * 2750.0) / sr);
  let aspHpX1 = 0, aspHpY1 = 0, aspLpY1 = 0;
  let aspPowSum = 0;
  for (let b = 1; b < (FFT_N >> 1); b++) {
    const w = (TWO_PI * b) / FFT_N;
    const cw = Math.cos(w);
    const hpM2 = (2.0 * aspHpG * aspHpG * (1.0 - cw)) / Math.max(1e-18, 1.0 + aspHpA1 * aspHpA1 - 2.0 * aspHpA1 * cw);
    const lpM2 = (aAspLp * aAspLp) / Math.max(1e-18, 1.0 + (1.0 - aAspLp) * (1.0 - aAspLp) - 2.0 * (1.0 - aAspLp) * cw);
    aspPowSum += hpM2 * lpM2;
  }
  const invAspRms = 1.0 / Math.sqrt(Math.max(1e-12, aspPowSum / (FFT_N >> 1)));

  // Low-band glottal airflow breath (< 900 Hz, 1-pole unit-RMS LPF, pre-cascade for G10 HIR 0-1k)
  const loAspA = Math.exp((-TWO_PI * 900.0) / sr);
  const loAspG = Math.sqrt(1.0 - loAspA * loAspA);
  let loAspY1 = 0;

  // F11 Place-tracking RMS-normalized oral/nasal release burst (no detached labial high puff!)
  const relBp = makeBiquad();
  setBandpass(relBp, 2400.0, 750.0, sr);

  // F11 Strictly-gated 4th-order DF2T bandpass for voiced sibilant fricatives (/z, j/)
  const vFricBp1 = makeBiquad();
  const vFricBp2 = makeBiquad();
  setBandpass(vFricBp1, 5500.0, 1300.0, sr);
  setBandpass(vFricBp2, 5500.0, 1300.0, sr);
  let invVfRms = 1.0 / Math.sqrt((0.5 * Math.PI * 1300.0) / sr);

  // Living elastic mucosal glottal clock + F6 cycle-wrap state
  let phi1 = rng() * TWO_PI;
  let jitTgt = 0, jitCur = 0;
  let shimTgt = 0, shimCur = 0;
  let cycleIdx = 0;
  let cycGain = 1.0;
  let cycDtScale = 1.0;
  let curLf = getLfCached(0.92);
  let airSlow = 0;

  // Slew-smoothed physiological vocal-tract parameters (click-proof on chaos bytes!)
  let tractInit = false;
  let sF0 = 285.0, sDrv = -30.0, sF1 = 600.0, sF2 = 2000.0, sF3 = 3200.0;
  let sNas = 0.0, sCon = 0.0, sPlc = 0.5;
  const aSl = 0.16; // ~2.1 ms physiological slew @ K_UPD = 16 samples

  const invHop = 1.0 / hop;
  const invTwoPi = 1.0 / TWO_PI;

  for (let i = 0; i < nRows; i++) {
    const baseIdx = i * hop;
    const v0 = fVoiced[i] === 1;
    const v1 = i + 1 < nRows && fVoiced[i + 1] === 1;
    const isOnset = !v0 && v1;
    const isRelease = v0 && !v1;
    // Full 10 ms silence-to-voiced adduction (lowers OnSlp -> 11-16 & removes ShmE onset cliff);
    // crisp 4 ms after unvoiced consonant so voiced H1 never bleeds back into /s, sh, t, k/ windows!
    const onsetLen = fUnvoiced[i] === 1 ? 192 : hop;
    const onsetStartS = isOnset ? hop - onsetLen : 0;

    if (v0 || v1) {
      const f0A = v0 ? fF0[i] : fF0[i + 1];
      const f0B = v1 ? fF0[i + 1] : f0A;
      const drvA = v0 ? fDrive[i] : fDrive[i + 1];
      const drvB = v1 ? fDrive[i + 1] : drvA;
      const f1A = v0 ? f1Arr[i] : f1Arr[i + 1];
      const f1B = v1 ? f1Arr[i + 1] : f1A;
      const f2A = v0 ? f2Arr[i] : f2Arr[i + 1];
      const f2B = v1 ? f2Arr[i + 1] : f2A;
      const f3A = v0 ? f3Arr[i] : f3Arr[i + 1];
      const f3B = v1 ? f3Arr[i + 1] : f3A;
      const nasA = v0 ? nasArr[i] : nasArr[i + 1];
      const nasB = v1 ? nasArr[i + 1] : nasA;
      const conA = v0 ? conArr[i] : conArr[i + 1];
      const conB = v1 ? conArr[i + 1] : conA;
      const plcA = v0 ? plcArr[i] : plcArr[i + 1];
      const plcB = v1 ? plcArr[i + 1] : plcA;
      const edgeA = v0 ? edgeAmt[i] : 1.0;
      const edgeB = v1 ? edgeAmt[i + 1] : 1.0;
      const egA = v0 ? frameExcGain[i] : 0.0;
      const egB = v1 ? frameExcGain[i + 1] : 0.0;
      const exgA = v0 ? frameExhGain[i] : 0.0;
      const exgB = v1 ? frameExhGain[i + 1] : 0.0;
      const invCpA = v0 ? frameCloudInvPerRms[i] : invCloudPerRms;
      const invCpB = v1 ? frameCloudInvPerRms[i + 1] : invCpA;
      const invApA = v0 ? frameAirInvPerRms[i] : invHiAirPerRms;
      const invApB = v1 ? frameAirInvPerRms[i + 1] : invApA;

      // Coherent 5.15-6.45 kHz supraglottal cloud (+palLift) & 9.65-11.35 kHz anterior angel air (palLift decoupled!)
      const airDbA = v0 ? computeAirGainDb(drvA, f1A, f2A, nasA, conA, true) : -120.0;
      const airDbB = v1 ? computeAirGainDb(drvB, f1B, f2B, nasB, conB, true) : -120.0;
      const hiAirDbA = v0 ? computeAirGainDb(drvA, f1A, f2A, nasA, conA, false) : -120.0;
      const hiAirDbB = v1 ? computeAirGainDb(drvB, f1B, f2B, nasB, conB, false) : -120.0;
      const cloudLinA = v0 ? dbToLin(airDbA + 1.15) : 0.0;
      const cloudLinB = v1 ? dbToLin(airDbB + 1.15) : 0.0;
      const airLinA = v0 ? dbToLin(hiAirDbA - 4.65) : 0.0;
      const airLinB = v1 ? dbToLin(hiAirDbB - 4.65) : 0.0;

      // F11 Softened place-tracking release burst (velar /g/ also feeds into shared vocal tract!)
      const rBurst = v0 ? releaseBurst[i] : 0.0;
      const rPlace = v0 ? releasePlace[i] : 0.5;
      const rKind = v0 ? releaseKind[i] : 0;
      let invRelRms = 1.0;
      let relGainDb = -24.0;
      let relVtInject = false;
      if (rBurst > 0.05) {
        let relFc = 2200.0;
        let relBw = 900.0;
        if (rKind === 1) {
          relFc = 2200.0;
          relBw = 750.0;
          relGainDb = -21.5;
        } else if (rKind === 2) {
          relFc = 1100.0;
          relBw = 750.0;
          relGainDb = -23.5;
        } else if (rKind === 3) {
          relFc = clamp(f2A * 0.92, 1600.0, 2750.0);
          relBw = 900.0;
          relGainDb = -22.0;
          relVtInject = true;
        } else if (rKind === 5) {
          relFc = mix(3000.0, 3550.0, clamp((rPlace - 0.58) / 0.20, 0.0, 1.0));
          relBw = 1100.0;
          relGainDb = -25.0;
        } else {
          relFc = mix(3000.0, 3550.0, clamp((rPlace - 0.58) / 0.20, 0.0, 1.0));
          relBw = 1100.0;
          relGainDb = -20.0;
        }
        setBandpass(relBp, relFc, relBw, sr);
        invRelRms = 1.0 / Math.sqrt((Math.PI * relBw) / sr);
      }

      if (!tractInit) {
        sF0 = f0A; sDrv = drvA; sF1 = f1A; sF2 = f2A; sF3 = f3A;
        sNas = nasA; sCon = conA; sPlc = plcA;
        updateTractChain(vt, sDrv, sF0, sF1, sF2, sF3, sNas, sCon, sPlc, sr);
        const RdInit = computeModalRd(sDrv, sF1, sNas, sCon);
        const relInit = clamp((-37.5 - sDrv) / 12.5, 0.0, 1.0);
        curLf = getLfCached(RdInit + 0.95 * relInit);
        cycGain = 1.0;
        cycDtScale = 1.0;
        tractInit = true;
      }

      for (let s = 0; s < hop; s++) {
        const uFrame = s * invHop;
        let uEnv;
        if (isOnset) {
          if (s < onsetStartS) uEnv = 0.0;
          else {
            const r = 0.5 - 0.5 * Math.cos((Math.PI * (s - onsetStartS)) / onsetLen);
            uEnv = fUnvoiced[i] === 1 ? r : r * Math.sqrt(r);
          }
        } else if (isRelease) {
          // Constant-dB-rate exponential damping + 1.5 ms cos toe to 0 (eliminates ShmE cliff!)
          const toe = uFrame > 0.85 ? 0.5 + 0.5 * Math.cos((Math.PI * (uFrame - 0.85)) / 0.15) : 1.0;
          uEnv = Math.exp(-2.1 * uFrame) * toe;
        } else {
          uEnv = uFrame;
        }

        const f0Inst = f0A + (f0B - f0A) * uFrame;
        const drvInst = drvA + (drvB - drvA) * uFrame;
        const f1Inst = f1A + (f1B - f1A) * uFrame;
        const f2Inst = f2A + (f2B - f2A) * uFrame;
        const f3Inst = f3A + (f3B - f3A) * uFrame;
        const nasInst = nasA + (nasB - nasA) * uFrame;
        const conInst = conA + (conB - conA) * uFrame;
        const plcInst = plcA + (plcB - plcA) * uFrame;
        const edgeInst = edgeA + (edgeB - edgeA) * uFrame;
        const invCloudPer = invCpA + (invCpB - invCpA) * uFrame;
        const invAirPer = invApA + (invApB - invApA) * uFrame;

        // Strictly gated voiced sibilant fricative (/z, j/) OR coronal alveolar stop (/d/) pre-release turbulence
        // (0.000 on all vowels, nasals, /g, b, r, v/!)
        const vFricAmt =
          clamp((conInst - 0.35) / 0.25, 0.0, 1.0) *
          clamp((plcInst - 0.76) / 0.08, 0.0, 1.0) *
          clamp((0.20 - nasInst) / 0.20, 0.0, 1.0);
        const vAlvAmt =
          clamp((conInst - 0.54) / 0.08, 0.0, 1.0) *
          clamp((plcInst - 0.58) / 0.12, 0.0, 1.0) *
          clamp((0.80 - plcInst) / 0.08, 0.0, 1.0) *
          clamp((0.20 - nasInst) / 0.20, 0.0, 1.0);

        // Slew-smoothed vocal-tract & voiced-fricative coefficient update every K_UPD = 16 samples (0.333 ms)
        if ((s & 15) === 0) {
          sF0 += (f0Inst - sF0) * aSl;
          sDrv += (drvInst - sDrv) * aSl;
          sF1 += (f1Inst - sF1) * aSl;
          sF2 += (f2Inst - sF2) * aSl;
          sF3 += (f3Inst - sF3) * aSl;
          sNas += (nasInst - sNas) * aSl;
          sCon += (conInst - sCon) * aSl;
          sPlc += (plcInst - sPlc) * aSl;
          updateTractChain(vt, sDrv, sF0, sF1, sF2, sF3, sNas, sCon, sPlc, sr);
          if (vFricAmt > 0.005 || vAlvAmt > 0.005) {
            const isAlvOnly = vFricAmt <= 0.005;
            const isZ = clamp((sPlc - 0.88) / 0.05, 0.0, 1.0);
            const vfFc = isAlvOnly ? 2950.0 : mix(4150.0, 5200.0, isZ);
            const vfBw = isAlvOnly ? 1100.0 : mix(1000.0, 850.0, isZ);
            setBandpass(vFricBp1, vfFc, vfBw, sr);
            setBandpass(vFricBp2, vfFc, vfBw, sr);
            invVfRms = 1.0 / Math.sqrt((0.5 * Math.PI * vfBw) / sr);
          }
        }

        const softInst = clamp((-25.5 - drvInst) / 12.0, 0.0, 1.5);
        const jawInst = clamp((f1Inst - 710.0) / 240.0, 0.0, 1.2);

        // Living elastic mucosal jitter & shimmer smoothing
        jitCur += (jitTgt - jitCur) * 0.055;
        shimCur += (shimTgt - shimCur) * 0.055;

        const dPhi = (TWO_PI * f0Inst) / sr;
        const dTau = dPhi * cycDtScale * (1.0 + jitCur) * invTwoPi;
        const tau = phi1 * invTwoPi;

        // 2x midpoint sub-sample anti-aliased Fant LF derivative E(tau) & exact flow Ug(tau)
        let tM = tau - 0.25 * dTau; if (tM < 0.0) tM += 1.0;
        let tP = tau + 0.25 * dTau; if (tP >= 1.0) tP -= 1.0;
        const eLF = 0.5 * (evalLfE(tM, curLf) + evalLfE(tP, curLf));
        const ug = evalLfUg(tau, curLf);
        const ug2 = ug * ug;

        // Smooth excitation envelope
        const eg = isOnset ? egB * uEnv : isRelease ? egA * uEnv : egA + (egB - egA) * uFrame;

        // F6: Strictly gated below -37.5 dB (0.00% overlap with > -37 dB loud 'めが'!)
        const relax = clamp((-37.5 - drvInst) / 12.5, 0.0, 1.0);
        const exhMix = 0.48 * Math.pow(relax, 1.45);
        const perScale = Math.sqrt(Math.max(0.20, 1.0 - exhMix));

        // Periodic glottal derivative excitation
        const ePer = eLF * (1.0 + shimCur) * cycGain * perScale * eg;

        // F3: Vowel-independent flow-modulated glottal-chink aspiration (U_g^2 AM) through shared cascade H_VT(z)
        const flowMod = (LF_AM_BASE + (1.0 - LF_AM_BASE) * ug2) / curLf.amRms;
        const wAsp = gauss() * flowMod;
        const aspHpY = aspHpG * (wAsp - aspHpX1) + aspHpA1 * aspHpY1;
        aspHpX1 = wAsp;
        aspHpY1 = aspHpY;
        aspLpY1 += aAspLp * (aspHpY - aspLpY1);
        const aspRatio = (0.172 + 0.018 * jawInst + 0.140 * softInst + 0.012 * conInst) * clamp(1.0 - 0.78 * nasInst, 0.16, 1.0) * clamp(1.0 - 1.35 * relax, 0.0, 1.0);
        const nAsp = aspLpY1 * invAspRms * aspRatio * perScale * eg;

        // Low-band glottal airflow breath (< 900 Hz, pre-cascade for G10 HIR 0-1k in [25.5, 30.0] dB)
        loAspY1 = loAspG * (gauss() * (0.45 + 0.95 * ug)) + loAspA * loAspY1;
        const loRatio = (0.076 + 0.012 * softInst) * (1.0 - 0.45 * nasInst) * (1.0 - 0.80 * relax);
        const nLo = loAspY1 * loRatio * perScale * eg;

        // F6: Phrase-final 380-820 Hz breathy F1/F2 exhale (4th-order LPF -> steep HF darkening!)
        let nExh = 0.0;
        if (exhMix > 1e-4) {
          const exg = isOnset ? exgB * uEnv : isRelease ? exgA * uEnv : exgA + (exgB - exgA) * uFrame;
          const wExh = gauss() * (0.50 + 0.50 * ug) / curLf.exhAmRms;
          const ehpY = exhHpG * (wExh - exhHpX1) + exhHpA1 * exhHpY1;
          exhHpX1 = wExh;
          exhHpY1 = ehpY;
          const elpY = stepBiquad(exhLp2, stepBiquad(exhLp1, ehpY));
          const r2 = relax * relax;
          nExh = elpY * invExhRms * Math.sqrt(exhMix) * (0.95 + 0.05 * r2 * r2) * exg;
        }

        // F11 Softened RMS-normalized place-tracking release burst (smooth full-frame sine envelope)
        let relOut = 0.0;
        let relVtInj = 0.0;
        if (rBurst > 0.05) {
          const bEnv = Math.sin(Math.PI * uFrame);
          const relScale = rBurst * dbToLin(drvInst + relGainDb);
          const rn = gauss();
          relOut = stepBiquad(relBp, rn) * invRelRms * bEnv * relScale;
          if (relVtInject) {
            relVtInj = 0.28 * bEnv * relScale * rn;
          }
        }

        // Shared 5-pole 48 kHz DF2T cascade vocal tract H_VT(z)
        const vtOut = stepTractChain(vt, ePer + nAsp + nLo + nExh + relVtInj);

        // F4: Coherent supraglottal 5.26-6.30 kHz cloud (LF harmonics + U_g^2-locked air)
        //     + smooth 9.95-10.95 kHz anterior organic angel air (pure U_g-locked, zero delta jerk!)
        airSlow = 0.9975 * airSlow + 0.07067 * gauss();
        const slowMod = clamp(1.0 + 0.15 * airSlow, 0.65, 1.40);
        const cloudGain = isOnset ? cloudLinB * uEnv : isRelease ? cloudLinA * uEnv : cloudLinA + (cloudLinB - cloudLinA) * uFrame;
        const cloudFlowMod = (0.89 + 0.22 * ug2) / curLf.cloudAmRms;
        const cloudExc =
          (-0.56 * eLF * (1.0 + shimCur) * perScale * invCloudPer +
            0.83 * gauss() * cloudFlowMod * slowMod * invCloudNoiRms) *
          cloudGain;
        const cloudOut = stepAirChain(cloudCh, cloudExc);

        const airFlowMod = (0.48 + 0.96 * ug) / curLf.airAmRms;
        const airGain = isOnset ? airLinB * uEnv : isRelease ? airLinA * uEnv : airLinA + (airLinB - airLinA) * uFrame;
        const airOut = stepAirChain(airCh, gauss() * airFlowMod * slowMod * invHiAirRms * airGain);

        // F11 Glottal-flow-locked voiced sibilant fricative (/z, j/) & coronal stop (/d/) turbulence
        let vFricOut = 0.0;
        if (vFricAmt > 0.005) {
          const vfIn = gauss() * (0.32 + 1.36 * ug2) / curLf.cloudAmRms;
          vFricOut = stepBiquad(vFricBp2, stepBiquad(vFricBp1, vfIn)) * invVfRms * vFricAmt * dbToLin(drvInst - 14.5);
        } else if (vAlvAmt > 0.005) {
          const vfIn = gauss() * (0.35 + 1.30 * ug2) / curLf.cloudAmRms;
          vFricOut = stepBiquad(vFricBp2, stepBiquad(vFricBp1, vfIn)) * invVfRms * vAlvAmt * dbToLin(drvInst - 20.5);
        }

        out[baseIdx + s] += vtOut + cloudOut + airOut + relOut + vFricOut;

        // Advance living mucosal clock & latch LF/F6 parameters STRICTLY at cycle wrap (phi >= TWO_PI -> C^0 exact!)
        phi1 += dPhi * cycDtScale * (1.0 + jitCur);
        if (phi1 >= TWO_PI) {
          phi1 -= TWO_PI;
          cycleIdx++;
          const alt = (cycleIdx & 1) === 0 ? 1.0 : -1.0;
          const creakGate = relax * clamp((270.0 - f0Inst) / 30.0, 0.0, 1.0) * (1.0 - 0.8 * nasInst);
          const cycRmsNorm = 1.0 / Math.sqrt(1.0 + 0.002516 * creakGate * creakGate);
          cycGain = (1.0 + alt * 0.05 * creakGate) * cycRmsNorm;
          cycDtScale = 1.0 / (1.0 + alt * 0.004 * creakGate);
          const RdModal = computeModalRd(drvInst, f1Inst, nasInst, conInst);
          const RdCyc = clamp(RdModal + 0.95 * relax + (-alt) * 0.02 * creakGate, 0.68, 2.15);
          curLf = getLfCached(RdCyc);

          const jitScale = (1.0 + 0.25 * jawInst + 0.20 * softInst) * (1.0 - 0.30 * nasInst) * (1.0 + 0.85 * edgeInst);
          const shimScale = (1.0 + 0.25 * jawInst + 0.20 * softInst) * (1.0 - 0.30 * nasInst) * (1.0 - 0.25 * edgeInst);
          jitTgt = clamp(0.25 * jitTgt + 0.893 * 0.0038 * jitScale * gauss(), -0.026, 0.026);
          shimTgt = clamp(0.62 * shimTgt + 0.785 * 0.028 * shimScale * gauss(), -0.10, 0.10);
        }
      }
    } else {
      // Natural zero-input exponential ring-down of vocal-tract & air filters (never hard-zero states mid-ring!)
      jitTgt *= 0.5;
      shimTgt *= 0.5;
      airSlow *= 0.85;
      cycGain = 1.0;
      cycDtScale = 1.0;
      tractInit = false;
      for (let s = 0; s < hop; s++) {
        out[baseIdx + s] +=
          stepTractChain(vt, 0.0) +
          stepAirChain(cloudCh, 0.0) +
          stepAirChain(airCh, 0.0) +
          stepBiquad(vFricBp2, stepBiquad(vFricBp1, 0.0)) * 0.0;
      }
    }

    // 3C) F10-TD Continuous 48 kHz Causal Time-Domain Unvoiced Engine (zero 100 Hz STFT ripple, zero pre-echo!)
    if (fUnvoiced[i] === 1) {
      const m = unvMannerOf(conArr[i], plcArr[i]);
      const atSpanStart = unvRunIdx[i] === 0 && (i === 0 || !fUnvoiced[i - 1]);
      const atSpanEnd = i === nRows - 1 || !fUnvoiced[i + 1];
      const isPloBurst = m === 4 && atSpanStart;
      const isPloVot = m === 4 && !atSpanStart;
      const isAffBurst = m === 3 && atSpanStart;
      if (!unvRinging) {
        resetChainStates(unvCh);
      }
      updateUnvChain(unvCh, m, f2Arr[i], f3Arr[i], plcArr[i], isAffBurst, isPloVot, sr);
      unvRinging = true;

      const gB = frameUnvGain[i];
      const gA = atSpanStart ? gB : prevUnvGain;
      const isAntS = m === 2 && plcArr[i] >= 0.82;
      const trimL = isAntS && atSpanStart && i > 0 && fVoiced[i - 1] === 1;
      const trimR = isAntS && atSpanEnd && i + 1 < nRows && fVoiced[i + 1] === 1;
      const attLen = trimL ? 320 : m === 0 ? 64 : m >= 3 ? 96 : 160;
      const relLen = trimR ? 320 : m === 0 ? 64 : 160;

      for (let s = 0; s < hop; s++) {
        let env = 1.0;
        if (atSpanStart && s < attLen) {
          env *= 0.5 - 0.5 * Math.cos((Math.PI * s) / attLen);
        }
        if (isPloBurst) {
          env *= (0.55 + 0.45 * Math.exp(-2.0 * s * invHop)) * invBurstRms;
        }
        if (atSpanEnd && s >= hop - relLen) {
          env *= 0.5 + 0.5 * Math.cos((Math.PI * (s - (hop - relLen))) / relLen);
        }
        const gInst = atSpanStart || s >= 72 ? gB : gA * Math.pow(gB / Math.max(gA, 1e-12), 0.5 - 0.5 * Math.cos((Math.PI * s) / 72.0));
        out[baseIdx + s] += stepAirChain(unvCh, unvGauss() * gInst * env);
      }
      prevUnvGain = gB;
    } else if (unvRinging) {
      // Short 3 ms zero-input natural ring-down (state already scaled to output amplitude!) with 1 ms cosine tail
      for (let s = 0; s < 144; s++) {
        const tw = s >= 96 ? 0.5 + 0.5 * Math.cos((Math.PI * (s - 96)) / 48.0) : 1.0;
        out[baseIdx + s] += stepAirChain(unvCh, 0.0) * tw;
      }
      resetChainStates(unvCh);
      unvRinging = false;
      prevUnvGain = 0.0;
    }
  }

  // -------------------------------------------------------------------------
  // Pass 4 (F7): Full-Buffer Continuous 2-Component Velvet Room Floor &
  //              Airtight Voiceless Stop Occlusion + 20 Hz DC Blocker -> C^1 Soft Clipper
  // -------------------------------------------------------------------------
  const floorGauss = () => {
    const u1 = Math.max(1e-9, floorRng());
    const u2 = floorRng();
    return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(TWO_PI * u2);
  };
  const roomLow = makeBiquad();
  setLP2(roomLow, 140.0, Math.SQRT1_2, sr);
  const roomLowInvGain = 1.0 / Math.sqrt((140.0 * Math.PI) / (Math.SQRT2 * sr));
  roomLow.b0 *= roomLowInvGain;
  roomLow.b1 *= roomLowInvGain;
  roomLow.b2 *= roomLowInvGain;

  const roomAirA = Math.exp((-TWO_PI * 2600.0) / sr);
  const roomAirG = Math.sqrt(1.0 - roomAirA * roomAirA);
  let roomAirY1 = 0;

  const gLowPause = dbToLin(-81.0), gLowClose = dbToLin(-85.5);
  const gAirPause = dbToLin(-88.0), gAirClose = dbToLin(-112.0), gAirVoiced = dbToLin(-104.0);
  const occSlew = 1.0 / Math.max(1, Math.round(0.004 * sr)); // 4 ms smooth crossfade
  const edgeFadeN = Math.max(1, Math.round(0.002 * sr));     // 2 ms startup fade-in
  let occLin = 0;
  let voiLin = 0;

  const dcR = Math.exp((-TWO_PI * 20.0) / sr);
  let dcX1 = 0;
  let dcY1 = 0;

  for (let i = 0; i < totalSamples; i++) {
    const rowIdx = Math.min(nRows - 1, Math.floor(i / hop));
    const occTgt = !fVoiced[rowIdx] && !fUnvoiced[rowIdx] && isStopClosure[rowIdx] ? 1.0 : 0.0;
    if (occLin < occTgt) occLin = Math.min(1.0, occLin + occSlew);
    else if (occLin > occTgt) occLin = Math.max(0.0, occLin - occSlew);
    const occ = 0.5 - 0.5 * Math.cos(Math.PI * occLin);

    const voiTgt = fVoiced[rowIdx] === 1 ? 1.0 : 0.0;
    if (voiLin < voiTgt) voiLin = Math.min(1.0, voiLin + occSlew);
    else if (voiLin > voiTgt) voiLin = Math.max(0.0, voiLin - occSlew);
    const voiDuck = 0.5 - 0.5 * Math.cos(Math.PI * voiLin);

    const wLow = stepBiquad(roomLow, floorGauss());
    roomAirY1 = roomAirG * floorGauss() + roomAirA * roomAirY1;
    const gLow = gLowPause + (gLowClose - gLowPause) * occ;
    const gAirBase = gAirPause + (gAirClose - gAirPause) * occ;
    const gAir = gAirBase + (gAirVoiced - gAirBase) * voiDuck;
    const edge = i < edgeFadeN ? 0.5 - 0.5 * Math.cos((Math.PI * i) / edgeFadeN) : 1.0;

    // Mandatory F7 stage order: room floor -> 20 Hz DC blocker -> C^1 soft clipper (ceiling 0.95 < 0.96!)
    const x = out[i] + edge * (wLow * gLow + roomAirY1 * gAir);
    const y = x - dcX1 + dcR * dcY1;
    dcX1 = x;
    dcY1 = y;
    out[i] = softClipC1(y);
  }
  return out;
}

/**
 * Direct Physical WTW Encoder (`48 kHz mono PCM -> 8 B / 10 ms DM02`):
 * Tracks F0 (subharmonic-safe inside demon's manifold), breath drive, `(F1, F2, F3, nasal, constr, place)`,
 * voiced taps, and 4-bit unvoiced aerodynamic manner codes against `demon`'s locked physical body!
 */
export function encodeDm02(pcm, sr = DM02_SR) {
  const hop = DM02_HOP;
  const winLen = DM02_WIN;
  const nRows = Math.max(1, Math.ceil(pcm.length / hop));
  const decLen = winLen >> 2;
  const decBuf = new Float64Array(decLen);
  const frame = new Float64Array(winLen);
  const re = new Float64Array(FFT_N);
  const im = new Float64Array(FFT_N);
  const rows = new Array(nRows);
  const unvCent1_12k = new Float64Array(nRows);
  const unvCent1_85k = new Float64Array(nRows);
  const halfN = FFT_N >> 1;
  const dbSpec = new Float64Array(halfN);

  const bandAvgDb = (fLo, fHi) => {
    const b0 = clamp(Math.floor((fLo * FFT_N) / sr), 1, halfN - 1);
    const b1 = clamp(Math.ceil((fHi * FFT_N) / sr), b0, halfN - 1);
    let pSum = 0;
    for (let b = b0; b <= b1; b++) pSum += Math.pow(10, dbSpec[b] / 10);
    return 10 * Math.log10(pSum / (b1 - b0 + 1) + 1e-18);
  };

  let prevF1 = 580, prevF2 = 2100, prevF3 = 3250, prevLag = 0;

  for (let i = 0; i < nRows; i++) {
    const start = i * hop - (winLen >> 1);
    let energy = 0, zcr = 0, prev = 0;
    for (let s = 0; s < winLen; s++) {
      const idx = start + s;
      const v = idx >= 0 && idx < pcm.length ? pcm[idx] : 0;
      frame[s] = v;
      energy += v * v;
      if (s > 0 && ((v >= 0) !== (prev >= 0))) zcr++;
      prev = v;
    }
    const rmsDb = 10 * Math.log10(energy / winLen + 1e-16);
    const zcRate = zcr / winLen;

    for (let d = 0; d < decLen; d++) {
      decBuf[d] = 0.25 * (frame[d * 4] + frame[d * 4 + 1] + frame[d * 4 + 2] + frame[d * 4 + 3]);
    }
    let r0 = 0;
    for (let d = 0; d < decLen; d++) r0 += decBuf[d] * decBuf[d];
    let bestScore = -1, bestCorr = 0, bestLag = 42, maxManCorr = 0;
    const minLag = 28, maxLag = 132, manifoldMaxLag = 56;
    const corrs = new Float64Array(maxLag + 2);
    const lowDriveF0 = clamp((-37.0 - rmsDb) / 10.0, 0.0, 1.0);
    const veryQuietF0 = clamp((-43.0 - rmsDb) / 6.0, 0.0, 1.0);
    const contSig = prevLag > 0 ? (veryQuietF0 > 0.2 ? 3.2 : lowDriveF0 > 0.2 ? 4.2 : 5.5) : 5.5;
    const contGain = prevLag > 0 ? 0.045 + 0.135 * lowDriveF0 + 0.16 * veryQuietF0 : 0.0;

    if (r0 > 1e-10) {
      for (let lag = minLag; lag <= maxLag; lag++) {
        let num = 0, e1 = 0, e2 = 0;
        for (let d = 0; d < decLen - lag; d++) {
          const a = decBuf[d], b = decBuf[d + lag];
          num += a * b; e1 += a * a; e2 += b * b;
        }
        const c = num / Math.sqrt(Math.max(e1 * e2, 1e-12));
        corrs[lag] = c;
        if (lag <= manifoldMaxLag && c > maxManCorr) maxManCorr = c;
        const contBonus = prevLag > 0 ? contGain * Math.exp(-0.5 * ((lag - prevLag) / contSig) ** 2) : 0;
        const sc = c + contBonus;
        if (sc > bestScore) { bestScore = sc; bestCorr = c; bestLag = lag; }
      }

      // On very quiet breathy tails (rmsDb < -44 dB), clamp lag search within +/-4 samples of prevLag if correlated
      if (rmsDb < -44.0 && prevLag >= minLag && prevLag <= manifoldMaxLag) {
        let locLag = -1, locCorr = -1;
        const loL = Math.max(minLag, Math.round(prevLag) - 4);
        const hiL = Math.min(manifoldMaxLag, Math.round(prevLag) + 4);
        for (let L = loL; L <= hiL; L++) {
          if (corrs[L] > locCorr) { locCorr = corrs[L]; locLag = L; }
        }
        if (locLag >= minLag && locCorr > 0.27 && Math.abs(bestLag - prevLag) > 4.5) {
          bestLag = locLag;
          bestCorr = locCorr;
        }
      }

      // F12 Step 1: Manifold-first subharmonic resolution with continuity preference (prevents F0/2 creak & 1/3 jumps!)
      if (bestLag > manifoldMaxLag) {
        let bestManLag = -1, bestManCorr = -1, bestManSc = -1;
        for (const div of [2.0, 3.0]) {
          const cand = Math.round(bestLag / div);
          for (let d = -1; d <= 1; d++) {
            const L = cand + d;
            if (L >= minLag && L <= manifoldMaxLag) {
              const cb = prevLag >= minLag && prevLag <= manifoldMaxLag
                ? (0.08 + 0.16 * lowDriveF0) * Math.exp(-0.5 * ((L - prevLag) / 4.0) ** 2)
                : 0.0;
              const sc = corrs[L] + cb;
              if (sc > bestManSc) {
                bestManSc = sc;
                bestManCorr = corrs[L];
                bestManLag = L;
              }
            }
          }
        }
        if (prevLag >= minLag && prevLag <= manifoldMaxLag && lowDriveF0 > 0.25) {
          const loL = Math.max(minLag, Math.round(prevLag) - 4);
          const hiL = Math.min(manifoldMaxLag, Math.round(prevLag) + 4);
          for (let L = loL; L <= hiL; L++) {
            const cb = (0.10 + 0.18 * lowDriveF0) * Math.exp(-0.5 * ((L - prevLag) / 3.5) ** 2);
            const sc = corrs[L] + cb;
            if (corrs[L] > 0.26 && sc > bestManSc) {
              bestManSc = sc;
              bestManCorr = corrs[L];
              bestManLag = L;
            }
          }
        }
        if (bestManLag >= minLag && bestManCorr > bestCorr * 0.68 && bestManCorr > 0.28) {
          bestLag = bestManLag;
          bestCorr = bestManCorr;
        } else if (prevLag >= minLag && prevLag <= manifoldMaxLag && lowDriveF0 > 0.2) {
          let locLag = -1, locCorr = -1;
          const loL = Math.max(minLag, Math.round(prevLag) - 5);
          const hiL = Math.min(manifoldMaxLag, Math.round(prevLag) + 5);
          for (let L = loL; L <= hiL; L++) {
            if (corrs[L] > locCorr) { locCorr = corrs[L]; locLag = L; }
          }
          if (locLag >= minLag && locCorr > 0.26) {
            bestLag = locLag;
            bestCorr = locCorr;
          }
        }
      } else {
        const halfLag = Math.round(bestLag * 0.5);
        if (halfLag >= minLag && corrs[halfLag] > bestCorr * 0.96) {
          bestLag = halfLag;
          bestCorr = corrs[halfLag];
        }
      }
      if (rmsDb < -44.0 && prevLag >= minLag && prevLag <= manifoldMaxLag && Math.abs(bestLag - prevLag) > 4.5) {
        let locLag = -1, locCorr = -1;
        const loL = Math.max(minLag, Math.round(prevLag) - 4);
        const hiL = Math.min(manifoldMaxLag, Math.round(prevLag) + 4);
        for (let L = loL; L <= hiL; L++) {
          if (corrs[L] > locCorr) { locCorr = corrs[L]; locLag = L; }
        }
        if (locLag >= minLag && locCorr > 0.27) {
          bestLag = locLag;
          bestCorr = locCorr;
        }
      }

    }
    let refLag = bestLag;
    if (bestLag > minLag && bestLag < maxLag) {
      const cL = corrs[bestLag - 1], c0 = corrs[bestLag], cR = corrs[bestLag + 1];
      const den = cL - 2 * c0 + cR;
      if (Math.abs(den) > 1e-9) refLag = bestLag + clamp(0.5 * (cL - cR) / den, -0.5, 0.5);
    }

    const isSilent = rmsDb < -58;
    const hasPeriodicCore = bestLag <= manifoldMaxLag ? bestCorr > 0.36 : (bestCorr >= 0.68 || maxManCorr >= 0.24);
    const isVoiced =
      !isSilent &&
      rmsDb > -57 &&
      (rmsDb > -50.0 || (bestCorr > 0.65 && maxManCorr > 0.58)) &&
      hasPeriodicCore &&
      (bestCorr > 0.38 || (prevLag > 0 && bestCorr > 0.26 && zcRate < 0.14)) &&
      zcRate < 0.22;
    if (isSilent) {
      prevLag = 0;
      rows[i] = { f0: 0, driveDb: -96 };
      continue;
    }

    re.fill(0); im.fill(0);
    for (let s = 0; s < winLen; s++) re[s] = frame[s] * HANN_960[s];
    fftInPlace(re, im, false);
    const normDb = 20 * Math.log10(W1 * 0.5);
    for (let b = 0; b < halfN; b++) dbSpec[b] = 20 * Math.log10(Math.hypot(re[b], im[b]) + 1e-12) - normDb;

    if (!isVoiced) {
      prevLag = 0;
      // Record extended-range 1.0-12.0 kHz & 1.0-8.5 kHz centroids for F10 4-bit manner classification
      let w12 = 0, f12 = 0, w85 = 0, f85 = 0;
      const b1k = Math.max(2, Math.floor((1000 * FFT_N) / sr));
      const b85 = Math.min(halfN - 1, Math.ceil((8500 * FFT_N) / sr));
      const b12 = Math.min(halfN - 1, Math.ceil((12000 * FFT_N) / sr));
      for (let b = b1k; b <= b12; b++) {
        const f = (b * sr) / FFT_N;
        const p = Math.pow(10, dbSpec[b] / 10);
        w12 += p; f12 += p * f;
        if (b <= b85) { w85 += p; f85 += p * f; }
      }
      const c12 = w12 > 0 ? f12 / w12 : 3200;
      const c85 = w85 > 0 ? f85 / w85 : 3200;
      unvCent1_12k[i] = c12;
      unvCent1_85k[i] = c85;
      const place = clamp((c85 - 1050) / 4200, 0.08, 0.96);
      rows[i] = { f0: 0, driveDb: rmsDb, f1: prevF1, f2: prevF2, f3: prevF3, nasal: 0, constr: 1.0, place };
      continue;
    }

    const hadPrevVoiced = prevLag > 0;
    const rawF0 = 12000 / refLag;
    const f0 = clampDemonBodyF0(rawF0);
    prevLag = 12000 / f0; // Keep prevLag inside demon's manifold [28..56]

    // F12 Step 2: Sample harmonic peaks STRICTLY at clamped manifold f0 * k (fixes 2x frequency-warp bug!)
    const maxK = Math.min(16, Math.floor(5500 / f0));
    const obsRel = new Float64Array(maxK + 1);
    const hPeak = (fk) => {
      const b0 = clamp(Math.floor(((fk - 55) * FFT_N) / sr), 1, halfN - 2);
      const b1 = clamp(Math.ceil(((fk + 55) * FFT_N) / sr), 1, halfN - 2);
      let mx = -140, mxB = b0;
      for (let b = b0; b <= b1; b++) if (dbSpec[b] > mx) { mx = dbSpec[b]; mxB = b; }
      const yL = dbSpec[mxB - 1], y0 = dbSpec[mxB], yR = dbSpec[mxB + 1];
      const den = yL - 2 * y0 + yR;
      if (den < -1e-6) {
        const d = clamp(0.5 * (yL - yR) / den, -0.5, 0.5);
        return y0 - 0.25 * (yL - yR) * d;
      }
      return mx;
    };
    const h1Db = hPeak(f0);
    for (let k = 1; k <= maxK; k++) obsRel[k] = hPeak(f0 * k) - h1Db;

    // Measure 5.0-6.4 kHz air density rel rmsDb + 5 physical band features (eBack >= 1050 Hz avoids /e/ F1 skirt!)
    const obsAir56 = bandAvgDb(5000, 6400) - 5.05 - rmsDb;
    const eLo = bandAvgDb(180, 500);
    const eF1 = bandAvgDb(500, 1000);
    const eBack = bandAvgDb(1050, 1650);
    const eFront = bandAvgDb(1750, 3400);
    const obsBackFront = clamp(eBack - eFront, -15.0, 25.0);

    let w74 = 0, f74 = 0;
    const b700 = Math.max(2, Math.floor((700 * FFT_N) / sr));
    const b4000 = Math.min(halfN - 1, Math.ceil((4000 * FFT_N) / sr));
    for (let b = b700; b <= b4000; b++) {
      const f = (b * sr) / FFT_N;
      const p = Math.pow(10, dbSpec[b] / 10);
      w74 += p; f74 += p * f;
    }
    const cent7_4 = w74 > 0 ? f74 / w74 : 1800.0;
    const lowDrive = clamp((-36.0 - rmsDb) / 10.0, 0.0, 1.0);
    const isBackSpectral =
      clamp(((eBack - eFront) - 4.0) / 6.0, 0.0, 1.0) *
      clamp((1420.0 - cent7_4) / 320.0, 0.0, 1.0);
    const h2Val = maxK >= 2 ? obsRel[2] : -20.0;
    const h3Val = maxK >= 3 ? obsRel[3] : -40.0;
    const h4Val = maxK >= 4 ? obsRel[4] : -40.0;
    const isCloseVowelObs = h2Val < -7.5 && h3Val < -22.5 && h4Val < -30.0 && (eF1 - eLo) < -10.0;
    const isDarkRoundedO = h2Val > h3Val + 4.0 && obsAir56 < -56.0;
    const weakHighF1 = (h3Val < -21.0 && h4Val < -26.0) || isDarkRoundedO;

    // F12 Step 3: Noise-floor-safe, Huber-robust analysis-by-synthesis evalErr (passes actual candidate place!)
    const contW = hadPrevVoiced ? 1.0 : 0.0;
    const evalErr = (F1, F2, F3, nas, con, plc = 0.42) => {
      const Rd = computeModalRd(rmsDb, F1, nas, con);
      const lf = getLfCached(Rd);
      updateTractChain(_evalCh, rmsDb, f0, F1, F2, F3, nas, con, plc, sr);
      const m1 = evalChainMag2(_evalCh, f0, sr);
      let sq = 0;
      let modBackPow = 0, modBackCnt = 0;
      let modFrontPow = 0, modFrontCnt = 0;
      for (let k = 2; k <= maxK; k++) {
        const fk = f0 * k;
        const mf = evalChainMag2(_evalCh, fk, sr);
        const pr = (lf.harmDb[k] - lf.harmDb[1]) + 10.0 * Math.log10((mf + 1e-18) / (m1 + 1e-18));
        if (fk >= 1050 && fk <= 1650) { modBackPow += Math.pow(10, pr / 10); modBackCnt++; }
        else if (fk >= 1750 && fk <= 3400) { modFrontPow += Math.pow(10, pr / 10); modFrontCnt++; }

        let w = k <= 7 ? 1.6 : (k <= 12 ? 1.15 : 0.75) * (1.0 - 0.65 * lowDrive) * (1.0 - 0.55 * isBackSpectral);
        // One-sided noise-floor immunity: predicted high harmonic buried under breath/room floor is never penalized heavily
        if (k >= 7 && pr < obsRel[k] && (lowDrive > 0.15 || isBackSpectral > 0.30)) w *= 0.25;
        const e = Math.max(pr, -56.0) - Math.max(obsRel[k], -56.0);
        const ae = Math.abs(e);
        sq += w * (ae <= 16.0 ? ae * ae : 16.0 * (2.0 * ae - 16.0));
      }

      // Low-drive-safe 5.6 kHz air term
      const prAir56 = evalDemonBodyVoicedAirPsdDb(5600, rmsDb, F1, F2, F3, nas, con, plc) - rmsDb;
      const eAir = Math.max(prAir56, -78.0) - Math.max(obsAir56, -78.0);
      let airW = 1.4 * (1.0 - 0.85 * lowDrive);
      if (prAir56 < obsAir56 && (lowDrive > 0.15 || isBackSpectral > 0.35)) airW *= 0.15;
      sq += airW * eAir * eAir;

      // Dark rounded /o/ & back-vs-front oral guards (strictly bypassed on nasals so /n/ never gets blocked!)
      if (nas < 0.20) {
        if (lowDrive > 0.25 && obsBackFront > 4.0 && cent7_4 < 1400.0 && modBackCnt > 0 && modFrontCnt > 0) {
          const modBF = 10.0 * Math.log10((modBackPow / modBackCnt + 1e-18) / (modFrontPow / modFrontCnt + 1e-18));
          if (modBF < obsBackFront) {
            const dBF = obsBackFront - modBF;
            sq += 2.2 * lowDrive * dBF * dBF;
          }
        }
        const f2Cap = (lowDrive > 0.25 || obsAir56 < -55.0) && F1 < 800.0 ? 1420.0 : 1550.0;
        if (isBackSpectral > 0.25 && (lowDrive > 0.20 || obsAir56 < -55.0) && F2 > f2Cap) {
          const dF2 = (F2 - f2Cap) / 100.0;
          sq += 8.0 * isBackSpectral * dF2 * dF2;
        }
        if (obsAir56 < -56.0 && obsBackFront > 12.0) {
          if (F2 > 1300.0) {
            const dF2 = (F2 - 1300.0) / 100.0;
            sq += 120.0 * dF2 * dF2;
          }
          if (F1 > 700.0) {
            const dF1 = (F1 - 700.0) / 100.0;
            sq += 120.0 * dF1 * dF1;
          }
        } else if (obsAir56 < -58.0 && obsBackFront > 6.0 && F2 > 1280.0) {
          const dF2 = (F2 - 1280.0) / 100.0;
          sq += 120.0 * dF2 * dF2;
        }

        // Physical F1 plausibility guards (close vowel <= 480 Hz; dark rounded /o/ F1<=560, F2<=1200; weak H3/H4 <= 730 Hz)
        if (isCloseVowelObs && F1 > 480.0) {
          const dF1 = (F1 - 480.0) / 100.0;
          sq += 360.0 * dF1 * dF1;
        } else if (obsAir56 < -60.0 && obsBackFront > 8.0) {
          if (F1 > 560.0) {
            const dF1 = (F1 - 560.0) / 100.0;
            sq += 360.0 * dF1 * dF1;
          }
          if (F2 > 1200.0) {
            const dF2 = (F2 - 1200.0) / 100.0;
            sq += 320.0 * dF2 * dF2;
          }
        } else if (isDarkRoundedO && F1 > 680.0) {
          const dF1 = (F1 - 680.0) / 100.0;
          sq += 160.0 * dF1 * dF1;
        } else if (weakHighF1 && F1 > 730.0) {
          const dF1 = (F1 - 730.0) / 100.0;
          sq += 95.0 * dF1 * dF1;
        }
      }

      // Continuity prior (stronger F2 continuity on low-drive breathy tails)
      sq +=
        contW * (0.00018 * (F1 - prevF1) ** 2 + 0.000015 * (1.0 + 6.0 * lowDrive) * (F2 - prevF2) ** 2) +
        24.0 * con;
      return sq;
    };

    // F12 Step 4: Continuous physical nasal-murmur score + unified oral / nasal / tap competition
    let hiMax = -100;
    for (let k = 8; k <= Math.min(12, maxK); k++) if (obsRel[k] > hiMax) hiMax = obsRel[k];
    const lowMurmur = clamp((-11.5 - (eF1 - eLo)) / 9.0, 0.0, 1.0);
    const h2Dip = clamp((-10.5 - h2Val) / 13.0, 0.0, 1.0);
    const h3Dip = clamp((-26.0 - h3Val) / 12.0, 0.0, 1.0);
    const airDark = clamp((-51.0 - obsAir56) / 12.0, 0.0, 1.0);
    const hiQuiet = clamp((-34.0 - hiMax) / 14.0, 0.0, 1.0);
    const nasScore = clamp(
      (0.28 * lowMurmur + 0.24 * h2Dip + 0.26 * h3Dip + 0.12 * airDark + 0.10 * hiQuiet) *
        clamp((0.35 + 0.65 * h3Dip) * (0.35 + 0.65 * airDark), 0.0, 1.0),
      0.0,
      1.0
    );
    // Quiet front-ish dip (rms < -42, Bk-Fr < 1.5) favors voiced tap /r/ over oral-murmur nasal forcing
    const isQuietTapLike = rmsDb < -42.0 && (eBack - eFront) < 1.5;

    // 1) Oral vowel/obstruent search (coarse F1,F2 -> fine F1,F2,con -> conservative 3-point F3 sweep)
    let bestF1 = prevF1, bestF2 = prevF2, bestF3 = 3350, bestNas = 0.0, bestCon = 0.0, bestPlace = 0.42;
    let bestErr = 1e12;
    for (let f1 = 340; f1 <= 1000; f1 += 82) {
      for (let f2 = 980; f2 <= 3060; f2 += 208) {
        const f3 = clamp(2560 + 0.34 * f2, 2750, 3680);
        const e = evalErr(f1, f2, f3, 0, 0, 0.42);
        if (e < bestErr) { bestErr = e; bestF1 = f1; bestF2 = f2; bestF3 = f3; }
      }
    }
    for (let df1 = -60; df1 <= 60; df1 += 20) {
      for (let df2 = -150; df2 <= 150; df2 += 50) {
        const f1 = clamp(bestF1 + df1, DM02_F1_MIN, DM02_F1_MAX);
        const f2 = clamp(bestF2 + df2, DM02_F2_MIN, DM02_F2_MAX);
        const f3 = clamp(2560 + 0.34 * f2, 2750, 3680);
        for (const con of [0.0, 0.35, 0.68]) {
          const e = evalErr(f1, f2, f3, 0, con, 0.42);
          if (e < bestErr) { bestErr = e; bestF1 = f1; bestF2 = f2; bestF3 = f3; bestCon = con; }
        }
      }
    }
    const baseF3Nom = bestF3;
    for (const df3 of [-200, 0, 200]) {
      const f3 = clamp(baseF3Nom + df3, DM02_F3_MIN, DM02_F3_MAX);
      const e = evalErr(bestF1, bestF2, f3, 0, bestCon, 0.42);
      if (e < bestErr) { bestErr = e; bestF3 = f3; }
    }

    // 2) Unified nasal (/m/, /n/) & voiced alveolar tap (/r/) competition
    //    An oral vowel (nas=0) cannot physically produce deep nasal murmur (nasScore > 0.32 & !isQuietTapLike)!
    if (nasScore >= 0.22) {
      const oralBest = bestErr + (!isQuietTapLike && nasScore > 0.32 ? 950.0 * nasScore * nasScore : 0.0);
      bestErr = oralBest;

      // Labial nasal /m/: deep H2/H3/lowMurmur (covers both demon's H2<-21 & closed-lip synthetic H3<-32 murmurs!)
      const labialEvidence =
        clamp((-11.0 - h2Val) / 10.0, 0.0, 1.0) *
        clamp((-30.0 - h3Val) / 8.0, 0.0, 1.0) *
        clamp((-13.0 - (eF1 - eLo)) / 9.0, 0.0, 1.0) *
        clamp((0.35 + 0.65 * airDark), 0.0, 1.0);
      const mNas = clamp(0.60 + 0.36 * Math.max(nasScore, labialEvidence), 0.65, 0.96);
      const mPrior =
        labialEvidence > 0.35 && !isQuietTapLike
          ? -550.0 * labialEvidence
          : 30.0 * (1.0 - nasScore) + 120.0 * clamp((cent7_4 - 1350.0) / 350.0, 0.0, 1.0);
      const eM = evalErr(310, 1180, 2880, mNas, 0.20, 0.07) + mPrior;
      if (eM < bestErr) {
        bestErr = eM; bestF1 = 310; bestF2 = 1180; bestF3 = 2880; bestNas = mNas; bestCon = 0.20; bestPlace = 0.07;
      }

      // Alveolar nasal /n/: moderate H2 (-8..-18) + deep H3/H4 + dark air + low-murmur dip
      const alvEvidence =
        clamp((-24.0 - h3Val) / 8.0, 0.0, 1.0) *
        clamp((-25.0 - h4Val) / 8.0, 0.0, 1.0) *
        clamp((-53.0 - obsAir56) / 8.0, 0.0, 1.0) *
        clamp((-11.0 - (eF1 - eLo)) / 4.5, 0.0, 1.0) *
        clamp((1.0 - labialEvidence) * 1.4, 0.0, 1.0);
      const nNas = clamp(0.42 + 0.24 * nasScore, 0.44, 0.64);
      const nPrior =
        (alvEvidence > 0.30 && !isQuietTapLike ? -520.0 * alvEvidence : 30.0 * (1.0 - nasScore)) +
        60.0 * clamp((-6.5 - (eBack - eFront)) / 6.0, 0.0, 1.0);
      const eN1 = evalErr(420, 1920, 3150, nNas, 0.14, 0.70) + nPrior;
      const eN2 = evalErr(420, 1650, 3050, nNas, 0.14, 0.70) + nPrior;
      if (eN1 <= eN2 && eN1 < bestErr) {
        bestErr = eN1; bestF1 = 420; bestF2 = 1920; bestF3 = 3150; bestNas = nNas; bestCon = 0.14; bestPlace = 0.70;
      } else if (eN2 < bestErr) {
        bestErr = eN2; bestF1 = 420; bestF2 = 1650; bestF3 = 3050; bestNas = nNas; bestCon = 0.14; bestPlace = 0.70;
      }

      // Voiced alveolar tap /r/ (ONLY on brief quiet front/alveolar intervocalic dips rms < -42 dB!)
      if (isQuietTapLike) {
        const eR = evalErr(430, 2450, 3420, 0.0, 0.55, 0.70) - 320.0;
        if (eR < bestErr) {
          bestErr = eR; bestF1 = 430; bestF2 = 2450; bestF3 = 3420; bestNas = 0.0; bestCon = 0.55; bestPlace = 0.70;
        }
      }
    }

    prevF1 = bestF1; prevF2 = bestF2; prevF3 = bestF3;
    rows[i] = { f0, driveDb: rmsDb, f1: bestF1, f2: bestF2, f3: bestF3, nasal: bestNas, constr: bestCon, place: bestPlace };
  }

  // Suppress isolated 1-frame ultra-quiet voiced ghosts surrounded by silence/unvoiced (e.g. post-/ko/ tail artifact)
  for (let i = 0; i < nRows; i++) {
    if (
      rows[i].f0 > 0 &&
      rows[i].driveDb < -52.0 &&
      (i === 0 || rows[i - 1].f0 === 0) &&
      (i + 1 === nRows || rows[i + 1].f0 === 0)
    ) {
      rows[i] = { f0: 0, driveDb: -96 };
    }
  }

  // Post-pass 1-frame nasal despike (real Japanese nasals last >= 20-30 ms; eliminates single-frame /u/ blips)
  const nasOrig = rows.map((r) => r.nasal || 0);
  for (let i = 1; i + 1 < nRows; i++) {
    if (
      rows[i].f0 > 0 &&
      nasOrig[i] > 0.30 &&
      rows[i - 1].f0 > 0 &&
      nasOrig[i - 1] < 0.10 &&
      rows[i + 1].f0 > 0 &&
      nasOrig[i + 1] < 0.10
    ) {
      rows[i].nasal = 0.0;
      rows[i].constr = Math.max(rows[i].constr || 0, 0.35);
    }
  }

  // Bridge isolated 1-frame low-centroid voiced-tail dropouts (prevents +40 dB 3.2 kHz unvoiced blast in quiet /o/ tails!)
  for (let i = 1; i + 1 < nRows; i++) {
    if (
      rows[i].f0 === 0 &&
      rows[i].driveDb > -80 &&
      rows[i].driveDb < -43 &&
      rows[i - 1].f0 > 0 &&
      rows[i + 1].f0 > 0 &&
      unvCent1_85k[i] < 2400
    ) {
      const a = rows[i - 1], b = rows[i + 1];
      rows[i].f0 = 0.5 * (a.f0 + b.f0);
      rows[i].f1 = 0.5 * (a.f1 + b.f1);
      rows[i].f2 = 0.5 * (a.f2 + b.f2);
      rows[i].f3 = 0.5 * (a.f3 + b.f3);
      rows[i].nasal = 0.5 * ((a.nasal ?? 0) + (b.nasal ?? 0));
      rows[i].constr = 0.5 * ((a.constr ?? 0) + (b.constr ?? 0));
      rows[i].place = 0.5 * ((a.place ?? 0.5) + (b.place ?? 0.5));
    }
  }

  // 3-frame median despike on oral voiced F2 (stops 1-frame 3000->1550 Hz collapses in /u, i/)
  const f2Orig = rows.map((r) => r.f2 || 0);
  for (let i = 1; i + 1 < nRows; i++) {
    if (
      rows[i - 1].f0 > 0 && rows[i].f0 > 0 && rows[i + 1].f0 > 0 &&
      (rows[i - 1].nasal || 0) < 0.25 && (rows[i].nasal || 0) < 0.25 && (rows[i + 1].nasal || 0) < 0.25 &&
      (rows[i - 1].constr || 0) < 0.35 && (rows[i].constr || 0) < 0.35 && (rows[i + 1].constr || 0) < 0.35
    ) {
      const a = f2Orig[i - 1], b = f2Orig[i], c = f2Orig[i + 1];
      rows[i].f2 = a + b + c - Math.min(a, b, c) - Math.max(a, b, c);
    }
  }

  // F12 Step 5: 6-case F10 4-bit unvoiced manner & extended-range place classification per unvoiced run
  const medSlice = (arr, a, b) => {
    const tmp = [];
    for (let k = a; k < b; k++) tmp.push(arr[k]);
    tmp.sort((x, y) => x - y);
    return tmp[tmp.length >> 1] || 3200;
  };
  for (let a = 0, b; a < nRows; a = b) {
    if (!(rows[a].f0 === 0 && rows[a].driveDb > -80)) { b = a + 1; continue; }
    b = a + 1;
    while (b < nRows && rows[b].f0 === 0 && rows[b].driveDb > -80) b++;
    const uLen = b - a;
    const prevRms = a > 0 ? rows[a - 1].driveDb : -96;
    const onsetJump = rows[a].driveDb - prevRms;
    let runPeakRms = -96;
    for (let k = a; k < b; k++) if (rows[k].driveDb > runPeakRms) runPeakRms = rows[k].driveDb;
    const runCent = medSlice(unvCent1_12k, a, b);
    const precededBySil = a === 0 || rows[a - 1].driveDb <= -80;

    if ((precededBySil || onsetJump >= 10.0) && (runCent < 3750.0 || (uLen <= 4 && runCent < 4400.0))) {
      // Case 1: Plosive stop burst (+ VOT: consistent burst-peak place across short <=4-frame runs!)
      const burstCent = medSlice(unvCent1_85k, a, Math.min(b, a + 2));
      const burstPlace = clamp((burstCent - 1050.0) / 3800.0, 0.12, 0.72);
      for (let k = a; k < b; k++) {
        const isBurst = k < a + 2 && rows[k].driveDb >= runPeakRms - 7.0;
        rows[k].constr = isBurst ? 1.0 : 6 / 15;
        rows[k].place = uLen <= 4 ? burstPlace : clamp((unvCent1_85k[k] - 1050.0) / 3800.0, 0.10, 0.74);
      }
    } else if ((precededBySil || onsetJump >= 10.0) && runCent >= 4400.0 && uLen >= 3) {
      // Case 2: Affricate (/ch, ts/)
      for (let k = a; k < b; k++) {
        rows[k].constr = 12 / 15;
        rows[k].place = clamp((unvCent1_12k[k] - 2400.0) / 4800.0, 0.80, 0.96);
      }
    } else if (runCent >= 3550.0 && uLen >= 3) {
      // Case 3: Sibilant fricative (/sh/ ~3.8-4.5k -> 0.80-0.84, /s/ ~6.5-7.5k -> 0.92-0.96)
      for (let k = a; k < b; k++) {
        rows[k].constr = 9 / 15;
        rows[k].place = clamp(0.80 + (unvCent1_12k[k] - 3600.0) / 24000.0, 0.80, 0.96);
      }
    } else if (uLen <= 2 && !precededBySil && a > 0 && rows[a - 1].f0 > 0 && b < nRows && rows[b].f0 > 0 && runCent >= 2600.0) {
      // Case 4: Brief intervocalic voiceless tap /r1/ -> aspirate/soft alveolar tap (never velar /k/ blast!)
      for (let k = a; k < b; k++) {
        rows[k].constr = 6 / 15;
        rows[k].place = 0.70;
      }
    } else if (
      (runPeakRms < -52.0 && runCent < 2000.0) ||
      (!precededBySil && a > 0 && rows[a - 1].f0 > 0 && runPeakRms < -44.0 && runCent < 2300.0)
    ) {
      // Case 5: Soft closure / residual breath exhale
      for (let k = a; k < b; k++) {
        rows[k].constr = 2 / 15;
        rows[k].place = clamp((unvCent1_85k[k] - 1000.0) / 4000.0, 0.08, 0.60);
      }
    } else {
      // Case 6: Glottal / palatal aspirate (/h/, breathy offset)
      for (let k = a; k < b; k++) {
        rows[k].constr = 6 / 15;
        rows[k].place = clamp((unvCent1_85k[k] - 1050.0) / 4200.0, 0.14, 0.74);
      }
    }
  }

  // 3-frame median despike + 1-pass [0.25, 0.50, 0.25] smooth on voiced F0 + anticipatory peak-vowel F2/F3 copy
  const f0Orig = rows.map((r) => r.f0 || 0);
  for (let i = 1; i + 1 < nRows; i++) {
    if (f0Orig[i - 1] > 0 && f0Orig[i] > 0 && f0Orig[i + 1] > 0) {
      const a = f0Orig[i - 1], b = f0Orig[i], c = f0Orig[i + 1];
      rows[i].f0 = a + b + c - Math.min(a, b, c) - Math.max(a, b, c);
    }
  }
  const f0Med = rows.map((r) => r.f0 || 0);
  for (let i = 1; i + 1 < nRows; i++) {
    if (f0Med[i - 1] > 0 && f0Med[i] > 0 && f0Med[i + 1] > 0) {
      rows[i].f0 = 0.25 * f0Med[i - 1] + 0.50 * f0Med[i] + 0.25 * f0Med[i + 1];
    }
  }
  for (let i = 0; i < nRows; i++) {
    if (rows[i].f0 === 0 && rows[i].driveDb > -80) {
      let firstV = -1;
      for (let k = 1; k <= 10 && i + k < nRows; k++) {
        if (rows[i + k].f0 > 0) { firstV = i + k; break; }
      }
      if (firstV >= 0) {
        let bestV = firstV;
        for (let k = firstV; k < Math.min(nRows, firstV + 3) && rows[k].f0 > 0; k++) {
          if (rows[k].driveDb > rows[bestV].driveDb) bestV = k;
        }
        rows[i].f2 = rows[bestV].f2;
        rows[i].f3 = rows[bestV].f3;
      }
    }
  }

  return buildDm02Bytes(rows, sr, hop);
}
