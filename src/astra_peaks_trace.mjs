/**
 * src/astra_peaks_trace.mjs — Zero-Dependency Pure-JS Bridge between Astra (`peaks.py --trace`) and Carbon (`.koe2`)
 *
 * 1. Benefits from Astra (`0d920e9` / Sweet 12.1):
 *    - Exact 24 kHz, 480-sample Hann window (20 ms), 120-sample hop (5 ms), 960-point DFT (df = 25 Hz)
 *      re-implementation of `concepts/astra/host/peaks.py` + `--trace` in 100% pure JS (zero numpy/scipy deps).
 *    - Audits `.koe2` coupled-phase-gesture renders for exposed >12 dB treble bursts after `/k/` and `/t/`.
 *
 * 2. Backs up Astra & `IDEAS.md` #30 / #32:
 *    - `traceTrebleCrossings24k(before, after)`: reports added/lost crossings, exact 480-sample centre-window
 *      identity (`maxAbsDiff`), `isLocalMax`, and signed margins above both prominence (12 dB) & level (`ref - 30 dB`).
 *    - `compareSub10msPhaseOffsetEffect(kana, opts)`: tests `IDEAS.md` #30 (sub-10 ms lip/velic offsets vs.
 *      10 ms-quantized boundaries) against Astra's treble-peak & 3-PC trajectory gates.
 */

import { speakKanaViaKoe2PhaseGestures } from "./koe2_coupled_phase_gestures.mjs";
import { resampleTo } from "./wav.mjs";

export const ASTRA_PEAKS_SR = 24000;
export const ASTRA_WIN_SAMPLES = 480;
export const ASTRA_HOP_SAMPLES = 120;
export const ASTRA_FFT_N = 960; // 64 * 15 -> df = 25 Hz at 24 kHz

// Precompute 480-sample Hann window (matching np.hanning(480): 0.5 - 0.5 * cos(2*pi*i/(N-1)))
const HANN_480 = new Float64Array(ASTRA_WIN_SAMPLES);
let hannEnergy = 0.0;
for (let i = 0; i < ASTRA_WIN_SAMPLES; i++) {
  const w = 0.5 - 0.5 * Math.cos((2.0 * Math.PI * i) / (ASTRA_WIN_SAMPLES - 1));
  HANN_480[i] = w;
  hannEnergy += w * w;
}
const POWER_SCALE_960 = 2.0 / (ASTRA_FFT_N * hannEnergy);

// Precompute 15-point twiddle table & 64-point bit-reversal for exact 960-point Cooley-Tukey DFT (64 * 15)
const TW15_COS = new Float64Array(15 * 15);
const TW15_SIN = new Float64Array(15 * 15);
for (let a = 0; a < 15; a++) {
  for (let b = 0; b < 15; b++) {
    const ang = (-2.0 * Math.PI * ((a * b) % 15)) / 15.0;
    TW15_COS[a * 15 + b] = Math.cos(ang);
    TW15_SIN[a * 15 + b] = Math.sin(ang);
  }
}

const BITREV_64 = new Uint8Array(64);
for (let i = 0; i < 64; i++) {
  let r = 0;
  for (let b = 0; b < 6; b++) r = (r << 1) | ((i >> b) & 1);
  BITREV_64[i] = r;
}

const TW960_COS = new Float64Array(960);
const TW960_SIN = new Float64Array(960);
for (let k = 0; k < 960; k++) {
  const ang = (-2.0 * Math.PI * k) / 960.0;
  TW960_COS[k] = Math.cos(ang);
  TW960_SIN[k] = Math.sin(ang);
}

function fft64InPlace(re, im) {
  for (let i = 0; i < 64; i++) {
    const j = BITREV_64[i];
    if (j > i) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
      const ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }
  for (let size = 2; size <= 64; size <<= 1) {
    const half = size >> 1;
    const step = (-2.0 * Math.PI) / size;
    const wStepRe = Math.cos(step);
    const wStepIm = Math.sin(step);
    for (let base = 0; base < 64; base += size) {
      let wRe = 1.0, wIm = 0.0;
      for (let k = 0; k < half; k++) {
        const i0 = base + k;
        const i1 = i0 + half;
        const tRe = wRe * re[i1] - wIm * im[i1];
        const tIm = wRe * im[i1] + wIm * re[i1];
        re[i1] = re[i0] - tRe;
        im[i1] = im[i0] - tIm;
        re[i0] += tRe;
        im[i0] += tIm;
        const nwRe = wRe * wStepRe - wIm * wStepIm;
        wIm = wRe * wStepIm + wIm * wStepRe;
        wRe = nwRe;
      }
    }
  }
}

