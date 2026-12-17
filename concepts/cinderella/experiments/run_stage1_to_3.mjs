#!/usr/bin/env node
/**
 * concepts/cinderella/experiments/run_stage1_to_3.mjs — Reproducible Stage 0–5 + Round-3 Experiment Suite (`core`)
 *
 * Self-contained on branch `core` (zero recordings, zero personal identifiers):
 *   - Stage 0: Differential Mirror clean baseline + preserved failed v0 formulas (`H1-v0`, `H3-v0`).
 *   - Stage 1 & 2: Retrodicts all 4 historical listening paradox quadrants (including Rayleigh Speckle L1 rescue).
 *   - Stage 2b (Round 2): Causal Forward Temporal Masking (`8..26 ms` shadow vs `115 ms` recovered pause) +
 *     `82 ms` Shared-Prefix Retroactive Splice Discontinuity vs Gentle Continuation.
 *   - Stage 3 & 3b (Round 3): Active self-falsification breaking single-axis models H1, H3, H5, pure-envelope models,
 *     25 ms macro-envelope Common-Fate (`H3-v1b`), and raw 1D full-band `Air-Caress` (`d3/d1` f^3 Paper-Tube Paradox),
 *     while separating Kawaii H1-Locked Silk Huskiness from 62 Hz Fastl Gargle, 100 Hz Hop Sparks, and Unlocked Hiss Veils.
 *   - Stage 4 & 5: Generalization across unseen engines (`Hitofude` 24 kHz WAV + `KOE1` `.koe`) + M6/GALLERIA Batch Triage.
 */

