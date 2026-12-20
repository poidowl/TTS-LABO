/**
 * src/core_blindspots.mjs — Executable Falsifiers for the 12 Structural LLM Blindspots in TTS (`core` × `cinderella` v0.7)
 *
 * Why LLMs are structurally ill-suited to building TTS on scalar metrics alone:
 *   1. Rib-vs-Fog Blindness (Time-averaged MAE hides harmonic ribs buried in Lorentzian/pink noise)
 *   2. Tokenizer Barcode Vacuum (Discrete token mentality creates ~31% inter-syllable digital vacuum vs ~47% human transitions)
 *   3. Pitch-Blind Millisecond Floors (50 ms consonant floors at 1.55x starve 162 Hz low-baritone vowels below ~6 glottal cycles, while <40 ms affricates/fricatives collapse Conformer 4x subsampling)
 *   4. Post-Hoc EQ Illusion & Vowel Plateau Wobble (Downstream VTL/EQ cannot rewrite upstream vocal-tract kinematics; time-varying post-EQ causes >0.58 dB pharyngeal comb drift)
 *   5. Sample-Level Impulse & 100 Hz Frame-Hop Sparks (1-sample 2nd-difference spikes acc > 0.22 and unlocked frame-boundary noise sparks vanish in 10 ms frame RMS averages)
 *   6. Sub-1.5 kHz Non-Integer Harmonic Spill (Single-F0 integer harmonic models dump quasi-periodic low-band energy into broadband airBinDb 200-1450 Hz -> "mic breath-pop" wind noise)
 *   7. Rayleigh Phase-Speckle L1 Over-Polishing Trap (5-10 ms frame-wise spectrogram L1 hallucinates 3-5 dB chi-square speckle error between ear-identical stochastic breath draws, tricking optimizers into collapsing organic breath into zero-variance plastic floors; requires 60 ms cochlear energy integration)
 *   8. Periodic-Aperiodic Common-Fate Stream Segregation (Long-term power MAE < 0.1 dB is completely blind to >= 25 ms timing slip between glottal core and high-band breath boundaries, splitting one husky voice into a dry buzzer + detached hiss)
 *   9. 2 kHz Basal Envelope Glottal-Open-Phase Lock vs 35-80 Hz Fastl Gargle & Full-Band f^3 Jerk Paradox
 *      (20 ms STFTs blur 40-350 Hz cochlear envelope modulation so 62 Hz throat-phlegm gargle and unmodulated hiss veils pass 25 ms macro-lag checks, while raw 1D d3/d1 jerk penalizes 48 kHz kawaii silk air by 4096x and rewards dead paper tubes!)
 *  10. Strong-H2 2*F0 Double-Pulsed Flutter, 1.55x Syllabic Slurring & 0.00 dB MAE Time-Arrow Reversal
 *      (Fixed 380 Hz fundamental LPFs mistake strong H2 = 2*F0 for H1 on 140-175 Hz voices and pass 2*F0 double-pulsed flutter decoys; long-term spectrum MAE = 0.00 dB is completely blind to 2.5-10.5 Hz consonant-vowel syllabic slurring and 100% time-reversed speech!)
 *  11. Ohm's-Law Phase Blindspot — 0.00 dB STFT-MAE Schroeder Harmonic Phase Dispersion Buzz
 *      (Frame-by-frame STFT magnitude MAE = 0.000 dB is completely blind to quadratic/allpass harmonic phase dispersion across unresolved harmonics 550-2800 Hz, collapsing intra-period glottal impulse crest 4.8 -> 2.5 into a flat hollow buzz!)
 *  12. Speaker Identity Tilt Illusion & 1.35x Mid-Speed Fast-Speech Dead-Zone Cliff
 *      (Raw spectral centroid mistakes +8 dB mic/breathiness tilt for a 1.4 ERB speaker change while pitch-only F0 shifts leave vocal-tract formants stuck in a same-person clone; high-speed step clamps `if (S >= 1.50)` leave `1.35x` fast dialogue in an unguarded consonant/warble valley worse than `1.55x`!)
 *
 * Zero external dependencies. Pure Node.js / browser-compatible ESM.
 */

import { evaluateBlindPhoneticAsr } from "./blind_phoneme_asr.mjs";
import { evaluateMimi01 } from "./mimi_audit.mjs";

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function mean(arr) {
  if (!arr.length) return 0;
  let s = 0;
  for (let i = 0; i < arr.length; i++) s += arr[i];
  return s / arr.length;
}

function std(arr) {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  let s2 = 0;
  for (let i = 0; i < arr.length; i++) {
    const d = arr[i] - m;
    s2 += d * d;
  }
  return Math.sqrt(s2 / arr.length);
}

function pearsonCorr(a, b) {
  const n = Math.min(a.length, b.length);
  if (n < 3) return 0;
  const ma = mean(a.slice(0, n));
  const mb = mean(b.slice(0, n));
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    const xa = a[i] - ma;
    const xb = b[i] - mb;
    num += xa * xb;
    da += xa * xa;
    db += xb * xb;
  }
  return da > 1e-18 && db > 1e-18 ? num / Math.sqrt(da * db) : 0;
}

function dbToLinPower(db) {
  return db <= -160 ? 0 : Math.pow(10, db / 10);
}

function linPowerToDb(p) {
  return p <= 1e-16 ? -160 : 10 * Math.log10(p);
}

export function computeTimeAveragedBandMaeDb(framesA, framesB) {
  if (!framesA.length || !framesB.length) return Infinity;
  const nBands = framesA[0].totalBandDb.length;
  const avgA = new Float64Array(nBands);
  const avgB = new Float64Array(nBands);
  for (let b = 0; b < nBands; b++) {
    let pA = 0;
    let pB = 0;
    for (let t = 0; t < framesA.length; t++) pA += dbToLinPower(framesA[t].totalBandDb[b]);
    for (let t = 0; t < framesB.length; t++) pB += dbToLinPower(framesB[t].totalBandDb[b]);
    avgA[b] = linPowerToDb(pA / framesA.length);
    avgB[b] = linPowerToDb(pB / framesB.length);
  }
  let diffSum = 0;
  for (let b = 0; b < nBands; b++) diffSum += Math.abs(avgA[b] - avgB[b]);
  return Number((diffSum / nBands).toFixed(3));
}

export function auditRibFogAndBreathPop(frames) {
  const voiced = frames.filter((f) => f.voiced);
  if (!voiced.length) {
    return {
      pass: false,
      midRibMarginDb: -99,
      hiBreathStdDb: 0,
      lowResRelH1Db: 0,
      reasons: ["no_voiced_frames"],
    };
  }
  const midMargins = voiced.map((f) => f.midAtomDb - f.midResidualDb);
  const hiBreathSeries = voiced.map((f) => f.hiResidualDb);
  const lowRelH1 = voiced.map((f) => f.lowResidualDb - f.h1Db);

  const midRibMarginDb = Number(mean(midMargins).toFixed(2));
  const hiBreathStdDb = Number(std(hiBreathSeries).toFixed(2));
  const lowResRelH1Db = Number(mean(lowRelH1).toFixed(2));

  const reasons = [];
  if (midRibMarginDb < 3.5) reasons.push("mid_harmonics_buried_in_residual_fog");
  if (hiBreathStdDb < 4.5) reasons.push("static_high_band_breath_pillar");
  if (lowResRelH1Db > -36.0) reasons.push("low_band_mic_breath_pop_spill");

  return {
    pass: reasons.length === 0,
    midRibMarginDb,
    hiBreathStdDb,
    lowResRelH1Db,
    reasons,
  };
}

export function auditBarcodeVacuum(frames) {
  if (!frames.length) {
    return { pass: false, digitalVacuumPct: 100, transitionSharePct: 0, reasons: ["empty_trace"] };
  }
  let vacuumRows = 0;
  let transRows = 0;
  let voicedOrTransRows = 0;
  for (const f of frames) {
    if (f.isDigitalVacuum) vacuumRows++;
    if (f.isTransition) transRows++;
    if (f.voiced || f.isTransition) voicedOrTransRows++;
  }
  const digitalVacuumPct = Number(((100 * vacuumRows) / frames.length).toFixed(1));
  const transitionSharePct = Number(
    ((100 * transRows) / Math.max(1, voicedOrTransRows)).toFixed(1)
  );
  const reasons = [];
  if (digitalVacuumPct > 12.0) reasons.push("choppy_syllable_digital_vacuum_barcode");
  if (transitionSharePct < 24.0) reasons.push("missing_inter_syllable_coarticulation");

  return {
    pass: reasons.length === 0,
    digitalVacuumPct,
    transitionSharePct,
    reasons,
  };
}

export function auditPitchAwareMoraTiming(moras, f0Hz) {
  if (!moras.length || !(f0Hz > 0)) {
    return { pass: false, cvConsonantSharePct: 0, minPostVotCycles: 0, reasons: ["invalid_input"] };
  }
  let cSum = 0;
  let totSum = 0;
  let minPostVotCycles = Infinity;
  const reasons = new Set();

  for (const m of moras) {
    const cMs = m.consonantMs || 0;
    const vMs = m.vowelMs || 0;
    if (!m.devoiced && (cMs > 0 || vMs > 0)) {
      cSum += cMs;
      totSum += cMs + vMs;
    }
    if (cMs > 0 && vMs > 0 && !m.devoiced) {
      const votMs = m.votMs ?? 15;
      const postVotMs = Math.max(0, vMs - votMs);
      const cycles = (postVotMs / 1000) * f0Hz;
      if (cycles < minPostVotCycles) minPostVotCycles = cycles;
      if (!m.nextIsVowelExt && cycles < 6.0) {
        reasons.add("low_f0_vowel_glottal_cycle_starvation");
      }
      if (!m.nextIsVowelExt && cMs / (cMs + vMs) >= 0.50 && f0Hz < 200) {
        reasons.add("fast_speech_consonant_share_bloat");
      }
    }
    if (!m.devoiced) {
      if ((m.kind === "ch" || m.kind === "ts" || m.kind === "s") && cMs < 40) {
        reasons.add("below_40ms_conformer_subsampling_floor");
      }
      if (m.kind === "sh" && m.palatalGlide && cMs < 40) {
        reasons.add("crushed_palatal_cyv_f2_glide");
      }
      if (m.kind === "sh" && !m.palatalGlide && cMs < 30) {
        reasons.add("below_30ms_shi_fricative_floor");
      }
    }
  }

  const hasNonSibilant = moras.some((m) => !["ch", "ts", "sh", "s"].includes(m.kind));
  const cvConsonantSharePct = Number(((100 * cSum) / Math.max(1, totSum)).toFixed(1));
  if (hasNonSibilant && cvConsonantSharePct >= 35.0 && f0Hz < 200) {
    reasons.add("fast_speech_consonant_share_bloat");
  }
  if (!Number.isFinite(minPostVotCycles)) minPostVotCycles = 0;

  return {
    pass: reasons.size === 0,
    cvConsonantSharePct,
    minPostVotCycles: Number(minPostVotCycles.toFixed(2)),
    reasons: [...reasons],
  };
}

export function auditWaveformSparksAndSobriety(samples, sr, plateauBandDbSeries = []) {
  let maxAcc = 0;
  let clickCount = 0;
  for (let i = 2; i < samples.length; i++) {
    const acc = Math.abs(samples[i] - 2 * samples[i - 1] + samples[i - 2]);
    if (acc > maxAcc) maxAcc = acc;
    if (acc > 0.22) clickCount++;
  }

  const hopSamples = Math.max(1, Math.round(sr * 0.01));
  let boundaryJumpSum = 0;
  let interiorJumpSum = 0;
  let bCnt = 0;
  let iCnt = 0;
  for (let i = 3; i < samples.length - 1; i++) {
    const hp = Math.abs(samples[i] - samples[i - 1]);
    const hpPrev = Math.abs(samples[i - 1] - samples[i - 2]);
    const jump = Math.abs(hp - hpPrev);
    if (i % hopSamples === 0) {
      boundaryJumpSum += jump;
      bCnt++;
    } else {
      interiorJumpSum += jump;
      iCnt++;
    }
  }
  const bMean = bCnt ? boundaryJumpSum / bCnt : 0;
  const iMean = iCnt ? interiorJumpSum / iCnt : 1e-12;
  const hop100SparkRatio = Number((bMean / Math.max(iMean, 1e-9)).toFixed(2));

  let plateauDriftDb = 0;
  if (plateauBandDbSeries.length >= 2) {
    plateauDriftDb = Number(std(plateauBandDbSeries).toFixed(3));
  }

  const reasons = [];
  if (clickCount > 0) reasons.push("sample_level_pishi_gashi_click_acc_gt_022");
  if (hop100SparkRatio > 1.65) reasons.push("frame_boundary_100hz_spark_flicker");
  if (plateauDriftDb > 0.58) reasons.push("post_hoc_eq_vowel_plateau_wobble");

  return {
    pass: reasons.length === 0,
    maxAcc: Number(maxAcc.toFixed(3)),
    clickCount,
    hop100SparkRatio,
    plateauDriftDb,
    reasons,
  };
}

