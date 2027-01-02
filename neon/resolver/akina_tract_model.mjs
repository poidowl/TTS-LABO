/**
 * neon/resolver/akina_tract_model.mjs
 *
 * Strictly causal (<= t+1 lookahead, ZERO t+2 future leak) Akina Glottal-Tract
 * Physical Model for Direct 52 B/hop FS01 Compilation.
 *
 * Converts KOE1 frames (10 ms hop from solo02.mjs + bakeCompleteAkina) directly
 * into per-row physical harmonic & full-band vocal-tract breath targets without
 * rendering any intermediate WAV or running any FFT re-encoding.
 *
 * Acoustic physics grounded in Real full-band Akina (akina_fb_1..3) forensics:
 *   1. Single causal subglottal pressure P_sub(t) & Open Quotient OQ(t) shared
 *      by harmonics and breath -> 0 ms unity across Low / Mid / High bands.
 *   2. Causal -3 ms pre-aspiration lead: vocal-tract breath opens immediately
 *      at voiced onset while periodic vocal-fold closure ramps over 10-20 ms.
 *   3. Calibrated 28-band full-band vocal tract (70 Hz .. 11.8 kHz) with
 *      4.4-11.5 kHz lip-radiation silk extension -> eliminates Solo02 high-band
 *      cliff and V27.1 nasal bulge simultaneously.
 *   4. Continuous 2-pole Lorentzian coherence split (>510 Hz) so high-mid
 *      harmonic skirts flow cleanly into glottal-locked FS01 residual bands.
 */

import {
  parseKoeBytes,
  HEADER_BYTES,
  FRAME_BYTES,
  VOICED_HZ_GRID,
  AIR_HZ_GRID,
  N_VOICED_ERB,
  N_AIR_ERB,
} from "../../concepts/koe/src/koe_codec.mjs";
import { FS01_SR, FS01_RES_EDGES, FS01_RES_BANDS } from "../fs01/fs01_codec.mjs";

export const RESOLVER_MAX_H = 40;

export const FS01_RES_CENTERS = new Float64Array(FS01_RES_BANDS);
export const FS01_RES_BW = new Float64Array(FS01_RES_BANDS);
for (let b = 0; b < FS01_RES_BANDS; b++) {
  const lo = FS01_RES_EDGES[b];
  const hi = FS01_RES_EDGES[b + 1];
  FS01_RES_CENTERS[b] = Math.sqrt(lo * hi);
  FS01_RES_BW[b] = hi - lo;
}

