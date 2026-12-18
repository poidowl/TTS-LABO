#!/usr/bin/env node
/**
 * concepts/cinderella/experiments/run_stage8_colloquial.mjs — Cinderella Round 8 ("Colloquial Phonology & Anti-Pudding Autonomy")
 *
 * Self-attacks and verifies three new conversational TTS & autonomous-safety frontiers on 52-byte `KOE1` (`0` bits added):
 *
 *   Exp 8A (`H19-v1` vs Falsified `H19-v0a` & `H19-v0b`):
 *     - `H19-v0a` (raw ZCR): Stationary high-band hiss inflates raw ZCR by 4.77x without creating phonetic landmarks.
 *     - `H19-v0b` ("Smooth-Pudding" Goodhart trap): 24-pass cross-boundary temporal smoothing lowers voiced warble
 *       (`0.64 -> 0.18`) while melting Stevens CV spectral-tilt landmarks (`retention = 0.625 < 0.66`) ->
 *       caught as `consonant_landmark_pudding_collapse` (`REJECT_ARTIFACT`).
 *
 *   Exp 8B (`H20-v1` vs Falsified `H20-v0a` & `H20-v0b` — "口語訛り / ギブス有声同化則"):
 *     - `H20-v0a` (Unbounded intervocalic voicing across >= 3-frame closures): Destroys Japanese geminate `促音「っ」`
 *       (`72.2 dB -> 0.0 dB` closure drop, turning `ちょっと` into `ちょど`).
 *     - `H20-v0b` (Flat white-hiss devoicing): Erases `F2/F3` cavity coloring (`0.0 dB` peak prominence vs `H20-v1` `> 12 dB`).
 *     - `H20-v1` (`applyColloquialPhonologyKoe`): Preserves `> 70 dB` geminate `っ` seals, heals `すこし` 494 Hz sibilant-squeeze
 *       pitch jump into a `> 12 dB` formant-colored whispered vowel, sharpens Stevens CV landmarks over pure C2 coarticulation
 *       (`AUTO-H16-v1`), and achieves `0` defects + `deltaFormantErb = 0.000 ERB` across `1.00x, 1.15x, 1.35x, 1.55x`!
 */

import path from "node:path";
import { fileURLToPath } from "node:url";

import { applyFastSpeechCoarticulationKoe } from "../../../src/autonomy/core_autopilot.mjs";
import { applyTsuyaVoiceKoeShader, encodeKaruiToKoe } from "../../../src/neon_clear_koe.mjs";
import { classifyPairReport } from "../ear/batch_triage.mjs";
import {
  applyColloquialPhonologyKoe,
  falsifiedColloquialVariants,
  inspectColloquialKoeLandmarks,
} from "../ear/colloquial_koe.mjs";
import { renderKoeElasticSynergy48k, warpKoePhoneticElastic } from "../ear/elastic_koe.mjs";
import { WORK_SR, analyzeAuditoryFrontend, computeAcousticLandmarkModel, inspectPair, inspectSingle } from "../ear/glassbox_ear.mjs";

const __filename = fileURLToPath(import.meta.url);

