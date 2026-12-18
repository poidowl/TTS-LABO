import test from "node:test";
import assert from "node:assert/strict";
import {
  computeTimeAveragedBandMaeDb,
  auditRibFogAndBreathPop,
  auditBarcodeVacuum,
  auditPitchAwareMoraTiming,
  auditWaveformSparksAndSobriety,
  auditRayleighSpeckleTrap,
  auditCommonFateStreamLock,
  auditGlottalModulationLock,
  auditSubharmonicAndSyllabicLock,
  auditHarmonicPhaseDispersion,
  auditSpeakerIdentityAndElasticity,
  auditColloquialLandmarksAndPuddingTrap,
  createSameMaeDecoyPair,
  evaluateCoreBlindspots,
} from "../src/core_blindspots.mjs";
import { applyTsuyaVoiceKoeShader, encodeKaruiToKoe } from "../src/neon_clear_koe.mjs";
import { renderKoeCarbon } from "../src/engines/carbon_koe.mjs";
import { WORK_SR, inspectPair, inspectSingle, loadTo48kMono } from "../concepts/cinderella/ear/glassbox_ear.mjs";
import { buildSyntheticDemoBatch, triageBatch } from "../concepts/cinderella/ear/batch_triage.mjs";
import { coupleParsevalGlottalSilk48k, makeLinkwitzRiley4, renderKoeSynergy48k } from "../concepts/cinderella/ear/silk_coupler.mjs";
import { runStage6Frontiers } from "../concepts/cinderella/experiments/run_stage6_frontiers.mjs";
import { runStage7Universe } from "../concepts/cinderella/experiments/run_stage7_universe.mjs";
import { runStage8Colloquial } from "../concepts/cinderella/experiments/run_stage8_colloquial.mjs";

test("Anti-Goodhart Proof: time-averaged 24-band MAE (<0.2 dB) passes broken LLM decoy while 12-axis Core+Cinderella suite catches every blindspot", () => {
  const pair = createSameMaeDecoyPair();

  assert.ok(pair.maeDb < 0.2);
  assert.equal(pair.maeDb, computeTimeAveragedBandMaeDb(pair.human.frames, pair.decoy.frames));

  const humanAudit = evaluateCoreBlindspots({
    ...pair.human,
    sr: pair.sr,
    f0Hz: pair.f0Hz,
  });
  assert.equal(humanAudit.pass, true, `Human-like trace failed: ${humanAudit.reasons.join(", ")}`);
  assert.ok(humanAudit.modulation.f0HalfCorr >= 0.85);
  assert.ok(humanAudit.modulation.fastlRoughness < 0.03);
  assert.ok(humanAudit.subharmonicSyllabic.subharmonic1F0Share >= 0.70);
  assert.ok(humanAudit.subharmonicSyllabic.syllabicModDepth >= 0.12);
  assert.ok(humanAudit.subharmonicSyllabic.macroEnvTimeCorr >= 0.95);
  assert.equal(humanAudit.phaseDispersion.pass, true);
  assert.equal(humanAudit.identityAndElasticity.pass, true);
  assert.ok(humanAudit.identityAndElasticity.deltaFormantErb >= 1.0);

  const decoyAudit = evaluateCoreBlindspots({
    ...pair.decoy,
    sr: pair.sr,
    f0Hz: pair.f0Hz,
  });
  assert.equal(decoyAudit.pass, false);

  const expectedFailures = [
    "mid_harmonics_buried_in_residual_fog",
    "static_high_band_breath_pillar",
    "low_band_mic_breath_pop_spill",
    "choppy_syllable_digital_vacuum_barcode",
    "missing_inter_syllable_coarticulation",
    "low_f0_vowel_glottal_cycle_starvation",
    "crushed_palatal_cyv_f2_glide",
    "below_40ms_conformer_subsampling_floor",
    "fast_speech_consonant_share_bloat",
    "sample_level_pishi_gashi_click_acc_gt_022",
    "frame_boundary_100hz_spark_flicker",
    "post_hoc_eq_vowel_plateau_wobble",
    "l1_overpolished_plastic_breath_collapse",
    "periodic_aperiodic_common_fate_stream_split",
    "fastl_roughness_gargle_distortion",
    "frame_hop_100hz_modulation_spark",
    "aperiodic_glottal_unlock_veil",
    "double_pulse_2f0_flutter_veil",
    "syllabic_modulation_slur_collapse",
    "temporal_envelope_reversal_or_scramble",
    "harmonic_phase_dispersion_buzz",
    "pitch_only_same_tract_clone",
    "mid_speed_135x_consonant_dead_zone",
    "consonant_landmark_pudding_collapse",
    "geminate_sokuon_voicing_slur",
    "devoiced_vowel_formant_color_loss",
  ];
  for (const reason of expectedFailures) {
    assert.ok(
      decoyAudit.reasons.includes(reason),
      `Expected decoy audit to catch '${reason}', got: ${decoyAudit.reasons.join(", ")}`
    );
  }
});

