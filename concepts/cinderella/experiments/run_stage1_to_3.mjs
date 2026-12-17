#!/usr/bin/env node
/**
 * concepts/cinderella/experiments/run_stage1_to_3.mjs — Reproducible Stage 1–4 Cinderella Experiment Suite
 *
 * Zero-recording, zero-personal-data reproducible experiments on branch `Carbon`:
 *   - Stage 0 (Differential Mirror): Verifies clean procedural reference voices produce zero false-positive
 *     artifacts, while logging the falsified v0 formulations (`H1-v0` linear-amp D, `H3-v0` CV naive lag).
 *   - Stage 1 & 2: Retrodicts all 4 historical listening-vs-metric discrepancy classes on 48 kHz synthesis.
 *   - Stage 3 (Active Falsification): Synthesizes 4 adversarial stimuli engineered to BREAK single-axis
 *     hypotheses H1, H3, H5, and pure-envelope models, plus tests unseen-engine generalization
 *     (Haruko -> Hitofude/Kusanagi & KOE1 `.koe` binary scores).
 *   - Stage 4: Verifies `ear/glassbox_ear.mjs` (`inspectSingle` & `inspectPair`) outputs all 4 diagnostic
 *     buckets (`likely_noticed`, `likely_unnoticed`, `stream_segregation_risk`, `insufficient_evidence`).
 */

import assert from "node:assert/strict";
import { synthCarbonKoe } from "../../../src/engines/carbon_koe.mjs";
import { HARUKO_PRESETS, synthHaruko } from "../../../src/engines/haruko.mjs";
import { makeHitofude, PRESETS as KUSANAGI_PRESETS } from "../../../src/engines/hitofude.mjs";
import { encodeWav } from "../../../src/wav.mjs";
import { decodeFs01, encodeFs01 } from "../../live/fs01_d_metric.mjs";
import {
  WORK_SR,
  analyzeAuditoryFrontend,
  computeFiveModels,
  fftRadix2,
  inspectPair,
  inspectSingle,
} from "../ear/glassbox_ear.mjs";

const SENTENCE_A = "あのね、ちょっときいて？せんせいは、にゅーすをみていました。";
const SENTENCE_B = "あさひがしずかにうみをてらす。";

function surgicalBandGain(samples, { loHz, hiHz, gainLinear, startFrac = 0.0, endFrac = 1.0 }) {
  const out = Float64Array.from(samples);
  const N = 2048, H = 512;
  const hann = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const acc = new Float64Array(samples.length + N);
  const wsum = new Float64Array(samples.length + N);
  const re = new Float64Array(N), im = new Float64Array(N);
  const binHz = WORK_SR / N;
  const iStart = Math.floor(samples.length * startFrac);
  const iEnd = Math.floor(samples.length * endFrac);

  for (let pos = 0; pos + N <= samples.length; pos += H) {
    re.fill(0); im.fill(0);
    for (let i = 0; i < N; i++) re[i] = samples[pos + i] * hann[i];
    if (pos >= iStart && pos <= iEnd) {
      fftRadix2(re, im, false);
      for (let k = 1; k < N >> 1; k++) {
        const f = k * binHz;
        if (f >= loHz && f < hiHz) {
          re[k] *= gainLinear; im[k] *= gainLinear;
          re[N - k] *= gainLinear; im[N - k] *= gainLinear;
        }
      }
      fftRadix2(re, im, true);
    }
    for (let i = 0; i < N; i++) {
      acc[pos + i] += re[i] * hann[i];
      wsum[pos + i] += hann[i] * hann[i];
    }
  }
  for (let i = iStart; i < Math.min(iEnd, samples.length); i++) {
    if (wsum[i] > 0.2) out[i] = acc[i] / wsum[i];
  }
  return out;
}

// ============================================================================
// STAGE 0: Differential Mirror (Clean Baseline Sanity + Failed v0 Preservation)
// ============================================================================
const refHaruko = Float64Array.from(synthHaruko(SENTENCE_A, { ...HARUKO_PRESETS.haruko, seed: 42 }).samples);
const singleRef = inspectSingle({ samples: refHaruko, sr: WORK_SR });
assert.equal(singleRef.likely_noticed.length, 0, "Clean Haruko baseline must produce 0 artifact notices");
assert.equal(singleRef.stream_segregation_risk.length, 0, "Clean Haruko baseline must produce 0 stream-segregation flags");
assert.ok(
  singleRef.diagnostics.falsified_H1_v0_linearAmpMedianD < 1.35 && singleRef.models.dModel.medianD > 1.70,
  "Preserves H1-v0 linear-amplitude collapse vs H1-v1 cochlear dB recovery"
);
assert.ok(
  singleRef.diagnostics.falsified_H3_v0_cvNaiveLagWindows >= 3,
  "Preserves H3-v0 CV consonant-lead false positives"
);

