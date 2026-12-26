/**
 * Blind Inverse Operator Identification & Relative Speaker Factorization.
 *
 * Tests whether the Vocal Operator Algebra is merely a forward synthesis DSL
 * or a true bidirectional coordinate system for acoustic signals:
 *
 *   1. `invertWaveformToOperators(samples, opts)` takes a raw 1D PCM waveform
 *      (zero metadata, zero neural weights, zero WORLD/ONNX) and recovers a
 *      `TrajectoryOp` of `FrameOp`s acting on `VACUUM`:
 *        - White / Pink / Brown noise -> recovers Tilt(alpha ~ 0, 1, 2), s ~ 0
 *        - Whispered / breathy / voiced speech -> recovers pitch f0, 5-band
 *          stochastic share sigma, condensation s, vocal-tract formants/body,
 *          pitch-deconvolved 129-bin envelope, and exact hop energy budget.
 *
 *   2. `extractSpeakerProfile(input)` & `speakerOperator(profile)` represent a
 *      speaker's stationary acoustic identity as a single *strictly invertible*
 *      `FrameOp` S_X relative to neutral `VACUUM` voice coordinates.
 *
 *   3. `relativeSpeakerOperator(profileA, profileB)` computes the closed-form
 *      groupoid morphism:
 *        S_{A -> B} = S_A.inverse().then(S_B)
 *      which simultaneously performs Z-score log-F0 transfer, vocal-tract
 *      dilation (lambda_B / lambda_A), spectral tilt shift (alpha_B - alpha_A),
 *      frequency-warped speaker timbre cancellation & installation, and
 *      multiplicative breathiness scaling — as ONE `FrameOp`!
 */

import {
  BIN_HZ,
  DC_CORNER_HZ,
  DEFAULT_VOCAL_LEVEL_DB,
  DEFAULT_VOICED_SIGMA,
  FrameOp,
  HOP,
  N_ENV,
  REF_F0_HZ,
  SR,
  VACUUM,
  composeOps,
  evaluateEnv129,
  sampleBinHz,
  tiltBasisPos,
  toGenesisFrame,
} from "./algebra.mjs";
import {
  CANONICAL_GESTURES,
  TrajectoryOp,
  buildTrajectoryFromVesselPlan,
} from "./utterance.mjs";

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const TAU = 2.0 * Math.PI;
export const REF_NEUTRAL_TILT = 1.1;
export const REF_NEUTRAL_ST_SD = 2.2;
const NEUTRAL_FORMANTS = [484.0, 1590.0, 2720.0];
const CANONICAL_REF_CACHE = { res129: null };

// Pure-JS in-place radix-2 FFT
function fftRadix2(re, im) {
  const N = re.length;
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i];
      re[i] = re[j];
      re[j] = t;
      t = im[i];
      im[i] = im[j];
      im[j] = t;
    }
  }
  for (let len = 2; len <= N; len <<= 1) {
    const half = len >> 1;
    const ang = -TAU / len;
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
}

/**
 * Pure-JS Catmull-Rom / windowed resampling to 48 kHz when input `sr !== 48000`.
 */
export function resampleTo48k(samples, sr = SR) {
  if (sr === SR) return Float64Array.from(samples);
  if (!(sr > 0)) throw new RangeError(`Invalid sample rate: ${sr}`);
  const ratio = sr / SR;
  const outLen = Math.max(1, Math.round((samples.length * SR) / sr));
  const out = new Float64Array(outLen);
  // Anti-alias low-pass box prefilter when downsampling (sr > 48000)
  const nIn = samples.length;
  const at = (idx) => samples[clamp(idx, 0, nIn - 1)];
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const i1 = Math.floor(pos);
    const t = pos - i1;
    const p0 = at(i1 - 1);
    const p1 = at(i1);
    const p2 = at(i1 + 1);
    const p3 = at(i1 + 2);
    out[i] =
      0.5 *
      (2.0 * p1 +
        (-p0 + p2) * t +
        (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t * t +
        (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t * t * t);
  }
  return out;
}

function linearInterp(xs, ys, x) {
  if (xs.length === 0) return 0.0;
  if (x <= xs[0]) return ys[0];
  const last = xs.length - 1;
  if (x >= xs[last]) return ys[last];
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid;
    else hi = mid;
  }
  const span = Math.max(1e-12, xs[hi] - xs[lo]);
  const u = (x - xs[lo]) / span;
  return ys[lo] + u * (ys[hi] - ys[lo]);
}

/**
 * Estimate pitch `f0Hz` and harmonic periodicity on pre-emphasized audio around `center`.
 * Pre-emphasis `d[n] = x[n] - 0.97 x[n-1]` whitens 1/f^2 Brown noise so random-walk
 * drift never triggers false low-frequency voicing, while preserving true harmonic combs.
 */
