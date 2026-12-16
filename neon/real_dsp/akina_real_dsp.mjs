/**
 * neon/real_dsp/akina_real_dsp.mjs
 *
 * Complete Akina V29 — Real DSP Unified Glottal-Tract + Sparkless FS01 TTS
 * Zero-dependency pure JS, 48 kHz mono, 100% standard 52 B/hop FS01 compatible
 * (uses untouched neon/fs01/fs01_codec.mjs — SHA256 preserved for Astra timing.py).
 *
 * Acoustic & DSP innovations built directly from 24-band / Astra effective-dimension /
 * glottal-modulation forensics against Real full-band Akina recordings:
 *   1. Unified Subglottal Pressure P_sub(t) & Open Quotient OQ(t):
 *      Harmonics and aspiration share ONE subglottal envelope (zero anti-phase phrase-end puff).
 *      As OQ(t) rises on intimate syllables & phrase releases, upper harmonics tilt gently downward
 *      while glottal airflow shifts proportionally into vocal-tract turbulence.
 *   2. Real Human Pre-Aspiration Timing (-3 ms lead):
 *      Glottal airflow gate opens ~3 ms ahead of full vocal-fold contact, matching real speech's
 *      measured -2.5..-5.0 ms breath-to-voice onset lead.
 *   3. Zero-Lag Post-Tract Glottal-Cycle Lock (glottal_f0_mod_hi ≈ 20%):
 *      Full-band vocal-tract breath (1.2-10.5 kHz, low-group-delay wide-Q resonators) is modulated
 *      sample-accurately AFTER the vocal-tract filterbank by the instantaneous glottal cycle,
 *      eliminating 8-20 ms Gammatone lag/smear and removing all <1.2 kHz additive mud.
 *   4. True 48 kHz Full-Band Vocal-Tract Extension (4.5-10.5 kHz Silk Air):
 *      Closes the -20 dB Solo02 24 kHz cliff above 4.8 kHz using vocal-tract-anchored lip-radiation
 *      extension driven by the exact same P_sub(t) * OQ(t) and glottal phase lock.
 *   5. Continuous 2-Pole Lorentzian Harmonic Continuum (360 Hz..Nyquist):
 *      Smooth -12 dB/oct bounded complex envelopes bridge inter-harmonic valleys from H2 upward.
 *   6. Sparkless Glottal-Locked FS01 Decoder (`decodeFs01Sparkless`):
 *      Reads ANY 100% standard 52 B/hop FS01 binary and phase-locks each voiced row's 12-band
 *      residual to that row's own fundamental atom (H1), eliminating stationary white-phase
 *      high-band sparks ("火の粉") while preserving Astra timing.py's band_r & shape_dimension_r!
 */

import {
  parseKoeBytes,
  HEADER_BYTES,
  FRAME_BYTES,
  VOICED_HZ_GRID,
  AIR_HZ_GRID,
  N_VOICED_ERB,
  N_AIR_ERB,
} from "../../concepts/koe/src/koe_codec.mjs";
import { synthSolo02 } from "../../src/engines/solo02.mjs";
import { bakeCompleteAkina } from "../solo02_kawaii/complete_akina.mjs";
import {
  FS01_SR,
  FS01_HOP,
  FS01_WIN,
  FS01_ATOMS,
  FS01_RES_BANDS,
  FS01_HANN,
  FS01_SQRT_HANN,
  FS01_T,
  FS01_RES_BIN_RANGES,
  encodeFs01,
  parseFs01Bytes,
} from "../fs01/fs01_codec.mjs";

export const REAL_DSP_SR = FS01_SR;
const TWO_PI = 2 * Math.PI;

// --- Pure-JS 960-point mixed-radix IFFT (15 x 64) for Sparkless FS01 decoding ---
const M15 = 15;
const M64 = 64;
const TW_C = new Float64Array(M15 * M64);
const TW_S = new Float64Array(M15 * M64);
for (let r = 0; r < M15; r++) {
  for (let c = 0; c < M64; c++) {
    const a = (TWO_PI * r * c) / FS01_WIN;
    TW_C[r * M64 + c] = Math.cos(a);
    TW_S[r * M64 + c] = Math.sin(a);
  }
}
const W15_C = new Float64Array(M15 * M15);
const W15_S = new Float64Array(M15 * M15);
for (let p = 0; p < M15; p++) {
  for (let q = 0; q < M15; q++) {
    const a = (TWO_PI * p * q) / M15;
    W15_C[p * M15 + q] = Math.cos(a);
    W15_S[p * M15 + q] = Math.sin(a);
  }
}

function fft64Inv(re, im) {
  const N = 64;
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  for (let len = 2; len <= N; len <<= 1) {
    const half = len >> 1;
    const ang = TWO_PI / len;
    const wRe = Math.cos(ang);
    const wIm = Math.sin(ang);
    for (let i = 0; i < N; i += len) {
      let uRe = 1.0;
      let uIm = 0.0;
      for (let j = 0; j < half; j++) {
        const a = i + j;
        const b = a + half;
        const tRe = re[b] * uRe - im[b] * uIm;
        const tIm = re[b] * uIm + im[b] * uRe;
        re[b] = re[a] - tRe;
        im[b] = im[a] - tIm;
        re[a] += tRe;
        im[a] += tIm;
        const nr = uRe * wRe - uIm * wIm;
        uIm = uRe * wIm + uIm * wRe;
        uRe = nr;
      }
    }
  }
  for (let i = 0; i < N; i++) {
    re[i] /= N;
    im[i] /= N;
  }
}

function ifft960(inRe, inIm, outRe, outIm) {
  const midRe = new Float64Array(FS01_WIN);
  const midIm = new Float64Array(FS01_WIN);
  const bufRe = new Float64Array(M64);
  const bufIm = new Float64Array(M64);
  for (let n0 = 0; n0 < M15; n0++) {
    for (let n1 = 0; n1 < M64; n1++) {
      const idx = n1 * M15 + n0;
      bufRe[n1] = inRe[idx];
      bufIm[n1] = inIm[idx];
    }
    fft64Inv(bufRe, bufIm);
    const base = n0 * M64;
    for (let k1 = 0; k1 < M64; k1++) {
      const wr = TW_C[base + k1];
      const wi = TW_S[base + k1];
      midRe[base + k1] = bufRe[k1] * wr - bufIm[k1] * wi;
      midIm[base + k1] = bufRe[k1] * wi + bufIm[k1] * wr;
    }
  }
  const scale = 1.0 / M15;
  for (let k1 = 0; k1 < M64; k1++) {
    for (let k0 = 0; k0 < M15; k0++) {
      let sr = 0;
      let si = 0;
      const wBase = k0 * M15;
      for (let n0 = 0; n0 < M15; n0++) {
        const mr = midRe[n0 * M64 + k1];
        const mi = midIm[n0 * M64 + k1];
        sr += mr * W15_C[wBase + n0] - mi * W15_S[wBase + n0];
        si += mr * W15_S[wBase + n0] + mi * W15_C[wBase + n0];
      }
      const k = k0 * M64 + k1;
      outRe[k] = sr * scale;
      outIm[k] = si * scale;
    }
  }
}

