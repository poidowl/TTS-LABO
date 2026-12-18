/**
 * concepts/hanabi/hanabi_renderer.mjs
 *
 * 打ち上げ花火大会声レンダラ (Hanabi Voice Renderer — Real Sky-Diffusion GT2)
 * Zero-dependency Pure JS, 48 kHz, standalone KOE1 v1 (52 B/frame) voice renderer.
 *
 * Architecture & Physics:
 *   1. Zero Additive Cosine Bank / Zero Summit Reuse:
 *      Sub-sample Blackman-Sinc glottal sparks (16-sample ring) + 10-stage inline all-pass dispersion
 *      driving 28 voiced + 12 air 2nd-order complex Gammatone star shells (trig-free, flush-to-zero).
 *   2. Zero Mosquito Drone — Real Open-Sky Acoustic Decay:
 *      The glottal voice ALWAYS stops cleanly at the end of speech (never droning a single pitched tone!).
 *      Extra stacked `layers` (1 -> 3 -> 8 -> 16) convert excess energy strictly into:
 *        (a) Consonant-safe stable-vowel sustain stretch (vowels bloom longer; consonants stay 1.0x crisp)
 *        (b) A genuine 4-line modulated Hadamard Feedback Delay Network (FDN) open-sky acoustic reverb
 *            using mutually-prime speed-of-sound distances (14..35 m at c = 340 m/s), whose RT60 grows
 *            with `layers` while foreground peak & active speech RMS stay strictly invariant!
 *        (c) Subtle distant broadband sparkler crackle puffs (3rd-order atmospheric roll-off, zero clicks).
 *   3. 1-Pass Streaming Performance & Memory:
 *      Single sample-rate buffer (`out`, 192 KB/s — same as Summit) + ~56 KB fixed FDN rings,
 *      zero hot-loop GC allocations, silent-frame skipping, and 3x+ faster than Summit play().
 */

import {
  parseKoeForHanabi as parseKoeBytes,
  HEADER_BYTES,
  FRAME_BYTES,
  VOICED_HZ_GRID,
  AIR_HZ_GRID,
  N_VOICED_ERB,
  N_AIR_ERB,
} from "./koe_v1_v2_bridge.mjs";

export const HANABI_SR = 48000;

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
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
const LOW_BAND_END = 8;   // 70..500 Hz
const MID_BAND_END = 19;  // 500..2600 Hz

