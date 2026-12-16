/**
 * src/core_blindspots.mjs — Executable Falsifiers for the 6 Structural LLM Blindspots in TTS
 *
 * Why LLMs are structurally ill-suited to building TTS on scalar metrics alone:
 *   1. Rib-vs-Fog Blindness (Time-averaged MAE hides harmonic ribs buried in Lorentzian/pink noise)
 *   2. Tokenizer Barcode Vacuum (Discrete token mentality creates ~31% inter-syllable digital vacuum vs ~47% human transitions)
 *   3. Pitch-Blind Millisecond Floors (50 ms consonant floors at 1.55x starve 162 Hz low-baritone vowels below ~6 glottal cycles, while <40 ms affricates/fricatives collapse Conformer 4x subsampling)
 *   4. Post-Hoc EQ Illusion & Vowel Plateau Wobble (Downstream VTL/EQ cannot rewrite upstream vocal-tract kinematics; time-varying post-EQ causes >0.58 dB pharyngeal comb drift)
 *   5. Sample-Level Impulse & 100 Hz Frame-Hop Sparks (1-sample 2nd-difference spikes acc > 0.22 and unlocked frame-boundary noise sparks vanish in 10 ms frame RMS averages)
 *   6. Sub-1.5 kHz Non-Integer Harmonic Spill (Single-F0 integer harmonic models dump quasi-periodic low-band energy into broadband airBinDb 200-1450 Hz -> "mic breath-pop" wind noise)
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
 * - Mid-band (1.2-3.5 kHz) coherent harmonic ribs MUST stand >= +3.5 dB above residual noise
 *   (WTW target: +4..+6 dB; buried fog failure: <= 0 dB).
 * - High-band (4.9-11.8 kHz) breath residual across voiced frames MUST breathe dynamically
 *   with phoneme openness/airflow (`hiBreathStdDb >= 4.5 dB`, WTW target: 6.2..7.6 dB; static purple pillar: ~3.0 dB).
 * - Low-band (200-1450 Hz) voiced residual MUST stay <= -36.0 dB relative to H1
 *   (WTW FS01 target: -40.5..-42.0 dB; reverse-KOE1 mic breath-pop failure: -18..-26 dB).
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
 * Human continuous speech (WTW): transShare ~ 47% of active rows, digitalVacuumPct ~ 0%.
 * Token-gated TTS (`solo02.mjs` trap): digitalVacuumPct ~ 31.1%, transShare < 15%.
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
 * Verifies:
 *   1. Post-VOT periodic vowel nucleus retains >= 6.0 glottal cycles (`(vowelMs - votMs) * f0Hz / 1000 >= 6.0`),
 *      catching 162 Hz low-baritone vowel starvation at 1.55x when `ち・つ・し` hold 50-54 ms floors.
 *   2. Affricates (`ch`, `ts`), alveolar fricatives (`s`), and palatalized CyV glides (`sha`, `sho`)
 *      never drop below the 40 ms Conformer 4x conv-subsampling stride (`>= 40 ms`; plain `shi` `>= 30 ms`).
 *   3. Utterance CV consonant time share does not bloat to >= 35.0% under fast-speech compression.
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

  // Measure 100 Hz frame-boundary envelope flicker ratio on high-frequency rectified envelope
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
 * Construct a deterministic synthetic "Anti-Goodhart Counterexample Pair":
 * - `humanLike`: passes all 6 auditory structure checks.
 * - `llmDecoy`: achieves < 0.15 dB 24-band time-averaged MAE against `humanLike`,
 *   yet fails every single human-ear structural blindspot!
 */
