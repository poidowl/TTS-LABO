/**
 * neon/dm01/dm01_codec.mjs
 *
 * DM01 v4 — Stripped Physiological Sieve Voice Format (16 B / 10 ms = 12.8 kbps @ 48 kHz).
 *
 * Core Philosophy ("Not a box to put things in — a sieve that strips away everything non-demon"):
 *   1) Stripped 16 B / 10 ms Physiological Representation (ZERO raw spectral bands, ZERO independent residual dB):
 *      - bytes 0..1 : f0Q (uint16, 0.05 Hz, strictly folded into `demon`'s [215..430 Hz] vocal folds)
 *      - byte  2    : driveQ (uint8, single vocal/airflow energy drive; voiced residual level is NEVER free!)
 *      - byte  3    : flags (bit 0: voiced, bit 1: unvoiced, bit 2: breathy/tail hint)
 *      - bytes 4..15: z[0..11] (12 signed int8 PCA coordinates on `demon`'s 69-D physiological vocal-tract
 *                     manifold for voiced frames, or 6 PCA coordinates on her 28-D consonant manifold for unvoiced).
 *      Any raw spectrum passed into `buildDm01Bytes` is immediately projected onto `demon`'s curved manifold —
 *      out-of-manifold tilt, buzzing, and unnatural bands physically CANNOT enter the format.
 *
 *   2) 2D Spectrogram Physiological Dynamics (Destroys "visual synthesis tells" inside the decoder):
 *      - Law 1 (No Tofu Blocks): Detects static/boxy loudness segments (`|dDrive|/10ms < 1.1 dB`) and
 *        sculpts organic subglottal breathing arcs, soft 25-40 ms glottal onsets, syllable peaks/valleys,
 *        and crisp post-closure micro-aspiration bursts (15-20 ms vertical stroke after >40 ms pauses).
 *      - Law 2 (No Horizontal Ruler F0): Detects flat/mechanical pitch (`|dF0|/10ms < 0.22 st`) and
 *        applies `demon`'s laryngeal dynamics: post-consonant pitch overshoot decay, subglottal-pressure
 *        F0 coupling, syllable-level glides, and her signature relaxed double-wave breathy tail dissolve.
 *      - Law 3 (No Flat Purple Air Tofu): Detects flat 9-15 kHz residual clouds (`airRange < 24 dB`) and
 *        enforces `demon`'s aerodynamic turbulence physics: air blooms at onsets, fast articulatory motion
 *        (`|dz/dt|`), front/breathy vowels, and release tails, while sinking -14..-22 dB deep into silence
 *        during steady closed-glottis vowel bellies & rounded/nasal sounds, plus subtle 2D air-flutter.
 *      - Law 4 (No Vertical Knife Cuts): Bridges brief inter-voiced gaps (10-30 ms) with continuous low-band
 *        vocal-fold vibration (melting `めが` into one unbroken golden ribbon) and injects organic tongue/jaw
 *        coarticulation drift (`SpecFlux ~ 4.5-5.5 dB/10ms`) into static synthetic vowels.
 *      - Expressive REAL demon WTW already exhibits natural living 2D motion (`|dF0|~0.29 st`, `|dDrive|~1.5 dB`,
 *        `airRange~31 dB`), so the rescue laws automatically fade to ~0% interference -> studio-grade WTW!
 *
 * Zero neural weights. Zero recorded audio. Zero external dependencies.
 */

import {
  DM01_NH,
  DM01_NR,
  DM01_H_CENTERS,
  DM01_R_CENTERS,
  DEMON_GLOTTAL_PHASE,
  DEMON_V_MU,
  DEMON_V_LO,
  DEMON_V_HI,
  DEMON_V_SIGMAS,
  DEMON_V_BASIS,
  DEMON_U_MU,
  DEMON_U_LO,
  DEMON_U_HI,
  DEMON_U_SIGMAS,
  DEMON_U_BASIS,
  DEMON_VOWEL_ATLAS,
  DEMON_CONS_ATLAS,
} from "./demon_manifold_pca.mjs";

export const DM01_MAGIC = "DM01";
export const DM01_VERSION = 4;
export const DM01_SR = 48000;
export const DM01_HOP = 480; // 10 ms
export const DM01_WIN = 960; // 20 ms (50% Hann OLA)
export const DM01_HEADER_BYTES = 16;
export const DM01_ROW_BYTES = 16; // Stripped 16 B / 10 ms = 12.8 kbps @ 48 kHz!
export const DM01_KV = 12; // 12 voiced manifold coordinates
export const DM01_KU = 6;  // 6 unvoiced consonant coordinates
const Z_SIGMA_MAX = 3.1;

export const DM01_F0_MIN = 215.0;
export const DM01_F0_MAX = 430.0;
export { DM01_NH, DM01_NR, DM01_H_CENTERS, DM01_R_CENTERS };

const TWO_PI = 2 * Math.PI;
const LOG_HMIN = Math.log(150);
const LOG_HSPAN = Math.log(12000 / 150);
const LOG_RMIN = Math.log(150);
const LOG_RSPAN = Math.log(15200 / 150);
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const mix = (a, b, u) => a + (b - a) * u;
const dbToLin = (db) => Math.pow(10, db / 20);
const wrapPi = (a) => ((a + Math.PI) % TWO_PI + TWO_PI) % TWO_PI - Math.PI;

function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Fast radix-2 FFT / IFFT (N = 1024) + exact Hann window constants
const FFT_N = 1024;
const FFT_REV = new Uint32Array(FFT_N);
const FFT_COS = new Float64Array(FFT_N / 2);
const FFT_SIN = new Float64Array(FFT_N / 2);
const HANN_960 = new Float64Array(DM01_WIN);
const T_CENTER = new Float64Array(DM01_WIN);
let W1 = 0;
let W2 = 0;
for (let i = 0; i < FFT_N; i++) {
  let r = 0, v = i;
  for (let b = 0; b < 10; b++) { r = (r << 1) | (v & 1); v >>= 1; }
  FFT_REV[i] = r;
}
for (let i = 0; i < FFT_N / 2; i++) {
  FFT_COS[i] = Math.cos((TWO_PI * i) / FFT_N);
  FFT_SIN[i] = Math.sin((TWO_PI * i) / FFT_N);
}
for (let i = 0; i < DM01_WIN; i++) {
  HANN_960[i] = 0.5 - 0.5 * Math.cos((TWO_PI * i) / DM01_WIN);
  T_CENTER[i] = (i - (DM01_WIN >> 1)) / DM01_SR;
  W1 += HANN_960[i];
  W2 += HANN_960[i] * HANN_960[i];
}

const H_EDGES = [120];
for (let i = 0; i < DM01_NH - 1; i++) H_EDGES.push(Math.sqrt(DM01_H_CENTERS[i] * DM01_H_CENTERS[i + 1]));
H_EDGES.push(13200);

const R_EDGES = [120];
for (let i = 0; i < DM01_NR - 1; i++) R_EDGES.push(Math.sqrt(DM01_R_CENTERS[i] * DM01_R_CENTERS[i + 1]));
R_EDGES.push(15600);

// Exact Parseval IFFT scale factor for 50% Hann OLA: sqrt(4/3 * N) = 36.950417
const PARSEVAL_OLA_SCALE = Math.sqrt((4 / 3) * FFT_N);

