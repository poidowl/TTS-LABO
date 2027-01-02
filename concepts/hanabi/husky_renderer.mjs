/**
 * concepts/hanabi/husky_renderer.mjs
 *
 * Hanabi Husky Voice Renderer & Baker (V2 — Clear × Husky Unity / 声の一体感)
 * Zero-dependency Pure JS, 48 kHz, standalone KOE1 v1 (52 B/frame).
 *
 * Physical basis calibrated against real husky conversational speech:
 *   1. Single-Tract Harmonic-Noise Fusion (声の一体感 / Bregman Common-Fate):
 *      Instead of layering detached broadband mud (<700 Hz) in a separate noise bus,
 *      voiced husky rasp is injected DIRECTLY into the 28-band Gammatone vocal tract
 *      (`vBank`) as glottal-cycle-locked turbulence (`gLock = sin^3(pi * phi)`),
 *      high-passed above ~620 Hz. Because the clear glottal pulse and the silky rasp
 *      share the EXACT same F1/F2/F3 formants and glottal-cycle envelope, the ear
 *      fuses them into ONE crystal-clear yet intimately husky voice.
 *   2. Real Core-vs-Edge Clarity Dynamics (+7 dB Measured Real Law):
 *      Real samples are crystal-clear in the vowel core & high register (Air/V ~ -28 dB)
 *      and bloom +6 to +7.5 dB huskier at phrase edges, transitions, and low chest
 *      intimacy (Air/V ~ -18..-21 dB). V2 preserves crisp 1.8-4.0 kHz clarity in the
 *      core while letting glottal-locked huskiness bloom organically on edges & low F0.
 *   3. Calibrated Unvoiced/Upper Air Bus (Astra AIR_UNITS):
 *      The 12-band Gammatone air bank is RMS-normalized per band, with low-frequency
 *      (<700 Hz) voiced mud ducked during vowels so consonants and airy breath remain
 *      effortlessly clear without clouding the voice.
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
import { bake as bakeSummit } from "../astra/summit-bake/bake.mjs";

export const HUSKY_SR = 48000;

export const HUSKY_PRESETS = Object.freeze({
  unity_velvet: Object.freeze({
    id: "unity_velvet",
    label: "V2 Unity Velvet ★ (クリア芯 × 一体カスレ黄金比)",
    coreRasp: 0.16,          // subtle glottal-locked rasp in vowel core (keeps clarity!)
    edgeRaspBoost: 0.44,     // +bloom at onsets/offsets/low-chest (real +7dB law!)
    airGainScale: 0.85,      // clean calibrated 12-band air (unvoiced + upper breath)
    voicedLowAirDuck: 0.22,  // duck <750Hz detached noise during vowels (eliminates mud!)
    glottalModPow: 3.0,      // sharp glottal-cycle lock (common-fate fusion!)
    shimmerDepth: 0.085,     // organic vocal-fold amplitude grain (clean, not muddy)
    jitterDepth: 0.0040,     // natural micro-jitter
    chestWarmthDb: 1.5,      // warm H1/low-chest body
    clarityFocusDb: 1.4,     // crystal clarity focus around 2.2-3.8 kHz F2/F3
    airAbsorbHz: 10200,      // open, silky high end (no muffled blanket!)
    roomWet: 0.05,
  }),
  unity_clear: Object.freeze({
    id: "unity_clear",
    label: "V2 Unity Clear (透明感重視・輪郭くっきりハスキー)",
    coreRasp: 0.10,
    edgeRaspBoost: 0.34,
    airGainScale: 0.72,
    voicedLowAirDuck: 0.15,
    glottalModPow: 3.2,
    shimmerDepth: 0.065,
    jitterDepth: 0.0032,
    chestWarmthDb: 1.2,
    clarityFocusDb: 2.0,
    airAbsorbHz: 10800,
    roomWet: 0.05,
  }),
  unity_intimate: Object.freeze({
    id: "unity_intimate",
    label: "V2 Unity Intimate (深い一体カスレ × クリア芯)",
    coreRasp: 0.24,
    edgeRaspBoost: 0.58,
    airGainScale: 1.02,
    voicedLowAirDuck: 0.28,
    glottalModPow: 2.8,
    shimmerDepth: 0.115,
    jitterDepth: 0.0052,
    chestWarmthDb: 2.0,
    clarityFocusDb: 1.0,
    airAbsorbHz: 9600,
    roomWet: 0.05,
  }),
  // Keep V1 preset aliases for backwards compatibility & A/B comparison
  velvet: Object.freeze({
    id: "velvet",
    label: "V1 Velvet (旧・広帯域カスレ比較用)",
    coreRasp: 0.22,
    edgeRaspBoost: 0.18,
    airGainScale: 1.15,
    voicedLowAirDuck: 0.85,
    glottalModPow: 2.0,
    shimmerDepth: 0.11,
    jitterDepth: 0.0052,
    chestWarmthDb: 1.8,
    clarityFocusDb: -1.2,
    airAbsorbHz: 9000,
    roomWet: 0.07,
  }),
});

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function dbToAmp(db) {
  return db <= -94.5 ? 0.0 : Math.pow(10.0, db / 20.0);
}

function erbHz(f) {
  return 24.7 * (4.37 * (f / 1000.0) + 1.0);
}

/**
 * Builds a 2nd-order complex Gammatone filterbank.
 * When `normalizeNoiseRms` is true, normalizes each band so unit-variance white noise
 * produces unit RMS output (Astra AIR_UNITS exact band-power calibration).
 */