export function createSameMaeDecoyPair({ sr = 24000, durationSec = 0.6 } = {}) {
  const nFrames = Math.round(durationSec / 0.01);
  const humanFrames = [];
  const decoyFrames = [];

  // Target 24-band total power profile (dB)
  const baseProfile = Array.from({ length: 24 }, (_, b) => -14 - 0.95 * b);

  for (let t = 0; t < nFrames; t++) {
    const isEdge = t % 15 < 5;
    const breathWave = 7.8 * Math.sin((2 * Math.PI * t) / 17);

    // Human-like: 0% digital vacuum, 45% smooth transitions, +5.5 dB mid ribs, -41.5 dB low residual, dynamic breath
    humanFrames.push({
      voiced: !isEdge || t % 15 >= 2,
      isTransition: isEdge,
      isDigitalVacuum: false,
      h1Db: -12.0,
      lowResidualDb: -53.5, // -41.5 dB rel H1 (zero breath-pop)
      midAtomDb: -29.5,
      midResidualDb: -35.0, // +5.5 dB coherent ribs above residual
      hiResidualDb: -38.0 + breathWave, // std ~ 5.5 dB organic breath
      totalBandDb: baseProfile.map((v, b) => (b >= 18 ? v + 0.15 * breathWave : v)),
    });

    // LLM Decoy: matches time-averaged 24-band power within <0.15 dB,
    // but has 33% digital vacuum compensated by +1.76 dB louder voiced blocks,
    // mid harmonics buried (-38.5 dB atoms vs -35.5 dB noise), static high band, and -21 dB low breath-pop spill!
    const decoyVacuum = t % 3 === 0;
    const powerCompDb = decoyVacuum ? -90.0 : 1.76;
    decoyFrames.push({
      voiced: !decoyVacuum,
      isTransition: false,
      isDigitalVacuum: decoyVacuum,
      h1Db: -12.0,
      lowResidualDb: -33.0, // -21.0 dB rel H1 -> heavy mic breath-pop!
      midAtomDb: -38.5,
      midResidualDb: -35.5, // -3.0 dB buried in orange noise fog!
      hiResidualDb: -36.5 + 0.4 * Math.sin(t), // static purple pillar (std < 0.3 dB)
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
    //Deterministic pseudo-noise locked smoothly to glottal cycle
    const pseudoNoise = 0.012 * Math.sin(2 * Math.PI * 3970 * tSec + 1.7 * Math.sin(2 * Math.PI * 810 * tSec));
    humanPcm[i] = harm + glottalEnv * pseudoNoise;
    decoyPcm[i] = harm + pseudoNoise;
    // Inject 100 Hz frame-boundary phase spark + two 1-sample Pishi-Gashi clicks (`acc > 0.22`) into decoy
    if (i % hop === 0 && i > 0) {
      decoyPcm[i] += 0.075;
    }
  }
  decoyPcm[Math.floor(nSamples * 0.35)] += 0.16;
  decoyPcm[Math.floor(nSamples * 0.72)] -= 0.17;

  // 1.55x PC (162 Hz) mora timing: returned 40ms/70ms vs bloated 54ms/46ms (starved to 4.5 cycles after 18ms VOT!)
  const humanMoras = [
    { kind: "ch", consonantMs: 40, vowelMs: 70, votMs: 16, palatalGlide: true },
    { kind: "ts", consonantMs: 40, vowelMs: 65, votMs: 15, palatalGlide: false },
    { kind: "sh", consonantMs: 30, vowelMs: 70, votMs: 12, palatalGlide: false },
    { kind: "sh", consonantMs: 40, vowelMs: 68, votMs: 14, palatalGlide: true },
  ];
  const decoyMoras = [
    { kind: "ch", consonantMs: 54, vowelMs: 46, votMs: 18, palatalGlide: true }, // (46-18)*162/1000 = 4.54 cycles!
    { kind: "ts", consonantMs: 54, vowelMs: 46, votMs: 18, palatalGlide: false },
    { kind: "sh", consonantMs: 25, vowelMs: 65, votMs: 14, palatalGlide: true }, // crushed 25ms CyV glide!
    { kind: "s", consonantMs: 28, vowelMs: 62, votMs: 14, palatalGlide: false }, // <40ms Conformer collapse!
  ];

  return {
    sr,
    f0Hz: f0,
    maeDb: computeTimeAveragedBandMaeDb(humanFrames, decoyFrames),
    human: {
      frames: humanFrames,
      pcm: humanPcm,
      moras: humanMoras,
      plateauDb: [-18.1, -18.0, -18.2, -17.9, -18.1, -18.0],
    },
    decoy: {
      frames: decoyFrames,
      pcm: decoyPcm,
      moras: decoyMoras,
      plateauDb: [-18.1, -16.9, -19.2, -17.0, -19.1, -17.2],
    },
  };
}

/**
 * Run all 6 Core LLM-TTS Blindspot Falsifiers in a single call.
 */
export function evaluateCoreBlindspots({ frames, pcm, sr, moras, f0Hz, plateauDb = [] }) {
  const ribAndPop = auditRibFogAndBreathPop(frames);
  const barcode = auditBarcodeVacuum(frames);
  const moraTiming = auditPitchAwareMoraTiming(moras, f0Hz);
  const wave = auditWaveformSparksAndSobriety(pcm, sr, plateauDb);

  const reasons = [
    ...ribAndPop.reasons,
    ...barcode.reasons,
    ...moraTiming.reasons,
    ...wave.reasons,
  ];

  return {
    pass: reasons.length === 0,
    ribAndPop,
    barcode,
    moraTiming,
    wave,
    reasons,
  };
}