function estimatePitchAndPeriodicity(samples, center, f0Min = 75.0, f0Max = 720.0) {
  const winLen = 1440; // 30 ms @ 48 kHz
  const start = center - (winLen >> 1);
  const diff = new Float64Array(winLen);
  let energy = 0.0;
  for (let i = 0; i < winLen; i++) {
    const idx = clamp(start + i, 0, samples.length - 1);
    const prev = clamp(start + i - 1, 0, samples.length - 1);
    // Gentle Hann taper to suppress edge clicks
    const w = 0.5 - 0.5 * Math.cos((TAU * i) / (winLen - 1));
    const d = (samples[idx] - 0.97 * samples[prev]) * w;
    diff[i] = d;
    energy += d * d;
  }
  if (energy < 1e-14) return { voiced: false, f0Hz: REF_F0_HZ, periodicity: 0.0 };

  const minLag = Math.max(8, Math.floor(SR / f0Max));
  const maxLag = Math.min(winLen >> 1, Math.ceil(SR / f0Min));
  const nacf = new Float64Array(maxLag + 2);

  for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
    let num = 0.0;
    let e0 = 0.0;
    let e1 = 0.0;
    const limit = winLen - lag;
    for (let n = 0; n < limit; n++) {
      const a = diff[n];
      const b = diff[n + lag];
      num += a * b;
      e0 += a * a;
      e1 += b * b;
    }
    const den = Math.sqrt(e0 * e1);
    nacf[lag] = den > 1e-16 ? num / den : 0.0;
  }

  // Collect local maxima with prominence over half-lag trough
  const peaks = [];
  let maxPeak = 0.0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const v = nacf[lag];
    if (v > nacf[lag - 1] && v >= nacf[lag + 1] && v > 0.25) {
      const halfLag = Math.max(minLag - 1, lag >> 1);
      let trough = v;
      for (let k = Math.max(minLag - 1, Math.floor(lag * 0.35)); k <= Math.max(halfLag, lag - 3); k++) {
        if (nacf[k] < trough) trough = nacf[k];
      }
      const prominence = v - trough;
      if (prominence > 0.22) {
        peaks.push({ lag, val: v, prominence });
        if (v > maxPeak) maxPeak = v;
      }
    }
  }
  if (!peaks.length || maxPeak < 0.34) {
    return { voiced: false, f0Hz: REF_F0_HZ, periodicity: maxPeak };
  }

  // Prefer earliest peak (highest fundamental, avoiding f0/2 subharmonic) within 86% of maxPeak
  const chosen = peaks.find((p) => p.val >= 0.86 * maxPeak && p.prominence >= 0.26) ?? peaks[0];
  const l = chosen.lag;
  const y1 = nacf[l - 1];
  const y2 = nacf[l];
  const y3 = nacf[l + 1];
  const denom = y1 - 2.0 * y2 + y3;
  const delta = Math.abs(denom) > 1e-12 ? clamp(0.5 * (y1 - y3) / denom, -0.5, 0.5) : 0.0;
  const refinedLag = l + delta;
  const f0Hz = clamp(SR / refinedLag, f0Min, f0Max);
  return {
    voiced: true,
    f0Hz,
    periodicity: clamp(chosen.val, 0.0, 1.0),
  };
}

// Precompute 1920-sample (40 ms) Hann window for 4096-point zero-padded FFT
const ANA_WIN_LEN = 1920;
const ANA_NFFT = 4096;
const ANA_DF = SR / ANA_NFFT; // 11.71875 Hz
const ANA_WIN = new Float64Array(ANA_WIN_LEN);
let ANA_WIN_POW = 0.0;
for (let n = 0; n < ANA_WIN_LEN; n++) {
  const w = 0.5 - 0.5 * Math.cos((TAU * n) / (ANA_WIN_LEN - 1));
  ANA_WIN[n] = w;
  ANA_WIN_POW += w * w;
}

/**
 * Least-squares positive-frequency spectral tilt regression:
 *   env129[k] ~ alpha * tiltBasisPos(f_k) + c0   over f_k in [fLo, fHi].
 */
export function fitTiltAndGauge129(env129, fLo = 250.0, fHi = 10000.0) {
  const xs = [];
  const ys = [];
  for (let k = 1; k < N_ENV; k++) {
    const f = sampleBinHz(k);
    if (f >= fLo && f <= fHi) {
      xs.push(tiltBasisPos(f));
      ys.push(env129[k]);
    }
  }
  const n = xs.length;
  let mx = 0.0;
  let my = 0.0;
  for (let i = 0; i < n; i++) {
    mx += xs[i];
    my += ys[i];
  }
  mx /= n;
  my /= n;
  let num = 0.0;
  let den = 0.0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    num += dx * (ys[i] - my);
    den += dx * dx;
  }
  const alpha = den > 1e-12 ? num / den : 0.0;
  const c0 = my - alpha * mx;
  const residual = new Float64Array(N_ENV);
  for (let k = 0; k < N_ENV; k++) {
    residual[k] = env129[k] - (alpha * tiltBasisPos(sampleBinHz(k)) + c0);
  }
  return { alpha, c0, residual };
}

/**
 * Extract 6-parameter vocal-tract body coordinates `[f1, f2, f3, nasal, constr, place]`
 * from a tilt-detrended 129-bin spectral residual `residual129` and condensation `s`.
 */