test("Pitch-aware 1.55x fast-speech balance distinguishes 162 Hz baritone starvation from 248 Hz tenor safety", () => {
  const moras50 = [
    { kind: "ch", consonantMs: 50, vowelMs: 50, votMs: 16, palatalGlide: true },
    { kind: "ts", consonantMs: 50, vowelMs: 50, votMs: 16, palatalGlide: false },
  ];
  assert.equal(auditPitchAwareMoraTiming(moras50, 248.0).pass, true);
  const pcStarved = auditPitchAwareMoraTiming(moras50, 162.0);
  assert.equal(pcStarved.pass, false);
  assert.ok(pcStarved.reasons.includes("low_f0_vowel_glottal_cycle_starvation"));

  const morasReturned = [
    { kind: "ch", consonantMs: 40, vowelMs: 60, votMs: 16, palatalGlide: true },
    { kind: "ts", consonantMs: 40, vowelMs: 60, votMs: 16, palatalGlide: false },
  ];
  const pcRestored = auditPitchAwareMoraTiming(morasReturned, 162.0);
  assert.equal(pcRestored.pass, true);
  assert.ok(pcRestored.minPostVotCycles >= 7.0);
});

test("Cinderella Glassbox Ear v0.7 + M6/GALLERIA Batch Triage routes Kawaii Silk vs Dirty Gargle vs Kawanne cleanly", () => {
  const n = Math.round(0.42 * WORK_SR);
  const vowelEnd = Math.round(0.18 * WORK_SR);
  const ref = new Float64Array(n);
  for (let i = 0; i < vowelEnd; i++) {
    const t = i / WORK_SR;
    const env = Math.min(1.0, i / (0.015 * WORK_SR)) * Math.min(1.0, (vowelEnd - i) / (0.005 * WORK_SR));
    ref[i] = env * (0.36 * Math.sin(2 * Math.PI * 220 * t) + 0.24 * Math.sin(2 * Math.PI * 1100 * t));
  }
  const shadowCand = Float64Array.from(ref);
  const exposedCand = Float64Array.from(ref);
  const echoLen = Math.round(0.018 * WORK_SR);
  for (let k = 0; k < echoLen; k++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * k) / echoLen);
    const echo = w * 0.008 * Math.sin((2 * Math.PI * 1100 * k) / WORK_SR);
    shadowCand[vowelEnd + Math.round(0.008 * WORK_SR) + k] += echo;
    exposedCand[vowelEnd + Math.round(0.115 * WORK_SR) + k] += echo;
  }
  const rShadow = inspectPair({ samples: ref, sr: WORK_SR }, { samples: shadowCand, sr: WORK_SR });
  const rExposed = inspectPair({ samples: ref, sr: WORK_SR }, { samples: exposedCand, sr: WORK_SR });
  assert.equal(rShadow.likely_noticed.length, 0);
  assert.ok(rShadow.likely_unnoticed.length > 0);
  assert.ok(rExposed.likely_noticed.some((x) => x.kind === "unmasked_spectral_shift"));

  const summary = triageBatch(buildSyntheticDemoBatch());
  assert.equal(summary.counts.SKIP_KAWANNE, 2);
  assert.equal(summary.counts.REJECT_OVERPOLISHED_OR_SPLIT, 3);
  assert.equal(summary.counts.REJECT_ARTIFACT, 1);
  assert.equal(summary.counts.ROUTE_HUMAN_OR_LIVE_ABX, 2);
  assert.deepEqual(summary.liveAbxQueueIds, [
    "07_kawaii_glottal_silk_husky",
    "08_lexical_pitch_accent_flip",
  ]);
});