// ============================================================================
// STAGE 1 & 2: Retrodicting the 4 Historical Discrepancy Classes
// ============================================================================
const fsBytes = encodeFs01(refHaruko);
const fsDefault = decodeFs01(fsBytes, { seed: 108, residualScale: 1.0 });
const fsReseed = decodeFs01(fsBytes, { seed: 345, residualScale: 1.0 });
const fsAtoms = decodeFs01(fsBytes, { seed: 108, residualScale: 0.0 });
const fsResid = Float64Array.from(fsDefault, (v, i) => v - fsAtoms[i]);

// Case 1A ("かわんねーーー"): -18 dB sub-band cut (80-165 Hz) simultaneously masked by voiced F0/F1
const q1SubCut = surgicalBandGain(refHaruko, {
  loHz: 80,
  hiHz: 165,
  gainLinear: Math.pow(10, -18 / 20),
  startFrac: 0.2,
  endFrac: 0.55,
});
const resQ1Sub = inspectPair({ samples: refHaruko, sr: WORK_SR }, { samples: q1SubCut, sr: WORK_SR });
assert.equal(resQ1Sub.likely_noticed.length, 0);
assert.ok(resQ1Sub.likely_unnoticed.length > 0, "Masked sub-165Hz edit must fall in likely_unnoticed");

// Case 1B ("かわんねーーー"): Whisper-regime FS01 residual random-phase reseed (low Wave-r ~0.70, 0 noticed differences)
const fsWhisperA = Float64Array.from(fsAtoms, (v, i) => 0.32 * v + 2.1 * fsResid[i]);
const fsReseedResid = Float64Array.from(fsReseed, (v, i) => v - fsAtoms[i]);
const fsWhisperB = Float64Array.from(fsAtoms, (v, i) => 0.32 * v + 2.1 * fsReseedResid[i]);
const resQ1Seed = inspectPair({ samples: fsWhisperA, sr: WORK_SR }, { samples: fsWhisperB, sr: WORK_SR });
assert.ok(resQ1Seed.summary.waveCorr < 0.90, `Expected low Wave-r on whisper reseed, got ${resQ1Seed.summary.waveCorr}`);
assert.equal(resQ1Seed.likely_noticed.length, 0);
assert.ok(resQ1Seed.likely_unnoticed.length > 0);

// Case 2A (Blind Spot): 60 ms circular residual delay -> small global raw MAE, immediate stream-segregation & noticed flag!
const d60 = Math.round(0.060 * WORK_SR);
const fsSlip60 = Float64Array.from(fsAtoms, (v, i) => v + fsResid[(i - d60 + fsResid.length) % fsResid.length]);
const resQ2Slip = inspectPair({ samples: fsDefault, sr: WORK_SR }, { samples: fsSlip60, sr: WORK_SR });
assert.ok(resQ2Slip.summary.longTermSpectrumMaeDb < 0.15, `Expected ~0 dB long-term spectrum MAE on circular 60ms delay, got ${resQ2Slip.summary.longTermSpectrumMaeDb}`);
assert.ok(resQ2Slip.stream_segregation_risk.length > 0);
assert.ok(resQ2Slip.likely_noticed.some((x) => x.kind === "intermittent_residual_contact"));

// Case 2B (Identical 82 ms prefix + <20 ms all-band digital vacuum splice inside steady voiced spans)
const q2Splice = Float64Array.from(refHaruko);
const prefix82 = Math.round(0.082 * WORK_SR);
const feRef = analyzeAuditoryFrontend(refHaruko);
// Pick two high-energy voiced frame centers well after 82 ms so the V-notch lands inside active vowels
const voicedPeaks = [];
for (let f = 30; f < feRef.nFrames - 20; f += 40) {
  if (feRef.frameEnergy[f] > feRef.maxEnergy * 0.15 && feRef.f0TrackHz[f] > 100) {
    voicedPeaks.push(f * Math.round(0.005 * WORK_SR));
    if (voicedPeaks.length === 2) break;
  }
}
for (const pos of voicedPeaks) {
  for (let i = pos; i < Math.min(q2Splice.length, pos + Math.round(0.022 * WORK_SR)); i++) q2Splice[i] = 0.0;
}
const resQ2Splice = inspectPair({ samples: refHaruko, sr: WORK_SR }, { samples: q2Splice, sr: WORK_SR });
assert.ok(resQ2Splice.likely_noticed.some((x) => x.kind === "barcode_vacuum_cut" || x.kind === "unresolved_dirac_glitch"));
assert.ok(resQ2Splice.insufficient_evidence.some((x) => x.kind === "shared_prefix_retroactive_context"));