export function estimateBodyFromResidual129(residual129, condensationS = 1.0) {
  // Light 3-tap smoothing so minor bin ripple doesn't create spurious peaks
  const sm = new Float64Array(N_ENV);
  sm[0] = 0.7 * residual129[0] + 0.3 * residual129[1];
  sm[N_ENV - 1] = 0.3 * residual129[N_ENV - 2] + 0.7 * residual129[N_ENV - 1];
  for (let k = 1; k < N_ENV - 1; k++) {
    sm[k] = 0.25 * residual129[k - 1] + 0.5 * residual129[k] + 0.25 * residual129[k + 1];
  }

  // Collect all local peaks in [165 Hz, 4700 Hz] with parabolic sub-bin refinement
  const peaks = [];
  for (let k = 1; k <= 52; k++) {
    if (sm[k] > sm[k - 1] && sm[k] >= sm[k + 1]) {
      const y1 = sm[k - 1];
      const y2 = sm[k];
      const y3 = sm[k + 1];
      const denom = y1 - 2.0 * y2 + y3;
      const delta = Math.abs(denom) > 1e-12 ? clamp(0.5 * (y1 - y3) / denom, -0.5, 0.5) : 0.0;
      const hz = (k + delta) * BIN_HZ;
      if (hz >= 165.0 && hz <= 4700.0) {
        peaks.push({ hz, db: y2 });
      }
    }
  }

  let f1 = 500.0;
  let f2 = 1500.0;
  let f3 = 2500.0;

  if (peaks.length >= 3) {
    // Score ordered triples (i < j < k) in anatomical formant bands without penalizing back vowels (/a/, /o/)
    let bestScore = -1e9;
    for (let i = 0; i < peaks.length - 2; i++) {
      const p1 = peaks[i];
      if (p1.hz < 165 || p1.hz > 1180) continue;
      for (let j = i + 1; j < peaks.length - 1; j++) {
        const p2 = peaks[j];
        if (p2.hz < 650 || p2.hz > 3250 || p2.hz - p1.hz < 250) continue;
        for (let k = j + 1; k < peaks.length; k++) {
          const p3 = peaks[k];
          if (p3.hz < 1750 || p3.hz > 4450 || p3.hz - p2.hz < 360) continue;
          // Mild preference for first three true poles (lower frequencies) + strong peak prominence
          const lowBias = -0.0022 * (p1.hz + 0.5 * p2.hz + 0.25 * p3.hz);
          const score = p1.db + p2.db + 0.85 * p3.db + lowBias;
          if (score > bestScore) {
            bestScore = score;
            f1 = p1.hz;
            f2 = p2.hz;
            f3 = p3.hz;
          }
        }
      }
    }
  } else if (peaks.length === 2) {
    f1 = clamp(peaks[0].hz, 220, 1100);
    f2 = clamp(peaks[1].hz, f1 + 350, 3200);
    f3 = clamp(f2 * 1.45, 2000, 4200);
  } else if (peaks.length === 1) {
    f1 = clamp(peaks[0].hz, 250, 1000);
    f2 = clamp(f1 * 2.8, 900, 3000);
    f3 = clamp(f1 * 4.7, 2000, 4200);
  }

  // Estimate nasal murmur (low 250-350 Hz prominence + 1.1-1.6 kHz dip)
  const lowMurmur = 0.5 * (sm[2] + sm[3]);
  const midValley = Math.min(sm[12], sm[13], sm[14], sm[15]);
  const nasal = clamp((lowMurmur - midValley - 6.0) / 18.0, 0.0, 1.0);

  // Estimate high-frequency turbulence constriction & place
  let hiSum = 0.0;
  let hiWeighted = 0.0;
  let loSum = 0.0;
  for (let k = 3; k <= 26; k++) loSum += Math.pow(10.0, 0.1 * sm[k]);
  for (let k = 27; k <= 106; k++) {
    const p = Math.pow(10.0, 0.1 * sm[k]);
    hiSum += p;
    hiWeighted += p * k * BIN_HZ;
  }
  const hiRatioDb = 10.0 * Math.log10(Math.max(1e-12, hiSum) / Math.max(1e-12, loSum));
  const constr = clamp((1.0 - condensationS) * 0.55 + clamp((hiRatioDb + 8.0) / 22.0, 0.0, 0.65), 0.0, 1.0);
  const hiCentroid = hiSum > 1e-12 ? hiWeighted / hiSum : 4000.0;
  const place = clamp((hiCentroid - 2500.0) / 4800.0, 0.0, 1.0);

  return [
    clamp(f1, 200.0, 1300.0),
    clamp(f2, 650.0, 3600.0),
    clamp(f3, 1700.0, 4600.0),
    nasal,
    constr,
    place,
  ];
}

/**
 * Invert a single 10 ms hop around `center` into its exact `FrameOp` acting on `VACUUM`
 * (or `null` for silence/rest).
 */
