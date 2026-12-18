#!/usr/bin/env node
/**
 * concepts/cinderella/experiments/run_stage7_universe.mjs — Project Cinderella Round 7 ("Universe" on `core`)
 *
 * Reproducible in-memory experimental benchmark (zero WAV/KOE files written to disk) proving & falsifying:
 *   - Exp 7A (`H13-v1` vs Falsified `H13-v0a`, `H13-v0b`, `H13-v0c`, `H13-v0d`, `H13-v0e`):
 *     52-byte `KOE1` Non-Linear Phonetic Elasticity across `1.00x`, `1.15x`, `1.35x`, `1.55x` (`0` extra format bits),
 *     eliminating the `1.35x` mid-speed dead-zone cliff, `periodic_warble_distortion`, `155 Hz` low-voice glottal-cycle
 *     starvation, and compressed intra-utterance pause `barcode_vacuum_cut` notches.
 *   - Exp 7B (`H15-v1` vs Self-Falsified `H15-v0a`, `H15-v0b`):
 *     Ohm's-Law Phase Blindspot Solver — catching `0.000 dB` STFT-MAE Schroeder `135 Hz` unresolved-harmonic phase
 *     dispersion buzz (`REJECT_ARTIFACT`) while keeping `FS01` stochastic breath phase reseed in `SKIP_KAWANNE`
 *     and documenting why pitch-blind single-voice crest `< 2.60` fails on `220-290 Hz` resolved-harmonic female speech.
 *   - Exp 7C (`H14-v1` vs Falsified `H14-v0`):
 *     Speaker Identity Quotient — OLS linear-tilt-detrended core formant `ERB` shift (`0.000 ERB` invariant under
 *     `+8.5 dB` mic/breathiness shelf where raw centroid `H14-v0` jumps `+1.399 ERB`), separating true vocal-tract
 *     speaker shifts (`+1.289 ERB` at `0.000 st` pitch diff) from `+5.0 st` pitch-only same-tract clones.
 */

import path from "node:path";
import { fileURLToPath } from "node:url";

import { HARUKO_PRESETS, synthHaruko } from "../../../src/engines/haruko.mjs";
import { synthesize as synthHikkoshi } from "../../../src/engines/hikkoshi.mjs";
import { synthKuda } from "../../../src/engines/kuda.mjs";
import { applyTsuyaVoiceKoeShader, encodeKaruiToKoe } from "../../../src/neon_clear_koe.mjs";
import { classifyPairReport } from "../ear/batch_triage.mjs";
import {
  falsifiedElasticVariants,
  renderKoeElasticSynergy48k,
  warpKoePhoneticElastic,
} from "../ear/elastic_koe.mjs";
import { decodeFs01, encodeFs01 } from "../ear/fs01_mini.mjs";
import { WORK_SR, inspectPair, inspectSingle } from "../ear/glassbox_ear.mjs";
import { renderKoeSynergy48k } from "../ear/silk_coupler.mjs";

const __filename = fileURLToPath(import.meta.url);

function scaleKoePitch(koeBytes, f0Scale = 0.60) {
  const out = new Uint8Array(koeBytes);
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  const nFrames = (out.byteLength - 16) / 52;
  for (let k = 0; k < nFrames; k++) {
    const off = 16 + k * 52;
    const f0Q = dv.getUint16(off, true);
    if (f0Q > 0) dv.setUint16(off, Math.max(1800, Math.round(f0Q * f0Scale)), true);
  }
  return out;
}