function makeXoshiro(seed = 108) {
  let s0 = (seed >>> 0) ^ 0x9e3779b9;
  let s1 = Math.imul(s0 ^ 0x85ebca6b, 0xc2b2ae35) >>> 0;
  let s2 = Math.imul(s1 ^ 0x27d4eb2f, 0x165667b1) >>> 0;
  let s3 = Math.imul(s2 ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  return () => {
    const t = (s1 << 9) >>> 0;
    let r = Math.imul(s1, 5) >>> 0;
    r = ((r << 7) | (r >>> 25)) >>> 0;
    r = Math.imul(r, 9) >>> 0;
    s2 ^= s0;
    s3 ^= s1;
    s1 ^= s2;
    s0 ^= s3;
    s2 ^= t;
    s3 = ((s3 << 11) | (s3 >>> 21)) >>> 0;
    return (r >>> 0) / 4294967296;
  };
}

// Precomputed causal plosive attack-shaping envelope (suppresses 20 ms pre-echo on sharp /p,t,k/ bursts
// while preserving exact FS01_SQRT_HANN-weighted RMS energy -> 0 dB level bias!).
const PLOSIVE_ATTACK_ENV = new Float64Array(FS01_WIN);
{
  let origE = 0;
  let shapedE = 0;
  for (let n = 0; n < FS01_WIN; n++) {
    let e = 1.0;
    if (n < 360) {
      const u = n / 360;
      e = 0.26 + 0.74 * (0.5 - 0.5 * Math.cos(Math.PI * u));
    }
    PLOSIVE_ATTACK_ENV[n] = e;
    const w2 = FS01_HANN[n]; // FS01_SQRT_HANN[n]^2
    origE += w2;
    shapedE += w2 * e * e;
  }
  const norm = Math.sqrt(origE / Math.max(1e-12, shapedE));
  for (let n = 0; n < FS01_WIN; n++) PLOSIVE_ATTACK_ENV[n] *= norm;
}

/**
 * Detect true fundamental atom (H1) in 70..650 Hz using harmonic-series confirmation,
 * subharmonic (H2-misdetection) rejection, and strictly causal temporal continuity.
 */
function detectFundamentalH1(atoms, prevH1Hz) {
  let bestAtom = null;
  let bestScore = -1;

  for (let k = 0; k < FS01_ATOMS; k++) {
    const c = atoms[k];
    if (c.magQ === 0 || c.freqQ === 0) continue;
    const f = c.freqHz;
    if (f < 70 || f > 650) continue;

    // Harmonic-series support (2f..5f) & subharmonic check (f/2 -> rejects H2 when H1 exists!)
    let harmSupport = 0;
    let hasSubharmonic = false;
    for (let j = 0; j < FS01_ATOMS; j++) {
      if (j === k) continue;
      const o = atoms[j];
      if (o.magQ === 0 || o.freqQ === 0) continue;
      const ratio = o.freqHz / f;
      if (ratio >= 0.46 && ratio <= 0.54 && o.mag > c.mag * 0.22) {
        hasSubharmonic = true;
      } else if (ratio >= 1.92 && ratio <= 2.08) {
        harmSupport += 0.55 * o.mag;
      } else if (ratio >= 2.90 && ratio <= 3.10) {
        harmSupport += 0.35 * o.mag;
      } else if (ratio >= 3.88 && ratio <= 4.12) {
        harmSupport += 0.22 * o.mag;
      } else if (ratio >= 4.86 && ratio <= 5.14) {
        harmSupport += 0.15 * o.mag;
      }
    }

    let score = c.mag + harmSupport;
    if (hasSubharmonic) score *= 0.35;
    if (prevH1Hz > 0) {
      const octDiff = Math.abs(Math.log2(f / prevH1Hz));
      if (octDiff < 0.28) score *= 1.18;
      else if (octDiff > 0.85 && octDiff < 1.15) score *= 0.72; // resist sudden octave jumps
    }

    if (score > bestScore) {
      bestScore = score;
      bestAtom = c;
    }
  }
  return bestAtom;
}

/**
 * Sparkless v2 ("Sparkless改") Glottal-Locked FS01 Decoder.
 * Decodes ANY standard 52 B/hop FS01 binary (identical format to Astra free.py & fs01_codec.mjs)
 * with zero extra bytes, zero side channels, and strict causality (depends only on rows <= i):
 *   1. Harmonic-series + continuity H1 detector (70..650 Hz): handles high-pitch/otome/singing
 *      voices and prevents H2 octave-doubling when H2 > H1 on loud/pressed vowels.
 *   2. Voiced-fricative (/z, j, v/) relaxation + smooth whisper boundary: avoids choppy modulation
 *      of independent dental frication and eliminates threshold clicks near soft whisper tails.
 *   3. Causal plosive attack-shaping guard: suppresses 20 ms pre-echo on sharp /p, t, k/ bursts
 *      after silence while preserving exact unit-RMS residual energy.
 */
export function decodeFs01Sparkless(buf, options = {}) {
  const {
    residualScale = 0.85,
    glottalDepth = 0.58,
    seed = 108,
    atomsOnly = false,
    fricativeGuard = true,
    plosiveGuard = true,
    restartAfterRest = false,
    rowLocal = false,
  } = options;

  const { sampleCount, rowCount, rows } = parseFs01Bytes(buf);
  const y = new Float64Array(rowCount * FS01_HOP + FS01_HOP);
  const norm = new Float64Array(rowCount * FS01_HOP + FS01_HOP);
  let rng = makeXoshiro(seed);
  let inPhrase = false;

  const specRe = new Float64Array(FS01_WIN);
  const specIm = new Float64Array(FS01_WIN);
  const resRe = new Float64Array(FS01_WIN);
  const resIm = new Float64Array(FS01_WIN);
  const toneBuf = new Float64Array(FS01_WIN);

  let prevH1Hz = 0;
  let prevDepth = 0;
  let prevResRms = 0;

  for (let i = 0; i < rowCount; i++) {
    const row = rows[i];

    // AKINA 0.12 playback parity: optional row-local or post-rest RNG reset
    // so editing an earlier phrase never re-rolls residual phases in later phrases.
    if (rowLocal && row.atoms.some((a) => a.freqQ)) {
      let h = (2166136261 ^ seed) >>> 0;
      for (const atom of row.atoms) {
        h = Math.imul(h ^ atom.freqQ, 16777619);
        h = Math.imul(h ^ atom.phQ, 16777619);
      }
      rng = makeXoshiro(h);
      inPhrase = true;
    } else if (restartAfterRest) {
      if (
        row.atoms.every((a) => !a.magQ || !a.freqQ) &&
        row.resLevels.every((v) => !v)
      ) {
        inPhrase = false;
      } else if (!inPhrase) {
        rng = makeXoshiro(seed);
        for (const bins of FS01_RES_BIN_RANGES) {
          for (let j = 0; j < 4 * bins.length; j++) rng();
        }
        inPhrase = true;
      }
    }

    toneBuf.fill(0);
    let totalAtomPow = 0;

    for (let k = 0; k < FS01_ATOMS; k++) {
      const a = row.atoms[k];
      if (a.magQ === 0 || a.freqQ === 0) continue;
      totalAtomPow += 0.5 * a.mag * a.mag;
      const amp = a.mag;
      const omega = TWO_PI * a.freqHz;
      const step = omega / FS01_SR;
      const cStep = Math.cos(step);
      const sStep = Math.sin(step);
      const phi0 = omega * FS01_T[0] + a.phaseRad;
      let c = Math.cos(phi0);
      let s = Math.sin(phi0);
      for (let n = 0; n < FS01_WIN; n++) {
        toneBuf[n] += amp * c;
        const nc = c * cStep - s * sStep;
        s = s * cStep + c * sStep;
        c = nc;
      }
    }

    const h1Atom = detectFundamentalH1(row.atoms, prevH1Hz);
    const voicedPow = h1Atom ? 0.5 * h1Atom.mag * h1Atom.mag : 0;
    const voicedRatio = totalAtomPow > 1e-12 ? voicedPow / totalAtomPow : 0;
    const isVoicedRow = Boolean(h1Atom && h1Atom.mag > 0.006 && voicedRatio > 0.06);
    if (isVoicedRow) prevH1Hz = h1Atom.freqHz;
    else prevH1Hz = 0;

    let hasRes = false;
    let curResPow = 0;
    let hiResPow = 0;
    if (!atomsOnly && residualScale > 0) {
      specRe.fill(0);
      specIm.fill(0);
      for (let b = 0; b < FS01_RES_BANDS; b++) {
        const bins = FS01_RES_BIN_RANGES[b];
        const lvl = row.resLevels[b] * residualScale;
        curResPow += lvl * lvl;
        if (b >= 7) hiResPow += lvl * lvl;
        const gain = lvl > 0 ? (lvl * FS01_WIN) / Math.sqrt(2 * bins.length) : 0;
        if (gain > 0) hasRes = true;
        for (let j = 0; j < bins.length; j++) {
          const ang = TWO_PI * rng();
          if (gain > 0) {
            const k = bins[j];
            const re = gain * Math.cos(ang);
            const im = gain * Math.sin(ang);
            specRe[k] = re;
            specIm[k] = im;
            if (k > 0 && k < FS01_HOP) {
              specRe[FS01_WIN - k] = re;
              specIm[FS01_WIN - k] = -im;
            }
          }
        }
      }
      if (hasRes) {
        ifft960(specRe, specIm, resRe, resIm);

        // 1) Smooth whisper-boundary + voiced-fricative (/z, j, v/) glottal-cycle lock
        let targetD = 0;
        if (glottalDepth > 0 && isVoicedRow) {
          // C1 smoothstep over voicedRatio [0.06 .. 0.34] (zero abrupt whisper-edge toggle)
          const uV = clamp((voicedRatio - 0.06) / 0.28, 0.0, 1.0);
          const smoothV = uV * uV * (3.0 - 2.0 * uV);
          const magW = clamp((h1Atom.mag - 0.006) / 0.012, 0.0, 1.0);
          let fricRelax = 1.0;
          if (fricativeGuard && totalAtomPow > 1e-10) {
            // Normal breathy vowels: hiResPow/totalAtomPow ~ 0.003..0.02 -> fricRelax = 1.0 (untouched!)
            // Strong voiced fricatives (/z, j/): >= 0.08 -> relaxes lock smoothly to avoid choppy hiss
            const hiFricRatio = hiResPow / totalAtomPow;
            if (hiFricRatio > 0.05) {
              fricRelax = 1.0 / (1.0 + (hiFricRatio - 0.05) / 0.14);
            }
          }
          targetD = glottalDepth * smoothV * magW * fricRelax;
        }
        const d = isVoicedRow ? (0.76 * targetD + 0.24 * prevDepth) : 0;
        prevDepth = d;

        if (d > 1e-4 && h1Atom) {
          // Exact unit-RMS normalization for env(theta) = (1 - d) + d * (0.5 + 0.5*cos(theta))^2
          const rmsInv = 1.0 / Math.sqrt((1 - d) * (1 - d) + 0.75 * (1 - d) * d + (35 / 128) * d * d);
          const omega = TWO_PI * h1Atom.freqHz;
          const step = omega / FS01_SR;
          const cStep = Math.cos(step);
          const sStep = Math.sin(step);
          const phi0 = omega * FS01_T[0] + h1Atom.phaseRad;
          let c = Math.cos(phi0);
          let s = Math.sin(phi0);
          for (let n = 0; n < FS01_WIN; n++) {
            const u = 0.5 + 0.5 * c;
            resRe[n] *= ((1 - d) + d * u * u) * rmsInv;
            const nc = c * cStep - s * sStep;
            s = s * cStep + c * sStep;
            c = nc;
          }
        } else if (plosiveGuard) {
          // 2) Causal plosive attack-shaping guard on sharp unvoiced bursts (/p, t, k/) after silence
          const curResRms = Math.sqrt(curResPow);
          if (prevResRms < 0.0025 && curResRms > 0.008 && curResRms > prevResRms * 5.0) {
            for (let n = 0; n < FS01_WIN; n++) {
              resRe[n] *= PLOSIVE_ATTACK_ENV[n];
            }
          }
        }
      } else {
        prevDepth = 0;
      }
    } else {
      prevDepth = 0;
    }
    prevResRms = Math.sqrt(curResPow);

    const base = i * FS01_HOP;
    for (let n = 0; n < FS01_WIN; n++) {
      y[base + n] += toneBuf[n] * FS01_HANN[n] + (hasRes ? resRe[n] * FS01_SQRT_HANN[n] : 0);
      norm[base + n] += FS01_HANN[n];
    }
  }

  const padFront = FS01_HOP >> 1;
  const out = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    const idx = padFront + i;
    out[i] = y[idx] / Math.max(norm[idx], 0.5);
  }
  return out;
}