export function analyzeHopToOperator(samples, center, opts = {}) {
  const silenceDb = opts.silenceDb ?? -66.0;
  const hopLo = Math.max(0, center - (HOP >> 1));
  const hopHi = Math.min(samples.length, hopLo + HOP);
  let hopSq = 0.0;
  for (let i = hopLo; i < hopHi; i++) hopSq += samples[i] * samples[i];
  const meanSq = hopSq / Math.max(1, hopHi - hopLo);
  const rawLevelDb = 10.0 * Math.log10(Math.max(1e-16, meanSq));
  if (rawLevelDb <= silenceDb) {
    return { isRest: true, op: null, state: null, metrics: { levelDb: rawLevelDb } };
  }

  // 1. Windowed 4096-pt PSD density (one-sided power per Hz)
  const re = new Float64Array(ANA_NFFT);
  const im = new Float64Array(ANA_NFFT);
  const winStart = center - (ANA_WIN_LEN >> 1);
  for (let n = 0; n < ANA_WIN_LEN; n++) {
    const idx = clamp(winStart + n, 0, samples.length - 1);
    re[n] = samples[idx] * ANA_WIN[n];
  }
  fftRadix2(re, im);
  const half = ANA_NFFT >> 1;
  // One-sided PSD density D(f_k) such that sum_{k} D(f_k) * ANA_DF === windowed meanSquare
  const norm = 2.0 / (SR * ANA_WIN_POW);
  const psd = new Float64Array(half + 1);
  let inBandMeanSq = 0.0;
  const max12kBin = Math.min(half, Math.floor(12000.0 / ANA_DF));
  for (let k = 0; k <= half; k++) {
    const p = (re[k] * re[k] + im[k] * im[k]) * (k === 0 || k === half ? 0.5 * norm : norm);
    psd[k] = p;
    if (k <= max12kBin) inBandMeanSq += p * ANA_DF;
  }
  const levelDb = 10.0 * Math.log10(Math.max(1e-16, inBandMeanSq > 0 ? inBandMeanSq : meanSq));
  if (levelDb <= silenceDb) {
    return { isRest: true, op: null, state: null, metrics: { levelDb } };
  }

  // 2. Pitch & harmonic periodicity
  const pitch = estimatePitchAndPeriodicity(samples, center, opts.f0Min ?? 75.0, opts.f0Max ?? 720.0);

  // 3. Pitch-synchronous cell-density deconvolution & 5-band stochastic share sigma[0..4]
  const env129 = new Float64Array(N_ENV);
  const sigma = [1.0, 1.0, 1.0, 1.0, 1.0];

  if (pitch.voiced) {
    const f0 = pitch.f0Hz;
    const maxHarm = Math.min(48, Math.floor(11950.0 / f0));
    const cellFreqs = [];
    const cellDb = [];
    const bandCellSum = [0, 0, 0, 0, 0];
    const bandPeakSum = [0, 0, 0, 0, 0];
    const bandValleySum = [0, 0, 0, 0, 0];
    const bandCounts = [0, 0, 0, 0, 0];

    for (let m = 1; m <= maxHarm; m++) {
      const fc = m * f0;
      const bLo = Math.max(1, Math.round((fc - 0.5 * f0) / ANA_DF));
      const bHi = Math.min(half, Math.round((fc + 0.5 * f0) / ANA_DF));
      let cellPow = 0.0;
      for (let b = bLo; b <= bHi; b++) cellPow += psd[b] * ANA_DF;
      const widthHz = Math.max(ANA_DF, (bHi - bLo + 1) * ANA_DF);
      const cellDensity = cellPow / widthHz;
      cellFreqs.push(fc);
      cellDb.push(10.0 * Math.log10(Math.max(1e-20, cellDensity)));

      // Harmonic peak (3-bin mean around m*f0) & inter-harmonic valley (3-bin mean around (m+0.5)*f0).
      // Comparing 3-bin mean vs 3-bin mean avoids the 11/6 max-of-3 exponential bias on pure noise!
      const pkBin = clamp(Math.round(fc / ANA_DF), 1, half - 1);
      const pkDensity = (psd[pkBin - 1] + psd[pkBin] + psd[pkBin + 1]) / 3.0;
      const valCenter = (m + 0.5) * f0;
      if (valCenter < 11950.0) {
        const vBin = clamp(Math.round(valCenter / ANA_DF), 1, half - 1);
        const valDensity = (psd[vBin - 1] + psd[vBin] + psd[vBin + 1]) / 3.0;
        const bandIdx = clamp(Math.round(fc / 3000.0), 0, 4);
        bandCellSum[bandIdx] += cellDensity;
        bandPeakSum[bandIdx] += pkDensity;
        bandValleySum[bandIdx] += valDensity;
        bandCounts[bandIdx] += 1;
      }
    }

    // Reject false voicing from damped formant ringing on pure whispered vowels:
    const lowPeak = bandPeakSum[0] + bandPeakSum[1];
    const lowValley = bandValleySum[0] + bandValleySum[1];
    const combContrast = lowValley > 1e-20 ? lowPeak / lowValley : 1.0;
    if (combContrast < 2.40) {
      pitch.voiced = false;
    } else {
      // Above maxHarm * f0 up to 12 kHz, smooth PSD over 300 Hz cells
      for (let f = (maxHarm + 1) * f0; f <= 12000.0; f += Math.max(250.0, f0)) {
        const bLo = Math.max(1, Math.round((f - 150.0) / ANA_DF));
        const bHi = Math.min(half, Math.round((f + 150.0) / ANA_DF));
        let sumD = 0.0;
        for (let b = bLo; b <= bHi; b++) sumD += psd[b];
        const meanD = sumD / Math.max(1, bHi - bLo + 1);
        cellFreqs.push(Math.min(12000.0, f));
        cellDb.push(10.0 * Math.log10(Math.max(1e-20, meanD)));
      }

      for (let k = 0; k < N_ENV; k++) {
        env129[k] = linearInterp(cellFreqs, cellDb, sampleBinHz(k));
      }

      // Unbiased stochastic share sigma_j = D_valley / D_cell
      let lastValid = clamp(1.0 - pitch.periodicity, 0.005, 0.95);
      for (let j = 0; j < 5; j++) {
        if (bandCounts[j] > 0 && bandCellSum[j] > 1e-20) {
          const rawShare = bandValleySum[j] / bandCellSum[j];
          const est = clamp(rawShare - 0.002, 0.003, 1.0);
          sigma[j] = est;
          lastValid = est;
        } else {
          sigma[j] = clamp(Math.max(lastValid, DEFAULT_VOICED_SIGMA[j]), 0.005, 1.0);
        }
      }
      if (0.5 * (sigma[0] + sigma[1]) > 0.88) {
        pitch.voiced = false;
        for (let j = 0; j < 5; j++) sigma[j] = 1.0;
      }
    }
  }

  if (!pitch.voiced) {
    // Unvoiced: linear-power smoothing across +-160 Hz eliminates periodogram log bias (-2.51 dB)
    const halfSpan = Math.max(3, Math.round(160.0 / ANA_DF));
    for (let k = 0; k < N_ENV; k++) {
      const f = sampleBinHz(k);
      const centerBin = clamp(Math.round(f / ANA_DF), 1, half);
      const bLo = Math.max(1, centerBin - halfSpan);
      const bHi = Math.min(half, centerBin + halfSpan);
      let wSum = 0.0;
      let pSum = 0.0;
      for (let b = bLo; b <= bHi; b++) {
        const w = 1.0 - Math.abs(b - centerBin) / (halfSpan + 1);
        pSum += w * psd[b];
        wSum += w;
      }
      env129[k] = 10.0 * Math.log10(Math.max(1e-20, pSum / Math.max(1e-12, wSum)));
    }
    for (let j = 0; j < 5; j++) sigma[j] = 1.0;
  }

  // 4. Factorize spectral envelope into Tilt(alpha) ▷ Gauge(c0) ▷ Residual129(R).
  // For voiced speech, fit tilt across the formant-bearing vocal band [200, 4500] Hz
  // so upper finite-pole roll-off (>4.8 kHz) does not skew formant detrending;
  // for broadband unvoiced noise/fricatives, fit across [250, 10000] Hz.
  const tiltHi = pitch.voiced ? 4500.0 : 10000.0;
  const tiltLo = pitch.voiced ? 200.0 : 250.0;
  const { alpha, c0, residual } = fitTiltAndGauge129(env129, tiltLo, tiltHi);
  const lowNoise = 0.5 * (sigma[0] + sigma[1]);
  const baseVoiceNoise = 0.5 * (DEFAULT_VOICED_SIGMA[0] + DEFAULT_VOICED_SIGMA[1]);
  const condensationS = pitch.voiced
    ? clamp((1.0 - lowNoise) / Math.max(1e-6, 1.0 - baseVoiceNoise), 0.0, 1.0)
    : 0.0;
  const body = estimateBodyFromResidual129(residual, condensationS);
  const st = pitch.voiced ? 12.0 * Math.log2(pitch.f0Hz / REF_F0_HZ) : 0.0;
  const depth = pitch.voiced ? 0.58 * condensationS : 0.0;

  // 5. Assemble exact composite FrameOp acting on VACUUM:
  //    Tilt(alpha) ▷ Gauge(c0) ▷ Residual129 ▷ Body & Condense & Level
  const residualOp = new FrameOp({
    kEnv: 1.0,
    terms: [{ scale: 1.0, weight: 1.0, spec: { kind: "knots129", values: residual } }],
    label: "Res129",
  });
  const stateCoordOp = new FrameOp({
    kSigma: [0, 0, 0, 0, 0],
    dSigma: sigma,
    kBody: [0, 0, 0, 0, 0, 0],
    dBody: body,
    kSt: 0.0,
    dSt: st,
    kLevel: 0.0,
    dLevel: levelDb,
    kDepth: 0.0,
    dDepth: depth,
    label: pitch.voiced ? `Condense(s=${condensationS.toFixed(2)},${Math.round(pitch.f0Hz)}Hz)` : "Unvoiced",
  });

  const op = composeOps(FrameOp.tilt(alpha), FrameOp.gauge(c0), residualOp, stateCoordOp);
  const state = op.apply(VACUUM);

  return {
    isRest: false,
    op,
    state,
    metrics: {
      voiced: pitch.voiced,
      f0Hz: pitch.voiced ? pitch.f0Hz : 0.0,
      periodicity: pitch.periodicity,
      condensationS,
      alpha,
      c0,
      levelDb,
      sigma,
      body,
      env129,
      residual129: residual,
    },
  };
}