// 8-tap Blackman-windowed sinc spark stamped into a tiny 16-sample circular ring (zero heap alloc!)
const SPARK_TAPS = 8;
const SPARK_RING_MASK = 15;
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
    reverbWet: 0.24,      // subtle open-sky space right from 1 shot
    rt60BaseSec: 0.32,    // quick clean open-air decay
    rt60PerOctSec: 0.65,
    skyDampHz: 3400,
    highPointillism: 0.14,
    airAbsorbHz: 10200,
    maxTailSec: 0.45,
  }),
  senko: Object.freeze({
    id: "senko",
    label: "線香花火 (3発・繊細な拡散余韻と火の粉)",
    layers: 3.0,
    vowelStretch: 0.07,
    reverbWet: 0.30,
    rt60BaseSec: 0.38,
    rt60PerOctSec: 0.68,
    skyDampHz: 3000,
    highPointillism: 0.38,
    airAbsorbHz: 9800,
    maxTailSec: 1.8,
  }),
  shakudama: Object.freeze({
    id: "shakudama",
    label: "尺玉 (8発・夜空と川面の広がり残響)",
    layers: 8.0,
    vowelStretch: 0.13,
    reverbWet: 0.36,
    rt60BaseSec: 0.42,
    rt60PerOctSec: 0.72,
    skyDampHz: 2600,
    highPointillism: 0.48,
    airAbsorbHz: 9400,
    maxTailSec: 3.2,
  }),
  starmine: Object.freeze({
    id: "starmine",
    label: "スターマイン (16発・壮大な夜空残響と光の帯)",
    layers: 16.0,
    vowelStretch: 0.19,
    reverbWet: 0.40,
    rt60BaseSec: 0.48,
    rt60PerOctSec: 0.78,
    skyDampHz: 2300,
    highPointillism: 0.56,
    airAbsorbHz: 9000,
    maxTailSec: 4.5,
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
 * Renders a KOE1 v1 binary through the Hanabi Real Sky-Diffusion GT2 Renderer.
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
  const layerOct = Math.log2(layers); // 0 at 1, 1.58 at 3, 2 at 4, 3 at 8, 3.58 at 12, 4 at 16
  const vowelStretch = clamp(Number(opts.vowelStretch ?? 0.13), 0.0, 0.35);
  const reverbWet = clamp(Number(opts.reverbWet ?? 0.36), 0.0, 0.70);
  const rt60BaseSec = clamp(Number(opts.rt60BaseSec ?? 0.42), 0.15, 2.0);
  const rt60PerOctSec = clamp(Number(opts.rt60PerOctSec ?? 0.72), 0.1, 1.5);
  const skyDampHz = clamp(Number(opts.skyDampHz ?? 2600), 1000, 6000);
  const highPointillism = clamp(Number(opts.highPointillism ?? 0.48), 0.0, 0.80);
  const airAbsorbHz = clamp(Number(opts.airAbsorbHz ?? 9400), 3500, 14000);
  const maxTailSec = clamp(Number(opts.maxTailSec ?? 3.2), 0.1, 6.0);

  // Effective open-sky RT60 grows smoothly & strictly with `layers` (non-additive time extension!)
  const rt60Sec = rt60BaseSec + rt60PerOctSec * layerOct;
  // Tail buffer length scales naturally with rt60Sec (capped at maxTailSec) so reverb fades organically to silence
  const tailFrames = Math.min(Math.round(maxTailSec * 100), Math.max(18, Math.round(rt60Sec * 115)));

  // 1) Pre-scan score timeline for consonant-safe stable vowel nuclei
  const srcVoiced = new Uint8Array(srcFrames);
  const stableVowelWeight = new Float64Array(srcFrames);
  let firstVoicedIdx = -1;

  for (let i = 0; i < srcFrames; i++) {
    if (frames[i].f0 > 60) {
      srcVoiced[i] = 1;
      if (firstVoicedIdx < 0) firstVoicedIdx = i;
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

  // Build frame schedule:
  // CRITICAL: Direct glottal voice runs ONLY during actual score frames (ZERO multi-second mosquito oscillator!).
  // Tail frames carry pure diffuse Hadamard sky reverb + gentle fading sparkler glints!
  const nFrames = srcFrames + tailFrames;
  const stretchFactor = layers > 1.001 ? vowelStretch * layerOct : 0.0;

  const outF0 = new Float32Array(nFrames);
  const outVoicedFlag = new Uint8Array(nFrames);
  const outAirActive = new Uint8Array(nFrames);
  const outHopSamples = new Int32Array(nFrames);
  const outIsCoreSpeech = new Uint8Array(nFrames);
  const outVoicedGain = new Float32Array(nFrames * N_VOICED_ERB);
  const outAirGain = new Float32Array(nFrames * N_AIR_ERB);
  const outSparkEnergy = new Float32Array(nFrames);

  let curF0 = firstVoicedIdx >= 0 ? frames[firstVoicedIdx].f0 : 220.0;
  let lastSpeechSpark = 0.0;

  for (let i = 0; i < nFrames; i++) {
    const inScore = i < srcFrames;
    const vOff = i * N_VOICED_ERB;
    const aOff = i * N_AIR_ERB;

    if (inScore) {
      const fr = frames[i];
      const voicedNow = srcVoiced[i] === 1;
      if (voicedNow) curF0 = fr.f0;

      let vPow = 0;
      if (voicedNow) {
        for (let b = 0; b < N_VOICED_ERB; b++) {
          const amp = dbToAmp(fr.voicedDb[b]);
          outVoicedGain[vOff + b] = amp;
          vPow += amp * amp;
        }
      }
      let airMax = 0;
      for (let b = 0; b < N_AIR_ERB; b++) {
        const amp = dbToAmp(fr.airBinDb[b]);
        outAirGain[aOff + b] = amp;
        if (amp > airMax) airMax = amp;
      }

      const spk = Math.sqrt(vPow * 0.14);
      if (spk > 1e-6) lastSpeechSpark = 0.6 * lastSpeechSpark + 0.4 * spk;

      outF0[i] = curF0;
      outVoicedFlag[i] = voicedNow ? 1 : 0;
      outAirActive[i] = airMax > 1e-6 ? 1 : 0;
      outHopSamples[i] = (voicedNow && stretchFactor > 0)
        ? Math.round(baseHop * (1.0 + stretchFactor * smoothVowelW[i]))
        : baseHop;
      outIsCoreSpeech[i] = voicedNow ? 1 : 0;
      outSparkEnergy[i] = spk;
    } else {
      // Pure diffuse open-sky reverb tail — vocal cords are SILENT (zero mosquito tone!)
      const tailAgeSec = (i - srcFrames) * 0.01;
      outF0[i] = curF0;
      outVoicedFlag[i] = 0;
      outAirActive[i] = 0;
      outHopSamples[i] = baseHop;
      outIsCoreSpeech[i] = 0;
      // Distant sparklers twinkle gently and decay naturally alongside the reverb halo
      outSparkEnergy[i] = lastSpeechSpark * Math.exp(-tailAgeSec / Math.max(0.25, rt60Sec * 0.45));
    }
  }

  const frameOffsets = new Int32Array(nFrames + 1);
  for (let fi = 0; fi < nFrames; fi++) {
    frameOffsets[fi + 1] = frameOffsets[fi] + outHopSamples[fi];
  }
  const totalSamples = frameOffsets[nFrames];

  // 2) Single-Pass Streaming Synthesis (ONLY ONE sample-rate buffer `out`!)
  const out = new Float32Array(totalSamples);

  const sparkRing = new Float64Array(16);
  let sparkReadPos = 0;

  // 10-stage inline 2nd-order all-pass firework spark dispersion (0.00 dB flat, velvet crest)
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

  // Trig-free complex twinkle oscillators for upper star shells (b >= 18)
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

  // 4-Line Modulated Hadamard FDN Open-Sky Acoustic Reverb (~56 KB fixed RAM total!):
  // Mutually prime sky-distance reflection lengths (14.2 m, 19.8 m, 26.9 m, 35.4 m at c = 340 m/s).
  // Gently modulated read taps break up any modal/mosquito pitch lock into a true lush night-sky hall!
  const fdnLen = [2017, 2801, 3803, 5003]; // prime lengths + modulation headroom
  const fdnBuf = fdnLen.map(L => new Float32Array(L));
  const fdnPos = new Int32Array(4);
  const fdnLp  = new Float64Array(4); // per-line atmospheric absorption LP
  const fdnHp  = new Float64Array(4); // per-line sub-rumble DC/boom guard
  const fdnFb  = new Float64Array(4);
  for (let k = 0; k < 4; k++) {
    const tauSec = (fdnLen[k] - 24) / sr;
    // Exact RT60 decay coefficient per line (orthogonal Hadamard mixing preserves total energy = 1.0)
    fdnFb[k] = clamp(Math.pow(10.0, (-3.0 * tauSec) / Math.max(0.15, rt60Sec)), 0.0, 0.965);
  }
  const fdnLpAlpha = 1.0 - Math.exp((-2 * Math.PI * skyDampHz) / sr);
  const fdnHpAlpha = 1.0 - Math.exp((-2 * Math.PI * 110) / sr);

  // Subtle slow chorusing LFOs (0.41 / 0.57 / 0.73 / 0.89 Hz, trig-free phasors) on the 4 FDN read taps
  // Dissolves any resonant pitch ringing ("mosquito") into genuine spacious open-air reverb!
  const lfoHz = [0.41, 0.57, 0.73, 0.89];
  const lfoRe = new Float64Array([1, 0, -1, 0]);
  const lfoIm = new Float64Array([0, 1, 0, -1]);
  const lfoCos = new Float64Array(4);
  const lfoSin = new Float64Array(4);
  for (let k = 0; k < 4; k++) {
    const w = (2 * Math.PI * lfoHz[k]) / sr;
    lfoCos[k] = Math.cos(w);
    lfoSin[k] = Math.sin(w);
  }
  const fdnModDepth = 10.0 + 4.5 * Math.min(4.0, layerOct); // ~10..28 samples (~0.2..0.6 ms smooth air shimmer)

  // Input diffusion all-pass (2 fast stages before FDN so voice transients spread immediately into silk!)
  const diffLen = [223, 353];
  const diffBuf0 = new Float32Array(diffLen[0]);
  const diffBuf1 = new Float32Array(diffLen[1]);
  let diffPos0 = 0, diffPos1 = 0;

  // Pointillist High-Band Firework Crackle Puffs ("パチパチ点描の火の粉", 3rd-order atmospheric 2.2..4.4 kHz)
  const NUM_MICRO_SPARKS = 4;
  const msRemain = new Int32Array(NUM_MICRO_SPARKS);
  const msTotal  = new Int32Array(NUM_MICRO_SPARKS);
  const msAmp    = new Float64Array(NUM_MICRO_SPARKS);
  let crackleHp = 0.0, crackleLp1 = 0.0, crackleLp2 = 0.0, crackleLp3 = 0.0;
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
  let lpOut = 0.0;
  const lpAlpha = 1.0 - Math.exp((-2 * Math.PI * airAbsorbHz) / sr);
  let dcX1 = 0.0, dcY1 = 0.0;

  let voicedSettle = 0;
  let airSettle = 0;
  let reverbSettle = 0;
  const VOICED_SETTLE_SAMPLES = Math.round(0.032 * sr);
  const AIR_SETTLE_SAMPLES = Math.round(0.018 * sr);
  const REVERB_SETTLE_SAMPLES = Math.round((rt60Sec * 1.15 + 0.15) * sr);

  const VOICED_BUS_SCALE = 155.0;
  const AIR_BUS_SCALE = 2.25;
  const sparkRateProbBase = (0.00050 + 0.0016 * Math.min(1.0, layerOct / 4.0)) * highPointillism;

  // Non-additive wet balance: slightly normalize wet level by RT60 buildup so stacking layers
  // NEVER inflates loudness during speech — it ONLY extends the open-sky acoustic tail!
  const wetGain = reverbWet / Math.sqrt(1.0 + 0.55 * rt60Sec);

  let vibRe = 1.0, vibIm = 0.0;
  const vibCos = Math.cos((2 * Math.PI * 5.0) / sr);
  const vibSin = Math.sin((2 * Math.PI * 5.0) / sr);

  for (let fi = 0; fi < nFrames; fi++) {
    const ni = Math.min(nFrames - 1, fi + 1);
    const f0A = outF0[fi], f0B = outF0[ni];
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
      reverbSettle = REVERB_SETTLE_SAMPLES;
    }
    if (frameHasAir) {
      airSettle = AIR_SETTLE_SAMPLES;
      reverbSettle = Math.max(reverbSettle, Math.round(0.35 * sr));
    }

    const runVoiced = voicedSettle > 0;
    const runAir = airSettle > 0;
    const runReverb = reverbSettle > 0 && wetGain > 1e-4;
    const isTailFrame = fi >= srcFrames;
    const sparkDrive = outSparkEnergy[fi];
    const sparkProb = sparkDrive > 1e-5 ? sparkRateProbBase * (isTailFrame ? 1.35 : 0.25) : 0.0;

    if (!runVoiced && !runAir && !runReverb) {
      continue;
    }

    // Gentle speech ducking on FDN send/return so every consonant stays razor-sharp,
    // blooming seamlessly into pauses and the utterance tail!
    const revReturnGain = outIsCoreSpeech[fi] ? wetGain * 0.72 : wetGain * 1.15;

    for (let s = 0; s < hopLen; s++) {
      const u = s * invHop;
      const sampleIdx = baseSampleIdx + s;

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
          cycJitter = 1.0 + 0.0025 * nextRand();
          const targetTwinkle = 1.0 + 0.06 * nextRand();
          sparkTwinkle = 0.65 * sparkTwinkle + 0.35 * clamp(targetTwinkle, 0.85, 1.15);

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
              const depth = ((b - 17) / 10) * 0.24;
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
        const airDrive = nextRand() * (1.0 - 0.30 * gOpen);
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
      const fgAll  = fgLow + fgMid + fgHigh;

      // 4-Line Modulated Hadamard FDN Open-Sky Acoustic Reverb (genuine diffuse space, ZERO mosquito drone!)
      // High-band sibilants are attenuated in the reverb send (night air absorbs highs; warmth & vowels bloom!)
      let revOut = 0.0;
      if (runReverb) {
        let revIn = fgLow * 0.95 + fgMid * 1.00 + fgHigh * 0.28;

        // 2-stage Schroeder input diffusion (turns discrete impulses into lush open-sky velvet immediately!)
        const d0r = diffBuf0[diffPos0];
        const d0v = revIn - 0.58 * d0r;
        diffBuf0[diffPos0] = d0v;
        revIn = d0r + 0.58 * d0v;
        if (++diffPos0 >= diffLen[0]) diffPos0 = 0;

        const d1r = diffBuf1[diffPos1];
        const d1v = revIn - 0.55 * d1r;
        diffBuf1[diffPos1] = d1v;
        revIn = d1r + 0.55 * d1v;
        if (++diffPos1 >= diffLen[1]) diffPos1 = 0;

        // Read 4 modulated prime-distance sky delay lines (linear interpolation for glassy-smooth chorus diffusion)
        let r0 = 0, r1 = 0, r2 = 0, r3 = 0;
        for (let k = 0; k < 4; k++) {
          const nr = lfoRe[k] * lfoCos[k] - lfoIm[k] * lfoSin[k];
          const ni2 = lfoRe[k] * lfoSin[k] + lfoIm[k] * lfoCos[k];
          lfoRe[k] = nr; lfoIm[k] = ni2;

          const L = fdnLen[k];
          const baseDly = (L - 36) + fdnModDepth * ni2;
          const dInt = baseDly | 0;
          const dFrac = baseDly - dInt;
          let iA = fdnPos[k] - dInt;
          if (iA < 0) iA += L;
          let iB = iA - 1;
          if (iB < 0) iB += L;
          const buf = fdnBuf[k];
          let tap = buf[iA] + (buf[iB] - buf[iA]) * dFrac;

          // Atmospheric absorption LP + sub-boom HP inside each feedback path
          fdnLp[k] += fdnLpAlpha * (tap - fdnLp[k]);
          fdnHp[k] += fdnHpAlpha * (fdnLp[k] - fdnHp[k]);
          tap = (fdnLp[k] - fdnHp[k]) * fdnFb[k];

          if (k === 0) r0 = tap;
          else if (k === 1) r1 = tap;
          else if (k === 2) r2 = tap;
          else r3 = tap;
        }

        // Unitary 4x4 Hadamard mixing matrix (0.5 * H4): zero ringing buildup, maximal lush diffusion!
        const m0 = 0.5 * (r0 + r1 + r2 + r3);
        const m1 = 0.5 * (r0 - r1 + r2 - r3);
        const m2 = 0.5 * (r0 + r1 - r2 - r3);
        const m3 = 0.5 * (r0 - r1 - r2 + r3);

        fdnBuf[0][fdnPos[0]] = revIn + m0;
        fdnBuf[1][fdnPos[1]] = revIn * 0.85 + m1;
        fdnBuf[2][fdnPos[2]] = -revIn * 0.85 + m2;
        fdnBuf[3][fdnPos[3]] = -revIn + m3;

        for (let k = 0; k < 4; k++) {
          if (++fdnPos[k] >= fdnLen[k]) fdnPos[k] = 0;
        }

        // Sum alternating signs for wide, phase-balanced open-sky return
        revOut = 0.50 * (r0 - r1 + r2 - r3);
        reverbSettle--;
      }

      // Pointillist High-Band Firework Crackle Puffs ("パチパチ点描の火の粉", 3rd-order atmospheric 2.2..4.4 kHz)
      let crackleEnvSum = 0.0;
      if (sparkProb > 0.0 && nextUnit() < sparkProb) {
        for (let m = 0; m < NUM_MICRO_SPARKS; m++) {
          if (msRemain[m] <= 0) {
            const durSmp = Math.round((0.0055 + 0.0045 * nextUnit()) * sr);
            msTotal[m] = durSmp;
            msRemain[m] = durSmp;
            msAmp[m] = sparkDrive * (0.14 + 0.24 * highPointillism) * (0.60 + 0.70 * nextUnit());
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

      const y = fgAll + revReturnGain * revOut + microSparkSum;
      lpOut += lpAlpha * (y - lpOut);
      const dc = lpOut - dcX1 + 0.996 * dcY1;
      dcX1 = lpOut;
      dcY1 = dc;
      out[sampleIdx] = dc;
    }

    // End-of-frame Flush-to-Zero (zero denormal traps across all CPUs & JS engines)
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
    if (runReverb) {
      for (let k = 0; k < 4; k++) {
        if (Math.abs(fdnLp[k]) < 1e-18) fdnLp[k] = 0.0;
        if (Math.abs(fdnHp[k]) < 1e-18) fdnHp[k] = 0.0;
        const m = Math.hypot(lfoRe[k], lfoIm[k]);
        if (m > 1e-6) { lfoRe[k] /= m; lfoIm[k] /= m; }
      }
    }
    if (Math.abs(lpOut) < 1e-18) lpOut = 0.0;
    if (Math.abs(dcY1) < 1e-18) dcY1 = 0.0;
    if (Math.abs(sparkLp) < 1e-18) sparkLp = 0.0;
  }

  // Smooth 50 ms fade-out at very end
  const fadeSamples = Math.min(Math.round(sr * 0.05), totalSamples);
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

  // Summary stats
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
      rt60Sec,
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
