/**
 * src/core_blindspots.mjs — Executable Falsifiers for the 8 Structural LLM Blindspots in TTS (`core` + `cinderella`)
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
 *
 * Zero external dependencies. Pure Node.js / browser-compatible ESM.
 */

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

/**
 * Compute conventional 24-band time-averaged spectral MAE (dB) between two frame traces.
 * Demonstrates how two perceptually opposite signals can score < 0.2 dB MAE!
 */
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

/**
 * Blindspots 1 & 6:
 * - Mid-band (1.2-3.5 kHz) coherent harmonic ribs MUST stand >= +3.5 dB above residual noise.
 * - High-band (4.9-11.8 kHz) breath residual across voiced frames MUST breathe dynamically (`hiBreathStdDb >= 4.5 dB`).
 * - Low-band (200-1450 Hz) voiced residual MUST stay <= -36.0 dB relative to H1.
 */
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

/**
 * Blindspot 2: Tokenizer Digital-Vacuum Barcode Detector.
 */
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

/**
 * Blindspot 3: Pitch-Aware Fast-Speech Mora Balance & 40 ms Conformer Subsampling Law.
 */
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

/**
 * Blindspots 4 & 5: Sample-Level Pishi-Gashi Click (`acc > 0.22`), 100 Hz Frame-Hop Spark Flicker,
 * and Steady-Vowel Plateau Sobriety (`plateauDriftDb <= 0.58 dB`).
 */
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

/**
 * Blindspot 7 (Cinderella Discovery): Rayleigh Phase-Speckle L1 Over-Polishing Trap.
 * Compares 5 ms frame-wise dB L1 (`frame5msMaeDb`) vs 60 ms (12-frame) cochlear linear-energy integrated dB L1
 * (`cochlear60msMaeDb`), alongside candidate micro-speckle richness (`microSpeckleStdDb`) and macro breathing (`macroBreathStdDb`):
 * - Two ear-identical stochastic breath draws have high 5 ms frame L1 (`~3-5 dB` chi-square speckle),
 *   yet collapse under 60 ms cochlear energy integration (`cochlear60msMaeDb <= 1.15 dB`) while keeping natural speckle.
 * - An L1-overpolished candidate collapses stochastic fine structure (`microSpeckleStdDb < 1.20 dB` -> plastic paper-tube hiss)
 *   OR diverges on 60 ms cochlear energy (`cochlear60msMaeDb > 1.80 dB`).
 */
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

/**
 * Blindspot 8 (Cinderella Discovery): Periodic-Aperiodic Boundary-Speed Common-Fate Stream Lock.
 * Evaluates unsigned boundary-change velocity correlation (`|ΔsCore|` vs `|ΔsAir|`) across lags (-90..+90 ms at 5 ms hop):
 * - When glottal core and breath share common onset/release boundaries (`|bestLagMs| <= 15 ms`), husky breath fuses into a single voice.
 * - Shifting the exact same residual by >= 25 ms leaves long-term band power MAE ~ 0.00 dB, yet triggers Bregman stream segregation!
 */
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
 * Construct a deterministic synthetic "Anti-Goodhart Counterexample Pair":
 * - `human`: passes all 8 auditory structure checks.
 * - `decoy`: achieves < 0.15 dB 24-band time-averaged MAE against `human`,
 *   yet fails every single human-ear structural blindspot (1 through 8)!
 */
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

  // Blindspots 7 & 8 traces (5 ms hop = 120 frames over 600 ms)
  const n5 = nFrames * 2;
  const makeSpeckle = (seed) => {
    let s = seed >>> 0;
    return Array.from({ length: n5 }, (_, t) => {
      // Chi-square(4) Rayleigh-like narrowband dB draw around macro breathing contour
      let e = 0;
      for (let dof = 0; dof < 4; dof++) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        const u = (s / 2147483648.0) - 1.0;
        e += u * u;
      }
      const macroDb = -34.0 + 6.2 * Math.sin((2 * Math.PI * t) / 34);
      return macroDb + 10 * Math.log10(Math.max(0.08, e / 1.333));
    });
  };
  const refBreath5msDb = makeSpeckle(108);
  const humanBreath5msDb = makeSpeckle(345); // independent random-phase draw, identical 60 ms cochlear envelope!
  // Overpolished L1-optimal decoy: wipes out stochastic Rayleigh variance into a zero-speckle deterministic curve
  const decoyPlasticBreath5msDb = Array.from(
    { length: n5 },
    (_, t) => -34.0 + 6.2 * Math.sin((2 * Math.PI * t) / 34)
  );

  // Periodic core vs high-band air boundary envelope (5 ms hop): human locked (0 ms lag), decoy circularly slipped +60 ms (12 frames)
  const core5msDb = Array.from({ length: n5 }, (_, t) => {
    const ph = (t % 30) / 30;
    return ph < 0.2 ? -48 + 140 * ph : ph < 0.75 ? -20 : -20 - 112 * (ph - 0.75);
  });
  const humanAir5msDb = core5msDb.map((c, t) => c - 14.0 + 0.8 * Math.sin(t * 0.7));
  const slip12 = 12; // 12 * 5 ms = +60 ms circular residual slip (identical long-term power!)
  const decoyAir5msDb = Array.from({ length: n5 }, (_, t) => humanAir5msDb[(t - slip12 + n5) % n5]);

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
    },
  };
}

/**
 * Run all Core + Cinderella LLM-TTS Blindspot Falsifiers (Axes 1..8) in a single call.
 */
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

  const reasons = [
    ...ribAndPop.reasons,
    ...barcode.reasons,
    ...moraTiming.reasons,
    ...wave.reasons,
    ...speckle.reasons,
    ...commonFate.reasons,
  ];

  return {
    pass: reasons.length === 0,
    ribAndPop,
    barcode,
    moraTiming,
    wave,
    speckle,
    commonFate,
    reasons,
  };
}