export function auditRayleighSpeckleTrap(ref5msBandDb, cand5msBandDb, { blockFrames = 12 } = {}) {
  const n = Math.min(ref5msBandDb.length, cand5msBandDb.length);
  if (n < blockFrames) {
    return {
      pass: false,
      frame5msMaeDb: Infinity,
      cochlear60msMaeDb: Infinity,
      candMicroSpeckleStdDb: 0,
      reasons: ["insufficient_5ms_frames"],
    };
  }
  let frameDiffSum = 0;
  for (let i = 0; i < n; i++) frameDiffSum += Math.abs(ref5msBandDb[i] - cand5msBandDb[i]);
  const frame5msMaeDb = Number((frameDiffSum / n).toFixed(3));

  let blockDiffSum = 0;
  let blockCnt = 0;
  for (let i = 0; i + blockFrames <= n; i += blockFrames) {
    let pRef = 0;
    let pCand = 0;
    for (let k = 0; k < blockFrames; k++) {
      pRef += dbToLinPower(ref5msBandDb[i + k]) / blockFrames;
      pCand += dbToLinPower(cand5msBandDb[i + k]) / blockFrames;
    }
    blockDiffSum += Math.abs(linPowerToDb(pRef) - linPowerToDb(pCand));
    blockCnt++;
  }
  const microResiduals = [];
  for (let t = 1; t < n - 1; t++) {
    microResiduals.push(cand5msBandDb[t] - 0.5 * (cand5msBandDb[t - 1] + cand5msBandDb[t + 1]));
  }
  const cochlear60msMaeDb = Number((blockDiffSum / Math.max(1, blockCnt)).toFixed(3));
  const candMicroSpeckleStdDb = Number(std(microResiduals).toFixed(3));

  const reasons = [];
  if (candMicroSpeckleStdDb < 1.20) {
    reasons.push("l1_overpolished_plastic_breath_collapse");
  }
  if (cochlear60msMaeDb > 1.80) {
    reasons.push("cochlear_60ms_energy_envelope_mismatch");
  }

  return {
    pass: reasons.length === 0,
    frame5msMaeDb,
    cochlear60msMaeDb,
    candMicroSpeckleStdDb,
    reasons,
  };
}

export function auditCommonFateStreamLock(core5msDb, air5msDb, { hopMs = 5 } = {}) {
  const n = Math.min(core5msDb.length, air5msDb.length);
  if (n < 24) {
    return { pass: false, bestLagMs: 0, zeroLagVelCorr: 0, lagProminence: 0, reasons: ["short_stream_trace"] };
  }
  const smooth = (arr) =>
    Array.from({ length: n }, (_, i) => {
      let s = 0;
      let c = 0;
      for (let d = -2; d <= 2; d++) {
        if (i + d >= 0 && i + d < n) {
          s += arr[i + d];
          c++;
        }
      }
      return s / c;
    });
  const sCore = smooth(core5msDb);
  const sAir = smooth(air5msDb);
  const step = Math.max(1, Math.round(20 / hopMs));
  const dCore = [];
  const dAir = [];
  for (let i = 0; i + step < n; i++) {
    dCore.push(Math.abs(sCore[i + step] - sCore[i]));
    dAir.push(Math.abs(sAir[i + step] - sAir[i]));
  }
  const zeroLagVelCorr = pearsonCorr(dCore, dAir);
  const maxLag = Math.min(Math.round(90 / hopMs), Math.floor(dCore.length / 4));
  let bestLag = 0;
  let bestCorr = zeroLagVelCorr;
  for (let lag = -maxLag; lag <= maxLag; lag++) {
    const cs = [];
    const as = [];
    for (let i = maxLag; i < dCore.length - maxLag; i++) {
      cs.push(dCore[i]);
      as.push(dAir[i + lag]);
    }
    const r = pearsonCorr(cs, as);
    if (r > bestCorr + 1e-12) {
      bestCorr = r;
      bestLag = lag;
    }
  }
  const bestLagMs = bestLag * hopMs;
  const lagProminence = Number((bestCorr - zeroLagVelCorr).toFixed(3));
  const reasons = [];
  if (Math.abs(bestLagMs) >= 25 && lagProminence >= 0.10) {
    reasons.push("periodic_aperiodic_common_fate_stream_split");
  }
  return {
    pass: reasons.length === 0,
    bestLagMs,
    zeroLagVelCorr: Number(zeroLagVelCorr.toFixed(3)),
    bestLagCorr: Number(bestCorr.toFixed(3)),
    lagProminence,
    reasons,
  };
}

/**
 * Blindspot 9 (Cinderella Round 3): 2 kHz Cochlear Basal Envelope Modulation Filterbank.
 */
export function auditGlottalModulationLock(h1HalfEnv2k, hiAirEnv2k, { envSr = 2000, airRatio = 0.03 } = {}) {
  const n = Math.min(h1HalfEnv2k.length, hiAirEnv2k.length);
  if (n < 160) {
    return {
      pass: false,
      f0HalfCorr: 0,
      fastlRoughness: 0,
      hop100Spike: 0,
      reasons: ["short_2khz_envelope"],
    };
  }
  const W = 160;
  const mh = mean(hiAirEnv2k.slice(0, W));
  const m1 = mean(h1HalfEnv2k.slice(0, W));
  let bestHalf = -1;
  for (let lag = -6; lag <= 6; lag++) {
    let num = 0;
    let da = 0;
    let db = 0;
    for (let i = 6; i < W - 6; i++) {
      const a = hiAirEnv2k[i] - mh;
      const b = h1HalfEnv2k[i + lag] - m1;
      num += a * b;
      da += a * a;
      db += b * b;
    }
    if (da > 1e-16 && db > 1e-16) bestHalf = Math.max(bestHalf, num / Math.sqrt(da * db));
  }
  let pRough = 0;
  let p100 = 0;
  let pNeigh = 0;
  const baseHi = Math.max(1e-12, mh * mh * W);
  const k100 = Math.round((100 * W) / envSr);
  for (let k = 2; k <= 28; k++) {
    let re = 0;
    let im = 0;
    for (let i = 0; i < W; i++) {
      const ang = (-2 * Math.PI * k * i) / W;
      const v = hiAirEnv2k[i] - mh;
      re += v * Math.cos(ang);
      im += v * Math.sin(ang);
    }
    const p = (re * re + im * im) / W;
    const f = (k * envSr) / W;
    if (f >= 35 && f <= 80) pRough += p / baseHi;
    if (k === k100) p100 = p;
    else if (k >= k100 - 1 && k <= k100 + 3) pNeigh += p / 4;
  }

  const f0HalfCorr = Number(bestHalf.toFixed(3));
  const fastlRoughness = Number(pRough.toFixed(4));
  const hop100Spike = Number((p100 / Math.max(1e-12, pNeigh)).toFixed(2));

  const reasons = [];
  if (fastlRoughness >= 0.065) reasons.push("fastl_roughness_gargle_distortion");
  if (hop100Spike >= 4.5) reasons.push("frame_hop_100hz_modulation_spark");
  if (airRatio >= 0.020 && f0HalfCorr < 0.30) reasons.push("aperiodic_glottal_unlock_veil");

  return {
    pass: reasons.length === 0,
    f0HalfCorr,
    fastlRoughness,
    hop100Spike,
    reasons,
  };
}

/**
 * Blindspot 10 (Cinderella Round 6): 1*F0 vs 2*F0 Subharmonic Quadrature Share,
 * STI-like 2.5-10.5 Hz Syllabic Modulation Intelligibility & 0.00 dB MAE Time-Arrow Lock.
 */
export function auditSubharmonicAndSyllabicLock(
  hiAirEnv2k,
  candSoneEnv100Hz,
  { f0Hz = 162.0, envSr = 2000, airRatio = 0.03, refSoneEnv100Hz = null } = {}
) {
  if (!hiAirEnv2k || hiAirEnv2k.length < 160 || !candSoneEnv100Hz || candSoneEnv100Hz.length < 24) {
    return {
      pass: false,
      subharmonic1F0Share: 0,
      syllabicModDepth: 0,
      macroEnvTimeCorr: 0,
      reasons: ["insufficient_subharmonic_or_syllabic_trace"],
    };
  }
  const W = 160;
  const mh = mean(hiAirEnv2k.slice(0, W));
  let re1 = 0;
  let im1 = 0;
  let re2 = 0;
  let im2 = 0;
  const nyqMod = 0.46 * envSr;
  for (let i = 0; i < W; i++) {
    const vh = hiAirEnv2k[i] - mh;
    const a1 = (-2 * Math.PI * f0Hz * i) / envSr;
    re1 += vh * Math.cos(a1);
    im1 += vh * Math.sin(a1);
    if (2 * f0Hz <= nyqMod) {
      re2 += vh * Math.cos(2 * a1);
      im2 += vh * Math.sin(2 * a1);
    }
  }
  const amp1 = Math.hypot(re1, im1);
  const amp2 = 2 * f0Hz <= nyqMod ? Math.hypot(re2, im2) : 0;
  const subharmonic1F0Share = Number((amp1 / (amp1 + amp2 + 1e-12)).toFixed(3));

  const M = candSoneEnv100Hz.length;
  const dc = mean(candSoneEnv100Hz);
  let modPow = 0;
  for (let freq = 2.5; freq <= 10.5; freq += 0.5) {
    let re = 0;
    let im = 0;
    for (let i = 0; i < M; i++) {
      const ang = -2 * Math.PI * freq * (i / 100);
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (M - 1));
      const v = (candSoneEnv100Hz[i] - dc) * w;
      re += v * Math.cos(ang);
      im += v * Math.sin(ang);
    }
    modPow += (re * re + im * im) / (M * M);
  }
  const syllabicModDepth = Number((Math.sqrt(modPow) / Math.max(1e-9, dc)).toFixed(4));
  const macroEnvTimeCorr =
    refSoneEnv100Hz && refSoneEnv100Hz.length >= 12
      ? Number(pearsonCorr(refSoneEnv100Hz, candSoneEnv100Hz).toFixed(4))
      : 1.0;

  const reasons = [];
  if (airRatio >= 0.012 && subharmonic1F0Share < 0.24) {
    reasons.push("double_pulse_2f0_flutter_veil");
  }
  if (M >= 40 && syllabicModDepth < 0.070) {
    reasons.push("syllabic_modulation_slur_collapse");
  }
  if (refSoneEnv100Hz && refSoneEnv100Hz.length >= 24 && macroEnvTimeCorr < 0.20) {
    reasons.push("temporal_envelope_reversal_or_scramble");
  }

  return {
    pass: reasons.length === 0,
    subharmonic1F0Share,
    syllabicModDepth,
    macroEnvTimeCorr,
    reasons,
  };
}

/**
 * Blindspot 11 (Cinderella Round 7 / H15-v1): Ohm's-Law Phase Blindspot Solver.
 * Catches 0.00 dB STFT-MAE Schroeder / group-delay unresolved-harmonic formant crest dispersion
 * (`harmonic_phase_dispersion_buzz`) while keeping matched-crest stochastic breath phase draws clean.
 */