// Reusable scratch buffers for 960-point real DFT (N = 15 * 64: k = 15*k1 + k0, n = 64*n0 + n1)
const SCRATCH_RE64 = Array.from({ length: 15 }, () => new Float64Array(64));
const SCRATCH_IM64 = Array.from({ length: 15 }, () => new Float64Array(64));
const SCRATCH_X480 = new Float64Array(ASTRA_WIN_SAMPLES);

/**
 * Exact 960-point rfft power spectrum matching `peaks.py`:
 *   power[k] = 2 * |rfft(wave, n=960)[k]|^2 / (960 * sum(hanning(480)^2)), k = 0..480 (df = 25 Hz)
 */
export function compute960DftPower(samples480, outPower481 = new Float64Array(481)) {
  let mean = 0.0;
  for (let i = 0; i < ASTRA_WIN_SAMPLES; i++) mean += samples480[i];
  mean /= ASTRA_WIN_SAMPLES;
  for (let i = 0; i < ASTRA_WIN_SAMPLES; i++) {
    SCRATCH_X480[i] = (samples480[i] - mean) * HANN_480[i];
  }

  // 15 parallel 64-point FFTs over n = 15*n1 + n0 (zero-padded beyond 480)
  for (let n0 = 0; n0 < 15; n0++) {
    const re = SCRATCH_RE64[n0];
    const im = SCRATCH_IM64[n0];
    re.fill(0.0);
    im.fill(0.0);
    for (let n1 = 0; n1 < 32; n1++) {
      const idx = 15 * n1 + n0;
      if (idx < ASTRA_WIN_SAMPLES) re[n1] = SCRATCH_X480[idx];
    }
    fft64InPlace(re, im);
  }

  // Combine via 15-point DFT for bins k = 0..480 (k = 64*k0 + k1? No: n = 15*n1 + n0, k = 64*k0 + k1)
  for (let k = 0; k <= 480; k++) {
    const k1 = k & 63;
    const k0 = k >> 6; // 0..7
    let sumRe = 0.0;
    let sumIm = 0.0;
    for (let n0 = 0; n0 < 15; n0++) {
      const gRe = SCRATCH_RE64[n0][k1];
      const gIm = SCRATCH_IM64[n0][k1];
      // Twiddle W_960^(n0 * k) = W_960^(n0 * k1) * W_15^(n0 * k0)
      const tIdx = (n0 * k) % 960;
      const wRe = TW960_COS[tIdx];
      const wIm = TW960_SIN[tIdx];
      sumRe += gRe * wRe - gIm * wIm;
      sumIm += gRe * wIm + gIm * wRe;
    }
    outPower481[k] = (sumRe * sumRe + sumIm * sumIm) * POWER_SCALE_960;
  }
  return outPower481;
}

function percentileLinear(arr, qPct) {
  const sorted = Float64Array.from(arr).sort();
  if (sorted.length === 0) return 0.0;
  const pos = (qPct / 100.0) * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(sorted.length - 1, lo + 1);
  const frac = pos - lo;
  return sorted[lo] * (1.0 - frac) + sorted[hi] * frac;
}

/**
 * Pure-JS exact counterpart of `concepts/astra/host/peaks.py` `_measure()`.
 * Input: 24 kHz mono PCM float array ([-1, 1]).
 */
export function measureTreblePeaks24k(samples24k, opts = {}) {
  const a = samples24k;
  if (!a || a.length < 1680) {
    throw new Error("expected at least 70 ms (1680 samples) of 24 kHz mono audio");
  }
  if (!opts.allowLong && a.length > 720000) {
    throw new Error("expected <= 30 s (720000 samples) of 24 kHz mono audio");
  }

  const nFrames = Math.floor((a.length - ASTRA_WIN_SAMPLES) / ASTRA_HOP_SAMPLES) + 1;
  const refBand = new Float64Array(nFrames);
  const high = new Float64Array(nFrames);
  const power = new Float64Array(481);

  const loRef = Math.floor(100 / 25);   // 4
  const hiRef = Math.floor(11000 / 25); // 440
  const loHigh = Math.floor(3500 / 25); // 140
  const hiHigh = Math.floor(8000 / 25); // 320

  for (let f = 0; f < nFrames; f++) {
    const start = f * ASTRA_HOP_SAMPLES;
    compute960DftPower(a.subarray(start, start + ASTRA_WIN_SAMPLES), power);

    let sRef = 0.0;
    for (let k = loRef; k < hiRef; k++) sRef += power[k];
    refBand[f] = 10.0 * Math.log10(Math.max(sRef, 1e-12));

    let sHigh = 0.0;
    for (let k = loHigh; k < hiHigh; k++) sHigh += power[k];
    high[f] = 10.0 * Math.log10(Math.max(sHigh, 1e-12));
  }

  const refDb = percentileLinear(refBand, 90);
  const indices = [];
  for (let i = 5; i < nFrames - 5; i++) {
    const here = high[i];
    const flank = Math.max(high[i - 5], high[i + 5]);
    if (
      here >= high[i - 1] &&
      here > high[i + 1] &&
      here > refDb - 30.0 &&
      here - flank > 12.0
    ) {
      indices.push(i);
    }
  }

  return {
    nFrames,
    refDb,
    high,
    indices,
    peaksSec: indices.map((i) => Number(((i * ASTRA_HOP_SAMPLES + 240) / ASTRA_PEAKS_SR).toFixed(4))),
  };
}

