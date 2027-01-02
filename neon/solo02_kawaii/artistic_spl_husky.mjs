/**
 * neon/solo02_kawaii/artistic_spl_husky.mjs
 *
 * Pure-DSP 48 kHz Artistic Subglottal-Pressure (SPL) Controlled Husky Voice Renderer.
 * Zero neural weights, zero external dependencies, MIT license.
 *
 * Physical design:
 *  - Replaces forced RMS loudness normalization (which over-boosts soft breathy passages)
 *    with peak-calibrated real SPL dynamics driven by a continuous subglottal pressure curve P(t).
 *  - High P(t) (pitch-accent nuclei): 0 dB peak SPL, tighter glottal closure (pearl sheen),
 *    minimal silk breath (0.13-0.16) so /m/ and stressed vowels stay crystal clear.
 *  - Low P(t) (soft syllables, intimate pauses, phrase tails): real SPL drops (-5..-12 dB),
 *    glottal spectral slope relaxes smoothly, and high-passed (>=1.65 kHz, Q=4.8, 2-pole 4.7 kHz
 *    mucosal-smoothed) vocal-tract silk breath blooms softly without muddying F1 or /m/.
 *  - Preserves Solo02's 4-10.5 kHz airFilters wide open (zero 5 kHz LPF dulling).
 */

import { CRYSTAL_SR } from "./crystal_koe1_renderer.mjs";
import {
  parseKoeBytes,
  VOICED_HZ_GRID,
  AIR_HZ_GRID,
  N_VOICED_ERB,
  N_AIR_ERB,
} from "../../concepts/koe/src/koe_codec.mjs";

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function ramp(f, l, h) {
  const t = clamp((f - l) / (h - l), 0, 1);
  return t * t * (3 - 2 * t);
}

function interpLogGrid(hzGrid, dbArr, fHz) {
  const n = hzGrid.length;
  if (fHz <= hzGrid[0]) return dbArr[0];
  if (fHz >= hzGrid[n - 1]) return dbArr[n - 1];
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (hzGrid[mid] <= fHz) lo = mid;
    else hi = mid;
  }
  const f0 = hzGrid[lo];
  const f1 = hzGrid[hi];
  const u = (Math.log(fHz) - Math.log(f0)) / Math.max(1e-9, Math.log(f1) - Math.log(f0));
  return dbArr[lo] * (1 - u) + dbArr[hi] * u;
}

function warpFreqNonLinear(f, f1Scale, f2Scale) {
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
    x1: 0,
    x2: 0,
    y1: 0,
    y2: 0,
  };
}

function stepBiquad(bq, x) {
  const y = bq.b0 * x + bq.b2 * bq.x2 - bq.a1 * bq.y1 - bq.a2 * bq.y2;
  bq.x2 = bq.x1;
  bq.x1 = x;
  bq.y2 = bq.y1;
  bq.y1 = y;
  return y;
}

const ARTISTIC_SPL_BASE = {
  rate: 0.82,
  pitchSt: -2.2,
  iqrScale: 0.97,
  f1Scale: 1.01,
  f2Scale: 1.065,
  tiltDbPerOct: -0.60,
  chestCutDb: -1.4,
  nasalCutDb: -6.5,
  presence23kDb: 2.0,
  h1WarmthDb: 5.3,
  h2GlossDb: -1.1,
  silkCutHz: 2750,
  daftCutHz: 2750,
  silkSlope: 11.0,
  midHarmBoostDb: 7.9,
  harmHighBalanceDb: 7.0,
  highBalanceDb: 10.2,
  airGainDb: 0.45,
  voicedAirScale: 0.41,
  unvoicedAirScale: 0.56,
  finalDropSt: -2.3,
  finalDropMs: 310,
  vibDepth: 0.0046,
};