/**
 * Blindly invert an arbitrary 1D PCM waveform into a `TrajectoryOp` of `FrameOp`s
 * acting on `VACUUM`, plus aggregate summary diagnostics.
 */
export function invertWaveformToOperators(samples, opts = {}) {
  const sr = opts.sr ?? SR;
  const pcm48 = resampleTo48k(samples, sr);
  const nHops = Math.max(1, Math.floor(pcm48.length / HOP));
  const hopAnalyses = new Array(nHops);

  for (let i = 0; i < nHops; i++) {
    const center = i * HOP + (HOP >> 1);
    hopAnalyses[i] = analyzeHopToOperator(pcm48, center, opts);
  }

  // Build genuine TrajectoryOp with Lagrangian _vesselPlan so neutral evaluation
  // is exact hop-for-hop while .through(vessel) stretches vowels, obstruents, and pauses.
  const lerp = (a, b, t) => a + (b - a) * t;
  const interpTwoStates = (a, b, u) => {
    const envA = evaluateEnv129(a);
    const envB = evaluateEnv129(b);
    const env = new Array(N_ENV);
    for (let k = 0; k < N_ENV; k++) env[k] = lerp(envA[k], envB[k], u);
    const sigma = a.sigma.map((v, j) => lerp(v, b.sigma[j], u));
    const body = a.body.map((v, j) => lerp(v, b.body[j], u));
    return composeOps(
      FrameOp.setEnv129(env, "InterpEnv"),
      new FrameOp({
        kSigma: [0, 0, 0, 0, 0],
        dSigma: sigma,
        kBody: [0, 0, 0, 0, 0, 0],
        dBody: body,
        kSt: 0,
        dSt: lerp(a.st, b.st, u),
        kLevel: 0,
        dLevel: lerp(a.levelDb, b.levelDb, u),
        kDepth: 0,
        dDepth: lerp(a.depth, b.depth, u),
      }),
    ).apply(VACUUM);
  };

  let peakLevelDb = -Infinity;
  for (const h of hopAnalyses) {
    if (!h.isRest && h.metrics.levelDb > peakLevelDb) peakLevelDb = h.metrics.levelDb;
  }
  const breathPauseDb = Number.isFinite(peakLevelDb) ? peakLevelDb - 36.0 : -66.0;
  const isQuietBreath = (h) =>
    !h.isRest && !h.metrics.voiced && h.metrics.levelDb <= breathPauseDb;
  const quietRunLenAt = (idx) => {
    let end = idx;
    while (end < nHops && isQuietBreath(hopAnalyses[end])) end++;
    return end - idx;
  };

  const items = [];
  const opsTrace = [];
  let i = 0;
  let group = 0;
  while (i < nHops) {
    if (hopAnalyses[i].isRest) {
      let j = i + 1;
      while (j < nHops && hopAnalyses[j].isRest) j++;
      const len = j - i;
      items.push({
        kind: "pause",
        exactHops: len,
        minHops: 1,
        isEdgePad: i === 0 || j === nHops,
      });
      opsTrace.push({ kind: "rest", hops: len });
      i = j;
      continue;
    }
    const qLen = quietRunLenAt(i);
    if (qLen >= 15) {
      const hopStates = hopAnalyses.slice(i, i + qLen).map((h) => h.state);
      items.push({
        kind: "pause",
        exactHops: qLen,
        minHops: 1,
        isEdgePad: i === 0 || i + qLen === nHops,
        evalIntrinsic: (segHops) => {
          if (segHops === qLen) return { states: hopStates };
          const out = new Array(segHops);
          for (let h = 0; h < segHops; h++) {
            const pos = clamp(((h + 0.5) / segHops) * qLen - 0.5, 0.0, qLen - 1);
            const idx = Math.min(Math.max(0, qLen - 2), Math.floor(pos));
            const frac = qLen === 1 ? 0.0 : pos - idx;
            out[h] = frac === 0.0 ? hopStates[idx] : interpTwoStates(hopStates[idx], hopStates[idx + 1], frac);
          }
          return { states: out };
        },
      });
      opsTrace.push({ kind: "hold", hops: qLen, op: "pause_breath" });
      i += qLen;
      continue;
    }
    let pEnd = i;
    while (pEnd < nHops && !hopAnalyses[pEnd].isRest && quietRunLenAt(pEnd) < 15) pEnd++;
    const segs = [];
    let k = i;
    while (k < pEnd) {
      const h0 = hopAnalyses[k];
      const role =
        h0.metrics.voiced && 0.5 * (h0.metrics.sigma[0] + h0.metrics.sigma[1]) < 0.35
          ? "nucleus"
          : "obstruent";
      let rEnd = k + 1;
      while (rEnd < pEnd) {
        const hr = hopAnalyses[rEnd];
        const rRole =
          hr.metrics.voiced && 0.5 * (hr.metrics.sigma[0] + hr.metrics.sigma[1]) < 0.35
            ? "nucleus"
            : "obstruent";
        if (rRole !== role) break;
        rEnd++;
      }
      const hopStates = hopAnalyses.slice(k, rEnd).map((h) => h.state);
      const len = hopStates.length;
      const sym = role === "nucleus" ? "V" : "U";
      segs.push({
        canonicalWeight: len,
        exactHops: len,
        minHops: 1,
        role,
        isFinalNucleus: false,
        symbol: sym,
        meta: { symbol: sym, group },
        carryFn: () => 0.0,
        evalIntrinsic: (segHops) => {
          if (segHops === len) return { states: hopStates };
          const out = new Array(segHops);
          for (let h = 0; h < segHops; h++) {
            const pos = clamp(((h + 0.5) / segHops) * len - 0.5, 0.0, len - 1);
            const idx = Math.min(Math.max(0, len - 2), Math.floor(pos));
            const frac = len === 1 ? 0.0 : pos - idx;
            out[h] = frac === 0.0 ? hopStates[idx] : interpTwoStates(hopStates[idx], hopStates[idx + 1], frac);
          }
          return { states: out };
        },
        postOpFn: () => FrameOp.identity(),
      });
      opsTrace.push({ kind: "hold", hops: len, op: sym });
      k = rEnd;
    }
    for (let s = segs.length - 1; s >= 0; s--) {
      if (segs[s].role === "nucleus") {
        segs[s].isFinalNucleus = true;
        break;
      }
    }
    items.push({ kind: "phrase", group, segments: segs });
    group++;
    i = pEnd;
  }
  const traj = buildTrajectoryFromVesselPlan({ items }, opsTrace);

  // Aggregate summary statistics over active / voiced hops
  const active = hopAnalyses.filter((h) => !h.isRest);
  const voiced = active.filter((h) => h.metrics.voiced);
  const mean = (arr, fn) => (arr.length ? arr.reduce((a, x) => a + fn(x), 0) / arr.length : 0.0);

  const summary = {
    hops: nHops,
    activeHops: active.length,
    voicedHops: voiced.length,
    voicedFraction: active.length ? voiced.length / active.length : 0.0,
    meanAlpha: mean(active, (h) => h.metrics.alpha),
    meanCondensationS: mean(active, (h) => h.metrics.condensationS),
    meanVoicedF0Hz: mean(voiced, (h) => h.metrics.f0Hz),
    meanLevelDb: mean(active, (h) => h.metrics.levelDb),
    meanFormantsHz: voiced.length
      ? [
          mean(voiced, (h) => h.metrics.body[0]),
          mean(voiced, (h) => h.metrics.body[1]),
          mean(voiced, (h) => h.metrics.body[2]),
        ]
      : active.length
        ? [
            mean(active, (h) => h.metrics.body[0]),
            mean(active, (h) => h.metrics.body[1]),
            mean(active, (h) => h.metrics.body[2]),
          ]
        : NEUTRAL_FORMANTS.slice(),
  };

  return {
    trajectory: traj,
    hops: hopAnalyses,
    summary,
  };
}

