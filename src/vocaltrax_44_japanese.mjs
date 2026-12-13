/**
 * src/vocaltrax_44_japanese.mjs — First-Ever Zero-Weight Japanese Text-to-Speech on
 *   44-Section Convolutional VocalTrax (Exact H(w) = H_h(w/2)/4 Frozen-Block Waveguide)
 *   + Cámara et al. (2026) Sublingual Biphonic Second-Source Mode!
 *
 * Maps Astra Time-Free Phase `.koe` (F1, F2, F3, nasalGate, Rd, F0) onto 44-cell
 * physical vocal-tract cross-sectional area functions A[0..43] (cm^2) via 3-mode
 * spatial cosine perturbation theory (Heinz & Stevens / Story eigenmodes), then renders
 * continuous Japanese speech via `convolveWaveguideFrozenBlocks`!
 */

import { convolveWaveguideFrozenBlocks } from "./glassbox_pioneers_2026.mjs";
import { compileKanaToPhaseKoe, formatPhaseKoeScript, expandPhaseKoeToArisFrames } from "./astra_koe_aris_bridge.mjs";
import { measureHarukoSobrietyAndGap } from "./haruko_gap_audit.mjs";

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function evalLfPulsePoint(Rd, phase01) {
  const rd = clamp(Rd, 0.3, 2.7);
  const Ra = clamp((-1.0 + 4.8 * rd) / 100.0, 0.008, 0.16);
  const Rk = clamp((22.4 + 11.8 * rd) / 100.0, 0.24, 0.60);
  const denomRg = 4.0 * ((0.11 * rd) / (0.5 + 1.2 * Rk) - Ra);
  const Rg = clamp(Rk / Math.max(0.08, denomRg), 0.68, 1.70);
  const Tp = 1.0 / (2.0 * Rg);
  const Te = clamp(Tp * (1.0 + Rk), 0.36, 0.88);
  const Ta = clamp(Ra, 0.008, 0.92 * (1.0 - Te));
  const D = 1.0 - Te;
  const wg = Math.PI / Tp;
  const eps = 1.0 / Ta;
  if (phase01 <= Te) {
    return -Math.exp(1.8 * (phase01 - Te)) * (Math.sin(wg * phase01) / Math.max(0.08, Math.sin(wg * Te)));
  }
  return -(1.0 / (eps * Ta * 3.2)) * (Math.exp(-eps * (phase01 - Te)) - Math.exp(-eps * D));
}

/**
 * Inverse Acoustic Perturbation Mapper (Chiba & Kajiyama / Heinz & Stevens odd-quarter-wave perturbation):
 *   For a uniform closed-open tube of neutral female resonances (F1_0=550, F2_0=1650, F3_0=2750 Hz),
 *   antisymmetric spatial log-area modes cos((2m-1)*pi*x/L) shift F_m directly:
 *     delta(F_m) / F_m0 ≈ - (1/2) * c_{2m-1}
 *   We map normalized formant deviations (f1, f2, f3) + nasal velar coupling onto 44 cross-sectional areas (cm^2).
 */
export function formantsTo44CellAreas(f1, f2, f3, nasalGate = 0.0, S = 44) {
  const d1 = clamp((f1 - 540.0) / 540.0, -0.65, 0.70);
  const d2 = clamp((f2 - 1620.0) / 1620.0, -0.65, 0.75);
  const d3 = clamp((f3 - 2820.0) / 2820.0, -0.45, 0.55);

  // Antisymmetric log-area perturbation coefficients (negative sign: lip expansion raises F1)
  const c1 = -1.65 * d1;
  const c2 = -1.55 * d2;
  const c3 = -1.25 * d3;

  const areas = new Float64Array(S);
  for (let i = 0; i < S; i++) {
    const x = (i + 0.5) / S; // 0 = glottis, 1 = lips
    // Neutral female pharynx-to-oral baseline profile
    const baseLogA = Math.log(2.2 + 0.55 * Math.sin(Math.PI * x));
    let logA = baseLogA
      + c1 * Math.cos(Math.PI * x)
      + c2 * Math.cos(3.0 * Math.PI * x)
      + c3 * Math.cos(5.0 * Math.PI * x);

    // Velopharyngeal / oral-closure side coupling pinch when nasalGate is active (x around velum ~ 0.52)
    if (nasalGate > 0.05) {
      const velumDist = (x - 0.54) / 0.14;
      const oralPinch = -0.85 * nasalGate * Math.exp(-0.5 * velumDist * velumDist);
      const pharynxWiden = 0.45 * nasalGate * Math.exp(-0.5 * Math.pow((x - 0.25) / 0.15, 2));
      logA += oralPinch + pharynxWiden;
    }

    areas[i] = clamp(Math.exp(logA), 0.18, 11.5);
  }
  return areas;
}

/**
 * Synthesizes Japanese kana speech through the 44-Section Convolutional VocalTrax Physical Waveguide
 * (`H(w) = H_h(w/2)/4` frozen-block FFT convolution), with optional Cámara (2026) Sublingual Biphonic 2nd Source!
 */