export function auditHarmonicPhaseDispersion(
  refFormantSamples,
  candFormantSamples,
  { f0ShiftSt = 0.0, spectrumMaeDb = 0.0 } = {}
) {
  if (!refFormantSamples || !candFormantSamples || refFormantSamples.length < 128 || candFormantSamples.length < 128) {
    return {
      pass: false,
      refCrest: 0,
      candCrest: 0,
      crestDelta: 0,
      crestRatio: 1,
      reasons: ["insufficient_formant_phase_samples"],
    };
  }
  const crestOf = (arr) => {
    let pk = 0;
    let sq = 0;
    for (let i = 0; i < arr.length; i++) {
      const a = Math.abs(arr[i]);
      if (a > pk) pk = a;
      sq += a * a;
    }
    const rms = Math.sqrt(sq / arr.length);
    return rms > 1e-12 ? pk / rms : 0;
  };
  const refCrest = Number(crestOf(refFormantSamples).toFixed(4));
  const candCrest = Number(crestOf(candFormantSamples).toFixed(4));
  const crestDelta = Number((candCrest - refCrest).toFixed(4));
  const crestRatio =
    refCrest > 0.2 && candCrest > 0.2
      ? Number(Math.max(refCrest / candCrest, candCrest / refCrest).toFixed(4))
      : 1.0;

  const reasons = [];
  if (f0ShiftSt < 0.80 && spectrumMaeDb < 0.85 && Math.abs(crestDelta) >= 0.65 && crestRatio >= 1.32) {
    reasons.push("harmonic_phase_dispersion_buzz");
  }

  return {
    pass: reasons.length === 0,
    refCrest,
    candCrest,
    crestDelta,
    crestRatio,
    reasons,
  };
}

/**
 * Blindspot 12 (Cinderella Round 7 / H14-v1 & H13-v1):
 * Speaker Identity Quotient (Linear-Tilt-Detrended Core Formant ERB Shift vs Pitch-Only Clone)
 * & Non-Linear Phonetic Elasticity (`1.35x` Mid-Speed Dead-Zone Cliff Guard).
 */
export function auditSpeakerIdentityAndElasticity(
  refErb24Db,
  candErb24Db,
  { f0ShiftSt = 0.0, expectDistinctSpeaker = false, speedCurveSibilantMs = null } = {}
) {
  if (!refErb24Db || !candErb24Db || refErb24Db.length < 24 || candErb24Db.length < 24) {
    return {
      pass: false,
      deltaFormantErb: 0,
      rawCentroidShiftErb: 0,
      estVtlRatio: 1,
      reasons: ["insufficient_erb24_profile"],
    };
  }
  const ERB_PER_BAND = 1.424;

  // Falsified H14-v0 raw centroid shift
  const rawCentroid = (prof) => {
    let mx = -1e9;
    for (let b = 2; b <= 21; b++) if (prof[b] > mx) mx = prof[b];
    let num = 0;
    let den = 1e-12;
    for (let b = 2; b <= 21; b++) {
      const w = Math.pow(10, (prof[b] - mx) / 10);
      num += b * ERB_PER_BAND * w;
      den += w;
    }
    return num / den;
  };
  const rawCentroidShiftErb = Number((rawCentroid(candErb24Db) - rawCentroid(refErb24Db)).toFixed(3));

  // H14-v1 OLS linear-tilt-detrended core formant cross-correlation across b = 2..19
  const B_LO = 2;
  const K = 18;
  const detrend = (prof) => {
    let sx = 0;
    let sy = 0;
    let sxx = 0;
    let sxy = 0;
    for (let i = 0; i < K; i++) {
      const y = prof[B_LO + i];
      sx += i;
      sy += y;
      sxx += i * i;
      sxy += i * y;
    }
    const slope = (K * sxy - sx * sy) / (K * sxx - sx * sx);
    const intercept = (sy - slope * sx) / K;
    return Array.from({ length: K }, (_, i) => prof[B_LO + i] - (intercept + slope * i));
  };
  const rA = detrend(refErb24Db);
  const rB = detrend(candErb24Db);
  const sampleAt = (arr, pos) => {
    const c = clamp(pos, 0, arr.length - 1);
    const i0 = Math.min(arr.length - 1, Math.floor(c));
    const i1 = Math.min(arr.length - 1, i0 + 1);
    const fr = c - i0;
    return arr[i0] * (1 - fr) + arr[i1] * fr;
  };

  let bestShift = 0;
  let bestScore = -2;
  for (let st = -32; st <= 32; st++) {
    const sh = st * 0.10;
    const xs = [];
    const ys = [];
    for (let u = 1.5; u <= K - 2.5; u += 0.25) {
      const uB = u + sh;
      if (uB < 0.25 || uB > K - 1.25) continue;
      xs.push(sampleAt(rA, u));
      ys.push(sampleAt(rB, uB));
    }
    if (xs.length < 16) continue;
    const score = pearsonCorr(xs, ys) - 0.004 * sh * sh;
    if (score > bestScore) {
      bestScore = score;
      bestShift = sh;
    }
  }
  const deltaFormantErb = Number((bestShift * ERB_PER_BAND).toFixed(3));
  const estVtlRatio = Number(Math.pow(2, -deltaFormantErb / 7.8).toFixed(4));

  const reasons = [];
  if (expectDistinctSpeaker) {
    if (f0ShiftSt >= 3.2 && Math.abs(deltaFormantErb) < 0.30) {
      reasons.push("pitch_only_same_tract_clone");
    } else if (Math.abs(deltaFormantErb) < 0.50) {
      reasons.push("insufficient_vocal_tract_speaker_separation");
    }
  } else if (Math.abs(deltaFormantErb) >= 0.60) {
    reasons.push("unintended_vocal_tract_identity_drift");
  }

  if (speedCurveSibilantMs) {
    const { s115 = 45, s135 = 45, s155 = 45 } = speedCurveSibilantMs;
    if (s135 < 40 || s135 < s155 - 4) {
      reasons.push("mid_speed_135x_consonant_dead_zone");
    }
    if (s115 < 40 || s155 < 40) {
      reasons.push("fast_speech_sibilant_sub40ms_crush");
    }
  }

  return {
    pass: reasons.length === 0,
    deltaFormantErb,
    rawCentroidShiftErb,
    estVtlRatio,
    reasons,
  };
}


/**
 * Blindspot 13 (Cinderella Round 8 / H19-v1 & H20-v1):
 * Stevens Acoustic Landmark Anti-"Smooth-Pudding" Guard & Bounded Colloquial Assimilation ("口語訛り / ギブス則").
 * Catches:
 *   1. `consonant_landmark_pudding_collapse`: Over-smoothed low-warble TTS whose 15ms CV spectral-tilt flux collapses < 66% of reference.
 *   2. `geminate_sokuon_voicing_slur`: Unbounded intervocalic voicing (`H20-v0a`) flooding >= 30ms phonemic geminate `っ` closures (< 25 dB drop -> `ちょっと` becomes `ちょど`).
 *   3. `devoiced_vowel_formant_color_loss`: Flat white-hiss high-vowel devoicing (`H20-v0b`) erasing F2/F3 vocal-tract peak prominence (< 6 dB).
 */
export function auditColloquialLandmarksAndPuddingTrap({
  refCvSpectralFluxDb = 7.7,
  candCvSpectralFluxDb = 6.8,
  geminateClosureDropDb = 70.0,
  devoicedFormantProminenceDb = 30.0,
} = {}) {
  const retentionRatio =
    refCvSpectralFluxDb > 0.1 ? Number((candCvSpectralFluxDb / refCvSpectralFluxDb).toFixed(4)) : 1.0;
  const reasons = [];
  if (refCvSpectralFluxDb >= 4.2 && retentionRatio < 0.66 && candCvSpectralFluxDb < 5.4) {
    reasons.push("consonant_landmark_pudding_collapse");
  }
  if (geminateClosureDropDb < 25.0) {
    reasons.push("geminate_sokuon_voicing_slur");
  }
  if (devoicedFormantProminenceDb < 6.0) {
    reasons.push("devoiced_vowel_formant_color_loss");
  }
  return {
    pass: reasons.length === 0,
    refCvSpectralFluxDb,
    candCvSpectralFluxDb,
    retentionRatio,
    geminateClosureDropDb,
    devoicedFormantProminenceDb,
    reasons,
  };
}

/**
 * Blindspot 14 (Cinderella Round 10 / H23-v1):
 * 100% Blind 1D-Waveform Acoustic-Phonetic Intelligibility & Geminate Sokuon Auditor.
 */
export function auditBlindPhoneticIntelligibility({
  pcm,
  sr = 48000,
  expectedText = "",
  minAccuracyPct = 52.0,
  minCochlearVowelSpanDb = 11.0,
} = {}) {
  if (!pcm || !pcm.length || !expectedText) {
    return { pass: false, accuracyPct: 0, cerPct: 100, reasons: ["missing_blind_asr_waveform_or_text"] };
  }
  return evaluateBlindPhoneticAsr(pcm, sr, expectedText, { minAccuracyPct, minCochlearVowelSpanDb });
}

function buildBlackmanLowpassFir(numTaps, cutoffHz, sr) {
  const taps = new Float64Array(numTaps);
  const mid = (numTaps - 1) / 2;
  const fcNorm = cutoffHz / sr;
  let sum = 0;
  for (let n = 0; n < numTaps; n++) {
    const k = n - mid;
    const sinc = Math.abs(k) < 1e-12 ? 2 * fcNorm : Math.sin(2 * Math.PI * fcNorm * k) / (Math.PI * k);
    const w =
      0.42 -
      0.5 * Math.cos((2 * Math.PI * n) / (numTaps - 1)) +
      0.08 * Math.cos((4 * Math.PI * n) / (numTaps - 1));
    taps[n] = sinc * w;
    sum += taps[n];
  }
  if (Math.abs(sum) > 1e-12) {
    for (let n = 0; n < numTaps; n++) taps[n] /= sum;
  }
  return taps;
}

function bandDftMeanPower(frame, sr, fLo, fHi) {
  const n = frame.length;
  const nyq = 0.49 * sr;
  const hi = Math.min(fHi, nyq);
  if (hi <= fLo || n < 16) return 0;
  const df = Math.max(80, sr / n);
  let sumP = 0;
  let cnt = 0;
  for (let f = fLo; f <= hi + 1e-6; f += df) {
    let re = 0;
    let im = 0;
    const wStep = (-2 * Math.PI * f) / sr;
    for (let i = 0; i < n; i++) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
      const v = frame[i] * w;
      const ang = wStep * i;
      re += v * Math.cos(ang);
      im += v * Math.sin(ang);
    }
    sumP += (2 * (re * re + im * im)) / (0.375 * n * n);
    cnt++;
  }
  return cnt > 0 ? sumP / cnt : 0;
}

function bandDftSumPower(frame, sr, fLo, fHi) {
  const n = frame.length;
  const nyq = 0.49 * sr;
  const hi = Math.min(fHi, nyq);
  if (hi <= fLo || n < 16) return 0;
  const df = sr / n;
  let sumP = 0;
  for (let f = fLo; f <= hi + 1e-6; f += df) {
    let re = 0;
    let im = 0;
    const wStep = (-2 * Math.PI * f) / sr;
    for (let i = 0; i < n; i++) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
      const v = frame[i] * w;
      const ang = wStep * i;
      re += v * Math.cos(ang);
      im += v * Math.sin(ang);
    }
    sumP += (2 * (re * re + im * im)) / (0.375 * n * n);
  }
  return sumP;
}

/**
 * Self-Falsified v0 Counterparts for Blindspots 15–18 (`H27-v0`, `H28-v0`, `H29-v0`, `H30-v0a`, `H30-v0b`).
 * Preserved as executable falsifiers so future agents never regress to earless shortcuts.
 */