function pointMetrics(high, refDb, i) {
  const flankDb = Math.max(high[i - 5], high[i + 5]);
  const levelDb = high[i];
  const prominenceDb = levelDb - flankDb;
  const isLocalMax = levelDb >= high[i - 1] && levelDb > high[i + 1];
  return {
    frameIndex: i,
    centreSample: i * ASTRA_HOP_SAMPLES + 240,
    centreSec: Number(((i * ASTRA_HOP_SAMPLES + 240) / ASTRA_PEAKS_SR).toFixed(4)),
    levelDb: Number(levelDb.toFixed(6)),
    flankDb: Number(flankDb.toFixed(6)),
    prominenceDb: Number(prominenceDb.toFixed(6)),
    prominenceMarginDb: Number((prominenceDb - 12.0).toFixed(6)),
    levelMarginDb: Number((levelDb - (refDb - 30.0)).toFixed(6)),
    isLocalMax,
  };
}

/**
 * Pure-JS counterpart of `peaks.py --trace` (`0d920e9`):
 * Compares aligned 24 kHz `before` and `after` PCM renders, reporting added/lost crossings,
 * signed margins above both 12 dB prominence & `ref - 30 dB` level thresholds, and whether
 * the 480-sample centre window is sample-identical (`sameCentreSamples`).
 */
export function traceTrebleCrossings24k(before24k, after24k, opts = {}) {
  if (before24k.length !== after24k.length) {
    throw new Error(`expected equal-length 24 kHz renders (${before24k.length} vs ${after24k.length})`);
  }
  const mBefore = measureTreblePeaks24k(before24k, opts);
  const mAfter = measureTreblePeaks24k(after24k, opts);

  const setB = new Set(mBefore.indices);
  const setA = new Set(mAfter.indices);
  const addedIdx = mAfter.indices.filter((i) => !setB.has(i));
  const lostIdx = mBefore.indices.filter((i) => !setA.has(i));
  const commonIdx = mAfter.indices.filter((i) => setB.has(i));

  let peakB = 0.0, peakA = 0.0;
  for (let n = 0; n < before24k.length; n++) {
    const ab = Math.abs(before24k[n]);
    const aa = Math.abs(after24k[n]);
    if (ab > peakB) peakB = ab;
    if (aa > peakA) peakA = aa;
  }
  const finalPeakDiffDb = 20.0 * Math.log10((peakA + 1e-12) / (peakB + 1e-12));

  const buildEntry = (i) => {
    const start = i * ASTRA_HOP_SAMPLES;
    let maxWinDiff = 0.0;
    for (let k = 0; k < ASTRA_WIN_SAMPLES; k++) {
      const d = Math.abs(after24k[start + k] - before24k[start + k]);
      if (d > maxWinDiff) maxWinDiff = d;
    }
    return {
      frameIndex: i,
      centreSample: i * ASTRA_HOP_SAMPLES + 240,
      centreSec: Number(((i * ASTRA_HOP_SAMPLES + 240) / ASTRA_PEAKS_SR).toFixed(4)),
      sameCentreSamples: maxWinDiff === 0.0,
      maxCentreWindowDiff: Number(maxWinDiff.toExponential(4)),
      before: pointMetrics(mBefore.high, mBefore.refDb, i),
      after: pointMetrics(mAfter.high, mAfter.refDb, i),
    };
  };

  return {
    beforeCount: mBefore.indices.length,
    afterCount: mAfter.indices.length,
    beforeRefDb: Number(mBefore.refDb.toFixed(4)),
    afterRefDb: Number(mAfter.refDb.toFixed(4)),
    finalPeakDiffDb: Number(finalPeakDiffDb.toFixed(6)),
    commonCount: commonIdx.length,
    added: addedIdx.map(buildEntry),
    lost: lostIdx.map(buildEntry),
  };
}