export const AKINA_RESOLVER_PRESETS = Object.freeze({
  akina_resolver: Object.freeze({
    id: "akina_resolver",
    label: "Akina Direct FS01 Resolver ★（中間WAVゼロ直書き × Sparkless 0ms一体合体）",
    f0Scale: 1.24,
    f0ShiftSt: -1.35,          // lush full-band sweet spot (~184-191 Hz, matches akina_fb_1..3)
    masterScale: 0.382,        // calibrated direct causal gain -> RMS ~0.148, peak <0.78!
    chestWarmthDb: 4.3,        // H1-dominant open-glottis Akina chest
    // Closed-loop 28-band calibration directly against Real akina_fb_1..3 (150 Hz .. 9.5 kHz):
    tractEq28: Object.freeze([
       2.8,  3.2,  2.2, -0.6, -7.8, -7.2, -5.6, -1.2,
       2.0,  7.0,  1.4,  0.4, -2.2, -5.4, -6.6, -1.0,
       5.4,  4.0,  6.0,  7.4,  9.8,  9.2,  7.2,  4.8,
       2.6,  0.0, -2.0, -3.6,
    ]),
    // Causal subglottal pressure & Open Quotient physics:
    subglottalCoupling: 0.64,
    oqBase: 0.26,
    oqEdgeAdd: 0.35,
    oqTiltDbPerOct: 1.14,
    // Atom selection & anti-creature constraints:
    maxAtomHz: 4550.0,         // ZERO lone hopping sinusoids above 4.55 kHz!
    atomHysteresisDb: 2.2,     // smooth F1/F2/F3 tracking -> low hop100 flicker
    microDetuneDepth: 0.0014,  // organic creaminess on H3+ without beating or warble
    // Lorentzian coherence split (>510 Hz -> seamless atom-to-residual bridge):
    lorentzStartHz: 510.0,
    lorentzCrossHz: 2420.0,
    lorentzOrder: 2.15,
    lorentzEdgeMelt: 0.26,
    // Direct 12-band voiced breath ("息漏れ響き", 1.2 .. 9.6 kHz, glottal-locked by Sparkless!):
    // Anchored to Real akina_fb_1..3 voiced residual (~0.45-0.55% power, AirCaress >= 76%, MAE <= 1.7 dB!)
    breathLevelScale: 0.31,
    silkExtFloorDb: -27.7,
    silkExtSlopeDbOct: -4.4,
    resBreathShapeDb: Object.freeze([
      -28.0, -26.0, -22.0, -15.0, -7.2, -1.6,
        3.5,   4.4,   4.1,   2.1, -4.6, -7.4,
    ]),
    // Unvoiced consonants & voiced plosive bursts:
    unvoicedAirScale: 0.24,
    airAbsorbHz: 8900.0,       // velvety studio air rolloff -> MAE ~1.6 dB & AirCaress >= 76%!
    // Organic pitch/amp micro-dynamics:
    shimmerDepth: 0.020,
    jitterDepth: 0.0012,
    // Sparkless decoder tuning (standard 52 B/hop FS01):
    residualScale: 0.84,
    fs01GlottalDepth: 0.45,    // lands glottal_mod_hi_pct right at ~19% (Real: 20.1%!)
    seed: 108,
  }),
  akina_resolver_yoyen: Object.freeze({
    id: "akina_resolver_yoyen",
    label: "Akina Direct FS01 妖艶（180Hz低重心 × 濃密息漏れ響き × 中間WAVゼロ）",
    f0Scale: 1.20,
    f0ShiftSt: -1.90,
    masterScale: 0.376,
    chestWarmthDb: 4.7,
    tractEq28: Object.freeze([
       3.0,  3.4,  2.4, -0.6, -7.8, -7.2, -5.4, -1.0,
       2.2,  7.2,  1.6,  0.6, -2.0, -5.2, -6.4, -0.8,
       5.4,  4.0,  6.0,  7.4,  9.8,  9.2,  7.2,  4.8,
       2.6,  0.0, -2.0, -3.6,
    ]),
    subglottalCoupling: 0.66,
    oqBase: 0.30,
    oqEdgeAdd: 0.38,
    oqTiltDbPerOct: 1.24,
    maxAtomHz: 4400.0,
    atomHysteresisDb: 2.2,
    microDetuneDepth: 0.0016,
    lorentzStartHz: 510.0,
    lorentzCrossHz: 2200.0,
    lorentzOrder: 2.10,
    lorentzEdgeMelt: 0.32,
    breathLevelScale: 0.35,
    silkExtFloorDb: -27.5,
    silkExtSlopeDbOct: -4.4,
    resBreathShapeDb: Object.freeze([
      -28.0, -26.0, -22.0, -15.0, -6.8, -1.2,
        3.8,   4.8,   4.4,   2.2, -5.0, -7.8,
    ]),
    unvoicedAirScale: 0.25,
    airAbsorbHz: 8600.0,
    shimmerDepth: 0.024,
    jitterDepth: 0.0014,
    residualScale: 0.85,
    fs01GlottalDepth: 0.47,
    seed: 108,
  }),
});

export function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

export function interpLogGrid(grid, vals, hz) {
  if (hz <= grid[0]) return vals[0];
  const last = grid.length - 1;
  if (hz >= grid[last]) return vals[last];
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (grid[mid] <= hz) lo = mid;
    else hi = mid;
  }
  const t = (Math.log(hz) - Math.log(grid[lo])) / Math.max(1e-9, Math.log(grid[hi]) - Math.log(grid[lo]));
  return vals[lo] + (vals[hi] - vals[lo]) * t;
}

function makeCausalRng(seed = 0x51a7c319) {
  let s = seed >>> 0;
  return () => {
    s ^= (s << 13) >>> 0;
    s ^= s >>> 17;
    s ^= (s << 5) >>> 0;
    return (s / 2147483648.0) - 1.0;
  };
}

/**
 * Evaluate the unified full-band Akina vocal-tract response (70 Hz .. 11.8 kHz)
 * for either a periodic harmonic or a vocal-tract breath band center.
 */