function buildGammatoneBank(hzGrid, sr, bwScale, minBw, normalizeNoiseRms = false) {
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
    const fc = hzGrid[b];
    const bw = Math.max(minBw, erbHz(fc) * bwScale);
    const w = (2.0 * Math.PI * fc) / sr;
    const r = Math.exp((-2.0 * Math.PI * bw) / sr);
    cr[b] = r * Math.cos(w);
    si[b] = r * Math.sin(w);
    const peakGain = (1.0 - r) * (1.0 - r);
    if (normalizeNoiseRms) {
      const r2 = r * r;
      const impEnergy = (1.0 + r2) / Math.pow(Math.max(1e-9, 1.0 - r2), 3);
      norm[b] = 1.0 / Math.sqrt(Math.max(1e-9, 0.5 * impEnergy));
    } else {
      norm[b] = peakGain;
    }
    sign[b] = (b & 1) === 0 ? 1.0 : -1.0;
  }
  return { n, cr, si, norm, sign, z1Re, z1Im, z2Re, z2Im };
}

function buildAllpassStages(sr) {
  const freqs = [310, 520, 810, 1220, 1790, 2540, 3490, 4720];
  const radii = [0.70, 0.72, 0.73, 0.74, 0.72, 0.70, 0.66, 0.62];
  const n = freqs.length;
  const a1 = new Float64Array(n);
  const a2 = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const w = (2.0 * Math.PI * freqs[k]) / sr;
    const r = radii[k];
    a1[k] = -2.0 * r * Math.cos(w);
    a2[k] = r * r;
  }
  return {
    n, a1, a2,
    x1: new Float64Array(n), x2: new Float64Array(n),
    y1: new Float64Array(n), y2: new Float64Array(n),
  };
}

const SPARK_HALF = 6;
const SPARK_RING_SIZE = 16;
const SPARK_RING_MASK = SPARK_RING_SIZE - 1;

function stampSparkIntoRing(ring, basePos, frac, amp) {
  for (let k = -SPARK_HALF; k <= SPARK_HALF; k++) {
    const x = k - frac;
    let s;
    if (Math.abs(x) < 1e-8) {
      s = 1.0;
    } else {
      const px = Math.PI * x;
      s = Math.sin(px) / px;
    }
    const u = (x + SPARK_HALF) / (2.0 * SPARK_HALF);
    if (u >= 0.0 && u <= 1.0) {
      const win = 0.42 - 0.5 * Math.cos(2.0 * Math.PI * u) + 0.08 * Math.cos(4.0 * Math.PI * u);
      const idx = (basePos + SPARK_HALF + k) & SPARK_RING_MASK;
      ring[idx] += amp * s * win;
    }
  }
}