import assert from "node:assert/strict";
import { measureAirCaress1D } from "../../../src/air_caress.mjs";
import { synthCarbonKoe } from "../../../src/engines/carbon_koe.mjs";
import { HARUKO_PRESETS, synthHaruko } from "../../../src/engines/haruko.mjs";
import { makeHitofude, PRESETS as KUSANAGI_PRESETS } from "../../../src/engines/hitofude.mjs";
import { encodeWav } from "../../../src/wav.mjs";
import { buildSyntheticDemoBatch, triageBatch } from "../ear/batch_triage.mjs";
import { decodeFs01, encodeFs01, fftRadix2 } from "../ear/fs01_mini.mjs";
import {
  WORK_SR,
  analyzeAuditoryFrontend,
  computeFiveModels,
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

// Stage 0: Differential Mirror
const refHaruko = Float64Array.from(synthHaruko(SENTENCE_A, { ...HARUKO_PRESETS.haruko, seed: 42 }).samples);
const singleRef = inspectSingle({ samples: refHaruko, sr: WORK_SR });
assert.equal(singleRef.likely_noticed.length, 0);
assert.equal(singleRef.stream_segregation_risk.length, 0);
assert.ok(singleRef.diagnostics.falsified_H1_v0_linearAmpMedianD < 1.35 && singleRef.models.dModel.medianD > 1.70);
assert.ok(singleRef.diagnostics.falsified_H3_v0_cvNaiveLagWindows >= 3);

// Stage 1 & 2: 4-Quadrant Retrodiction
const fsBytes = encodeFs01(refHaruko);
const fsDefault = decodeFs01(fsBytes, { seed: 108, residualScale: 1.0 });
const fsReseed = decodeFs01(fsBytes, { seed: 345, residualScale: 1.0 });
const fsAtoms = decodeFs01(fsBytes, { seed: 108, residualScale: 0.0 });
const fsResid = Float64Array.from(fsDefault, (v, i) => v - fsAtoms[i]);

const q1SubCut = surgicalBandGain(refHaruko, {
  loHz: 80, hiHz: 165, gainLinear: Math.pow(10, -18 / 20), startFrac: 0.2, endFrac: 0.55,
});
const resQ1Sub = inspectPair({ samples: refHaruko, sr: WORK_SR }, { samples: q1SubCut, sr: WORK_SR });
assert.equal(resQ1Sub.likely_noticed.length, 0);
assert.ok(resQ1Sub.likely_unnoticed.length > 0);

const fsWhisperA = Float64Array.from(fsAtoms, (v, i) => 0.32 * v + 2.1 * fsResid[i]);
const fsReseedResid = Float64Array.from(fsReseed, (v, i) => v - fsAtoms[i]);
const fsWhisperB = Float64Array.from(fsAtoms, (v, i) => 0.32 * v + 2.1 * fsReseedResid[i]);
const resQ1Seed = inspectPair({ samples: fsWhisperA, sr: WORK_SR }, { samples: fsWhisperB, sr: WORK_SR });
assert.ok(resQ1Seed.summary.waveCorr < 0.90);
assert.equal(resQ1Seed.likely_noticed.length, 0);
assert.ok(resQ1Seed.likely_unnoticed.length > 0);

const d60 = Math.round(0.060 * WORK_SR);
const fsSlip60 = Float64Array.from(fsAtoms, (v, i) => v + fsResid[(i - d60 + fsResid.length) % fsResid.length]);
const resQ2Slip = inspectPair({ samples: fsDefault, sr: WORK_SR }, { samples: fsSlip60, sr: WORK_SR });
assert.ok(resQ2Slip.summary.longTermSpectrumMaeDb < 0.15);
assert.ok(resQ2Slip.stream_segregation_risk.length > 0);
assert.ok(resQ2Slip.likely_noticed.some((x) => x.kind === "intermittent_residual_contact"));

// Round 2a: 82 ms identical prefix crossover
const prefix82 = Math.round(0.082 * WORK_SR);
const q2GentlePrefix = Float64Array.from(refHaruko);
for (let i = prefix82; i < q2GentlePrefix.length; i++) {
  const ramp = Math.min(1.0, (i - prefix82) / (0.045 * WORK_SR));
  q2GentlePrefix[i] *= 1.0 + 0.08 * ramp;
}
for (let i = prefix82 + 9600; i < Math.min(q2GentlePrefix.length, prefix82 + 10656); i++) q2GentlePrefix[i] = 0.0;
const resQ2Gentle = inspectPair({ samples: refHaruko, sr: WORK_SR }, { samples: q2GentlePrefix, sr: WORK_SR });
assert.ok(Math.abs(resQ2Gentle.summary.sharedPrefixMs - 82.0) < 1.0);
assert.ok(resQ2Gentle.likely_noticed.some((x) => x.kind === "barcode_vacuum_cut" || x.kind === "unresolved_dirac_glitch"));
assert.ok(resQ2Gentle.insufficient_evidence.some((x) => x.kind === "shared_prefix_retroactive_context"));

const q2AbruptCrossover = Float64Array.from(refHaruko);
for (let i = prefix82; i < q2AbruptCrossover.length; i++) {
  q2AbruptCrossover[i] = refHaruko[Math.min(refHaruko.length - 1, i + Math.round(0.32 * WORK_SR))];
}
const resQ2Abrupt = inspectPair({ samples: refHaruko, sr: WORK_SR }, { samples: q2AbruptCrossover, sr: WORK_SR });
assert.ok(resQ2Abrupt.likely_noticed.some((x) => x.kind === "retroactive_splice_discontinuity"));

// Round 2b: Causal Forward Temporal Masking
const fwdRef = new Float64Array(Math.round(0.42 * WORK_SR));
const vowelEnd = Math.round(0.18 * WORK_SR);
for (let i = 0; i < vowelEnd; i++) {
  const t = i / WORK_SR;
  const env = Math.min(1.0, i / (0.015 * WORK_SR)) * Math.min(1.0, (vowelEnd - i) / (0.005 * WORK_SR));
  fwdRef[i] = env * (0.36 * Math.sin(2 * Math.PI * 220 * t) + 0.24 * Math.sin(2 * Math.PI * 1100 * t));
}
const fwdShadowCand = Float64Array.from(fwdRef);
const fwdExposedCand = Float64Array.from(fwdRef);
const echoLen = Math.round(0.018 * WORK_SR);
const sShadow = vowelEnd + Math.round(0.008 * WORK_SR);
const sExposed = vowelEnd + Math.round(0.115 * WORK_SR);
for (let k = 0; k < echoLen; k++) {
  const t = k / WORK_SR;
  const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * k) / echoLen);
  const echo = w * 0.008 * Math.sin(2 * Math.PI * 1100 * t);
  fwdShadowCand[sShadow + k] += echo;
  fwdExposedCand[sExposed + k] += echo;
}
const resFwdShadow = inspectPair({ samples: fwdRef, sr: WORK_SR }, { samples: fwdShadowCand, sr: WORK_SR });
const resFwdExposed = inspectPair({ samples: fwdRef, sr: WORK_SR }, { samples: fwdExposedCand, sr: WORK_SR });
assert.equal(resFwdShadow.likely_noticed.length, 0);
assert.ok(resFwdShadow.likely_unnoticed.length > 0);
assert.ok(resFwdExposed.likely_noticed.length > 0);

