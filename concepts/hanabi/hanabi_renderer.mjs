/**
 * concepts/hanabi/hanabi_renderer.mjs
 *
 * 打ち上げ花火大会声レンダラ (Hanabi Voice Renderer)
 * Zero-dependency Pure JS, 48 kHz, standalone KOE1 v1 (52 B/frame) voice renderer.
 *
 * Core Principle — Non-Additive Intensity-to-Duration Conservation:
 *   "Stacking layers does NOT increase loudness or peak intensity;
 *    every extra layer's excess energy is diverted into consonant-safe vowel sustain
 *    and per-band energy reservoirs so the voice simply extends in time."
 */

import {
  parseKoeBytes,
  HEADER_BYTES,
  FRAME_BYTES,
  VOICED_HZ_GRID,
  AIR_HZ_GRID,
  N_VOICED_ERB,
  N_AIR_ERB,
} from "../koe/src/koe_codec.mjs";

export const HANABI_SR = 48000;

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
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

function dbToPow(db) {
  return db <= -94.5 ? 0.0 : Math.pow(10.0, db / 10.0);
}

function powToDb(p) {
  return p <= 1e-10 ? -95.0 : Math.max(-95.0, 10.0 * Math.log10(p));
}

export const HANABI_PRESETS = Object.freeze({
  hitotsubu: Object.freeze({
    id: "hitotsubu",
    label: "一粒 (基準・単発 1発)",
    layers: 1.0,
    vowelStretch: 0.0,
    pauseBloom: 0.0,
    reservoirDecay: 0.94,
    releaseRate: 0.20,
    tailCeilingScale: 0.45,
    willowFallSt: 0.0,
    sparkleDepth: 0.0,
    airAbsorbHz: 11200,
    maxTailSec: 0.2,
  }),
  senko: Object.freeze({
    id: "senko",
    label: "線香花火 (3発・繊細な余韻と息の伸び)",
    layers: 3.0,
    vowelStretch: 0.06,
    pauseBloom: 0.42,
    reservoirDecay: 0.974,
    releaseRate: 0.095,
    tailCeilingScale: 0.48,
    willowFallSt: 0.45,
    sparkleDepth: 0.24,
    airAbsorbHz: 10500,
    maxTailSec: 2.6,
  }),
  shakudama: Object.freeze({
    id: "shakudama",
    label: "尺玉 (8発・夜空に大輪のように伸びる)",
    layers: 8.0,
    vowelStretch: 0.11,
    pauseBloom: 0.58,
    reservoirDecay: 0.984,
    releaseRate: 0.082,
    tailCeilingScale: 0.56,
    willowFallSt: 0.85,
    sparkleDepth: 0.32,
    airAbsorbHz: 9600,
    maxTailSec: 4.8,
  }),
  starmine: Object.freeze({
    id: "starmine",
    label: "スターマイン (16発・光の帯の連発伸長)",
    layers: 16.0,
    vowelStretch: 0.16,
    pauseBloom: 0.72,
    reservoirDecay: 0.990,
    releaseRate: 0.072,
    tailCeilingScale: 0.62,
    willowFallSt: 1.15,
    sparkleDepth: 0.40,
    airAbsorbHz: 8800,
    maxTailSec: 6.5,
  }),
});

function resolveHanabiOpts(presetOrOpts) {
  if (!presetOrOpts) return HANABI_PRESETS.shakudama;
  if (typeof presetOrOpts === "string") {
    const found = HANABI_PRESETS[presetOrOpts];
    if (!found) throw new Error(`Unknown Hanabi preset: ${presetOrOpts}`);
    return found;
  }
  const base = presetOrOpts.preset && HANABI_PRESETS[presetOrOpts.preset]
    ? HANABI_PRESETS[presetOrOpts.preset]
    : HANABI_PRESETS.shakudama;
  return { ...base, ...presetOrOpts };
}