function qDb(db) {
  return clamp(Math.round(((clamp(db, -96, 0) + 96) / 96) * 255), 0, 255);
}

/**
 * Bakes a Solo02 KOE1 score into a Clear×Husky Akina-calibrated KOE1 v1 binary.
 * Preserves crisp vowel clarity in the core while restoring expressive dual-register F0
 * (~5.0 st IQR), organic shimmer, and breathy edge/release air without low-end mud.
 */
export function bakeHusky(srcKoeBytes) {
  const base = bakeSummit(srcKoeBytes, "akina_mc");
  const out = Uint8Array.from(base);
  const parsed = parseKoeBytes(base);
  const { frames } = parsed;
  const nFrames = frames.length;

  const f0s = frames.filter(f => f.f0 > 60).map(f => f.f0).sort((a, b) => a - b);
  const f0Med = f0s.length ? f0s[f0s.length >> 1] : 205.0;

  const vDistEnd = new Int32Array(nFrames).fill(999);
  const vDistStart = new Int32Array(nFrames).fill(999);
  for (let i = 0; i < nFrames; ) {
    if (frames[i].f0 > 60) {
      let j = i;
      while (j < nFrames && frames[j].f0 > 60) j++;
      for (let k = i; k < j; k++) {
        vDistStart[k] = k - i;
        vDistEnd[k] = j - 1 - k;
      }
      i = j;
    } else {
      i++;
    }
  }

  let rng = 0x7f4a7c15 >>> 0;
  const nextRand = () => {
    rng ^= (rng << 13) >>> 0;
    rng ^= rng >>> 17;
    rng ^= (rng << 5) >>> 0;
    return rng / 4294967296.0;
  };

  // Clean, mud-free air restoration:
  // AIR_HZ_GRID: [70, 187, 349, 575, 888, 1325, 1931, 2775, 3948, 5579, 7847, 11000]
  // Keep <400Hz clean (zero fog/mud), focus silky throat breath in 575..3948 Hz,
  // and bloom strongly at phrase onsets/offsets (real +7 dB edge law!).
  const coreAirBoost = [-2.0, -1.0, 2.5, 5.5, 4.5, 4.0, 3.5, 2.2, 1.0, 0.0, -1.5, -2.5];

  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  for (let i = 0; i < nFrames; i++) {
    const fr = frames[i];
    const off = HEADER_BYTES + i * FRAME_BYTES;
    if (fr.f0 > 60) {
      // 1) Expressive dual-register F0 (1/32 Hz KOE1 quantization!)
      const st = 12.0 * Math.log2(fr.f0 / f0Med);
      const newSt = st * 1.40 - 0.50;
      const newF0 = clamp(f0Med * Math.pow(2.0, newSt / 12.0), 142.0, 345.0);
      dv.setUint16(off, Math.round(newF0 * 32.0), true);

      const intimacy = clamp((245.0 - newF0) / 88.0, 0.0, 1.0);
      const endFade = vDistEnd[i] < 10 ? 1.0 - vDistEnd[i] / 10.0 : 0.0;
      const startSoft = vDistStart[i] < 5 ? 1.0 - vDistStart[i] / 5.0 : 0.0;
      const edgeW = Math.max(endFade, 0.75 * startSoft);

      // 2) Organic shimmer (clean core ~0.07-0.12, blooms softly at edges/low chest)
      const shimVal = clamp(0.06 + 0.11 * intimacy + 0.18 * edgeW + 0.08 * nextRand(), 0.04, 0.55);
      out[off + 3] = clamp(Math.round(shimVal * 255), 0, 255);

      // 3) Preserve crystal-clear F1/F2/F3 core; only soften periodic core at phrase releases
      for (let b = 0; b < N_VOICED_ERB; b++) {
        const hz = VOICED_HZ_GRID[b];
        let vDb = fr.voicedDb[b];
        if (vDb > -94.0) {
          if (hz < 360) vDb += 1.4 * intimacy;
          // Keep 1.8-3.8 kHz clear (no muddy cut in core!)
          else if (hz >= 1800 && hz <= 3800) vDb += 0.6 * (1.0 - 0.5 * edgeW);
          if (endFade > 0) vDb -= 4.8 * endFade * endFade;
          if (startSoft > 0) vDb -= 1.8 * startSoft;
        }
        out[off + 4 + b] = qDb(vDb);
      }

      // 4) Silky, edge-blooming air track (clean core, +5.5 dB breathy bloom on edges)
      for (let b = 0; b < N_AIR_ERB; b++) {
        let aDb = fr.airBinDb[b];
        if (aDb > -92.0) {
          const edgeBoost = (b >= 3 && b <= 8) ? 5.5 * edgeW : 0.0;
          const boost = coreAirBoost[b] * (0.55 + 0.45 * intimacy) + edgeBoost;
          aDb = Math.min(aDb + boost, -28.0);
        }
        out[off + 40 + b] = qDb(aDb);
      }
    }
  }
  return out;
}