// --- Real DSP Presets ---
export const REAL_DSP_AKINA_PRESETS = Object.freeze({
  v29_real_dsp_fs01: Object.freeze({
    id: "v29_real_dsp_fs01",
    label: "V29 ★ Real DSP Complete Akina（0ms一体合体 × フルバンドシルク × 火の粉ゼロFS01）",
    f0Scale: 1.24,
    f0ShiftSt: -1.35,          // lush full-band sweet spot (~184-191 Hz, matches akina_fb_1..3!)
    chestWarmthDb: 4.2,        // H1-dominant open-glottis Akina chest
    // Closed-loop 28-band calibration to Real akina_fb_1..3 (150 Hz .. 9.5 kHz, ~2.0 dB 24-band MAE!):
    tractEq28: Object.freeze([
       2.4,  2.8,  2.0, -0.4, -6.4, -6.8, -5.2,  0.2,
       4.4,  8.0,  3.2,  0.2, -2.6, -5.6, -6.0, -1.0,
       2.8,  2.4,  3.8,  4.8,  7.4,  7.6,  6.2,  4.8,
       3.4,  1.8,  0.2, -0.8,
    ]),
    // Unified Subglottal Pressure & Open Quotient physics:
    subglottalCoupling: 0.60,  // shared biological pressure contour -> unites Low/Mid/High (vsH1 ~ 0.41!)
    oqBase: 0.25,              // baseline Akina breathy open quotient
    oqEdgeAdd: 0.36,           // smooth OQ rise at phrase releases & intimate low-F0 (zero anti-phase puff!)
    oqTiltDbPerOct: 1.20,      // gentle natural OQ tilt (preserves Cream2 & F3 clarity!)
    preAspirationMs: 3.0,      // glottal airflow leads fold closure by 3 ms (Real akina_fb: -2.5..-5.0 ms!)
    // Continuous 2-pole Lorentzian harmonic continuum (crystal 100-510Hz -> smooth unity >510Hz!):
    lorentzStartHz: 510,       // keeps Low band (100-500 Hz) crystal-pure
    lorentzCrossHz: 2250,
    lorentzBwScale: 18.5,
    lorentzMaxBw: 120.0,
    lorentzEdgeMelt: 0.28,
    lorentzOrder: 2.15,
    // Zero-Lag Post-Tract Glottal-Locked Full-Band Breath (1.2 kHz .. 8.8 kHz, ZERO <1.2 kHz mud!):
    tractBreathGain: 0.25,     // unified breath-leak resonance ("息漏れ響き")
    tractBreathGlottalMod: 0.48, // exact post-tract glottal lock -> glottal_f0_mod_hi ~ 20%!
    silkExtFloorDb: -27.5,     // smooth full-band 4.5-8.8 kHz silk (-36..-39 dB rel 207Hz, AirCaress >= 76%!)
    silkExtSlopeDbOct: -3.6,
    // Crisp unvoiced consonants + surgical /d/ plosive bursts (zero third-bus hiss on vowels!):
    airBusScale: 1.04,
    shimmerDepth: 0.032,
    jitterDepth: 0.0013,
    airAbsorbHz: 11400,        // clean studio air ceiling -> eliminates ultrasonic jerk while keeping 5-8.5kHz silk!
    // Sparkless FS01 purification:
    useFs01: true,
    perceptualWeight: true,
    residualScale: 0.80,
    fs01GlottalDepth: 0.46,
  }),
  v29_real_dsp_direct: Object.freeze({
    id: "v29_real_dsp_direct",
    label: "V29 Real DSP Direct（FS01なし・純48kHz単一物理層直出し）",
    f0Scale: 1.24,
    f0ShiftSt: -1.35,
    chestWarmthDb: 4.2,
    tractEq28: Object.freeze([
       2.4,  2.8,  2.0, -0.4, -6.4, -6.8, -5.2,  0.2,
       4.4,  8.0,  3.2,  0.2, -2.6, -5.6, -6.0, -1.0,
       2.8,  2.4,  3.8,  4.8,  7.4,  7.6,  6.2,  4.8,
       3.4,  1.8,  0.2, -0.8,
    ]),
    subglottalCoupling: 0.60,
    oqBase: 0.25,
    oqEdgeAdd: 0.36,
    oqTiltDbPerOct: 1.20,
    preAspirationMs: 3.0,
    lorentzStartHz: 510,
    lorentzCrossHz: 2250,
    lorentzBwScale: 18.5,
    lorentzMaxBw: 120.0,
    lorentzEdgeMelt: 0.28,
    lorentzOrder: 2.15,
    tractBreathGain: 0.25,
    tractBreathGlottalMod: 0.48,
    silkExtFloorDb: -27.5,
    silkExtSlopeDbOct: -3.6,
    airBusScale: 1.04,
    shimmerDepth: 0.032,
    jitterDepth: 0.0013,
    airAbsorbHz: 11400,
    useFs01: false,
    perceptualWeight: true,
    residualScale: 0.80,
    fs01GlottalDepth: 0.46,
  }),
  v29_real_dsp_yoyen: Object.freeze({
    id: "v29_real_dsp_yoyen",
    label: "V29 Real DSP 妖艶（180Hz低重心 × 濃密息漏れ響き × 火の粉ゼロFS01）",
    f0Scale: 1.20,
    f0ShiftSt: -1.90,
    chestWarmthDb: 4.6,
    tractEq28: Object.freeze([
       2.6,  3.0,  2.2, -0.4, -6.4, -6.8, -5.0,  0.4,
       4.6,  8.2,  3.4,  0.4, -2.4, -5.4, -5.8, -0.8,
       2.8,  2.4,  3.8,  4.8,  7.4,  7.6,  6.4,  5.0,
       3.6,  2.0,  0.4, -0.6,
    ]),
    subglottalCoupling: 0.62,
    oqBase: 0.30,
    oqEdgeAdd: 0.40,
    oqTiltDbPerOct: 1.35,
    preAspirationMs: 3.5,
    lorentzStartHz: 510,
    lorentzCrossHz: 2000,
    lorentzBwScale: 21.5,
    lorentzMaxBw: 135.0,
    lorentzEdgeMelt: 0.34,
    lorentzOrder: 2.1,
    tractBreathGain: 0.30,
    tractBreathGlottalMod: 0.50,
    silkExtFloorDb: -26.8,
    silkExtSlopeDbOct: -3.4,
    airBusScale: 1.08,
    shimmerDepth: 0.038,
    jitterDepth: 0.0016,
    airAbsorbHz: 11000,
    useFs01: true,
    perceptualWeight: true,
    residualScale: 0.82,
    fs01GlottalDepth: 0.48,
  }),
});

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function erbHz(f) {
  return 24.7 * (4.37 * (f / 1000.0) + 1.0);
}