function fftInPlace(re, im, inverse = false) {
  const N = FFT_N;
  for (let i = 0; i < N; i++) {
    const j = FFT_REV[i];
    if (j > i) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  const sign = inverse ? 1 : -1;
  for (let size = 2; size <= N; size <<= 1) {
    const half = size >> 1;
    const step = N / size;
    for (let i = 0; i < N; i += size) {
      for (let j = 0; j < half; j++) {
        const idx = j * step;
        const wr = FFT_COS[idx];
        const wi = sign * FFT_SIN[idx];
        const a = i + j, c = a + half;
        const tr = wr * re[c] - wi * im[c];
        const ti = wr * im[c] + wi * re[c];
        re[c] = re[a] - tr; im[c] = im[a] - ti;
        re[a] += tr; im[a] += ti;
      }
    }
  }
  if (inverse) {
    const inv = 1 / N;
    for (let i = 0; i < N; i++) { re[i] *= inv; im[i] *= inv; }
  }
}

/**
 * Fold any arbitrary input F0 into `demon`'s physiological high-teen voice range [215..430 Hz].
 */
export function clampDemonF0(f0Hz) {
  if (!Number.isFinite(f0Hz) || f0Hz <= 0) return 0;
  let f = f0Hz;
  while (f < DM01_F0_MIN) f *= 2;
  while (f > DM01_F0_MAX) f *= 0.5;
  return clamp(f, DM01_F0_MIN, DM01_F0_MAX);
}

function evalHarm40(arr, freqHz) {
  const pos = clamp(((Math.log(Math.max(150, freqHz)) - LOG_HMIN) / LOG_HSPAN) * (DM01_NH - 1), 0, DM01_NH - 1);
  const i0 = Math.floor(pos);
  const i1 = Math.min(DM01_NH - 1, i0 + 1);
  const frac = pos - i0;
  const v0 = arr[i0];
  const v1 = arr[i1];
  if (freqHz > 4200 || Math.abs(v1 - v0) < 3.0) return v0 * (1 - frac) + v1 * frac;
  const lin = (1 - frac) * dbToLin(v0) + frac * dbToLin(v1);
  return 20 * Math.log10(lin + 1e-9);
}

function evalRes28(arr, freqHz) {
  const pos = clamp(((Math.log(Math.max(150, freqHz)) - LOG_RMIN) / LOG_RSPAN) * (DM01_NR - 1), 0, DM01_NR - 1);
  const i0 = Math.floor(pos);
  const i1 = Math.min(DM01_NR - 1, i0 + 1);
  const frac = pos - i0;
  return arr[i0] * (1 - frac) + arr[i1] * frac;
}

/**
 * Project a 69-D voiced vector (or 40-band harmOnly vector from a clumsy resolver) into 12 normalized
 * manifold coordinates `z[0..11]` in [-1..+1] (scaled by `Z_SIGMA_MAX * sigma_k`).
 * Strips away broken tilts and out-of-manifold artifacts at the format boundary!
 */
export function projectToVoicedZ12(harmEnv40, resEnv28 = null, hnrDiffDb = null) {
  const z = new Float32Array(DM01_KV);
  if (!harmEnv40) return z;

  const harmOnly = !resEnv28;
  const vec69 = new Float32Array(69);
  for (let b = 0; b < DM01_NH; b++) vec69[b] = harmEnv40[b];

  if (harmOnly) {
    // Strip clumsy global tilt & muddy 500-1300 Hz chestiness from harmOnly resolvers
    // while anchoring onto demon's crystal-pure H1 (+2.7 dB) and sparkling 2.2-6.2 kHz clarity!
    const studioRef = (b) => {
      const fc = DM01_H_CENTERS[b];
      if (fc < 420) return 2.6; // Pure flute H1 plateau
      // Keep 550-1350 Hz light & un-chesty, lift 2.2-6.2 kHz to crisp high-teen sparkle (no -13.5 dB underwater mud!)
      const chestTrim = -2.8 * Math.exp(-0.5 * ((fc - 820) / 300) ** 2);
      const sparkle = 7.2 * clamp((fc - 1900) / 1200, 0, 1) * clamp((6500 - fc) / 700, 0, 1);
      return DEMON_V_MU[b] + chestTrim + sparkle;
    };
    let inMid = 0, muMid = 0, inHi = 0, muHi = 0;
    for (let b = 12; b <= 23; b++) { inMid += vec69[b]; muMid += studioRef(b); }
    for (let b = 24; b <= 33; b++) { inHi += vec69[b]; muHi += studioRef(b); }
    const midErr = (inMid - muMid) / 12;
    const hiErr = (inHi - muHi) / 10;
    for (let b = 0; b < DM01_NH; b++) {
      const fc = DM01_H_CENTERS[b];
      if (fc < 420) {
        vec69[b] = 2.6;
        continue;
      }
      let tiltCorr = 0;
      if (fc < 2100) tiltCorr = -midErr * clamp((fc - 420) / 1400, 0, 1);
      else tiltCorr = -mix(midErr, hiErr, clamp((fc - 2100) / 1600, 0, 1));
      const hiAnchor = clamp((fc - 3200) / 2200, 0, 1);
      vec69[b] = clamp(mix(vec69[b] + tiltCorr, studioRef(b), hiAnchor * 0.72), DEMON_V_LO[b], DEMON_V_HI[b]);
    }
    // Project 40 harmonic coords -> 12 manifold coordinates (wide enough for crisp a/i/u/e/o articulation!)
    for (let k = 0; k < DM01_KV; k++) {
      const basis = DEMON_V_BASIS[k];
      let num = 0, den = 0;
      for (let i = 0; i < DM01_NH; i++) {
        num += (vec69[i] - DEMON_V_MU[i]) * basis[i];
        den += basis[i] * basis[i];
      }
      const c = num / Math.max(den, 0.25);
      z[k] = clamp(c / (Z_SIGMA_MAX * DEMON_V_SIGMAS[k]), -0.82, 0.82);
    }
    return z;
  }

  // Ensure cliff-free <420 Hz plateau even if caller passed legacy low-band floors
  let h1Peak = vec69[6];
  for (let b = 4; b <= 9; b++) if (vec69[b] > h1Peak) h1Peak = vec69[b];
  if (h1Peak < -10) h1Peak = 2.5;
  for (let b = 0; b < 8; b++) {
    if (vec69[b] < h1Peak - 12) vec69[b] = h1Peak;
  }

  for (let b = 0; b < DM01_NR; b++) vec69[DM01_NH + b] = resEnv28[b];
  vec69[68] = clamp(hnrDiffDb ?? DEMON_V_MU[68], DEMON_V_LO[68], DEMON_V_HI[68]);

  // Measure orthogonal distance over vocal tract (>=369 Hz) + residual to sieve ONLY true alien buzzers!
  const rawC = new Float64Array(DM01_KV);
  const recon = new Float32Array(DEMON_V_MU);
  for (let k = 0; k < DM01_KV; k++) {
    const basis = DEMON_V_BASIS[k];
    let c = 0;
    for (let i = 0; i < 69; i++) c += (vec69[i] - DEMON_V_MU[i]) * basis[i];
    rawC[k] = c;
    const lim = Z_SIGMA_MAX * DEMON_V_SIGMAS[k];
    const cc = clamp(c, -lim, lim);
    for (let i = 0; i < 69; i++) recon[i] += cc * basis[i];
  }
  let sq = 0;
  for (let i = 8; i < 69; i++) { const e = vec69[i] - recon[i]; sq += e * e; }
  const orthoDistDb = Math.sqrt(sq / 61);
  // REAL demon & clean TTS: orthoDist ~2.5..5.8 dB (alienAmt = 0); harsh sawtooth buzzers: >6.2 dB -> sieved to core!
  const alienAmt = clamp((orthoDistDb - 6.2) / 2.2, 0, 1);
  if (alienAmt > 0.05) {
    for (let i = 0; i < DM01_NH; i++) vec69[i] = mix(vec69[i], DEMON_V_MU[i], alienAmt * 0.82);
    for (let i = DM01_NH; i < 68; i++) vec69[i] = mix(vec69[i], DEMON_V_MU[i], alienAmt * 0.94);
    vec69[68] = mix(vec69[68], -18.0, alienAmt * 0.96);
    for (let k = 0; k < DM01_KV; k++) {
      const basis = DEMON_V_BASIS[k];
      let c = 0;
      for (let i = 0; i < 69; i++) c += (vec69[i] - DEMON_V_MU[i]) * basis[i];
      rawC[k] = c;
    }
  }
  const maxNorm = mix(1.0, 0.42, alienAmt);
  for (let k = 0; k < DM01_KV; k++) {
    z[k] = clamp(rawC[k] / (Z_SIGMA_MAX * DEMON_V_SIGMAS[k]), -maxNorm, maxNorm);
  }
  return z;
}

/**
 * Project a 28-D unvoiced consonant PSD into 6 normalized coordinates `u[0..5]` in [-1..+1].
 */
export function projectToUnvoicedU6(resEnv28) {
  const u = new Float32Array(DM01_KU);
  if (!resEnv28) return u;
  for (let k = 0; k < DM01_KU; k++) {
    const basis = DEMON_U_BASIS[k];
    let c = 0;
    for (let i = 0; i < DM01_NR; i++) c += (resEnv28[i] - DEMON_U_MU[i]) * basis[i];
    u[k] = clamp(c / (Z_SIGMA_MAX * DEMON_U_SIGMAS[k]), -1, 1);
  }
  return u;
}

// Precompute canonical vowel & consonant manifold coordinates for ultra-clean gesture writing!
export const DEMON_VOWEL_Z12 = Object.freeze(
  Object.fromEntries(
    Object.entries(DEMON_VOWEL_ATLAS).map(([k, v]) => [
      k,
      Object.freeze(Array.from(projectToVoicedZ12(v.slice(0, DM01_NH), v.slice(DM01_NH, DM01_NH + DM01_NR), v[68]))),
    ])
  )
);

export const DEMON_CONS_U6 = Object.freeze(
  Object.fromEntries(
    Object.entries(DEMON_CONS_ATLAS).map(([k, v]) => [
      k,
      Object.freeze(Array.from(projectToUnvoicedU6(v))),
    ])
  )
);

// Reconstruct 69-D studio HNM (harmEnv40, resEnv28, hnrDiffDb) strictly from 12 voiced manifold coords!
function reconstructVoiced69(z12) {
  const vec = new Float32Array(DEMON_V_MU);
  for (let k = 0; k < DM01_KV; k++) {
    const c = clamp(z12[k], -1, 1) * Z_SIGMA_MAX * DEMON_V_SIGMAS[k];
    const basis = DEMON_V_BASIS[k];
    for (let i = 0; i < 69; i++) vec[i] += c * basis[i];
  }
  const harmEnv40 = new Float32Array(DM01_NH);
  const resEnv28 = new Float32Array(DM01_NR);
  for (let i = 0; i < DM01_NH; i++) harmEnv40[i] = clamp(vec[i], DEMON_V_LO[i], DEMON_V_HI[i]);
  for (let i = 0; i < DM01_NR; i++) resEnv28[i] = clamp(vec[DM01_NH + i], DEMON_V_LO[DM01_NH + i], DEMON_V_HI[DM01_NH + i]);
  const hnrDiffDb = clamp(vec[68], DEMON_V_LO[68], DEMON_V_HI[68]);
  return { harmEnv40, resEnv28, hnrDiffDb };
}

// Reconstruct 28-D unvoiced consonant PSD strictly from 6 consonant manifold coords!
function reconstructUnvoiced28(u6) {
  const resEnv28 = new Float32Array(DEMON_U_MU);
  for (let k = 0; k < DM01_KU; k++) {
    const c = clamp(u6[k], -1, 1) * Z_SIGMA_MAX * DEMON_U_SIGMAS[k];
    const basis = DEMON_U_BASIS[k];
    for (let i = 0; i < DM01_NR; i++) resEnv28[i] += c * basis[i];
  }
  for (let i = 0; i < DM01_NR; i++) resEnv28[i] = clamp(resEnv28[i], DEMON_U_LO[i], DEMON_U_HI[i]);
  return resEnv28;
}

/**
 * Pack DM01 v4 stripped physiological rows into a `16 B / 10 ms` binary Buffer (12.8 kbps!).
 *
 * Accepts ANY of:
 *   - Native coordinates: `{ f0, driveDb, z12 }` (voiced) or `{ f0: 0, driveDb, u6 }` (unvoiced)
 *   - Symbolic shorthand: `{ f0, driveDb, vowel: "a"|"i"|"u"|"e"|"o"|"N" }` or `{ cons: "k_front"|"k_round"|"s"|"sh"|"t"|"h", driveDb }`
 *   - Legacy/clumsy spectra: `{ f0, harmRmsDb/rmsDb, harmEnv40, resEnv28?, resRmsDb? }` -> immediately sieved onto `z12`!
 */
export function buildDm01Bytes(rows, sr = DM01_SR, hop = DM01_HOP) {
  const n = rows.length;
  const buf = Buffer.alloc(DM01_HEADER_BYTES + n * DM01_ROW_BYTES);
  buf.write(DM01_MAGIC, 0, 4, "ascii");
  buf.writeUInt16LE(DM01_VERSION, 4);
  buf.writeUInt32LE(sr >>> 0, 6);
  buf.writeUInt16LE(hop >>> 0, 10);
  buf.writeUInt32LE(n >>> 0, 12);

  for (let i = 0; i < n; i++) {
    const r = rows[i] || {};
    const off = DM01_HEADER_BYTES + i * DM01_ROW_BYTES;

    const rawDrive = r.driveDb ?? (r.f0 > 0 ? (r.harmRmsDb ?? r.rmsDb ?? -96) : (r.resRmsDb ?? r.rmsDb ?? -96));
    const isVoiced = (r.f0 ?? 0) > 0 && rawDrive > -78;
    const isUnvoiced = !isVoiced && rawDrive > -84;

    const f0Q = isVoiced ? clamp(Math.round(clampDemonF0(r.f0) * 20), 1, 65535) : 0;
    const driveQ = rawDrive <= -84 ? 0 : clamp(Math.round(((rawDrive + 84) / 84) * 254) + 1, 1, 255);

    buf.writeUInt16LE(f0Q, off);
    buf[off + 2] = driveQ;

    let flags = (isVoiced ? 1 : 0) | (isUnvoiced ? 2 : 0);
    if (r.breathy) flags |= 4;
    if (r.flags !== undefined) flags = (flags & 3) | (r.flags & ~3);
    buf[off + 3] = flags & 0xff;

    if (isVoiced) {
      let z12;
      if (r.z12) {
        z12 = r.z12;
      } else if (r.vowel && DEMON_VOWEL_Z12[r.vowel]) {
        z12 = DEMON_VOWEL_Z12[r.vowel];
      } else if (r.harmEnv40) {
        const hnrDiff = (r.resEnv28 && r.resRmsDb !== undefined && r.resRmsDb > -82)
          ? (r.resRmsDb - rawDrive)
          : null;
        z12 = projectToVoicedZ12(r.harmEnv40, r.resEnv28 || null, hnrDiff);
      } else {
        z12 = new Float32Array(DM01_KV);
      }
      for (let k = 0; k < DM01_KV; k++) {
        buf.writeInt8(clamp(Math.round((z12[k] || 0) * 127), -127, 127), off + 4 + k);
      }
    } else if (isUnvoiced) {
      let u6;
      if (r.u6) {
        u6 = r.u6;
      } else if (r.cons && DEMON_CONS_U6[r.cons]) {
        u6 = DEMON_CONS_U6[r.cons];
      } else if (r.resEnv28) {
        u6 = projectToUnvoicedU6(r.resEnv28);
      } else {
        u6 = new Float32Array(DM01_KU);
      }
      for (let k = 0; k < DM01_KU; k++) {
        buf.writeInt8(clamp(Math.round((u6[k] || 0) * 127), -127, 127), off + 4 + k);
      }
      for (let k = DM01_KU; k < DM01_KV; k++) buf.writeInt8(0, off + 4 + k);
    }
  }
  return buf;
}

/**
 * Parse a DM01 v4 `16 B / 10 ms` binary Buffer into decoded physiological manifold rows.
 */
export function parseDm01Bytes(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  if (b.length < DM01_HEADER_BYTES || b.toString("ascii", 0, 4) !== DM01_MAGIC) {
    throw new Error("DM01: invalid magic header");
  }
  const version = b.readUInt16LE(4);
  const sr = b.readUInt32LE(6);
  const hop = b.readUInt16LE(10);
  const count = b.readUInt32LE(12);
  if (b.length < DM01_HEADER_BYTES + count * DM01_ROW_BYTES) {
    throw new Error("DM01: truncated payload");
  }

  const rows = new Array(count);
  for (let i = 0; i < count; i++) {
    const off = DM01_HEADER_BYTES + i * DM01_ROW_BYTES;
    const rawF0 = b.readUInt16LE(off) * 0.05;
    const driveQ = b[off + 2];
    const flags = b[off + 3];
    const driveDb = driveQ === 0 ? -96 : -84 + ((driveQ - 1) / 254) * 84;
    const voiced = rawF0 > 0 && driveQ > 0 && driveDb > -78;
    const unvoiced = !voiced && driveQ > 0;

    const z12 = new Float32Array(DM01_KV);
    for (let k = 0; k < DM01_KV; k++) z12[k] = b.readInt8(off + 4 + k) / 127;

    let harmEnv40 = null;
    let resEnv28 = null;
    let hnrDiffDb = DEMON_V_MU[68];
    if (voiced) {
      const rec = reconstructVoiced69(z12);
      harmEnv40 = rec.harmEnv40;
      resEnv28 = rec.resEnv28;
      hnrDiffDb = rec.hnrDiffDb;
    } else if (unvoiced) {
      resEnv28 = reconstructUnvoiced28(z12);
    }

    rows[i] = {
      f0: voiced ? clampDemonF0(rawF0) : 0,
      driveDb,
      harmRmsDb: voiced ? driveDb : -96,
      resRmsDb: voiced ? clamp(driveDb + hnrDiffDb, -84, -22) : (unvoiced ? driveDb : -96),
      hnrDiffDb,
      z12,
      harmEnv40,
      resEnv28,
      flags,
    };
  }
  return { version, sr, hop, rows };
}

function medianArr(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[s.length >> 1];
}

function pctArr(arr, q) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * q))];
}