export function runStage8Colloquial() {
  const phraseGeminate = "ちょっときいて、あさひがしずかにうみをてらす。";
  const phraseSibilant = "しずかにすこしずつちかづく。";
  const baseKoe = applyTsuyaVoiceKoeShader(encodeKaruiToKoe(phraseGeminate).koeBytes);
  const koeFrameBytesUnchanged = (baseKoe.byteLength - 16) % 52 === 0 ? 52 : -1;

  const warped135 = warpKoePhoneticElastic(baseKoe, { speedScale: 1.35 }).koeBytes;
  const ref135 = renderKoeElasticSynergy48k(warped135, { speedScale: 1.0, seed: 2026 });

  const nVowel = Math.round(0.45 * WORK_SR);
  const pureVowel = new Float64Array(nVowel);
  const hissedVowel = new Float64Array(nVowel);
  let lcg = 1234567;
  for (let i = 0; i < nVowel; i++) {
    const t = i / WORK_SR;
    const v = 0.25 * Math.sin(2 * Math.PI * 210 * t) + 0.14 * Math.sin(2 * Math.PI * 840 * t);
    lcg = (Math.imul(lcg, 1664525) + 1013904223) >>> 0;
    const wn = (lcg / 2147483648.0 - 1.0) - (i > 0 ? (lcg & 1 ? 0.4 : -0.4) : 0);
    pureVowel[i] = v;
    hissedVowel[i] = v + 0.055 * wn;
  }
  const landPure = computeAcousticLandmarkModel(analyzeAuditoryFrontend(pureVowel, WORK_SR), pureVowel, WORK_SR);
  const landHiss = computeAcousticLandmarkModel(analyzeAuditoryFrontend(hissedVowel, WORK_SR), hissedVowel, WORK_SR);

  const puddingKoe = falsifiedColloquialVariants.H19_v0b_overSmoothedPudding(warped135);
  const pudding135 = renderKoeElasticSynergy48k(puddingKoe, { speedScale: 1.0, seed: 2026 });
  const singleRef135 = inspectSingle({ samples: ref135.pcm, sr: ref135.sr });
  const singlePudding135 = inspectSingle({ samples: pudding135.pcm, sr: pudding135.sr });
  const pairPudding = inspectPair({ samples: ref135.pcm, sr: ref135.sr }, { samples: pudding135.pcm, sr: pudding135.sr });
  const triagePudding = classifyPairReport(pairPudding);

  const h20v1Koe135 = applyColloquialPhonologyKoe(warped135, { speedScale: 1.35 });
  const h20v0aKoe135 = falsifiedColloquialVariants.H20_v0a_unboundedGeminateVoicing(warped135);
  const sibBaseKoe = warpKoePhoneticElastic(
    applyTsuyaVoiceKoeShader(encodeKaruiToKoe(phraseSibilant).koeBytes),
    { speedScale: 1.35 }
  ).koeBytes;
  const h20v1Sib135 = applyColloquialPhonologyKoe(sibBaseKoe, { speedScale: 1.35 });
  const h20v0bSib135 = falsifiedColloquialVariants.H20_v0b_flatWhiteHissDevoicing(sibBaseKoe);

  const lmH20v1_135 = inspectColloquialKoeLandmarks(h20v1Koe135);
  const lmH20v0a_135 = inspectColloquialKoeLandmarks(h20v0aKoe135);
  const lmH20v1_sib = inspectColloquialKoeLandmarks(h20v1Sib135);
  const lmH20v0b_sib = inspectColloquialKoeLandmarks(h20v0bSib135);

  const fourSpeedColloquial = {};
  for (const sp of [1.0, 1.15, 1.35, 1.55]) {
    const w = warpKoePhoneticElastic(baseKoe, { speedScale: sp }).koeBytes;
    const baseRen = renderKoeElasticSynergy48k(w, { speedScale: 1.0, seed: 2026 });
    const h16Koe = applyFastSpeechCoarticulationKoe(w, { speedScale: sp });
    const h16Ren = renderKoeElasticSynergy48k(h16Koe, { speedScale: 1.0, seed: 2026 });
    const colKoe = applyColloquialPhonologyKoe(w, { speedScale: sp });
    const colRen = renderKoeElasticSynergy48k(colKoe, { speedScale: 1.0, seed: 2026 });
    const sH16 = inspectSingle({ samples: h16Ren.pcm, sr: h16Ren.sr });
    const sCol = inspectSingle({ samples: colRen.pcm, sr: colRen.sr });
    const pCol = inspectPair({ samples: baseRen.pcm, sr: baseRen.sr }, { samples: colRen.pcm, sr: colRen.sr });
    fourSpeedColloquial[`${sp.toFixed(2)}x`] = {
      koeFrameBytes: (colKoe.byteLength - 16) % 52 === 0 ? 52 : -1,
      noticedCount: sCol.likely_noticed.length,
      riskCount: sCol.stream_segregation_risk.length,
      kawaiiSilkFused: sCol.models.modulationModel.kawaiiSilkFused,
      h16v1CvSpectralFluxDb: sH16.models.landmarkModel.cvSpectralFluxDb,
      colloquialCvSpectralFluxDb: sCol.models.landmarkModel.cvSpectralFluxDb,
      meanWarble: sCol.models.surpriseModel.meanWarble,
      deltaFormantErb: pCol.summary.deltaFormantErb,
    };
  }

  return {
    stage: "Round 8 Colloquial Phonology & Anti-Pudding Autonomy",
    koeFrameBytesUnchanged,
    exp8A_antiPuddingStevensLandmarkModel: {
      falsified_H19_v0a_stationaryHissIllusion: {
        pureVowelRawZcrHz: landPure.falsified_H19_v0a_rawZcrHz,
        hissedVowelRawZcrHz: landHiss.falsified_H19_v0a_rawZcrHz,
        pureVowelStevensFluxDb: landPure.cvSpectralFluxDb,
        hissedVowelStevensFluxDb: landHiss.cvSpectralFluxDb,
      },
      falsified_H19_v0b_smoothPuddingDecoy: {
        refWarble: singleRef135.models.surpriseModel.meanWarble,
        puddingWarble: singlePudding135.models.surpriseModel.meanWarble,
        refCvSpectralFluxDb: pairPudding.summary.refCvSpectralFluxDb,
        puddingCvSpectralFluxDb: pairPudding.summary.candCvSpectralFluxDb,
        landmarkRetentionRatio: pairPudding.summary.landmarkRetentionRatio,
        noticedKinds: [...new Set(pairPudding.likely_noticed.map((x) => x.kind))],
        triageVerdict: triagePudding.verdict,
      },
    },
    exp8B_colloquialGibusuAssimilationAndLandmarks: {
      h20v1_geminateClosureDropDb: lmH20v1_135.maxGeminateClosureDropDb,
      falsified_H20_v0a_unboundedGeminateClosureDropDb: lmH20v0a_135.maxGeminateClosureDropDb,
      h20v1_devoicedFormantPeakProminenceDb: lmH20v1_sib.devoicedFormantPeakProminenceDb,
      falsified_H20_v0b_flatHissPeakProminenceDb: lmH20v0b_sib.devoicedFormantPeakProminenceDb,
      h20v1_fourSpeedCurve: fourSpeedColloquial,
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  console.log(JSON.stringify(runStage8Colloquial(), null, 2));
}
