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
  createSameMaeDecoyPair,
  evaluateCoreBlindspots,
} from "../src/core_blindspots.mjs";
import { WORK_SR, inspectPair } from "../concepts/cinderella/ear/glassbox_ear.mjs";

test("Anti-Goodhart Proof: time-averaged 24-band MAE (<0.2 dB) passes broken LLM decoy while 8-axis Core+Cinderella suite catches every blindspot", () => {
  const pair = createSameMaeDecoyPair();

  // 1. Scalar time-averaged spectral MAE is nearly zero (< 0.20 dB) — an earless LLM thinks it nailed the target!
  assert.ok(
    pair.maeDb < 0.2,
    `Expected decoy to match time-averaged 24-band power (<0.2 dB), got ${pair.maeDb} dB`
  );
  assert.equal(
    pair.maeDb,
    computeTimeAveragedBandMaeDb(pair.human.frames, pair.decoy.frames)
  );

  // 2. Human-like trajectory passes all 8 structural checks cleanly
  const humanAudit = evaluateCoreBlindspots({
    ...pair.human,
    sr: pair.sr,
    f0Hz: pair.f0Hz,
  });
  assert.equal(humanAudit.pass, true, `Human-like trace failed: ${humanAudit.reasons.join(", ")}`);
  assert.ok(humanAudit.ribAndPop.midRibMarginDb >= 5.0);
  assert.ok(humanAudit.ribAndPop.lowResRelH1Db <= -40.0);
  assert.equal(humanAudit.barcode.digitalVacuumPct, 0.0);
  assert.equal(humanAudit.wave.clickCount, 0);
  assert.ok(humanAudit.wave.plateauDriftDb <= 0.58);
  assert.ok(humanAudit.moraTiming.minPostVotCycles >= 6.0);
  assert.ok(humanAudit.speckle.frame5msMaeDb > 2.0, "Independent stochastic seeds differ >2 dB on raw 5ms frames");
  assert.ok(humanAudit.speckle.cochlear60msMaeDb <= 1.15, "60ms cochlear integration collapses false speckle");
  assert.ok(Math.abs(humanAudit.commonFate.bestLagMs) <= 10);

  // 3. LLM decoy with identical band-average MAE is caught across every single blindspot (1..8)!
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
  const macAudit = auditPitchAwareMoraTiming(moras50, 248.0);
  const pcStarved = auditPitchAwareMoraTiming(moras50, 162.0);
  assert.equal(macAudit.pass, true);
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

test("Cinderella Glassbox Ear v0.2 catches post-vowel forward masking vs recovery and 82ms retroactive splice break", () => {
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

  // 82 ms identical prefix followed by abrupt trajectory jump triggers retroactive_splice_discontinuity
  const abrupt = Float64Array.from(ref);
  const p82 = Math.round(0.082 * WORK_SR);
  for (let i = p82; i < n; i++) abrupt[i] = 0.0;
  const rSplice = inspectPair({ samples: ref, sr: WORK_SR }, { samples: abrupt, sr: WORK_SR });
  assert.ok(rSplice.likely_noticed.some((x) => x.kind === "retroactive_splice_discontinuity"));
});

test("Individual detectors enforce clean boundaries on empty and borderline inputs", () => {
  assert.equal(auditRibFogAndBreathPop([]).pass, false);
  assert.equal(auditBarcodeVacuum([]).pass, false);
  assert.equal(auditPitchAwareMoraTiming([], 162).pass, false);
  assert.equal(auditRayleighSpeckleTrap([], []).pass, false);
  assert.equal(auditCommonFateStreamLock([], []).pass, false);
  const cleanSine = Float32Array.from({ length: 2400 }, (_, i) =>
    0.2 * Math.sin((2 * Math.PI * 220 * i) / 24000)
  );
  const w = auditWaveformSparksAndSobriety(cleanSine, 24000, [-18.0, -18.1, -18.0]);
  assert.equal(w.pass, true);
  assert.equal(w.clickCount, 0);
});