export const ARTISTIC_SPL_PRESETS = {
  /** Verified 13/13 YATA 0/15, 13/13 AirCaress clean (min 81%), 13/13 YopOK, Gate 83/104 */
  spl_1_nanpasen: {
    ...ARTISTIC_SPL_BASE,
    masterSplDb: 0.0,
    softDropDb: -5.5,
    tailDropDb: -10.0,
    secondPhraseIntimateDb: 0.0,
    extraMidPauseMs: 0,
    breathAtHighP: 0.14,
    breathAtLowP: 0.62,
    slopeAtHighP: 1.25,
    slopeAtLowP: 2.85,
  },
  /** Intimate distance & hesitation pause after first comma (+220ms, -5.5 dB second phrase) */
  spl_2_intimate_arc: {
    ...ARTISTIC_SPL_BASE,
    masterSplDb: 0.0,
    softDropDb: -5.0,
    tailDropDb: -11.0,
    secondPhraseIntimateDb: -5.5,
    extraMidPauseMs: 220,
    breathAtHighP: 0.13,
    breathAtLowP: 0.72,
    slopeAtHighP: 1.20,
    slopeAtLowP: 2.95,
  },
  /** Low-SPL midnight velvet husky (-4.5 dB master SPL, delicate veil of breath) */
  spl_3_midnight_low_spl: {
    ...ARTISTIC_SPL_BASE,
    rate: 0.81,
    pitchSt: -2.4,
    masterSplDb: -4.5,
    softDropDb: -5.5,
    tailDropDb: -11.5,
    secondPhraseIntimateDb: -3.0,
    extraMidPauseMs: 160,
    breathAtHighP: 0.16,
    breathAtLowP: 0.78,
    slopeAtHighP: 1.15,
    slopeAtLowP: 2.95,
  },
};