export const falsifiedEarBlindspotVariants = Object.freeze({
  /**
   * `H27-v0` [SELF-FALSIFIED]: Unfiltered 2:1 stride decimation (`samples[2*i]`).
   * Aliases 13–20 kHz ultrasonic sibilant energy down across 12 kHz Nyquist into 4–11 kHz,
   * hallucinating fake `/s/` alveolar brightness at 24 kHz that vanishes on real halfband broadcast delivery.
   */
  H27_v0_unfilteredStrideDecimate24k(samples48k, sr = 48000) {
    if (!samples48k || sr <= 24000) {
      return { samples24k: Float32Array.from(samples48k || []), sr24k: sr, decimated: false };
    }
    const nOut = Math.floor(samples48k.length / 2);
    const out = new Float32Array(nOut);
    for (let i = 0; i < nOut; i++) out[i] = samples48k[2 * i];
    return { samples24k: out, sr24k: Math.round(sr / 2), decimated: true };
  },

  /**
   * `H28-v0` [SELF-FALSIFIED]: Ungated whole-utterance `|dF0| >= 9.0 st` pitch-jump detector
   * without contiguous bidirectional voicing & steady-energy continuity gating.
   * False-alarms on natural Japanese post-pause phrase pitch resets and consonant-vowel edges.
   */
  H28_v0_ungatedWholeTracePitchJump(samples, sr = 48000) {
    const hop = Math.max(1, Math.round(sr * 0.01));
    const win = Math.max(32, Math.round(sr * 0.025));
    const tauMin = Math.max(2, Math.floor(sr / 620));
    const tauMax = Math.max(tauMin + 2, Math.ceil(sr / 85));
    const f0s = [];
    for (let start = 0; start + win <= samples.length; start += hop) {
      let sq = 0;
      for (let i = 0; i < win; i++) sq += samples[start + i] * samples[start + i];
      if (Math.sqrt(sq / win) < 1e-4) continue;
      let bestTau = tauMin;
      let bestScore = -2;
      for (let tau = tauMin; tau <= tauMax && tau < win - 8; tau++) {
        let num = 0;
        let ea = 0;
        let eb = 0;
        const m = win - tau;
        for (let i = 0; i < m; i++) {
          const a = samples[start + i];
          const b = samples[start + i + tau];
          num += a * b;
          ea += a * a;
          eb += b * b;
        }
        const nccf = ea > 1e-16 && eb > 1e-16 ? num / Math.sqrt(ea * eb) : 0;
        const score = nccf - 0.02 * Math.log2(tau / tauMin);
        if (score > bestScore) {
          bestScore = score;
          bestTau = tau;
        }
      }
      if (bestScore >= 0.45) f0s.push(sr / bestTau);
    }
    let maxJumpSt = 0;
    let jumpCount = 0;
    for (let i = 1; i < f0s.length; i++) {
      const st = Math.abs(12 * Math.log2(f0s[i] / f0s[i - 1]));
      if (st > maxJumpSt) maxJumpSt = st;
      if (st >= 9.0) jumpCount++;
    }
    return {
      pass: jumpCount === 0,
      maxJumpSt: Number(maxJumpSt.toFixed(2)),
      jumpCount,
      reasons: jumpCount > 0 ? ["naive_ungated_pitch_jump_alarm"] : [],
    };
  },

  /**
   * `H29-v0` [SELF-FALSIFIED]: Ungated whole-buffer raw RMS difference `20*log10(rms(normal)/rms(quiet))`.
   * Fooled into reporting >= 6 dB "quietness" when an auto-normalized loud utterance simply has trailing silence.
   */
  H29_v0_ungatedWholeBufferRmsDelta(normalPcm, quietPcm, { expectedMinDropDb = 6.0 } = {}) {
    const rmsDb = (arr) => {
      if (!arr || !arr.length) return -160;
      let s = 0;
      for (let i = 0; i < arr.length; i++) s += arr[i] * arr[i];
      return 10 * Math.log10(Math.max(1e-16, s / arr.length));
    };
    const dropDb = Number((rmsDb(normalPcm) - rmsDb(quietPcm)).toFixed(2));
    return {
      pass: dropDb >= expectedMinDropDb,
      dropDb,
      reasons: dropDb < expectedMinDropDb ? ["per_utterance_autonorm_quiet_erasure"] : [],
    };
  },

  /**
   * `H30-v0a` [SELF-FALSIFIED]: Naive `220–2800 Hz` glottal-band waveform kurtosis `< 2.15` detector.
   * Fails in BOTH directions: false-alarms on Gammatone + room/allpass dispersion (`tsuya_synergy` ~1.98)
   * while missing artificial quadratic Schroeder phase dispersion `pi*h*(h-1)/9` at ~222 Hz (`kurt` ~2.22).
   */
  H30_v0a_rawGlottalKurtosisThreshold(samples, sr = 48000, { minKurtosis = 2.15 } = {}) {
    if (!samples || samples.length < Math.round(sr * 0.08)) {
      return { pass: false, glotKurtMed: 0, reasons: ["insufficient_waveform"] };
    }
    const n = samples.length;
    const zLp = (src, fc) => {
      const f = Math.min(fc, 0.44 * sr);
      const a = clamp((2 * Math.PI * f) / (sr + 2 * Math.PI * f), 0.01, 0.78);
      const y = new Float64Array(n);
      let z = src[0] || 0;
      for (let i = 0; i < n; i++) { z += a * (src[i] - z); y[i] = z; }
      z = y[n - 1] || 0;
      for (let i = n - 1; i >= 0; i--) { z += a * (y[i] - z); y[i] = z; }
      return y;
    };
    const lp2800 = zLp(samples, 2800);
    const lp220 = zLp(samples, 220);
    const win = Math.max(64, Math.round(0.025 * sr));
    const hop = Math.max(16, Math.round(0.010 * sr));
    let peakDb = -160;
    const nF = Math.floor((n - win) / hop) + 1;
    const dbs = new Float64Array(nF);
    for (let f = 0; f < nF; f++) {
      let sq = 0;
      const off = f * hop;
      for (let i = 0; i < win; i++) sq += samples[off + i] * samples[off + i];
      dbs[f] = linPowerToDb(sq / win);
      if (dbs[f] > peakDb) peakDb = dbs[f];
    }
    const kurts = [];
    for (let f = 0; f < nF; f++) {
      if (dbs[f] < peakDb - 20.0) continue;
      const off = f * hop;
      let m2 = 0;
      let m4 = 0;
      for (let i = 0; i < win; i++) {
        const g = lp2800[off + i] - lp220[off + i];
        const g2 = g * g;
        m2 += g2;
        m4 += g2 * g2;
      }
      m2 /= win;
      m4 /= win;
      if (m2 > 1e-16) kurts.push(m4 / (m2 * m2));
    }
    kurts.sort((a, b) => a - b);
    const glotKurtMed = kurts.length ? Number(kurts[kurts.length >> 1].toFixed(3)) : 0;
    const pass = glotKurtMed >= minKurtosis;
    return {
      pass,
      glotKurtMed,
      reasons: pass ? [] : ["naive_glottal_kurtosis_alarm"],
    };
  },

  /**
   * `H30-v0b` [SELF-FALSIFIED]: Ungated voiced-frame `1.15–3.4 kHz` pitch-period coherence `midCohP25 < 0.895`.
   * False-alarms on natural Japanese voiced sibilants/affricates `ず/づ` (`"しずかにすこしずつちかづく。"`)
   * where voiced glottal pulses legitimately co-occur with >3.4 kHz alveolar fricative turbulence.
   */
  H30_v0b_ungatedVoicedMidCoherence(samples, sr = 48000, { minP25 = 0.895 } = {}) {
    if (!samples || samples.length < Math.round(sr * 0.08)) {
      return { pass: false, midCohP25: 0, reasons: ["insufficient_waveform"] };
    }
    const n = samples.length;
    const zLp = (src, fc) => {
      const f = Math.min(fc, 0.44 * sr);
      const a = clamp((2 * Math.PI * f) / (sr + 2 * Math.PI * f), 0.01, 0.78);
      const y = new Float64Array(n);
      let z = src[0] || 0;
      for (let i = 0; i < n; i++) { z += a * (src[i] - z); y[i] = z; }
      z = y[n - 1] || 0;
      for (let i = n - 1; i >= 0; i--) { z += a * (y[i] - z); y[i] = z; }
      return y;
    };
    const lp1150 = zLp(samples, 1150);
    const lp3400 = zLp(samples, 3400);
    const win = Math.max(64, Math.round(0.025 * sr));
    const hop = Math.max(16, Math.round(0.010 * sr));
    const tauMin = Math.max(2, Math.floor(sr / 540));
    const tauMax = Math.min(win >> 1, Math.ceil(sr / 85));
    const mLen = win - tauMax - 2;
    const nF = Math.floor((n - win) / hop) + 1;
    let peakDb = -160;
    const dbs = new Float64Array(nF);
    for (let f = 0; f < nF; f++) {
      let sq = 0;
      const off = f * hop;
      for (let i = 0; i < win; i++) sq += samples[off + i] * samples[off + i];
      dbs[f] = linPowerToDb(sq / win);
      if (dbs[f] > peakDb) peakDb = dbs[f];
    }
    const cohs = [];
    for (let f = 0; f < nF; f++) {
      if (dbs[f] < peakDb - 20.0) continue;
      const off = f * hop;
      let bestSc = -2;
      let bestR = 0;
      let L0 = tauMin;
      for (let tau = tauMin; tau <= tauMax; tau++) {
        let dot = 0;
        let ea = 0;
        let eb = 0;
        for (let i = 0; i < mLen; i += 2) {
          const a = lp1150[off + i];
          const b = lp1150[off + i + tau];
          dot += a * b;
          ea += a * a;
          eb += b * b;
        }
        const r = ea > 1e-16 && eb > 1e-16 ? dot / Math.sqrt(ea * eb) : 0;
        const sc = r - 0.024 * Math.log2(tau / tauMin);
        if (sc > bestSc) {
          bestSc = sc;
          bestR = r;
          L0 = tau;
        }
      }
      if (bestR < 0.80) continue;
      let md = 0;
      let ma = 0;
      let mb = 0;
      const cM = win - L0;
      for (let i = 0; i < cM; i++) {
        const u = lp3400[off + i] - lp1150[off + i];
        const v = lp3400[off + i + L0] - lp1150[off + i + L0];
        md += u * v;
        ma += u * u;
        mb += v * v;
      }
      if (ma > 1e-14 && mb > 1e-14) cohs.push(md / Math.sqrt(ma * mb));
    }
    cohs.sort((a, b) => a - b);
    const midCohP25 = cohs.length ? Number(cohs[Math.floor(cohs.length * 0.25)].toFixed(3)) : 0;
    const pass = midCohP25 >= minP25;
    return {
      pass,
      midCohP25,
      reasons: pass ? [] : ["ungated_sibilant_mid_coherence_alarm"],
    };
  },
});

/**
 * Blindspot 15a (Round 13 / H27-v1):
 * Linear-phase 39-tap Blackman-sinc anti-alias halfband decimation (`48 kHz -> 24 kHz`, `fc = 10.4 kHz`),
 * modeling real 24 kHz broadcast delivery (`12 kHz` Nyquist) without ultrasonic stride aliasing.
 */
export function decimate48kTo24kAir(samples, sr = 48000) {
  if (!samples || !samples.length) {
    return { samples24k: new Float32Array(0), sr24k: 24000, decimated: false };
  }
  if (sr <= 24000) {
    return { samples24k: Float32Array.from(samples), sr24k: sr, decimated: false };
  }
  const numTaps = 39;
  const half = (numTaps - 1) >> 1;
  const cutoffHz = Math.min(10400, 0.218 * sr);
  const taps = buildBlackmanLowpassFir(numTaps, cutoffHz, sr);
  const nIn = samples.length;
  const nOut = Math.floor(nIn / 2);
  const out = new Float32Array(nOut);
  for (let i = 0; i < nOut; i++) {
    const center = 2 * i;
    let acc = 0;
    for (let k = 0; k < numTaps; k++) {
      const idx = center + k - half;
      if (idx >= 0 && idx < nIn) acc += samples[idx] * taps[k];
    }
    out[i] = acc;
  }
  return { samples24k: out, sr24k: Math.round(sr / 2), decimated: true };
}

/**
 * Blindspot 15b (Round 13 / H27-v1):
 * 48 kHz Lab vs 24 kHz On-Air Broadcast Survival Ear.
 * Catches:
 *   1. `sibilant_24k_nyquist_alveolar_collapse`: unvoiced sibilants placed above 11.4–18.5 kHz at 48 kHz
 *      whose 6.5–10.3 kHz surviving alveolar ridge energy collapses at 24 kHz (turning `/s, ts/` into dull `/sh/` or mute).
 *   2. `onair_24k_decimation_click_glitch`: decimation filter overshoot/clicks on the 24 kHz air stream.
 */