const resQ3Atoms = inspectSingle({ samples: fsAtoms, sr: WORK_SR });
assert.ok(resQ3Atoms.stream_segregation_risk.some((x) => x.kind === "paper_tube_aperiodic_starvation"));

// Stage 3 & Round 3: Kawaii Silk Huskiness vs Dirty 62 Hz Gargle vs 100 Hz Hop Spark vs Static Hiss Veil
const kawaiiSilk = new Float64Array(refHaruko.length);
const dirtyGargle = new Float64Array(refHaruko.length);
const hop100Hiss = new Float64Array(refHaruko.length);
const unmodVeil = new Float64Array(refHaruko.length);
let envLP = 0, low1 = 0, low2 = 0, lcg = 77777, hp1 = 0, hp2 = 0, mud = 0;
const aEnv = 1 - Math.exp((-2 * Math.PI * 18) / WORK_SR);
const a250 = 1 - Math.exp((-2 * Math.PI * 280) / WORK_SR);
const a3500 = 1 - Math.exp((-2 * Math.PI * 3600) / WORK_SR);
const a900 = 1 - Math.exp((-2 * Math.PI * 950) / WORK_SR);

for (let i = 0; i < refHaruko.length; i++) {
  const x = refHaruko[i];
  envLP += aEnv * (Math.abs(x) - envLP);
  low1 += a250 * (x - low1); low2 += a250 * (low1 - low2);
  const gate = Math.max(0.15, Math.min(1.85, 0.85 + 0.95 * Math.tanh(1.6 * (low2 / Math.max(1e-5, envLP)))));
  lcg = (Math.imul(lcg, 1664525) + 1013904223) >>> 0;
  const wn = lcg / 2147483648.0 - 1.0;
  hp1 += a3500 * (wn - hp1); hp2 += a3500 * (hp1 - hp2);
  const silkHi = wn - hp2;
  mud += a900 * (wn - mud);

  kawaiiSilk[i] = 0.92 * x + 0.34 * envLP * gate * silkHi;
  dirtyGargle[i] = 0.92 * x + envLP * (1 + 0.88 * Math.sin((2 * Math.PI * 62 * i) / WORK_SR)) * (0.20 * silkHi + 0.28 * mud);
  hop100Hiss[i] = 0.92 * x + 0.34 * envLP * ((i % 480) < 160 ? 1.55 : 0.72) * silkHi;
  unmodVeil[i] = 0.92 * x + 0.34 * envLP * silkHi;
}

// Prove the raw 1D Air-Caress f^3 derivative paradox: dead paper-tube scores >= 85% while kawaii silk drops < 45%!
const caressPaperTube = measureAirCaress1D(Float32Array.from(fsAtoms), WORK_SR);
const caressKawaiiSilk = measureAirCaress1D(Float32Array.from(kawaiiSilk), WORK_SR);
assert.ok(caressPaperTube.caressScorePct >= 85 && caressKawaiiSilk.caressScorePct < 45);

// Glassbox v0.3 cleanly separates all four identical-macro-envelope breath regimes!
const inspKawaii = inspectSingle({ samples: kawaiiSilk, sr: WORK_SR });
assert.equal(inspKawaii.likely_noticed.length, 0);
assert.equal(inspKawaii.stream_segregation_risk.length, 0);
assert.ok(inspKawaii.insufficient_evidence.some((x) => x.kind === "kawaii_silk_husky_candidate"));
assert.ok(inspKawaii.models.modulationModel.mucosalSub3kAccRatio <= 0.58);

const inspGargle = inspectSingle({ samples: dirtyGargle, sr: WORK_SR });
assert.ok(inspGargle.likely_noticed.some((x) => x.kind === "fastl_roughness_gargle_distortion"));

