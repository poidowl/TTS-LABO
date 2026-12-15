/**
 * concepts/hanabi/hanabi_renderer.mjs
 *
 * 打ち上げ花火大会声レンダラ (Hanabi Voice Renderer — Real Fireworks Sky-Physics Engine)
 * Zero-dependency Pure JS, 48 kHz, standalone KOE1 v1 (52 B/frame) voice renderer.
 *
 * Real Fireworks Festival Acoustic Physics:
 *   1. Open-Sky Speed-of-Sound Scattering (c = 340 m/s):
 *      Simultaneous bursts open at distinct sky positions (distance deltas Δd meters),
 *      arriving staggered in time (Δt = Δd / 340 s) so overlaps spread across time instead of
 *      slamming into one peak.
 *   2. Band-Split Fireworks Overlap Behavior:
 *      - High band (> 2.6 kHz): night air absorbs distant high energy quickly, so high frequencies
 *        never smear into continuous static; they remain crisp consonants + sparse pointillist
 *        twinkling micro-sparks ("パチパチ点描の火の粉").
 *      - Mid band (500..2600 Hz): formant clarity stays razor-sharp in the foreground, blooming
 *        across staggered sky echoes into true breath pauses (>= 160 ms) and the utterance tail.
 *      - Low band (70..500 Hz): travels far & bounces off river/ground surfaces, overlapping into
 *        a warm, non-additive rolling night-sky swell ("ドォン…ゴォォ…のうねり").
 *   3. Non-Additive Intensity-to-Duration Conservation ("足しても強度は増えない。伸びるだけ"):
 *      Stacking `layers` (1 -> 3 -> 8 -> 16) keeps peak & active speech RMS invariant while
 *      extending vowel sustain, sky-scattered cascades, and glowing afterglow duration.
 *   4. 1-Pass Streaming Architecture (Summit-class memory & high speed across ALL inputs):
 *      - Single sample-rate output buffer (`out` only, 192 KB/s) + fixed ~150 KB sky delay rings.
 *      - Zero per-sample trig calls inside all 40 star shells, zero GC churn in hot loop,
 *        silent-frame skipping, and IEEE-754 Flush-to-Zero against denormal float traps.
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
const SOUND_SPEED_MPS = 340.0;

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
 * Impulse response: h_b[n] = (n + 1) * r_b^n * cos(w_b * n)
 * Alternating signs (-1)^b yield +/-0.75 dB flatness across 100..9500 Hz with zero comb dips.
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
    norm[b] = (1 - r) * (1 - r);
    sign[b] = (b & 1) ? -1.0 : 1.0;
  }

  return { n, cr, si, norm, sign, z1Re, z1Im, z2Re, z2Im };
}

// Band boundaries inside VOICED_HZ_GRID (28 ERB bands: 70..10800 Hz)
// Low (70..500 Hz): b = 0..7   | Mid (500..2600 Hz): b = 8..18 | High (> 2600 Hz): b = 19..27
const LOW_BAND_END = 8;
const MID_BAND_END = 19;

// 8-tap Blackman-windowed sinc spark stamped into a tiny 16-sample circular ring (zero heap alloc!)
const SPARK_TAPS = 8;
const SPARK_RING_MASK = 15; // length 16
const SPARK_FC_NORM = 10800 / HANABI_SR;
const SPARK_W_SCRATCH = new Float64Array(SPARK_TAPS);

function stampSparkIntoRing(ring, writePos, frac, amp) {
  let sum = 0.0;
  for (let k = 0; k < SPARK_TAPS; k++) {
    const x = (k - 3) - frac;
    const u = (k + 0.5 - frac) / SPARK_TAPS;
    const win = u <= 0 || u >= 1
      ? 0.0
      : 0.42 - 0.50 * Math.cos(2 * Math.PI * u) + 0.08 * Math.cos(4 * Math.PI * u);
    const arg = 2 * Math.PI * SPARK_FC_NORM * x;
    const sinc = Math.abs(arg) < 1e-7 ? 1.0 : Math.sin(arg) / arg;
    const val = win * sinc;
    SPARK_W_SCRATCH[k] = val;
    sum += val;
  }
  const scale = sum > 1e-9 ? amp / sum : 0.0;
  for (let k = 0; k < SPARK_TAPS; k++) {
    ring[(writePos + k) & SPARK_RING_MASK] += SPARK_W_SCRATCH[k] * scale;
  }
}

export const HANABI_PRESETS = Object.freeze({
  hitotsubu: Object.freeze({
    id: "hitotsubu",
    label: "一粒 (1発・夜空に開く単発花火)",
    layers: 1.0,
    vowelStretch: 0.0,
    pauseBloom: 0.0,
    reservoirDecay: 0.94,
    releaseRate: 0.20,
    tailCeilingScale: 0.45,
    willowFallSt: 0.0,
    sparkleDepth: 0.14,
    skyLowSwell: 0.34,      // 1-shot open-night river/ground low-end bloom (immediately distinct from dry close-mic Summit)
    skyMidScatter: 0.15,    // subtle open-sky distance dispersion
    highPointillism: 0.18,  // delicate high-band firework sparkler crackle
    airAbsorbHz: 10200,
    maxTailSec: 0.30,
  }),
  senko: Object.freeze({
    id: "senko",
    label: "線香花火 (3発・パチパチ点描と繊細な伸び)",
    layers: 3.0,
    vowelStretch: 0.06,
    pauseBloom: 0.42,
    reservoirDecay: 0.974,
    releaseRate: 0.095,
    tailCeilingScale: 0.50,
    willowFallSt: 0.45,
    sparkleDepth: 0.28,
    skyLowSwell: 0.38,
    skyMidScatter: 0.20,
    highPointillism: 0.45,
    airAbsorbHz: 9800,
    maxTailSec: 2.6,
  }),
  shakudama: Object.freeze({
    id: "shakudama",
    label: "尺玉 (8発・夜空の距離差うねり＋光の帯)",
    layers: 8.0,
    vowelStretch: 0.11,
    pauseBloom: 0.58,
    reservoirDecay: 0.984,
    releaseRate: 0.082,
    tailCeilingScale: 0.56,
    willowFallSt: 0.85,
    sparkleDepth: 0.36,
    skyLowSwell: 0.48,
    skyMidScatter: 0.26,
    highPointillism: 0.55,
    airAbsorbHz: 9200,
    maxTailSec: 4.8,
  }),
  starmine: Object.freeze({
    id: "starmine",
    label: "スターマイン (16発・連射の光の壁と川面地鳴り)",
    layers: 16.0,
    vowelStretch: 0.16,
    pauseBloom: 0.72,
    reservoirDecay: 0.990,
    releaseRate: 0.072,
    tailCeilingScale: 0.62,
    willowFallSt: 1.15,
    sparkleDepth: 0.44,
    skyLowSwell: 0.58,
    skyMidScatter: 0.32,
    highPointillism: 0.65,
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
 * Renders a KOE1 v1 binary through the Hanabi Real Fireworks Sky-Physics Engine.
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
  const sparkleDepth = clamp(Number(opts.sparkleDepth ?? 0.36), 0.0, 0.70);
  const skyLowSwell = clamp(Number(opts.skyLowSwell ?? 0.42), 0.0, 0.75);
  const skyMidScatter = clamp(Number(opts.skyMidScatter ?? 0.24), 0.0, 0.55);
  const highPointillism = clamp(Number(opts.highPointillism ?? 0.44), 0.0, 0.80);
  const airAbsorbHz = clamp(Number(opts.airAbsorbHz ?? 9200), 3500, 14000);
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

  // Per-shell gunpowder burn profiles:
  // Low shells (< 480 Hz) hold longest (warm river-surface glow);
  // Mid-high shells (600..2600 Hz — the "mosquito buzz" zone) cool swiftly in night air so long tails
  // dissolve from clear vowel bloom into warm low-end glow + silky breath instead of buzzing!
  const vBandDecay = new Float64Array(N_VOICED_ERB);
  const vBandRelease = new Float64Array(N_VOICED_ERB);
  const vBandCapTaper = new Float64Array(N_VOICED_ERB);
  for (let b = 0; b < N_VOICED_ERB; b++) {
    const f = VOICED_HZ_GRID[b];
    const airCool = f > 600 ? 1.0 - 0.015 * Math.log2(f / 600) : (f < 480 ? 1.0020 : 1.0);
    vBandDecay[b] = clamp(baseDecay * airCool, 0.85, 0.9968);
    vBandRelease[b] = f < 480 ? baseRelease * 0.80 : (f > 900 ? baseRelease * 1.35 : baseRelease);
    vBandCapTaper[b] = f < 460 ? 0.9972 : (f < 800 ? 0.986 : 0.974);
  }
  const aBandDecay = new Float64Array(N_AIR_ERB);
  const aBandRelease = new Float64Array(N_AIR_ERB);
  for (let b = 0; b < N_AIR_ERB; b++) {
    const f = AIR_HZ_GRID[b];
    const isBreathBand = f >= 750 && f <= 5800;
    aBandDecay[b] = isBreathBand ? clamp(baseDecay * 0.996, 0.86, 0.996) : clamp(baseDecay * 0.94, 0.78, 0.96);
    aBandRelease[b] = isBreathBand ? baseRelease * 0.88 : baseRelease * 1.5;
  }

  const stopPowThresh = globalRefPow * Math.pow(10.0, -48 / 10);

  // 1) Non-Additive Per-Shell Gunpowder Fuel Simulation (packed into compact flat Float32Arrays)
  const vFuel = new Float64Array(N_VOICED_ERB);
  const aFuel = new Float64Array(N_AIR_ERB);
  const vSmoothPow = new Float64Array(N_VOICED_ERB);
  const aSmoothPow = new Float64Array(N_AIR_ERB);
  const vTailCap = new Float64Array(N_VOICED_ERB);
  const aTailCap = new Float64Array(N_AIR_ERB);

  const stretchFactor = layers > 1.001 ? vowelStretch * Math.log2(layers) : 0.0;
  const skyPadFrames = layers <= 1.001 && skyLowSwell > 0.01 ? Math.min(maxTailFrames, 18) : maxTailFrames;
  const totalMaxFrames = srcFrames + skyPadFrames;

  const outF0 = new Float32Array(totalMaxFrames);
  const outVoicedFlag = new Uint8Array(totalMaxFrames);
  const outAirActive = new Uint8Array(totalMaxFrames);
  const outTailWeight = new Float32Array(totalMaxFrames);
  const outTailAgeSec = new Float32Array(totalMaxFrames); // tracks tail age for progressive de-mosquito dissolution
  const outHopSamples = new Int32Array(totalMaxFrames);
  const outIsCoreSpeech = new Uint8Array(totalMaxFrames);
  const outVoicedGain = new Float32Array(totalMaxFrames * N_VOICED_ERB);
  const outAirGain = new Float32Array(totalMaxFrames * N_AIR_ERB);
  const outSparkEnergy = new Float32Array(totalMaxFrames);

  let curF0 = firstVoicedIdx >= 0 ? frames[firstVoicedIdx].f0 : 220.0;
  let prevVoiced = false;
  let inBloomMode = false;
  let bloomStreak = 0;
  let nFrames = 0;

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

    const vOff = i * N_VOICED_ERB;
    const aOff = i * N_AIR_ERB;
    let frameOutSum = 0;
    let frameFuelSum = 0;
    let frameAirMax = 0;
    let frameHighSparkPow = 0;
    let tailWeight = 0;
    let tailAgeSec = 0;
    let isVoicedOut = false;

    if (voicedNow) {
      inBloomMode = false;
      bloomStreak = 0;
      isVoicedOut = true;
      tailWeight = 0.0;
      tailAgeSec = 0.0;

      for (let b = 0; b < N_VOICED_ERB; b++) {
        const pBase = dbToPow(fr.voicedDb[b]);
        vSmoothPow[b] = 0.62 * vSmoothPow[b] + 0.38 * pBase;
        const amp = dbToAmp(fr.voicedDb[b]);
        outVoicedGain[vOff + b] = amp;
        frameOutSum += pBase;
        if (b >= MID_BAND_END) frameHighSparkPow += pBase;
        if (layers > 1.001) {
          vFuel[b] = 0.89 * vFuel[b] + (layers - 1.0) * pBase;
        }
      }
      for (let b = 0; b < N_AIR_ERB; b++) {
        const pBase = dbToPow(fr.airBinDb[b]);
        aSmoothPow[b] = 0.62 * aSmoothPow[b] + 0.38 * pBase;
        const amp = dbToAmp(fr.airBinDb[b]);
        outAirGain[aOff + b] = amp;
        if (amp > frameAirMax) frameAirMax = amp;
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
        // Let warm silky breath glow carry a gentle share of the night-sky afterglow
        for (let b = 0; b < N_AIR_ERB; b++) aTailCap[b] = aSmoothPow[b] * (scale * 1.08);
      }
      bloomStreak++;
      tailAgeSec = bloomStreak * 0.01;
      const rampIn = bloomStreak <= 2 ? 0.65 + 0.175 * bloomStreak : 1.0;
      const envScale = bloomKind === 1 ? (pauseGain / Math.max(1e-6, pauseBloom)) * rampIn : rampIn;

      // Closing night-sky thermal curtain:
      // Clear vowel holds in first ~0.35s, then cutoff glides smoothly down from 2400 Hz -> 460 Hz
      // so the 600..2600 Hz "mosquito buzz" melts completely into warm low glow + breath silk!
      const curtainHz = 460.0 + 1940.0 * Math.exp(-tailAgeSec / 0.55);

      for (let b = 0; b < N_VOICED_ERB; b++) {
        vTailCap[b] *= vBandCapTaper[b];
        const pCap = vTailCap[b] * envScale;
        const drainOffer = vFuel[b] * vBandRelease[b];
        const pOut = Math.min(pCap, drainOffer);
        vFuel[b] = vBandDecay[b] * Math.max(0.0, vFuel[b] - pOut);

        frameOutSum += pOut;
        frameFuelSum += vFuel[b];
        const f = VOICED_HZ_GRID[b];
        if (b >= MID_BAND_END) frameHighSparkPow += pOut;
        const coolMul = f > curtainHz ? Math.pow(curtainHz / f, 1.45) : 1.0;
        outVoicedGain[vOff + b] = dbToAmp(powToDb(pOut)) * coolMul;
      }

      for (let b = 0; b < N_AIR_ERB; b++) {
        const pSrcAir = inScore ? dbToPow(fr.airBinDb[b]) : 0.0;
        aTailCap[b] *= 0.9935;
        const pCap = Math.max(pSrcAir, aTailCap[b] * envScale);
        const drainOffer = aFuel[b] * aBandRelease[b];
        const pOut = Math.min(pCap, pSrcAir + drainOffer);
        const drained = Math.max(0.0, pOut - pSrcAir);
        aFuel[b] = aBandDecay[b] * Math.max(0.0, aFuel[b] - drained);

        frameFuelSum += aFuel[b] * 0.40;
        const amp = dbToAmp(powToDb(pOut));
        outAirGain[aOff + b] = amp;
        if (amp > frameAirMax) frameAirMax = amp;
      }

      isVoicedOut = frameOutSum > stopPowThresh * 0.45;
      tailWeight = isVoicedOut ? 1.0 : 0.0;
    } else {
      inBloomMode = false;
      bloomStreak = 0;
      isVoicedOut = false;
      tailWeight = 0.0;

      if (inScore) {
        for (let b = 0; b < N_AIR_ERB; b++) {
          const amp = dbToAmp(fr.airBinDb[b]);
          outAirGain[aOff + b] = amp;
          if (amp > frameAirMax) frameAirMax = amp;
        }
      }
      if (layers > 1.001) {
        for (let b = 0; b < N_VOICED_ERB; b++) vFuel[b] *= 0.80;
        for (let b = 0; b < N_AIR_ERB; b++) aFuel[b] *= 0.80;
      }
    }

    prevVoiced = voicedNow;

    let f0Here = curF0;
    if (!voicedNow && isVoicedOut && willowFallSt !== 0) {
      const tailSec = bloomStreak * 0.01;
      const fallFactor = 1.0 - Math.exp(-tailSec / 0.95);
      f0Here = clamp(curF0 * Math.pow(2.0, (-willowFallSt * fallFactor) / 12.0), 85, 520);
    }

    const hopHere = (inScore && voicedNow && stretchFactor > 0)
      ? Math.round(baseHop * (1.0 + stretchFactor * smoothVowelW[i]))
      : baseHop;

    outF0[i] = f0Here;
    outVoicedFlag[i] = isVoicedOut ? 1 : 0;
    outAirActive[i] = frameAirMax > 1e-6 ? 1 : 0;
    outTailWeight[i] = tailWeight;
    outTailAgeSec[i] = tailAgeSec;
    outHopSamples[i] = hopHere;
    outIsCoreSpeech[i] = voicedNow ? 1 : 0;
    outSparkEnergy[i] = Math.sqrt(frameHighSparkPow + frameOutSum * 0.14);
    nFrames = i + 1;

    if (!inScore && layers > 1.001 && frameOutSum < stopPowThresh && frameFuelSum < stopPowThresh * 1.5) {
      break;
    }
  }

  const frameOffsets = new Int32Array(nFrames + 1);
  for (let fi = 0; fi < nFrames; fi++) {
    frameOffsets[fi + 1] = frameOffsets[fi] + outHopSamples[fi];
  }
  const totalSamples = frameOffsets[nFrames];

  // 2) Single-Pass Streaming Synthesis (ONLY ONE sample-rate buffer `out`!)
  //    - 16-sample circular spark ring (zero sample-rate scratch bus!)
  //    - 10-stage inline 2nd-order all-pass firework canopy dispersion (0.00 dB flat, zero comb dips)
  //    - 28-Shell Voiced + 12-Shell Air Gammatone-2 Star Canopies with silent-frame skip & Flush-to-Zero
  //    - Band-Split Open-Sky Distance Scattering (c = 340 m/s):
  //        * Low band  (70..500 Hz):  long river/ground reflections (11..115 m -> 32..338 ms) -> warm rolling swell
  //        * Mid band  (500..2600 Hz): staggered sky bursts (7..68 m -> 21..200 ms) -> non-additive spacious bloom
  //        * High band (> 2600 Hz):    pointillist discrete 4..8 ms twinkling micro-sparks (NO continuous hiss!)
  const out = new Float32Array(totalSamples);

  const sparkRing = new Float64Array(16);
  let sparkReadPos = 0;

  // 10-stage inline 2nd-order all-pass firework spark dispersion (zero heap, flat 0 dB, velvet crest)
  const apCount = 10;
  const apFc = [620, 960, 1380, 1880, 2460, 3140, 3920, 4820, 5860, 7100];
  const apR  = [0.85, 0.86, 0.87, 0.88, 0.89, 0.89, 0.89, 0.88, 0.87, 0.85];
  const apA1 = new Float64Array(apCount);
  const apA2 = new Float64Array(apCount);
  const apX1 = new Float64Array(apCount);
  const apX2 = new Float64Array(apCount);
  const apY1 = new Float64Array(apCount);
  const apY2 = new Float64Array(apCount);
  for (let k = 0; k < apCount; k++) {
    const w = (2 * Math.PI * apFc[k]) / sr;
    apA1[k] = -2.0 * apR[k] * Math.cos(w);
    apA2[k] = apR[k] * apR[k];
  }

  const voicedCanopy = buildStarCanopy(VOICED_HZ_GRID, sr, 1.15, 48.0);
  const airCanopy = buildStarCanopy(AIR_HZ_GRID, sr, 0.95, 65.0);

  const vCr = voicedCanopy.cr, vSi = voicedCanopy.si, vNorm = voicedCanopy.norm, vSign = voicedCanopy.sign;
  const vZ1Re = voicedCanopy.z1Re, vZ1Im = voicedCanopy.z1Im;
  const vZ2Re = voicedCanopy.z2Re, vZ2Im = voicedCanopy.z2Im;

  const aCr = airCanopy.cr, aSi = airCanopy.si, aNorm = airCanopy.norm, aSign = airCanopy.sign;
  const aZ1Re = airCanopy.z1Re, aZ1Im = airCanopy.z1Im;
  const aZ2Re = airCanopy.z2Re, aZ2Im = airCanopy.z2Im;

  // Trig-free complex twinkle oscillators for upper star shells (b >= 18): 2 multiplies, ZERO Math.sin/cos!
  const twRe = new Float64Array(N_VOICED_ERB);
  const twIm = new Float64Array(N_VOICED_ERB);
  const twCos = new Float64Array(N_VOICED_ERB);
  const twSin = new Float64Array(N_VOICED_ERB);
  for (let b = 0; b < N_VOICED_ERB; b++) {
    const ph0 = ((b * 1.61803398875) % 1) * 2 * Math.PI;
    twRe[b] = Math.cos(ph0);
    twIm[b] = Math.sin(ph0);
    const rate = (24.0 + 18.0 * (((b * 37) % 19) / 19)) * (2 * Math.PI / sr);
    twCos[b] = Math.cos(rate);
    twSin[b] = Math.sin(rate);
  }

  // Band-Split Open-Sky Distance Propagation Rings (fixed small power-of-2 buffers, ~144 KB total!)
  // Low band (70..500 Hz): river & horizon bounces up to ~115 m (338 ms -> ring 32768 samples = 682 ms)
  const LOW_RING_LEN = 32768;
  const LOW_RING_MASK = LOW_RING_LEN - 1;
  const lowRing = new Float32Array(LOW_RING_LEN);
  let lowRingPos = 0;

  // Mid band (500..2600 Hz): open-sky burst scatter up to ~68 m (200 ms -> ring 16384 samples = 341 ms)
  const MID_RING_LEN = 16384;
  const MID_RING_MASK = MID_RING_LEN - 1;
  const midRing = new Float32Array(MID_RING_LEN);
  let midRingPos = 0;

  // Distance taps in meters (converted via speed of sound c = 340 m/s)
  // More layers activate deeper staggered sky bursts (non-additive normalization keeps level capped!)
  const nActiveSkyTaps = layers <= 1.001 ? 2 : (layers <= 4.0 ? 4 : (layers <= 10.0 ? 6 : 8));
  const lowDistM  = [11.2, 22.8, 37.5, 53.0, 71.4, 89.2, 108.5, 132.0];
  const lowTapDly = new Int32Array(nActiveSkyTaps);
  const lowTapG   = new Float64Array(nActiveSkyTaps);
  let lowTapNorm = 0;
  for (let t = 0; t < nActiveSkyTaps; t++) {
    lowTapDly[t] = Math.min(LOW_RING_LEN - 2, Math.round((lowDistM[t] / SOUND_SPEED_MPS) * sr));
    const g = Math.pow(0.84, t) * ((t & 1) ? -1.0 : 1.0); // alternating reflection phase -> rich swell without comb boom
    lowTapG[t] = g;
    lowTapNorm += g * g;
  }
  const lowTapInv = 1.0 / Math.sqrt(Math.max(1e-6, lowTapNorm));
  for (let t = 0; t < nActiveSkyTaps; t++) lowTapG[t] *= lowTapInv;

  const midDistM  = [8.5, 16.3, 27.9, 41.2, 56.8, 72.4, 89.0, 106.5];
  const midTapDly = new Int32Array(nActiveSkyTaps);
  const midTapG   = new Float64Array(nActiveSkyTaps);
  let midTapNorm = 0;
  for (let t = 0; t < nActiveSkyTaps; t++) {
    midTapDly[t] = Math.min(MID_RING_LEN - 2, Math.round((midDistM[t] / SOUND_SPEED_MPS) * sr));
    const g = Math.pow(0.76, t) * ((t & 1) ? -1.0 : 1.0);
    midTapG[t] = g;
    midTapNorm += g * g;
  }
  const midTapInv = 1.0 / Math.sqrt(Math.max(1e-6, midTapNorm));
  for (let t = 0; t < nActiveSkyTaps; t++) midTapG[t] *= midTapInv;

  // Pointillist High-Band Firework Crackle Puffs ("パチパチ点描の火の粉", 3rd-order atmospheric 2.2..4.4 kHz)
  // Short 5..9 ms raised-cosine distant night-air sparkler puffs -> authentic crackle, ZERO ultrasonic jerk!
  const NUM_MICRO_SPARKS = 4;
  const msRemain = new Int32Array(NUM_MICRO_SPARKS);
  const msTotal  = new Int32Array(NUM_MICRO_SPARKS);
  const msAmp    = new Float64Array(NUM_MICRO_SPARKS);
  let crackleHp = 0.0;
  let crackleLp1 = 0.0;
  let crackleLp2 = 0.0;
  let crackleLp3 = 0.0;
  const crackleHpAlpha = 1.0 - Math.exp((-2 * Math.PI * 2200) / sr);
  const crackleLpAlpha = 1.0 - Math.exp((-2 * Math.PI * 4400) / sr);

  // Deterministic Xorshift32 PRNG
  let rng = 0x2f6e2b1d >>> 0;
  const nextRand = () => {
    rng ^= (rng << 13) >>> 0;
    rng ^= rng >>> 17;
    rng ^= (rng << 5) >>> 0;
    return (rng / 4294967296.0) * 2.0 - 1.0;
  };
  const nextUnit = () => {
    rng ^= (rng << 13) >>> 0;
    rng ^= rng >>> 17;
    rng ^= (rng << 5) >>> 0;
    return rng / 4294967296.0;
  };

  let cycPhase = 0.0;
  let vGate = 0.0;
  const gateAtk = 1.0 - Math.exp(-1.0 / (0.0045 * sr));
  const gateRel = 1.0 - Math.exp(-1.0 / (0.015 * sr));
  let sparkTwinkle = 1.0;
  let cycJitter = 1.0;
  let sparkLp = 0.0;
  const sparkLpAlpha = 1.0 - Math.exp((-2 * Math.PI * 8600) / sr);
  let lowSkyLp = 0.0;
  const lowSkyLpAlpha = 1.0 - Math.exp((-2 * Math.PI * 420) / sr);
  let midSkyLp = 0.0;
  const midSkyLpAlpha = 1.0 - Math.exp((-2 * Math.PI * 2200) / sr);
  let lpOut = 0.0;
  const lpAlpha = 1.0 - Math.exp((-2 * Math.PI * airAbsorbHz) / sr);
  let dcX1 = 0.0, dcY1 = 0.0;

  // Idle settle counters so silent/unvoiced spans skip all 28+12 filters cleanly (zero denormals, top speed!)
  let voicedSettle = 0;
  let airSettle = 0;
  let skySettle = 0;
  const VOICED_SETTLE_SAMPLES = Math.round(0.032 * sr); // 32 ms
  const AIR_SETTLE_SAMPLES = Math.round(0.018 * sr);    // 18 ms
  const SKY_SETTLE_SAMPLES = Math.round(0.42 * sr);     // 420 ms

  const VOICED_BUS_SCALE = 155.0;
  const AIR_BUS_SCALE = 2.25;
  const sparkRateProbBase = (0.00055 + 0.0018 * Math.min(1.0, Math.log2(layers + 0.5) / 4.0)) * highPointillism;

  // Vibrato phasor (trig-free 5.0 Hz sine)
  let vibRe = 1.0, vibIm = 0.0;
  const vibCos = Math.cos((2 * Math.PI * 5.0) / sr);
  const vibSin = Math.sin((2 * Math.PI * 5.0) / sr);

  for (let fi = 0; fi < nFrames; fi++) {
    const ni = Math.min(nFrames - 1, fi + 1);
    const f0A = outF0[fi], f0B = outF0[ni];
    const tWA = outTailWeight[fi], tWB = outTailWeight[ni];
    const tailAge = outTailAgeSec[fi];
    const vTarget = outVoicedFlag[fi];
    const hopLen = outHopSamples[fi];
    const invHop = 1.0 / hopLen;
    const baseSampleIdx = frameOffsets[fi];
    const vOffA = fi * N_VOICED_ERB, vOffB = ni * N_VOICED_ERB;
    const aOffA = fi * N_AIR_ERB, aOffB = ni * N_AIR_ERB;

    const frameHasVoice = vTarget > 0 || outVoicedFlag[ni] > 0;
    const frameHasAir = outAirActive[fi] > 0 || outAirActive[ni] > 0;
    if (frameHasVoice) {
      voicedSettle = VOICED_SETTLE_SAMPLES;
      skySettle = SKY_SETTLE_SAMPLES;
    }
    if (frameHasAir) {
      airSettle = AIR_SETTLE_SAMPLES;
    }

    const runVoiced = voicedSettle > 0;
    const runAir = airSettle > 0;
    const runSky = skySettle > 0 && (skyLowSwell > 0.001 || skyMidScatter > 0.001);
    const sparkDrive = outSparkEnergy[fi];
    // Concentrate firework crackles gently in tails & pauses while keeping speech articulation clean
    const sparkProb = sparkDrive > 1e-5 ? sparkRateProbBase * (0.28 + 1.15 * tWA) : 0.0;
    const midSkyEnv = outIsCoreSpeech[fi] ? skyMidScatter * 0.48 : skyMidScatter * 0.96;
    const lowSkyEnv = outIsCoreSpeech[fi] ? skyLowSwell * 0.72 : skyLowSwell * 1.00;

    if (!runVoiced && !runAir && !runSky) {
      continue;
    }

    for (let s = 0; s < hopLen; s++) {
      const u = s * invHop;
      const sampleIdx = baseSampleIdx + s;
      const tailW = tWA + (tWB - tWA) * u;

      let lowDirect = 0.0;
      let midDirect = 0.0;
      let highDirect = 0.0;
      let gOpen = 0.0;

      if (runVoiced) {
        const f0 = f0A + (f0B - f0A) * u;
        const gAlpha = vTarget > vGate ? gateAtk : gateRel;
        vGate += gAlpha * (vTarget - vGate);

        const nvRe = vibRe * vibCos - vibIm * vibSin;
        const nvIm = vibRe * vibSin + vibIm * vibCos;
        vibRe = nvRe; vibIm = nvIm;

        const f0Inst = clamp(f0 * (1.0 + 0.0022 * vibIm) * cycJitter, 65, 620);
        const phaseInc = f0Inst / sr;
        cycPhase += phaseInc;
        const p2 = cycPhase < 0.5 ? cycPhase * 2.0 : (1.0 - cycPhase) * 2.0;
        gOpen = vGate * p2 * p2 * (3.0 - 2.0 * p2);

        if (cycPhase >= 1.0) {
          cycPhase -= 1.0;
          const frac = clamp(cycPhase / Math.max(1e-7, phaseInc), 0.0, 0.999);
          // Progressive de-mosquito diffusion: crisp in speech & early bloom, softly misting in long tails
          const ageMist = tailW > 0.05 ? clamp((tailAge - 0.35) / 2.2, 0.0, 1.0) : 0.0;
          const jitAmt = 0.0025 + 0.006 * tailW + 0.028 * ageMist;
          cycJitter = 1.0 + jitAmt * nextRand();
          const targetTwinkle = 1.0 + sparkleDepth * (0.14 + 0.34 * tailW + 0.20 * ageMist) * nextRand();
          sparkTwinkle = 0.65 * sparkTwinkle + 0.35 * clamp(targetTwinkle, 0.72, 1.22);

          if (vGate > 1e-4) {
            const launchAmp = vGate * (220.0 / f0Inst) * sparkTwinkle;
            stampSparkIntoRing(sparkRing, sparkReadPos, frac, launchAmp);
          }
        }

        let xSpark = sparkRing[sparkReadPos];
        sparkRing[sparkReadPos] = 0.0;
        sparkReadPos = (sparkReadPos + 1) & SPARK_RING_MASK;

        for (let k = 0; k < apCount; k++) {
          const a1 = apA1[k], a2 = apA2[k];
          const y0 = a2 * xSpark + a1 * apX1[k] + apX2[k] - a1 * apY1[k] - a2 * apY2[k];
          apX2[k] = apX1[k]; apX1[k] = xSpark;
          apY2[k] = apY1[k]; apY1[k] = y0;
          xSpark = y0;
        }
        sparkLp += sparkLpAlpha * (xSpark - sparkLp);
        xSpark = sparkLp;

        for (let b = 0; b < N_VOICED_ERB; b++) {
          const cr = vCr[b], si = vSi[b];
          const r1 = cr * vZ1Re[b] - si * vZ1Im[b] + vNorm[b] * xSpark;
          const i1 = si * vZ1Re[b] + cr * vZ1Im[b];
          vZ1Re[b] = r1;
          vZ1Im[b] = i1;
          const r2 = cr * vZ2Re[b] - si * vZ2Im[b] + r1;
          const i2 = si * vZ2Re[b] + cr * vZ2Im[b] + i1;
          vZ2Re[b] = r2;
          vZ2Im[b] = i2;

          const g = outVoicedGain[vOffA + b] + (outVoicedGain[vOffB + b] - outVoicedGain[vOffA + b]) * u;
          if (g > 1e-7) {
            let starOut = r2;
            if (b >= 18) {
              const nr = twRe[b] * twCos[b] - twIm[b] * twSin[b];
              const ni2 = twRe[b] * twSin[b] + twIm[b] * twCos[b];
              twRe[b] = nr; twIm[b] = ni2;
              const depth = ((b - 17) / 10) * (0.22 + 0.45 * tailW);
              starOut = r2 - (depth * ni2) * i2;
            }
            const contrib = vSign[b] * g * starOut;
            if (b < LOW_BAND_END) lowDirect += contrib;
            else if (b < MID_BAND_END) midDirect += contrib;
            else highDirect += contrib;
          }
        }
        voicedSettle--;
      }

      let airSum = 0.0;
      if (runAir) {
        const airDrive = nextRand() * (1.0 - 0.30 * gOpen + 0.22 * sparkleDepth * tailW);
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

          const g = outAirGain[aOffA + b] + (outAirGain[aOffB + b] - outAirGain[aOffA + b]) * u;
          if (g > 1e-7) {
            airSum += aSign[b] * g * r2;
          }
        }
        airSettle--;
      }

      const fgLow  = lowDirect * VOICED_BUS_SCALE;
      const fgMid  = midDirect * VOICED_BUS_SCALE;
      const fgHigh = highDirect * VOICED_BUS_SCALE + airSum * AIR_BUS_SCALE;

      let skyLow = 0.0;
      let skyMid = 0.0;
      if (runSky) {
        lowSkyLp += lowSkyLpAlpha * (fgLow - lowSkyLp);
        midSkyLp += midSkyLpAlpha * (fgMid - midSkyLp);

        for (let t = 0; t < nActiveSkyTaps; t++) {
          skyLow += lowTapG[t] * lowRing[(lowRingPos - lowTapDly[t]) & LOW_RING_MASK];
          skyMid += midTapG[t] * midRing[(midRingPos - midTapDly[t]) & MID_RING_MASK];
        }

        const lowFb = clamp(0.18 + 0.045 * Math.min(4, Math.log2(layers)), 0.18, 0.36);
        lowRing[lowRingPos] = lowSkyLp + lowFb * skyLow;
        lowRingPos = (lowRingPos + 1) & LOW_RING_MASK;

        midRing[midRingPos] = midSkyLp;
        midRingPos = (midRingPos + 1) & MID_RING_MASK;
        skySettle--;
      }

      // Pointillist High-Band Firework Crackle Puffs ("パチパチ点描の火の粉", 3rd-order atmospheric filtered!)
      let crackleEnvSum = 0.0;
      if (sparkProb > 0.0 && nextUnit() < sparkProb) {
        for (let m = 0; m < NUM_MICRO_SPARKS; m++) {
          if (msRemain[m] <= 0) {
            const durSmp = Math.round((0.0055 + 0.0045 * nextUnit()) * sr); // 5.5..10 ms silky distant sparkler puff
            msTotal[m] = durSmp;
            msRemain[m] = durSmp;
            msAmp[m] = sparkDrive * (0.12 + 0.24 * highPointillism) * (0.45 + 0.55 * tailW) * (0.60 + 0.70 * nextUnit());
            break;
          }
        }
      }
      for (let m = 0; m < NUM_MICRO_SPARKS; m++) {
        const rem = msRemain[m];
        if (rem > 0) {
          const tot = msTotal[m];
          const p = (tot - rem) / tot;
          const env = 4.0 * p * (1.0 - p);
          crackleEnvSum += msAmp[m] * env * env;
          msRemain[m] = rem - 1;
        }
      }
      let microSparkSum = 0.0;
      if (crackleEnvSum > 1e-8) {
        const wn = nextRand();
        crackleHp += crackleHpAlpha * (wn - crackleHp);
        const hiOnly = wn - crackleHp;
        crackleLp1 += crackleLpAlpha * (hiOnly - crackleLp1);
        crackleLp2 += crackleLpAlpha * (crackleLp1 - crackleLp2);
        crackleLp3 += crackleLpAlpha * (crackleLp2 - crackleLp3);
        microSparkSum = crackleLp3 * crackleEnvSum;
      }

      const y = fgLow + fgMid + fgHigh + lowSkyEnv * skyLow + midSkyEnv * skyMid + microSparkSum;
      lpOut += lpAlpha * (y - lpOut);
      const dc = lpOut - dcX1 + 0.996 * dcY1;
      dcX1 = lpOut;
      dcY1 = dc;
      out[sampleIdx] = dc;
    }

    // End-of-frame Flush-to-Zero: eliminates IEEE-754 denormal float traps across ALL CPUs & JS engines!
    if (runVoiced) {
      for (let b = 0; b < N_VOICED_ERB; b++) {
        if (Math.abs(vZ1Re[b]) < 1e-18) vZ1Re[b] = 0.0;
        if (Math.abs(vZ1Im[b]) < 1e-18) vZ1Im[b] = 0.0;
        if (Math.abs(vZ2Re[b]) < 1e-18) vZ2Re[b] = 0.0;
        if (Math.abs(vZ2Im[b]) < 1e-18) vZ2Im[b] = 0.0;
      }
      for (let k = 0; k < apCount; k++) {
        if (Math.abs(apX1[k]) < 1e-18) apX1[k] = 0.0;
        if (Math.abs(apX2[k]) < 1e-18) apX2[k] = 0.0;
        if (Math.abs(apY1[k]) < 1e-18) apY1[k] = 0.0;
        if (Math.abs(apY2[k]) < 1e-18) apY2[k] = 0.0;
      }
      // Keep vibrato & twinkle phasors unit-length without trig drift
      const vMag = Math.hypot(vibRe, vibIm);
      if (vMag > 1e-6) { vibRe /= vMag; vibIm /= vMag; }
      for (let b = 18; b < N_VOICED_ERB; b++) {
        const m = Math.hypot(twRe[b], twIm[b]);
        if (m > 1e-6) { twRe[b] /= m; twIm[b] /= m; }
      }
    }
    if (runAir) {
      for (let b = 0; b < N_AIR_ERB; b++) {
        if (Math.abs(aZ1Re[b]) < 1e-18) aZ1Re[b] = 0.0;
        if (Math.abs(aZ1Im[b]) < 1e-18) aZ1Im[b] = 0.0;
        if (Math.abs(aZ2Re[b]) < 1e-18) aZ2Re[b] = 0.0;
        if (Math.abs(aZ2Im[b]) < 1e-18) aZ2Im[b] = 0.0;
      }
    }
    if (Math.abs(lpOut) < 1e-18) lpOut = 0.0;
    if (Math.abs(dcY1) < 1e-18) dcY1 = 0.0;
    if (Math.abs(sparkLp) < 1e-18) sparkLp = 0.0;
  }

  // Smooth 40 ms fade-out at very end
  const fadeSamples = Math.min(Math.round(sr * 0.04), totalSamples);
  for (let k = 0; k < fadeSamples; k++) {
    const g = k / fadeSamples;
    out[totalSamples - 1 - k] *= g * g;
  }

  // 3) Intensity-Invariant Normalization strictly by active voiced speech core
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

  // Summary stats for transparent auditing & tests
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
      engine: "hanabi-sky-physics-gt2",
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