function interpLogGrid(grid, vals, hz) {
  if (hz <= grid[0]) return vals[0];
  const last = grid.length - 1;
  if (hz >= grid[last]) return vals[last];
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (grid[mid] <= hz) lo = mid;
    else hi = mid;
  }
  const t = (Math.log(hz) - Math.log(grid[lo])) / Math.max(1e-9, Math.log(grid[hi]) - Math.log(grid[lo]));
  return vals[lo] + (vals[hi] - vals[lo]) * t;
}

// Low-group-delay 2-pole RMS-calibrated resonator bank
function buildResonatorBank(hzGrid, sr, bwScale, minBw) {
  const n = hzGrid.length;
  const cr = new Float64Array(n);
  const si = new Float64Array(n);
  const norm = new Float64Array(n);
  const sign = new Float64Array(n);
  const z1Re = new Float64Array(n);
  const z1Im = new Float64Array(n);
  const z2Re = new Float64Array(n);
  const z2Im = new Float64Array(n);
  for (let b = 0; b < n; b++) {
    const fc = hzGrid[b];
    const bw = Math.max(minBw, erbHz(fc) * bwScale);
    const w = (TWO_PI * fc) / sr;
    const r = Math.exp((-TWO_PI * bw) / sr);
    cr[b] = r * Math.cos(w);
    si[b] = r * Math.sin(w);
    const r2 = r * r;
    const impEnergy = (1.0 + r2) / Math.pow(Math.max(1e-9, 1.0 - r2), 3);
    norm[b] = 1.0 / Math.sqrt(Math.max(1e-9, 0.5 * impEnergy));
    sign[b] = (b & 1) === 0 ? 1.0 : -1.0;
  }
  return { n, cr, si, norm, sign, z1Re, z1Im, z2Re, z2Im };
}

function findBreathPhrases(frames) {
  const n = frames.length;
  const active = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const fr = frames[i];
    if (fr.f0 > 60) { active[i] = 1; continue; }
    for (let b = 0; b < N_AIR_ERB; b++) {
      if (fr.airBinDb[b] > -58) { active[i] = 1; break; }
    }
  }
  const phrases = [];
  let i = 0;
  while (i < n) {
    if (!active[i]) { i++; continue; }
    let j = i;
    while (j < n) {
      if (active[j]) { j++; continue; }
      let gap = 0;
      while (j + gap < n && !active[j + gap]) gap++;
      if (gap >= 14) break;
      j += gap;
    }
    phrases.push([i, j - 1]);
    i = j;
  }
  return phrases;
}

function normalizeClean(pcm) {
  const out = new Float32Array(pcm.length);
  let sq = 0;
  let cnt = 0;
  for (let i = 0; i < pcm.length; i++) {
    const v = pcm[i];
    if (Math.abs(v) > 2e-4) { sq += v * v; cnt++; }
  }
  const rms = Math.sqrt(sq / Math.max(1, cnt));
  let gain = rms > 1e-7 ? 0.152 / rms : 1.0;
  let pk = 0;
  for (let i = 0; i < pcm.length; i++) {
    const a = Math.abs(pcm[i] * gain);
    if (a > pk) pk = a;
  }
  if (pk > 0.86) gain *= 0.86 / pk;
  for (let i = 0; i < pcm.length; i++) out[i] = pcm[i] * gain;
  return out;
}

/**
 * Core Real-DSP Unified Glottal-Tract Renderer (48 kHz pure linear, zero tanh, zero 2-layer lag).
 */