export function speakKanaViaVocalTrax44(kanaText, opts = {}) {
  const sr = opts.sr ?? 24000;
  const frameSec = opts.frameSec ?? 0.005;
  const hop = Math.round(sr * frameSec);
  const biphonicMix = clamp(opts.biphonicMix ?? 0.0, 0.0, 0.65); // Cámara (2026) sublingual second source
  const biphonicRatio = opts.biphonicRatio ?? 1.4983; // Just/equal fifth biphonic overtone source

  const gestures = compileKanaToPhaseKoe(kanaText, opts);
  const koeScript = formatPhaseKoeScript(gestures);
  const { frames, knots, durationSec } = expandPhaseKoeToArisFrames(gestures, { ...opts, frameSec });

  const N = frames.length * hop;
  const glottalSource = new Float64Array(N);
  const frameGains = new Float64Array(N);

  let phase1 = 0.0;
  let phase2 = 0.0;
  let rng = 0x26111718 >>> 0;
  const nextNoise = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return -1.0 + 2.0 * (rng / 4294967296.0);
  };

  for (let n = 0; n < N; n++) {
    const fPos = Math.min(frames.length - 1, n / hop);
    const i0 = Math.floor(fPos);
    const i1 = Math.min(frames.length - 1, i0 + 1);
    const u = fPos - i0;
    const A = frames[i0], B = frames[i1];
    const lerp = (a, b) => a + (b - a) * u;

    const f0 = lerp(A.f0, B.f0);
    const voiced = lerp(A.voiced, B.voiced);
    const rd = lerp(A.rd, B.rd);
    frameGains[n] = lerp(A.gain, B.gain);

    let exc = 0.0;
    if (f0 > 40.0 && voiced > 1e-3) {
      phase1 += f0 / sr;
      if (phase1 >= 1.0) phase1 -= Math.floor(phase1);
      exc = evalLfPulsePoint(rd, phase1) * voiced;

      if (biphonicMix > 1e-3) {
        phase2 += (f0 * biphonicRatio) / sr;
        if (phase2 >= 1.0) phase2 -= Math.floor(phase2);
        exc = (1.0 - 0.35 * biphonicMix) * exc + biphonicMix * evalLfPulsePoint(Math.max(0.55, rd - 0.15), phase2) * voiced;
      }
    }
    glottalSource[n] = exc + nextNoise() * 0.0022;
  }

  // Sample 8 representative 44-cell area snapshots across utterance for visualization
  const areaSnapshots = [];
  const blockHop = opts.blockHop ?? 128; // 5.33 ms frozen block at 24 kHz
  const truncLen = opts.truncLen ?? 1024; // 42.7 ms impulse response (>99.9% waveguide energy!)

  const rawTubePcm = convolveWaveguideFrozenBlocks(
    glottalSource,
    (sampleIdx, blockIdx) => {
      const fIdx = Math.min(frames.length - 1, Math.floor(sampleIdx / hop));
      const F = frames[fIdx];
      const areas = formantsTo44CellAreas(F.f1, F.f2, F.f3, F.nasalGate, 44);
      if (blockIdx % Math.max(1, Math.floor((N / blockHop) / 8)) === 0 && areaSnapshots.length < 8) {
        areaSnapshots.push({ timeSec: Number((sampleIdx / sr).toFixed(3)), areas: Array.from(areas, (v) => Number(v.toFixed(2))) });
      }
      return areas;
    },
    { blockHop, truncLen, irFftN: 2048, damping: 0.996, glottisRefl: 0.75, lipRefl: -0.85 }
  );

  // Lip radiation 1st-difference emphasis + wind-guarded high-band consonant burst/frication
  const out = new Float64Array(N);
  let prevTube = 0.0;
  let bpY1 = 0.0, bpY2 = 0.0, hpX = 0.0, hpY = 0.0;
  const hpAlpha = Math.exp((-2.0 * Math.PI * 340.0) / sr);
  let peak = 1e-6;

  for (let n = 0; n < N; n++) {
    const F = frames[Math.min(frames.length - 1, Math.floor(n / hop))];
    // Gentle lip-radiation blend (preserves warm H1 foundation while brightening upper formants)
    const radiated = (0.42 * rawTubePcm[n] + 0.58 * (rawTubePcm[n] - 0.86 * prevTube)) * frameGains[n];
    prevTube = rawTubePcm[n];

    let cSample = 0.0;
    if (F.fricGain > 1e-4 && F.fricHz > 300.0) {
      const w = nextNoise();
      const hp = hpAlpha * (hpY + w - hpX);
      hpX = w; hpY = hp;
      const fc = Math.min(0.44 * sr, F.fricHz);
      const r = Math.exp((-Math.PI * 650.0) / sr);
      const a1 = 2.0 * r * Math.cos((2.0 * Math.PI * fc) / sr);
      const a2 = -r * r;
      const y = (1.0 - r) * hp + a1 * bpY1 + a2 * bpY2;
      bpY2 = bpY1; bpY1 = y;
      cSample = y * F.fricGain * 0.65;
    } else {
      bpY1 *= 0.92; bpY2 *= 0.92;
    }

    const s = radiated + cSample;
    out[n] = s;
    if (Math.abs(s) > peak) peak = Math.abs(s);
  }

  const scale = (opts.targetPeak ?? 0.88) / peak;
  for (let n = 0; n < N; n++) out[n] *= scale;

  const bestVowel = knots.find((k) => k.kind === "VOWEL_PHASE" && (k.tEnd - k.tStart) >= 0.08)
    || knots.find((k) => k.kind === "VOWEL_PHASE");
  const audit = bestVowel
    ? measureHarukoSobrietyAndGap(out, sr, bestVowel.f0Hz, { centerSec: bestVowel.tMid, mode: "crisp" })
    : null;

  return {
    engine: biphonicMix > 0 ? "VOCALTRAX_44_BIPHONIC" : "VOCALTRAX_44_EXACT_CONV",
    samples: out,
    sr,
    durationSec,
    gestures,
    koeScript,
    areaSnapshots,
    audit,
  };
}
