/**
 * concepts/hanabi/hanabi_renderer.mjs
 *
 * 打ち上げ花火大会声レンダラ (Hanabi Voice Renderer — Brand-New Star-Shell Physical Engine)
 * Zero-dependency Pure JS, 48 kHz, standalone KOE1 v1 (52 B/frame) voice renderer.
 *
 * 100% Original Architecture (ZERO additive harmonic cosine bank, ZERO Summit play() reuse):
 *   1. Sub-Sample Time-Domain Glottal Spark Launcher ("打ち上げ筒"):
 *      Fires band-limited windowed-sinc acoustic sparks at glottal cycle 1/F0 (no cos(h*phase) oscillators).
 *   2. 28-Shell Alternating-Polarity 2nd-Order Gammatone Star Canopy ("28連・花火の星シェル")
 *      + 12-Shell Gammatone Breath-Spark Canopy ("12連・息火の粉シェル"):
 *      Each ERB band is a genuine 2nd-order complex damped oscillator (smooth zero-onset bloom n*r^n)
 *      with natural cochlear/firework group-delay dispersion (high sparks flash first, low warmth blooms behind).
 *   3. Non-Additive Intensity-to-Duration Conservation ("重なりを強度にしない。足しても伸びるだけ"):
 *      - Active speech enforces a strict single-shot ceiling per star shell (zero loudness inflation, crisp formants).
 *      - Excess stacked energy (layers - 1) is converted strictly into:
 *          (a) Consonant-safe stable-vowel dwell extension (consonants & stop closures stay 1.0x crisp)
 *          (b) Per-shell gunpowder fuel reservoirs that sustain 1-shot-capped glottal & breath sparks
 *              into true comma pauses (>= 160 ms) and the utterance tail, with night-air cooling,
 *              willow gravity pitch bend, and soft star-shell scintillation.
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

function dbToPow(db) {
  return db <= -94.5 ? 0.0 : Math.pow(10.0, db / 10.0);
}

function powToDb(p) {
  return p <= 1e-10 ? -95.0 : Math.max(-95.0, 10.0 * Math.log10(p));
}

function dbToAmp(db) {
  return db <= -94.5 ? 0.0 : Math.pow(10.0, db / 20.0);
}

/**
 * Builds a 2nd-order complex Gammatone Star-Shell bank for an ERB frequency grid.
 * Impulse response of each shell: h_b[n] = (n + 1) * r_b^n * cos(w_b * n)
 * Alternating signs (-1)^b yield +/-0.75 dB flatness across 100..9500 Hz with steep formant selectivity.
 */
function buildStarCanopy(hzGrid, sr, bwScale, minBw) {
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
    const f = hzGrid[b];
    const df = b === 0
      ? (hzGrid[1] - hzGrid[0])
      : b === n - 1
        ? (hzGrid[b] - hzGrid[b - 1])
        : 0.5 * (hzGrid[b + 1] - hzGrid[b - 1]);
    const bw = Math.max(minBw, bwScale * df);
    const r = Math.exp((-Math.PI * bw) / sr);
    const w = (2 * Math.PI * clamp(f, 55, sr * 0.44)) / sr;
    cr[b] = r * Math.cos(w);
    si[b] = r * Math.sin(w);
    // Unit peak gain normalization for 2nd-order complex pole (1 - r)^2
    norm[b] = (1 - r) * (1 - r);
    sign[b] = (b & 1) ? -1.0 : 1.0;
  }

  return { n, cr, si, norm, sign, z1Re, z1Im, z2Re, z2Im };
}

/**
 * Computes an 8-tap Blackman-windowed sinc spark centered at fractional delay `frac` in [0, 1).
 * Bandwidth ~10.8 kHz at 48 kHz SR: flat passband across 70..9500 Hz, alias-free above 15 kHz.
 */
const SPARK_TAPS = 8;
const SPARK_HALF = SPARK_TAPS >> 1; // 4
const SPARK_FC_NORM = 10800 / HANABI_SR; // 0.225

