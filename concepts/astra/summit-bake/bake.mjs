import {
  parseKoeBytes, HEADER_BYTES, FRAME_BYTES,
  VOICED_HZ_GRID,
  AIR_HZ_GRID,
  N_VOICED_ERB,
  N_AIR_ERB,
} from "../../koe/src/koe_codec.mjs";

export const CRYSTAL_SR = 48000;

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

// Audition 02, pinned independently of the current Summit presets.
// Adapted from neon/solo02_kawaii/crystal_koe1_renderer.mjs at f8d1290.
const profile = Object.freeze({
    pitchSt: 3.8,
    iqrScale: 1.32,
    f1Scale: 1.04,
    f2Scale: 1.15,
    smileEndSt: 1.5,
    smileBrightDb: 2.2,
    smileBrightHz: 3250,
    smileBrightOct: 0.50,
    tiltDbPerOct: -0.18,
    h1WarmthDb: 1.1,
    h2GlossDb: 1.0,
    chestCutDb: -1.7,
    nasalCutDb: -5.6,
    silkCutHz: 4600,
    silkSlope: 12.0,
    midBalanceDb: 10.8,
    midHiA: 1800,
    midHiB: 2600,
    harmHighBalanceDb: 13.5,
    daftCutHz: 4600,
    highBalanceDb: 22.0,
    hiLoA: 3200,
    hiLoB: 5000,
    airGainDb: 1.4,
    voicedAirScale: 0.58,
    unvoicedAirScale: 0.65,
    consonantSoftness: 1.0,
  });

// MC / Host voice (Akina V6 / 40-candidate audition winner C37) — baked purely into KOE1 frames so play() stays fixed.
// True breath-phrase segmentation (silent-gap detection immune to voiceless consonant clusters),
// real-Akina opening Swell-Up arc, calm intimate low register (~182-215 Hz), smooth F0 velocity (|dF0/10ms| p90 = 0.29 st),
// closed-loop 28+12 ERB arrays + 1.12x mid-hollow (ERB err 1.12 dB vs real orig2, zero nasal),
// 1:1 lung breath in 0.9-5.6 kHz, SPL-coupled unvoiced taming, and organic vocal-cord shimmer.
const akinaMcProfile = Object.freeze({
    mode: "dual_register",
    rate: 0.88,
    highF0Hz: 289,
    lowF0Hz: 182,
    iqrScale: 1.35,
    swellSt: 3.6,
    finalDropSt: 2.79,
    specBlend: 0.88,
    hollowBoost: 1.12,
    airScale: 0.72,
    airTrimDb: -0.34,
    softDropDb: -7.0,
    tailDropDb: -11.5,
    shimmerDb: 1.00,
    dVHigh: Object.freeze([-12.4,-8.7,-4.9,-1.5,0.9,-1.1,-4.5,-9.1,-13.7,-17.6,-20.1,-19,-16.3,-14.4,-12,-10.2,-10.6,-9.2,-8.2,-10.1,-8.7,-10.7,-5.9,-4.5,-4.7,-4.5,-5.3,-6.8]),
    dVLow:  Object.freeze([-7,-3.3,0.6,0.7,-2.9,-7.7,-11.2,-14.1,-16.1,-17.7,-19.5,-17,-14.1,-10,-6.4,-4.3,-5.2,-4.5,-3.3,-6.2,-5.4,-7.4,-5,-4.5,-5.1,-4.9,-5.7,-7.3]),
    dAHigh: Object.freeze([-10,-10,-10,-10,9,9.3,9,2.3,-1.4,-4,-9,-10.5]),
    dALow:  Object.freeze([-10,-10,-10,-10,13.5,13.5,13,7.5,3.6,0.5,-9,-10.5]),
  });

export const BAKE_PROFILES = Object.freeze({
  mirai: profile,
  akina_mc: akinaMcProfile,
});

function resolveBakeProfile(voiceOrOpts) {
  if (!voiceOrOpts) return profile;
  if (typeof voiceOrOpts === "string") {
    const found = BAKE_PROFILES[voiceOrOpts];
    if (!found) throw new Error(`Unknown Summit Bake voice: ${voiceOrOpts}`);
    return found;
  }
  return { ...profile, ...voiceOrOpts };
}

function readRows(bytes) {
  const parsed = parseKoeBytes(bytes);
  if (!parsed.nFrames || (parsed.byteLength - HEADER_BYTES) % FRAME_BYTES)
    throw new Error("Expected complete, nonempty KOE1 frames");
  if (parsed.hop * 100 !== parsed.sr) throw new Error("Expected a 10 ms hop");
  return parsed;
}