export function renderArtisticSplHusky48k(koeBytes, optsIn = {}) {
  const presetOpts =
    typeof optsIn.preset === "string" && ARTISTIC_SPL_PRESETS[optsIn.preset]
      ? ARTISTIC_SPL_PRESETS[optsIn.preset]
      : ARTISTIC_SPL_PRESETS.spl_1_nanpasen;
  const opts = { ...presetOpts, ...optsIn };

  const parsed = parseKoeBytes(koeBytes);
  const { frames, hop: srcHop, sr: srcSr } = parsed;
  const nFrames = frames.length;
  const sr = CRYSTAL_SR;
  const hop = Math.round((srcHop / srcSr) * sr);
  const totalSamples = nFrames * hop;
  const frameMs = (hop / sr) * 1000;

  const masterSplDb = opts.masterSplDb ?? 0.0;
  const softDropDb = opts.softDropDb ?? -5.5;
  const tailDropDb = opts.tailDropDb ?? -10.0;
  const secondPhraseIntimateDb = opts.secondPhraseIntimateDb ?? 0.0;
  const extraMidPauseMs = opts.extraMidPauseMs ?? 0;
  const finalDropSt = opts.finalDropSt ?? -2.3;
  const finalDropMs = opts.finalDropMs ?? 310;
  const breathAtHighP = opts.breathAtHighP ?? 0.14;
  const breathAtLowP = opts.breathAtLowP ?? 0.62;
  const slopeAtHighP = opts.slopeAtHighP ?? 1.25;
  const slopeAtLowP = opts.slopeAtLowP ?? 2.85;
  const vibDepth = opts.vibDepth ?? 0.0046;

  const voicedF0s = [];
  const voicedLows = [];
  const voicedFlag = new Float64Array(nFrames);
  let lastVoicedIdx = -1;
  for (let i = 0; i < nFrames; i++) {
    if (frames[i].f0 > 60) {
      voicedFlag[i] = 1.0;
      lastVoicedIdx = i;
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

  const segs = [];
  for (let i = 0; i < nFrames;) {
    if (voicedFlag[i] > 0.5) {
      let j = i;
      while (j < nFrames && voicedFlag[j] > 0.5) j++;
      segs.push([i, j]);
      i = j;
    } else i++;
  }
  let pauseIdx = -1;
  let pauseLen = 0;
  for (let s = 0; s + 1 < segs.length; s++) {
    const gap = segs[s + 1][0] - segs[s][1];
    if (gap > pauseLen) {
      pauseLen = gap;
      pauseIdx = segs[s][1];
    }
  }
  const secondPhraseStart = pauseIdx > 0 && pauseLen >= 4 ? pauseIdx + pauseLen : -1;

  const onsetW = new Float64Array(nFrames);
  const releaseW = new Float64Array(nFrames);
  const sustainW = new Float64Array(nFrames);
  for (const [s0, s1] of segs) {
    for (let k = 0; k < 5 && s0 + k < s1; k++) onsetW[s0 + k] = 1.0 - k / 5.0;
    for (let k = 0; k < 8 && s1 - 1 - k >= s0; k++) releaseW[s1 - 1 - k] = 1.0 - k / 8.0;
    for (let i = s0; i < s1; i++) sustainW[i] = clamp((i - s0 - 3) / 14.0, 0, 1);
  }

  const dropFrames = Math.max(4, Math.round(finalDropMs / frameMs));
  const tailProg = new Float64Array(nFrames);
  if (lastVoicedIdx > 0) {
    const startIdx = Math.max(0, lastVoicedIdx - dropFrames);
    for (let i = startIdx; i <= lastVoicedIdx; i++) {
      const t = clamp((i - startIdx) / Math.max(1, lastVoicedIdx - startIdx), 0, 1);
      tailProg[i] = t * t * (3 - 2 * t);
    }
  }

  const f0Arr = new Float64Array(nFrames);
  for (let i = 0; i < nFrames; i++) {
    if (voicedFlag[i] > 0.5) {
      const st = 12 * Math.log2(frames[i].f0 / f0Med);
      f0Arr[i] = clamp(
        f0Med * Math.pow(2, (st * opts.iqrScale + opts.pitchSt + finalDropSt * tailProg[i]) / 12),
        75,
        620
      );
    }
  }
  let lastF0 = f0Med * Math.pow(2, opts.pitchSt / 12);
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

  const hystGainDb = new Float64Array(nFrames);
  for (let i = 0; i < nFrames; i++) {
    if (voicedFlag[i] > 0.5) {
      const i0 = Math.max(0, i - 2);
      const i1 = Math.min(nFrames - 1, i + 2);
      const dSt = 12 * Math.log2(f0Smooth[i1] / Math.max(60, f0Smooth[i0]));
      hystGainDb[i] = clamp(dSt * -0.45, -1.8, 1.8);
    }
  }

  const splGainArr = new Float64Array(nFrames).fill(1.0);
  const dynSlope = new Float64Array(nFrames);
  const dynBreathScale = new Float64Array(nFrames);
  const f0Ref = f0Med * Math.pow(2, opts.pitchSt / 12);

  const voicedEnv = Array.from({ length: nFrames }, () => new Float64Array(N_VOICED_ERB));
  const airEnv = Array.from({ length: nFrames }, () => new Float64Array(N_AIR_ERB));

  for (let i = 0; i < nFrames; i++) {
    const fr = frames[i];
    let relDb = 0.0;
    if (fr.f0 > 60) {
      let s = 0;
      for (let b = 2; b <= 10; b++) s += fr.voicedDb[b];
      relDb = clamp(s / 9 - lowMedDb, -8, 8);
    }
    const isVoiced = voicedFlag[i] > 0.5;
    const f0St = isVoiced ? clamp(12 * Math.log2(f0Smooth[i] / Math.max(60, f0Ref)), -4, 4) : 0;

    let intimateW = 0.0;
    if (secondPhraseIntimateDb < 0 && secondPhraseStart > 0 && i >= secondPhraseStart) {
      const u = clamp((i - secondPhraseStart) / Math.max(1, lastVoicedIdx - secondPhraseStart), 0, 1);
      intimateW = ramp(u, 0.0, 0.14);
    }

    const accentP = clamp(0.55 + 0.24 * (f0St / 2.2) + 0.22 * (relDb / 5.5), 0.12, 1.0);
    const edgeDrop = Math.max(onsetW[i] * 0.42, releaseW[i] * 0.55, tailProg[i] * 0.85);
    const pVal = clamp(accentP * (1.0 - edgeDrop) * (1.0 - 0.48 * intimateW), 0.06, 1.0);

    const splDb =
      softDropDb * (1.0 - pVal) * (1.0 - tailProg[i]) +
      tailDropDb * tailProg[i] +
      secondPhraseIntimateDb * intimateW * 0.55;
    splGainArr[i] = Math.pow(10.0, splDb / 20.0);

    dynSlope[i] = slopeAtLowP + (slopeAtHighP - slopeAtLowP) * pVal;
    dynBreathScale[i] = breathAtHighP + (breathAtLowP - breathAtHighP) * Math.pow(1.0 - pVal, 1.15);

    const adductionTilt = (pVal - 0.5) * 3.8;
    const presSwingDb = (pVal - 0.5) * 3.2;

    for (let b = 0; b < N_VOICED_ERB; b++) {
      const f = VOICED_HZ_GRID[b];
      const srcF = warpFreqNonLinear(f, opts.f1Scale, opts.f2Scale);
      let db = interpLogGrid(VOICED_HZ_GRID, fr.voicedDb, srcF);
      db += (opts.tiltDbPerOct + adductionTilt) * Math.log2(Math.max(120, f) / 1500);
      db += opts.chestCutDb * Math.exp(-0.5 * Math.pow(Math.log2(f / 340) / 0.5, 2));
      db += opts.nasalCutDb * Math.exp(-0.5 * Math.pow(Math.log2(f / 1150) / 0.45, 2));
      db += opts.presence23kDb * Math.exp(-0.5 * Math.pow(Math.log2(f / 2550) / 0.36, 2));
      db += presSwingDb * ramp(f, 950, 1450) * (1.0 - ramp(f, 3000, 4200));
      if (intimateW > 0.01) {
        db += intimateW * 2.8 * Math.exp(-0.5 * Math.pow(Math.log2(f / 260) / 0.55, 2));
      }
      db += hystGainDb[i];
      if (f > 9500) db -= 6.0 * Math.log2(f / 9500);
      voicedEnv[i][b] = db;
    }
    for (let b = 0; b < N_AIR_ERB; b++) {
      const f = AIR_HZ_GRID[b];
      let db = fr.airBinDb[b] + opts.airGainDb;
      if (isVoiced && f < 1600) db -= 16.0 * (1.0 - f / 1600);
      if (isVoiced && fr.airBinDb[b] > -95) {
        const before = interpLogGrid(VOICED_HZ_GRID, fr.voicedDb, f);
        const after = interpLogGrid(
          VOICED_HZ_GRID,
          fr.voicedDb,
          warpFreqNonLinear(f, opts.f1Scale, opts.f2Scale)
        );
        db += clamp(after - before, -6, 6);
      }
      airEnv[i][b] = fr.airBinDb[b] <= -95 ? -95 : db;
    }
  }

  const segMedF0 = new Float64Array(nFrames);
  for (const [s0, s1] of segs) {
    const vals = [];
    for (let k = s0; k < s1; k++) vals.push(f0Smooth[k]);
    vals.sort((a, b) => a - b);
    const med = vals[vals.length >> 1];
    for (let k = s0; k < s1; k++) segMedF0[k] = med;
  }
  for (let i = 0; i < nFrames; i++) if (!segMedF0[i]) segMedF0[i] = f0Smooth[i];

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

  const harmBalanceDb = (f) =>
    opts.midHarmBoostDb * (ramp(f, 560, 950) - ramp(f, 1800, 2600)) +
    opts.harmHighBalanceDb * (ramp(f, 2600, 3800) - ramp(f, opts.daftCutHz, opts.daftCutHz + 1800));
  const airBalanceDb = (f) =>
    5.3 * (ramp(f, 560, 950) - ramp(f, 1800, 2600)) +
    opts.highBalanceDb * (ramp(f, 3300, 5200) - ramp(f, 9200, 11400));

  const airFilters = Array.from({ length: N_AIR_ERB }, (_, b) => makeBiquadBP(sr, AIR_HZ_GRID[b], 2.2));
  const breathBandIdx = [];
  for (let b = 0; b < N_VOICED_ERB; b++) {
    if (VOICED_HZ_GRID[b] >= 1650 && VOICED_HZ_GRID[b] <= 6400) breathBandIdx.push(b);
  }
  const nBB = breathBandIdx.length;
  const breathFilters = breathBandIdx.map((b) => makeBiquadBP(sr, VOICED_HZ_GRID[b], 4.8));

  let rng = 0x51a7c319 >>> 0;
  const nextNoise = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return (rng / 4294967296.0) * 2.0 - 1.0;
  };
  const bLpA = 1.0 - Math.exp((-2 * Math.PI * 4700) / sr);
  let bLp1 = 0.0;
  let bLp2 = 0.0;

  const MAX_H = 52;
  const harmDispPhase = new Float64Array(MAX_H + 1);
  const driftRate = new Float64Array(MAX_H + 1);
  const driftPh = new Float64Array(MAX_H + 1);
  for (let h = 1; h <= MAX_H; h++) {
    harmDispPhase[h] =
      h <= 5 ? -0.35 * (h - 1) : (h * 2.399963229728653 + h * h * 0.41887902) % (2 * Math.PI);
    driftRate[h] = 42.0 * (0.7 + 0.6 * (((h * 7919) % 97) / 97));
    driftPh[h] = ((h * 1.61803398875) % 1) * 2 * Math.PI;
  }

  const outRaw = new Float32Array(totalSamples);
  let phase = 0.0;
  let vGate = 0.0;
  const gateAtk = 1.0 - Math.exp(-1.0 / (12.5 * 0.001 * sr));
  const gateRel = 1.0 - Math.exp(-1.0 / (25.0 * 0.001 * sr));

  const curHAmps = new Float64Array(MAX_H + 1);
  const nxtHAmps = new Float64Array(MAX_H + 1);
  const curAirG = new Float64Array(N_AIR_ERB);
  const nxtAirG = new Float64Array(N_AIR_ERB);
  const curBrG = new Float64Array(nBB);
  const nxtBrG = new Float64Array(nBB);

  function computeHarmAmps(f0, envDb, refF0, slopeOct, dst) {
    dst.fill(0.0);
    if (f0 < 60) return;
    const maxH = Math.min(MAX_H, Math.floor((0.44 * sr) / f0));
    for (let h = 1; h <= maxH; h++) {
      const fh = h * f0;
      let db = interpLogGrid(VOICED_HZ_GRID, envDb, fh);
      if (h === 1) db += opts.h1WarmthDb;
      else {
        db -= slopeOct * Math.log2(h);
        if (h === 2) db += opts.h2GlossDb;
      }
      if (fh > opts.silkCutHz) db -= opts.silkSlope * Math.log2(fh / opts.silkCutHz);
      db += harmBalanceDb(h * refF0);
      dst[h] = Math.pow(10.0, db / 20.0);
    }
  }

  function computeAirGains(airDb, isVoiced, dst) {
    for (let b = 0; b < N_AIR_ERB; b++) {
      const db = airDb[b];
      dst[b] =
        db <= -90.0
          ? 0.0
          : Math.pow(10.0, (db + airBalanceDb(AIR_HZ_GRID[b])) / 20.0) *
            (isVoiced ? opts.voicedAirScale : opts.unvoicedAirScale);
    }
  }

  function computeBreathGains(envDb, isVoiced, scale, dst) {
    dst.fill(0.0);
    if (!isVoiced || scale <= 0.001) return;
    let sumDb = 0;
    let cnt = 0;
    for (let k = 0; k < nBB; k++) {
      const v = envDb[breathBandIdx[k]];
      if (v > -90) {
        sumDb += v;
        cnt++;
      }
    }
    const meanDb = cnt ? sumDb / cnt : -50;
    for (let k = 0; k < nBB; k++) {
      const b = breathBandIdx[k];
      const f = VOICED_HZ_GRID[b];
      const rawDb = envDb[b];
      if (rawDb <= -88) continue;
      const shapeDb = f > 3800 ? -6.5 * Math.log2(f / 3800) : 0;
      dst[k] = Math.pow(10.0, (meanDb + (rawDb - meanDb) * 1.40 + shapeDb + 12.0) / 20.0) * scale;
    }
  }

  let lpOut = 0.0;
  const lpAlpha = 1.0 - Math.exp((-2 * Math.PI * 11400) / sr);
  let dcX1 = 0.0;
  let dcY1 = 0.0;

  const v0Act = voicedFlag[0] > 0.5 && frames[0].voicedDb.some((x) => x > -95);
  computeHarmAmps(f0Smooth[0], vEnvSm[0], segMedF0[0], dynSlope[0], curHAmps);
  if (!v0Act) curHAmps.fill(0);
  computeAirGains(aEnvSm[0], voicedFlag[0] > 0.5, curAirG);
  computeBreathGains(vEnvSm[0], v0Act, dynBreathScale[0], curBrG);

  for (let fi = 0; fi < nFrames; fi++) {
    const ni = Math.min(nFrames - 1, fi + 1);
    const f0A = f0Smooth[fi];
    const f0B = f0Smooth[ni];
    const vTarget = voicedFlag[fi];
    const vnAct = voicedFlag[ni] > 0.5 && frames[ni].voicedDb.some((x) => x > -95);
    const splA = splGainArr[fi];
    const splB = splGainArr[ni];
    const sW0 = sustainW[fi];
    const sW1 = sustainW[ni];
    const tP0 = tailProg[fi];
    const tP1 = tailProg[ni];

    computeHarmAmps(f0B, vEnvSm[ni], segMedF0[ni], dynSlope[ni], nxtHAmps);
    if (!vnAct) nxtHAmps.fill(0);
    computeAirGains(aEnvSm[ni], voicedFlag[ni] > 0.5, nxtAirG);
    computeBreathGains(vEnvSm[ni], vnAct, dynBreathScale[ni], nxtBrG);

    const activeMaxH = Math.min(MAX_H, Math.floor((0.44 * sr) / Math.max(70, Math.min(f0A, f0B))));
    for (let s = 0; s < hop; s++) {
      const u = s / hop;
      const f0 = f0A + (f0B - f0A) * u;
      const tSec = (fi * hop + s) / sr;
      const wn = nextNoise();
      bLp1 += bLpA * (wn - bLp1);
      bLp2 += bLpA * (bLp1 - bLp2);
      const wnBreath = bLp2 * 2.1;

      const vEnvVib = 0.35 + 0.65 * Math.max(sW0 + (sW1 - sW0) * u, tP0 + (tP1 - tP0) * u);
      const f0Inst = f0 * (1.0 + vibDepth * vEnvVib * Math.sin(2 * Math.PI * 5.0 * tSec));
      vGate += (vTarget > vGate ? gateAtk : gateRel) * (vTarget - vGate);
      phase += (2 * Math.PI * f0Inst) / sr;
      if (phase > Math.PI) phase -= 2 * Math.PI;

      let voicedSample = 0.0;
      if (vGate > 1e-4) {
        for (let h = 1; h <= activeMaxH; h++) {
          const amp = curHAmps[h] + (nxtHAmps[h] - curHAmps[h]) * u;
          if (amp > 1e-7) {
            const fh = h * f0;
            let ph = h * phase + harmDispPhase[h];
            if (fh > 2300) {
              ph += clamp((fh - 2300) / 2200, 0, 1) * 1.85 * Math.sin(2 * Math.PI * driftRate[h] * tSec + driftPh[h]);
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

      let breathSample = 0.0;
      if (vGate > 1e-4) {
        const glottalMod = 0.88 + 0.12 * (0.5 + 0.5 * Math.cos(phase - 0.55));
        for (let k = 0; k < nBB; k++) {
          const bg = curBrG[k] + (nxtBrG[k] - curBrG[k]) * u;
          const bfilt = stepBiquad(breathFilters[k], wnBreath);
          if (bg > 1e-6) breathSample += bfilt * bg;
        }
        breathSample *= vGate * glottalMod;
      }

      const spl = splA + (splB - splA) * u;
      const y = (voicedSample + airSample + breathSample) * spl;
      lpOut += lpAlpha * (y - lpOut);
      const dc = lpOut - dcX1 + 0.996 * dcY1;
      dcX1 = lpOut;
      dcY1 = dc;
      outRaw[fi * hop + s] = dc;
    }
    curHAmps.set(nxtHAmps);
    curAirG.set(nxtAirG);
    curBrG.set(nxtBrG);
  }

  let out = outRaw;
  if (extraMidPauseMs > 0 && pauseIdx > 0) {
    const splitSample = Math.min(outRaw.length, Math.round((pauseIdx + pauseLen * 0.5) * hop));
    const padN = Math.round((extraMidPauseMs / 1000) * sr);
    out = new Float32Array(outRaw.length + padN);
    out.set(outRaw.subarray(0, splitSample), 0);
    out.set(outRaw.subarray(splitSample), splitSample + padN);
  }

  let pk = 0.0;
  for (let i = 0; i < out.length; i++) {
    const a = Math.abs(out[i]);
    if (a > pk) pk = a;
  }
  const targetPk = 0.72 * Math.pow(10.0, masterSplDb / 20.0);
  const gain = pk > 1e-7 ? targetPk / pk : 1.0;
  for (let i = 0; i < out.length; i++) out[i] = clamp(out[i] * gain, -0.95, 0.95);

  return { samples: out, sr };
}

export function measureDynRangeDb(samples, sr) {
  const win = Math.round(0.03 * sr);
  const dbs = [];
  for (let off = 0; off + win <= samples.length; off += win) {
    let sq = 0;
    for (let i = 0; i < win; i++) sq += samples[off + i] ** 2;
    const r = Math.sqrt(sq / win);
    if (r > 0.004) dbs.push(20 * Math.log10(r));
  }
  if (dbs.length < 4) return 0;
  dbs.sort((a, b) => a - b);
  return Number((dbs[Math.floor(dbs.length * 0.92)] - dbs[Math.floor(dbs.length * 0.10)]).toFixed(1));
}