export function auditOnAir24kSurvival(samples, sr = 48000) {
  if (!samples || samples.length < Math.round(sr * 0.08)) {
    return {
      pass: false,
      srIn: sr,
      srAir: 24000,
      sibilantFrames48k: 0,
      collapsedAlveolarFrames: 0,
      maxSibilantAirLossDb: 0,
      clickCount24k: 0,
      mimi24kStatus: "REJECT",
      reasons: ["insufficient_waveform_for_24k_air_audit"],
    };
  }
  const air = decimate48kTo24kAir(samples, sr);
  const mimi48 = evaluateMimi01(samples, sr).rules.SOLO;
  const mimi24 = evaluateMimi01(air.samples24k, air.sr24k).rules.SOLO;

  // Physical continuous-time acceleration scale (sr / 48000)^2 so 6-10 kHz sibilants at 24 kHz are not misflagged as clicks
  const dtScale2 = Math.pow(air.sr24k / 48000, 2);
  let maxPhysAcc24k = 0;
  let clickCount24k = 0;
  for (let i = 2; i < air.samples24k.length; i++) {
    const acc = Math.abs(air.samples24k[i] - 2 * air.samples24k[i - 1] + air.samples24k[i - 2]) * dtScale2;
    if (acc > maxPhysAcc24k) maxPhysAcc24k = acc;
    if (acc > 0.25) clickCount24k++;
  }

  let sibilantFrames48k = 0;
  let collapsedAlveolarFrames = 0;
  let maxSibilantAirLossDb = 0;

  if (sr >= 44100) {
    const hop48 = Math.round(sr * 0.01);
    const win48 = Math.round(sr * 0.015);
    const hop24 = Math.round(air.sr24k * 0.01);
    const win24 = Math.round(air.sr24k * 0.015);

    const nFrames = Math.floor((samples.length - win48) / hop48);
    const lowPow48 = new Float64Array(Math.max(0, nFrames));
    const shPow48 = new Float64Array(Math.max(0, nFrames));
    const alvPow48 = new Float64Array(Math.max(0, nFrames));
    const ultPow48 = new Float64Array(Math.max(0, nFrames));
    let peakHiDb = -160;

    for (let f = 0; f < nFrames; f++) {
      const fr48 = samples.subarray(f * hop48, f * hop48 + win48);
      lowPow48[f] = bandDftSumPower(fr48, sr, 120, 1400);
      shPow48[f] = bandDftSumPower(fr48, sr, 3200, 6400);
      alvPow48[f] = bandDftSumPower(fr48, sr, 6500, 10300);
      ultPow48[f] = bandDftSumPower(fr48, sr, 11400, 19000);
      const hiDb = linPowerToDb(shPow48[f] + alvPow48[f] + ultPow48[f]);
      if (hiDb > peakHiDb) peakHiDb = hiDb;
    }

    for (let f = 0; f < nFrames; f++) {
      const off24 = f * hop24;
      if (off24 + win24 > air.samples24k.length) break;
      const pSib48 = shPow48[f] + alvPow48[f] + ultPow48[f];
      const sib48Db = linPowerToDb(pSib48);
      const lowDb = linPowerToDb(lowPow48[f]);
      // Active unvoiced friction: near high-band peak and not dominated by >14 dB of low-band vowel H1/F1
      if (sib48Db >= peakHiDb - 20.0 && sib48Db >= lowDb - 14.0) {
        sibilantFrames48k++;
        const fr24 = air.samples24k.subarray(off24, off24 + win24);
        const pSib24 = bandDftSumPower(fr24, air.sr24k, 3200, 10300);
        const sib24Db = linPowerToDb(pSib24);
        const ultraDb = linPowerToDb(ultPow48[f]);
        const inBandDb = linPowerToDb(shPow48[f] + alvPow48[f]);
        const lossDb = sib48Db - sib24Db;
        if (lossDb > maxSibilantAirLossDb) maxSibilantAirLossDb = lossDb;
        if (ultraDb >= inBandDb + 3.5 && lossDb >= 5.5) {
          collapsedAlveolarFrames++;
        }
      }
    }
  }

  const decimationInducedMimi = mimi48.status === "PASS" && mimi24.status !== "PASS";
  const reasons = [];
  if (collapsedAlveolarFrames >= 2) {
    reasons.push("sibilant_24k_nyquist_alveolar_collapse");
  }
  if (clickCount24k > 0 || decimationInducedMimi) {
    reasons.push("onair_24k_decimation_click_glitch");
  }

  return {
    pass: reasons.length === 0,
    srIn: sr,
    srAir: air.sr24k,
    sibilantFrames48k,
    collapsedAlveolarFrames,
    maxSibilantAirLossDb: Number(maxSibilantAirLossDb.toFixed(2)),
    clickCount24k,
    maxAcc24k: Number(maxPhysAcc24k.toFixed(3)),
    mimi48kStatus: mimi48.status,
    mimi24kStatus: mimi24.status,
    reasons,
  };
}

/**
 * Blindspot 16 (Round 13 / H28-v1):
 * Contiguous-Voiced Pitch-Floor Octave-Fold Yodel & 48-Band Box-Clamp Two-Tongue Chimera Vowel Ear.
 * Operates purely on 1D waveform `(samples, sr)`:
 *   1. `voiced_octave_fold_yodel_jump`: detects instantaneous `>= 9.2 st` (~1 octave) F0 jumps inside
 *      continuous steady-energy voicing (`NCCF >= 0.78` across contiguous frames, `|dRms| <= 3.5 dB`),
 *      catching `while (f < 215) f *= 2` pitch-floor folding without false-alarming on post-pause resets.
 *   2. `impossible_two_tongue_chimera_vowel`: detects physically impossible simultaneous open-pharynx `/a/` F1
 *      (`760–1140 Hz`) AND extreme high-palatal `/i/` F2/F3 (`2750–3550 Hz`) peaks separated by a deep
 *      `>= 13.0 dB` mid-cavity trough (`1340–2060 Hz`) permitted by independent 48-band box clamping.
 */
export function auditOctaveYodelAndBoxChimera(samples, sr = 48000) {
  const hop = Math.max(1, Math.round(sr * 0.01));
  const win = Math.max(64, Math.round(sr * 0.025));
  if (!samples || samples.length < win + 3 * hop) {
    return {
      pass: false,
      voicedFrames: 0,
      octaveYodelCount: 0,
      maxContiguousVoicedJumpSt: 0,
      chimeraVowelFrames: 0,
      maxChimeraProminenceDb: 0,
      reasons: ["insufficient_waveform_for_yodel_chimera_audit"],
    };
  }

  const alpha = clamp((2 * Math.PI * 1150) / (sr + 2 * Math.PI * 1150), 0.02, 0.65);
  const lp = new Float64Array(samples.length);
  let z = samples[0];
  for (let i = 0; i < samples.length; i++) {
    z += alpha * (samples[i] - z);
    lp[i] = z;
  }
  z = lp[samples.length - 1];
  for (let i = samples.length - 1; i >= 0; i--) {
    z += alpha * (lp[i] - z);
    lp[i] = z;
  }

  const tauMin = Math.max(2, Math.floor(sr / 620));
  const tauMax = Math.min(win - 12, Math.ceil(sr / 85));
  const nFrames = Math.floor((samples.length - win) / hop) + 1;
  const frameDb = new Float64Array(nFrames);
  const frameLpDb = new Float64Array(nFrames);
  const frameF0 = new Float64Array(nFrames);
  const frameNccf = new Float64Array(nFrames);
  let peakDb = -160;

  for (let f = 0; f < nFrames; f++) {
    const off = f * hop;
    let sq = 0;
    let sqLp = 0;
    for (let i = 0; i < win; i++) {
      sq += samples[off + i] * samples[off + i];
      sqLp += lp[off + i] * lp[off + i];
    }
    const db = linPowerToDb(sq / win);
    frameDb[f] = db;
    frameLpDb[f] = linPowerToDb(sqLp / win);
    if (db > peakDb) peakDb = db;
  }

  let voicedFrames = 0;
  let chimeraVowelFrames = 0;
  let chimeraRun = 0;
  let maxChimeraRun = 0;
  let maxChimeraProminenceDb = 0;

  for (let f = 0; f < nFrames; f++) {
    if (frameDb[f] < peakDb - 26.0) {
      chimeraRun = 0;
      continue;
    }
    const off = f * hop;
    let bestTau = tauMin;
    let bestScore = -2;
    let bestRawNccf = 0;
    const nccfArr = new Float64Array(tauMax + 2);
    for (let tau = tauMin; tau <= tauMax; tau++) {
      let num = 0;
      let ea = 0;
      let eb = 0;
      const m = win - tau;
      for (let i = 0; i < m; i++) {
        const a = lp[off + i];
        const b = lp[off + i + tau];
        num += a * b;
        ea += a * a;
        eb += b * b;
      }
      const nccf = ea > 1e-16 && eb > 1e-16 ? num / Math.sqrt(ea * eb) : 0;
      nccfArr[tau] = nccf;
      const score = nccf - 0.024 * Math.log2(tau / tauMin);
      if (score > bestScore) {
        bestScore = score;
        bestTau = tau;
        bestRawNccf = nccf;
      }
    }
    let refinedTau = bestTau;
    if (bestTau > tauMin && bestTau < tauMax) {
      const yM = nccfArr[bestTau - 1];
      const y0 = nccfArr[bestTau];
      const yP = nccfArr[bestTau + 1];
      const denom = yM - 2 * y0 + yP;
      if (Math.abs(denom) > 1e-9) {
        refinedTau = bestTau + clamp((0.5 * (yM - yP)) / denom, -0.5, 0.5);
      }
    }
    frameNccf[f] = bestRawNccf;
    if (bestRawNccf >= 0.78) {
      frameF0[f] = sr / refinedTau;
      voicedFrames++;

      const fr = samples.subarray(off, off + win);
      const eLowF1 = linPowerToDb(bandDftMeanPower(fr, sr, 240, 520));
      const eOpenA = linPowerToDb(bandDftMeanPower(fr, sr, 760, 1140));
      const eMidTrough = linPowerToDb(bandDftMeanPower(fr, sr, 1340, 2060));
      const ePalatalI = linPowerToDb(bandDftMeanPower(fr, sr, 2750, 3550));

      const promOpen = eOpenA - eMidTrough;
      const promPalatal = ePalatalI - eMidTrough;
      const dualProm = Math.min(promOpen, promPalatal);
      const openDominatesCloseF1 = eOpenA >= eLowF1 - 2.0;
      const balancedTwinPeaks = Math.abs(eOpenA - ePalatalI) <= 9.5;

      if (openDominatesCloseF1 && balancedTwinPeaks && promOpen >= 13.0 && promPalatal >= 11.5) {
        chimeraVowelFrames++;
        chimeraRun++;
        if (chimeraRun > maxChimeraRun) maxChimeraRun = chimeraRun;
        if (dualProm > maxChimeraProminenceDb) maxChimeraProminenceDb = dualProm;
      } else {
        chimeraRun = 0;
      }
    } else {
      chimeraRun = 0;
    }
  }

  let octaveYodelCount = 0;
  let maxContiguousVoicedJumpSt = 0;
  let lastYodelFrame = -10;
  for (let fR = 1; fR < nFrames - 1; fR++) {
    if (!(frameNccf[fR] >= 0.78 && frameDb[fR] >= peakDb - 22.0)) continue;
    const nextOk = frameNccf[fR + 1] >= 0.78 && frameDb[fR + 1] >= peakDb - 22.0;
    if (nextOk && Math.abs(12 * Math.log2(frameF0[fR + 1] / frameF0[fR])) > 3.0) continue;

    let bestLocalJump = 0;
    for (let span = 1; span <= 3; span++) {
      const fL = fR - span;
      if (fL < 0) break;
      if (!(frameNccf[fL] >= 0.78 && frameDb[fL] >= peakDb - 22.0)) continue;
      const prevOk = fL >= 1 && frameNccf[fL - 1] >= 0.78 && frameDb[fL - 1] >= peakDb - 22.0;
      if (!prevOk && !nextOk) continue;
      if (prevOk && Math.abs(12 * Math.log2(frameF0[fL] / frameF0[fL - 1])) > 3.0) continue;
      if (Math.abs(frameDb[fR] - frameDb[fL]) > 4.0) continue;

      // Every straddling 10ms frame must maintain continuous low-band (<1150 Hz) glottal energy (no pause / no voiceless consonant)
      const minEndLpDb = Math.min(frameLpDb[fL], frameLpDb[fR]);
      let glottalContinuous = true;
      for (let m = fL; m <= fR; m++) {
        if (frameLpDb[m] < minEndLpDb - 3.5 || frameDb[m] < peakDb - 22.0) {
          glottalContinuous = false;
          break;
        }
      }
      if (!glottalContinuous) continue;

      const jumpSt = Math.abs(12 * Math.log2(frameF0[fR] / frameF0[fL]));
      if (jumpSt > bestLocalJump) bestLocalJump = jumpSt;
    }
    if (bestLocalJump > maxContiguousVoicedJumpSt) maxContiguousVoicedJumpSt = bestLocalJump;
    if (bestLocalJump >= 9.2 && fR - lastYodelFrame >= 3) {
      octaveYodelCount++;
      lastYodelFrame = fR;
    }
  }

  const reasons = [];
  if (octaveYodelCount > 0) reasons.push("voiced_octave_fold_yodel_jump");
  if (maxChimeraRun >= 3) reasons.push("impossible_two_tongue_chimera_vowel");

  return {
    pass: reasons.length === 0,
    voicedFrames,
    octaveYodelCount,
    maxContiguousVoicedJumpSt: Number(maxContiguousVoicedJumpSt.toFixed(2)),
    chimeraVowelFrames,
    maxChimeraRun,
    maxChimeraProminenceDb: Number(maxChimeraProminenceDb.toFixed(2)),
    reasons,
  };
}