function prepare(koeBytes, opts) {
  const parsed = readRows(koeBytes);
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

  // Optional phrase-final sighing drop (used by akina_mc; 0 for mirai)
  const finalDropSt = opts.finalDropSt ?? 0.0;
  const finalDropMs = opts.finalDropMs ?? 300;
  let lastVoicedIdx = -1;
  for (let i = 0; i < nFrames; i++) if (voicedFlag[i] > 0.5) lastVoicedIdx = i;
  if (finalDropSt !== 0 && lastVoicedIdx >= 0) {
    const dropFrames = Math.max(4, Math.round(finalDropMs / 10));
    const startIdx = Math.max(0, lastVoicedIdx - dropFrames + 1);
    for (let i = startIdx; i <= lastVoicedIdx; i++) {
      if (voicedFlag[i] > 0.5) {
        const u = (i - startIdx + 1) / dropFrames;
        smilePitchSt[i] += finalDropSt * (u * u * (3 - 2 * u));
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

  // Optional continuous subglottal pressure P(t) SPL dynamics & organic 26 Hz vocal-cord shimmer (0 for mirai)
  const splSoftDropDb = opts.splSoftDropDb ?? 0.0;
  const splTailDropDb = opts.splTailDropDb ?? 0.0;
  const splSecondPhraseDb = opts.splSecondPhraseDb ?? 0.0;
  const splBreathLowPBoostDb = opts.splBreathLowPBoostDb ?? 0.0;
  const frameShimmerDb = opts.frameShimmerDb ?? 0.0;
  const frameShimmerHz = opts.frameShimmerHz ?? 26.0;
  const splGainDb = new Float64Array(nFrames);
  const splAirBoostDb = new Float64Array(nFrames);
  if (splSoftDropDb !== 0 || splTailDropDb !== 0 || splSecondPhraseDb !== 0 || frameShimmerDb !== 0) {
    // Detect first phrase pause (>= 120 ms unvoiced gap between voiced runs)
    let firstPauseEnd = -1;
    let seenVoiced = false;
    let gap = 0;
    for (let i = 0; i < nFrames; i++) {
      if (voicedFlag[i] > 0.5) {
        if (seenVoiced && gap >= 12 && firstPauseEnd < 0) firstPauseEnd = i;
        seenVoiced = true;
        gap = 0;
      } else if (seenVoiced) {
        gap++;
      }
    }
    const pCurve = new Float64Array(nFrames);
    for (let i = 0; i < nFrames; i++) {
      if (voicedFlag[i] > 0.5) {
        let s = 0;
        for (let b = 2; b <= 10; b++) s += frames[i].voicedDb[b];
        const relDb = (s / 9) - lowMedDb;
        const stRel = 12 * Math.log2(frames[i].f0 / f0Med);
        let p = clamp(0.62 + 0.032 * relDb + 0.035 * stRel, 0.15, 1.0);
        if (firstPauseEnd >= 0 && i >= firstPauseEnd && splSecondPhraseDb !== 0) {
          p *= 0.86;
        }
        pCurve[i] = p;
      } else {
        pCurve[i] = 0.25;
      }
    }
    // Smooth P(t)
    const pSm = new Float64Array(pCurve);
    for (let i = 1; i + 1 < nFrames; i++) {
      pSm[i] = 0.2 * pCurve[i - 1] + 0.6 * pCurve[i] + 0.2 * pCurve[i + 1];
    }
    const tailFrames = Math.max(6, Math.round(320 / 10));
    const tailStart = Math.max(0, lastVoicedIdx - tailFrames + 1);
    for (let i = 0; i < nFrames; i++) {
      const lowP = 1.0 - pSm[i];
      let gDb = splSoftDropDb * lowP;
      if (firstPauseEnd >= 0 && i >= firstPauseEnd) gDb += splSecondPhraseDb;
      if (lastVoicedIdx >= 0 && i >= tailStart && i <= lastVoicedIdx) {
        const u = (i - tailStart + 1) / tailFrames;
        gDb += splTailDropDb * (u * u);
      }
      if (frameShimmerDb !== 0 && voicedFlag[i] > 0.5) {
        const t = i * 0.01;
        const softWeight = 0.55 + 0.45 * lowP;
        const osc = 0.68 * Math.sin(2 * Math.PI * frameShimmerHz * t + 0.35 * Math.sin(2 * Math.PI * 3.1 * t))
                  + 0.32 * Math.sin(2 * Math.PI * (frameShimmerHz * 1.43) * t + 1.1);
        gDb += frameShimmerDb * softWeight * osc;
      }
      splGainDb[i] = gDb;
      splAirBoostDb[i] = splBreathLowPBoostDb * lowP;
    }
  }

  // Frame envelopes
  const adductionCpl = opts.adductionCoupling ?? 0.0;
  const useNonLinear = opts.f1Scale != null && opts.f2Scale != null;
  const smileMidDb = opts.smileMidDb ?? 0.0;
  const smileMidHz = opts.smileMidHz ?? 1850;
  const smileBrightDb = opts.smileBrightDb ?? 0.0;
  const smileBrightHz = opts.smileBrightHz ?? 2300;
  const glassAirDb = opts.glassAirDb ?? 0.0;
  const glassAirHz = opts.glassAirHz ?? 6200;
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
      if (smileMidDb !== 0) {
        db += smileMidDb * Math.exp(-0.5 * Math.pow(Math.log2(f / smileMidHz) / 0.48, 2));
      }
      if (smileBrightDb > 0) {
        const oct = opts.smileBrightOct ?? 0.65;
        db += smileBrightDb * Math.exp(-0.5 * Math.pow(Math.log2(f / smileBrightHz) / oct, 2));
      }
      db += hystGainDb[i] + bounceDb[i] + accentSparkDb[i] + splGainDb[i];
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
        if (glassAirDb !== 0 && f >= 3200 && f <= 10500) {
          db += glassAirDb * Math.exp(-0.5 * Math.pow(Math.log2(f / glassAirHz) / 0.55, 2));
        }
        if (splAirBoostDb[i] !== 0 && f >= 1650) {
          db += splAirBoostDb[i];
        }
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


  return {f0Smooth, voicedFlag, vEnvSm, aEnvSm, segMedF0, harmBalanceDb, airBalanceDb, frames};
}

// Segment KOE1 frames into true breath phrases separated by genuine silence (>= 80 ms where both F0 and air are absent).
// Unlike raw unvoiced-gap splitting, this never breaks inside voiceless consonant clusters (e.g. し+た, く+ひ).
function findBreathPhrases(frames) {
  const phrases = [];
  let pStart = -1, lastActive = -1, silentRun = 0;
  for (let i = 0; i < frames.length; i++) {
    const fr = frames[i];
    const hasAir = fr.airBinDb.some(db => db > -85);
    const isSilent = fr.f0 <= 60 && !hasAir;
    if (!isSilent) {
      if (pStart < 0) pStart = i;
      else if (silentRun >= 8 && lastActive >= pStart) {
        phrases.push([pStart, lastActive]);
        pStart = i;
      }
      lastActive = i;
      silentRun = 0;
    } else if (pStart >= 0) {
      silentRun++;
    }
  }
  if (pStart >= 0 && lastActive >= pStart) phrases.push([pStart, lastActive]);
  return phrases;
}

function bakeDualRegister(bytes, opts) {
  const { frames } = readRows(bytes);
  const nFrames = frames.length;
  const out = Uint8Array.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  const dv = new DataView(out.buffer);
  const q = x => clamp(Math.round((x + 95) * 2), 0, 255);

  const f0s = [], lowVals = [];
  for (let i = 0; i < nFrames; i++) {
    const fr = frames[i];
    if (fr.f0 > 60) {
      f0s.push(fr.f0);
      let s = 0; for (let b = 2; b <= 10; b++) s += fr.voicedDb[b];
      lowVals.push(s / 9);
    }
  }
  f0s.sort((a, b) => a - b);
  lowVals.sort((a, b) => a - b);
  const f0Med = f0s.length ? f0s[f0s.length >> 1] : 280;
  const lowMed = lowVals.length ? lowVals[lowVals.length >> 1] : -30;

  const phrases = findBreathPhrases(frames);
  const framePhrase = new Int32Array(nFrames).fill(-1);
  for (let p = 0; p < phrases.length; p++) {
    const [ps, pe] = phrases[p];
    for (let i = ps; i <= pe; i++) framePhrase[i] = p;
  }

  const {
    highF0Hz, lowF0Hz, iqrScale,
    swellSt = 3.6, finalDropSt = 2.79,
    specBlend, hollowBoost = 1.0, airScale, airTrimDb,
    softDropDb, tailDropDb, shimmerDb,
    dVHigh, dVLow, dAHigh, dALow,
  } = opts;

  const rawM = new Float64Array(nFrames);
  const rawPitchOffsetSt = new Float64Array(nFrames);
  const rawSpl = new Float64Array(nFrames);
  const nPhrases = phrases.length;

  for (let i = 0; i < nFrames; i++) {
    const fr = frames[i];
    const pi = framePhrase[i];
    if (fr.f0 > 60 && pi >= 0) {
      const [ps, pe] = phrases[pi];
      const len = Math.max(1, pe - ps + 1);
      const u = clamp((i - ps) / Math.max(1, len - 1), 0, 1);
      const isFirst = pi === 0;
      const isLast = pi === nPhrases - 1;
      const isEmphasis = !isFirst && !isLast && nPhrases >= 4 && pi === nPhrases - 2;

      let s = 0; for (let b = 2; b <= 10; b++) s += fr.voicedDb[b];
      const relDb = (s / 9) - lowMed;
      const st = 12 * Math.log2(fr.f0 / f0Med);
      const accentDrop = clamp(0.16 - 0.04 * st - 0.02 * relDb, 0, 0.35);

      if (isFirst && nPhrases >= 2) {
        // Opening Swell-Up arc: enter softly from mid, float smoothly up to high head hover
        const swellShape = Math.sin(Math.PI * clamp(u * 0.88, 0, 0.92));
        const swellRise = u < 0.72
          ? (u / 0.72) * (u / 0.72) * (3 - 2 * (u / 0.72))
          : 1.0 - 0.12 * ((u - 0.72) / 0.28);
        rawM[i] = clamp(0.45 - 0.40 * swellRise + 0.15 * accentDrop, 0.02, 0.65);
        rawPitchOffsetSt[i] = -1.8 * (1 - swellRise) + (swellSt - 1.8) * swellRise + 0.4 * swellShape;
        rawSpl[i] = -1.2 * (1 - swellRise);
      } else if (isEmphasis) {
        // Gentle penultimate phrase lift in long utterances
        const liftRise = u < 0.65
          ? (u / 0.65) * (u / 0.65) * (3 - 2 * (u / 0.65))
          : 1.0 - 0.20 * ((u - 0.65) / 0.35);
        rawM[i] = clamp(0.76 - 0.36 * liftRise + 0.15 * accentDrop, 0.25, 0.90);
        rawPitchOffsetSt[i] = 1.6 * liftRise;
        rawSpl[i] = -4.2 + 1.8 * liftRise;
      } else if (isLast) {
        // Final phrase: calm intimate low register -> soft sighing fade at tail
        const tailU = clamp((u - 0.45) / 0.55, 0, 1);
        const tailEnv = tailU * tailU;
        const startM = nPhrases === 1 ? 0.22 : 0.72;
        rawM[i] = clamp(startM + (0.96 - startM) * tailEnv + 0.18 * accentDrop, 0.15, 1.0);
        rawPitchOffsetSt[i] = (nPhrases === 1 ? 1.5 * (1 - u) : 0.4 * (1 - u)) - finalDropSt * tailEnv;
        rawSpl[i] = (nPhrases === 1 ? 0.0 : -4.8) + tailDropDb * tailEnv;
      } else {
        // Body phrase: calm intimate low register with gentle natural declination
        const decl = u * u;
        rawM[i] = clamp(0.68 + 0.18 * decl + 0.18 * accentDrop, 0.45, 0.96);
        rawPitchOffsetSt[i] = 0.5 * (1 - u) - 1.0 * decl;
        rawSpl[i] = -4.5 - 2.2 * decl;
      }
    } else {
      rawM[i] = i > 0 ? rawM[i - 1] : 0.35;
      rawPitchOffsetSt[i] = i > 0 ? rawPitchOffsetSt[i - 1] * 0.9 : 0.0;
      rawSpl[i] = i > 0 ? rawSpl[i - 1] : -1.0;
    }
  }

  // Smooth control envelopes (11-frame window = 110 ms) for liquid-smooth phrasing
  const M = new Float64Array(nFrames);
  const pOffSm = new Float64Array(nFrames);
  const splSm = new Float64Array(nFrames);
  for (let i = 0; i < nFrames; i++) {
    let sm = 0, sp = 0, ss = 0, c = 0;
    for (let k = Math.max(0, i - 5); k <= Math.min(nFrames - 1, i + 5); k++) {
      sm += rawM[k]; sp += rawPitchOffsetSt[k]; ss += rawSpl[k]; c++;
    }
    M[i] = sm / c;
    pOffSm[i] = sp / c;
    splSm[i] = ss / c;
  }

  // Compute F0 and apply velocity-safe 5-frame Gaussian smoothing inside voiced runs
  const f0Raw = new Float64Array(nFrames);
  for (let i = 0; i < nFrames; i++) {
    const fr = frames[i];
    if (fr.f0 > 60) {
      const m = M[i];
      const st = 12 * Math.log2(fr.f0 / f0Med);
      const baseHz = highF0Hz * Math.pow(lowF0Hz / highF0Hz, m);
      f0Raw[i] = clamp(baseHz * Math.pow(2, (st * iqrScale + pOffSm[i]) / 12), 152, 345);
    }
  }
  const f0Out = new Float64Array(f0Raw);
  const gaussW = [0.10, 0.22, 0.36, 0.22, 0.10];
  for (let i = 0; i < nFrames; i++) {
    if (f0Raw[i] <= 60) continue;
    let num = 0, den = 0;
    for (let d = -2; d <= 2; d++) {
      const k = i + d;
      if (k >= 0 && k < nFrames && f0Raw[k] > 60) {
        num += f0Raw[k] * gaussW[d + 2];
        den += gaussW[d + 2];
      }
    }
    f0Out[i] = num / den;
  }

  for (let i = 0; i < nFrames; i++) {
    const at = HEADER_BYTES + FRAME_BYTES * i;
    const fr = frames[i];
    if (fr.f0 > 60) {
      const m = M[i];
      dv.setUint16(at, Math.round(f0Out[i] * 32), true);

      const t = i * 0.01;
      const shimOsc = shimmerDb * (0.45 + 0.55 * m) * (
        0.62 * Math.sin(2 * Math.PI * 25.5 * t + 0.4 * Math.sin(2 * Math.PI * 3.1 * t)) +
        0.38 * Math.sin(2 * Math.PI * 37.2 * t + 1.3)
      );
      const splDb = softDropDb * m + splSm[i] + shimOsc;

      for (let b = 0; b < N_VOICED_ERB; b++) {
        if (fr.voicedDb[b] <= -94) continue;
        let dSpec = dVHigh[b] * (1 - m) + dVLow[b] * m;
        if (b >= 7 && b <= 13) dSpec *= hollowBoost;
        out[at + 4 + b] = q(fr.voicedDb[b] + dSpec * specBlend + splDb);
      }
      for (let b = 0; b < N_AIR_ERB; b++) {
        if (fr.airBinDb[b] <= -94) continue;
        const dAir = dAHigh[b] * (1 - m) + dALow[b] * m;
        out[at + 40 + b] = q(fr.airBinDb[b] + dAir * airScale + airTrimDb + splDb * 0.50);
      }
    } else {
      const localSpl = clamp(splSm[i] * 0.65, -9.0, 0.0);
      for (let b = 0; b < N_AIR_ERB; b++) {
        if (fr.airBinDb[b] <= -94) continue;
        const hiTame = b >= 9 ? -10.5 : b >= 7 ? -7.5 : b >= 5 ? -4.0 : -2.0;
        out[at + 40 + b] = q(fr.airBinDb[b] + localSpl + hiTame);
      }
    }
  }
  return out;
}

// Deposit segment-locked gains at instantaneous harmonic locations.
// A few local projections fit the log-linear ERB interpolation used at playback.
export function bake(bytes, voiceOrOpts = "mirai") {
  const opts=resolveBakeProfile(voiceOrOpts), passes=5;
  if (opts.mode === "dual_register") return bakeDualRegister(bytes, opts);
  const state=prepare(bytes,opts);
  const {f0Smooth, voicedFlag, vEnvSm, aEnvSm, segMedF0, harmBalanceDb, airBalanceDb, frames}=state;
  const out=Uint8Array.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)), dv=new DataView(out.buffer);
  const q=x=>clamp(Math.round((x+95)*2),0,255);
  const G=VOICED_HZ_GRID;
  let carry=0;
  for(let i=0;i<frames.length;i++){
    const at=HEADER_BYTES+FRAME_BYTES*i, f=f0Smooth[i], ref=segMedF0[i], on=voicedFlag[i];
    if(on){
      const n=Math.round(f*32+carry);
      dv.setUint16(at,n,true);
      carry+=f*32-n;
    }
    const delta=(x,h)=>harmBalanceDb(h*ref)
       + (h===1?opts.h1WarmthDb:h===2?(opts.h2GlossDb??0):0)
       - (opts.silkSlope??5)*Math.max(0,Math.log2(x/opts.silkCutHz));
    if(on && frames[i].voicedDb.some(x=>x>-95)){
      const v=vEnvSm[i].map((x,j)=>x+delta(G[j],G[j]/f));
      for(let pass=0;pass<passes;pass++){
        for(let h=1;h<=52 && h*f<=G[27];h++){
          const x=h*f, j=Math.max(1,G.findIndex(g=>g>=x));
          const b=clamp(Math.log(x/G[j-1])/Math.log(G[j]/G[j-1]),0,1), a=1-b;
          const err=interpLogGrid(G,vEnvSm[i],x)+delta(x,h)-a*v[j-1]-b*v[j];
          const update=0.8*err/(a*a+b*b);
          v[j-1]+=a*update; v[j]+=b*update;
        }
      }
      out.set(v.map(q),at+4);
    }
    const scale=on?(opts.voicedAirScale??0.42):(opts.unvoicedAirScale??0.58)*(opts.consonantSoftness??1);
    out.set(aEnvSm[i].map((x,j)=>x<=-90?0:q(x+airBalanceDb(AIR_HZ_GRID[j])+20*Math.log10(scale))),at+40);
  }
  return out;
}

// Standalone decoder. Its only input is a complete KOE1 file.
export function play(koeBytes) {
  const {frames,hop:srcHop,sr:srcSr}=readRows(koeBytes);
  const nFrames=frames.length,sr=48000,hop=Math.round(srcHop*sr/srcSr),totalSamples=nFrames*hop;
  const voicedFlag=frames.map(r=>Number(r.f0>60));
  const pitches=frames.map(r=>r.f0).filter(f=>f>60).sort((a,b)=>a-b);
  let last=pitches[pitches.length>>1]??280;
  const f0Smooth=frames.map((r,i)=>(last=voicedFlag[i]?r.f0:last));
  const vEnvSm=frames.map(r=>r.voicedDb),aEnvSm=frames.map(r=>r.airBinDb);
  const segMedF0=f0Smooth;
  // 4) 12-band smooth air bank
  const airFilters = Array.from({ length: N_AIR_ERB }, (_, b) => makeBiquadBP(sr, AIR_HZ_GRID[b], 2.2));
  let rng = 0x51a7c319 >>> 0;
  const nextNoise = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return (rng / 4294967296.0) * 2.0 - 1.0;
  };

  // 5) Golden-angle phase dispersion on H6+ + optional high-band phase micro-dispersion
  const MAX_H = 52;
  const phaseSlope = -0.35;
  const phaseLinearMaxH = 5;
  const phaseDriftHz = 42.0;
  const driftStartHz = 2300;
  const driftDepth = 1.85;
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
  const atkSec = (5.5) * 0.001;
  const relSec = (12.0) * 0.001;
  const gateAtk = 1.0 - Math.exp(-1.0 / (atkSec * sr));
  const gateRel = 1.0 - Math.exp(-1.0 / (relSec * sr));

  const curHAmps = new Float64Array(MAX_H + 1);
  const nxtHAmps = new Float64Array(MAX_H + 1);
  const curAirG = new Float64Array(N_AIR_ERB);
  const nxtAirG = new Float64Array(N_AIR_ERB);

  function computeHarmAmps(f0, envDb, refF0, dst) {
    dst.fill(0.0);
    if (f0 < 60) return;
    const nyq = 0.44 * sr;
    const maxH = Math.min(MAX_H, Math.floor(nyq / f0));
    for (let h = 1; h <= maxH; h++) {
      const fh = h * f0;
      let db = interpLogGrid(VOICED_HZ_GRID, envDb, fh);
      dst[h] = Math.pow(10.0, db / 20.0);
    }
  }

  function computeAirGains(airDb, isVoiced, dst) {
    for (let b = 0; b < N_AIR_ERB; b++) {
      const db = airDb[b];
      dst[b] = db<=-95 ? 0 : Math.pow(10,db/20);
    }
  }

  let lpOut = 0.0;
  const lpAlpha = 1.0 - Math.exp((-2 * Math.PI * 11500) / sr);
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
      const f0Inst = f0 * (1.0 + 0.0018 * Math.sin(2 * Math.PI * 5.2 * tSec));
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

// Imagination Voice Renderer (V6 / 40-candidate audition winner C37):
// Reads the same standalone KOE1 score and fills in what the throat, lungs, distance,
// and true breath pauses naturally do — zero clicks, zero unrequested noise.
export function playImagination(koeBytes) {
  const { frames, hop: srcHop, sr: srcSr } = readRows(koeBytes);
  const nFrames = frames.length;
  const sr = CRYSTAL_SR;
  const baseHop = Math.round((srcHop * sr) / srcSr);

  const voicedFlag = frames.map(r => (r.f0 > 60 ? 1 : 0));
  const pitches = frames.map(r => r.f0).filter(f => f > 60).sort((a, b) => a - b);
  const f0Med = pitches[pitches.length >> 1] ?? 215;
  let last = f0Med;
  const f0Smooth = frames.map((r, i) => (last = voicedFlag[i] ? r.f0 : last));

  const phrases = findBreathPhrases(frames);
  let lastV = -1;
  for (let i = 0; i < nFrames; i++) if (voicedFlag[i]) lastV = i;

  const voicedOnsetDist = new Int32Array(nFrames).fill(999);
  const voicedOffsetDist = new Int32Array(nFrames).fill(999);
  for (let i = 0; i < nFrames; ) {
    if (voicedFlag[i]) {
      let j = i;
      while (j < nFrames && voicedFlag[j]) j++;
      for (let k = i; k < j; k++) {
        voicedOnsetDist[k] = k - i;
        voicedOffsetDist[k] = j - 1 - k;
      }
      i = j;
    } else {
      i++;
    }
  }

  // Per-frame intimacy (0 = clear head, 1 = close intimate low husky)
  const intimacy = new Float64Array(nFrames);
  for (let i = 0; i < nFrames; i++) intimacy[i] = clamp((270 - f0Smooth[i]) / 100, 0, 1);
  const intSm = new Float64Array(nFrames);
  for (let i = 0; i < nFrames; i++) {
    let s = 0, c = 0;
    for (let k = Math.max(0, i - 4); k <= Math.min(nFrames - 1, i + 4); k++) { s += intimacy[k]; c++; }
    intSm[i] = s / c;
  }

  // Micro-hesitation pauses ONLY at true breath pauses (never inside voiceless consonant clusters)
  const pauseFrames = new Set();
  for (let p = 1; p < phrases.length; p++) {
    const prevEnd = phrases[p - 1][1];
    const nextStart = phrases[p][0];
    pauseFrames.add(Math.floor((prevEnd + nextStart) / 2));
  }
  const swellHoldStart = phrases.length >= 2 ? Math.floor(phrases[0][0] + (phrases[0][1] - phrases[0][0]) * 0.65) : -1;
  const swellHoldEnd = phrases.length >= 2 ? phrases[0][1] : -1;

  const frameHops = new Int32Array(nFrames);
  let totalSamples = 0;
  for (let i = 0; i < nFrames; i++) {
    let stretch = 1.0;
    if (swellHoldStart >= 0 && i >= swellHoldStart && i <= swellHoldEnd) stretch *= 1.03;
    if (lastV > 0 && i >= lastV - 18 && i <= lastV) {
      const u = (i - (lastV - 18)) / 18;
      stretch *= 1.0 + 0.16 * u * u;
    }
    let h = Math.round(baseHop * stretch);
    if (pauseFrames.has(i)) h += Math.round(sr * 0.093);
    frameHops[i] = h;
    totalSamples += h;
  }

  const airFilters = Array.from({ length: N_AIR_ERB }, (_, b) => makeBiquadBP(sr, AIR_HZ_GRID[b], 2.2));
  let rng = 0x51a7c319 >>> 0;
  const nextNoise = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return (rng / 4294967296.0) * 2.0 - 1.0;
  };

  const MAX_H = 52;
  const phaseSlope = -0.35;
  const phaseLinearMaxH = 5;
  const phaseDriftHz = 36.0;
  const driftStartHz = 2400;
  const driftDepth = 1.55;
  const harmDispPhase = new Float64Array(MAX_H + 1);
  const driftRate = new Float64Array(MAX_H + 1);
  const driftPh = new Float64Array(MAX_H + 1);
  for (let h = 1; h <= MAX_H; h++) {
    harmDispPhase[h] = h <= phaseLinearMaxH
      ? phaseSlope * (h - 1)
      : ((h * 2.399963229728653) + (h * h * 0.41887902)) % (2 * Math.PI);
    driftRate[h] = phaseDriftHz * (0.7 + 0.6 * (((h * 7919) % 97) / 97));
    driftPh[h] = ((h * 1.61803398875) % 1) * 2 * Math.PI;
  }

  const out = new Float32Array(totalSamples);
  let phase = 0.0;
  let vGate = 0.0;
  const gateAtk = 1.0 - Math.exp(-1.0 / (0.006 * sr));
  const gateRel = 1.0 - Math.exp(-1.0 / (0.015 * sr));

  let cycJitter = 1.0, cycAmp = 1.0, cycRngState = 0.0, cycAmpState = 0.0;
  const curHAmps = new Float64Array(MAX_H + 1);
  const nxtHAmps = new Float64Array(MAX_H + 1);
  const curAirG = new Float64Array(N_AIR_ERB);
  const nxtAirG = new Float64Array(N_AIR_ERB);

  const onsetFrames = 6;
  const onsetFloor = 0.35;
  const offsetFrames = 10;

  function computeHarmAmps(fi, dst) {
    dst.fill(0.0);
    const fr = frames[fi];
    const f0 = f0Smooth[fi];
    if (!voicedFlag[fi] || f0 < 60 || !fr.voicedDb.some(x => x > -95)) return;
    const intr = intSm[fi];
    const onD = voicedOnsetDist[fi];
    let onsetCoreScale = 1.0;
    if (onD < onsetFrames) {
      const u = (onD + 0.5) / onsetFrames;
      onsetCoreScale = onsetFloor + (1.0 - onsetFloor) * (u * u * (3 - 2 * u));
    }
    const offD = voicedOffsetDist[fi];
    const offsetCoreScale = offD < offsetFrames ? 0.46 + 0.54 * Math.sqrt((offD + 0.5) / offsetFrames) : 1.0;

    const maxH = Math.min(MAX_H, Math.floor((0.44 * sr) / f0));
    for (let h = 1; h <= maxH; h++) {
      const fh = h * f0;
      let db = interpLogGrid(VOICED_HZ_GRID, fr.voicedDb, fh);
      // Warm intimate H1 proximity + delicate 2.6 kHz lip contour + silky >6 kHz harmonic rolloff
      if (h === 1) db += 2.69 * intr;
      if (fh >= 2000 && fh <= 3600) {
        db += 2.17 * intr * Math.exp(-0.5 * Math.pow(Math.log2(fh / 2600) / 0.35, 2));
      }
      if (fh > 6005) db -= 4.54 * Math.log2(fh / 6005);
      dst[h] = Math.pow(10.0, db / 20.0) * onsetCoreScale * offsetCoreScale;
    }
  }

  function computeAirGains(fi, dst) {
    const fr = frames[fi];
    const intr = intSm[fi];
    const onD = voicedOnsetDist[fi];
    const offD = voicedOffsetDist[fi];
    let breathLeadDb = 0.0;
    if (voicedFlag[fi]) {
      if (onD < onsetFrames) breathLeadDb += 2.74 * (1.0 - onD / onsetFrames) * (0.5 + 0.5 * intr);
      if (offD < offsetFrames) breathLeadDb += 2.33 * (1.0 - offD / offsetFrames) * (0.5 + 0.5 * intr);
    }
    for (let b = 0; b < N_AIR_ERB; b++) {
      const db = fr.airBinDb[b];
      if (db <= -95) dst[b] = 0;
      else dst[b] = Math.pow(10.0, (db + (b >= 4 && b <= 9 ? breathLeadDb : 0.0)) / 20.0);
    }
  }

  let lpOut = 0.0;
  const lpAlpha = 1.0 - Math.exp((-2 * Math.PI * 11200) / sr);
  let dcX1 = 0.0, dcY1 = 0.0;

  computeHarmAmps(0, curHAmps);
  computeAirGains(0, curAirG);

  let writePos = 0;
  for (let fi = 0; fi < nFrames; fi++) {
    const ni = Math.min(nFrames - 1, fi + 1);
    const f0A = f0Smooth[fi], f0B = f0Smooth[ni];
    const intA = intSm[fi], intB = intSm[ni];
    const vTarget = voicedFlag[fi];
    const hop = frameHops[fi];

    computeHarmAmps(ni, nxtHAmps);
    computeAirGains(ni, nxtAirG);

    const activeMaxH = Math.min(MAX_H, Math.floor((0.44 * sr) / Math.max(70, Math.min(f0A, f0B))));
    for (let s = 0; s < hop; s++) {
      const u = s / hop;
      const f0 = f0A + (f0B - f0A) * u;
      const intr = intA + (intB - intA) * u;
      const tSec = (writePos + s) / sr;
      const wn = nextNoise();

      const f0Inst = f0 * (1.0 + 0.0022 * Math.sin(2 * Math.PI * 5.0 * tSec)) * cycJitter;
      const gAlpha = vTarget > vGate ? gateAtk : gateRel;
      vGate += gAlpha * (vTarget - vGate);

      phase += (2 * Math.PI * f0Inst) / sr;
      if (phase > Math.PI) {
        phase -= 2 * Math.PI;
        const jitterDepth = 0.002 + 0.0058 * intr;
        const shimmerDepth = 0.02 + 0.06 * intr;
        cycRngState = 0.45 * cycRngState + 0.55 * nextNoise();
        cycAmpState = 0.40 * cycAmpState + 0.60 * nextNoise();
        cycJitter = 1.0 + jitterDepth * cycRngState;
        cycAmp = clamp(1.0 + shimmerDepth * cycAmpState, 0.78, 1.18);
      }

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
        voicedSample *= vGate * 2.2 * cycAmp;
      }

      let airSample = 0.0;
      for (let b = 0; b < N_AIR_ERB; b++) {
        const g = curAirG[b] + (nxtAirG[b] - curAirG[b]) * u;
        const filt = stepBiquad(airFilters[b], wn);
        if (g > 1e-6) airSample += filt * g * 2.8;
      }
      if (vGate > 0.05) {
        const modDepth = 0.14 + 0.41 * intr;
        const glottalOpen = 1.0 - modDepth * 0.5 * (1.0 + Math.cos(phase));
        airSample *= (1.0 - vGate) + vGate * glottalOpen * (1.0 + 0.35 * modDepth);
      }

      const y = voicedSample + airSample;
      lpOut += lpAlpha * (y - lpOut);
      const dc = lpOut - dcX1 + 0.996 * dcY1;
      dcX1 = lpOut;
      dcY1 = dc;
      out[writePos + s] = dc;
    }

    writePos += hop;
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