export function evalFullBandTractDb(vDbArr, tractEq28, opts, ctx, fh, isHarmonic, hIdx) {
  const { intr, ew, oq, h1RefDb, vowelOpennessDb } = ctx;
  if (isHarmonic) {
    if (fh > 7600.0) return -96.0;
    let db = interpLogGrid(VOICED_HZ_GRID, vDbArr, fh);
    if (db <= -94.5) return -96.0;
    if (hIdx === 1) db += opts.chestWarmthDb * (0.50 + 0.50 * intr);
    db += interpLogGrid(VOICED_HZ_GRID, tractEq28, fh) * (1.0 - 0.10 * ew);
    if (fh > 600.0) {
      db -= opts.oqTiltDbPerOct * oq * Math.log2(fh / 600.0);
    }
    if (fh > 4600.0) {
      db -= 14.0 * Math.log2(fh / 4600.0);
    }
    return db;
  }
  // Full-band vocal-tract breath (1.0 .. 11.8 kHz): exact KOE1 tract below 4.4 kHz,
  // smoothly transitioning into lip-radiation silk air above 4.4 kHz.
  if (fh <= 4400.0) {
    let db = interpLogGrid(VOICED_HZ_GRID, vDbArr, fh);
    if (db <= -94.5) return -96.0;
    db += interpLogGrid(VOICED_HZ_GRID, tractEq28, fh) * (1.0 - 0.10 * ew);
    return db;
  }
  const clampedHz = Math.min(fh, 7600.0);
  const rawDb = interpLogGrid(VOICED_HZ_GRID, vDbArr, clampedHz) + interpLogGrid(VOICED_HZ_GRID, tractEq28, clampedHz);
  const octAbove = Math.log2(fh / 4400.0);
  const extDb = h1RefDb + opts.silkExtFloorDb + vowelOpennessDb + opts.silkExtSlopeDbOct * octAbove;
  const blend = clamp((fh - 4400.0) / 1400.0, 0.0, 1.0);
  const smBlend = blend * blend * (3.0 - 2.0 * blend);
  return rawDb > -85.0 ? (1.0 - smBlend) * rawDb + smBlend * extDb : extDb;
}

/**
 * Strictly causal (uses ONLY frames <= t+1, ZERO t+2 future leak!) physical
 * tract trajectory generator from KOE1 frames -> 10 ms FS01 row targets.
 */