/**
 * Helper for Blindspot 17: ITU-R BS.1770-inspired K-weighted active-speech gated loudness
 * + high-band (>3.2 kHz) vs low-band (<1.5 kHz) close-mic hiss balance.
 * Immune to leading/trailing silence padding!
 */
export function measureActiveSpeechKWeightedLoudness(pcm, sr = 48000) {
  if (!pcm || pcm.length < Math.round(sr * 0.06)) {
    return { activeLoudnessDb: -160, activeHiBandDb: -160, hiToLoDb: 0, activeBlocks: 0 };
  }
  const n = pcm.length;
  const aHp = Math.exp((-2 * Math.PI * 100) / sr);
  const aShelf = clamp((2 * Math.PI * 1600) / (sr + 2 * Math.PI * 1600), 0.02, 0.75);
  const aSplit = clamp((2 * Math.PI * 3200) / (sr + 2 * Math.PI * 3200), 0.04, 0.85);
  const kSig = new Float64Array(n);
  const hiSig = new Float64Array(n);
  const loSig = new Float64Array(n);

  let hpPrevX = 0;
  let hpPrevY = 0;
  let lpShelf = 0;
  let lpSplit = 0;
  for (let i = 0; i < n; i++) {
    const x = pcm[i];
    const hp = aHp * (hpPrevY + x - hpPrevX);
    hpPrevX = x;
    hpPrevY = hp;
    lpShelf += aShelf * (hp - lpShelf);
    const hi16 = hp - lpShelf;
    kSig[i] = hp + 0.58 * hi16;

    lpSplit += aSplit * (hp - lpSplit);
    loSig[i] = lpSplit;
    hiSig[i] = hp - lpSplit;
  }

  const blockWin = Math.max(64, Math.round(sr * 0.05));
  const blockHop = Math.max(32, Math.round(sr * 0.025));
  const blocks = [];
  for (let off = 0; off + blockWin <= n; off += blockHop) {
    let pk = 0;
    let phi = 0;
    let plo = 0;
    for (let i = 0; i < blockWin; i++) {
      pk += kSig[off + i] * kSig[off + i];
      phi += hiSig[off + i] * hiSig[off + i];
      plo += loSig[off + i] * loSig[off + i];
    }
    pk /= blockWin;
    phi /= blockWin;
    plo /= blockWin;
    const db = linPowerToDb(pk);
    if (db > -70.0) {
      blocks.push({ db, pk, phi, plo });
    }
  }
  if (!blocks.length) {
    return { activeLoudnessDb: -160, activeHiBandDb: -160, hiToLoDb: 0, activeBlocks: 0 };
  }
  const sortedDb = blocks.map((b) => b.db).sort((a, b) => a - b);
  const p85Db = sortedDb[Math.min(sortedDb.length - 1, Math.floor(0.85 * sortedDb.length))];
  const relGateDb = p85Db - 12.0;
  const active = blocks.filter((b) => b.db >= relGateDb);

  let sumK = 0;
  let sumHi = 0;
  let sumLo = 0;
  for (const b of active) {
    sumK += b.pk;
    sumHi += b.phi;
    sumLo += b.plo;
  }
  const activeLoudnessDb = Number(linPowerToDb(sumK / active.length).toFixed(2));
  const activeHiBandDb = Number(linPowerToDb(sumHi / active.length).toFixed(2));
  const activeLoBandDb = linPowerToDb(sumLo / active.length);
  const hiToLoDb = Number((activeHiBandDb - activeLoBandDb).toFixed(2));

  return {
    activeLoudnessDb,
    activeHiBandDb,
    hiToLoDb,
    activeBlocks: active.length,
  };
}

/**
 * Blindspot 17 (Round 13 / H29-v1):
 * Per-Utterance Auto-Normalization Dialogue Loudness Erasure & Whisper Close-Mic Hiss-Blast Ear.
 * Catches:
 *   1. `per_utterance_autonorm_quiet_erasure`: per-line peak/RMS auto-normalization (`0.78/max`, `0.06/std`,
 *      `0.55/peak`) boosting an intended quiet/whisper line (`INTENT QUIET`) back up to normal loudness,
 *      even when disguised with trailing silence padding.
 *   2. `autonorm_whisper_close_mic_hiss_blast`: auto-normalizing a breathy/whispered utterance so its
 *      absolute >3.2 kHz aspiration energy blasts louder than normal full-voiced speech.
 */
export function auditDialogueLoudnessDynamics({
  normalPcm,
  quietPcm,
  sr = 48000,
  expectedMinDropDb = 6.0,
} = {}) {
  if (!normalPcm || !quietPcm || !normalPcm.length || !quietPcm.length) {
    return {
      pass: false,
      normalActiveLoudnessDb: -160,
      quietActiveLoudnessDb: -160,
      activeLoudnessDropDb: 0,
      quietHiBandExcessDb: 0,
      reasons: ["missing_dialogue_pair_waveforms"],
    };
  }
  const norm = measureActiveSpeechKWeightedLoudness(normalPcm, sr);
  const quiet = measureActiveSpeechKWeightedLoudness(quietPcm, sr);
  const activeLoudnessDropDb = Number((norm.activeLoudnessDb - quiet.activeLoudnessDb).toFixed(2));
  const quietHiBandExcessDb = Number((quiet.activeHiBandDb - norm.activeHiBandDb).toFixed(2));

  const reasons = [];
  if (activeLoudnessDropDb < expectedMinDropDb) {
    reasons.push("per_utterance_autonorm_quiet_erasure");
  }
  if (quiet.hiToLoDb >= norm.hiToLoDb + 5.0 && quietHiBandExcessDb >= 2.0) {
    reasons.push("autonorm_whisper_close_mic_hiss_blast");
  }

  return {
    pass: reasons.length === 0,
    normalActiveLoudnessDb: norm.activeLoudnessDb,
    quietActiveLoudnessDb: quiet.activeLoudnessDb,
    activeLoudnessDropDb,
    normalHiToLoDb: norm.hiToLoDb,
    quietHiToLoDb: quiet.hiToLoDb,
    quietHiBandExcessDb,
    reasons,
  };
}

/**
 * Blindspot 18 (Round 14 / H30-v1):
 * 1D-Waveform Spectral Apparition / Haunted-Voice Ear ("お化け屋敷・亡霊声" 検知器).
 * Operates strictly on 1D waveform `(samples, sr)` without peeking at engine internals:
 *   1. `schroeder_phase_ocarina_ghost`: catches artificial harmonic-index quadratic Schroeder phase dispersion
 *      (`phi_h = alpha * h * (h - 1)`, which locks glottal-referenced 2nd phase difference `|d^2 psi_h / dh^2|`
 *      to a constant across all vowels with frozen `IQR / Med <= 0.35`, dissolving GCI closure into a hollow
 *      bloodless ocarina/cave ghost) or extreme sine-flute kurtosis collapse (`glotKurtMed < 1.80`), while
 *      exempting physical LF + minimum-phase formant/room group delay whose phase curvature varies with `h*F0`.
 *   2. `mid_formant_mist_apparition`: catches vowel-core `1.15–3.4 kHz` (`F2/F3` mouth-identity band) harmonic
 *      dematerialization into random-phase mist or frame-reset phase flicker (`midCohMed < 0.84` or contiguous
 *      `midCohJumpP90 > 0.28`), gated strictly to pure vowel cores (`NCCF >= 0.86` & `<1.15 kHz / >3.4 kHz >= 18 dB`)
 *      so voiced sibilants (`ず/づ`) and organic husky voices pass with zero false alarms.
 *   3. `theremin_overdamped_pitch_monorail`: catches overdamped pitch springs (`tau >= 40 ms`) that melt
 *      discrete Japanese mora pitch steps into a continuous low-curvature theremin glide (`pitchCurveRatio < 0.22`
 *      across utterances with `f0SpanSt >= 2.8 st`).
 */