function readRows(bytes) {
  const parsed = parseKoeBytes(bytes);
  if (!parsed.nFrames || (parsed.byteLength - HEADER_BYTES) % FRAME_BYTES) {
    throw new Error("Expected complete, nonempty KOE1 frames");
  }
  if (parsed.hop * 100 !== parsed.sr) {
    throw new Error("Expected a 10 ms hop");
  }
  return parsed;
}

/**
 * Renders a KOE1 v1 binary through the Hanabi Non-Additive Intensity-to-Duration Renderer.
 *
 * Stacking `layers` (1 -> 3 -> 8 -> 16) keeps peak amplitude & active speech RMS invariant
 * while converting all excess overlap energy strictly into duration extension:
 *   1. Consonant-safe stable-vowel sustain stretch (consonants & stop closures stay 1.0x crisp).
 *   2. Per-band energy reservoir bloom into true breath pauses (>= 160 ms) and the utterance tail,
 *      strictly capped at or below single-layer intensity (no loudness inflation, no buzzing).
 *
 * @param {Uint8Array} koeBytes
 * @param {string|object} [presetOrOpts="shakudama"]
 * @returns {{ samples: Float32Array, sr: number, sampleRate: number, stats: object }}
 */
export function renderHanabi(koeBytes, presetOrOpts = "shakudama") {
  const opts = resolveHanabiOpts(presetOrOpts);
  const { frames, hop: srcHop, sr: srcSr } = readRows(koeBytes);
  const srcFrames = frames.length;
  const sr = HANABI_SR;
  const baseHop = Math.round((srcHop * sr) / srcSr); // 480 samples (10 ms)

  const layers = Math.max(1.0, Number(opts.layers ?? 8.0));
  const vowelStretch = clamp(Number(opts.vowelStretch ?? 0.11), 0.0, 0.35);
  const pauseBloom = clamp(Number(opts.pauseBloom ?? 0.58), 0.0, 1.0);
  const baseDecay = clamp(Number(opts.reservoirDecay ?? 0.984), 0.85, 0.996);
  const baseRelease = clamp(Number(opts.releaseRate ?? 0.082), 0.02, 0.60);
  const tailCeilingScale = clamp(Number(opts.tailCeilingScale ?? 0.56), 0.20, 0.95);
  const willowFallSt = Number(opts.willowFallSt ?? 0.85);
  const sparkleDepth = clamp(Number(opts.sparkleDepth ?? 0.32), 0.0, 0.70);
  const airAbsorbHz = clamp(Number(opts.airAbsorbHz ?? 9600), 3500, 14000);
  const maxTailFrames = Math.max(0, Math.round(clamp(Number(opts.maxTailSec ?? 4.8), 0.0, 8.0) * 100));

  // Pre-scan score timeline to protect every intra-phrase consonant & stop closure (< 160 ms)
  const srcVoiced = new Uint8Array(srcFrames);
  const srcHasAir = new Uint8Array(srcFrames);
  const isPauseBloomAllowed = new Uint8Array(srcFrames);
  const pauseFadeEnv = new Float64Array(srcFrames);
  const stableVowelWeight = new Float64Array(srcFrames);

  let firstVoicedIdx = -1;
  let lastVoicedIdx = -1;
  let globalRefPow = 1e-9;

  for (let i = 0; i < srcFrames; i++) {
    const fr = frames[i];
    if (fr.f0 > 60) {
      srcVoiced[i] = 1;
      if (firstVoicedIdx < 0) firstVoicedIdx = i;
      lastVoicedIdx = i;
    }
    let hasAir = 0;
    for (let b = 0; b < N_AIR_ERB; b++) {
      if (fr.airBinDb[b] > -82) { hasAir = 1; break; }
    }
    srcHasAir[i] = hasAir;

    let sumP = 0;
    for (let b = 0; b < N_VOICED_ERB; b++) sumP += dbToPow(fr.voicedDb[b]);
    if (sumP > globalRefPow) globalRefPow = sumP;
  }

  // Classify non-voiced runs:
  //   - Short gaps (< 160 ms): intra-phrase stop closures / unvoiced consonants -> NEVER bloom voiced tail!
  //   - Long gaps (>= 160 ms) after first speech: true comma/breath pauses -> bloom smoothly, then clear 50 ms before next onset!
  //   - After lastVoicedIdx: utterance tail -> full luminous reservoir release!
  const MIN_PAUSE_FRAMES = 16; // 160 ms
  const GUARD_BEFORE_ONSET = 5; // 50 ms clean breath before next phrase consonant
  let runStart = -1;
  for (let i = 0; i <= srcFrames; i++) {
    const unvoiced = i < srcFrames && !srcVoiced[i];
    if (unvoiced && runStart < 0) {
      runStart = i;
    } else if (!unvoiced && runStart >= 0) {
      const runEnd = i; // exclusive
      const runLen = runEnd - runStart;
      if (firstVoicedIdx >= 0 && runStart > firstVoicedIdx) {
        if (runEnd >= srcFrames || runStart > lastVoicedIdx) {
          // Utterance end tail inside score padding
          for (let k = runStart; k < runEnd; k++) {
            isPauseBloomAllowed[k] = 2; // 2 = utterance end tail
            pauseFadeEnv[k] = 1.0;
          }
        } else if (runLen >= MIN_PAUSE_FRAMES) {
          // True interior phrase pause: leave GUARD_BEFORE_ONSET clean frames before next consonant
          const usableEnd = Math.max(runStart, runEnd - GUARD_BEFORE_ONSET);
          const fadeOutLen = Math.min(5, Math.max(1, usableEnd - runStart));
          for (let k = runStart; k < usableEnd; k++) {
            // Skip any residual unvoiced fricative frames right at the start of the gap
            if (srcHasAir[k] && k < runStart + 4) continue;
            isPauseBloomAllowed[k] = 1; // 1 = interior comma pause
            const rem = usableEnd - k;
            pauseFadeEnv[k] = rem <= fadeOutLen ? (rem / fadeOutLen) * pauseBloom : pauseBloom;
          }
        }
      }
      runStart = -1;
    }
  }

  // Identify stable interior vowel nuclei (low spectral flux, >= 2 frames away from unvoiced boundaries)
  for (let i = 2; i < srcFrames - 2; i++) {
    if (!srcVoiced[i - 2] || !srcVoiced[i - 1] || !srcVoiced[i] || !srcVoiced[i + 1] || !srcVoiced[i + 2]) {
      continue;
    }
    let flux = 0;
    for (let b = 2; b < 22; b++) {
      flux += Math.abs(frames[i].voicedDb[b] - frames[i - 1].voicedDb[b]);
    }
    flux /= 20;
    // Smoothly weight stable vowels (flux < 5.5 dB/frame) while leaving rapid CV transitions at 0
    stableVowelWeight[i] = clamp((5.5 - flux) / 4.0, 0.0, 1.0);
  }
  // Light 3-point smoothing on stableVowelWeight so frame hops vary organically
  const smoothVowelW = new Float64Array(srcFrames);
  for (let i = 1; i < srcFrames - 1; i++) {
    smoothVowelW[i] = 0.25 * stableVowelWeight[i - 1] + 0.50 * stableVowelWeight[i] + 0.25 * stableVowelWeight[i + 1];
  }

  // Band-wise decay & release profiles (high harmonics cool faster in night air like real fireworks)
  const vBandDecay = new Float64Array(N_VOICED_ERB);
  const vBandRelease = new Float64Array(N_VOICED_ERB);
  const vBandCapTaper = new Float64Array(N_VOICED_ERB);
  for (let b = 0; b < N_VOICED_ERB; b++) {
    const f = VOICED_HZ_GRID[b];
    const airCool = f > 2400 ? 1.0 - 0.016 * Math.log2(f / 2400) : 1.0;
    vBandDecay[b] = clamp(baseDecay * airCool, 0.85, 0.996);
    vBandRelease[b] = f < 450 ? baseRelease * 0.86 : (f > 2600 ? baseRelease * 1.18 : baseRelease);
    vBandCapTaper[b] = f < 600 ? 0.9965 : (f > 2400 ? 0.986 : 0.9935);
  }
  const aBandDecay = new Float64Array(N_AIR_ERB);
  const aBandRelease = new Float64Array(N_AIR_ERB);
  for (let b = 0; b < N_AIR_ERB; b++) {
    const f = AIR_HZ_GRID[b];
    const isBreathBand = f >= 900 && f <= 6200;
    aBandDecay[b] = isBreathBand ? clamp(baseDecay * 0.994, 0.85, 0.994) : clamp(baseDecay * 0.94, 0.78, 0.96);
    aBandRelease[b] = isBreathBand ? baseRelease * 0.92 : baseRelease * 1.5;
  }

  const stopPowThresh = globalRefPow * Math.pow(10.0, -48 / 10);

  // 1) Non-Additive Per-Band Energy Reservoir Simulation
  const vRes = new Float64Array(N_VOICED_ERB);
  const aRes = new Float64Array(N_AIR_ERB);
  const vSmoothPow = new Float64Array(N_VOICED_ERB);
  const aSmoothPow = new Float64Array(N_AIR_ERB);
  const vTailCap = new Float64Array(N_VOICED_ERB);
  const aTailCap = new Float64Array(N_AIR_ERB);

  const outF0 = [];
  const outVoicedFlag = [];
  const outVoicedDb = [];
  const outAirDb = [];
  const outTailWeight = [];
  const outHopSamples = [];
  const outIsCoreSpeech = [];

  let curF0 = 220.0;
  if (firstVoicedIdx >= 0) curF0 = frames[firstVoicedIdx].f0;
  let prevVoiced = false;
  let inBloomMode = false;
  let bloomStreak = 0;

  const stretchFactor = layers > 1.001 ? vowelStretch * Math.log2(layers) : 0.0;
  const totalMaxFrames = srcFrames + (layers > 1.001 ? maxTailFrames : 0);

  for (let i = 0; i < totalMaxFrames; i++) {
    const inScore = i < srcFrames;
    const fr = inScore ? frames[i] : null;
    const voicedNow = inScore && srcVoiced[i] === 1;
    const bloomKind = inScore ? isPauseBloomAllowed[i] : 2; // 0 = blocked (stop/consonant), 1 = comma pause, 2 = utterance tail
    const pauseGain = inScore ? pauseFadeEnv[i] : 1.0;

    if (voicedNow) {
      curF0 = fr.f0;
    }

    const isNewVoicedOnset = voicedNow && !prevVoiced;
    if (isNewVoicedOnset && layers > 1.001) {
      // Fresh syllable onset: clear stale vowel reservoir so each word's tail carries its own pure vowel color
      for (let b = 0; b < N_VOICED_ERB; b++) {
        vRes[b] *= 0.12;
        vSmoothPow[b] = dbToPow(fr.voicedDb[b]);
      }
    }

    const vDbRow = new Float64Array(N_VOICED_ERB);
    const aDbRow = new Float64Array(N_AIR_ERB);
    let frameOutSum = 0;
    let frameResSum = 0;
    let tailWeight = 0;
    let isVoicedOut = false;

    if (voicedNow) {
      // ACTIVE VOICED SPEECH:
      // Exact single-layer ceiling (pCeiling = pBase) -> 100% crisp formants, 0.0 dB loudness gain!
      // All excess stacked energy `(layers - 1) * pBase` is stored into the band reservoir.
      inBloomMode = false;
      bloomStreak = 0;
      isVoicedOut = true;
      tailWeight = 0.0;

      for (let b = 0; b < N_VOICED_ERB; b++) {
        const pBase = dbToPow(fr.voicedDb[b]);
        vSmoothPow[b] = 0.62 * vSmoothPow[b] + 0.38 * pBase;
        vDbRow[b] = fr.voicedDb[b];
        frameOutSum += pBase;

        if (layers > 1.001) {
          const overflow = (layers - 1.0) * pBase;
          // Rolling 100 ms integration window during speech keeps reservoir locked to current vowel color
          vRes[b] = 0.89 * vRes[b] + overflow;
        }
      }
      for (let b = 0; b < N_AIR_ERB; b++) {
        const pBase = dbToPow(fr.airBinDb[b]);
        aSmoothPow[b] = 0.62 * aSmoothPow[b] + 0.38 * pBase;
        aDbRow[b] = fr.airBinDb[b];
        if (layers > 1.001) {
          aRes[b] = 0.89 * aRes[b] + (layers - 1.0) * pBase;
        }
      }
    } else if (layers > 1.001 && bloomKind > 0) {
      // TRUE COMMA PAUSE OR UTTERANCE TAIL:
      // Release stored reservoir energy strictly at or below single-layer ceiling!
      if (!inBloomMode) {
        inBloomMode = true;
        bloomStreak = 0;
        const scale = tailCeilingScale * pauseGain;
        for (let b = 0; b < N_VOICED_ERB; b++) {
          vTailCap[b] = vSmoothPow[b] * scale;
        }
        for (let b = 0; b < N_AIR_ERB; b++) {
          aTailCap[b] = aSmoothPow[b] * (scale * 0.90);
        }
      }
      bloomStreak++;
      // Gentle 2-frame smooth handoff into tail ceiling + comma pause fade-out envelope
      const rampIn = bloomStreak <= 2 ? 0.65 + 0.175 * bloomStreak : 1.0;
      const envScale = bloomKind === 1 ? (pauseGain / Math.max(1e-6, pauseBloom)) * rampIn : rampIn;

      for (let b = 0; b < N_VOICED_ERB; b++) {
        vTailCap[b] *= vBandCapTaper[b];
        const pCap = vTailCap[b] * envScale;
        const drainOffer = vRes[b] * vBandRelease[b];
        const pOut = Math.min(pCap, drainOffer);
        vRes[b] = vBandDecay[b] * Math.max(0.0, vRes[b] - pOut);

        frameOutSum += pOut;
        frameResSum += vRes[b];
        vDbRow[b] = powToDb(pOut);
      }

      for (let b = 0; b < N_AIR_ERB; b++) {
        const pSrcAir = inScore ? dbToPow(fr.airBinDb[b]) : 0.0;
        aTailCap[b] *= 0.992;
        const pCap = Math.max(pSrcAir, aTailCap[b] * envScale);
        const drainOffer = aRes[b] * aBandRelease[b];
        const pOut = Math.min(pCap, pSrcAir + drainOffer);
        const drained = Math.max(0.0, pOut - pSrcAir);
        aRes[b] = aBandDecay[b] * Math.max(0.0, aRes[b] - drained);

        frameResSum += aRes[b] * 0.35;
        aDbRow[b] = powToDb(pOut);
      }

      isVoicedOut = frameOutSum > stopPowThresh * 0.45;
      tailWeight = isVoicedOut ? 1.0 : 0.0;
    } else {
      // INTRA-PHRASE CONSONANT / STOP CLOSURE (or hitotsubu layers=1 non-voiced):
      // Keep voiced channel 100% silent & pass unvoiced consonant air bursts through untouched!
      inBloomMode = false;
      bloomStreak = 0;
      isVoicedOut = false;
      tailWeight = 0.0;

      vDbRow.fill(-95.0);
      for (let b = 0; b < N_AIR_ERB; b++) {
        aDbRow[b] = inScore ? fr.airBinDb[b] : -95.0;
      }
      if (layers > 1.001) {
        // Softly decay unused reservoir across short stops so it doesn't leak later
        for (let b = 0; b < N_VOICED_ERB; b++) vRes[b] *= 0.80;
        for (let b = 0; b < N_AIR_ERB; b++) aRes[b] *= 0.80;
      }
    }

    prevVoiced = voicedNow;

    // Gentle willow pitch fall during pure reservoir tail release
    let f0Here = curF0;
    if (!voicedNow && isVoicedOut && willowFallSt !== 0) {
      const tailSec = bloomStreak * 0.01;
      const fallFactor = 1.0 - Math.exp(-tailSec / 0.95);
      f0Here = clamp(curF0 * Math.pow(2.0, (-willowFallSt * fallFactor) / 12.0), 85, 520);
    }

    // Consonant-safe stable-vowel sustain stretch:
    // Only stable interior voiced frames stretch; consonants, transitions & tails keep exact 10 ms hop.
    const hopHere = (inScore && voicedNow && stretchFactor > 0)
      ? Math.round(baseHop * (1.0 + stretchFactor * smoothVowelW[i]))
      : baseHop;

    outF0.push(f0Here);
    outVoicedFlag.push(isVoicedOut ? 1 : 0);
    outVoicedDb.push(vDbRow);
    outAirDb.push(aDbRow);
    outTailWeight.push(tailWeight);
    outHopSamples.push(hopHere);
    outIsCoreSpeech.push(voicedNow ? 1 : 0);

    // Stop extending once past the original score and reservoir output has faded naturally to quiet floor
    if (!inScore && frameOutSum < stopPowThresh && frameResSum < stopPowThresh * 1.5) {
      break;
    }
  }

  const nFrames = outF0.length;
  const frameOffsets = new Int32Array(nFrames + 1);
  for (let fi = 0; fi < nFrames; fi++) {
    frameOffsets[fi + 1] = frameOffsets[fi] + outHopSamples[fi];
  }
  const totalSamples = frameOffsets[nFrames];

  // 2) Phase-dispersed harmonic + sparkling night-air waveform synthesis (zero buzz, zero clicks)
  const airFilters = Array.from({ length: N_AIR_ERB }, (_, b) => makeBiquadBP(sr, AIR_HZ_GRID[b], 2.2));
  let rng = 0x7a2b91c5 >>> 0;
  const nextNoise = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return (rng / 4294967296.0) * 2.0 - 1.0;
  };

  const MAX_H = 52;
  const harmDispPhase = new Float64Array(MAX_H + 1);
  const driftRate = new Float64Array(MAX_H + 1);
  const driftPh = new Float64Array(MAX_H + 1);
  for (let h = 1; h <= MAX_H; h++) {
    harmDispPhase[h] = h <= 5
      ? -0.35 * (h - 1)
      : ((h * 2.399963229728653) + (h * h * 0.41887902)) % (2 * Math.PI);
    driftRate[h] = 38.0 * (0.7 + 0.6 * (((h * 7919) % 97) / 97));
    driftPh[h] = ((h * 1.61803398875) % 1) * 2 * Math.PI;
  }

  const out = new Float32Array(totalSamples);
  let phase = 0.0;
  let vGate = 0.0;
  const gateAtk = 1.0 - Math.exp(-1.0 / (0.005 * sr));
  const gateRel = 1.0 - Math.exp(-1.0 / (0.014 * sr));

  const curHAmps = new Float64Array(MAX_H + 1);
  const nxtHAmps = new Float64Array(MAX_H + 1);
  const curAirG = new Float64Array(N_AIR_ERB);
  const nxtAirG = new Float64Array(N_AIR_ERB);

  function computeHarmAmps(fi, dst) {
    dst.fill(0.0);
    if (!outVoicedFlag[fi]) return;
    const f0 = outF0[fi];
    if (f0 < 60) return;
    const envDb = outVoicedDb[fi];
    const nyq = 0.44 * sr;
    const maxH = Math.min(MAX_H, Math.floor(nyq / f0));
    const tailW = outTailWeight[fi];
    for (let h = 1; h <= maxH; h++) {
      const fh = h * f0;
      let db = interpLogGrid(VOICED_HZ_GRID, envDb, fh);
      // Soften upper harmonics during pure tail release so the extended bloom glows like silk
      if (tailW > 0.05 && fh > 2600) {
        db -= 5.0 * tailW * Math.log2(fh / 2600);
      }
      dst[h] = db <= -94.5 ? 0.0 : Math.pow(10.0, db / 20.0);
    }
  }

  function computeAirGains(fi, dst) {
    const airDb = outAirDb[fi];
    for (let b = 0; b < N_AIR_ERB; b++) {
      const db = airDb[b];
      dst[b] = db <= -94.5 ? 0.0 : Math.pow(10.0, db / 20.0);
    }
  }

  let lpOut = 0.0;
  const lpAlpha = 1.0 - Math.exp((-2 * Math.PI * airAbsorbHz) / sr);
  let dcX1 = 0.0, dcY1 = 0.0;
  let sparkleEnv = 1.0;

  computeHarmAmps(0, curHAmps);
  computeAirGains(0, curAirG);

  for (let fi = 0; fi < nFrames; fi++) {
    const ni = Math.min(nFrames - 1, fi + 1);
    const f0A = outF0[fi], f0B = outF0[ni];
    const tWA = outTailWeight[fi], tWB = outTailWeight[ni];
    const vTarget = outVoicedFlag[fi];
    const hopLen = outHopSamples[fi];
    const baseSampleIdx = frameOffsets[fi];

    computeHarmAmps(ni, nxtHAmps);
    computeAirGains(ni, nxtAirG);

    const activeMaxH = Math.min(MAX_H, Math.floor((0.44 * sr) / Math.max(70, Math.min(f0A, f0B))));

    for (let s = 0; s < hopLen; s++) {
      const u = s / hopLen;
      const f0 = f0A + (f0B - f0A) * u;
      const tailW = tWA + (tWB - tWA) * u;
      const sampleIdx = baseSampleIdx + s;
      const tSec = sampleIdx / sr;
      const wn = nextNoise();

      const f0Inst = f0 * (1.0 + 0.0020 * Math.sin(2 * Math.PI * 5.1 * tSec));
      const gAlpha = vTarget > vGate ? gateAtk : gateRel;
      vGate += gAlpha * (vTarget - vGate);

      phase += (2 * Math.PI * f0Inst) / sr;
      if (phase > Math.PI) {
        phase -= 2 * Math.PI;
        const targetSpark = 1.0 + sparkleDepth * tailW * 0.26 * nextNoise();
        sparkleEnv = 0.62 * sparkleEnv + 0.38 * clamp(targetSpark, 0.80, 1.16);
      }

      let voicedSample = 0.0;
      if (vGate > 1e-4) {
        const driftScale = 1.0 + 0.80 * tailW;
        for (let h = 1; h <= activeMaxH; h++) {
          const amp = curHAmps[h] + (nxtHAmps[h] - curHAmps[h]) * u;
          if (amp > 1e-7) {
            const fh = h * f0;
            let ph = h * phase + harmDispPhase[h];
            if (fh > 2200) {
              const depth = clamp((fh - 2200) / 2200, 0, 1) * 1.75 * driftScale;
              ph += depth * Math.sin(2 * Math.PI * driftRate[h] * tSec + driftPh[h]);
            }
            voicedSample += amp * Math.cos(ph);
          }
        }
        voicedSample *= vGate * 2.2 * sparkleEnv;
      }

      let airSample = 0.0;
      for (let b = 0; b < N_AIR_ERB; b++) {
        const g = curAirG[b] + (nxtAirG[b] - curAirG[b]) * u;
        const filt = stepBiquad(airFilters[b], wn);
        if (g > 1e-6) airSample += filt * g * 2.8;
      }
      if (vGate > 0.05 && sparkleDepth > 0) {
        const mod = sparkleDepth * (0.28 + 0.44 * tailW);
        const glottal = 1.0 - mod * 0.5 * (1.0 + Math.cos(phase));
        airSample *= (1.0 - vGate) + vGate * glottal * (1.0 + 0.28 * mod);
      }

      const y = voicedSample + airSample;
      lpOut += lpAlpha * (y - lpOut);
      const dc = lpOut - dcX1 + 0.996 * dcY1;
      dcX1 = lpOut;
      dcY1 = dc;
      out[sampleIdx] = dc;
    }

    curHAmps.set(nxtHAmps);
    curAirG.set(nxtAirG);
  }

  // Smooth 40 ms fade-out at very end so extended tails never truncate abruptly
  const fadeSamples = Math.min(Math.round(sr * 0.04), totalSamples);
  for (let k = 0; k < fadeSamples; k++) {
    const g = k / fadeSamples;
    out[totalSamples - 1 - k] *= g * g;
  }

  // 3) Intensity-Invariant Normalization:
  // Normalize strictly by the active voiced speech core (top-quartile RMS of voiced speech frames),
  // so extending vowel sustain or luminous tails never changes perceived speech loudness!
  const voicedFrameRms = [];
  for (let fi = 0; fi < nFrames; fi++) {
    if (!outIsCoreSpeech[fi]) continue;
    const s0 = frameOffsets[fi];
    const s1 = frameOffsets[fi + 1];
    let sq = 0;
    for (let s = s0; s < s1; s++) sq += out[s] * out[s];
    const r = Math.sqrt(sq / Math.max(1, s1 - s0));
    if (r > 1e-5) voicedFrameRms.push(r);
  }
  voicedFrameRms.sort((a, b) => a - b);
  const p75Rms = voicedFrameRms.length ? voicedFrameRms[Math.floor(voicedFrameRms.length * 0.75)] : 0.155;
  let gain = p75Rms > 1e-7 ? 0.18 / p75Rms : 1.0;

  let peak = 0.0;
  for (let i = 0; i < totalSamples; i++) {
    const a = Math.abs(out[i] * gain);
    if (a > peak) peak = a;
  }
  if (peak > 0.88) gain *= 0.88 / peak;
  for (let i = 0; i < totalSamples; i++) out[i] *= gain;

  // Compute summary stats for transparent auditing & tests
  let finalPeak = 0.0;
  let coreSq = 0.0;
  let coreCnt = 0;
  for (let fi = 0; fi < nFrames; fi++) {
    if (!outIsCoreSpeech[fi]) continue;
    const s0 = frameOffsets[fi];
    const s1 = frameOffsets[fi + 1];
    for (let s = s0; s < s1; s++) {
      const v = out[s];
      coreSq += v * v;
      coreCnt++;
    }
  }
  for (let i = 0; i < totalSamples; i++) {
    const a = Math.abs(out[i]);
    if (a > finalPeak) finalPeak = a;
  }
  const activeRms = Math.sqrt(coreSq / Math.max(1, coreCnt));
  const activeRmsDb = 20 * Math.log10(activeRms + 1e-12);

  // Measure effective audible duration (last 10 ms block above -40 dB relative to activeRms)
  const tailThresh = activeRms * Math.pow(10, -40 / 20);
  let lastAudibleSample = 0;
  for (let s0 = 0; s0 < totalSamples; s0 += baseHop) {
    const s1 = Math.min(totalSamples, s0 + baseHop);
    let sq = 0;
    for (let s = s0; s < s1; s++) sq += out[s] * out[s];
    if (Math.sqrt(sq / Math.max(1, s1 - s0)) > tailThresh) {
      lastAudibleSample = s1;
    }
  }

  const sourceDurationSec = srcFrames * (baseHop / sr);
  const durationSec = totalSamples / sr;
  const speechEndSample = srcFrames <= nFrames ? frameOffsets[srcFrames] : totalSamples;
  const tailExtendSec = Math.max(0, (totalSamples - speechEndSample) / sr);
  const sustainExtendSec = Math.max(0, (speechEndSample / sr) - sourceDurationSec);
  const audibleEndSec = lastAudibleSample / sr;

  return {
    samples: out,
    sr,
    sampleRate: sr,
    stats: {
      preset: opts.id ?? "custom",
      layers,
      peak: finalPeak,
      activeRmsDb,
      sourceDurationSec,
      durationSec,
      sustainExtendSec,
      tailExtendSec,
      audibleEndSec,
    },
  };
}
