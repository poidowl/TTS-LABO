/**
 * src/haruko_gap_audit.mjs — Unified Haruko Anti-Drunk Sobriety + GOLF/ARIS/Astra (k - 0.5)*F0 Gap Falsifier
 *
 * Combines two orthogonal zero-weight Glass-Box CI falsifiers:
 *   1. `measureVowelSobriety`: Carbon's Anti-Drunk / Anti-Pharyngeal-Mud detector
 *      - Audits cycle-to-cycle F0 micro-slur (jitter/wobble), low-mid pharyngeal boom (150-450 Hz vs 500-2500 Hz),
 *        and spectral centroid drift across the vowel nucleus.
 *   2. `measureGolfInterharmonicGap`: GOLF (2024) / ARIS (2026) / Astra Motion Audit 11 (GAP.md)
 *        8-cycle pitch-synchronous harmonic peak (k * F0) vs inter-harmonic valley ((k - 0.5) * F0) meter.
 *
 * Together they catch BOTH failure modes of pure-DSP voices:
 *   - "Drunk / pharyngeal-mud" boomy slurred formants (`FAIL_DRUNK_SLUR`)
 *   - "Breathy / buzzy / phase-smeared" inter-harmonic noise leakage (`FAIL_GAP_BREATH_LEAK`)
 */

import { measureGolfInterharmonicGap, synthAris22Pole2ZeroDecoder } from "./glassbox_pioneers_2026.mjs";

function goertzelBandPower(samples, start, len, sr, loHz, hiHz, stepHz = 40.0) {
  let totalPow = 0.0;
  let bins = 0;
  const end = Math.min(samples.length, start + len);
  const N = end - start;
  if (N < 32) return 0.0;

  for (let f = loHz; f <= hiHz; f += stepHz) {
    const w = (2.0 * Math.PI * f) / sr;
    const coeff = 2.0 * Math.cos(w);
    let s1 = 0.0;
    let s2 = 0.0;
    for (let i = 0; i < N; i++) {
      const hann = 0.5 - 0.5 * Math.cos((2.0 * Math.PI * i) / (N - 1));
      const s0 = samples[start + i] * hann + coeff * s1 - s2;
      s2 = s1;
      s1 = s0;
    }
    const power = (s1 * s1 + s2 * s2 - coeff * s1 * s2) / (N * N);
    totalPow += Math.max(0.0, power);
    bins++;
  }
  return bins > 0 ? totalPow / bins : 0.0;
}

function boomRatioDb(samples, sr, centerSec, windowSec = 0.08) {
  const winLen = Math.min(samples.length, Math.round(sr * windowSec));
  const start = Math.max(0, Math.min(samples.length - winLen, Math.round(centerSec * sr - winLen * 0.5)));
  const low = goertzelBandPower(samples, start, winLen, sr, 150.0, 450.0, 30.0);
  const core = goertzelBandPower(samples, start, winLen, sr, 500.0, 2600.0, 50.0);
  return 10.0 * Math.log10((low + 1e-18) / (core + 1e-18));
}

function referenceBoomDb(v, sr, windowSec = 0.08) {
  const frame = {
    f0: v.f0, voiced: 1.0, rd: v.rd ?? 0.9, f1: v.f1, f2: v.f2, f3: v.f3,
    b1: v.b1, b2: v.b2, b3: v.b3, noiseGain: 0.0025, nasalGate: 0.0,
  };
  const pcm = synthAris22Pole2ZeroDecoder(Array.from({ length: 50 }, () => frame), { sr, hop: Math.round(sr * 0.01) });
  return boomRatioDb(pcm, sr, 0.25, windowSec);
}

function estimateLocalCentroidHz(samples, start, len, sr, f0Hz = 0.0) {
  let num = 0.0;
  let den = 0.0;
  if (f0Hz > 40.0) {
    for (let k = 1; k * f0Hz <= 3600.0; k++) {
      const f = k * f0Hz;
      if (f < 200.0) continue;
      let p = 0.0;
      for (const d of [-0.012, 0.0, 0.012]) {
        p = Math.max(p, goertzelBandPower(samples, start, len, sr, f * (1.0 + d), f * (1.0 + d), 80.0));
      }
      num += f * p;
      den += p;
    }
    return den > 1e-18 ? num / den : 1000.0;
  }
  for (let f = 200.0; f <= 3600.0; f += 80.0) {
    const p = goertzelBandPower(samples, start, len, sr, f, f, 80.0);
    num += f * p;
    den += p;
  }
  return den > 1e-18 ? num / den : 1000.0;
}