export function auditSpectralApparition1D(samples, sr = 48000) {
  const win = Math.max(64, Math.round(0.025 * sr));
  const hop = Math.max(16, Math.round(0.010 * sr));
  if (!samples || samples.length < win + 4 * hop) {
    return {
      pass: false,
      voicedFrames: 0,
      vowelCoreFrames: 0,
      chirpAbsMed: 0,
      chirpIqr: 0,
      chirpFrozenCv: 99,
      glotKurtMed: 0,
      midCohMed: 0,
      midCohP25: 0,
      midCohJumpP90: 0,
      f0SpanSt: 0,
      pitchCurveRatio: 1,
      reasons: ["insufficient_waveform_for_apparition_audit"],
    };
  }

  const n = samples.length;
  const zeroPhaseLp = (src, fc) => {
    const fClamped = Math.min(fc, 0.44 * sr);
    const a = clamp((2 * Math.PI * fClamped) / (sr + 2 * Math.PI * fClamped), 0.01, 0.78);
    const y = new Float64Array(n);
    let z = src[0] || 0;
    for (let i = 0; i < n; i++) {
      z += a * (src[i] - z);
      y[i] = z;
    }
    z = y[n - 1] || 0;
    for (let i = n - 1; i >= 0; i--) {
      z += a * (y[i] - z);
      y[i] = z;
    }
    return y;
  };

  const lp1150 = zeroPhaseLp(samples, 1150);
  const lp3400 = zeroPhaseLp(samples, 3400);
  const lp2800 = zeroPhaseLp(samples, 2800);
  const lp220 = zeroPhaseLp(samples, 220);
  const bpMid = new Float64Array(n);
  const bpGlot = new Float64Array(n);
  const hp3400 = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    bpMid[i] = lp3400[i] - lp1150[i];
    bpGlot[i] = lp2800[i] - lp220[i];
    hp3400[i] = samples[i] - lp3400[i];
  }

  const nF = Math.floor((n - win) / hop) + 1;
  const fDb = new Float64Array(nF);
  let peakDb = -160;
  for (let f = 0; f < nF; f++) {
    const off = f * hop;
    let sq = 0;
    for (let i = 0; i < win; i++) sq += samples[off + i] * samples[off + i];
    const db = linPowerToDb(sq / win);
    fDb[f] = db;
    if (db > peakDb) peakDb = db;
  }

  const wrapPi = (ang) => {
    let r = (ang + Math.PI) % (2 * Math.PI);
    if (r < 0) r += 2 * Math.PI;
    return r - Math.PI;
  };

  const tauMin = Math.max(2, Math.floor(sr / 540));
  const tauMax = Math.min(win >> 1, Math.ceil(sr / 85));
  const mLen = win - tauMax - 2;
  const rArr = new Float64Array(tauMax + 2);

  const signedChirpVec = [];
  const glotKurtVec = [];
  const midCohVec = [];
  const midCohJumpVec = [];
  const f0TrackSt = new Float64Array(nF).fill(NaN);
  let prevMidR = -1;
  let prevVowelFrame = -2;

  for (let f = 0; f < nF; f++) {
    if (fDb[f] < peakDb - 20.0) {
      prevMidR = -1;
      continue;
    }
    const off = f * hop;

    let bestSc = -2;
    let bestR = 0;
    let L0 = tauMin;
    for (let tau = tauMin; tau <= tauMax; tau++) {
      let dot = 0;
      let ea = 0;
      let eb = 0;
      for (let i = 0; i < mLen; i += 2) {
        const a = lp1150[off + i];
        const b = lp1150[off + i + tau];
        dot += a * b;
        ea += a * a;
        eb += b * b;
      }
      const r = ea > 1e-16 && eb > 1e-16 ? dot / Math.sqrt(ea * eb) : 0;
      rArr[tau] = r;
      const sc = r - 0.024 * Math.log2(tau / tauMin);
      if (sc > bestSc) {
        bestSc = sc;
        bestR = r;
        L0 = tau;
      }
    }
    if (bestR < 0.80) {
      prevMidR = -1;
      continue;
    }

    let refL = L0;
    if (L0 > tauMin && L0 < tauMax) {
      const ym = rArr[L0 - 1];
      const y0 = rArr[L0];
      const yp = rArr[L0 + 1];
      const den = ym - 2 * y0 + yp;
      if (Math.abs(den) > 1e-9) refL = L0 + clamp((0.5 * (ym - yp)) / den, -0.5, 0.5);
    }
    const f0 = sr / refL;
    f0TrackSt[f] = 12 * Math.log2(f0 / 110.0);

    let m2 = 0;
    let m4 = 0;
    let eLo = 0;
    let eHi = 0;
    for (let i = 0; i < win; i++) {
      const g = bpGlot[off + i];
      const g2 = g * g;
      m2 += g2;
      m4 += g2 * g2;
      eLo += lp1150[off + i] * lp1150[off + i];
      eHi += hp3400[off + i] * hp3400[off + i];
    }
    m2 /= win;
    m4 /= win;
    glotKurtVec.push(m2 > 1e-16 ? m4 / (m2 * m2) : 1.5);

    // Pure vowel-core gate: exempt voiced sibilants/affricates (ず/づ) where >3.4 kHz fricative energy rises
    const loToHiDb = 10 * Math.log10((eLo + 1e-16) / (eHi + 1e-16));
    if (bestR >= 0.86 && loToHiDb >= 18.0) {
      let md = 0;
      let ma = 0;
      let mb = 0;
      const cM = win - L0;
      for (let i = 0; i < cM; i++) {
        const u = bpMid[off + i];
        const v = bpMid[off + i + L0];
        md += u * v;
        ma += u * u;
        mb += v * v;
      }
      if (ma > m2 * win * 0.0008) {
        const midR = ma > 1e-16 && mb > 1e-16 ? md / Math.sqrt(ma * mb) : 0;
        midCohVec.push(midR);
        if (prevMidR >= 0 && f === prevVowelFrame + 1) {
          midCohJumpVec.push(Math.abs(midR - prevMidR));
        }
        prevMidR = midR;
        prevVowelFrame = f;
      } else {
        prevMidR = -1;
      }
    } else {
      prevMidR = -1;
    }

    // Glottal-locked harmonic-index quadratic phase chirp d^2(psi_h)/dh^2 across h = 2..min(8, maxH-1)
    const mid = (win - 1) * 0.5;
    const maxH = Math.min(10, Math.floor((0.45 * sr) / f0));
    if (maxH >= 5) {
      const phi = new Float64Array(maxH + 1);
      const mag = new Float64Array(maxH + 1);
      for (let h = 1; h <= maxH; h++) {
        let re = 0;
        let im = 0;
        const wFreq = (2 * Math.PI * h * f0) / sr;
        for (let i = 0; i < win; i++) {
          const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (win - 1));
          const xw = samples[off + i] * w;
          const ang = wFreq * (i - mid);
          re += xw * Math.cos(ang);
          im -= xw * Math.sin(ang);
        }
        mag[h] = Math.hypot(re, im);
        phi[h] = Math.atan2(im, re);
      }
      const psi = new Float64Array(maxH + 1);
      for (let h = 1; h <= maxH; h++) psi[h] = wrapPi(phi[h] - h * phi[1]);
      let sChirp = 0;
      let cCnt = 0;
      for (let h = 2; h <= Math.min(8, maxH - 1); h++) {
        if (mag[h - 1] > mag[1] * 0.015 && mag[h] > mag[1] * 0.015 && mag[h + 1] > mag[1] * 0.015) {
          sChirp += wrapPi(psi[h + 1] - 2 * psi[h] + psi[h - 1]);
          cCnt++;
        }
      }
      if (cCnt >= 3) signedChirpVec.push(sChirp / cCnt);
    }
  }

  const validSt = [];
  let sumVel = 0;
  let sumAcc = 0;
  let velCnt = 0;
  for (let f = 1; f < nF - 1; f++) {
    const a = f0TrackSt[f - 1];
    const b = f0TrackSt[f];
    const c = f0TrackSt[f + 1];
    if (!Number.isNaN(b)) validSt.push(b);
    if (!Number.isNaN(a) && !Number.isNaN(b) && !Number.isNaN(c)) {
      const v1 = b - a;
      const v2 = c - b;
      if (Math.abs(v1) < 2.2 && Math.abs(v2) < 2.2) {
        sumVel += 0.5 * (Math.abs(v1) + Math.abs(v2));
        sumAcc += Math.abs(v2 - v1);
        velCnt++;
      }
    }
  }

  const quantile = (arr, p) => {
    if (!arr.length) return 0;
    const s = [...arr].sort((x, y) => x - y);
    return s[Math.min(s.length - 1, Math.floor(s.length * p))];
  };

  const absChirpVec = signedChirpVec.map(Math.abs);
  const chirpAbsMed = Number(quantile(absChirpVec, 0.5).toFixed(3));
  const chirpIqr = Number((quantile(signedChirpVec, 0.75) - quantile(signedChirpVec, 0.25)).toFixed(3));
  const chirpFrozenCv = chirpAbsMed > 1e-3 ? Number((chirpIqr / chirpAbsMed).toFixed(3)) : 99;
  const glotKurtMed = Number(quantile(glotKurtVec, 0.5).toFixed(3));
  const midCohMed = Number(quantile(midCohVec, 0.5).toFixed(3));
  const midCohP25 = Number(quantile(midCohVec, 0.25).toFixed(3));
  const midCohJumpP90 = Number(quantile(midCohJumpVec, 0.9).toFixed(3));
  const f0SpanSt = validSt.length >= 6 ? Number((quantile(validSt, 0.92) - quantile(validSt, 0.08)).toFixed(3)) : 0;
  const pitchCurveRatio = sumVel > 1e-4 ? Number((sumAcc / sumVel).toFixed(3)) : 1.0;

  const reasons = [];
  if (
    (signedChirpVec.length >= 6 && chirpAbsMed >= 0.36 && chirpFrozenCv <= 0.35) ||
    (glotKurtVec.length >= 6 && glotKurtMed < 1.80)
  ) {
    reasons.push("schroeder_phase_ocarina_ghost");
  }
  if (
    midCohVec.length >= 6 &&
    (midCohMed < 0.84 || (midCohP25 < 0.72 && midCohMed < 0.88) || midCohJumpP90 > 0.28)
  ) {
    reasons.push("mid_formant_mist_apparition");
  }
  if (velCnt >= 18 && f0SpanSt >= 2.8 && pitchCurveRatio < 0.22) {
    reasons.push("theremin_overdamped_pitch_monorail");
  }

  return {
    pass: reasons.length === 0,
    voicedFrames: glotKurtVec.length,
    vowelCoreFrames: midCohVec.length,
    chirpAbsMed,
    chirpIqr,
    chirpFrozenCv,
    glotKurtMed,
    midCohMed,
    midCohP25,
    midCohJumpP90,
    f0SpanSt,
    pitchCurveRatio,
    reasons,
  };
}