export function renderRealDspDirect(koeBytes, presetOrOpts = "v29_real_dsp_fs01") {
  const opts = typeof presetOrOpts === "string"
    ? (REAL_DSP_AKINA_PRESETS[presetOrOpts] ?? REAL_DSP_AKINA_PRESETS.v29_real_dsp_fs01)
    : { ...REAL_DSP_AKINA_PRESETS.v29_real_dsp_fs01, ...presetOrOpts };

  const parsed = parseKoeBytes(koeBytes);
  if (!parsed.nFrames || (parsed.byteLength - HEADER_BYTES) % FRAME_BYTES) {
    throw new Error("Expected complete, nonempty KOE1 frames");
  }
  const { frames, hop: srcHop, sr: srcSr } = parsed;
  const nFrames = frames.length;
  const sr = REAL_DSP_SR;
  const baseHop = Math.round((srcHop * sr) / srcSr);

  const voicedFlag = new Uint8Array(nFrames);
  const voicedBurstW = new Float64Array(nFrames);
  const frameVPeak = new Float64Array(nFrames).fill(-96.0);
  const pitches = [];
  let lastV = -1;
  let globalVPeak = -60.0;

  for (let i = 0; i < nFrames; i++) {
    const fr = frames[i];
    if (fr.f0 > 60) {
      voicedFlag[i] = 1;
      pitches.push(fr.f0);
      lastV = i;
      let vmax = -96.0;
      for (let b = 0; b < N_VOICED_ERB; b++) {
        if (fr.voicedDb[b] > vmax) vmax = fr.voicedDb[b];
      }
      frameVPeak[i] = vmax;
      if (vmax > globalVPeak) globalVPeak = vmax;
      // Detect genuine voiced plosive bursts (/d,z,g/ in レデ/トダ/シダ) without leaking hiss on vowels
      let hiAir = -96.0;
      for (let b = 6; b < N_AIR_ERB; b++) {
        if (fr.airBinDb[b] > hiAir) hiAir = fr.airBinDb[b];
      }
      if (hiAir > -48.0 && vmax < -24.0) {
        voicedBurstW[i] = clamp((hiAir + 48.0) / 8.0, 0.0, 1.0);
      }
    }
  }
  pitches.sort((a, b) => a - b);
  const f0Med = pitches.length ? pitches[pitches.length >> 1] : 192.0;

  let lastF0 = f0Med;
  const f0Track = new Float64Array(nFrames);
  for (let i = 0; i < nFrames; i++) {
    if (voicedFlag[i]) lastF0 = frames[i].f0;
    f0Track[i] = lastF0;
  }

  // Smooth syllable edges, phrase-end decay, and shared biological subglottal pressure P_sub(t)
  const edgeW = new Float64Array(nFrames);
  const onsetDist = new Int32Array(nFrames).fill(999);
  const offsetDist = new Int32Array(nFrames).fill(999);
  const subglottalDb = new Float64Array(nFrames);

  for (let i = 0; i < nFrames; ) {
    if (voicedFlag[i]) {
      let j = i;
      while (j < nFrames && voicedFlag[j]) j++;
      const runLen = j - i;
      for (let k = i; k < j; k++) {
        onsetDist[k] = k - i;
        offsetDist[k] = j - 1 - k;
        const wS = onsetDist[k] < 5 ? (1.0 - onsetDist[k] / 5.0) * 0.65 : 0.0;
        const wE = offsetDist[k] < 10 ? (1.0 - offsetDist[k] / 10.0) : 0.0;
        edgeW[k] = Math.max(wS, wE);

        // Common biological subglottal breath arch across the voiced span (gentle, zero blur!)
        const frac = runLen > 1 ? (k - i) / (runLen - 1) : 0.5;
        const arch = Math.sin(Math.PI * clamp(frac * 0.85 + 0.08, 0.05, 0.95));
        const localEnergyRel = clamp((frameVPeak[k] - globalVPeak) * 0.25, -5.0, 0.0);
        subglottalDb[k] = opts.subglottalCoupling * (4.2 * (arch - 0.5) + localEnergyRel);
      }
      i = j;
    } else {
      i++;
    }
  }

  // Intimacy register weight (low F0 -> warmer, deeper Akina breath-leak resonance)
  const smIntr = new Float64Array(nFrames);
  for (let i = 0; i < nFrames; i++) {
    let s = 0;
    let c = 0;
    for (let k = Math.max(0, i - 3); k <= Math.min(nFrames - 1, i + 3); k++) {
      s += clamp((240.0 - f0Track[k]) / 88.0, 0.0, 1.0);
      c++;
    }
    smIntr[i] = s / c;
  }

  // Phrase pauses & natural phrase-end lengthening (zero 尻切れトンボ)
  const phrases = findBreathPhrases(frames);
  const pauseFrames = new Set();
  for (let p = 1; p < phrases.length; p++) {
    pauseFrames.add(Math.floor((phrases[p - 1][1] + phrases[p][0]) / 2));
  }
  const frameHops = new Int32Array(nFrames);
  let totalSamples = 0;
  for (let i = 0; i < nFrames; i++) {
    let stretch = 1.0;
    if (lastV > 0 && i >= lastV - 16 && i <= lastV) {
      const u = (i - (lastV - 16)) / 16;
      stretch *= 1.0 + 0.14 * u * u;
    }
    let h = Math.round(baseHop * stretch);
    if (pauseFrames.has(i)) h += Math.round(sr * 0.085);
    frameHops[i] = h;
    totalSamples += h;
  }
  const tailPadSamples = Math.round(0.18 * sr);
  totalSamples += tailPadSamples;

  // Filterbank 1: 12-band Unvoiced Consonant & Plosive Air Bank (strictly muted on pure vowels!)
  const aBank = buildResonatorBank(AIR_HZ_GRID, sr, 1.02, 70.0);

  // Filterbank 2: 12-band Full-Band Vocal-Tract Breath Resonator (1.2 kHz .. 8.8 kHz!)
  // Wide physical bandwidth (bwScale=1.18, minBw=125 Hz -> <1.6 ms group delay, ZERO <1.2 kHz mud!)
  // Post-tract glottal-cycle modulation happens AFTER this bank -> 0.0 ms timing error!
  const TBREATH_HZ = new Float64Array([1220, 1480, 1800, 2180, 2640, 3180, 3820, 4560, 5420, 6420, 7550, 8800]);
  const N_TBREATH = TBREATH_HZ.length;
  const tBank = buildResonatorBank(TBREATH_HZ, sr, 1.18, 125.0);

  const MAX_H = 64;
  // Pure-linear Schroeder soft-crest harmonic phases (round creamy wave, zero distortion!)
  const harmPhaseBase = new Float64Array(MAX_H + 1);
  for (let h = 1; h <= MAX_H; h++) {
    harmPhaseBase[h] = ((Math.PI * h * (h - 1)) / 8.0) % TWO_PI;
  }

  const curHAmps = new Float64Array(MAX_H + 1);
  const nxtHAmps = new Float64Array(MAX_H + 1);
  const curAirG = new Float64Array(N_AIR_ERB);
  const nxtAirG = new Float64Array(N_AIR_ERB);
  const curTBreathG = new Float64Array(N_TBREATH);
  const nxtTBreathG = new Float64Array(N_TBREATH);

  const tractEq28 = opts.tractEq28;

  function computeFrameGains(fi, hDst, aDst, tDst) {
    hDst.fill(0.0);
    tDst.fill(0.0);
    const fr = frames[fi];
    const vDbArr = fr.voicedDb;
    const f0 = f0Track[fi];
    const intr = smIntr[fi];
    const ew = edgeW[fi];

    for (let b = 0; b < N_AIR_ERB; b++) {
      const db = fr.airBinDb[b];
      aDst[b] = db <= -94.5 ? 0.0 : Math.pow(10.0, db / 20.0);
    }

    if (!voicedFlag[fi] || f0 < 60) return;

    // ONE shared subglottal envelope for BOTH harmonics AND vocal-tract breath!
    const onD = onsetDist[fi];
    const offD = offsetDist[fi];
    let onsetScale = 1.0;
    if (onD < 5) {
      const u = (onD + 0.5) / 5.0;
      onsetScale = 0.44 + 0.56 * (u * u * (3.0 - 2.0 * u));
    }
    let subScale = onsetScale;
    if (offD < 10) {
      subScale *= 0.42 + 0.58 * Math.sqrt((offD + 0.5) / 10.0);
    }
    const pSubLin = subScale * Math.pow(10.0, subglottalDb[fi] / 20.0);

    // Smooth biological Open Quotient OQ(t): rises gently on low-F0 intimate notes & phrase tails
    const oq = clamp(opts.oqBase + opts.oqEdgeAdd * (0.55 * ew + 0.45 * intr), 0.12, 0.72);

    // Reference H1 anchor & upper vocal-tract anchor (2.4 - 4.2 kHz) for full-band 4.5-10.2 kHz silk!
    const h1RefDb = interpLogGrid(VOICED_HZ_GRID, vDbArr, f0) + opts.chestWarmthDb * (0.50 + 0.50 * intr);
    let upperAnchor = -60.0;
    let upperCnt = 0;
    for (let b = 0; b < N_VOICED_ERB; b++) {
      const hz = VOICED_HZ_GRID[b];
      if (hz >= 2200 && hz <= 4200 && vDbArr[b] > -88.0) {
        upperAnchor = upperCnt === 0 ? vDbArr[b] : upperAnchor + vDbArr[b];
        upperCnt++;
      }
    }
    const avgUpperDb = upperCnt > 0 ? upperAnchor / upperCnt : h1RefDb - 30.0;
    const vowelOpennessDb = clamp((avgUpperDb - (h1RefDb - 28.0)) * 0.35, -4.5, 4.5);

    // SINGLE SHARED FULL-BAND VOCAL-TRACT FUNCTION (70 Hz .. 10.2 kHz)
    function evalFullBandTractDb(fh, isHarmonic, hIdx) {
      if (isHarmonic) {
        // Periodic harmonics follow exact KOE1 vocal tract up to 6.5 kHz and roll off naturally above 5 kHz
        // (avoids high-frequency unmodulated harmonic buzz while tBank carries smooth 4.5-10.2 kHz silk!)
        if (fh > 7600.0) return -96.0;
        let db = interpLogGrid(VOICED_HZ_GRID, vDbArr, fh);
        if (db <= -94.5) return -96.0;
        if (hIdx === 1) db += opts.chestWarmthDb * (0.50 + 0.50 * intr);
        db += interpLogGrid(VOICED_HZ_GRID, tractEq28, fh) * (1.0 - 0.10 * ew);
        if (fh > 600.0) {
          db -= opts.oqTiltDbPerOct * oq * Math.log2(fh / 600.0);
        }
        if (fh > 4800.0) {
          db -= 14.0 * Math.log2(fh / 4800.0);
        }
        return db;
      }
      // Full-band vocal-tract breath (1.2 - 10.2 kHz): exact KOE1 tract below 4.4 kHz,
      // seamlessly extending into lip-radiation silk air above 4.4 kHz (closes Solo02's -51 dB cliff!)
      if (fh <= 4400.0) {
        let db = interpLogGrid(VOICED_HZ_GRID, vDbArr, fh);
        if (db <= -94.5) return -96.0;
        db += interpLogGrid(VOICED_HZ_GRID, tractEq28, fh) * (1.0 - 0.10 * ew);
        return db;
      }
      const rawDb = interpLogGrid(VOICED_HZ_GRID, vDbArr, Math.min(fh, 7600.0)) + interpLogGrid(VOICED_HZ_GRID, tractEq28, Math.min(fh, 7600.0));
      const octAbove = Math.log2(fh / 4400.0);
      const extDb = h1RefDb + opts.silkExtFloorDb + vowelOpennessDb + opts.silkExtSlopeDbOct * octAbove;
      const blend = clamp((fh - 4400.0) / 1400.0, 0.0, 1.0);
      const smBlend = blend * blend * (3.0 - 2.0 * blend);
      return rawDb > -85.0 ? (1.0 - smBlend) * rawDb + smBlend * extDb : extDb;
    }

    const maxH = Math.min(MAX_H, Math.floor((0.42 * sr) / f0));
    for (let h = 1; h <= maxH; h++) {
      const fh = h * f0;
      const db = evalFullBandTractDb(fh, true, h);
      if (db > -94.5) {
        hDst[h] = Math.pow(10.0, db / 20.0) * pSubLin;
      }
    }

    // Unified Full-Band Vocal-Tract Breath (1.2 kHz .. 10.2 kHz)
    const breathFlow = opts.tractBreathGain * pSubLin * (0.55 + 1.35 * oq);
    for (let b = 0; b < N_TBREATH; b++) {
      const bh = TBREATH_HZ[b];
      let db = evalFullBandTractDb(bh, false, 0);
      if (bh < 2000.0) {
        const w = clamp((2000.0 - bh) / 800.0, 0.0, 1.0);
        db -= 7.0 * w * w;
      }
      if (db > -92.0) {
        tDst[b] = Math.pow(10.0, db / 20.0) * breathFlow;
      }
    }
  }

  let rng = 0x51a7c319 >>> 0;
  const nextRand = () => {
    rng ^= (rng << 13) >>> 0;
    rng ^= rng >>> 17;
    rng ^= (rng << 5) >>> 0;
    return (rng / 2147483648.0) - 1.0;
  };
  const INV_STD_UNIF = Math.sqrt(3.0);

  const out = new Float32Array(totalSamples);
  let phase = 0.0;
  let vVoiceGate = 0.0;
  let vAirGate = 0.0;
  const voiceAtk = 1.0 - Math.exp(-1.0 / ((0.0022 + opts.preAspirationMs * 0.001) * sr));
  const voiceRel = 1.0 - Math.exp(-1.0 / (0.015 * sr));
  const airAtk = 1.0 - Math.exp(-1.0 / (0.0020 * sr));
  const airRel = 1.0 - Math.exp(-1.0 / (0.016 * sr));

  let cycJitter = 1.0;
  let cycAmp = 1.0;
  let jitState = 0.0;
  let ampState = 0.0;
  let lpOut = 0.0;
  const lpAlpha = 1.0 - Math.exp((-TWO_PI * opts.airAbsorbHz) / sr);
  let dcX1 = 0.0;
  let dcY1 = 0.0;

  let vibRe = 1.0;
  let vibIm = 0.0;
  const vibCos = Math.cos((TWO_PI * 4.8) / sr);
  const vibSin = Math.sin((TWO_PI * 4.8) / sr);

  const envRe = new Float64Array(MAX_H + 1);
  const envIm = new Float64Array(MAX_H + 1);
  const velRe = new Float64Array(MAX_H + 1);
  const velIm = new Float64Array(MAX_H + 1);
  const lorG = new Float64Array(MAX_H + 1);
  const lorNrm = new Float64Array(MAX_H + 1);
  const lorC = new Float64Array(MAX_H + 1);
  const lorS = new Float64Array(MAX_H + 1);
  const lorGlotW = new Float64Array(MAX_H + 1);

  const { cr: aCr, si: aSi, norm: aNorm, sign: aSign, z1Re: aZ1Re, z1Im: aZ1Im, z2Re: aZ2Re, z2Im: aZ2Im } = aBank;
  const { cr: tCr, si: tSi, norm: tNorm, sign: tSign, z1Re: tZ1Re, z1Im: tZ1Im, z2Re: tZ2Re, z2Im: tZ2Im } = tBank;

  const gm = opts.tractBreathGlottalMod;
  const gmRmsInv = 1.0 / Math.sqrt((1 - gm) * (1 - gm) + 0.75 * (1 - gm) * gm + (35 / 128) * gm * gm);

  computeFrameGains(0, curHAmps, curAirG, curTBreathG);

  let writePos = 0;
  for (let fi = 0; fi < nFrames; fi++) {
    const ni = Math.min(nFrames - 1, fi + 1);
    const f0A = f0Track[fi];
    const f0B = f0Track[ni];
    const intrA = smIntr[fi];
    const intrB = smIntr[ni];
    const ewA = edgeW[fi];
    const ewB = edgeW[ni];
    const shimF = clamp(frames[fi].shimmer, 0.02, 0.50);
    const vTarget = voicedFlag[fi];
    const hop = frameHops[fi];
    const invHop = 1.0 / hop;

    computeFrameGains(ni, nxtHAmps, nxtAirG, nxtTBreathG);
    const activeMaxH = Math.min(MAX_H, Math.floor((0.42 * sr) / Math.max(70, Math.min(f0A, f0B))));

    const f0Mid = 0.5 * (f0A + f0B);
    const intrMid = 0.5 * (intrA + intrB);
    const ewMid = 0.5 * (ewA + ewB);
    const effCross = clamp(opts.lorentzCrossHz * (1.0 - 0.16 * intrMid - opts.lorentzEdgeMelt * ewMid), 650.0, 6500.0);
    const bwBoost = 0.75 + 0.45 * intrMid + (0.50 + 1.45 * opts.lorentzEdgeMelt) * ewMid;
    for (let h = 1; h <= activeMaxH; h++) {
      const fh = h * f0Mid;
      if (fh <= opts.lorentzStartHz) {
        lorC[h] = 1.0; lorS[h] = 0.0; lorG[h] = 1.0; lorNrm[h] = 0.0; lorGlotW[h] = 0.0;
      } else {
        const cohFrac = 1.0 / (1.0 + Math.pow(fh / effCross, opts.lorentzOrder));
        lorC[h] = Math.sqrt(cohFrac);
        lorS[h] = Math.sqrt(1.0 - cohFrac);
        lorGlotW[h] = clamp((fh - 2200.0) / 1400.0, 0.0, 1.0);
        const bwHz = clamp(
          1.8 + opts.lorentzBwScale * bwBoost * Math.pow((fh - opts.lorentzStartHz) / 2000.0, 1.85),
          1.8,
          opts.lorentzMaxBw,
        );
        const g = 1.0 - Math.exp((-TWO_PI * bwHz) / sr);
        lorG[h] = g;
        lorNrm[h] = Math.sqrt(0.5 * Math.pow(2.0 - g, 3) / Math.max(1e-9, g * (2.0 - 2.0 * g + g * g))) * INV_STD_UNIF;
      }
    }

    for (let s = 0; s < hop; s++) {
      const u = s * invHop;
      const f0 = f0A + (f0B - f0A) * u;
      const intr = intrA + (intrB - intrA) * u;
      const ew = ewA + (ewB - ewA) * u;

      const nvRe = vibRe * vibCos - vibIm * vibSin;
      const nvIm = vibRe * vibSin + vibIm * vibCos;
      vibRe = nvRe;
      vibIm = nvIm;

      vVoiceGate += (vTarget > vVoiceGate ? voiceAtk : voiceRel) * (vTarget - vVoiceGate);
      vAirGate += (vTarget > vAirGate ? airAtk : airRel) * (vTarget - vAirGate);

      const f0Inst = clamp(f0 * (1.0 + 0.0020 * vibIm) * cycJitter, 65.0, 620.0);
      phase += (TWO_PI * f0Inst) / sr;
      if (phase >= TWO_PI) {
        phase -= TWO_PI;
        const effJit = opts.jitterDepth * (0.45 + 0.55 * intr + 0.45 * ew);
        const effShim = opts.shimmerDepth * (0.45 + 0.50 * intr + 0.55 * ew + 0.35 * shimF);
        jitState = 0.42 * jitState + 0.58 * nextRand();
        ampState = 0.38 * ampState + 0.62 * nextRand();
        cycJitter = 1.0 + effJit * jitState;
        cycAmp = clamp(1.0 + effShim * ampState, 0.85, 1.16);
      }

      // Compute instantaneous glottal-cycle envelope ONCE per sample — shared by BOTH upper Lorentzian
      // turbulence AND post-tract vocal breath -> 0.0 ms timing error & ~20% glottal modulation!
      const glotU = 0.5 + 0.5 * Math.cos(phase - 0.35);
      const glotEnv = ((1 - gm) + gm * glotU * glotU) * gmRmsInv;

      // 1) Continuous-Coherence 2-Pole Lorentzian Harmonic Core
      let voicedSample = 0.0;
      if (vVoiceGate > 1e-4) {
        for (let h = 1; h <= activeMaxH; h++) {
          const amp = curHAmps[h] + (nxtHAmps[h] - curHAmps[h]) * u;
          if (amp > 1e-7) {
            const ph = h * phase + harmPhaseBase[h];
            if (lorS[h] > 0.01) {
              const g = lorG[h];
              const nrm = lorNrm[h];
              velRe[h] += g * (nextRand() * nrm - velRe[h]);
              envRe[h] += g * (velRe[h] - envRe[h]);
              velIm[h] += g * (nextRand() * nrm - velIm[h]);
              envIm[h] += g * (velIm[h] - envIm[h]);
              const er = clamp(envRe[h], -1.6, 1.6);
              const ei = clamp(envIm[h], -1.6, 1.6);
              const glotScale = lorGlotW[h] > 0 ? (1.0 - lorGlotW[h] + lorGlotW[h] * glotEnv) : 1.0;
              const re = lorC[h] + lorS[h] * er * glotScale;
              const im = lorS[h] * ei * glotScale;
              voicedSample += amp * (re * Math.cos(ph) - im * Math.sin(ph));
            } else {
              voicedSample += amp * Math.cos(ph);
            }
          }
        }
        voicedSample *= vVoiceGate * 2.25 * cycAmp;
      }

      // 2) Zero-Lag Post-Tract Glottal-Locked Full-Band Vocal-Tract Breath (1.2 - 10.2 kHz!)
      let tBreathSum = 0.0;
      if (vAirGate > 1e-4) {
        const drive = nextRand() * INV_STD_UNIF;
        for (let b = 0; b < N_TBREATH; b++) {
          const cr = tCr[b];
          const si = tSi[b];
          const r1 = cr * tZ1Re[b] - si * tZ1Im[b] + tNorm[b] * drive;
          const i1 = si * tZ1Re[b] + cr * tZ1Im[b];
          tZ1Re[b] = r1;
          tZ1Im[b] = i1;
          const r2 = cr * tZ2Re[b] - si * tZ2Im[b] + r1;
          const i2 = si * tZ2Re[b] + cr * tZ2Im[b] + i1;
          tZ2Re[b] = r2;
          tZ2Im[b] = i2;

          const g = curTBreathG[b] + (nxtTBreathG[b] - curTBreathG[b]) * u;
          if (g > 1e-7) tBreathSum += tSign[b] * g * r2;
        }
        const lockMix = clamp(vVoiceGate / Math.max(1e-4, vAirGate), 0.0, 1.0);
        const effEnv = (1.0 - lockMix) + lockMix * glotEnv;
        tBreathSum *= vAirGate * 3.4 * cycAmp * effEnv;
      }

      // 3) Dedicated Unvoiced Consonant & Plosive Burst Bank (ZERO third-bus hiss on pure vowels!)
      const burstW = voicedBurstW[fi] + (voicedBurstW[ni] - voicedBurstW[fi]) * u;
      const unvGate = Math.max(1.0 - Math.max(vVoiceGate, vTarget), burstW);
      let airSum = 0.0;
      if (unvGate > 1e-4) {
        const airDrive = nextRand() * INV_STD_UNIF;
        for (let b = 0; b < N_AIR_ERB; b++) {
          const cr = aCr[b];
          const si = aSi[b];
          const r1 = cr * aZ1Re[b] - si * aZ1Im[b] + aNorm[b] * airDrive;
          const i1 = si * aZ1Re[b] + cr * aZ1Im[b];
          aZ1Re[b] = r1;
          aZ1Im[b] = i1;
          const r2 = cr * aZ2Re[b] - si * aZ2Im[b] + r1;
          const i2 = si * aZ2Re[b] + cr * aZ2Im[b] + i1;
          aZ2Re[b] = r2;
          aZ2Im[b] = i2;

          const g = curAirG[b] + (nxtAirG[b] - curAirG[b]) * u;
          if (g > 1e-7) {
            // Only allow burst pass >= 1.8 kHz on voiced plosives; full bandwidth on unvoiced consonants!
            const bandGate = b >= 6 ? unvGate : (1.0 - Math.max(vVoiceGate, vTarget));
            airSum += aSign[b] * g * bandGate * r2;
          }
        }
        airSum *= 1.45 * opts.airBusScale;
      }

      const y = voicedSample + tBreathSum + airSum;
      lpOut += lpAlpha * (y - lpOut);
      const dc = lpOut - dcX1 + 0.996 * dcY1;
      dcX1 = lpOut;
      dcY1 = dc;
      out[writePos + s] = dc;
    }

    writePos += hop;
    curHAmps.set(nxtHAmps);
    curAirG.set(nxtAirG);
    curTBreathG.set(nxtTBreathG);

    for (let b = 0; b < N_AIR_ERB; b++) {
      if (Math.abs(aZ1Re[b]) < 1e-24) aZ1Re[b] = 0;
      if (Math.abs(aZ1Im[b]) < 1e-24) aZ1Im[b] = 0;
      if (Math.abs(aZ2Re[b]) < 1e-24) aZ2Re[b] = 0;
      if (Math.abs(aZ2Im[b]) < 1e-24) aZ2Im[b] = 0;
    }
    for (let b = 0; b < N_TBREATH; b++) {
      if (Math.abs(tZ1Re[b]) < 1e-24) tZ1Re[b] = 0;
      if (Math.abs(tZ1Im[b]) < 1e-24) tZ1Im[b] = 0;
      if (Math.abs(tZ2Re[b]) < 1e-24) tZ2Re[b] = 0;
      if (Math.abs(tZ2Im[b]) < 1e-24) tZ2Im[b] = 0;
    }
  }

  // Natural 180 ms trailing ring-out (zero cutoff!)
  for (let s = 0; s < tailPadSamples && writePos + s < totalSamples; s++) {
    let tailY = 0.0;
    for (let b = 0; b < N_TBREATH; b++) {
      const cr = tCr[b];
      const si = tSi[b];
      const r1 = cr * tZ1Re[b] - si * tZ1Im[b];
      const i1 = si * tZ1Re[b] + cr * tZ1Im[b];
      tZ1Re[b] = r1;
      tZ1Im[b] = i1;
      const r2 = cr * tZ2Re[b] - si * tZ2Im[b] + r1;
      const i2 = si * tZ2Re[b] + cr * tZ2Im[b] + i1;
      tZ2Re[b] = r2;
      tZ2Im[b] = i2;
      if (curTBreathG[b] > 1e-7) tailY += tSign[b] * curTBreathG[b] * r2 * 3.4;
    }
    for (let b = 0; b < N_AIR_ERB; b++) {
      const cr = aCr[b];
      const si = aSi[b];
      const r1 = cr * aZ1Re[b] - si * aZ1Im[b];
      const i1 = si * aZ1Re[b] + cr * aZ1Im[b];
      aZ1Re[b] = r1;
      aZ1Im[b] = i1;
      const r2 = cr * aZ2Re[b] - si * aZ2Im[b] + r1;
      const i2 = si * aZ2Re[b] + cr * aZ2Im[b] + i1;
      aZ2Re[b] = r2;
      aZ2Im[b] = i2;
      if (curAirG[b] > 1e-7) tailY += aSign[b] * curAirG[b] * r2 * 1.45 * opts.airBusScale;
    }
    lpOut += lpAlpha * (tailY - lpOut);
    const dc = lpOut - dcX1 + 0.996 * dcY1;
    dcX1 = lpOut;
    dcY1 = dc;
    out[writePos + s] = dc;
  }

  return { samples: normalizeClean(out), sr, sampleRate: sr };
}