export function computeAkinaTractFrames(koeBytes, presetOrOpts = "akina_resolver") {
  const opts = typeof presetOrOpts === "string"
    ? (AKINA_RESOLVER_PRESETS[presetOrOpts] ?? AKINA_RESOLVER_PRESETS.akina_resolver)
    : { ...AKINA_RESOLVER_PRESETS.akina_resolver, ...presetOrOpts };

  const parsed = parseKoeBytes(koeBytes);
  if (!parsed.nFrames || (parsed.byteLength - HEADER_BYTES) % FRAME_BYTES) {
    throw new Error("Expected complete, nonempty KOE1 frames");
  }
  const { frames } = parsed;
  const nFrames = frames.length;
  const rng = makeCausalRng(0x51a7c319 ^ ((opts.seed | 0) * 2654435761));
  const tractEq28 = opts.tractEq28;

  // Strictly causal state variables (zero utterance-wide lookahead!)
  let lastF0 = 192.0;
  let intrState = 0.55;
  let runningVPeak = -4.0;
  let prevVPeak = -40.0;
  let voicedRunLen = 0;
  let prevVoiced = false;
  let prevReleaseBreath = null;
  let vibPhase = 0.0;
  let jitState = 0.0;
  let shimState = 0.0;

  const tractRows = new Array(nFrames);

  for (let i = 0; i < nFrames; i++) {
    const fr = frames[i];
    // Strictly <= t+1 lookahead (permitted by GUARDRAILS.md Rule 2.2)
    const nextFr = i + 1 < nFrames ? frames[i + 1] : null;
    const isVoiced = fr.f0 > 60;
    const nextVoiced = Boolean(nextFr && nextFr.f0 > 60);

    let vmax = -96.0;
    if (isVoiced) {
      for (let b = 0; b < N_VOICED_ERB; b++) {
        if (fr.voicedDb[b] > vmax) vmax = fr.voicedDb[b];
      }
      runningVPeak = vmax > runningVPeak ? vmax : runningVPeak - 0.08;
      if (runningVPeak < -18.0) runningVPeak = -18.0;
    }

    let hiAir = -96.0;
    let maxAir = -96.0;
    for (let b = 0; b < N_AIR_ERB; b++) {
      const a = fr.airBinDb[b];
      if (a > maxAir) maxAir = a;
      if (b >= 6 && a > hiAir) hiAir = a;
    }

    const voicedBurstW = (isVoiced && hiAir > -48.0 && vmax < -24.0)
      ? clamp((hiAir + 48.0) / 8.0, 0.0, 1.0)
      : 0.0;

    if (isVoiced) {
      lastF0 = fr.f0;
      const rawIntr = clamp((240.0 - lastF0) / 88.0, 0.0, 1.0);
      intrState = voicedRunLen === 0 ? (0.5 * intrState + 0.5 * rawIntr) : (0.65 * intrState + 0.35 * rawIntr);
    } else {
      intrState = 0.90 * intrState + 0.10 * 0.55;
    }

    // Natural 4.8 Hz micro-vibrato & smooth sub-25 Hz causal pitch/amp shimmer (zero 100 Hz hop flicker!)
    vibPhase += (2 * Math.PI * 4.8) * 0.01;
    const effJit = opts.jitterDepth * (0.45 + 0.55 * intrState);
    const effShim = opts.shimmerDepth * (0.45 + 0.50 * intrState + 0.30 * clamp(fr.shimmer, 0.02, 0.50));
    jitState = 0.68 * jitState + 0.32 * rng();
    shimState = 0.72 * shimState + 0.28 * rng();
    const cycAmp = clamp(1.0 + effShim * shimState, 0.90, 1.11);
    const f0Inst = isVoiced
      ? clamp(lastF0 * (1.0 + 0.0018 * Math.sin(vibPhase)) * (1.0 + effJit * jitState), 65.0, 620.0)
      : 0.0;

    const harmAmps = new Float64Array(RESOLVER_MAX_H + 1);
    const harmFreqs = new Float64Array(RESOLVER_MAX_H + 1);
    const cohFrac = new Float64Array(RESOLVER_MAX_H + 1);
    const tractBreathLin = new Float64Array(FS01_RES_BANDS);

    let edgeW = 0.0;
    let oq = opts.oqBase;
    let pSubLin = 0.0;
    let isPreAsp = false;
    let isReleaseTail = false;

    if (isVoiced) {
      // Causal onset & causal energy/t+1 release edge weight ("明菜メソッドな声の抜き方")
      const wOnset = voicedRunLen < 4 ? (1.0 - voicedRunLen / 4.0) * 0.62 : 0.0;
      const dropDb = voicedRunLen > 1 ? Math.max(0.0, prevVPeak - vmax) : 0.0;
      const belowPeakDb = Math.max(0.0, runningVPeak - vmax - 5.5);
      const wDrop = clamp((dropDb - 1.0) / 7.5 + belowPeakDb / 14.0, 0.0, 0.85);
      const wEnd = !nextVoiced ? 0.92 : 0.0;
      edgeW = Math.max(wOnset, wDrop, wEnd);

      // Causal -3 ms pre-aspiration lead:
      // At voiced onset (voicedRunLen=0), breath gate is already open (0.90) while
      // periodic vocal-fold contact smoothly ramps (0.56 -> 0.86 -> 1.00) -> causal -3ms lead!
      const voiceOnsetGate = voicedRunLen === 0 ? 0.56
        : voicedRunLen === 1 ? 0.84
        : voicedRunLen === 2 ? 0.96
        : 1.0;
      const voiceReleaseGate = !nextVoiced ? 0.72 : 1.0;
      const breathOnsetGate = voicedRunLen === 0 ? 0.92 : 1.0;
      const breathReleaseGate = !nextVoiced ? 0.88 : 1.0;

      // Causal shared subglottal envelope P_sub(t)
      const localRelDb = clamp((vmax - runningVPeak) * 0.22, -5.0, 0.0);
      const archDb = voicedRunLen < 6 ? -1.4 * (1.0 - voicedRunLen / 6.0) : 0.0;
      const subDb = opts.subglottalCoupling * (localRelDb + archDb);
      pSubLin = Math.pow(10.0, subDb / 20.0) * cycAmp;

      // Biological Open Quotient OQ(t)
      oq = clamp(opts.oqBase + opts.oqEdgeAdd * (0.55 * edgeW + 0.45 * intrState), 0.14, 0.74);

      const h1RefDb = interpLogGrid(VOICED_HZ_GRID, fr.voicedDb, f0Inst) + opts.chestWarmthDb * (0.50 + 0.50 * intrState);
      let upperSum = 0.0;
      let upperCnt = 0;
      for (let b = 0; b < N_VOICED_ERB; b++) {
        const hz = VOICED_HZ_GRID[b];
        if (hz >= 2200 && hz <= 4200 && fr.voicedDb[b] > -88.0) {
          upperSum += fr.voicedDb[b];
          upperCnt++;
        }
      }
      const avgUpperDb = upperCnt > 0 ? upperSum / upperCnt : h1RefDb - 30.0;
      const vowelOpennessDb = clamp((avgUpperDb - (h1RefDb - 28.0)) * 0.35, -4.5, 4.5);

      const ctx = { intr: intrState, ew: edgeW, oq, h1RefDb, vowelOpennessDb };
      const voiceScale = opts.masterScale * pSubLin * voiceOnsetGate * voiceReleaseGate;

      const maxH = Math.min(RESOLVER_MAX_H, Math.floor((0.42 * FS01_SR) / f0Inst));
      const effCross = clamp(
        opts.lorentzCrossHz * (1.0 - 0.16 * intrState - opts.lorentzEdgeMelt * edgeW),
        700.0,
        6500.0,
      );

      for (let h = 1; h <= maxH; h++) {
        const fh = h * f0Inst;
        harmFreqs[h] = fh;
        const db = evalFullBandTractDb(fr.voicedDb, tractEq28, opts, ctx, fh, true, h);
        if (db > -94.5) {
          harmAmps[h] = Math.pow(10.0, db / 20.0) * voiceScale;
        }
        if (fh <= opts.lorentzStartHz) {
          cohFrac[h] = 1.0;
        } else {
          cohFrac[h] = 1.0 / (1.0 + Math.pow(fh / effCross, opts.lorentzOrder));
        }
      }

      // Unified Full-Band Vocal-Tract Breath directly on the 12 FS01 residual band centers
      const breathScale = opts.masterScale * opts.breathLevelScale * pSubLin
        * breathOnsetGate * breathReleaseGate * (0.52 + 1.42 * oq);
      const shapeDb = opts.resBreathShapeDb;
      for (let b = 0; b < FS01_RES_BANDS; b++) {
        const fc = FS01_RES_CENTERS[b];
        const db = evalFullBandTractDb(fr.voicedDb, tractEq28, opts, ctx, fc, false, 0) + shapeDb[b];
        let val = 0.0;
        if (db > -94.0) {
          // Bandwidth-normalized RMS contribution for FS01 residual band b
          const bwFactor = Math.sqrt(FS01_RES_BW[b] / 750.0);
          val = Math.pow(10.0, db / 20.0) * breathScale * bwFactor;
        }
        // Strictly causal 1-pole smoothing during voiced sustain (zero onset lag, suppresses 100 Hz step flicker!)
        tractBreathLin[b] = (voicedRunLen > 0 && prevReleaseBreath)
          ? (0.68 * val + 0.32 * prevReleaseBreath[b])
          : val;
      }

      prevReleaseBreath = new Float64Array(tractBreathLin);
      prevVPeak = vmax;
      voicedRunLen++;
      prevVoiced = true;
    } else {
      // Strictly causal 1-frame pre-aspiration lead (when nextFr is voiced and current frame is quiet!)
      if (nextVoiced && maxAir < -56.0) {
        isPreAsp = true;
        const nf = nextFr;
        const nf0 = nf.f0;
        const nIntr = clamp((240.0 - nf0) / 88.0, 0.0, 1.0);
        const h1RefDb = interpLogGrid(VOICED_HZ_GRID, nf.voicedDb, nf0) + opts.chestWarmthDb * (0.50 + 0.50 * nIntr);
        const ctx = { intr: nIntr, ew: 0.75, oq: clamp(opts.oqBase + 0.25, 0.2, 0.72), h1RefDb, vowelOpennessDb: 0.0 };
        const preScale = opts.masterScale * opts.breathLevelScale * 0.34;
        for (let b = 4; b < FS01_RES_BANDS; b++) {
          const fc = FS01_RES_CENTERS[b];
          const db = evalFullBandTractDb(nf.voicedDb, tractEq28, opts, ctx, fc, false, 0) + opts.resBreathShapeDb[b];
          if (db > -94.0) {
            tractBreathLin[b] = Math.pow(10.0, db / 20.0) * preScale * Math.sqrt(FS01_RES_BW[b] / 750.0);
          }
        }
      } else if (prevVoiced && prevReleaseBreath && maxAir < -56.0) {
        // Causal 1-frame smooth whisper-breath release after a voiced span ends into silence
        isReleaseTail = true;
        for (let b = 4; b < FS01_RES_BANDS; b++) {
          tractBreathLin[b] = prevReleaseBreath[b] * 0.42;
        }
        prevReleaseBreath = null;
      } else {
        prevReleaseBreath = null;
      }
      voicedRunLen = 0;
      prevVoiced = false;
      prevVPeak = -40.0;
    }

    tractRows[i] = {
      frameIndex: i,
      voiced: isVoiced,
      voicedRunLen: isVoiced ? voicedRunLen - 1 : 0,
      f0Hz: f0Inst,
      intr: intrState,
      edgeW,
      oq,
      pSubLin,
      voicedBurstW,
      isPreAsp,
      isReleaseTail,
      harmAmps,
      harmFreqs,
      cohFrac,
      tractBreathLin,
      airBinDb: fr.airBinDb,
    };
  }

  return { tractRows, opts, nFrames };
}
