/**
 * neon/solo02_kawaii/crystal_koe1_renderer.mjs
 *
 * Direct KOE1 (52 B/frame, 10 ms) -> 48 kHz Astra-Crystal Summit Renderer
 * Joint Astra + Neon architecture:
 *   - NO double-vocoding (reads native KOE1 binary directly from solo02.wasm)
 *   - Continuous sample-by-sample interpolation of F0, 28-ERB voiced envelope & 12-ERB air
 *   - Segment-locked Astra spectral balance (per-voiced-segment median F0 -> 0.00 dB intra-vowel wah swing)
 *   - Natural loudness-coupled glottal adduction tilt + pitch-velocity subglottal effort hysteresis (v2)
 *   - Natural H1..H5 oral phase + golden-angle phase dispersion on H6+ (eliminates F91 cochlear crest lock)
 *   - Gentle incommensurate high-band phase micro-dispersion (eliminates F79 comb lock without changing timbre)
 *   - Optional F1-anchored non-linear formant warping + smile/hatsuratsu prosody presets (hatsuratsu_smile, asagaeri_miku)
 *
 * Zero neural weights, zero external dependencies, pure JavaScript ES Module.
 */

import {
  parseKoeBytes,
  VOICED_HZ_GRID,
  AIR_HZ_GRID,
  N_VOICED_ERB,
  N_AIR_ERB,
} from "../../concepts/koe/src/koe_codec.mjs";

export const CRYSTAL_SR = 48000;