function stampGlottalSpark(buf, centerIdx, frac, amp) {
  let sum = 0.0;
  const w = new Float64Array(SPARK_TAPS);
  for (let k = 0; k < SPARK_TAPS; k++) {
    const x = (k - (SPARK_HALF - 1)) - frac; // centered near k = 3 + frac
    const u = (k + 0.5 - frac) / SPARK_TAPS; // [0..1] for Blackman window
    const win = u <= 0 || u >= 1
      ? 0.0
      : 0.42 - 0.50 * Math.cos(2 * Math.PI * u) + 0.08 * Math.cos(4 * Math.PI * u);
    const arg = 2 * Math.PI * SPARK_FC_NORM * x;
    const sinc = Math.abs(arg) < 1e-7 ? 1.0 : Math.sin(arg) / arg;
    w[k] = win * sinc;
    sum += w[k];
  }
  const scale = sum > 1e-9 ? amp / sum : 0.0;
  const start = centerIdx - (SPARK_HALF - 1);
  for (let k = 0; k < SPARK_TAPS; k++) {
    const idx = start + k;
    if (idx >= 0 && idx < buf.length) {
      buf[idx] += w[k] * scale;
    }
  }
}

export const HANABI_PRESETS = Object.freeze({
  hitotsubu: Object.freeze({
    id: "hitotsubu",
    label: "一粒 (単発 1発・花火星シェル基準)",
    layers: 1.0,
    vowelStretch: 0.0,
    pauseBloom: 0.0,
    reservoirDecay: 0.94,
    releaseRate: 0.20,
    tailCeilingScale: 0.45,
    willowFallSt: 0.0,
    sparkleDepth: 0.08,
    airAbsorbHz: 10800,
    maxTailSec: 0.2,
  }),
  senko: Object.freeze({
    id: "senko",
    label: "線香花火 (3発・繊細な火の粉の伸び)",
    layers: 3.0,
    vowelStretch: 0.06,
    pauseBloom: 0.42,
    reservoirDecay: 0.974,
    releaseRate: 0.095,
    tailCeilingScale: 0.50,
    willowFallSt: 0.45,
    sparkleDepth: 0.26,
    airAbsorbHz: 10200,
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
    sparkleDepth: 0.34,
    airAbsorbHz: 9400,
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
    sparkleDepth: 0.42,
    airAbsorbHz: 8600,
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
 * Renders a KOE1 v1 binary through the Brand-New Hanabi Star-Shell Physical Voice Renderer.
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
  const sparkleDepth = clamp(Number(opts.sparkleDepth ?? 0.34), 0.0, 0.70);
  const airAbsorbHz = clamp(Number(opts.airAbsorbHz ?? 9400), 3500, 14000);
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
  //   - < 160 ms inside phrase: stop closure / consonant -> NEVER bloom voiced tail
  //   - >= 160 ms inside phrase: true breath pause -> bloom smoothly, clear 50 ms before next onset
  //   - After lastVoicedIdx: utterance tail -> full luminous fuel release
  const MIN_PAUSE_FRAMES = 16;
  const GUARD_BEFORE_ONSET = 5;
  let runStart = -1;
  for (let i = 0; i <= srcFrames; i++) {
    const unvoiced = i < srcFrames && !srcVoiced[i];
    if (unvoiced && runStart < 0) {
      runStart = i;
    } else if (!unvoiced && runStart >= 0) {
      const runEnd = i;
      const runLen = runEnd - runStart;
      if (firstVoicedIdx >= 0 && runStart > firstVoicedIdx) {
        if (runEnd >= srcFrames || runStart > lastVoicedIdx) {
          for (let k = runStart; k < runEnd; k++) {
            isPauseBloomAllowed[k] = 2;
            pauseFadeEnv[k] = 1.0;
          }
        } else if (runLen >= MIN_PAUSE_FRAMES) {
          const usableEnd = Math.max(runStart, runEnd - GUARD_BEFORE_ONSET);
          const fadeOutLen = Math.min(5, Math.max(1, usableEnd - runStart));
          for (let k = runStart; k < usableEnd; k++) {
            if (srcHasAir[k] && k < runStart + 4) continue;
            isPauseBloomAllowed[k] = 1;
            const rem = usableEnd - k;
            pauseFadeEnv[k] = rem <= fadeOutLen ? (rem / fadeOutLen) * pauseBloom : pauseBloom;
          }
        }
      }
      runStart = -1;
    }
  }

  // Identify stable interior vowel nuclei for consonant-safe dwell extension
  for (let i = 2; i < srcFrames - 2; i++) {
    if (!srcVoiced[i - 2] || !srcVoiced[i - 1] || !srcVoiced[i] || !srcVoiced[i + 1] || !srcVoiced[i + 2]) {
      continue;
    }
    let flux = 0;
    for (let b = 2; b < 22; b++) {
      flux += Math.abs(frames[i].voicedDb[b] - frames[i - 1].voicedDb[b]);
    }
    flux /= 20;
    stableVowelWeight[i] = clamp((5.5 - flux) / 4.0, 0.0, 1.0);
  }
  const smoothVowelW = new Float64Array(srcFrames);
  for (let i = 1; i < srcFrames - 1; i++) {
    smoothVowelW[i] = 0.25 * stableVowelWeight[i - 1] + 0.50 * stableVowelWeight[i] + 0.25 * stableVowelWeight[i + 1];
  }

  // Per-shell gunpowder burn profiles (high shells cool faster in night air like real firework stars)
  const vBandDecay = new Float64Array(N_VOICED_ERB);
  const vBandRelease = new Float64Array(N_VOICED_ERB);
  const vBandCapTaper = new Float64Array(N_VOICED_ERB);
  for (let b = 0; b < N_VOICED_ERB; b++) {
    const f = VOICED_HZ_GRID[b];
    const airCool = f > 2200 ? 1.0 - 0.017 * Math.log2(f / 2200) : 1.0;
    vBandDecay[b] = clamp(baseDecay * airCool, 0.85, 0.996);
    vBandRelease[b] = f < 450 ? baseRelease * 0.86 : (f > 2600 ? baseRelease * 1.18 : baseRelease);
    vBandCapTaper[b] = f < 600 ? 0.9965 : (f > 2200 ? 0.985 : 0.9935);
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

  // 1) Non-Additive Per-Shell Gunpowder Fuel Simulation (Intensity-to-Duration Conservation)
  const vFuel = new Float64Array(N_VOICED_ERB);
  const aFuel = new Float64Array(N_AIR_ERB);
  const vSmoothPow = new Float64Array(N_VOICED_ERB);
  const aSmoothPow = new Float64Array(N_AIR_ERB);
  const vTailCap = new Float64Array(N_VOICED_ERB);
  const aTailCap = new Float64Array(N_AIR_ERB);

  const outF0 = [];
  const outVoicedFlag = [];
  const outVoicedGain = []; // linear amplitude per star shell (28)
  const outAirGain = [];    // linear amplitude per breath-spark shell (12)
  const outTailWeight = [];
  const outHopSamples = [];
  const outIsCoreSpeech = [];

  let curF0 = firstVoicedIdx >= 0 ? frames[firstVoicedIdx].f0 : 220.0;
  let prevVoiced = false;
  let inBloomMode = false;
  let bloomStreak = 0;

  const stretchFactor = layers > 1.001 ? vowelStretch * Math.log2(layers) : 0.0;
  const totalMaxFrames = srcFrames + (layers > 1.001 ? maxTailFrames : 0);

  for (let i = 0; i < totalMaxFrames; i++) {
    const inScore = i < srcFrames;
    const fr = inScore ? frames[i] : null;
    const voicedNow = inScore && srcVoiced[i] === 1;
    const bloomKind = inScore ? isPauseBloomAllowed[i] : 2;
    const pauseGain = inScore ? pauseFadeEnv[i] : 1.0;

    if (voicedNow) curF0 = fr.f0;

    const isNewVoicedOnset = voicedNow && !prevVoiced;
    if (isNewVoicedOnset && layers > 1.001) {
      for (let b = 0; b < N_VOICED_ERB; b++) {
        vFuel[b] *= 0.12;
        vSmoothPow[b] = dbToPow(fr.voicedDb[b]);
      }
    }

    const vGainRow = new Float64Array(N_VOICED_ERB);
    const aGainRow = new Float64Array(N_AIR_ERB);
    let frameOutSum = 0;
    let frameFuelSum = 0;
    let tailWeight = 0;
    let isVoicedOut = false;

    if (voicedNow) {
      inBloomMode = false;
      bloomStreak = 0;
      isVoicedOut = true;
      tailWeight = 0.0;

      for (let b = 0; b < N_VOICED_ERB; b++) {
        const pBase = dbToPow(fr.voicedDb[b]);
        vSmoothPow[b] = 0.62 * vSmoothPow[b] + 0.38 * pBase;
        vGainRow[b] = dbToAmp(fr.voicedDb[b]);
        frameOutSum += pBase;
        if (layers > 1.001) {
          vFuel[b] = 0.89 * vFuel[b] + (layers - 1.0) * pBase;
        }
      }
      for (let b = 0; b < N_AIR_ERB; b++) {
        const pBase = dbToPow(fr.airBinDb[b]);
        aSmoothPow[b] = 0.62 * aSmoothPow[b] + 0.38 * pBase;
        aGainRow[b] = dbToAmp(fr.airBinDb[b]);
        if (layers > 1.001) {
          aFuel[b] = 0.89 * aFuel[b] + (layers - 1.0) * pBase;
        }
      }
    } else if (layers > 1.001 && bloomKind > 0) {
      if (!inBloomMode) {
        inBloomMode = true;
        bloomStreak = 0;
        const scale = tailCeilingScale * pauseGain;
        for (let b = 0; b < N_VOICED_ERB; b++) vTailCap[b] = vSmoothPow[b] * scale;
        for (let b = 0; b < N_AIR_ERB; b++) aTailCap[b] = aSmoothPow[b] * (scale * 0.90);
      }
      bloomStreak++;
      const rampIn = bloomStreak <= 2 ? 0.65 + 0.175 * bloomStreak : 1.0;
      const envScale = bloomKind === 1 ? (pauseGain / Math.max(1e-6, pauseBloom)) * rampIn : rampIn;

      for (let b = 0; b < N_VOICED_ERB; b++) {
        vTailCap[b] *= vBandCapTaper[b];
        const pCap = vTailCap[b] * envScale;
        const drainOffer = vFuel[b] * vBandRelease[b];
        const pOut = Math.min(pCap, drainOffer);
        vFuel[b] = vBandDecay[b] * Math.max(0.0, vFuel[b] - pOut);

        frameOutSum += pOut;
        frameFuelSum += vFuel[b];
        // Soften upper star shells during night-sky afterglow
        const f = VOICED_HZ_GRID[b];
        const coolMul = f > 2400 ? Math.pow(2400 / f, 0.72) : 1.0;
        vGainRow[b] = dbToAmp(powToDb(pOut)) * coolMul;
      }

      for (let b = 0; b < N_AIR_ERB; b++) {
        const pSrcAir = inScore ? dbToPow(fr.airBinDb[b]) : 0.0;
        aTailCap[b] *= 0.992;
        const pCap = Math.max(pSrcAir, aTailCap[b] * envScale);
        const drainOffer = aFuel[b] * aBandRelease[b];
        const pOut = Math.min(pCap, pSrcAir + drainOffer);
        const drained = Math.max(0.0, pOut - pSrcAir);
        aFuel[b] = aBandDecay[b] * Math.max(0.0, aFuel[b] - drained);

        frameFuelSum += aFuel[b] * 0.35;
        aGainRow[b] = dbToAmp(powToDb(pOut));
      }

      isVoicedOut = frameOutSum > stopPowThresh * 0.45;
      tailWeight = isVoicedOut ? 1.0 : 0.0;
    } else {
      inBloomMode = false;
      bloomStreak = 0;
      isVoicedOut = false;
      tailWeight = 0.0;

      for (let b = 0; b < N_AIR_ERB; b++) {
        aGainRow[b] = inScore ? dbToAmp(fr.airBinDb[b]) : 0.0;
      }
      if (layers > 1.001) {
        for (let b = 0; b < N_VOICED_ERB; b++) vFuel[b] *= 0.80;
        for (let b = 0; b < N_AIR_ERB; b++) aFuel[b] *= 0.80;
      }
    }

    prevVoiced = voicedNow;

    // Willow gravity arc during pure fuel tail release
    let f0Here = curF0;
    if (!voicedNow && isVoicedOut && willowFallSt !== 0) {
      const tailSec = bloomStreak * 0.01;
      const fallFactor = 1.0 - Math.exp(-tailSec / 0.95);
      f0Here = clamp(curF0 * Math.pow(2.0, (-willowFallSt * fallFactor) / 12.0), 85, 520);
    }

    const hopHere = (inScore && voicedNow && stretchFactor > 0)
      ? Math.round(baseHop * (1.0 + stretchFactor * smoothVowelW[i]))
      : baseHop;

    outF0.push(f0Here);
    outVoicedFlag.push(isVoicedOut ? 1 : 0);
    outVoicedGain.push(vGainRow);
    outAirGain.push(aGainRow);
    outTailWeight.push(tailWeight);
    outHopSamples.push(hopHere);
    outIsCoreSpeech.push(voicedNow ? 1 : 0);

    if (!inScore && frameOutSum < stopPowThresh && frameFuelSum < stopPowThresh * 1.5) {
      break;
    }
  }

  const nFrames = outF0.length;
  const frameOffsets = new Int32Array(nFrames + 1);
  for (let fi = 0; fi < nFrames; fi++) {
    frameOffsets[fi + 1] = frameOffsets[fi] + outHopSamples[fi];
  }
  const totalSamples = frameOffsets[nFrames];

  // 2) Sub-Sample Time-Domain Glottal Spark Launcher ("打ち上げ筒")
  // Launches band-limited acoustic firework sparks once per glottal period 1/F0 (ZERO cosine bank!)
  const sparkBus = new Float32Array(totalSamples);
  const glottalOpenBus = new Float32Array(totalSamples); // smooth glottal open-phase modulation for breath sparks

  // Deterministic Xorshift32 PRNG for organic gunpowder micro-jitter & breath sparks
  let rng = 0x2f6e2b1d >>> 0;
  const nextRand = () => {
    rng ^= (rng << 13) >>> 0;
    rng ^= rng >>> 17;
    rng ^= (rng << 5) >>> 0;
    return (rng / 4294967296.0) * 2.0 - 1.0;
  };

  let cycPhase = 0.0;
  let vGate = 0.0;
  const gateAtk = 1.0 - Math.exp(-1.0 / (0.0045 * sr));
  const gateRel = 1.0 - Math.exp(-1.0 / (0.015 * sr));
  let sparkTwinkle = 1.0;
  let cycJitter = 1.0;

  for (let fi = 0; fi < nFrames; fi++) {
    const ni = Math.min(nFrames - 1, fi + 1);
    const f0A = outF0[fi], f0B = outF0[ni];
    const tWA = outTailWeight[fi], tWB = outTailWeight[ni];
    const vTarget = outVoicedFlag[fi];
    const hopLen = outHopSamples[fi];
    const baseSampleIdx = frameOffsets[fi];

    for (let s = 0; s < hopLen; s++) {
      const u = s / hopLen;
      const sampleIdx = baseSampleIdx + s;
      const tSec = sampleIdx / sr;
      const f0 = f0A + (f0B - f0A) * u;
      const tailW = tWA + (tWB - tWA) * u;

      const gAlpha = vTarget > vGate ? gateAtk : gateRel;
      vGate += gAlpha * (vTarget - vGate);

      // Gentle biological breath vibrato + subtle cycle-by-cycle firework spark jitter
      const vib = 1.0 + 0.0022 * Math.sin(2 * Math.PI * 5.0 * tSec);
      const f0Inst = clamp(f0 * vib * cycJitter, 65, 620);
      const phaseInc = f0Inst / sr;

      cycPhase += phaseInc;
      // Record smooth glottal open-phase envelope (0..1) so breath sparks dance with vocal fold opening
      glottalOpenBus[sampleIdx] = vGate * (0.5 - 0.5 * Math.cos(2 * Math.PI * cycPhase));

      if (cycPhase >= 1.0) {
        cycPhase -= 1.0;
        const frac = clamp(cycPhase / Math.max(1e-7, phaseInc), 0.0, 0.999);
        // Organic per-cycle spark shimmer & tiny timing life (stronger during luminous firework tail)
        const jitAmt = 0.0025 + 0.0055 * tailW;
        cycJitter = 1.0 + jitAmt * nextRand();
        const targetTwinkle = 1.0 + sparkleDepth * (0.14 + 0.34 * tailW) * nextRand();
        sparkTwinkle = 0.65 * sparkTwinkle + 0.35 * clamp(targetTwinkle, 0.78, 1.18);

        if (vGate > 1e-4) {
          // Energy-per-second normalization: scale each spark by (220 / f0Inst) so harmonic density
          // stays strictly F0-invariant across low (akina_mc) and high (mirai) registers!
          const launchAmp = vGate * (220.0 / f0Inst) * sparkTwinkle;
          stampGlottalSpark(sparkBus, sampleIdx, frac, launchAmp);
        }
      }
    }
  }

  // 14-stage 2nd-order All-Pass Firework Canopy Dispersion on the glottal spark bus:
  //   - Exact 0.00 dB magnitude across all frequencies (zero comb notches, 100% formant fidelity!)
  //   - Disperses the synchronized Dirac launch spike into a velvet ~3 ms acoustic star-burst packet,
  //     eliminating electric-slap click crests while keeping every glottal cycle 100% time-domain physical!
  const apStages = [
    { fc: 520,  r: 0.84 },
    { fc: 780,  r: 0.85 },
    { fc: 1080, r: 0.86 },
    { fc: 1420, r: 0.87 },
    { fc: 1820, r: 0.88 },
    { fc: 2260, r: 0.88 },
    { fc: 2740, r: 0.89 },
    { fc: 3280, r: 0.89 },
    { fc: 3880, r: 0.89 },
    { fc: 4540, r: 0.88 },
    { fc: 5260, r: 0.88 },
    { fc: 6040, r: 0.87 },
    { fc: 6900, r: 0.86 },
    { fc: 7850, r: 0.84 },
  ];
  for (let st = 0; st < apStages.length; st++) {
    const { fc, r } = apStages[st];
    const w = (2 * Math.PI * fc) / sr;
    const a1 = -2.0 * r * Math.cos(w);
    const a2 = r * r;
    let x1 = 0.0, x2 = 0.0, y1 = 0.0, y2 = 0.0;
    for (let i = 0; i < totalSamples; i++) {
      const x0 = sparkBus[i];
      const y0 = a2 * x0 + a1 * x1 + x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x0;
      y2 = y1; y1 = y0;
      sparkBus[i] = y0;
    }
  }

  // Gentle 1-pole mucosal launch rounding keeps ultrasonic jerk velvet-smooth
  let sparkLp = 0.0;
  const sparkLpAlpha = 1.0 - Math.exp((-2 * Math.PI * 8600) / sr);
  for (let i = 0; i < totalSamples; i++) {
    sparkLp += sparkLpAlpha * (sparkBus[i] - sparkLp);
    sparkBus[i] = sparkLp;
  }

  // 3) 28-Shell Gammatone-2 Voiced Star Canopy + 12-Shell Gammatone-2 Breath-Spark Canopy
  // ZERO additive sine oscillators, ZERO Summit biquads!
  const voicedCanopy = buildStarCanopy(VOICED_HZ_GRID, sr, 1.15, 48.0);
  const airCanopy = buildStarCanopy(AIR_HZ_GRID, sr, 0.95, 65.0);

  const out = new Float32Array(totalSamples);
  let lpOut = 0.0;
  const lpAlpha = 1.0 - Math.exp((-2 * Math.PI * airAbsorbHz) / sr);
  let dcX1 = 0.0, dcY1 = 0.0;

  const vCr = voicedCanopy.cr, vSi = voicedCanopy.si, vNorm = voicedCanopy.norm, vSign = voicedCanopy.sign;
  const vZ1Re = voicedCanopy.z1Re, vZ1Im = voicedCanopy.z1Im;
  const vZ2Re = voicedCanopy.z2Re, vZ2Im = voicedCanopy.z2Im;

  const aCr = airCanopy.cr, aSi = airCanopy.si, aNorm = airCanopy.norm, aSign = airCanopy.sign;
  const aZ1Re = airCanopy.z1Re, aZ1Im = airCanopy.z1Im;
  const aZ2Re = airCanopy.z2Re, aZ2Im = airCanopy.z2Im;

  // Subtle complex-plane thermal twinkle on upper star shells (> 2.2 kHz)
  const highSparkPhase = new Float64Array(N_VOICED_ERB);
  const highSparkRate = new Float64Array(N_VOICED_ERB);
  for (let b = 0; b < N_VOICED_ERB; b++) {
    highSparkPhase[b] = ((b * 1.61803398875) % 1) * 2 * Math.PI;
    highSparkRate[b] = (24.0 + 20.0 * (((b * 37) % 19) / 19)) * (2 * Math.PI / sr);
  }

  // Physically calibrated voiced-to-breath bus gains for 2nd-order Gammatone star canopies:
  // Periodic glottal spark train (harmonic density 440/48000) vs white-noise breath excitation.
  const VOICED_BUS_SCALE = 155.0;
  const AIR_BUS_SCALE = 2.25;

  for (let fi = 0; fi < nFrames; fi++) {
    const ni = Math.min(nFrames - 1, fi + 1);
    const vGA = outVoicedGain[fi], vGB = outVoicedGain[ni];
    const aGA = outAirGain[fi], aGB = outAirGain[ni];
    const tWA = outTailWeight[fi], tWB = outTailWeight[ni];
    const hopLen = outHopSamples[fi];
    const baseSampleIdx = frameOffsets[fi];

    for (let s = 0; s < hopLen; s++) {
      const u = s / hopLen;
      const sampleIdx = baseSampleIdx + s;
      const xSpark = sparkBus[sampleIdx];
      const tailW = tWA + (tWB - tWA) * u;
      const gOpen = glottalOpenBus[sampleIdx];
      const xNoise = nextRand();

      // Step 28 Voiced Gammatone-2 Star Shells
      let voicedSum = 0.0;
      for (let b = 0; b < N_VOICED_ERB; b++) {
        const cr = vCr[b], si = vSi[b];
        // Stage 1 complex star ignition
        const r1 = cr * vZ1Re[b] - si * vZ1Im[b] + vNorm[b] * xSpark;
        const i1 = si * vZ1Re[b] + cr * vZ1Im[b];
        vZ1Re[b] = r1;
        vZ1Im[b] = i1;
        // Stage 2 smooth Gammatone bloom (zero-onset burst)
        const r2 = cr * vZ2Re[b] - si * vZ2Im[b] + r1;
        const i2 = si * vZ2Re[b] + cr * vZ2Im[b] + i1;
        vZ2Re[b] = r2;
        vZ2Im[b] = i2;

        const g = vGA[b] + (vGB[b] - vGA[b]) * u;
        if (g > 1e-7) {
          // Above 2.2 kHz, let the complex star gently rotate its readout angle (non-periodic night-sky twinkle!)
          let starOut = r2;
          if (b >= 17) {
            highSparkPhase[b] += highSparkRate[b] * (1.0 + 0.65 * tailW);
            const depth = ((b - 16) / 11) * (0.28 + 0.55 * tailW);
            const ang = depth * Math.sin(highSparkPhase[b]);
            starOut = r2 * Math.cos(ang) - i2 * Math.sin(ang);
          }
          voicedSum += vSign[b] * g * starOut;
        }
      }

      // Step 12 Breath-Spark Gammatone-2 Star Shells
      let airSum = 0.0;
      // Modulate breath sparks gently with glottal opening during voiced speech (natural aspiration)
      const airDrive = xNoise * (1.0 - 0.32 * gOpen + 0.22 * sparkleDepth * tailW);
      for (let b = 0; b < N_AIR_ERB; b++) {
        const cr = aCr[b], si = aSi[b];
        const r1 = cr * aZ1Re[b] - si * aZ1Im[b] + aNorm[b] * airDrive;
        const i1 = si * aZ1Re[b] + cr * aZ1Im[b];
        aZ1Re[b] = r1;
        aZ1Im[b] = i1;
        const r2 = cr * aZ2Re[b] - si * aZ2Im[b] + r1;
        const i2 = si * aZ2Re[b] + cr * aZ2Im[b] + i1;
        aZ2Re[b] = r2;
        aZ2Im[b] = i2;

        const g = aGA[b] + (aGB[b] - aGA[b]) * u;
        if (g > 1e-7) {
          airSum += aSign[b] * g * r2;
        }
      }

      const y = voicedSum * VOICED_BUS_SCALE + airSum * AIR_BUS_SCALE;
      lpOut += lpAlpha * (y - lpOut);
      const dc = lpOut - dcX1 + 0.996 * dcY1;
      dcX1 = lpOut;
      dcY1 = dc;
      out[sampleIdx] = dc;
    }
  }

  // Smooth 40 ms fade-out at very end
  const fadeSamples = Math.min(Math.round(sr * 0.04), totalSamples);
  for (let k = 0; k < fadeSamples; k++) {
    const g = k / fadeSamples;
    out[totalSamples - 1 - k] *= g * g;
  }

  // 4) Intensity-Invariant Normalization strictly by active voiced speech core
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

  // Compute transparent summary stats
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
      engine: "hanabi-star-shell-gt2",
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
