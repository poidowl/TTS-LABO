import test from "node:test";
import assert from "node:assert/strict";
import {
  computeTimeAveragedBandMaeDb,
  auditRibFogAndBreathPop,
  auditBarcodeVacuum,
  auditPitchAwareMoraTiming,
  auditWaveformSparksAndSobriety,
  createSameMaeDecoyPair,
  evaluateCoreBlindspots,
} from "../src/core_blindspots.mjs";

test("Anti-Goodhart Proof: time-averaged 24-band MAE (<0.2 dB) passes broken LLM decoy while 6-axis Core suite catches every blindspot", () => {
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

  // 2. Human-like trajectory passes all 6 structural checks cleanly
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

  // 3. LLM decoy with identical band-average MAE is caught across every single blindspot!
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
  ];
  for (const reason of expectedFailures) {
    assert.ok(
      decoyAudit.reasons.includes(reason),
      `Expected decoy audit to catch '${reason}', got: ${decoyAudit.reasons.join(", ")}`
    );
  }
});

test("Pitch-aware 1.55x fast-speech balance distinguishes 162 Hz baritone starvation from 248 Hz tenor safety", () => {
  // Same 50 ms consonant / 50 ms vowel (16 ms VOT -> 34 ms periodic body):
  // - At 248 Hz (Mac tenor): 34 ms = 8.43 glottal cycles -> safe!
  // - At 162 Hz (PC baritone): 34 ms = 5.51 glottal cycles -> starved!
  const moras50 = [
    { kind: "ch", consonantMs: 50, vowelMs: 50, votMs: 16, palatalGlide: true },
    { kind: "ts", consonantMs: 50, vowelMs: 50, votMs: 16, palatalGlide: false },
  ];
  const macAudit = auditPitchAwareMoraTiming(moras50, 248.0);
  const pcStarved = auditPitchAwareMoraTiming(moras50, 162.0);
  assert.equal(macAudit.pass, true);
  assert.equal(pcStarved.pass, false);
  assert.ok(pcStarved.reasons.includes("low_f0_vowel_glottal_cycle_starvation"));

  // Equal-frame 10 ms return (50->40 ms consonant, 50->60 ms paired vowel -> 44 ms * 162 Hz = 7.13 cycles): passes!
  const morasReturned = [
    { kind: "ch", consonantMs: 40, vowelMs: 60, votMs: 16, palatalGlide: true },
    { kind: "ts", consonantMs: 40, vowelMs: 60, votMs: 16, palatalGlide: false },
  ];
  const pcRestored = auditPitchAwareMoraTiming(morasReturned, 162.0);
  assert.equal(pcRestored.pass, true);
  assert.ok(pcRestored.minPostVotCycles >= 7.0);
});

test("Individual detectors enforce clean boundaries on empty and borderline inputs", () => {
  assert.equal(auditRibFogAndBreathPop([]).pass, false);
  assert.equal(auditBarcodeVacuum([]).pass, false);
  assert.equal(auditPitchAwareMoraTiming([], 162).pass, false);
  const cleanSine = Float32Array.from({ length: 2400 }, (_, i) =>
    0.2 * Math.sin((2 * Math.PI * 220 * i) / 24000)
  );
  const w = auditWaveformSparksAndSobriety(cleanSine, 24000, [-18.0, -18.1, -18.0]);
  assert.equal(w.pass, true);
  assert.equal(w.clickCount, 0);
});