function biquadBandpass(x, sr, fc, q) {
  // RBJ constant-0-dB-peak band-pass
  const w = (2.0 * Math.PI * fc) / sr;
  const al = Math.sin(w) / (2.0 * q);
  const a0 = 1.0 + al;
  const b0 = al / a0, b2 = -al / a0;
  const a1 = (-2.0 * Math.cos(w)) / a0, a2 = (1.0 - al) / a0;
  const y = new Float64Array(x.length);
  let x1 = 0.0, x2 = 0.0, y1 = 0.0, y2 = 0.0;
  for (let i = 0; i < x.length; i++) {
    const v = b0 * x[i] + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}

/**
 * Cycle-to-cycle period jitter (mean |dT| / mean T, in %) measured on the ISOLATED FUNDAMENTAL.
 *
 * The earlier estimator counted zero crossings of a moving-average-smoothed waveform. For vowels whose F1 sits on a
 * low harmonic (e.g. /a/: F1 ~ 3 x F0) that waveform has several crossings per glottal cycle, and any neighbouring
 * consonant burst/frication inside the window moves them, so perfectly steady synthetic vowels read 3-4 % "jitter".
 * Here the fundamental is isolated with a 4th-order band-pass at F0 (two cascaded RBJ biquads, Q = 2), warmed up on
 * 6 periods of lead-in audio, and only its rising zero crossings inside the window are used (one per cycle).
 */
function estimateFundamentalJitterPct(samples, start, len, sr, expectedF0Hz) {
  const f0 = Math.max(60.0, expectedF0Hz);
  const expectedPeriod = sr / f0;
  const lead = Math.min(start, Math.round(6.0 * expectedPeriod));
  const from = start - lead;
  const end = Math.min(samples.length, start + len);
  if (end - from < expectedPeriod * 8) return 0.0;

  const seg = samples.subarray ? samples.subarray(from, end) : Float64Array.from(samples.slice(from, end));
  const bp = biquadBandpass(biquadBandpass(seg, sr, Math.min(f0, 0.45 * sr), 2.0), sr, Math.min(f0, 0.45 * sr), 2.0);

  const crossings = [];
  for (let i = Math.max(1, lead); i < bp.length; i++) {
    if (bp[i - 1] <= 0.0 && bp[i] > 0.0) {
      const frac = -bp[i - 1] / Math.max(1e-12, bp[i] - bp[i - 1]);
      crossings.push(i - 1 + frac);
    }
  }
  if (crossings.length < 4) return 0.0;

  const periods = [];
  for (let i = 1; i < crossings.length; i++) {
    const T = crossings[i] - crossings[i - 1];
    if (T > 0.55 * expectedPeriod && T < 1.65 * expectedPeriod) periods.push(T);
  }
  if (periods.length < 3) return 0.0;

  let diffSum = 0.0, meanSum = 0.0;
  for (let i = 0; i < periods.length; i++) {
    meanSum += periods[i];
    if (i > 0) diffSum += Math.abs(periods[i] - periods[i - 1]);
  }
  const meanT = meanSum / periods.length;
  const meanDiff = diffSum / (periods.length - 1);
  return Number(((100.0 * meanDiff) / Math.max(1e-9, meanT)).toFixed(3));
}

/**
 * Carbon Anti-Drunk / Anti-Pharyngeal-Mud Vowel Sobriety Meter.
 */
export function measureVowelSobriety(samples, sr, opts = {}) {
  const f0Hz = opts.f0Hz ?? 250.0;
  const centerSec = opts.centerSec ?? (samples.length / sr) * 0.5;
  const effectiveWinSec = opts.windowSec ?? (opts.vowelDurSec
    ? Math.max(0.032, Math.min(0.08, opts.vowelDurSec * 0.72))
    : 0.08);
  const winLen = Math.min(samples.length, Math.round(sr * effectiveWinSec));
  const start = Math.max(0, Math.min(samples.length - winLen, Math.round(centerSec * sr - winLen * 0.5)));

  const lowBoomPow = goertzelBandPower(samples, start, winLen, sr, 150.0, 450.0, 30.0);
  const coreFormantPow = goertzelBandPower(samples, start, winLen, sr, 500.0, 2600.0, 50.0);
  const rawBoomDb = 10.0 * Math.log10((lowBoomPow + 1e-18) / (coreFormantPow + 1e-18));
  const boomMinusCoreDb = Number((opts.referenceVowel ? rawBoomDb - referenceBoomDb(opts.referenceVowel, sr, effectiveWinSec) : rawBoomDb).toFixed(2));

  const halfWin = Math.max(32, winLen >> 1);
  const cEarly = estimateLocalCentroidHz(samples, start, halfWin, sr, f0Hz);
  const cLate = estimateLocalCentroidHz(samples, start + (winLen - halfWin), halfWin, sr, f0Hz);
  const spanSec = Math.max(0.036, (winLen - halfWin) / sr);
  const centroidDriftHzPer100ms = Number(((Math.abs(cLate - cEarly) / spanSec) * 0.1).toFixed(1));

  const cycleJitterPct = estimateFundamentalJitterPct(samples, start, winLen, sr, f0Hz);

  const maxBoomDb = opts.maxBoomMinusCoreDb ?? 6.5;
  const maxDriftHz = opts.maxCentroidDriftHzPer100ms ?? (opts.vowelDurSec
    ? 320.0 * Math.max(1.25, 0.13 / Math.max(0.032, opts.vowelDurSec))
    : 320.0);
  const maxJitterPct = opts.maxCycleJitterPct ?? 2.5;

  let status = "SOBER_CRISP";
  if (boomMinusCoreDb > maxBoomDb) {
    status = "BOOMY_PHARYNGEAL_MUD";
  } else if (centroidDriftHzPer100ms > maxDriftHz || cycleJitterPct > maxJitterPct) {
    status = "SLURRED_DRUNK_WOBBLE";
  }

  return {
    status,
    boomMinusCoreDb,
    centroidDriftHzPer100ms,
    cycleJitterPct,
    windowSec: Number(effectiveWinSec.toFixed(4)),
  };
}

/**
 * Unified Haruko Sobriety + GOLF/ARIS/Astra Inter-Harmonic Gap Falsifier.
 *
 * Audits a voiced segment at `centerSec` for BOTH:
 *   - Vowel Sobriety (`SOBER_CRISP`)
 *   - Deep Inter-Harmonic Valleys (`(k - 0.5) * F0` below `-18 dB` in `< 2 kHz` core band,
 *     and controlled high-band breathiness in `2-4 kHz` & `4-8 kHz`).
 */
export function measureHarukoSobrietyAndGap(samples, sr, f0Hz, opts = {}) {
  const centerSec = opts.centerSec ?? (samples.length / sr) * 0.5;
  const mode = opts.mode ?? "crisp"; // "crisp" (mid-utterance vowel) | "phrase_tail" (soft breathy release)
  const periodSec = 1.0 / Math.max(50.0, f0Hz);
  const nCycles = opts.nCycles ?? (opts.vowelDurSec
    ? ((opts.vowelDurSec >= 0.075 && 8.0 * periodSec <= 0.80 * opts.vowelDurSec)
      ? 8
      : ((6.0 * periodSec <= 0.88 * opts.vowelDurSec) ? 6 : 4))
    : 8);

  const sobriety = measureVowelSobriety(samples, sr, { ...opts, f0Hz, centerSec });
  const gap = measureGolfInterharmonicGap(samples, sr, f0Hz, centerSec, { nCycles });

  const coreMaxGapDb = mode === "phrase_tail" ? -12.0 : (opts.maxCoreGapDb ?? -18.0);
  const midMaxGapDb = mode === "phrase_tail" ? -4.0 : (opts.maxMidGapDb ?? -14.0);

  const soberGate = sobriety.status === "SOBER_CRISP";
  const gapCoreGate = gap.low_below_2k.gapMinusHarmonicDb <= coreMaxGapDb;
  const gapMidGate = gap.mid_2k_4k.gapMinusHarmonicDb <= midMaxGapDb;

  let verdict = "PASS_SOBER_CLEAN";
  if (!soberGate) {
    verdict = "FAIL_DRUNK_SLUR";
  } else if (!gapCoreGate || !gapMidGate) {
    verdict = "FAIL_GAP_BREATH_LEAK";
  }

  return {
    verdict,
    mode,
    centerSec: Number(centerSec.toFixed(4)),
    f0Hz: Number(f0Hz.toFixed(2)),
    gates: {
      soberGate,
      gapCoreGate,
      gapMidGate,
    },
    sobriety,
    gap,
  };
}