/**
 * Decode a `16 B / 10 ms` DM01 v4 binary into 48 kHz Float32 PCM through `demon`'s
 * 2D Spectrogram Physiological Dynamics Engine!
 *
 * Automatically sieves out synthetic visual tells (tofu blocks, flat purple air bands,
 * ruler-straight F0 lines, vertical knife cuts) while remaining transparent on living WTW input!
 */
export function decodeDm01(buf, options = {}) {
  const { sr, hop, rows } = parseDm01Bytes(buf);
  const nRows = rows.length;
  const totalSamples = nRows * hop;
  const out = new Float32Array(totalSamples);
  const rng = makeRng(options.seed ?? 20260419);

  // Working per-frame physiological state (mutable copy for 2D physiological sieving!)
  const fVoiced = new Uint8Array(nRows);
  const fUnvoiced = new Uint8Array(nRows);
  const fF0 = new Float64Array(nRows);
  const fDrive = new Float64Array(nRows);
  const fZ = Array.from({ length: nRows }, (_, i) => Float32Array.from(rows[i].z12));
  const fExtraAirDb = new Float64Array(nRows); // Dynamic 9-15 kHz aerodynamic cloud modulation!
  const fSoftBridge = new Uint8Array(nRows);   // Flag for bridged inter-voiced low-band continuity

  for (let i = 0; i < nRows; i++) {
    const r = rows[i];
    fVoiced[i] = r.f0 > 0 ? 1 : 0;
    fUnvoiced[i] = r.f0 === 0 && r.driveDb > -82 ? 1 : 0;
    fF0[i] = r.f0;
    fDrive[i] = r.driveDb;
  }

  // -------------------------------------------------------------------------
  // Pass 1: Measure Global 2D "Liveness" vs "Synthetic Tofu / Chaos" Signature
  //   - REAL demon WTW: driveRange ~16 dB, f0Std ~1.6 st, airRange ~31 dB -> 0% intervention!
  //   - Expressive TTS: driveRange ~15-22 dB, f0Std ~1.5-2.3 st -> 0% tofu/ruler overwrite!
  //   - Flat Heppoko / Buzzer: driveRange < 6 dB AND medDDrive < 0.5 dB, f0Std < 0.7 st -> 100% rescue!
  //   - Chaos random bytes: medDz > 0.42 -> smoothed into silky demon core!
  // -------------------------------------------------------------------------
  const df0List = [];
  const dDriveList = [];
  const dzList = [];
  const airList = [];
  const f0StList = [];
  const driveList = [];
  const voicedF0List = [];
  let maxDriveDb = -96;

  for (let i = 0; i < nRows; i++) {
    if (fVoiced[i]) {
      if (fDrive[i] > maxDriveDb) maxDriveDb = fDrive[i];
      driveList.push(fDrive[i]);
      voicedF0List.push(fF0[i]);
      f0StList.push(12 * Math.log2(fF0[i] / 285));
      const r = rows[i];
      const a9 = r.resRmsDb + (r.resEnv28[23] + r.resEnv28[24] + r.resEnv28[25] + r.resEnv28[26]) / 4;
      airList.push(a9);
      if (i > 0 && fVoiced[i - 1]) {
        df0List.push(Math.abs(12 * Math.log2(fF0[i] / fF0[i - 1])));
        dDriveList.push(Math.abs(fDrive[i] - fDrive[i - 1]));
        let dz = 0;
        for (let k = 0; k < 6; k++) dz += Math.abs(fZ[i][k] - fZ[i - 1][k]);
        dzList.push(dz / 6);
      }
    }
  }

  const medDf0 = medianArr(df0List);
  const medDDrive = medianArr(dDriveList);
  const medDz = medianArr(dzList);
  const medF0Hz = medianArr(voicedF0List) || 288;
  const driveSpread = pctArr(driveList, 0.85) - pctArr(driveList, 0.15);
  const f0SpreadSt = pctArr(f0StList, 0.85) - pctArr(f0StList, 0.15);
  const airRange = pctArr(airList, 0.9) - pctArr(airList, 0.1);

  // Chaos detector: random garbage bytes jump wildly every 10 ms (`medDz > 0.38`)
  const chaosAmt = clamp((medDz - 0.36) / 0.25, 0, 1);
  // True Tofu / Ruler detectors: robust p85-p15 spread ignores single edge glitches (e.g. 110 Hz buzzer fade)
  // while leaving expressive TTS (driveSpread > 9 dB, f0SpreadSt > 2.2 st) 100% un-blurred!
  const tofuAmt = chaosAmt > 0.4 ? 0
    : clamp((0.95 - medDDrive) / 0.55, 0, 1) * clamp((9.5 - driveSpread) / 5.5, 0, 1);
  const rulerAmt = chaosAmt > 0.4 ? 0
    : clamp((0.20 - medDf0) / 0.12, 0, 1) * clamp((2.2 - f0SpreadSt) / 1.4, 0, 1);
  const flatAirAmt = chaosAmt > 0.4 ? 0 : clamp((22.0 - airRange) / 13.0, 0, 1);
  const staticTractAmt = chaosAmt > 0.4 ? 0
    : clamp((0.10 - medDz) / 0.07, 0, 1) * Math.max(tofuAmt, rulerAmt);

  // Pull chaos / blaring buzzer into silky studio demon core (smooth trajectories + studio headroom!)
  if (chaosAmt > 0.05) {
    const aSmooth = mix(0.92, 0.16, chaosAmt);
    for (let i = 1; i < nRows; i++) {
      if (fVoiced[i] && fVoiced[i - 1]) {
        fF0[i] = clampDemonF0(fF0[i - 1] + (fF0[i] - fF0[i - 1]) * aSmooth);
        fDrive[i] = fDrive[i - 1] + (fDrive[i] - fDrive[i - 1]) * aSmooth;
        for (let k = 0; k < DM01_KV; k++) {
          fZ[i][k] = fZ[i - 1][k] + (fZ[i][k] - fZ[i - 1][k]) * aSmooth;
        }
      }
    }
    for (let i = 0; i < nRows; i++) {
      if (fVoiced[i]) {
        // Keep chaotic pitch inside demon's sweet buoyant 275-335 Hz core (never grumpy low!)
        fF0[i] = clampDemonF0(mix(fF0[i], clamp(fF0[i], 272, 340), chaosAmt * 0.85));
        fDrive[i] = mix(fDrive[i], clamp(fDrive[i], -37, -29.0), chaosAmt * 0.92);
        for (let k = 0; k < DM01_KV; k++) fZ[i][k] *= mix(1.0, 0.42, chaosAmt);
      } else if (fUnvoiced[i]) {
        fDrive[i] = mix(fDrive[i], clamp(fDrive[i], -52, -43), chaosAmt * 0.92);
      }
    }
  }

  // Pull excessively loud blaring buzzer (> -22 dB peak with flat drive) gently into studio headroom
  if (maxDriveDb > -21.5 && tofuAmt > 0.35) {
    const shiftDb = (-27.0 - maxDriveDb) * clamp(tofuAmt, 0, 1);
    for (let i = 0; i < nRows; i++) {
      if (fVoiced[i]) fDrive[i] = clamp(fDrive[i] + shiftDb, -78, -22);
    }
  }

  const fAirCeilHz = new Float64Array(nRows).fill(15600);
  const fVelvetDark = new Float64Array(nRows);
  const fFlick = new Uint8Array(nRows);
  const isLivingWtw = tofuAmt < 0.05 && rulerAmt < 0.05 && airRange > 22.0 && (medDDrive > 0.45 || driveSpread > 10.5);

  // -------------------------------------------------------------------------
  // Pass 2: 2D Physiological Dynamics Laws (Buoyant, Cute High-Teen Rescue!)
  //   Law 4: Bridge tiny 1-2 frame vertical knife cuts (continuous golden ribbon)
  //   Law 1: Asymmetric nimble teardrop envelopes + internal vowel-transition flicks + dark-velvet pockets
  //   Law 2: Continuous sweeping diagonal high-teen F0 glides (ZERO flat bars, ZERO drunk vibrato!)
  //   Law 3: Organic rounded 9-15 kHz angel-air domes (NO flat horizontal 13.5 kHz ceiling!)
  // -------------------------------------------------------------------------
  if (tofuAmt > 0.08 || rulerAmt > 0.08 || flatAirAmt > 0.08 || staticTractAmt > 0.08) {
    // Law 4A: Melt tiny 1-2 frame vertical knife cuts between adjacent voiced frames
    for (let i = 1; i < nRows - 1; i++) {
      if (!fVoiced[i] && !fUnvoiced[i]) {
        let gEnd = i;
        while (gEnd < nRows && !fVoiced[gEnd] && !fUnvoiced[gEnd]) gEnd++;
        const gLen = gEnd - i;
        if (gLen <= 2 && i > 0 && gEnd < nRows && fVoiced[i - 1] && fVoiced[gEnd]) {
          for (let g = i; g < gEnd; g++) {
            const u = (g - i + 1) / (gLen + 1);
            fVoiced[g] = 1;
            fSoftBridge[g] = 1;
            fF0[g] = mix(fF0[i - 1], fF0[gEnd], u);
            fDrive[g] = mix(fDrive[i - 1], fDrive[gEnd], u) - 5.0;
            for (let k = 0; k < DM01_KV; k++) fZ[g][k] = mix(fZ[i - 1][k], fZ[gEnd][k], u) * 0.72;
          }
        }
        i = gEnd - 1;
      }
    }

    // Group active speech into phrases (separated by > 160 ms silence)
    const phrases = [];
    let pA = -1, pLast = -1;
    for (let i = 0; i <= nRows; i++) {
      const act = i < nRows && (fVoiced[i] || fUnvoiced[i]);
      if (act) {
        if (pA < 0) pA = i;
        pLast = i;
      } else if (pA >= 0 && (i === nRows || i - pLast > 16)) {
        phrases.push([pA, pLast + 1]);
        pA = -1;
      }
    }

    const drift1 = rng() * TWO_PI;
    const hU6 = DEMON_CONS_U6.h;
    const kFrontU6 = DEMON_CONS_U6.k_front;
    const kRoundU6 = DEMON_CONS_U6.k_round;
    // Buoyant pitch anchor lift when rescuing low flat voices (e.g. 110Hz->220Hz buzzer -> sweet 292 Hz high-teen!)
    const basePitchLiftSt = rulerAmt > 0.35 && medF0Hz < 278
      ? clamp(12 * Math.log2(292 / Math.max(215, medF0Hz)), 0, 4.8) * rulerAmt
      : 0;

    for (const [pa, pb] of phrases) {
      const runs = [];
      let rA = -1;
      for (let i = pa; i <= pb; i++) {
        if (i < pb && fVoiced[i]) {
          if (rA < 0) rA = i;
        } else if (rA >= 0) {
          runs.push([rA, i]);
          rA = -1;
        }
      }
      if (!runs.length) continue;

      const lastVoiced = runs[runs.length - 1][1] - 1;
      const phraseLen = Math.max(1, pb - pa);

      for (let ri = 0; ri < runs.length; ri++) {
        const [ra, rb] = runs[ri];
        const rLen = rb - ra;
        const isFirstRun = ri === 0;
        const isLastRun = ri === runs.length - 1;

        // Delicate 10-15 ms studio micro-aspiration onset stroke after pure >=30 ms heppoko pause
        let silBefore = 0;
        for (let j = ra - 1; j >= Math.max(0, ra - 10); j--) {
          if (!fVoiced[j] && !fUnvoiced[j]) silBefore++;
          else break;
        }
        const hadConsBefore = ra > 0 && fUnvoiced[ra - 1];
        if (!isFirstRun && !hadConsBefore && silBefore >= 3 && tofuAmt > 0.35 && ra >= 2) {
          const burstBase = isLastRun ? kRoundU6 : kFrontU6;
          // Crisp single-frame or 2-frame thin pencil stroke (varies by run so strokes don't look stamped!)
          const nBurst = isLastRun ? 1 : 2;
          for (let bj = 0; bj < nBurst; bj++) {
            const idx = ra - nBurst + bj;
            if (idx >= 0 && !fVoiced[idx] && !fUnvoiced[idx]) {
              fUnvoiced[idx] = 1;
              fDrive[idx] = (bj === 0 ? -48.5 : -54.5) - (1 - tofuAmt) * 5;
              for (let k = 0; k < DM01_KU; k++) fZ[idx][k] = mix(hU6[k], burstBase[k], 0.56);
              for (let k = DM01_KU; k < DM01_KV; k++) fZ[idx][k] = 0;
            }
          }
        }

        // Detect internal vowel transitions inside long flat blocks
        const subPeaks = [ra];
        for (let i = ra + 4; i < rb - 4; i++) {
          let jump = 0;
          for (let k = 0; k < 5; k++) jump += Math.abs(fZ[i][k] - fZ[i - 2][k]);
          if (jump > 0.28 && i - subPeaks[subPeaks.length - 1] >= 7) subPeaks.push(i);
        }

        // Carve crisp 10 ms physiological micro-tap flick at internal vowel transitions inside non-initial tofu runs
        // (breaks flat glued 240-360 ms bricks into nimble staccato syllables matching REAL demon's 10 ms unvoiced /r/ flick!)
        if (!isFirstRun && !isLastRun && tofuAmt > 0.45 && subPeaks.length >= 2) {
          const sp = subPeaks[1];
          if (sp > ra + 4 && sp < rb - 4) fFlick[sp] = 1;
        }

        // Gentle 3-frame coarticulation polish + organic vocal-tract motion ONLY on flat static tofu
        if (staticTractAmt > 0.25) {
          const zCopy = Array.from({ length: rLen }, (_, k) => Float32Array.from(fZ[ra + k]));
          for (let j = 0; j < rLen; j++) {
            const i = ra + j;
            const tSec = i * 0.01;
            for (let k = 0; k < DM01_KV; k++) {
              const zm = zCopy[Math.max(0, j - 1)][k];
              const z0 = zCopy[j][k];
              const zp = zCopy[Math.min(rLen - 1, j + 1)][k];
              const smoothZ = 0.22 * zm + 0.56 * z0 + 0.22 * zp;
              const drift = (k < 6 ? 0.052 : 0.028) * staticTractAmt * Math.sin(TWO_PI * (2.6 + k * 0.62) * tSec + drift1 + k * 1.1);
              fZ[i][k] = clamp(mix(z0, smoothZ, staticTractAmt * 0.72) + drift, -0.95, 0.95);
            }
          }
        }

        // Asymmetric nimble run weight so rescued flat blocks break completely out of "4 identical bricks"
        const runWeightDb = isFirstRun ? 1.8 : isLastRun ? -4.8 : (ri % 2 === 1 ? -4.4 : -2.8);
        const runPitchBounceSt = isFirstRun ? 1.8 : isLastRun ? 0.4 : (ri % 2 === 1 ? 0.9 : 0.3);

        for (let i = ra; i < rb; i++) {
          const j = i - ra;
          const uRun = rLen > 1 ? j / (rLen - 1) : 0.5;
          const posPhrase = (i - pa) / Math.max(1, phraseLen - 1);
          const remPhrase = Math.max(0, lastVoiced - i);
          const remRun = rb - 1 - i;
          const tSec = (i * hop) / sr;

          let dSub = j;
          let subIdx = 0;
          for (let si = 0; si < subPeaks.length; si++) {
            if (i >= subPeaks[si] && (i - subPeaks[si]) <= dSub) {
              dSub = i - subPeaks[si];
              subIdx = si;
            }
          }

          // Detect rounded/dark vowels purely from manifold coordinates (automatic velvet pocket on /o, N/!)
          if (tofuAmt > 0.30) {
            const { harmEnv40: hProbe } = reconstructVoiced69(fZ[i]);
            const hiFormAvg = (hProbe[24] + hProbe[25] + hProbe[26] + hProbe[27] + hProbe[28]) / 5;
            const darkRound = clamp((-51.5 - hiFormAvg) / 9.0, 0, 1);
            const codaSoft = (isFirstRun && uRun > 0.55) ? 0.45 * clamp((uRun - 0.55) / 0.35, 0, 1) : 0;
            const lateRound = (!isFirstRun && subIdx >= 2) ? 0.78 : 0;
            fVelvetDark[i] = clamp(tofuAmt * Math.max(darkRound * 0.90, codaSoft, lateRound), 0, 1);
          }

          // --- Law 1: Asymmetric Nimble Teardrop Breath Envelope + Internal Flick Valleys ---
          let driveDelta = 0;
          if (tofuAmt > 0.05) {
            const onsetRamp = j < 2 ? -6.2 * Math.pow(1 - j / 2, 1.35) : 0;
            const offLen = isFirstRun ? 5 : 8;
            const offsetRamp = (!isLastRun && remRun < offLen)
              ? -16.0 * Math.pow(1 - remRun / offLen, 1.45)
              : 0;
            const phraseContour = 2.4 * Math.exp(-posPhrase / 0.25) - 4.4 * Math.pow(posPhrase, 1.15);
            const syllArc = 3.2 * Math.sin(Math.PI * clamp(dSub / 8.2, 0, 1)) - 1.6;
            let valley = 0;
            for (let sIdx = 1; sIdx < subPeaks.length; sIdx++) {
              const dist = Math.abs(i - subPeaks[sIdx]);
              if (dist < 3.0) valley -= (fFlick[subPeaks[sIdx]] ? 12.0 : 5.6) * (1 - dist / 3.0);
            }
            driveDelta += tofuAmt * (runWeightDb + onsetRamp + offsetRamp + phraseContour + syllArc + valley);
          }

          const tailWin = 18;
          const tailFrac = remPhrase < tailWin ? clamp(1 - remPhrase / tailWin, 0, 1) : 0;
          if (tailFrac > 0 && tofuAmt > 0.15) {
            const ember = tailFrac > 0.55 ? 2.6 * Math.sin(Math.PI * ((tailFrac - 0.55) / 0.45)) : 0;
            driveDelta += tofuAmt * (-20.5 * Math.pow(tailFrac, 1.30) + ember);
          }

          fDrive[i] = clamp(fDrive[i] + driveDelta, -78, -21);

          // --- Law 2: Continuous Sweeping Diagonal High-Teen F0 Glides (NO horizontal ruler bars!) ---
          if (rulerAmt > 0.05) {
            const openSweep = isFirstRun ? (2.8 * Math.exp(-j / 4.0) - 2.3 * Math.pow(uRun, 1.15)) : 0;
            const midSweep = (!isFirstRun && !isLastRun)
              ? (2.1 * Math.exp(-dSub / 2.6) - 1.1 * uRun + (subIdx >= 1 ? 1.25 * Math.pow(clamp(dSub / 9, 0, 1), 1.3) : 0))
              : 0;
            const finalSweep = isLastRun
              ? (2.2 * Math.exp(-j / 2.8) - 1.0 * Math.sin(Math.PI * clamp(uRun * 1.1, 0, 1)) + 2.3 * Math.pow(clamp((uRun - 0.35) / 0.65, 0, 1), 1.25))
              : 0;
            const gentleDecl = -1.1 * posPhrase;
            const subglottal = 0.09 * clamp(driveDelta, -6, 5);

            const dSt = basePitchLiftSt
              + rulerAmt * (runPitchBounceSt + openSweep + midSweep + finalSweep + gentleDecl + subglottal);
            fF0[i] = clampDemonF0(Math.max(256, fF0[i] * Math.pow(2, dSt / 12)));
          }

          // --- Law 3: Organic Non-Uniform Angel-Air Dome (rounded plumes, dark velvet pockets, zero square roofs!) ---
          if (flatAirAmt > 0.08 || tofuAmt > 0.25) {
            const airLawAmt = Math.max(flatAirAmt, tofuAmt * 0.80);
            let dzLoc = 0;
            if (i > ra) {
              for (let k = 0; k < 5; k++) dzLoc += Math.abs(fZ[i][k] - fZ[i - 1][k]);
            }
            const onsetPuff = 5.4 * Math.exp(-0.5 * ((dSub - 2.0) / 1.7) ** 2) - (j === 0 ? 4.0 : 0);
            const motionPuff = 3.2 * clamp((dzLoc - 0.04) / 0.24, 0, 1);
            const bellyQuiet = -7.2 * Math.sin(Math.PI * clamp((uRun - 0.16) / 0.74, 0, 1)) * (1 - 0.45 * clamp(dzLoc * 2.5, 0, 1));
            const tailAirShape = tailFrac > 0
              ? (tailFrac < 0.50 ? 5.0 * (tailFrac / 0.50) : 5.0 * (1 - (tailFrac - 0.50) / 0.50) - 7.5 * ((tailFrac - 0.50) / 0.50))
              : 0;
            const velvetCut = -9.5 * fVelvetDark[i];

            fExtraAirDb[i] = clamp(
              airLawAmt * (onsetPuff + motionPuff + bellyQuiet + tailAirShape + velvetCut),
              -14.5,
              5.5
            );

            const domeBell = Math.sin(Math.PI * clamp(uRun, 0.04, 0.96));
            const openBonus = (isFirstRun && uRun < 0.55) ? 1400 * domeBell : 0;
            const ceilTarget = 12200 + openBonus + 1800 * Math.exp(-dSub / 3.2) - 3400 * fVelvetDark[i];
            fAirCeilHz[i] = clamp(mix(15000, ceilTarget, airLawAmt * 0.92), 8800, 15000);
          }

          // Convert carved 10 ms transition flick into authentic unvoiced alveolar micro-stroke (matching REAL 760 ms!)
          if (fFlick[i] === 1) {
            fVoiced[i] = 0;
            fUnvoiced[i] = 1;
            fDrive[i] = -47.5;
            for (let k = 0; k < DM01_KU; k++) fZ[i][k] = mix(DEMON_CONS_U6.t[k], hU6[k], 0.42);
            for (let k = DM01_KU; k < DM01_KV; k++) fZ[i][k] = 0;
            fAirCeilHz[i] = 15000;
          }
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // Pass 3: Reconstruct Per-Frame 69-D Studio HNM Strictly on `demon`'s Manifold
  //   - Low-End <1.15 kHz Studio Fog Purge: guarantees HNR(<1k) ≈ +4 dB like REAL demon!
  //   - Kawaii Crystal Glottal Sieve: prevents harsh pressed H2..H5 chest buzz!
  // -------------------------------------------------------------------------
  const MAX_H = 50; // Up to ~10.8 kHz @ 215 Hz
  const frameHarmAmp = new Array(nRows);
  const frameMaxK = new Int32Array(nRows);
  const frameResRms = new Float64Array(nRows);
  const frameRes28 = new Array(nRows);

  const smoothH40 = new Float32Array(DEMON_V_MU.slice(0, DM01_NH));
  const smoothR28 = new Float32Array(DEMON_V_MU.slice(DM01_NH, DM01_NH + DM01_NR));
  let prevVoiced = false;
  let prevF0Track = 290.0;

  for (let i = 0; i < nRows; i++) {
    const isV = fVoiced[i] === 1;
    const isU = !isV && fUnvoiced[i] === 1;
    const f0 = isV ? (prevVoiced ? clamp(fF0[i], prevF0Track * 0.82, prevF0Track * 1.22) : fF0[i]) : prevF0Track;
    fF0[i] = f0;

    let hRms = fDrive[i];
    let rRms = -96;

    if (isV) {
      const { harmEnv40, resEnv28, hnrDiffDb } = reconstructVoiced69(fZ[i]);
      const smH = chaosAmt > 0.3 ? 0.35 : (isLivingWtw ? 0.96 : 0.90);
      const smR = chaosAmt > 0.3 ? 0.35 : (isLivingWtw ? 0.94 : 0.88);
      const vDark = fVelvetDark[i];

      for (let b = 0; b < DM01_NH; b++) {
        const fc = DM01_H_CENTERS[b];
        let hv = harmEnv40[b];
        if (fSoftBridge[i] && fc > 1400) hv -= 4.5 * clamp((fc - 1400) / 1400, 0, 1);
        if (tofuAmt > 0.35 && fc > 1900 && fc < 6600) {
          const lift = 9.5 * tofuAmt * (1 - 0.85 * vDark) * clamp((fc - 1900) / 1000, 0, 1) * clamp((6600 - fc) / 550, 0, 1);
          hv = clamp(hv + lift, DEMON_V_LO[b], DEMON_V_HI[b]);
        }
        if (vDark > 0.05 && fc > 1600) {
          hv = clamp(hv - 10.5 * vDark * clamp((fc - 1600) / 1400, 0, 1), DEMON_V_LO[b], DEMON_V_HI[b]);
        }
        smoothH40[b] = prevVoiced ? (1 - smH) * smoothH40[b] + smH * hv : hv;
      }

      // Compute non-WTW organic air-dome ceiling from actual studio-air energy:
      // keep luminous open vowels (/e, a, i/) full-bandwidth up to 15.6 kHz like REAL demon,
      // and taper ONLY genuinely dark velvet pockets (`rAirLoc < -24 dB`, e.g. の/も/ん) down to ~10-12.5 kHz!
      if (!isLivingWtw && tofuAmt <= 0.25 && flatAirAmt <= 0.08) {
        const rAirLoc = (resEnv28[24] + resEnv28[25] + resEnv28[26]) / 3;
        const airW = clamp((rAirLoc + 32.0) / 9.5, 0, 1);
        const dynCeil = 10400 + 5200 * Math.pow(airW, 0.78) + 250 * Math.sin(i * 0.67);
        fAirCeilHz[i] = clamp(dynCeil, 10200, 15600);
      }

      let effHnrDiff = hnrDiffDb;
      if (chaosAmt > 0.2) effHnrDiff = mix(effHnrDiff, clamp(effHnrDiff, -19.0, -15.0), chaosAmt);
      if (tofuAmt > 0.65) effHnrDiff = clamp(effHnrDiff, -18.5, -14.8);
      if (fSoftBridge[i]) effHnrDiff -= 3.5;

      const airMod = fExtraAirDb[i];
      const tSec = (i * hop) / sr;
      const rAirAvg = (resEnv28[24] + resEnv28[25] + resEnv28[26]) / 3;
      const darkAirAmt = clamp((-21.0 - rAirAvg) / 7.5, 0, 1);
      const hotAirTrim = tofuAmt > 0.65 ? clamp((rAirAvg + 20.5) / 6.0, 0, 1) * tofuAmt : 0;
      if (tofuAmt > 0.65 && hotAirTrim > 0.05) effHnrDiff = Math.min(effHnrDiff, -14.8 - 2.2 * hotAirTrim);
      rRms = clamp(hRms + effHnrDiff + 0.35 * clamp(airMod, -9.0, 5.5), -84, -30);

      for (let b = 0; b < DM01_NR; b++) {
        const fc = DM01_R_CENTERS[b];
        let rv = resEnv28[b];
        if (tofuAmt > 0.35 && fc >= 1800) {
          const canyonMask = 1 - 0.85 * Math.exp(-0.5 * ((fc - 7400) / 720) ** 2);
          const airRestore = (4.8 * darkAirAmt * (1 - vDark) - 4.2 * hotAirTrim) * tofuAmt * clamp((fc - 1800) / 1400, 0, 1) * canyonMask;
          rv = clamp(rv + airRestore, DEMON_V_LO[DM01_NH + b] - 6, DEMON_V_HI[DM01_NH + b]);
        }
        if (Math.abs(airMod) > 0.05 && fc >= 2200) {
          const hiW = clamp((fc - 2200) / 3600, 0, 1);
          const wisp = (fc > 7800 && (flatAirAmt > 0.15 || tofuAmt > 0.30))
            ? 2.0 * Math.max(flatAirAmt, tofuAmt) * Math.sin(TWO_PI * (4.1 + b * 0.87) * tSec + b * 1.7)
            : 0;
          rv = clamp(rv + airMod * hiW + wisp, DEMON_V_LO[DM01_NH + b] - 6, DEMON_V_HI[DM01_NH + b]);
        }
        if (tofuAmt > 0.65 && fc > 10500) {
          rv -= (1.6 + 3.2 * hotAirTrim) * clamp((tofuAmt - 0.65) / 0.35, 0, 1) * clamp((fc - 10500) / 4200, 0, 1);
        }
        // Low-End <1.25 kHz Studio Fog Purge: keeps HNR(<1k) crystal-clear (+3.5..+5 dB) like REAL demon!
        // Completely transparent on living WTW; strips muddy <1kHz breath fog from synthetic inputs!
        if (!isLivingWtw && fc < 1300) {
          const loExcess = (rRms + rv) - (hRms - 15.0);
          if (loExcess > 0) {
            const loW = clamp((1300 - fc) / 750, 0, 1);
            rv -= loExcess * 0.88 * loW;
          }
        }
        smoothR28[b] = i === 0 ? rv : (1 - smR) * smoothR28[b] + smR * rv;
      }
      frameRes28[i] = Float32Array.from(smoothR28);

      // Kawaii Crystal Glottal Sieve: guarantee pure flute-like H1 dominance (prevent harsh pressed H2..H5 buzz!)
      const h1Rel = evalHarm40(smoothH40, f0);
      const h2Rel = evalHarm40(smoothH40, f0 * 2);
      const pressedExcess = Math.max(0, (h2Rel - (h1Rel - 3.6))); // REAL demon open /e,o/ reaches -4 dB; harsh buzz exceeds!
      const maxK = Math.min(MAX_H, Math.floor(10500 / Math.max(DM01_F0_MIN, f0)));
      frameMaxK[i] = maxK;
      const amps = new Float64Array(MAX_H + 1);
      for (let k = 1; k <= maxK; k++) {
        const h = f0 * k;
        let hRel = evalHarm40(smoothH40, h);
        if (k >= 2 && k <= 6 && pressedExcess > 0.1) {
          hRel -= pressedExcess * 0.65 * Math.exp(-0.35 * (k - 2));
        }
        if (chaosAmt > 0.25 && h > 3000) hRel = mix(hRel, Math.min(hRel, evalHarm40(DEMON_V_MU, h) + 1.0), chaosAmt);
        // Subtle organic high-harmonic breath shimmer ONLY above 4.4 kHz (preserves REAL demon's 34 dB pure F2/F4 bell harmonics!)
        if (!isLivingWtw && h > 4400) {
          hRel += 0.35 * Math.sin(TWO_PI * (3.7 + k * 0.61) * tSec + k * 1.9);
        }
        amps[k] = dbToLin(hRms + hRel);
      }
      frameHarmAmp[i] = amps;
    } else if (isU) {
      const resEnv28 = reconstructUnvoiced28(fZ[i]);
      const smR = chaosAmt > 0.3 ? 0.35 : 0.94;
      for (let b = 0; b < DM01_NR; b++) {
        smoothR28[b] = i === 0 ? resEnv28[b] : (1 - smR) * smoothR28[b] + smR * resEnv28[b];
      }
      frameRes28[i] = Float32Array.from(smoothR28);
      rRms = clamp(fDrive[i], -84, -28);
      frameMaxK[i] = 0;
      frameHarmAmp[i] = new Float64Array(MAX_H + 1);
      fAirCeilHz[i] = 15600;
    } else {
      frameMaxK[i] = 0;
      frameHarmAmp[i] = new Float64Array(MAX_H + 1);
    }

    frameResRms[i] = rRms;
    if (isV) prevF0Track = f0;
    prevVoiced = isV;
  }

  // -------------------------------------------------------------------------
  // Pass 4: Zero-Lag Sample-Accurate HNM + Feathery High-Harmonic Dispersion
  //         + Parseval Residual OLA with Organic Air-Dome Roll-Off
  // -------------------------------------------------------------------------
  const freePhases = new Float64Array(MAX_H + 1);
  const harmJitterHz = new Float64Array(MAX_H + 1);
  const fftRe = new Float64Array(FFT_N);
  const fftIm = new Float64Array(FFT_N);
  let phi1 = rng() * TWO_PI;
  for (let k = 1; k <= MAX_H; k++) {
    freePhases[k] = k <= 12
      ? wrapPi(k * phi1 + DEMON_GLOTTAL_PHASE[k - 1])
      : rng() * TWO_PI;
  }

  const zeroAmps = new Float64Array(MAX_H + 1);
  const invHop = 1 / hop;
  const gPh0 = DEMON_GLOTTAL_PHASE[0];
  const gPh1 = DEMON_GLOTTAL_PHASE[1];
  const gPh2 = DEMON_GLOTTAL_PHASE[2];
  const gPh3 = DEMON_GLOTTAL_PHASE[3];

  for (let i = 0; i < nRows; i++) {
    const baseIdx = i * hop;
    const v0 = fVoiced[i] === 1;
    const v1 = i + 1 < nRows && fVoiced[i + 1] === 1;
    const f0Start = v0 ? fF0[i] : (v1 ? fF0[i + 1] : fF0[i]);
    const f0End = v1 ? fF0[i + 1] : f0Start;
    const aStart = frameHarmAmp[i];
    const aEnd = i + 1 < nRows ? frameHarmAmp[i + 1] : zeroAmps;
    const maxActiveK = Math.max(frameMaxK[i], i + 1 < nRows ? frameMaxK[i + 1] : 0);

    const phi1Start = phi1;
    const dPhi1_0 = (TWO_PI * f0Start) / sr;
    const dPhi1_1 = (TWO_PI * f0End) / sr;
    const ddPhi1 = (dPhi1_1 - dPhi1_0) * invHop;

    const isOnset = !v0 && v1;
    const isRelease = v0 && !v1;
    const onsetStartS = isOnset ? hop - 144 : 0;
    const releaseEndS = isRelease ? 192 : hop;

    let ph1 = phi1Start;
    let dPh1 = dPhi1_0;
    const anyLow = (v0 || v1) && (
      aStart[1] + aEnd[1] + aStart[2] + aEnd[2] + aStart[3] + aEnd[3] + aStart[4] + aEnd[4]
    ) > 1e-6;

    for (let s = 0; s < hop; s++) {
      if (anyLow) {
        let u;
        if (isOnset) u = s < onsetStartS ? 0 : (s - onsetStartS) / 144;
        else if (isRelease) u = s < releaseEndS ? s / releaseEndS : 1;
        else u = s * invHop;
        const w0 = 1 - u;
        out[baseIdx + s] +=
          (aStart[1] * w0 + aEnd[1] * u) * Math.sin(ph1 + gPh0) +
          (aStart[2] * w0 + aEnd[2] * u) * Math.sin(2 * ph1 + gPh1) +
          (aStart[3] * w0 + aEnd[3] * u) * Math.sin(3 * ph1 + gPh2) +
          (aStart[4] * w0 + aEnd[4] * u) * Math.sin(4 * ph1 + gPh3);
      }
      ph1 += dPh1;
      dPh1 += ddPhi1;
    }
    phi1 = ((ph1 % TWO_PI) + TWO_PI) % TWO_PI;

    for (let k = 5; k <= maxActiveK; k++) {
      const a0 = aStart[k];
      const a1 = aEnd[k];
      if (a0 < 1e-6 && a1 < 1e-6) {
        if (v0 || v1) freePhases[k] = (freePhases[k] + TWO_PI * 0.5 * (f0Start + f0End) * k * (hop / sr)) % TWO_PI;
        continue;
      }
      // High-Harmonic Feathery Dispersion (>4.7 kHz):
      // REAL demon keeps razor-sharp 34 dB crystal bell harmonics up through F2 (2.8 kHz) & F4 (4.3 kHz),
      // softening gently into breathy vocal-tract dispersion ONLY above 4.7 kHz!
      const hFreq = 0.5 * (f0Start + f0End) * k;
      const dispScale = hFreq > 4700 ? Math.pow(clamp((hFreq - 4700) / 3600, 0, 1), 1.25) * (isLivingWtw ? 8 : 16) : 0;
      const jit0 = harmJitterHz[k];
      const jit1 = dispScale > 0 ? (rng() * 2 - 1) * dispScale : 0;
      harmJitterHz[k] = jit1;

      let ph = freePhases[k];
      const dPh0 = (TWO_PI * (f0Start * k + jit0)) / sr;
      const dPh1 = (TWO_PI * (f0End * k + jit1)) / sr;
      const ddPh = (dPh1 - dPh0) * invHop;
      let dPh = dPh0;
      for (let s = 0; s < hop; s++) {
        let u;
        if (isOnset) u = s < onsetStartS ? 0 : (s - onsetStartS) / 144;
        else if (isRelease) u = s < releaseEndS ? s / releaseEndS : 1;
        else u = s * invHop;
        const amp = a0 * (1 - u) + a1 * u;
        if (amp > 1e-7) out[baseIdx + s] += amp * Math.sin(ph);
        ph += dPh;
        dPh += ddPh;
      }
      freePhases[k] = ((ph % TWO_PI) + TWO_PI) % TWO_PI;
    }

    // Parseval-Exact 28-Band FFT-OLA Residual Layer with Organic Rounded Air-Dome Ceiling (0.0 ms lag!)
    if ((v0 || fUnvoiced[i] === 1) && frameRes28[i]) {
      const rRms = frameResRms[i];
      const r28 = frameRes28[i];
      const ceilHz = fAirCeilHz[i];
      const rollStart = ceilHz >= 15200 ? 14600 : Math.max(7600, ceilHz - 1800);
      const rollSpan = Math.max(1000, ceilHz - rollStart);
      fftRe.fill(0);
      fftIm.fill(0);
      const halfN = FFT_N >> 1;
      for (let bin = 3; bin < halfN; bin++) {
        const freq = (bin * sr) / FFT_N;
        if (freq > ceilHz) break;
        const roll = freq > rollStart ? 0.5 + 0.5 * Math.cos(Math.PI * clamp((freq - rollStart) / rollSpan, 0, 1)) : 1.0;
        const rRel = evalRes28(r28, freq);
        const mag = PARSEVAL_OLA_SCALE * dbToLin(rRms + rRel) * roll;
        const theta = rng() * TWO_PI;
        const vr = mag * Math.cos(theta);
        const vi = mag * Math.sin(theta);
        fftRe[bin] = vr;
        fftIm[bin] = vi;
        fftRe[FFT_N - bin] = vr;
        fftIm[FFT_N - bin] = -vi;
      }
      fftInPlace(fftRe, fftIm, true);

      const startOut = baseIdx - (DM01_WIN >> 1);
      const dPhMod = (TWO_PI * f0Start) / sr;
      let phMod = phi1Start - dPhMod * (DM01_WIN >> 1);
      for (let s = 0; s < DM01_WIN; s++) {
        const dst = startOut + s;
        if (dst >= 0 && dst < totalSamples) {
          const w = HANN_960[s];
          // True glottal open-phase pitch-synchronous aspiration (min ~0.62, max ~1.50, Parseval RMS = 1.000!)
          // Fuses studio air physically into every glottal cycle instead of sitting behind as a separate noise track!
          const gAng = phMod - 2.0;
          const pSync = v0 ? (0.94 + 0.44 * Math.cos(gAng) + 0.12 * Math.cos(2 * gAng)) * 1.006 : 1.0;
          out[dst] += fftRe[s] * w * pSync;
        }
        phMod += dPhMod;
      }
    }
  }

  for (let i = 0; i < totalSamples; i++) {
    const v = out[i];
    if (Math.abs(v) > 0.85) out[i] = Math.tanh(v * 0.95) * 0.92;
  }

  return out;
}

function median3(a, b, c) {
  return a > b ? (b > c ? b : a > c ? c : a) : (a > c ? a : b > c ? c : b);
}

function refineF0Comb(frame, coarseF0) {
  const evalComb = (fCand) => {
    if (fCand < 75 || fCand > 520) return -1e9;
    const cs = new Float64Array(9);
    const ss = new Float64Array(9);
    const om = TWO_PI * fCand;
    for (let s = 0; s < DM01_WIN; s += 4) {
      const wv = frame[s] * HANN_960[s];
      const ang = om * T_CENTER[s];
      const c1 = Math.cos(ang), s1 = Math.sin(ang);
      const twoC1 = 2 * c1;
      let ck_2 = 1, ck_1 = c1, sk_2 = 0, sk_1 = s1;
      cs[1] += wv * c1; ss[1] += wv * s1;
      for (let k = 2; k <= 8; k++) {
        const ck = twoC1 * ck_1 - ck_2;
        const sk = twoC1 * sk_1 - sk_2;
        cs[k] += wv * ck; ss[k] += wv * sk;
        ck_2 = ck_1; ck_1 = ck; sk_2 = sk_1; sk_1 = sk;
      }
    }
    let sc = 0;
    for (let k = 1; k <= 8; k++) {
      const amp = Math.hypot(cs[k], ss[k]) * (8.0 / W1);
      sc += Math.log10(1 + amp * 800);
    }
    return sc;
  };
  let bestF = coarseF0, bestS = -1e9;
  for (let df = -6.0; df <= 6.01; df += 1.0) {
    const s = evalComb(coarseF0 + df);
    if (s > bestS) { bestS = s; bestF = coarseF0 + df; }
  }
  const c0 = bestF;
  for (let df = -0.8; df <= 0.81; df += 0.2) {
    const s = evalComb(c0 + df);
    if (s > bestS) { bestS = s; bestF = c0 + df; }
  }
  return bestF;
}

/**
 * Encode ANY 48 kHz mono PCM into `16 B / 10 ms` DM01 v4 — Stripped Physiological Sieve WTW!
 * Projects incoming audio directly onto `demon`'s 12-D voiced / 6-D unvoiced physiological coordinates.
 */
export function encodeDm01(pcm, sr = DM01_SR) {
  const hop = DM01_HOP;
  const winLen = DM01_WIN;
  const nRows = Math.max(1, Math.ceil(pcm.length / hop));

  const decLen = winLen >> 2;
  const decBuf = new Float64Array(decLen);
  const minLag = 27;
  const maxLag = 132;
  const corrs = new Float64Array(maxLag + 2);
  const frame = new Float64Array(winLen);
  const resFrame = new Float64Array(winLen);
  const re = new Float64Array(FFT_N);
  const im = new Float64Array(FFT_N);
  const rPow = new Float64Array(FFT_N / 2 + 1);
  const invHalfW1 = 2.0 / W1;

  const rawF0Arr = new Float64Array(nRows);
  const voicedArr = new Uint8Array(nRows);
  const silentArr = new Uint8Array(nRows);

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
    let bestCorr = 0, bestLag = 42;
    corrs.fill(0);
    if (r0 > 1e-10) {
      for (let lag = minLag; lag <= maxLag; lag++) {
        let num = 0, e1 = 0, e2 = 0;
        for (let d = 0; d < decLen - lag; d++) {
          const a = decBuf[d], b = decBuf[d + lag];
          num += a * b; e1 += a * a; e2 += b * b;
        }
        const c = num / Math.sqrt(Math.max(e1 * e2, 1e-12));
        corrs[lag] = c;
        if (c > bestCorr) { bestCorr = c; bestLag = lag; }
      }
      const halfLag = Math.round(bestLag * 0.5);
      if (halfLag >= minLag && corrs[halfLag] > bestCorr * 0.94) {
        bestLag = halfLag;
        bestCorr = corrs[halfLag];
      }
    }
    let refinedLag = bestLag;
    if (bestLag > minLag && bestLag < maxLag) {
      const cL = corrs[bestLag - 1], c0 = corrs[bestLag], cR = corrs[bestLag + 1];
      const den = cL - 2 * c0 + cR;
      if (Math.abs(den) > 1e-9) refinedLag = bestLag + clamp(0.5 * (cL - cR) / den, -0.5, 0.5);
    }

    const isSilent = rmsDb < -82;
    const isVoiced = !isSilent && rmsDb > -66 && bestCorr > 0.38 && zcRate < 0.22;
    silentArr[i] = isSilent ? 1 : 0;
    voicedArr[i] = isVoiced ? 1 : 0;
    if (isVoiced) rawF0Arr[i] = refineF0Comb(frame, 12000 / refinedLag);
  }

  const smF0 = Float64Array.from(rawF0Arr);
  for (let i = 1; i < nRows - 1; i++) {
    if (voicedArr[i - 1] && voicedArr[i] && voicedArr[i + 1]) {
      const m = median3(rawF0Arr[i - 1], rawF0Arr[i], rawF0Arr[i + 1]);
      if (Math.abs(rawF0Arr[i] - m) / Math.max(m, 1) > 0.12) smF0[i] = m;
    }
  }

  const f0Slope = new Float64Array(nRows);
  for (let i = 0; i < nRows; i++) {
    if (!voicedArr[i]) continue;
    const hasL = i > 0 && voicedArr[i - 1];
    const hasR = i + 1 < nRows && voicedArr[i + 1];
    let slope = 0;
    if (hasL && hasR) slope = (smF0[i + 1] - smF0[i - 1]) / 0.02;
    else if (hasR) slope = (smF0[i + 1] - smF0[i]) / 0.01;
    else if (hasL) slope = (smF0[i] - smF0[i - 1]) / 0.01;
    f0Slope[i] = clamp(slope, -480, 480);
  }

  const rows = new Array(nRows);
  for (let i = 0; i < nRows; i++) {
    const start = i * hop - (winLen >> 1);
    for (let s = 0; s < winLen; s++) {
      const idx = start + s;
      frame[s] = idx >= 0 && idx < pcm.length ? pcm[idx] : 0;
    }

    const isSilent = silentArr[i] === 1;
    const isVoiced = voicedArr[i] === 1;
    const rawF0 = smF0[i];
    const slope = f0Slope[i];
    const f0 = isVoiced ? clampDemonF0(rawF0) : 0;

    const harmEnv40 = new Float32Array(DM01_NH);
    let harmPowSum = 0;
    resFrame.set(frame);

    if (isVoiced) {
      const maxK = Math.min(80, Math.floor(10800 / Math.max(80, rawF0)));
      const amps = new Float64Array(maxK + 1);
      for (let k = 1; k <= maxK; k++) {
        const om = TWO_PI * rawF0 * k;
        const ch = Math.PI * slope * k;
        let cSum = 0, sSum = 0;
        for (let s = 0; s < winLen; s++) {
          const t = T_CENTER[s];
          const wv = resFrame[s] * HANN_960[s];
          const ang = om * t + ch * t * t;
          cSum += wv * Math.cos(ang);
          sSum += wv * Math.sin(ang);
        }
        const a = cSum * invHalfW1;
        const b = sSum * invHalfW1;
        amps[k] = Math.hypot(a, b);
        harmPowSum += 0.5 * amps[k] * amps[k];
        for (let s = 0; s < winLen; s++) {
          const t = T_CENTER[s];
          const ang = om * t + ch * t * t;
          resFrame[s] -= a * Math.cos(ang) + b * Math.sin(ang);
        }
      }
      const harmRmsDbLocal = 10 * Math.log10(harmPowSum + 1e-16);
      const h1Rel = 10 * Math.log10(amps[1] * amps[1] + 1e-18) - harmRmsDbLocal;
      for (let bi = 0; bi < DM01_NH; bi++) {
        const fLo = H_EDGES[bi], fHi = H_EDGES[bi + 1];
        let pSum = 0, cnt = 0;
        for (let k = 1; k <= maxK; k++) {
          const fk = rawF0 * k;
          if (fk >= fLo && fk < fHi) { pSum += amps[k] * amps[k]; cnt++; }
        }
        let val;
        if (cnt > 0) {
          val = 10 * Math.log10(pSum / cnt + 1e-18) - harmRmsDbLocal;
        } else {
          const kf = DM01_H_CENTERS[bi] / rawF0;
          if (kf < 1.0) val = h1Rel;
          else if (kf > maxK + 0.5) val = DEMON_V_LO[bi];
          else {
            const k0 = clamp(Math.floor(kf), 1, maxK);
            const k1 = clamp(k0 + 1, 1, maxK);
            const fr = clamp(kf - k0, 0, 1);
            val = 10 * Math.log10((1 - fr) * amps[k0] * amps[k0] + fr * amps[k1] * amps[k1] + 1e-18) - harmRmsDbLocal;
          }
        }
        harmEnv40[bi] = clamp(val, DEMON_V_LO[bi], DEMON_V_HI[bi]);
      }
    }

    const harmRmsDb = isVoiced ? 10 * Math.log10(harmPowSum + 1e-16) : -96;

    re.fill(0); im.fill(0);
    let resSq = 0;
    for (let s = 0; s < winLen; s++) {
      resSq += resFrame[s] * resFrame[s];
      re[s] = resFrame[s] * HANN_960[s];
    }
    const resRmsDb = isSilent ? -96 : 10 * Math.log10(resSq / winLen + 1e-16);
    fftInPlace(re, im, false);
    for (let k = 0; k <= FFT_N / 2; k++) rPow[k] = (re[k] * re[k] + im[k] * im[k]) / W2;

    const resEnv28 = new Float32Array(DM01_NR);
    for (let bi = 0; bi < DM01_NR; bi++) {
      const k0 = Math.max(1, Math.floor((R_EDGES[bi] * FFT_N) / sr));
      const k1 = Math.min(FFT_N / 2, Math.ceil((R_EDGES[bi + 1] * FFT_N) / sr));
      const fc = DM01_R_CENTERS[bi];
      const wLo = Math.max(40, fc - R_EDGES[bi]);
      const wHi = Math.max(40, R_EDGES[bi + 1] - fc);
      let avg = 0, wSum = 0;
      for (let k = k0; k <= k1; k++) {
        const f = (k * sr) / FFT_N;
        const dist = Math.abs(f - fc) / (f < fc ? wLo : wHi);
        const w = Math.max(0.25, 1.0 - 0.75 * dist);
        avg += w * rPow[k]; wSum += w;
      }
      avg /= Math.max(1e-9, wSum);
      const rel = 10 * Math.log10(avg + 1e-18) - resRmsDb;
      const lo = isVoiced ? DEMON_V_LO[DM01_NH + bi] : DEMON_U_LO[bi];
      const hi = isVoiced ? DEMON_V_HI[DM01_NH + bi] : DEMON_U_HI[bi];
      resEnv28[bi] = clamp(rel, lo, hi);
    }

    if (isVoiced) {
      const z12 = projectToVoicedZ12(harmEnv40, resEnv28, resRmsDb - harmRmsDb);
      rows[i] = { f0, driveDb: harmRmsDb, z12, flags: 1 };
    } else if (!isSilent) {
      const u6 = projectToUnvoicedU6(resEnv28);
      rows[i] = { f0: 0, driveDb: resRmsDb, u6, flags: 2 };
    } else {
      rows[i] = { f0: 0, driveDb: -96, flags: 0 };
    }
  }

  return buildDm01Bytes(rows, sr, hop);
}

/**
 * Generate completely random / chaotic DM01 v4 bytes to prove the stripped sieve invariant:
 * "No matter what garbage bytes you write, ONLY `demon`'s studio voice can ever come out!"
 */
export function makeRandomDm01(rowCount = 120, seed = 99991) {
  const rng = makeRng(seed);
  const buf = Buffer.alloc(DM01_HEADER_BYTES + rowCount * DM01_ROW_BYTES);
  buf.write(DM01_MAGIC, 0, 4, "ascii");
  buf.writeUInt16LE(DM01_VERSION, 4);
  buf.writeUInt32LE(DM01_SR, 6);
  buf.writeUInt16LE(DM01_HOP, 10);
  buf.writeUInt32LE(rowCount, 12);
  for (let i = 0; i < rowCount; i++) {
    const off = DM01_HEADER_BYTES + i * DM01_ROW_BYTES;
    for (let k = 0; k < DM01_ROW_BYTES; k++) buf[off + k] = Math.floor(rng() * 256);
    const isEdge = i < 5 || i >= rowCount - 8;
    buf[off + 2] = isEdge ? 0 : 140 + Math.floor(rng() * 45); // Audible drive in middle, silent edges
  }
  return buf;
}