/**
 * Measure a speaker's stationary acoustic invariants from either:
 *   - a `TrajectoryOp`
 *   - an array of Genesis `{ row, hz }` frames
 *   - a raw 1D `Float64Array` / `Float32Array` / `Array` waveform (via `invertWaveformToOperators`)
 */
export function extractSpeakerProfile(input, opts = {}) {
  let frames;
  if (input instanceof TrajectoryOp) {
    frames = input.toGenesisFrames().frames;
  } else if (
    ArrayBuffer.isView(input) ||
    (Array.isArray(input) && input.length > 0 && typeof input[0] === "number")
  ) {
    frames = invertWaveformToOperators(input, opts).trajectory.toGenesisFrames().frames;
  } else if (Array.isArray(input)) {
    frames = input;
  } else {
    throw new TypeError("extractSpeakerProfile expects TrajectoryOp, frames[], or PCM samples");
  }

  // Filter for voiced, energetically prominent vowel-like frames
  let peakDb = -Infinity;
  for (const fr of frames) {
    if (fr && fr.row[140] > peakDb) peakDb = fr.row[140];
  }
  const voicedFrames = frames.filter((fr) => {
    if (!fr) return false;
    const lowSigma = 0.5 * (fr.row[129] ** 2 + fr.row[130] ** 2);
    return lowSigma < 0.35 && fr.row[140] >= peakDb - 20.0;
  });
  const pool = voicedFrames.length > 0 ? voicedFrames : frames.filter(Boolean);
  if (pool.length === 0) {
    throw new Error("Cannot extract speaker profile from an all-silent utterance");
  }

  const n = pool.length;
  let sumSt = 0.0;
  let sumLevel = 0.0;
  let sumAlpha = 0.0;
  const sumSigma = [0, 0, 0, 0, 0];
  const sumFormants = [0, 0, 0];
  const meanResidual = new Float64Array(N_ENV);

  const sts = [];
  for (const fr of pool) {
    const st = 12.0 * Math.log2(Math.max(40.0, fr.hz) / REF_F0_HZ);
    sts.push(st);
    sumSt += st;
    sumLevel += fr.row[140];

    const env = fr.row.slice(0, N_ENV);
    const { alpha, residual } = fitTiltAndGauge129(env, 200.0, 4500.0);
    sumAlpha += alpha;
    for (let k = 0; k < N_ENV; k++) meanResidual[k] += residual[k] / n;
    for (let j = 0; j < 5; j++) sumSigma[j] += clamp(fr.row[129 + j], 0, 1) ** 2 / n;

    // Use body formants if distinct from neutral or estimate from residual
    const estBody = estimateBodyFromResidual129(residual, 1.0);
    const bF1 = fr.row[134] > 150 ? 0.5 * fr.row[134] + 0.5 * estBody[0] : estBody[0];
    const bF2 = fr.row[135] > 500 ? 0.5 * fr.row[135] + 0.5 * estBody[1] : estBody[1];
    const bF3 = fr.row[136] > 1200 ? 0.5 * fr.row[136] + 0.5 * estBody[2] : estBody[2];
    sumFormants[0] += bF1 / n;
    sumFormants[1] += bF2 / n;
    sumFormants[2] += bF3 / n;
  }

  const meanSt = sumSt / n;
  const meanF0Hz = REF_F0_HZ * Math.pow(2.0, meanSt / 12.0);
  let varSt = 0.0;
  for (const st of sts) varSt += (st - meanSt) * (st - meanSt);
  const rawSdSt = Math.sqrt(varSt / n);
  const sdSt = clamp(rawSdSt < 0.35 ? REF_NEUTRAL_ST_SD : rawSdSt, 0.8, 6.0);
  const meanLevelDb = sumLevel / n;
  const meanAlpha = sumAlpha / n;

  // Estimate VTL dilation lambda by matching the speaker's detrended log-frequency
  // resonance profile against the canonical 5-vowel neutral tract profile across
  // lambda in [0.68, 1.52], combined with geometric formant ratio.
  if (!CANONICAL_REF_CACHE.res129) {
    const refMean = new Float64Array(N_ENV);
    for (const v of ["a", "i", "u", "e", "o"]) {
      const env = evaluateEnv129(FrameOp.tract(CANONICAL_GESTURES[v]).apply(VACUUM));
      const { residual } = fitTiltAndGauge129(env, 200.0, 4500.0);
      for (let k = 0; k < N_ENV; k++) refMean[k] += residual[k] / 5.0;
    }
    CANONICAL_REF_CACHE.res129 = refMean;
  }
  const refRes = CANONICAL_REF_CACHE.res129;
  const evalRes129 = (arr, hz) => {
    const pos = clamp(hz / BIN_HZ, 0.0, N_ENV - 1);
    const i = Math.min(N_ENV - 2, Math.floor(pos));
    return arr[i] + (pos - i) * (arr[i + 1] - arr[i]);
  };
  const logGridHz = Array.from({ length: 72 }, (_, m) => 350.0 * Math.pow(4200.0 / 350.0, m / 71.0));
  const obsVec = logGridHz.map((f) => evalRes129(meanResidual, f));
  const obsMean = obsVec.reduce((a, b) => a + b, 0) / obsVec.length;
  let obsNormSq = 0.0;
  for (let m = 0; m < obsVec.length; m++) {
    obsVec[m] -= obsMean;
    obsNormSq += obsVec[m] * obsVec[m];
  }
  let bestScore = -1e9;
  let bestCorr = -1.0;
  let bestIdx = 32;
  const candLambdas = Array.from({ length: 65 }, (_, idx) => 0.72 * Math.pow(1.42 / 0.72, idx / 64.0));
  const scores = new Float64Array(candLambdas.length);
  for (let idx = 0; idx < candLambdas.length; idx++) {
    const lam = candLambdas[idx];
    const refVec = logGridHz.map((f) => evalRes129(refRes, f / lam));
    const rMean = refVec.reduce((a, b) => a + b, 0) / refVec.length;
    let num = 0.0;
    let rSq = 0.0;
    for (let m = 0; m < refVec.length; m++) {
      const rv = refVec[m] - rMean;
      num += obsVec[m] * rv;
      rSq += rv * rv;
    }
    const c = obsNormSq > 1e-12 && rSq > 1e-12 ? num / Math.sqrt(obsNormSq * rSq) : 0.0;
    // Gentle anatomical log-prior prevents front-vowel-only phrases from aliasing F2 onto F3
    const s = c - 0.35 * Math.log(lam) * Math.log(lam);
    scores[idx] = s;
    if (s > bestScore) {
      bestScore = s;
      bestCorr = c;
      bestIdx = idx;
    }
  }
  let logCorrLambda = candLambdas[bestIdx];
  if (bestIdx > 0 && bestIdx < candLambdas.length - 1) {
    const y1 = scores[bestIdx - 1];
    const y2 = scores[bestIdx];
    const y3 = scores[bestIdx + 1];
    const denom = y1 - 2.0 * y2 + y3;
    const d = Math.abs(denom) > 1e-12 ? clamp(0.5 * (y1 - y3) / denom, -0.5, 0.5) : 0.0;
    logCorrLambda = 0.72 * Math.pow(1.42 / 0.72, (bestIdx + d) / 64.0);
  }
  const formantLambda = Math.cbrt(
    (sumFormants[0] / NEUTRAL_FORMANTS[0]) *
      (sumFormants[1] / NEUTRAL_FORMANTS[1]) *
      (sumFormants[2] / NEUTRAL_FORMANTS[2]),
  );
  const wCorr = bestCorr > 0.25 ? 0.65 : 0.25;
  const lambda = clamp(
    Math.exp(wCorr * Math.log(logCorrLambda) + (1.0 - wCorr) * Math.log(clamp(formantLambda, 0.72, 1.42))),
    0.72,
    1.42,
  );

  // Broad stationary speaker timbre coloration: smooth meanResidual over +-14 bins (~1.3 kHz)
  // so vowel-specific narrow formants (handled by Dilate(lambda)) do not double-count.
  const smoothTimbre = new Float64Array(N_ENV);
  const halfW = 14;
  let timbreMean = 0.0;
  for (let k = 0; k < N_ENV; k++) {
    let wSum = 0.0;
    let vSum = 0.0;
    for (let d = -halfW; d <= halfW; d++) {
      const idx = clamp(k + d, 0, N_ENV - 1);
      const w = 1.0 - Math.abs(d) / (halfW + 1);
      vSum += w * meanResidual[idx];
      wSum += w;
    }
    smoothTimbre[k] = vSum / wSum;
    timbreMean += smoothTimbre[k] / N_ENV;
  }
  for (let k = 0; k < N_ENV; k++) smoothTimbre[k] -= timbreMean;

  return Object.freeze({
    name: opts.name ?? "Speaker",
    voicedFrameCount: n,
    lambda,
    meanAlpha,
    meanSt,
    meanF0Hz,
    sdSt,
    meanLevelDb,
    meanFormantsHz: Object.freeze(sumFormants),
    meanSigma: Object.freeze(sumSigma),
    timbre129: Object.freeze(Array.from(smoothTimbre)),
  });
}