test("Individual detectors enforce clean boundaries on empty and borderline inputs", () => {
  assert.equal(auditRibFogAndBreathPop([]).pass, false);
  assert.equal(auditBarcodeVacuum([]).pass, false);
  assert.equal(auditPitchAwareMoraTiming([], 162).pass, false);
  assert.equal(auditRayleighSpeckleTrap([], []).pass, false);
  assert.equal(auditCommonFateStreamLock([], []).pass, false);
  assert.equal(auditGlottalModulationLock([], []).pass, false);
  assert.equal(auditSubharmonicAndSyllabicLock([], []).pass, false);
  assert.equal(auditHarmonicPhaseDispersion([], []).pass, false);
  assert.equal(auditSpeakerIdentityAndElasticity([], []).pass, false);
  const cleanSine = Float32Array.from({ length: 2400 }, (_, i) =>
    0.2 * Math.sin((2 * Math.PI * 220 * i) / 24000)
  );
  const w = auditWaveformSparksAndSobriety(cleanSine, 24000, [-18.0, -18.1, -18.0]);
  assert.equal(w.pass, true);
  assert.equal(w.clickCount, 0);
});

test("52-byte KOE1 LR4 Parseval Silk Coupler (H9-v2) unites 48 kHz medianD and H1 glottal phase lock inside <0.35 dB nullspace", () => {
  const lr4 = makeLinkwitzRiley4(2400, 48000);
  let sumEnergy = 0.0;
  for (let i = 0; i < 1024; i++) {
    const [lo, hi] = lr4(i === 0 ? 1.0 : 0.0);
    const s = lo + hi;
    sumEnergy += s * s;
  }
  assert.ok(Math.abs(sumEnergy - 1.0) < 1e-6, `LR4 allpass impulse energy=${sumEnergy}`);

  const koe = applyTsuyaVoiceKoeShader(encodeKaruiToKoe("あさひがしずかにうみをてらす。").koeBytes);
  assert.equal(koe.length % 52, 16, "KOE1 remains 16B header + 52B/frame with zero format changes");

  const raw48 = loadTo48kMono({ samples: renderKoeCarbon(koe, { seed: 108 }).pcm, sr: 48000 });
  const syn0 = loadTo48kMono(renderKoeSynergy48k(koe, { seed: 108, silkGainDb: 0.0 }));
  const synKawaii = loadTo48kMono(renderKoeSynergy48k(koe, { seed: 108, targetVoicedAirRatio: 0.0125 }));

  const repRaw = inspectSingle({ samples: raw48, sr: WORK_SR });
  const repSyn0 = inspectSingle({ samples: syn0, sr: WORK_SR });
  const pair0 = inspectPair({ samples: raw48, sr: WORK_SR }, { samples: syn0, sr: WORK_SR });
  const repKawaii = inspectSingle({ samples: synKawaii, sr: WORK_SR });

  assert.ok(repRaw.models.modulationModel.f0HalfCorr < 0.45);
  assert.ok(repSyn0.models.modulationModel.f0HalfCorr >= 0.72);
  assert.ok((repSyn0.models.dModel.medianD || 0) >= 2.40);
  assert.ok(pair0.summary.longTermSpectrumMaeDb < 0.35);
  assert.equal(pair0.likely_noticed.length, 0);
  assert.equal(repKawaii.likely_noticed.length, 0);
  assert.equal(repKawaii.stream_segregation_risk.length, 0);
  assert.ok(
    repKawaii.insufficient_evidence.some((x) => x.kind === "kawaii_silk_husky_candidate"),
    "Kawaii silk chink mode activates glottal-locked silk candidate without defects"
  );
});