/**
 * Audit a `.koe2` 4-channel coupled-phase-gesture utterance directly with Astra's treble-peak gate!
 */
export function auditKoe2WithAstraPeaks(kanaText, opts = {}) {
  const res = speakKanaViaKoe2PhaseGestures(kanaText, { sr: ASTRA_PEAKS_SR, ...opts });
  const pcm24k = res.sr === ASTRA_PEAKS_SR ? res.samples : resampleTo(res.samples, res.sr, ASTRA_PEAKS_SR);
  const peaks = measureTreblePeaks24k(pcm24k, { allowLong: true });

  // Flag any exposed peaks occurring in the 5..25 ms post-release window of /k/, /t/, /ch/, /ts/
  const postStopPeaks = [];
  for (const ev of res.events) {
    if (ev.kind !== "MORA_4CH" || !ev.tRelease) continue;
    if (!["k", "ky", "t", "ch", "ts"].includes(ev.c)) continue;
    for (let j = 0; j < peaks.peaksSec.length; j++) {
      const dtMs = (peaks.peaksSec[j] - ev.tRelease) * 1000.0;
      if (dtMs >= -5.0 && dtMs <= 30.0) {
        postStopPeaks.push({
          kana: ev.kana,
          c: ev.c,
          dtAfterReleaseMs: Number(dtMs.toFixed(2)),
          peakSec: peaks.peaksSec[j],
          levelDb: Number(peaks.high[peaks.indices[j]].toFixed(2)),
        });
      }
    }
  }

  return {
    kanaText,
    durationSec: Number(res.durationSec.toFixed(4)),
    sobrietyVerdict: res.audit?.verdict ?? null,
    mirrorVerdict: res.mirrorAudit?.verdict ?? null,
    mirrorCoreVetoes: res.mirrorAudit?.coreVetoCount ?? null,
    mirrorTriggered: res.mirrorAudit?.triggeredMirrors ?? [],
    treblePeakCount: peaks.indices.length,
    treblePeaksSec: peaks.peaksSec,
    postStopPeaks,
    refDb: Number(peaks.refDb.toFixed(2)),
    cleanFromExposedStopBursts: postStopPeaks.length === 0,
  };
}

/**
 * `IDEAS.md` #30 / #32 Experiment Helper:
 * Compares continuous 2.5 ms `.koe2` phase-gesture rendering against a 10 ms-quantized frame grid,
 * using Astra's `traceTrebleCrossings24k` and 3-PC lingual trajectory RMS difference.
 */
export function compareSub10msPhaseOffsetEffect(kanaText, opts = {}) {
  const cont = speakKanaViaKoe2PhaseGestures(kanaText, { sr: ASTRA_PEAKS_SR, frameSec: 0.0025, ...opts });
  const quant = speakKanaViaKoe2PhaseGestures(kanaText, { sr: ASTRA_PEAKS_SR, frameSec: 0.010, ...opts });

  const n = Math.min(cont.samples.length, quant.samples.length);
  const contSlice = cont.samples.subarray(0, n);
  const quantSlice = quant.samples.subarray(0, n);
  const trace = traceTrebleCrossings24k(quantSlice, contSlice, { allowLong: true });

  // Compare 3-PC lingual posture trajectories at aligned 10 ms timestamps
  let sumSqQ = 0.0;
  let nComp = 0;
  for (let i = 0; i < quant.frames.length; i++) {
    const fIdxCont = Math.min(cont.frames.length - 1, i * 4);
    const qQ = quant.frames[i].q;
    const qC = cont.frames[fIdxCont].q;
    for (let m = 0; m < 3; m++) {
      const d = qC[m] - qQ[m];
      sumSqQ += d * d;
    }
    nComp += 3;
  }

  return {
    kanaText,
    continuousFrames: cont.frames.length,
    quantized10msFrames: quant.frames.length,
    lingual3PcRmsDiff: Number(Math.sqrt(sumSqQ / Math.max(1, nComp)).toFixed(5)),
    trebleTrace: trace,
    continuousSobriety: cont.audit?.verdict ?? null,
    quantizedSobriety: quant.audit?.verdict ?? null,
  };
}