/**
 * Renders a KOE1 v1 binary through the Hanabi Husky V2 (Clear × Husky Unity) Renderer.
 */
export function renderHusky(koeBytes, presetOrOpts = "unity_velvet") {
  const opts = typeof presetOrOpts === "string"
    ? (HUSKY_PRESETS[presetOrOpts] ?? (() => { throw new Error(`Unknown Husky preset: ${presetOrOpts}`); })())
    : { ...(HUSKY_PRESETS[presetOrOpts?.preset] ?? HUSKY_PRESETS.unity_velvet), ...presetOrOpts };

  const parsed = parseKoeBytes(koeBytes);
  if (!parsed.nFrames || (parsed.byteLength - HEADER_BYTES) % FRAME_BYTES) {
    throw new Error("Expected complete, nonempty KOE1 frames");
  }
  const { frames, hop: srcHop, sr: srcSr } = parsed;
  const nFrames = frames.length;
  const sr = HUSKY_SR;
  const baseHop = Math.round((srcHop * sr) / srcSr);

  const tailFrames = 22;
  const totalFrames = nFrames + tailFrames;
  const totalSamples = totalFrames * baseHop;
  const out = new Float32Array(totalSamples);

  const coreRasp = clamp(Number(opts.coreRasp ?? 0.16), 0.0, 1.0);
  const edgeRaspBoost = clamp(Number(opts.edgeRaspBoost ?? 0.44), 0.0, 1.2);
  const airGainScale = clamp(Number(opts.airGainScale ?? 0.85), 0.1, 3.0);
  const voicedLowAirDuck = clamp(Number(opts.voicedLowAirDuck ?? 0.22), 0.05, 1.0);
  const glottalModPow = clamp(Number(opts.glottalModPow ?? 3.0), 1.0, 5.0);
  const shimmerDepth = clamp(Number(opts.shimmerDepth ?? 0.085), 0.0, 0.35);
  const jitterDepth = clamp(Number(opts.jitterDepth ?? 0.0040), 0.0, 0.02);
  const chestWarmthDb = Number(opts.chestWarmthDb ?? 1.5);
  const clarityFocusDb = Number(opts.clarityFocusDb ?? 1.4);
  const airAbsorbHz = clamp(Number(opts.airAbsorbHz ?? 10200), 4000, 14000);
  const roomWet = clamp(Number(opts.roomWet ?? 0.05), 0.0, 0.30);

  // 28-band Gammatone vocal tract (sharper bwScale=0.72 for crisp vowel clarity!)
  // + 12-band RMS-calibrated air bank
  const vBank = buildGammatoneBank(VOICED_HZ_GRID, sr, 0.72, 46.0, false);
  const aBank = buildGammatoneBank(AIR_HZ_GRID, sr, 1.02, 65.0, true);

  // Exact white-noise RMS calibration for voiced tract bands (for single-tract co-excitation!)
  const vNoiseScale = new Float64Array(N_VOICED_ERB);
  const tractRaspMask = new Float64Array(N_VOICED_ERB);
  for (let b = 0; b < N_VOICED_ERB; b++) {
    const fc = VOICED_HZ_GRID[b];
    const bw = Math.max(46.0, erbHz(fc) * 0.72);
    const r = Math.exp((-2.0 * Math.PI * bw) / sr);
    const r2 = r * r;
    const impEnergy = (1.0 + r2) / Math.pow(Math.max(1e-9, 1.0 - r2), 3);
    const peakGain = (1.0 - r) * (1.0 - r);
    vNoiseScale[b] = (1.0 / Math.sqrt(Math.max(1e-9, 0.5 * impEnergy))) / peakGain;

    // CRITICAL FOR UNITY & CLARITY:
    // Zero rasp below 550 Hz (keeps fundamental & low-chest 100% pure and unmuddied!),
    // silky vocal-fold rasp fused right onto F2/F3 vowel formants (700 Hz .. 4.8 kHz)!
    if (fc < 520) tractRaspMask[b] = 0.0;
    else if (fc < 850) tractRaspMask[b] = (fc - 520) / 330;
    else if (fc <= 4400) tractRaspMask[b] = 1.0;
    else tractRaspMask[b] = clamp(1.0 - (fc - 4400) / 4800, 0.20, 1.0);
  }

  // Per-band air ducking mask during voiced vowels (kills detached <750 Hz mud!)
  const voicedAirBandMask = new Float64Array(N_AIR_ERB);
  for (let b = 0; b < N_AIR_ERB; b++) {
    const fc = AIR_HZ_GRID[b];
    if (fc < 700) voicedAirBandMask[b] = voicedLowAirDuck;
    else if (fc < 1100) voicedAirBandMask[b] = voicedLowAirDuck + (1.0 - voicedLowAirDuck) * ((fc - 700) / 400);
    else voicedAirBandMask[b] = 1.0;
  }

  // Subtle close-mic studio reflection
  const tapLen0 = 337, tapLen1 = 541;
  const tapBuf0 = new Float32Array(tapLen0);
  const tapBuf1 = new Float32Array(tapLen1);
  let tapPos0 = 0, tapPos1 = 0, tapLp0 = 0, tapLp1 = 0;
  const tapLpAlpha = 1.0 - Math.exp((-2.0 * Math.PI * 3600) / sr);

  const ap = buildAllpassStages(sr);
  const sparkRing = new Float64Array(SPARK_RING_SIZE);
  let sparkReadPos = 0;

  let rng = 0x9e3779b9 >>> 0;
  const nextRand = () => {
    rng ^= (rng << 13) >>> 0;
    rng ^= rng >>> 17;
    rng ^= (rng << 5) >>> 0;
    return (rng / 2147483648.0) - 1.0;
  };
  const INV_STD_UNIF = Math.sqrt(3.0);

  // Detect voiced onset/offset edges directly from KOE1 frames (works on ANY KOE1 input!)
  const edgeWeight = new Float32Array(totalFrames);
  for (let i = 0; i < nFrames; ) {
    if (frames[i].f0 > 60) {
      let j = i;
      while (j < nFrames && frames[j].f0 > 60) j++;
      for (let k = i; k < j; k++) {
        const dStart = k - i;
        const dEnd = j - 1 - k;
        const wStart = dStart < 5 ? (1.0 - dStart / 5.0) * 0.75 : 0.0;
        const wEnd = dEnd < 9 ? (1.0 - dEnd / 9.0) : 0.0;
        edgeWeight[k] = Math.max(wStart, wEnd);
      }
      i = j;
    } else {
      i++;
    }
  }

  const outF0 = new Float32Array(totalFrames);
  const outVoiced = new Uint8Array(totalFrames);
  const outIntimacy = new Float32Array(totalFrames);
  const outShimmer = new Float32Array(totalFrames);
  const outVG = new Float32Array(totalFrames * N_VOICED_ERB);
  const outAG = new Float32Array(totalFrames * N_AIR_ERB);

  let lastF0 = 205.0;
  for (let i = 0; i < nFrames; i++) {
    const fr = frames[i];
    const v = fr.f0 > 60 ? 1 : 0;
    if (v) lastF0 = fr.f0;
    outF0[i] = lastF0;
    outVoiced[i] = v;
    const intr = clamp((248.0 - lastF0) / 90.0, 0.0, 1.0);
    outIntimacy[i] = intr;
    outShimmer[i] = clamp(fr.shimmer, 0.02, 0.60);

    const vOff = i * N_VOICED_ERB;
    const aOff = i * N_AIR_ERB;
    const ew = edgeWeight[i];
    if (v) {
      for (let b = 0; b < N_VOICED_ERB; b++) {
        let db = fr.voicedDb[b];
        if (db > -94.5) {
          const hz = VOICED_HZ_GRID[b];
          if (hz < 360) db += chestWarmthDb * (0.4 + 0.6 * intr);
          // Crystal clarity bell centered at 2.8 kHz (strongest in vowel core!)
          if (hz >= 1500 && hz <= 4600) {
            const bell = Math.exp(-0.5 * Math.pow(Math.log2(hz / 2800.0) / 0.55, 2));
            db += clarityFocusDb * bell * (1.0 - 0.35 * ew);
          }
        }
        outVG[vOff + b] = dbToAmp(db);
      }
    }
    for (let b = 0; b < N_AIR_ERB; b++) {
      outAG[aOff + b] = dbToAmp(fr.airBinDb[b]);
    }
  }
  for (let i = nFrames; i < totalFrames; i++) {
    outF0[i] = lastF0;
    outVoiced[i] = 0;
    outIntimacy[i] = 0.5;
    outShimmer[i] = 0.08;
  }

  const smIntr = new Float32Array(totalFrames);
  for (let i = 0; i < totalFrames; i++) {
    let s = 0, c = 0;
    for (let k = Math.max(0, i - 3); k <= Math.min(totalFrames - 1, i + 3); k++) { s += outIntimacy[k]; c++; }
    smIntr[i] = s / c;
  }

  let cycPhase = 0.0;
  let vGate = 0.0;
  const gateAtk = 1.0 - Math.exp(-1.0 / (0.0045 * sr));
  const gateRel = 1.0 - Math.exp(-1.0 / (0.015 * sr));
  let cycJitter = 1.0;
  let cycAmp = 1.0;
  let jitState = 0.0, ampState = 0.0;
  let sparkLp = 0.0;
  const sparkLpAlpha = 1.0 - Math.exp((-2.0 * Math.PI * 9200) / sr);
  let lpOut = 0.0;
  const lpAlpha = 1.0 - Math.exp((-2.0 * Math.PI * airAbsorbHz) / sr);
  let dcX1 = 0.0, dcY1 = 0.0;

  let vibRe = 1.0, vibIm = 0.0;
  const vibCos = Math.cos((2.0 * Math.PI * 4.8) / sr);
  const vibSin = Math.sin((2.0 * Math.PI * 4.8) / sr);

  const VOICED_SCALE = 155.0;
  const AIR_SCALE = 3.6 * airGainScale;

  const { cr: vCr, si: vSi, norm: vNorm, sign: vSign, z1Re: vZ1Re, z1Im: vZ1Im, z2Re: vZ2Re, z2Im: vZ2Im } = vBank;
  const { cr: aCr, si: aSi, norm: aNorm, sign: aSign, z1Re: aZ1Re, z1Im: aZ1Im, z2Re: aZ2Re, z2Im: aZ2Im } = aBank;
  const { n: apN, a1: apA1, a2: apA2, x1: apX1, x2: apX2, y1: apY1, y2: apY2 } = ap;

  for (let fi = 0; fi < totalFrames; fi++) {
    const ni = Math.min(totalFrames - 1, fi + 1);
    const f0A = outF0[fi], f0B = outF0[ni];
    const intrA = smIntr[fi], intrB = smIntr[ni];
    const ewA = edgeWeight[fi], ewB = edgeWeight[ni];
    const shimF = outShimmer[fi];
    const vTarget = outVoiced[fi];
    const vOffA = fi * N_VOICED_ERB, vOffB = ni * N_VOICED_ERB;
    const aOffA = fi * N_AIR_ERB, aOffB = ni * N_AIR_ERB;
    const invHop = 1.0 / baseHop;
    const baseIdx = fi * baseHop;

    for (let s = 0; s < baseHop; s++) {
      const u = s * invHop;
      const f0 = f0A + (f0B - f0A) * u;
      const intr = intrA + (intrB - intrA) * u;
      const ew = ewA + (ewB - ewA) * u;

      const gAlpha = vTarget > vGate ? gateAtk : gateRel;
      vGate += gAlpha * (vTarget - vGate);

      const nvRe = vibRe * vibCos - vibIm * vibSin;
      const nvIm = vibRe * vibSin + vibIm * vibCos;
      vibRe = nvRe; vibIm = nvIm;

      const f0Inst = clamp(f0 * (1.0 + 0.0022 * vibIm) * cycJitter, 65.0, 620.0);
      const phaseInc = f0Inst / sr;
      cycPhase += phaseInc;

      // Tightly phase-locked glottal burst envelope (Bregman common-fate fusion!)
      const sinPh = Math.sin(Math.PI * clamp(cycPhase, 0.0, 1.0));
      const gLock = Math.pow(sinPh, glottalModPow);

      if (cycPhase >= 1.0) {
        cycPhase -= 1.0;
        const frac = clamp(cycPhase / Math.max(1e-7, phaseInc), 0.0, 0.999);
        const effJit = jitterDepth * (0.45 + 0.70 * intr + 0.65 * ew);
        const effShim = shimmerDepth * (0.45 + 0.65 * intr + 0.80 * ew + 0.45 * shimF);
        jitState = 0.35 * jitState + 0.65 * nextRand();
        ampState = 0.30 * ampState + 0.70 * nextRand();
        cycJitter = 1.0 + effJit * jitState;
        cycAmp = clamp(1.0 + effShim * ampState, 0.76, 1.24);

        if (vGate > 1e-4) {
          const launchAmp = vGate * (220.0 / f0Inst) * cycAmp;
          stampSparkIntoRing(sparkRing, sparkReadPos, frac, launchAmp);
        }
      }

      let xSpark = sparkRing[sparkReadPos];
      sparkRing[sparkReadPos] = 0.0;
      sparkReadPos = (sparkReadPos + 1) & SPARK_RING_MASK;

      for (let k = 0; k < apN; k++) {
        const a1 = apA1[k], a2 = apA2[k];
        const y0 = a2 * xSpark + a1 * apX1[k] + apX2[k] - a1 * apY1[k] - a2 * apY2[k];
        apX2[k] = apX1[k]; apX1[k] = xSpark;
        apY2[k] = apY1[k]; apY1[k] = y0;
        xSpark = y0;
      }
      sparkLp += sparkLpAlpha * (xSpark - sparkLp);
      xSpark = sparkLp;

      // SINGLE-TRACT CO-EXCITATION:
      // Glottal-cycle-locked silky rasp rides directly through the SAME 28-band vocal tract!
      // Subtle in the bright core (crystal clarity), blooms organically on edges & low chest!
      const wn = nextRand() * INV_STD_UNIF;
      const raspLevel = coreRasp * (0.55 + 0.75 * intr) + edgeRaspBoost * ew * (0.65 + 0.55 * intr);
      const glottalRasp = wn * vGate * raspLevel * (0.12 + 1.45 * gLock) * 0.014;

      let vSum = 0.0;
      for (let b = 0; b < N_VOICED_ERB; b++) {
        const cr = vCr[b], si = vSi[b];
        const exc = vNorm[b] * (xSpark + glottalRasp * vNoiseScale[b] * tractRaspMask[b]);
        const r1 = cr * vZ1Re[b] - si * vZ1Im[b] + exc;
        const i1 = si * vZ1Re[b] + cr * vZ1Im[b];
        vZ1Re[b] = r1; vZ1Im[b] = i1;
        const r2 = cr * vZ2Re[b] - si * vZ2Im[b] + r1;
        const i2 = si * vZ2Re[b] + cr * vZ2Im[b] + i1;
        vZ2Re[b] = r2; vZ2Im[b] = i2;

        const g = outVG[vOffA + b] + (outVG[vOffB + b] - outVG[vOffA + b]) * u;
        if (g > 1e-7) {
          vSum += vSign[b] * g * r2;
        }
      }

      // 12-band air bank: full clarity on unvoiced consonants; during voiced vowels,
      // low-band (<750 Hz) mud is ducked and upper air is glottal-locked!
      const wnAir = nextRand() * INV_STD_UNIF;
      const airMod = (1.0 - vGate) + vGate * (0.35 + 1.15 * gLock);
      const airDrive = wnAir * airMod;

      let aSum = 0.0;
      for (let b = 0; b < N_AIR_ERB; b++) {
        const cr = aCr[b], si = aSi[b];
        const r1 = cr * aZ1Re[b] - si * aZ1Im[b] + aNorm[b] * airDrive;
        const i1 = si * aZ1Re[b] + cr * aZ1Im[b];
        aZ1Re[b] = r1; aZ1Im[b] = i1;
        const r2 = cr * aZ2Re[b] - si * aZ2Im[b] + r1;
        const i2 = si * aZ2Re[b] + cr * aZ2Im[b] + i1;
        aZ2Re[b] = r2; aZ2Im[b] = i2;

        const g = outAG[aOffA + b] + (outAG[aOffB + b] - outAG[aOffA + b]) * u;
        if (g > 1e-7) {
          const bandDuck = (1.0 - vGate) + vGate * voicedAirBandMask[b];
          aSum += aSign[b] * g * bandDuck * r2;
        }
      }

      const dry = vSum * VOICED_SCALE + aSum * AIR_SCALE;

      let y = dry;
      if (roomWet > 1e-4) {
        const t0 = tapBuf0[tapPos0];
        const t1 = tapBuf1[tapPos1];
        tapLp0 += tapLpAlpha * (t0 - tapLp0);
        tapLp1 += tapLpAlpha * (t1 - tapLp1);
        tapBuf0[tapPos0] = dry + 0.22 * tapLp1;
        tapBuf1[tapPos1] = dry - 0.20 * tapLp0;
        if (++tapPos0 >= tapLen0) tapPos0 = 0;
        if (++tapPos1 >= tapLen1) tapPos1 = 0;
        y = dry + roomWet * 0.5 * (tapLp0 + tapLp1);
      }

      lpOut += lpAlpha * (y - lpOut);
      const dc = lpOut - dcX1 + 0.996 * dcY1;
      dcX1 = lpOut;
      dcY1 = dc;
      out[baseIdx + s] = dc;
    }

    for (let b = 0; b < N_VOICED_ERB; b++) {
      if (Math.abs(vZ1Re[b]) < 1e-24) vZ1Re[b] = 0;
      if (Math.abs(vZ1Im[b]) < 1e-24) vZ1Im[b] = 0;
      if (Math.abs(vZ2Re[b]) < 1e-24) vZ2Re[b] = 0;
      if (Math.abs(vZ2Im[b]) < 1e-24) vZ2Im[b] = 0;
    }
    for (let b = 0; b < N_AIR_ERB; b++) {
      if (Math.abs(aZ1Re[b]) < 1e-24) aZ1Re[b] = 0;
      if (Math.abs(aZ1Im[b]) < 1e-24) aZ1Im[b] = 0;
      if (Math.abs(aZ2Re[b]) < 1e-24) aZ2Re[b] = 0;
      if (Math.abs(aZ2Im[b]) < 1e-24) aZ2Im[b] = 0;
    }
  }

  let sq = 0.0, cnt = 0;
  for (let i = 0; i < totalSamples; i++) {
    const v = out[i];
    if (Math.abs(v) > 1e-4) { sq += v * v; cnt++; }
  }
  const rms = Math.sqrt(sq / Math.max(1, cnt));
  let gain = rms > 1e-7 ? 0.148 / rms : 1.0;
  let pk = 0.0;
  for (let i = 0; i < totalSamples; i++) {
    const a = Math.abs(out[i] * gain);
    if (a > pk) pk = a;
  }
  if (pk > 0.85) gain *= 0.85 / pk;
  for (let i = 0; i < totalSamples; i++) out[i] *= gain;

  return { samples: out, sr, sampleRate: sr };
}