/**
 * Construct a strictly invertible `FrameOp` S_X representing a speaker's
 * stationary transformation from canonical neutral vocal coordinates.
 *
 * Every contraction factor (`kEnv`, `kSigma`, `kBody`, `kSt`, `kLevel`, `kDepth`)
 * is strictly positive, so `S_X.inverse()` ALWAYS exists in closed form!
 */
export function speakerOperator(profile, opts = {}) {
  const includeTimbre = opts.includeTimbre ?? true;
  const includeLevel = opts.includeLevel ?? false;

  const kSigma = profile.meanSigma.map((s, j) =>
    clamp(s / Math.max(1e-4, DEFAULT_VOICED_SIGMA[j]), 0.2, 5.0),
  );
  const kSt = clamp(profile.sdSt / REF_NEUTRAL_ST_SD, 0.45, 2.2);
  const dSt = profile.meanSt;
  const dAlpha = profile.meanAlpha - REF_NEUTRAL_TILT;
  const dLevel = includeLevel ? profile.meanLevelDb - DEFAULT_VOCAL_LEVEL_DB : 0.0;

  const ops = [
    FrameOp.dilate(profile.lambda),
    FrameOp.tilt(dAlpha),
  ];
  if (includeTimbre) {
    ops.push(
      new FrameOp({
        kEnv: 1.0,
        terms: [{ scale: 1.0, weight: 1.0, spec: { kind: "knots129", values: profile.timbre129 } }],
        label: `Timbre(${profile.name})`,
      }),
    );
  }
  ops.push(
    new FrameOp({
      kSigma,
      dSigma: [0, 0, 0, 0, 0],
      kSt,
      dSt,
      kLevel: 1.0,
      dLevel,
      label: `Voice(${profile.name})`,
    }),
  );

  const composed = composeOps(...ops);
  return new FrameOp({
    ...composed.normalForm(),
    terms: composed.terms,
    label: `Speaker(${profile.name})`,
  });
}