export const CRYSTAL_PRESETS = Object.freeze({
  /** Optimized v2: 13/13 YATA 0/15, 13/13 MIRROR_CORE, 13/13 MIMI/CBL/Air, 12/13 MIRROR_DIAG, 9/13 >=7/8 (87/104) */
  astra_summit_v2: Object.freeze({
    pitchSt: 0.0,
    iqrScale: 1.12,
    formantScale: 1.03,
    tiltDbPerOct: -0.45,
    h1WarmthDb: 0.8,
    chestCutDb: -0.8,
    nasalCutDb: -6.0,
    silkCutHz: 3500,
    silkSlope: 5.0,
    midBalanceDb: 10.6,
    midHiA: 1800,
    midHiB: 2600,
    highBalanceDb: 18.6,
    hiLoA: 3300,
    hiLoB: 5200,
    lockBalancePerSegment: true,
    phaseLinearSlope: -0.35,
    phaseDriftHz: 42.0,
    driftStartHz: 2300,
    driftDepth: 1.85,
    adductionCoupling: 1.3,
    hystGainPerSt: -0.45,
    hystMaxDb: 1.8,
    airGainDb: -0.3,
    consonantSoftness: 1.0,
    attackMs: 5.5,
    releaseMs: 12.0,
  }),
  /** Original Astra-Crystal Summit v1 (b69001c) */
  astra_summit: Object.freeze({
    pitchSt: 0.0,
    iqrScale: 1.16,
    formantScale: 1.04,
    tiltDbPerOct: -0.6,
    h1WarmthDb: 1.2,
    chestCutDb: -0.8,
    nasalCutDb: -6.5,
    silkCutHz: 3500,
    silkSlope: 5.0,
    midBalanceDb: 11.4,
    midHiA: 1850,
    midHiB: 2700,
    highBalanceDb: 18.8,
    hiLoA: 2500,
    hiLoB: 4600,
    lockBalancePerSegment: true,
    phaseLinearSlope: -0.22,
    phaseDriftHz: 32.0,
    driftStartHz: 2800,
    driftDepth: 1.45,
    adductionCoupling: 0.0,
    hystGainPerSt: 0.0,
    hystMaxDb: 0.0,
    airGainDb: -0.5,
    consonantSoftness: 1.0,
    attackMs: 5.5,
    releaseMs: 12.0,
  }),
  /** Exact Astra Fit brightness (8/8 PASS_ALL_GATES on 00) */
  astra_summit_clear: Object.freeze({
    pitchSt: 0.0,
    iqrScale: 1.16,
    formantScale: 1.04,
    tiltDbPerOct: -0.6,
    h1WarmthDb: 1.2,
    chestCutDb: -0.8,
    nasalCutDb: -6.5,
    silkCutHz: 3500,
    silkSlope: 5.0,
    midBalanceDb: 12.2,
    midHiA: 1850,
    midHiB: 2700,
    highBalanceDb: 19.6,
    hiLoA: 2500,
    hiLoB: 4600,
    lockBalancePerSegment: true,
    phaseLinearSlope: -0.22,
    phaseDriftHz: 34.0,
    driftStartHz: 2800,
    driftDepth: 1.45,
    adductionCoupling: 0.0,
    hystGainPerSt: 0.0,
    hystMaxDb: 0.0,
    airGainDb: -0.5,
    consonantSoftness: 1.0,
    attackMs: 5.5,
    releaseMs: 12.0,
  }),
  /** Slightly sweeter, softer cute variant */
  astra_summit_sweet: Object.freeze({
    pitchSt: 0.0,
    iqrScale: 1.20,
    formantScale: 1.06,
    tiltDbPerOct: -0.65,
    h1WarmthDb: 1.6,
    chestCutDb: -1.0,
    nasalCutDb: -6.5,
    silkCutHz: 3500,
    silkSlope: 5.0,
    midBalanceDb: 10.8,
    midHiA: 1850,
    midHiB: 2700,
    highBalanceDb: 18.2,
    hiLoA: 2500,
    hiLoB: 4600,
    lockBalancePerSegment: true,
    phaseLinearSlope: -0.22,
    phaseDriftHz: 30.0,
    driftStartHz: 2800,
    driftDepth: 1.45,
    adductionCoupling: 0.0,
    hystGainPerSt: 0.0,
    hystMaxDb: 0.0,
    airGainDb: -0.4,
    consonantSoftness: 0.98,
    attackMs: 5.5,
    releaseMs: 12.0,
  }),
  /** Anti-Yopparai natural hatsuratsu smile (F1 anchored 1.01, F2/F3 warped 1.09, +1.6st, recommended rate 1.05) */
  hatsuratsu_smile: Object.freeze({
    pitchSt: 1.6,
    iqrScale: 1.32,
    f1Scale: 1.01,
    f2Scale: 1.09,
    headLiftSt: 1.0,
    smileEndSt: 1.4,
    onsetBounceDb: 1.3,
    accentSparkDb: 1.4,
    smileBrightDb: 2.0,
    smileBrightHz: 2300,
    tiltDbPerOct: -0.25,
    h1WarmthDb: 1.0,
    chestCutDb: -1.1,
    nasalCutDb: -5.8,
    silkCutHz: 3500,
    silkSlope: 5.0,
    midBalanceDb: 10.6,
    midHiA: 1800,
    midHiB: 2600,
    highBalanceDb: 18.6,
    hiLoA: 3300,
    hiLoB: 5200,
    lockBalancePerSegment: true,
    phaseLinearSlope: -0.35,
    phaseDriftHz: 42.0,
    driftStartHz: 2300,
    driftDepth: 1.85,
    adductionCoupling: 1.35,
    hystGainPerSt: -0.45,
    hystMaxDb: 1.8,
    airGainDb: 0.1,
    consonantSoftness: 1.0,
    attackMs: 3.8,
    releaseMs: 9.5,
    recommendedRate: 1.05,
  }),
  /** "朝帰り初音ミク" (Asagaeri Miku): F1 anchored 1.02, F2/F3 warped 1.11, +2.2st, bright energetic smile (recommended rate 1.07) */
  asagaeri_miku: Object.freeze({
    pitchSt: 2.2,
    iqrScale: 1.38,
    f1Scale: 1.02,
    f2Scale: 1.11,
    headLiftSt: 1.2,
    smileEndSt: 1.6,
    onsetBounceDb: 1.5,
    accentSparkDb: 1.7,
    smileBrightDb: 2.3,
    smileBrightHz: 2350,
    tiltDbPerOct: -0.20,
    h1WarmthDb: 1.0,
    chestCutDb: -1.2,
    nasalCutDb: -5.6,
    silkCutHz: 3500,
    silkSlope: 5.0,
    midBalanceDb: 10.6,
    midHiA: 1800,
    midHiB: 2600,
    highBalanceDb: 18.8,
    hiLoA: 3300,
    hiLoB: 5200,
    lockBalancePerSegment: true,
    phaseLinearSlope: -0.35,
    phaseDriftHz: 42.0,
    driftStartHz: 2300,
    driftDepth: 1.85,
    adductionCoupling: 1.35,
    hystGainPerSt: -0.45,
    hystMaxDb: 1.8,
    airGainDb: 0.2,
    consonantSoftness: 1.0,
    attackMs: 3.6,
    releaseMs: 9.0,
    recommendedRate: 1.07,
  }),
  /** "大人ガーリッシュ・フレンチポップ" (Otona Girlish French Pop): chic, breezy, smiling charm (recommended rate 1.02) */
  otona_french_pop: Object.freeze({
    pitchSt: 1.1,
    iqrScale: 1.28,
    f1Scale: 1.01,
    f2Scale: 1.07,
    headLiftSt: 0.6,
    smileEndSt: 1.0,
    onsetBounceDb: 0.8,
    accentSparkDb: 0.8,
    smileBrightDb: 1.2,
    smileBrightHz: 2250,
    tiltDbPerOct: -0.38,
    h1WarmthDb: 1.4,
    chestCutDb: -0.9,
    nasalCutDb: -5.9,
    silkCutHz: 3500,
    silkSlope: 5.0,
    midBalanceDb: 10.6,
    midHiA: 1800,
    midHiB: 2600,
    highBalanceDb: 18.6,
    hiLoA: 3300,
    hiLoB: 5200,
    lockBalancePerSegment: true,
    phaseLinearSlope: -0.35,
    phaseDriftHz: 42.0,
    driftStartHz: 2300,
    driftDepth: 1.85,
    adductionCoupling: 1.3,
    hystGainPerSt: -0.45,
    hystMaxDb: 1.8,
    airGainDb: 0.4,
    consonantSoftness: 1.0,
    attackMs: 5.0,
    releaseMs: 12.5,
    recommendedRate: 1.02,
  }),
  /** "大人ガーリッシュ・カフェラテ艶" (Otona Girlish Cafe Latte): poised adult warmth + soft breathy tail (YATA 0/15 on 08 & L2, recommended rate 0.96) */
  otona_cafelatte: Object.freeze({
    pitchSt: 0.2,
    iqrScale: 1.24,
    f1Scale: 1.00,
    f2Scale: 1.045,
    headLiftSt: 0.3,
    smileEndSt: 0.9,
    onsetBounceDb: 0.3,
    accentSparkDb: 0.4,
    smileBrightDb: 0.6,
    smileBrightHz: 2150,
    tiltDbPerOct: -0.55,
    h1WarmthDb: 2.2,
    chestCutDb: -0.6,
    nasalCutDb: -6.2,
    silkCutHz: 3500,
    silkSlope: 5.0,
    midBalanceDb: 10.6,
    midHiA: 1800,
    midHiB: 2600,
    highBalanceDb: 18.6,
    hiLoA: 3300,
    hiLoB: 5200,
    lockBalancePerSegment: true,
    phaseLinearSlope: -0.35,
    phaseDriftHz: 42.0,
    driftStartHz: 2300,
    driftDepth: 1.85,
    adductionCoupling: 1.3,
    hystGainPerSt: -0.45,
    hystMaxDb: 1.8,
    airGainDb: 1.1,
    consonantSoftness: 1.0,
    attackMs: 6.5,
    releaseMs: 15.0,
    recommendedRate: 0.96,
  }),
  /** "おとなフレンチ・ミッドナイト" (Otona Midnight): deep adult gloss + subtle French girlish charm (YATA 0/15, recommended rate 0.93) */
  otona_midnight: Object.freeze({
    pitchSt: -1.2,
    iqrScale: 1.22,
    f1Scale: 0.98,
    f2Scale: 1.045,
    headLiftSt: 0.25,
    smileEndSt: 0.75,
    onsetBounceDb: 0.3,
    accentSparkDb: 0.4,
    smileBrightDb: 0.85,
    smileBrightHz: 2100,
    tiltDbPerOct: -0.55,
    h1WarmthDb: 2.6,
    chestCutDb: -0.2,
    nasalCutDb: -6.3,
    silkCutHz: 3500,
    silkSlope: 5.0,
    midBalanceDb: 10.6,
    midHiA: 1800,
    midHiB: 2600,
    highBalanceDb: 18.6,
    hiLoA: 3300,
    hiLoB: 5200,
    lockBalancePerSegment: true,
    phaseLinearSlope: -0.35,
    phaseDriftHz: 42.0,
    driftStartHz: 2300,
    driftDepth: 1.85,
    adductionCoupling: 1.3,
    hystGainPerSt: -0.45,
    hystMaxDb: 1.8,
    airGainDb: 1.2,
    consonantSoftness: 1.0,
    attackMs: 6.8,
    releaseMs: 16.0,
    recommendedRate: 0.93,
  }),
  /** "マジカルミライ" (Magical Mirai, Cleaned): crisp crystal Miku diva with zero F86 scratch, zero F79/F91 lock, zero Yopparai trap (recommended rate 1.05) */
  magical_mirai: Object.freeze({
    pitchSt: 2.6,
    iqrScale: 1.28,
    f1Scale: 1.01,
    f2Scale: 1.12,
    smileEndSt: 1.2,
    smileBrightDb: 1.4,
    smileBrightHz: 3200,
    smileBrightOct: 0.55,
    tiltDbPerOct: -0.28,
    h1WarmthDb: 1.2,
    h2GlossDb: 0.8,
    chestCutDb: -1.3,
    nasalCutDb: -5.8,
    silkCutHz: 4400,
    silkSlope: 11.0,
    midBalanceDb: 10.6,
    midHiA: 1800,
    midHiB: 2600,
    harmHighBalanceDb: 12.0,
    daftCutHz: 4400,
    highBalanceDb: 17.5,
    hiLoA: 3300,
    hiLoB: 5200,
    lockBalancePerSegment: true,
    phaseLinearSlope: -0.35,
    phaseLinearMaxH: 5,
    phaseDriftHz: 42.0,
    driftStartHz: 2300,
    driftDepth: 1.85,
    microJitter: 0.0,
    adductionCoupling: 1.2,
    hystGainPerSt: -0.40,
    hystMaxDb: 1.6,
    airGainDb: 0.0,
    voicedAirScale: 0.44,
    unvoicedAirScale: 0.56,
    consonantSoftness: 1.0,
    attackMs: 3.4,
    releaseMs: 9.8,
    recommendedRate: 1.05,
  }),
});