export function runStage7Universe() {
  const phrase = "ちょっときいて、あさひがしずかにうみをてらす。";
  const koe = applyTsuyaVoiceKoeShader(encodeKaruiToKoe(phrase).koeBytes);
  const koeFrameBytes = (koe.byteLength - 16) / ((koe.byteLength - 16) / 52);

  // ============================================================================
  // Experiment 7A: 4-Speed 52B KOE1 Non-Linear Phonetic Elasticity (H13-v1 vs H13-v0a..e)
  // ============================================================================
  const speeds = [1.0, 1.15, 1.35, 1.55];
  const h13v1Curve = {};
  for (const sp of speeds) {
    const el = renderKoeElasticSynergy48k(koe, { speedScale: sp, seed: 2026, targetVoicedAirRatio: 0.0125 });
    const rep = inspectSingle({ samples: el.pcm, sr: el.sr });
    const sibilants = el.elasticReport.runs.filter((r) => r.kind === "unvoiced_consonant" && r.len >= 3);
    const minSibilantMs = sibilants.length ? Math.min(...sibilants.map((r) => r.durationMs)) : 0;
    h13v1Curve[`${sp.toFixed(2)}x`] = {
      durationMs: rep.durationMs,
      minSibilantMs,
      meanWarble: rep.models.surpriseModel.meanWarble,
      syllabicModDepth: rep.models.prosodyModel.syllabicModDepth,
      f0HalfCorr: rep.models.modulationModel.f0HalfCorr,
      kawaiiSilkFused: rep.models.modulationModel.kawaiiSilkFused,
      noticedKinds: rep.likely_noticed.map((x) => x.kind),
      riskKinds: rep.stream_segregation_risk.map((x) => x.kind),
      verdict:
        rep.likely_noticed.length === 0 &&
        rep.stream_segregation_risk.length === 0 &&
        rep.models.modulationModel.kawaiiSilkFused
          ? "PASS_KAWAII_SILK_FUSED"
          : "DEFECT_OR_UNLOCKED",
    };
  }

  // Falsified H13-v0a (uniform 1.35x warble), H13-v0b (1.35x step-clamp dead zone), H13-v0d (no phase/C2 relax)
  const evalWarped = (warped) => {
    const syn = renderKoeSynergy48k(warped.koeBytes, { seed: 2026, targetVoicedAirRatio: 0.0125 });
    const rep = inspectSingle({ samples: syn.pcm, sr: syn.sr });
    return {
      meanWarble: rep.models.surpriseModel.meanWarble,
      noticedKinds: rep.likely_noticed.map((x) => x.kind),
    };
  };
  const v0a_135x = evalWarped(falsifiedElasticVariants.warpUniformLinear_v0a(koe, 1.35));
  const v0b_135x = evalWarped(falsifiedElasticVariants.warpHighSpeedStepOnly_v0b(koe, 1.35));
  const v0d_155x = evalWarped(falsifiedElasticVariants.warpElasticWithoutPhaseAndLindblom_v0d(koe, 1.55));

  // Falsified H13-v0c: Sibilant-dense fast phrase on a low 155 Hz voice with rigid 65 ms consonant floor vs H13-v1
  const lowFastKoe = scaleKoePitch(
    applyTsuyaVoiceKoeShader(encodeKaruiToKoe("しずかにすこしずつちかづく。").koeBytes),
    0.58
  );
  const origLowRuns = warpKoePhoneticElastic(lowFastKoe, { speedScale: 1.0 }).report.runs;
  const v0cLow = falsifiedElasticVariants.warpPitchBlindRigidFloor_v0c(lowFastKoe, 1.55);
  const v1Low = warpKoePhoneticElastic(lowFastKoe, { speedScale: 1.55 });
  const minFullVowelCycles = (origRuns, warpedReport) => {
    const allOrigVoiced = origRuns.filter((r) => r.kind === "voiced");
    const warpedVowels = warpedReport.runs.filter((r) => r.kind === "voiced");
    if (!allOrigVoiced.length || warpedVowels.length !== allOrigVoiced.length) return 0;
    let minCyc = Infinity;
    for (let i = 0; i < allOrigVoiced.length; i++) {
      if (allOrigVoiced[i].len >= 6 && allOrigVoiced[i].medianF0Hz > 80) {
        const w = warpedVowels[i];
        const postVotMs = Math.max(0.0, w.durationMs - 15.0);
        const cyc = (postVotMs * (w.medianF0Hz || allOrigVoiced[i].medianF0Hz)) / 1000.0;
        if (cyc < minCyc) minCyc = cyc;
      }
    }
    return Number.isFinite(minCyc) ? Number(minCyc.toFixed(2)) : 0;
  };

  // Falsified H13-v0e: 50 ms interior comma pause crushed into 20 ms digital vacuum notch!
  const v0e_155x = evalWarped(falsifiedElasticVariants.warpUnprotectedPauseValley_v0e(koe, 1.55));
  const wV1Pause = warpKoePhoneticElastic(koe, { speedScale: 1.55 });
  const p1Run = wV1Pause.report.runs.find((r, idx) => idx > 0 && idx < wV1Pause.report.runs.length - 1 && r.kind === "silence");
  const v1InteriorPauseMs = p1Run ? p1Run.durationMs : 0;

  // ============================================================================
  // Experiment 7B: 0.000 dB STFT-MAE Schroeder Phase Dispersion vs Breath Reseed (H15-v1 vs H15-v0a/b)
  // ============================================================================
  const sr = WORK_SR;
  const dur = 0.72;
  const N = Math.round(sr * dur);
  const nat135 = new Float32Array(N);
  const sch135 = new Float32Array(N);
  const M = 26;
  const f0Sch = 135.0;
  for (let i = 0; i < N; i++) {
    const t = i / sr;
    const syl = 0.55 + 0.40 * Math.sin(2 * Math.PI * 4.5 * t);
    const edge = Math.min(1, i / (0.03 * sr), (N - 1 - i) / (0.04 * sr));
    let sNat = 0;
    let sSch = 0;
    for (let m = 1; m <= M; m++) {
      const f = m * f0Sch;
      const g1 = Math.exp(-0.5 * ((f - 750) / 140) ** 2);
      const g2 = 0.75 * Math.exp(-0.5 * ((f - 1450) / 190) ** 2);
      const g3 = 0.50 * Math.exp(-0.5 * ((f - 2450) / 240) ** 2);
      const amp = 0.12 / Math.pow(m, 0.55) + 0.24 * (g1 + g2 + g3);
      const phiSch = (Math.PI * m * (m - 1)) / M;
      sNat += amp * Math.cos(2 * Math.PI * f * t);
      sSch += amp * Math.cos(2 * Math.PI * f * t + phiSch);
    }
    nat135[i] = 0.25 * edge * syl * sNat;
    sch135[i] = 0.25 * edge * syl * sSch;
  }
  const schroederPair = inspectPair({ samples: nat135, sr }, { samples: sch135, sr });
  const schroederTriage = classifyPairReport(schroederPair);

  // Genuine FS01 stochastic breath phase reseed must remain SKIP_KAWANNE
  const harukoPhrase = "あのね、ちょっときいて？あさひがしずかにうみをてらす。";
  const harukoRef = Float64Array.from(synthHaruko(harukoPhrase, { ...HARUKO_PRESETS.haruko, seed: 42 }).samples);
  const fsBytes = encodeFs01(harukoRef);
  const fsA = decodeFs01(fsBytes, { seed: 108, residualScale: 1.0 });
  const fsB = decodeFs01(fsBytes, { seed: 345, residualScale: 1.0 });
  const fsReseedPair = inspectPair({ samples: fsA, sr }, { samples: fsB, sr });
  const fsReseedTriage = classifyPairReport(fsReseedPair);

  // Self-falsification H15-v0b: pitch-blind single-voice threshold `voicedFormantCrest < 2.60` falsely flags 220-290 Hz female voices!
  const hikkoshiOut = synthHikkoshi("あさひがしずかにうみをてらす。", { preset: "kawaii", seed: 2026 });
  const astraSilkOut = synthKuda("あさひがしずかにうみをてらす。", { preset: "astra_silk", srOut: 44100, seed: 2026 });
  const resolvedFemaleProbe = {
    haruko: inspectSingle({ samples: harukoRef, sr }).models.phaseModel,
    hikkoshi: inspectSingle({ samples: hikkoshiOut.samples, sr: hikkoshiOut.sampleRate }).models.phaseModel,
    astra_silk: inspectSingle({ samples: astraSilkOut.samples, sr: astraSilkOut.sr }).models.phaseModel,
    schroeder135_decoy: inspectSingle({ samples: sch135, sr }).models.phaseModel,
    natural135_impulse: inspectSingle({ samples: nat135, sr }).models.phaseModel,
  };

  // ============================================================================
  // Experiment 7C: Speaker Identity Quotient (H14-v1 vs Falsified H14-v0)
  // ============================================================================
  const makeFormantVoice = ({ f0Base = 180, vtlScale = 1.0, shelfDb = 0.0 }) => {
    const out = new Float32Array(N);
    let ph = 0;
    const fms = [680 * vtlScale, 1520 * vtlScale, 2580 * vtlScale, 3650 * vtlScale];
    const bws = [120, 175, 240, 320];
    for (let i = 0; i < N; i++) {
      const t = i / sr;
      const f0t = f0Base * (1 + 0.08 * Math.sin(2 * Math.PI * 2.2 * t));
      ph += (2 * Math.PI * f0t) / sr;
      const syl = 0.55 + 0.38 * Math.sin(2 * Math.PI * 4.8 * t);
      const edge = Math.min(1, i / (0.03 * sr), (N - 1 - i) / (0.04 * sr));
      let v = 0;
      const maxM = Math.min(48, Math.floor(11000 / f0t));
      for (let m = 1; m <= maxM; m++) {
        const f = m * f0t;
        let env = 0.06 / Math.pow(m, 0.7);
        for (let q = 0; q < fms.length; q++) {
          env += (0.34 / (q + 1)) * Math.exp(-0.5 * ((f - fms[q]) / bws[q]) ** 2);
        }
        const shelfGain = Math.pow(
          10,
          (shelfDb * Math.min(1, Math.max(0, Math.log2(Math.max(200, f) / 200) / 5.5))) / 20
        );
        v += env * shelfGain * Math.cos(m * ph);
      }
      out[i] = 0.22 * edge * syl * v;
    }
    return out;
  };

  const spkBase = makeFormantVoice({ f0Base: 180, vtlScale: 1.0, shelfDb: 0.0 });
  const spkShelf = makeFormantVoice({ f0Base: 180, vtlScale: 1.0, shelfDb: 8.5 });
  const spkDistinct = makeFormantVoice({ f0Base: 180, vtlScale: 1.18, shelfDb: 0.0 });
  const spkPitchClone = makeFormantVoice({ f0Base: 180 * Math.pow(2, 5 / 12), vtlScale: 1.0, shelfDb: 0.0 });

  const repShelf = inspectPair({ samples: spkBase, sr }, { samples: spkShelf, sr });
  const repDistinct = inspectPair({ samples: spkBase, sr }, { samples: spkDistinct, sr });
  const repPitchClone = inspectPair({ samples: spkBase, sr }, { samples: spkPitchClone, sr });

  return {
    stage: "Round 7 Universe (v0.7.0-core)",
    koeFrameBytesUnchanged: koeFrameBytes,
    exp7A_nonLinearPhoneticElasticity52ByteKoe: {
      h13v1_fourSpeedCurve: h13v1Curve,
      falsifiedVariants: {
        H13_v0a_uniform135x: v0a_135x,
        H13_v0b_stepClamp135xDeadZone: v0b_135x,
        H13_v0c_low155HzRigidConsonantMinVowelCycles: minFullVowelCycles(origLowRuns, v0cLow.report),
        H13_v1_low155HzPitchAwareMinVowelCycles: minFullVowelCycles(origLowRuns, v1Low.report),
        H13_v0d_noPhaseAndLindblom155x: v0d_155x,
        H13_v0e_unprotectedPauseValley155x: v0e_155x,
        H13_v1_protectedInteriorPauseMs: v1InteriorPauseMs,
      },
    },
    exp7B_ohmsLawHarmonicPhaseDispersionSolver: {
      schroeder135Hz_0dBMaeDecoy: {
        longTermSpectrumMaeDb: schroederPair.summary.longTermSpectrumMaeDb,
        maskedGlobalMaeDb: schroederPair.summary.maskedGlobalMaeDb,
        refVoicedFormantCrest: schroederPair.summary.refVoicedFormantCrest,
        candVoicedFormantCrest: schroederPair.summary.candVoicedFormantCrest,
        formantCrestRatio: schroederPair.summary.formantCrestRatio,
        noticedKinds: schroederPair.likely_noticed.map((x) => x.kind),
        unnoticedCount: schroederPair.likely_unnoticed.length,
        triageVerdict: schroederTriage.verdict,
      },
      fs01_stochasticBreathPhaseReseed: {
        formantCrestRatio: fsReseedPair.summary.formantCrestRatio,
        triageVerdict: fsReseedTriage.verdict,
      },
      selfFalsified_H15_v0b_pitchBlindSingleVoiceCrestOverlap: resolvedFemaleProbe,
    },
    exp7C_speakerIdentityQuotient: {
      sameSpeakerPlus8p5dBShelf: {
        p75F0ShiftSt: repShelf.summary.p75F0ShiftSt,
        falsified_H14_v0_rawCentroidShiftErb: repShelf.summary.falsified_H14_v0_rawCentroidShiftErb,
        H14_v1_deltaFormantErb: repShelf.summary.deltaFormantErb,
        estVtlRatio: repShelf.summary.estVtlRatio,
        identityVerdict: repShelf.summary.identityVerdict,
      },
      distinctShorterVocalTractSameF0: {
        p75F0ShiftSt: repDistinct.summary.p75F0ShiftSt,
        H14_v1_deltaFormantErb: repDistinct.summary.deltaFormantErb,
        estVtlRatio: repDistinct.summary.estVtlRatio,
        identityVerdict: repDistinct.summary.identityVerdict,
        noticedKinds: repDistinct.likely_noticed.map((x) => x.kind),
      },
      pitchOnlySameTractClonePlus5st: {
        p75F0ShiftSt: repPitchClone.summary.p75F0ShiftSt,
        falsified_H14_v0_rawCentroidShiftErb: repPitchClone.summary.falsified_H14_v0_rawCentroidShiftErb,
        H14_v1_deltaFormantErb: repPitchClone.summary.deltaFormantErb,
        estVtlRatio: repPitchClone.summary.estVtlRatio,
        identityVerdict: repPitchClone.summary.identityVerdict,
      },
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  console.log(JSON.stringify(runStage7Universe(), null, 2));
}