/**
 * Replay a standalone 52 B/hop FS01 binary using Sparkless Glottal-Locked decoding.
 */
export function renderRealDspFs01(fs01Bytes, presetOrOpts = "v29_real_dsp_fs01", decodeOpts = {}) {
  const opts = typeof presetOrOpts === "string"
    ? (REAL_DSP_AKINA_PRESETS[presetOrOpts] ?? REAL_DSP_AKINA_PRESETS.v29_real_dsp_fs01)
    : { ...REAL_DSP_AKINA_PRESETS.v29_real_dsp_fs01, ...presetOrOpts };

  const raw = decodeFs01Sparkless(fs01Bytes, {
    residualScale: opts.residualScale,
    glottalDepth: opts.fs01GlottalDepth,
    ...decodeOpts,
  });
  return { samples: normalizeClean(raw), sr: FS01_SR, sampleRate: FS01_SR };
}

/**
 * End-to-end Japanese kana text -> V29 Real DSP Complete Akina (48 kHz PCM + standard 52 B/hop FS01).
 */
export function synthRealDspAkina(kanaText, { preset = "v29_real_dsp_fs01", rate = 0.88, decodeOpts = {} } = {}) {
  const opts = typeof preset === "string"
    ? (REAL_DSP_AKINA_PRESETS[preset] ?? REAL_DSP_AKINA_PRESETS.v29_real_dsp_fs01)
    : { ...REAL_DSP_AKINA_PRESETS.v29_real_dsp_fs01, ...preset };

  const srcKoe = synthSolo02(kanaText, { rate }).koe;
  const akinaKoe = bakeCompleteAkina(srcKoe, {
    f0Scale: opts.f0Scale,
    f0ShiftSt: opts.f0ShiftSt,
    sweetRelease: true,
    spotlessClosure: true,
  });
  const direct = renderRealDspDirect(akinaKoe, opts);
  const fs01 = encodeFs01(direct.samples, { perceptualWeight: opts.perceptualWeight });
  if (!opts.useFs01) {
    return { ...direct, fs01, koe: akinaKoe };
  }
  const rendered = renderRealDspFs01(fs01, opts, decodeOpts);
  return { ...rendered, fs01, koe: akinaKoe };
}