/**
 * Closed-form relative speaker transformation:
 *   S_{A -> B} = S_A.inverse().then(S_B)
 *
 * Satisfies exact groupoid laws:
 *   - relativeSpeakerOperator(A, A) === Identity
 *   - relativeSpeakerOperator(A, B).then(relativeSpeakerOperator(B, C)) === relativeSpeakerOperator(A, C)
 *   - relativeSpeakerOperator(A, B).then(relativeSpeakerOperator(B, A)) === Identity
 */
export function relativeSpeakerOperator(sourceProfile, targetProfile, opts = {}) {
  const sA = speakerOperator(sourceProfile, opts);
  const sB = speakerOperator(targetProfile, opts);
  const rel = sA.inverse().then(sB);
  return new FrameOp({
    ...rel.normalForm(),
    terms: rel.terms,
    label: `Rel(${sourceProfile.name}→${targetProfile.name})`,
  });
}

/**
 * Symmetric distance between two SpeakerProfiles across pitch, VTL scale,
 * spectral tilt, and stationary 129-bin timbre coloration.
 */
export function speakerProfileDistance(pA, pB) {
  const pitchStDiff = Math.abs(pA.meanSt - pB.meanSt);
  const scaleCentsDiff = Math.abs(1200.0 * Math.log2(pA.lambda / pB.lambda));
  const tiltDiff = Math.abs(pA.meanAlpha - pB.meanAlpha);
  let timbreSq = 0.0;
  for (let k = 0; k < N_ENV; k++) {
    const d = pA.timbre129[k] - pB.timbre129[k];
    timbreSq += d * d;
  }
  const timbreRmsDb = Math.sqrt(timbreSq / N_ENV);
  // Dimensionless composite distance
  const total =
    pitchStDiff / 3.0 + scaleCentsDiff / 150.0 + tiltDiff / 0.5 + timbreRmsDb / 3.0;
  return {
    pitchStDiff,
    scaleRatio: pB.lambda / pA.lambda,
    scaleCentsDiff,
    tiltDiff,
    timbreRmsDb,
    total,
  };
}