test("Round 6 Frontiers (H8-v2, H9-v2, H11-v1, H12-v1): 2*F0 flutter, 490 Hz soprano, H1=0 Licklider virtual pitch, 0.00 dB MAE time-reversal, and 1.55x slurring", () => {
  const res = runStage6Frontiers();
  assert.equal(res.koeFrameBytesUnchanged, 52);
  assert.equal(res.exp6A_strongH2_2F0FlutterTrap.true_1F0_silk.kawaiiSilkFused, true);
  assert.equal(res.exp6A_strongH2_2F0FlutterTrap.fake_2F0_doublePulse_decoy.doublePulse2F0Flutter, true);
  assert.equal(res.exp6B_highSoprano490Hz.kawaiiSilkFused, true);
  assert.equal(res.exp6C_missingFundamentalLickliderVirtualPitch.usedVirtualPitchResidue, true);
  assert.equal(res.exp6C_missingFundamentalLickliderVirtualPitch.kawaiiSilkFused, true);
  assert.equal(res.exp6D_timeArrowSelfFalsificationAndPairwiseCatch.survivedPairwiseReversalCatch.triageVerdict, "REJECT_ARTIFACT");
  assert.equal(res.exp6E_fast155xSyllabicSlurAndMonotoneProsody.slurred_155x.triageVerdict, "REJECT_ARTIFACT");
});

test("Round 7 Universe (H13-v1, H14-v1, H15-v1): 4-speed 52B KOE1 elasticity, 0 dB MAE Schroeder phase dispersion, and tilt-invariant speaker identity quotient", () => {
  const res = runStage7Universe();
  assert.equal(res.koeFrameBytesUnchanged, 52);

  // Exp 7A: All 4 speeds (1.00x, 1.15x, 1.35x, 1.55x) pass PASS_KAWAII_SILK_FUSED while falsified variants fail
  for (const sp of ["1.00x", "1.15x", "1.35x", "1.55x"]) {
    const row = res.exp7A_nonLinearPhoneticElasticity52ByteKoe.h13v1_fourSpeedCurve[sp];
    assert.equal(row.verdict, "PASS_KAWAII_SILK_FUSED", `Speed ${sp} failed: ${JSON.stringify(row)}`);
    assert.ok(row.minSibilantMs >= 40, `Speed ${sp} sibilant below 40 ms: ${row.minSibilantMs}`);
    assert.ok(row.meanWarble <= 0.72, `Speed ${sp} warble > 0.72: ${row.meanWarble}`);
    assert.ok(row.syllabicModDepth >= 0.12, `Speed ${sp} syllabic depth < 0.12: ${row.syllabicModDepth}`);
  }
  const fv = res.exp7A_nonLinearPhoneticElasticity52ByteKoe.falsifiedVariants;
  assert.ok(fv.H13_v0a_uniform135x.noticedKinds.includes("periodic_warble_distortion"));
  assert.ok(fv.H13_v0b_stepClamp135xDeadZone.noticedKinds.includes("periodic_warble_distortion"));
  assert.ok(fv.H13_v0d_noPhaseAndLindblom155x.noticedKinds.includes("periodic_warble_distortion"));
  assert.ok(fv.H13_v0c_low155HzRigidConsonantMinVowelCycles < 6.0);
  assert.ok(fv.H13_v1_low155HzPitchAwareMinVowelCycles >= 6.0);

  // Exp 7B: Schroeder 0 dB MAE decoy caught as REJECT_ARTIFACT while FS01 breath reseed stays SKIP_KAWANNE
  const sch = res.exp7B_ohmsLawHarmonicPhaseDispersionSolver.schroeder135Hz_0dBMaeDecoy;
  assert.ok(sch.longTermSpectrumMaeDb < 0.05);
  assert.ok(sch.formantCrestRatio >= 1.60);
  assert.ok(sch.noticedKinds.includes("harmonic_phase_dispersion_buzz"));
  assert.equal(sch.unnoticedCount, 0);
  assert.equal(sch.triageVerdict, "REJECT_ARTIFACT");
  assert.equal(
    res.exp7B_ohmsLawHarmonicPhaseDispersionSolver.fs01_stochasticBreathPhaseReseed.triageVerdict,
    "SKIP_KAWANNE"
  );

  // Exp 7C: Speaker Identity Quotient separates +8.5 dB shelf (0 ERB) vs 1.18x tract shift (>1.0 ERB) vs +5st pitch clone
  const idQ = res.exp7C_speakerIdentityQuotient;
  assert.ok(Math.abs(idQ.sameSpeakerPlus8p5dBShelf.falsified_H14_v0_rawCentroidShiftErb) > 1.0);
  assert.ok(Math.abs(idQ.sameSpeakerPlus8p5dBShelf.H14_v1_deltaFormantErb) < 0.20);
  assert.equal(idQ.sameSpeakerPlus8p5dBShelf.identityVerdict, "same_vocal_tract");
  assert.ok(idQ.distinctShorterVocalTractSameF0.H14_v1_deltaFormantErb >= 1.0);
  assert.equal(idQ.distinctShorterVocalTractSameF0.identityVerdict, "distinct_vocal_tract_speaker");
  assert.equal(idQ.pitchOnlySameTractClonePlus5st.identityVerdict, "pitch_only_same_tract_clone");
});