// Case 3 (Over-Polishing / Paper-Tube): Atoms-only increases Wave-r with original, yet triggers stream_segregation_risk!
const resQ3Atoms = inspectSingle({ samples: fsAtoms, sr: WORK_SR });
assert.ok(resQ3Atoms.stream_segregation_risk.some((x) => x.kind === "paper_tube_aperiodic_starvation"));

// Case 4 (Charming Husky Breath vs Ugly Clicks/Warble):
const breathyCharm = Float64Array.from(refHaruko);
let lcg = 77777, lp = 0;
for (let i = 0; i < breathyCharm.length; i++) {
  lcg = (Math.imul(lcg, 1664525) + 1013904223) >>> 0;
  const wn = lcg / 2147483648.0 - 1.0;
  lp = 0.35 * lp + 0.65 * wn;
  breathyCharm[i] = breathyCharm[i] * 0.93 + (wn - lp) * (0.14 * Math.abs(breathyCharm[i]));
}
const inspCharm = inspectSingle({ samples: breathyCharm, sr: WORK_SR });
assert.equal(inspCharm.likely_noticed.length, 0, "Envelope-locked husky breath stays free of ugly artifact notices");
assert.equal(inspCharm.stream_segregation_risk.length, 0, "Envelope-locked husky breath fuses into a single vocal object");
assert.ok(inspCharm.insufficient_evidence.some((x) => x.kind === "aesthetic_preference_uncalibrated"));

// ============================================================================
// STAGE 3: Active Self-Falsification (Breaking Single-Axis Hypotheses H1..H5!)
// ============================================================================

// Adversary A1 (Breaks H1 `D_aud` alone): 60 ms residual delay leaves median D_aud almost unchanged!
const mDefault = computeFiveModels(analyzeAuditoryFrontend(fsDefault));
const mSlip60 = computeFiveModels(analyzeAuditoryFrontend(fsSlip60));
const h1DeltaDOnSlip = Math.abs(mSlip60.dModel.medianD - mDefault.dModel.medianD);
assert.ok(h1DeltaDOnSlip < 0.35, `FALSIFIED H1-alone: D_aud shift (${h1DeltaDOnSlip}) is small under 60ms residual slip!`);
assert.ok(Math.abs(mSlip60.fateModel.bestLagMs - mDefault.fateModel.bestLagMs) >= 45, "H3 rescues H1 failure");

// Adversary A2 (Breaks H3 `Common-Fate` alone): Envelope-locked 24 Hz warble keeps 0 ms common-fate lag,
// yet destroys vocal naturalness -> caught by H4 warble distortion!
const advWarble = Float64Array.from(refHaruko, (v, i) => v * (1.0 + 0.62 * Math.sin((2 * Math.PI * 24.0 * i) / WORK_SR)));
const mWarble = computeFiveModels(analyzeAuditoryFrontend(advWarble));
assert.ok(Math.abs(mWarble.fateModel.bestLagMs) <= 10, "FALSIFIED H3-alone: Common-Fate lag stays ~0ms under locked warble!");
const inspWarble = inspectSingle({ samples: advWarble, sr: WORK_SR });
assert.ok(inspWarble.likely_noticed.some((x) => x.kind === "periodic_warble_distortion"), "H4 rescues H3 failure");

// Adversary A3 (Breaks H5 `GridSTRF` contrast alone): Digital vacuum cuts DO NOT reduce STRF contrast!
const mRef = computeFiveModels(analyzeAuditoryFrontend(refHaruko));
const mSplice = computeFiveModels(analyzeAuditoryFrontend(q2Splice));
assert.ok(mSplice.gridModel.strfContrastDb >= mRef.gridModel.strfContrastDb * 0.95, "FALSIFIED H5-alone: Raw STRF contrast fails to penalize sharp cuts!");

// Adversary A4 (Breaks pure spectral-envelope invariance): Pitch-accent flip on identical kana ("ダンス" vs "たんす", Ariga & Hirose 2026)
const f0Low = makeHitofude("だんす", { ...KUSANAGI_PRESETS.toiki, hz: 225, seed: 7 });
const f0High = makeHitofude("だ'んす", { ...KUSANAGI_PRESETS.toiki, hz: 285, seed: 7 });
const resPitchFlip = inspectPair(
  { samples: f0Low.samples || f0Low, sr: f0Low.sr || 24000 },
  { samples: f0High.samples || f0High, sr: f0High.sr || 24000 }
);
assert.ok(resPitchFlip.summary.p75F0ShiftSt >= 1.8);
assert.ok(resPitchFlip.insufficient_evidence.some((x) => x.kind === "lexical_pitch_accent_context_required"));