const inspHop100 = inspectSingle({ samples: hop100Hiss, sr: WORK_SR });
assert.ok(inspHop100.likely_noticed.some((x) => x.kind === "frame_hop_100hz_modulation_spark"));

const inspVeil = inspectSingle({ samples: unmodVeil, sr: WORK_SR });
assert.ok(inspVeil.stream_segregation_risk.some((x) => x.kind === "aperiodic_glottal_unlock_veil"));

// Earlier single-axis falsifications
const mDefault = computeFiveModels(analyzeAuditoryFrontend(fsDefault));
const mSlip60 = computeFiveModels(analyzeAuditoryFrontend(fsSlip60));
assert.ok(Math.abs(mSlip60.dModel.medianD - mDefault.dModel.medianD) < 0.35);
assert.ok(Math.abs(mSlip60.fateModel.bestLagMs - mDefault.fateModel.bestLagMs) >= 45);

const advWarble = Float64Array.from(refHaruko, (v, i) => v * (1.0 + 0.62 * Math.sin((2 * Math.PI * 24.0 * i) / WORK_SR)));
assert.ok(Math.abs(computeFiveModels(analyzeAuditoryFrontend(advWarble)).fateModel.bestLagMs) <= 10);
assert.ok(inspectSingle({ samples: advWarble, sr: WORK_SR }).likely_noticed.some((x) => x.kind === "periodic_warble_distortion"));

const mRef = computeFiveModels(analyzeAuditoryFrontend(refHaruko));
const mGentle = computeFiveModels(analyzeAuditoryFrontend(q2GentlePrefix));
assert.ok(mGentle.gridModel.strfContrastDb >= mRef.gridModel.strfContrastDb * 0.95);

const f0Low = makeHitofude("だんす", { ...KUSANAGI_PRESETS.toiki, hz: 225, seed: 7 });
const f0High = makeHitofude("だ'んす", { ...KUSANAGI_PRESETS.toiki, hz: 285, seed: 7 });
const resPitchFlip = inspectPair(
  { samples: f0Low.samples || f0Low, sr: f0Low.sr || 24000 },
  { samples: f0High.samples || f0High, sr: f0High.sr || 24000 }
);
assert.ok(resPitchFlip.summary.p75F0ShiftSt >= 1.8);
assert.ok(resPitchFlip.insufficient_evidence.some((x) => x.kind === "lexical_pitch_accent_context_required"));

// Stage 4 & 5: Unseen engines + M6/GALLERIA Distributed Batch Triage
const kusaRaw = makeHitofude(SENTENCE_B, { ...KUSANAGI_PRESETS.toiki, seed: 99 });
assert.equal(inspectSingle(encodeWav(kusaRaw.samples || kusaRaw, kusaRaw.sr || 24000)).likely_noticed.length, 0);

const ckA = synthCarbonKoe(SENTENCE_B, { frontend: "kusanagi", seed: 55 });
assert.equal(inspectSingle(ckA.koeBytes).models.dModel.paperTubeStarved, false);

const batchSummary = triageBatch(buildSyntheticDemoBatch());
assert.equal(batchSummary.counts.SKIP_KAWANNE, 2);
assert.equal(batchSummary.counts.REJECT_OVERPOLISHED_OR_SPLIT, 3);
assert.equal(batchSummary.counts.REJECT_ARTIFACT, 1);
assert.equal(batchSummary.counts.ROUTE_HUMAN_OR_LIVE_ABX, 2);

console.log(
  JSON.stringify(
    {
      ok: true,
      branch: "core",
      version: "cinderella-v0.3",
      airCaressPaperTubeParadox: {
        paperTubePct: caressPaperTube.caressScorePct,
        kawaiiSilkPct: caressKawaiiSilk.caressScorePct,
      },
      kawaiiVsDirtyModulation: {
        kawaiiF0HalfCorr: inspKawaii.models.modulationModel.f0HalfCorr,
        gargleFastlRoughness: inspGargle.models.modulationModel.fastlRoughness,
        hop100Spike: inspHop100.models.modulationModel.hop100Spike,
        veilF0HalfCorr: inspVeil.models.modulationModel.f0HalfCorr,
      },
      batchTriageCounts: batchSummary.counts,
      abxSlotSavingsPct: batchSummary.abxSlotSavingsPct,
    },
    null,
    2
  )
);