test("Round 8 Colloquial Phonology & Anti-Pudding Landmarks (H19-v1, H20-v1): catches Smooth-Pudding over-smoothing & unbounded geminate slur while preserving 12/12 clean colloquial landmarks", () => {
  const res = runStage8Colloquial();
  assert.equal(res.koeFrameBytesUnchanged, 52);
  const exp8A = res.exp8A_antiPuddingStevensLandmarkModel;
  assert.ok(
    exp8A.falsified_H19_v0a_stationaryHissIllusion.hissedVowelRawZcrHz >
      exp8A.falsified_H19_v0a_stationaryHissIllusion.pureVowelRawZcrHz * 3.0
  );
  assert.ok(exp8A.falsified_H19_v0b_smoothPuddingDecoy.puddingWarble < exp8A.falsified_H19_v0b_smoothPuddingDecoy.refWarble);
  assert.ok(exp8A.falsified_H19_v0b_smoothPuddingDecoy.noticedKinds.includes("consonant_landmark_pudding_collapse"));
  assert.equal(exp8A.falsified_H19_v0b_smoothPuddingDecoy.triageVerdict, "REJECT_ARTIFACT");

  const exp8B = res.exp8B_colloquialGibusuAssimilationAndLandmarks;
  assert.ok(exp8B.h20v1_geminateClosureDropDb >= 60.0);
  assert.equal(exp8B.falsified_H20_v0a_unboundedGeminateClosureDropDb, 0);
  assert.ok(exp8B.h20v1_devoicedFormantPeakProminenceDb >= 25.0);
  assert.equal(exp8B.falsified_H20_v0b_flatHissPeakProminenceDb, 0);

  for (const sp of ["1.00x", "1.15x", "1.35x", "1.55x"]) {
    const row = exp8B.h20v1_fourSpeedCurve[sp];
    assert.equal(row.koeFrameBytes, 52);
    assert.equal(row.noticedCount, 0);
    assert.equal(row.riskCount, 0);
    assert.equal(row.kawaiiSilkFused, true);
    assert.equal(row.deltaFormantErb, 0);
  }
  assert.equal(auditColloquialLandmarksAndPuddingTrap().pass, true);
});