// ============================================================================
// STAGE 3b & 4: Unseen Engine & Format Generalization (Hitofude/Kusanagi WAV + KOE1 `.koe`)
// ============================================================================
const kusaRaw = makeHitofude(SENTENCE_B, { ...KUSANAGI_PRESETS.toiki, seed: 99 });
const kusaSamples = kusaRaw.samples || kusaRaw;
const kusaSr = kusaRaw.sr || 24000;
const inspKusa = inspectSingle(encodeWav(kusaSamples, kusaSr));
assert.equal(inspKusa.likely_noticed.length, 0);

const ckA = synthCarbonKoe(SENTENCE_B, { frontend: "kusanagi", seed: 55 });
const inspKoe = inspectSingle(ckA.koeBytes);
assert.equal(inspKoe.models.dModel.paperTubeStarved, false);
const inspKoeSameSeed = inspectPair(ckA.koeBytes, ckA.koeBytes, { seed: 55 });
assert.equal(inspKoeSameSeed.summary.waveCorr, 1.0);
assert.equal(inspKoeSameSeed.likely_noticed.length, 0);

const tinyClip = refHaruko.subarray(0, Math.round(0.080 * WORK_SR));
const inspTiny = inspectSingle({ samples: tinyClip, sr: WORK_SR });
assert.ok(inspTiny.insufficient_evidence.some((x) => x.kind === "short_active_support"));

const report = {
  ok: true,
  stage0_differential_mirror_failures_preserved: {
    H1_v0_linear_amp_medianD: singleRef.diagnostics.falsified_H1_v0_linearAmpMedianD,
    H1_v1_cochlear_db_medianD: singleRef.models.dModel.medianD,
    H3_v0_cv_naive_false_positive_windows: singleRef.diagnostics.falsified_H3_v0_cvNaiveLagWindows,
    H3_v1_global_lag_ms: singleRef.models.fateModel.bestLagMs,
  },
  stage1_2_retrodiction: {
    Q1_sub165Hz_18dB_masked: {
      rawGlobalMaeDb: resQ1Sub.summary.rawGlobalMaeDb,
      maskedGlobalMaeDb: resQ1Sub.summary.maskedGlobalMaeDb,
      noticedCount: resQ1Sub.likely_noticed.length,
      unnoticedBlocks: resQ1Sub.likely_unnoticed.length,
    },
    Q1_fs01_reseed: {
      waveCorr: resQ1Seed.summary.waveCorr,
      noticedCount: resQ1Seed.likely_noticed.length,
      unnoticedBlocks: resQ1Seed.likely_unnoticed.length,
    },
    Q2_60ms_residual_slip: {
      longTermSpectrumMaeDb: resQ2Slip.summary.longTermSpectrumMaeDb,
      rawGlobalMaeDb: resQ2Slip.summary.rawGlobalMaeDb,
      lagDeltaMs: resQ2Slip.summary.commonFateLagDeltaMs,
      segregationRisks: resQ2Slip.stream_segregation_risk.length,
    },
    Q3_atoms_only_paper_tube: {
      medianD: resQ3Atoms.models.dModel.medianD,
      airCoreGapDb: resQ3Atoms.models.fateModel.airCoreGapDb,
      segregationKind: resQ3Atoms.stream_segregation_risk[0]?.kind,
    },
    Q4_charming_husky_fused: {
      noticedArtifacts: inspCharm.likely_noticed.length,
      segregationRisks: inspCharm.stream_segregation_risk.length,
      preferenceGuard: inspCharm.insufficient_evidence[0]?.kind,
    },
  },
  stage3_active_falsification: {
    H1_broken_by_60ms_slip: { deltaMedianD: Number(h1DeltaDOnSlip.toFixed(4)), rescuedByH3LagMs: mSlip60.fateModel.bestLagMs },
    H3_broken_by_locked_24Hz_warble: { lagMs: mWarble.fateModel.bestLagMs, rescuedByH4Warble: mWarble.surpriseModel.meanWarble },
    H5_broken_by_barcode_chopper: {
      refStrfDb: mRef.gridModel.strfContrastDb,
      choppedStrfDb: mSplice.gridModel.strfContrastDb,
    },
    pure_envelope_broken_by_f0_flip: { p75F0ShiftSt: resPitchFlip.summary.p75F0ShiftSt },
  },
  stage4_unseen_engines_and_koe: {
    hitofudeWavMedianD: inspKusa.models.dModel.medianD,
    koe1DirectMedianD: inspKoe.models.dModel.medianD,
    shortClipInsufficientFlagged: true,
  },
};

console.log(JSON.stringify(report, null, 2));