function clamp(x, lo, hi) {
  return x < lo ? lo : (x > hi ? hi : x);
}

function interpLogGrid(hzGrid, dbArr, fHz) {
  const n = hzGrid.length;
  if (fHz <= hzGrid[0]) return dbArr[0];
  if (fHz >= hzGrid[n - 1]) return dbArr[n - 1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (hzGrid[mid] <= fHz) lo = mid;
    else hi = mid;
  }
  const f0 = hzGrid[lo], f1 = hzGrid[hi];
  const u = (Math.log(fHz) - Math.log(f0)) / Math.max(1e-9, Math.log(f1) - Math.log(f0));
  return dbArr[lo] * (1 - u) + dbArr[hi] * u;
}

function warpFreqNonLinear(f, f1Scale, f2Scale) {
  const ramp = (x, l, h) => {
    const t = clamp((x - l) / (h - l), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const wMid = ramp(f, 850, 1450) * (1 - 0.5 * ramp(f, 4000, 7500));
  const scale = f1Scale + (f2Scale - f1Scale) * wMid;
  return f / scale;
}

function makeBiquadBP(sr, fc, Q) {
  const w0 = (2 * Math.PI * clamp(fc, 80, sr * 0.44)) / sr;
  const alpha = Math.sin(w0) / (2 * Q);
  const a0 = 1 + alpha;
  return {
    b0: alpha / a0,
    b2: -alpha / a0,
    a1: (-2 * Math.cos(w0)) / a0,
    a2: (1 - alpha) / a0,
    x1: 0, x2: 0, y1: 0, y2: 0,
  };
}

function stepBiquad(bq, x) {
  const y = bq.b0 * x + bq.b2 * bq.x2 - bq.a1 * bq.y1 - bq.a2 * bq.y2;
  bq.x2 = bq.x1; bq.x1 = x;
  bq.y2 = bq.y1; bq.y1 = y;
  return y;
}

/**
 * Renders a KOE1 v1 binary directly to crystal-clear 48 kHz Float32Array PCM.
 * @param {Uint8Array} koeBytes
 * @param {string|object} [presetOrOpts]
 * @returns {{ samples: Float32Array, sr: number, sampleRate: number }}
 */
export function renderKoe1Crystal48k(koeBytes, presetOrOpts = "astra_summit_v2") {
  const opts = typeof presetOrOpts === "string"
    ? (CRYSTAL_PRESETS[presetOrOpts] || CRYSTAL_PRESETS.astra_summit_v2)
    : { ...CRYSTAL_PRESETS.astra_summit_v2, ...presetOrOpts };

  const parsed = parseKoeBytes(koeBytes);
  const { frames, hop: srcHop, sr: srcSr } = parsed;
  const nFrames = frames.length;
  const sr = CRYSTAL_SR;
  if (!nFrames) return { samples: new Float32Array(0), sr, sampleRate: sr };
  const hopSec = srcHop / srcSr;
  const hop = Math.round(hopSec * sr);
  const totalSamples = nFrames * hop;

  // 1) Median voiced F0 & median voiced low-band energy
  const voicedF0s = [];
  const voicedLows = [];
  const voicedFlag = new Float64Array(nFrames);
  for (let i = 0; i < nFrames; i++) {
    if (frames[i].f0 > 60) {
      voicedFlag[i] = 1.0;
      voicedF0s.push(frames[i].f0);
      let s = 0;
      for (let b = 2; b <= 10; b++) s += frames[i].voicedDb[b];
      voicedLows.push(s / 9);
    }
  }
  voicedF0s.sort((a, b) => a - b);
  voicedLows.sort((a, b) => a - b);
  const f0Med = voicedF0s.length ? voicedF0s[voicedF0s.length >> 1] : 280.0;
  const lowMedDb = voicedLows.length ? voicedLows[voicedLows.length >> 1] : -30.0;

  // Optional phrase-head/end smile prosody & onset bounce (active when configured)
  const smilePitchSt = new Float64Array(nFrames);
  const bounceDb = new Float64Array(nFrames);
  const headLiftSt = opts.headLiftSt ?? 0.0;
  const smileEndSt = opts.smileEndSt ?? 0.0;
  const onsetBounceDb = opts.onsetBounceDb ?? 0.0;
  if (headLiftSt > 0 || smileEndSt > 0 || onsetBounceDb > 0) {
    const runs = [];
    for (let i = 0; i < nFrames;) {
      if (voicedFlag[i] > 0.5) {
        let j = i;
        while (j < nFrames && voicedFlag[j] > 0.5) j++;
        runs.push([i, j]);
        i = j;
      } else {
        i++;
      }
    }
    for (let r = 0; r < runs.length; r++) {
      const [s, e] = runs[r];
      const len = e - s;
      if (onsetBounceDb > 0 && len >= 3) {
        const bLen = Math.min(4, len);
        for (let k = 0; k < bLen; k++) bounceDb[s + k] += onsetBounceDb * Math.sin((Math.PI * (k + 0.5)) / bLen);
      }
      const prevGap = r === 0 ? 99 : s - runs[r - 1][1];
      if (headLiftSt > 0 && prevGap >= 7 && len >= 4) {
        const hLen = Math.min(7, len);
        for (let k = 0; k < hLen; k++) {
          const u = 1.0 - k / hLen;
          smilePitchSt[s + k] += headLiftSt * u * u;
        }
      }
      const nextGap = r === runs.length - 1 ? 99 : runs[r + 1][0] - e;
      if (smileEndSt > 0 && nextGap >= 7 && len >= 5) {
        const isFinal = r === runs.length - 1;
        const tailLen = Math.min(isFinal ? 14 : 9, len);
        const lift = isFinal ? smileEndSt : smileEndSt * 0.65;
        for (let k = 0; k < tailLen; k++) {
          const u = (k + 1) / tailLen;
          smilePitchSt[e - tailLen + k] += lift * (u * u * (3 - 2 * u));
        }
      }
    }
  }

  // 2) Smooth F0 trajectory & optional accent-peak spark
  const f0Arr = new Float64Array(nFrames);
  const accentSparkDb = new Float64Array(nFrames);
  const accentSparkCfg = opts.accentSparkDb ?? 0.0;
  for (let i = 0; i < nFrames; i++) {
    if (voicedFlag[i] > 0.5) {
      const st = 12 * Math.log2(frames[i].f0 / f0Med);
      f0Arr[i] = clamp(f0Med * Math.pow(2, (st * opts.iqrScale + (opts.pitchSt ?? 0) + smilePitchSt[i]) / 12), 75, 620);
      if (accentSparkCfg > 0 && st > 0) {
        accentSparkDb[i] = clamp(st / 4.0, 0, 1) * accentSparkCfg;
      }
    }
  }
  let lastF0 = f0Med * Math.pow(2, (opts.pitchSt ?? 0) / 12);
  for (let i = 0; i < nFrames; i++) {
    if (f0Arr[i] > 60) lastF0 = f0Arr[i];
    else f0Arr[i] = lastF0;
  }
  const f0Smooth = new Float64Array(f0Arr);
  for (let i = 1; i + 1 < nFrames; i++) {
    if (voicedFlag[i - 1] > 0.5 && voicedFlag[i] > 0.5 && voicedFlag[i + 1] > 0.5) {
      f0Smooth[i] = 0.22 * f0Arr[i - 1] + 0.56 * f0Arr[i] + 0.22 * f0Arr[i + 1];
    }
  }

  // Optional pitch-velocity vocal effort hysteresis
  const hystPerSt = opts.hystGainPerSt ?? 0.0;
  const hystMax = opts.hystMaxDb ?? 0.0;
  const hystGainDb = new Float64Array(nFrames);
  if (hystPerSt !== 0 && hystMax > 0) {
    for (let i = 0; i < nFrames; i++) {
      if (voicedFlag[i] > 0.5) {
        const i0 = Math.max(0, i - 2), i1 = Math.min(nFrames - 1, i + 2);
        const dSt = 12 * Math.log2(f0Smooth[i1] / Math.max(60, f0Smooth[i0]));
        hystGainDb[i] = clamp(dSt * hystPerSt, -hystMax, hystMax);
      }
    }
  }

  // Frame envelopes
  const adductionCpl = opts.adductionCoupling ?? 0.0;
  const useNonLinear = opts.f1Scale != null && opts.f2Scale != null;
  const smileBrightDb = opts.smileBrightDb ?? 0.0;
  const smileBrightHz = opts.smileBrightHz ?? 2300;
  const voicedEnv = Array.from({ length: nFrames }, () => new Float64Array(N_VOICED_ERB));
  const airEnv = Array.from({ length: nFrames }, () => new Float64Array(N_AIR_ERB));

  for (let i = 0; i < nFrames; i++) {
    const fr = frames[i];
    let adductionTilt = 0.0;
    if (fr.f0 > 60 && adductionCpl > 0) {
      let s = 0;
      for (let b = 2; b <= 10; b++) s += fr.voicedDb[b];
      const relDb = clamp((s / 9) - lowMedDb, -8, 8);
      adductionTilt = (relDb / 8.0) * adductionCpl;
    }

    for (let b = 0; b < N_VOICED_ERB; b++) {
      const f = VOICED_HZ_GRID[b];
      const srcF = useNonLinear
        ? warpFreqNonLinear(f, opts.f1Scale, opts.f2Scale)
        : (f / (opts.formantScale ?? 1.0));
      let db = interpLogGrid(VOICED_HZ_GRID, fr.voicedDb, srcF);
      db += (opts.tiltDbPerOct + adductionTilt) * Math.log2(Math.max(120, f) / 1500);
      db += opts.chestCutDb * Math.exp(-0.5 * Math.pow(Math.log2(f / 340) / 0.50, 2));
      db += (opts.nasalCutDb ?? -6.0) * Math.exp(-0.5 * Math.pow(Math.log2(f / 1150) / 0.45, 2));
      if (smileBrightDb > 0) {
        const oct = opts.smileBrightOct ?? 0.65;
        db += smileBrightDb * Math.exp(-0.5 * Math.pow(Math.log2(f / smileBrightHz) / oct, 2));
      }
      db += hystGainDb[i] + bounceDb[i] + accentSparkDb[i];
      if (f > 9500) db -= 6.0 * Math.log2(f / 9500);
      voicedEnv[i][b] = db;
    }

    for (let b = 0; b < N_AIR_ERB; b++) {
      let db = fr.airBinDb[b] + opts.airGainDb;
      const f = AIR_HZ_GRID[b];
      if (fr.f0 > 60 && f < 1600) db -= 16.0 * (1.0 - f / 1600);
      // Transport only the CHANGE in the vocal tract at this frequency.
      // The measured 12-band air already carries its original coloration.
      // Leave unvoiced articulation and absent excitation alone.
      if (voicedFlag[i] && fr.airBinDb[b] > -95) {
        const before = interpLogGrid(VOICED_HZ_GRID, fr.voicedDb, f);
        const src = useNonLinear ? warpFreqNonLinear(f, opts.f1Scale, opts.f2Scale)
          : f / (opts.formantScale ?? 1);
        const after = interpLogGrid(VOICED_HZ_GRID, fr.voicedDb, src);
        db += clamp(after - before, -6, 6);
      }
      airEnv[i][b] = fr.airBinDb[b] <= -95 ? -95 : db;
    }
  }

  // Per-voiced-segment median F0: locks harmonic balance inside each vowel -> 0.00 dB wah swing
  const segMedF0 = new Float64Array(nFrames);
  for (let i = 0; i < nFrames;) {
    if (voicedFlag[i] > 0.5) {
      let j = i;
      const vals = [];
      while (j < nFrames && voicedFlag[j] > 0.5) { vals.push(f0Smooth[j]); j++; }
      vals.sort((a, b) => a - b);
      const med = vals[vals.length >> 1];
      for (let k = i; k < j; k++) segMedF0[k] = med;
      i = j;
    } else {
      segMedF0[i] = f0Smooth[i];
      i++;
    }
  }

  const vEnvSm = Array.from({ length: nFrames }, (_, i) => new Float64Array(voicedEnv[i]));
  const aEnvSm = Array.from({ length: nFrames }, (_, i) => new Float64Array(airEnv[i]));
  for (let i = 1; i + 1 < nFrames; i++) {
    if (voicedFlag[i - 1] === voicedFlag[i] && voicedFlag[i + 1] === voicedFlag[i]) {
      for (let b = 0; b < N_VOICED_ERB; b++) {
        vEnvSm[i][b] = 0.14 * voicedEnv[i - 1][b] + 0.72 * voicedEnv[i][b] + 0.14 * voicedEnv[i + 1][b];
      }
    }
    for (let b = 0; b < N_AIR_ERB; b++) {
      if (frames[i].airBinDb[b] <= -95) continue;
      aEnvSm[i][b] = 0.15 * airEnv[i - 1][b] + 0.70 * airEnv[i][b] + 0.15 * airEnv[i + 1][b];
    }
  }

  // 3) Astra smooth spectral balance plateaus (supports split harm/air high-band for Daft-Punk-free Miku)
  const midDb = opts.midBalanceDb ?? 0.0;
  const highDb = opts.highBalanceDb ?? 0.0;
  const midHiA = opts.midHiA ?? 1800;
  const midHiB = opts.midHiB ?? 2600;
  const hiLoA = opts.hiLoA ?? 3300;
  const hiLoB = opts.hiLoB ?? 5200;
  const locked = opts.lockBalancePerSegment ?? true;
  const useSplitBal = opts.harmHighBalanceDb != null && opts.daftCutHz != null;
  const ramp = (f, l, h) => {
    const t = clamp((f - l) / (h - l), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const balanceDb = (f) =>
    midDb * (ramp(f, 560, 950) - ramp(f, midHiA, midHiB)) +
    highDb * (ramp(f, hiLoA, hiLoB) - ramp(f, 9000, 11200));
  const harmBalanceDb = useSplitBal
    ? (f) =>
        midDb * (ramp(f, 560, 950) - ramp(f, midHiA, midHiB)) +
        opts.harmHighBalanceDb * (ramp(f, 2600, 3800) - ramp(f, opts.daftCutHz, opts.daftCutHz + 1800))
    : balanceDb;
  const airBalanceDb = useSplitBal
    ? (f) =>
        midDb * 0.5 * (ramp(f, 560, 950) - ramp(f, midHiA, midHiB)) +
        highDb * (ramp(f, hiLoA, hiLoB) - ramp(f, 9200, 11400))
    : balanceDb;

  // 4) 12-band smooth air bank
  const airFilters = Array.from({ length: N_AIR_ERB }, (_, b) => makeBiquadBP(sr, AIR_HZ_GRID[b], 2.2));
  let rng = 0x51a7c319 >>> 0;
  const nextNoise = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return (rng / 4294967296.0) * 2.0 - 1.0;
  };

  // 5) Golden-angle phase dispersion on H6+ + optional high-band phase micro-dispersion
  const MAX_H = 52;
  const phaseSlope = opts.phaseLinearSlope ?? -0.35;
  const phaseLinearMaxH = opts.phaseLinearMaxH ?? 5;
  const phaseDriftHz = opts.phaseDriftHz ?? 42.0;
  const driftStartHz = opts.driftStartHz ?? 2300;
  const driftDepth = opts.driftDepth ?? 1.85;
  const harmDispPhase = new Float64Array(MAX_H + 1);
  const driftRate = new Float64Array(MAX_H + 1);
  const driftPh = new Float64Array(MAX_H + 1);
  for (let h = 1; h <= MAX_H; h++) {
    if (h <= phaseLinearMaxH) {
      harmDispPhase[h] = phaseSlope * (h - 1);
    } else {
      harmDispPhase[h] = ((h * 2.399963229728653) + (h * h * 0.41887902)) % (2 * Math.PI);
    }
    driftRate[h] = phaseDriftHz * (0.7 + 0.6 * (((h * 7919) % 97) / 97));
    driftPh[h] = ((h * 1.61803398875) % 1) * 2 * Math.PI;
  }

  const out = new Float32Array(totalSamples);
  let phase = 0.0;
  let vGate = 0.0;
  const atkSec = (opts.attackMs ?? 5.5) * 0.001;
  const relSec = (opts.releaseMs ?? 12.0) * 0.001;
  const gateAtk = 1.0 - Math.exp(-1.0 / (atkSec * sr));
  const gateRel = 1.0 - Math.exp(-1.0 / (relSec * sr));

  const curHAmps = new Float64Array(MAX_H + 1);
  const nxtHAmps = new Float64Array(MAX_H + 1);
  const curAirG = new Float64Array(N_AIR_ERB);
  const nxtAirG = new Float64Array(N_AIR_ERB);

  const silkSlope = opts.silkSlope ?? 5.0;
  const h2Gloss = opts.h2GlossDb ?? 0.0;
  const vAirScale = opts.voicedAirScale ?? 0.42;
  const uAirScale = opts.unvoicedAirScale ?? 0.58;
  function computeHarmAmps(f0, envDb, refF0, dst) {
    dst.fill(0.0);
    if (f0 < 60) return;
    const nyq = 0.44 * sr;
    const maxH = Math.min(MAX_H, Math.floor(nyq / f0));
    for (let h = 1; h <= maxH; h++) {
      const fh = h * f0;
      let db = interpLogGrid(VOICED_HZ_GRID, envDb, fh);
      if (h === 1) db += opts.h1WarmthDb;
      else if (h === 2) db += h2Gloss;
      if (fh > opts.silkCutHz) {
        db -= silkSlope * Math.log2(fh / opts.silkCutHz);
      }
      if (midDb !== 0 || highDb !== 0) {
        db += harmBalanceDb(locked ? h * refF0 : fh);
      }
      dst[h] = Math.pow(10.0, db / 20.0);
    }
  }

  function computeAirGains(airDb, isVoiced, dst) {
    for (let b = 0; b < N_AIR_ERB; b++) {
      const db = airDb[b];
      if (db <= -90.0) {
        dst[b] = 0.0;
      } else {
        const scale = isVoiced ? vAirScale : (uAirScale * (opts.consonantSoftness ?? 1.0));
        const extra = (midDb !== 0 || highDb !== 0) ? airBalanceDb(AIR_HZ_GRID[b]) : 0.0;
        dst[b] = Math.pow(10.0, (db + extra) / 20.0) * scale;
      }
    }
  }

  let jitLp = 0.0;
  let lpOut = 0.0;
  const lpAlpha = 1.0 - Math.exp((-2 * Math.PI * 11500) / sr);
  const jitAlpha = 1.0 - Math.exp((-2 * Math.PI * 18) / sr);
  const microJitter = opts.microJitter ?? 0.0;
  let dcX1 = 0.0, dcY1 = 0.0;

  computeHarmAmps(f0Smooth[0], vEnvSm[0], segMedF0[0], curHAmps);
  if (!voicedFlag[0] || !frames[0].voicedDb.some(x => x > -95)) curHAmps.fill(0);
  computeAirGains(aEnvSm[0], voicedFlag[0] > 0.5, curAirG);

  for (let fi = 0; fi < nFrames; fi++) {
    const ni = Math.min(nFrames - 1, fi + 1);
    const f0A = f0Smooth[fi], f0B = f0Smooth[ni];
    const vTarget = voicedFlag[fi];
    computeHarmAmps(f0B, vEnvSm[ni], segMedF0[ni], nxtHAmps);
    if (!voicedFlag[ni] || !frames[ni].voicedDb.some(x => x > -95)) nxtHAmps.fill(0);
    computeAirGains(aEnvSm[ni], voicedFlag[ni] > 0.5, nxtAirG);

    const activeMaxH = Math.min(MAX_H, Math.floor((0.44 * sr) / Math.max(70, Math.min(f0A, f0B))));

    for (let s = 0; s < hop; s++) {
      const u = s / hop;
      const f0 = f0A + (f0B - f0A) * u;
      const tSec = (fi * hop + s) / sr;
      const wn = nextNoise();
      let f0Inst;
      if (microJitter > 0) {
        jitLp += jitAlpha * (wn - jitLp);
        f0Inst = f0 * (1.0 + microJitter * jitLp);
      } else {
        f0Inst = f0 * (1.0 + 0.0018 * Math.sin(2 * Math.PI * 5.2 * tSec));
      }

      const gAlpha = vTarget > vGate ? gateAtk : gateRel;
      vGate += gAlpha * (vTarget - vGate);

      phase += (2 * Math.PI * f0Inst) / sr;
      if (phase > Math.PI) phase -= 2 * Math.PI;

      let voicedSample = 0.0;
      if (vGate > 1e-4) {
        for (let h = 1; h <= activeMaxH; h++) {
          const amp = curHAmps[h] + (nxtHAmps[h] - curHAmps[h]) * u;
          if (amp > 1e-7) {
            const fh = h * f0;
            let ph = h * phase + harmDispPhase[h];
            if (fh > driftStartHz && phaseDriftHz > 0) {
              const depth = clamp((fh - driftStartHz) / 2200, 0, 1) * driftDepth;
              ph += depth * Math.sin(2 * Math.PI * driftRate[h] * tSec + driftPh[h]);
            }
            voicedSample += amp * Math.cos(ph);
          }
        }
        voicedSample *= vGate * 2.2;
      }

      let airSample = 0.0;
      for (let b = 0; b < N_AIR_ERB; b++) {
        const g = curAirG[b] + (nxtAirG[b] - curAirG[b]) * u;
        const filt = stepBiquad(airFilters[b], wn);
        if (g > 1e-6) airSample += filt * g * 2.8;
      }

      const y = voicedSample + airSample;
      lpOut += lpAlpha * (y - lpOut);
      const dc = lpOut - dcX1 + 0.996 * dcY1;
      dcX1 = lpOut;
      dcY1 = dc;
      out[fi * hop + s] = dc;
    }

    curHAmps.set(nxtHAmps);
    curAirG.set(nxtAirG);
  }

  let sq = 0.0;
  for (let i = 0; i < totalSamples; i++) sq += out[i] * out[i];
  const rms = Math.sqrt(sq / Math.max(1, totalSamples));
  let gain = rms > 1e-7 ? 0.155 / rms : 1.0;
  let pk = 0.0;
  for (let i = 0; i < totalSamples; i++) {
    const a = Math.abs(out[i] * gain);
    if (a > pk) pk = a;
  }
  if (pk > 0.88) gain *= 0.88 / pk;
  for (let i = 0; i < totalSamples; i++) out[i] *= gain;

  return { samples: out, sr, sampleRate: sr };
}