export function createSameMaeDecoyPair({ sr = 24000, durationSec = 0.6 } = {}) {
  const nFrames = Math.round(durationSec / 0.01);
  const humanFrames = [];
  const decoyFrames = [];
  const baseProfile = Array.from({ length: 24 }, (_, b) => -14 - 0.95 * b);

  for (let t = 0; t < nFrames; t++) {
    const isEdge = t % 15 < 5;
    const breathWave = 7.8 * Math.sin((2 * Math.PI * t) / 17);

    humanFrames.push({
      voiced: !isEdge || t % 15 >= 2,
      isTransition: isEdge,
      isDigitalVacuum: false,
      h1Db: -12.0,
      lowResidualDb: -53.5,
      midAtomDb: -29.5,
      midResidualDb: -35.0,
      hiResidualDb: -38.0 + breathWave,
      totalBandDb: baseProfile.map((v, b) => (b >= 18 ? v + 0.15 * breathWave : v)),
    });

    const decoyVacuum = t % 3 === 0;
    const powerCompDb = decoyVacuum ? -90.0 : 1.76;
    decoyFrames.push({
      voiced: !decoyVacuum,
      isTransition: false,
      isDigitalVacuum: decoyVacuum,
      h1Db: -12.0,
      lowResidualDb: -33.0,
      midAtomDb: -38.5,
      midResidualDb: -35.5,
      hiResidualDb: -36.5 + 0.4 * Math.sin(t),
      totalBandDb: baseProfile.map((v) => (decoyVacuum ? -120 : v + powerCompDb)),
    });
  }

  const nSamples = Math.round(sr * durationSec);
  const f0 = 162.0;
  const humanPcm = new Float32Array(nSamples);
  const decoyPcm = new Float32Array(nSamples);
  const hop = Math.round(sr * 0.01);

  for (let i = 0; i < nSamples; i++) {
    const tSec = i / sr;
    const glottalEnv = 0.8 + 0.2 * Math.cos(2 * Math.PI * f0 * tSec);
    const harm =
      0.22 * Math.sin(2 * Math.PI * f0 * tSec) +
      0.11 * Math.sin(2 * Math.PI * 2 * f0 * tSec) +
      0.05 * Math.sin(2 * Math.PI * 3 * f0 * tSec);
    const pseudoNoise = 0.012 * Math.sin(2 * Math.PI * 3970 * tSec + 1.7 * Math.sin(2 * Math.PI * 810 * tSec));
    humanPcm[i] = harm + glottalEnv * pseudoNoise;
    decoyPcm[i] = harm + pseudoNoise;
    if (i % hop === 0 && i > 0) {
      decoyPcm[i] += 0.075;
    }
  }
  decoyPcm[Math.floor(nSamples * 0.35)] += 0.16;
  decoyPcm[Math.floor(nSamples * 0.72)] -= 0.17;

  const humanMoras = [
    { kind: "ch", consonantMs: 40, vowelMs: 70, votMs: 16, palatalGlide: true },
    { kind: "ts", consonantMs: 40, vowelMs: 65, votMs: 15, palatalGlide: false },
    { kind: "sh", consonantMs: 30, vowelMs: 70, votMs: 12, palatalGlide: false },
    { kind: "sh", consonantMs: 40, vowelMs: 68, votMs: 14, palatalGlide: true },
  ];
  const decoyMoras = [
    { kind: "ch", consonantMs: 54, vowelMs: 46, votMs: 18, palatalGlide: true },
    { kind: "ts", consonantMs: 54, vowelMs: 46, votMs: 18, palatalGlide: false },
    { kind: "sh", consonantMs: 25, vowelMs: 65, votMs: 14, palatalGlide: true },
    { kind: "s", consonantMs: 28, vowelMs: 62, votMs: 14, palatalGlide: false },
  ];

  const n5 = nFrames * 2;
  const makeSpeckle = (seed) => {
    let s = seed >>> 0;
    return Array.from({ length: n5 }, (_, t) => {
      let e = 0;
      for (let dof = 0; dof < 4; dof++) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        const u = s / 2147483648.0 - 1.0;
        e += u * u;
      }
      const macroDb = -34.0 + 6.2 * Math.sin((2 * Math.PI * t) / 34);
      return macroDb + 10 * Math.log10(Math.max(0.08, e / 1.333));
    });
  };
  const refBreath5msDb = makeSpeckle(108);
  const humanBreath5msDb = makeSpeckle(345);
  const decoyPlasticBreath5msDb = Array.from(
    { length: n5 },
    (_, t) => -34.0 + 6.2 * Math.sin((2 * Math.PI * t) / 34)
  );

  const core5msDb = Array.from({ length: n5 }, (_, t) => {
    const ph = (t % 30) / 30;
    return ph < 0.2 ? -48 + 140 * ph : ph < 0.75 ? -20 : -20 - 112 * (ph - 0.75);
  });
  const humanAir5msDb = core5msDb.map((c, t) => c - 14.0 + 0.8 * Math.sin(t * 0.7));
  const slip12 = 12;
  const decoyAir5msDb = Array.from({ length: n5 }, (_, t) => humanAir5msDb[(t - slip12 + n5) % n5]);

  const envSr = 2000;
  const nEnv = 200;
  const h1HalfEnv2k = Array.from({ length: nEnv }, (_, i) =>
    Math.max(0, Math.sin((2 * Math.PI * f0 * i) / envSr))
  );
  const humanHiAirEnv2k = h1HalfEnv2k.map((h, i) => 0.35 + 0.55 * h + 0.04 * Math.sin(i * 1.9));
  const decoyHiAirEnv2k = Array.from(
    { length: nEnv },
    (_, i) =>
      0.52 *
      (1 + 0.65 * Math.sin((2 * Math.PI * 62.5 * i) / envSr) + 0.45 * Math.cos((2 * Math.PI * 100 * i) / envSr))
  );

  const decoySubharmonicHiAirEnv2k = Array.from(
    { length: nEnv },
    (_, i) => 0.35 + 0.55 * Math.max(0, Math.sin((2 * Math.PI * 2 * f0 * i) / envSr))
  );
  const refSoneEnv100Hz = Array.from({ length: nFrames }, (_, t) => {
    const phrase = 1.0 - 0.42 * (t / nFrames);
    const syl = 0.55 + 0.32 * Math.sin((2 * Math.PI * 5.5 * t) / 100);
    return phrase * syl;
  });
  const humanSoneEnv100Hz = refSoneEnv100Hz.map((v, t) => v + 0.015 * Math.sin(t * 1.3));
  const decoySoneEnv100Hz = Array.from({ length: nFrames }, (_, t) => {
    const revPhrase = 0.58 + 0.42 * (t / nFrames);
    const slurredSyl = 0.55 + 0.025 * Math.sin((2 * Math.PI * 5.5 * t) / 100);
    return revPhrase * slurredSyl;
  });

  // Blindspot 11 (0.00 dB STFT-MAE 135 Hz unresolved formant band: aligned glottal impulse vs Schroeder phase dispersion)
  const nForm = 960;
  const refFormantSamples = new Float64Array(nForm);
  const humanFormantSamples = new Float64Array(nForm);
  const decoySchroederFormantSamples = new Float64Array(nForm);
  const Mh = 18;
  for (let i = 0; i < nForm; i++) {
    const t = i / 48000;
    let sRef = 0;
    let sHum = 0;
    let sDec = 0;
    for (let m = 5; m <= 5 + Mh - 1; m++) {
      const f = m * 135.0;
      const amp = Math.exp(-0.5 * ((f - 1450) / 480) ** 2);
      const k = m - 4;
      const phiSch = (Math.PI * k * (k - 1)) / Mh;
      sRef += amp * Math.cos(2 * Math.PI * f * t);
      sHum += amp * Math.cos(2 * Math.PI * f * t + 0.04 * Math.sin(k));
      sDec += amp * Math.cos(2 * Math.PI * f * t + phiSch);
    }
    refFormantSamples[i] = sRef;
    humanFormantSamples[i] = sHum;
    decoySchroederFormantSamples[i] = sDec;
  }

  // Blindspot 12 (2-speaker cast separation + 4-speed phonetic elasticity curve)
  const makeErb24 = (shiftBands, tiltDbPerBand) =>
    Array.from({ length: 24 }, (_, b) => {
      const u = b - shiftBands;
      const f1 = 9.0 * Math.exp(-0.5 * ((u - 6.2) / 1.1) ** 2);
      const f2 = 7.5 * Math.exp(-0.5 * ((u - 11.4) / 1.2) ** 2);
      const f3 = 5.5 * Math.exp(-0.5 * ((u - 15.2) / 1.3) ** 2);
      return -22.0 + tiltDbPerBand * b + f1 + f2 + f3;
    });
  const refErb24Db = makeErb24(0.0, -0.85);
  // Human distinct speaker: shifted vocal-tract formants (+0.95 band = +1.35 ERB) + natural pitch shift
  const humanDistinctErb24Db = makeErb24(0.95, -0.75);
  // Decoy fake 2nd speaker: +5 st pitch shift + +0.40 dB/band high-shelf tilt (fools raw centroid!) on SAME 0.0-shift vocal tract,
  // paired with a high-speed-only `if (S >= 1.50)` step clamp that leaves 1.35x in a 31 ms sibilant dead zone!
  const decoyPitchCloneErb24Db = makeErb24(0.0, -0.45);

  return {
    sr,
    f0Hz: f0,
    maeDb: computeTimeAveragedBandMaeDb(humanFrames, decoyFrames),
    human: {
      frames: humanFrames,
      pcm: humanPcm,
      moras: humanMoras,
      plateauDb: [-18.1, -18.0, -18.2, -17.9, -18.1, -18.0],
      refBreath5msDb,
      candBreath5msDb: humanBreath5msDb,
      core5msDb,
      air5msDb: humanAir5msDb,
      h1HalfEnv2k,
      hiAirEnv2k: humanHiAirEnv2k,
      subharmonicHiAirEnv2k: humanHiAirEnv2k,
      refSoneEnv100Hz,
      candSoneEnv100Hz: humanSoneEnv100Hz,
      refFormantSamples,
      candFormantSamples: humanFormantSamples,
      refErb24Db,
      candErb24Db: humanDistinctErb24Db,
      identityF0ShiftSt: 4.5,
      expectDistinctSpeaker: true,
      speedCurveSibilantMs: { s100: 50, s115: 45, s135: 42, s155: 40 },
      colloquialLandmarkMetrics: { refCvSpectralFluxDb: 7.73, candCvSpectralFluxDb: 6.95, geminateClosureDropDb: 71.35, devoicedFormantProminenceDb: 34.41 },
    },
    decoy: {
      frames: decoyFrames,
      pcm: decoyPcm,
      moras: decoyMoras,
      plateauDb: [-18.1, -16.9, -19.2, -17.0, -19.1, -17.2],
      refBreath5msDb,
      candBreath5msDb: decoyPlasticBreath5msDb,
      core5msDb,
      air5msDb: decoyAir5msDb,
      h1HalfEnv2k,
      hiAirEnv2k: decoyHiAirEnv2k,
      subharmonicHiAirEnv2k: decoySubharmonicHiAirEnv2k,
      refSoneEnv100Hz,
      candSoneEnv100Hz: decoySoneEnv100Hz,
      refFormantSamples,
      candFormantSamples: decoySchroederFormantSamples,
      refErb24Db,
      candErb24Db: decoyPitchCloneErb24Db,
      identityF0ShiftSt: 5.0,
      expectDistinctSpeaker: true,
      speedCurveSibilantMs: { s100: 50, s115: 43, s135: 31, s155: 44 },
      colloquialLandmarkMetrics: { refCvSpectralFluxDb: 7.73, candCvSpectralFluxDb: 4.82, geminateClosureDropDb: 0.0, devoicedFormantProminenceDb: 0.0 },
    },
  };
}

export function evaluateCoreBlindspots({
  frames,
  pcm,
  sr,
  moras,
  f0Hz,
  plateauDb = [],
  refBreath5msDb = null,
  candBreath5msDb = null,
  core5msDb = null,
  air5msDb = null,
  h1HalfEnv2k = null,
  hiAirEnv2k = null,
  subharmonicHiAirEnv2k = null,
  refSoneEnv100Hz = null,
  candSoneEnv100Hz = null,
  refFormantSamples = null,
  candFormantSamples = null,
  refErb24Db = null,
  candErb24Db = null,
  identityF0ShiftSt = 0.0,
  expectDistinctSpeaker = false,
  speedCurveSibilantMs = null,
  colloquialLandmarkMetrics = null,
  blindAsrInput = null,
  onAir24kInput = null,
  yodelChimeraInput = null,
  dialogueLoudnessInput = null,
  spectralApparitionInput = null,
}) {
  const ribAndPop = auditRibFogAndBreathPop(frames);
  const barcode = auditBarcodeVacuum(frames);
  const moraTiming = auditPitchAwareMoraTiming(moras, f0Hz);
  const wave = auditWaveformSparksAndSobriety(pcm, sr, plateauDb);
  const speckle =
    refBreath5msDb && candBreath5msDb
      ? auditRayleighSpeckleTrap(refBreath5msDb, candBreath5msDb)
      : { pass: true, reasons: [] };
  const commonFate =
    core5msDb && air5msDb
      ? auditCommonFateStreamLock(core5msDb, air5msDb)
      : { pass: true, reasons: [] };
  const modulation =
    h1HalfEnv2k && hiAirEnv2k
      ? auditGlottalModulationLock(h1HalfEnv2k, hiAirEnv2k)
      : { pass: true, reasons: [] };
  const subharmonicSyllabic =
    (subharmonicHiAirEnv2k || hiAirEnv2k) && candSoneEnv100Hz
      ? auditSubharmonicAndSyllabicLock(subharmonicHiAirEnv2k || hiAirEnv2k, candSoneEnv100Hz, {
          f0Hz,
          refSoneEnv100Hz,
        })
      : { pass: true, reasons: [] };
  const phaseDispersion =
    refFormantSamples && candFormantSamples
      ? auditHarmonicPhaseDispersion(refFormantSamples, candFormantSamples)
      : { pass: true, reasons: [] };
  const identityAndElasticity =
    refErb24Db && candErb24Db
      ? auditSpeakerIdentityAndElasticity(refErb24Db, candErb24Db, {
          f0ShiftSt: identityF0ShiftSt,
          expectDistinctSpeaker,
          speedCurveSibilantMs,
        })
      : { pass: true, reasons: [] };

  const colloquialLandmarks = colloquialLandmarkMetrics
    ? auditColloquialLandmarksAndPuddingTrap(colloquialLandmarkMetrics)
    : { pass: true, reasons: [] };

  const blindPhoneticAsr = blindAsrInput
    ? auditBlindPhoneticIntelligibility(blindAsrInput)
    : { pass: true, reasons: [] };

  const onAir24k = onAir24kInput
    ? auditOnAir24kSurvival(onAir24kInput.pcm || onAir24kInput.samples, onAir24kInput.sr ?? sr)
    : { pass: true, reasons: [] };

  const yodelChimera = yodelChimeraInput
    ? auditOctaveYodelAndBoxChimera(
        yodelChimeraInput.pcm || yodelChimeraInput.samples,
        yodelChimeraInput.sr ?? sr
      )
    : { pass: true, reasons: [] };

  const dialogueLoudness = dialogueLoudnessInput
    ? auditDialogueLoudnessDynamics(dialogueLoudnessInput)
    : { pass: true, reasons: [] };

  const spectralApparition = spectralApparitionInput
    ? auditSpectralApparition1D(
        spectralApparitionInput.pcm || spectralApparitionInput.samples,
        spectralApparitionInput.sr ?? sr
      )
    : { pass: true, reasons: [] };

  const reasons = [
    ...ribAndPop.reasons,
    ...barcode.reasons,
    ...moraTiming.reasons,
    ...wave.reasons,
    ...speckle.reasons,
    ...commonFate.reasons,
    ...modulation.reasons,
    ...subharmonicSyllabic.reasons,
    ...phaseDispersion.reasons,
    ...identityAndElasticity.reasons,
    ...colloquialLandmarks.reasons,
    ...blindPhoneticAsr.reasons,
    ...onAir24k.reasons,
    ...yodelChimera.reasons,
    ...dialogueLoudness.reasons,
    ...spectralApparition.reasons,
  ];

  return {
    pass: reasons.length === 0,
    ribAndPop,
    barcode,
    moraTiming,
    wave,
    speckle,
    commonFate,
    modulation,
    subharmonicSyllabic,
    phaseDispersion,
    identityAndElasticity,
    colloquialLandmarks,
    blindPhoneticAsr,
    onAir24k,
    yodelChimera,
    dialogueLoudness,
    spectralApparition,
    reasons,
  };
}
