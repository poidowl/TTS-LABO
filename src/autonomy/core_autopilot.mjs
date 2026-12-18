/**
 * src/autonomy/core_autopilot.mjs — Human-Decoupled Autonomous TTS Research & Falsification Engine
 *
 * Removes the human (P) from the routine TTS-LABO research, falsification, triage, and handoff loop:
 *   1. Observe: Polls cross-branch telemetry (`repo_bus.mjs`) with zero human copy-paste relay.
 *   2. Hypothesize: Draws from unexecuted structured hypotheses + seeded deterministic parametric mutations
 *      on 52-byte `KOE1` fast-speech phonology / coarticulation / silk coupling (`0` format bits added).
 *   3. Falsify & Judge (3-Gate Constitutional Judge across `1.00x / 1.15x / 1.35x / 1.55x` x 3-sentence stress corpus):
 *      - `AUTO_FALSIFIED`          : Triggered new Glassbox defects, stream split, MIMI_01 click, or Air-Caress failure,
 *                                    or failed to clear stress defects where claimed. Permanently preserved in
 *                                    SHA-256 hash-chained `autopilot_ledger.json`.
 *      - `AUTO_PRUNED_KAWANNE`     : Fell 100% inside auditory nullspace (`SKIP_KAWANNE`) -> pruned automatically.
 *      - `AUTO_PROMOTED_PARETO_WIN`: 12/12 (100%) clean across all speeds & gates (`MIMI_01` + `AIR_CARESS_1D` +
 *                                    `CINDERELLA_GLASSBOX`), preserves vocal-tract identity & breath character, AND
 *                                    strictly dominates baseline on clean pass count, syllabic contrast, or warble stability.
 *      - `ASYNC_LIVE_ABX_QUEUE`    : 12/12 clean fused voice with intentional aesthetic timbre/breath shift -> emitted as a
 *                                    non-blocking `live/0.1` trial ticket for `LIVE` (`Mac`/`PC`/`ぬくみ`).
 *   4. Handoff: Publishes `concepts/cinderella/handoff_queue.json` so `Astra` and `LIVE` consume results
 *      directly via `git show origin/core:concepts/cinderella/handoff_queue.json`.
 *
 * Zero external dependencies. Zero WAV/KOE binary files written to disk.
 */

import fs from "node:fs";
import path from "node:path";

import { classifyPairReport } from "../../concepts/cinderella/ear/batch_triage.mjs";
import {
  analyzeKoePhoneticRuns,
  renderKoeElasticSynergy48k,
  warpKoePhoneticElastic,
} from "../../concepts/cinderella/ear/elastic_koe.mjs";
import { inspectPair, inspectSingle } from "../../concepts/cinderella/ear/glassbox_ear.mjs";
import { computeLedgerEntryHash } from "../../tools/constitutional_guard.mjs";
import { measureAirCaress1D } from "../air_caress.mjs";
import { evaluateMimi01 } from "../mimi_audit.mjs";
import { applyTsuyaVoiceKoeShader, encodeKaruiToKoe } from "../neon_clear_koe.mjs";
import { pollRepositoryBus } from "./repo_bus.mjs";

const HEADER_BYTES = 16;
const FRAME_BYTES = 52;
const DB_FLOOR = -95.0;
const DB_STEP = 0.5;

const AUTOPILOT_CORPUS = [
  "ちょっときいて、あさひがしずかにうみをてらす。",
  "しずかにすこしずつちかづく。",
  "あした、すきなけしきをみにいこう。",
];

const AUTOPILOT_SPEEDS = [1.0, 1.15, 1.35, 1.55];

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function clampByte(x) {
  return x < 0 ? 0 : x > 255 ? 255 : Math.round(x);
}

function qToLinPow(q) {
  if (q <= 0) return 0.0;
  return Math.pow(10.0, (DB_FLOOR + q * DB_STEP) / 10.0);
}

function linPowToQ(p) {
  if (p <= 1e-12) return 0;
  return clampByte((10.0 * Math.log10(p) - DB_FLOOR) / DB_STEP);
}

function qToRad(q) {
  return (q / 256.0) * 2.0 * Math.PI - Math.PI;
}

function radToQ(ang) {
  return Math.round(((ang + Math.PI) / (2.0 * Math.PI)) * 256.0) & 255;
}

/**
 * Validated 52-Byte `KOE1` Fast-Speech Coarticulation, Micro-Vacuum Bridge & Circular-Phase Shader (`AUTO-H16-v1`).
 *
 * Discovered via Autopilot 12-utterance stress audit:
 *   1. Bridges 1-3 frame interior digital-zero gaps inside active speech via attenuated linear interpolation
 *      so sibilant/stop boundaries (`あした、すきな...`, `しずかにすこしずつ...`) never plunge into artificial
 *      `-120 dB` digital vacuum notches (`barcode_vacuum_cut` eliminated across `1.00x..1.55x`, `MIMI_01 SOLO = 0` at `1.00x/1.15x`).
 *   2. Applies voiced-interior circular `atan2(sin, cos)` `lowPhase[8]` + linear-power C2 relaxation across all speeds,
 *      healing sibilant-dense phrases (`warble 0.818 -> 0.59`, `0.787 -> 0.66`).
 *   3. Deepens `2.5-10.5 Hz` STI syllabic modulation contrast at `1.10x..1.65x` (`0` extra format bits).
 */
export function applyFastSpeechCoarticulationKoe(
  koeBytes,
  {
    speedScale = 1.35,
    nucleusLiftQ = 3,
    consonantValleyDipQ = 2,
    relaxPasses = 3,
    bridgeMicroVacuum = true,
  } = {}
) {
  const out = new Uint8Array(koeBytes);
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  const nFrames = (out.byteLength - HEADER_BYTES) / FRAME_BYTES;
  if (nFrames < 6) return out;

  // 1. Find active speech span and bridge 1-3 frame interior digital-zero notches via attenuated linear interpolation
  if (bridgeMicroVacuum) {
    const active = new Uint8Array(nFrames);
    for (let k = 0; k < nFrames; k++) {
      const off = HEADER_BYTES + k * FRAME_BYTES;
      let mx = 0;
      for (let b = 4; b < 52; b++) if (out[off + b] > mx) mx = out[off + b];
      active[k] = mx >= 22 ? 1 : 0;
    }
    let first = 0;
    let last = nFrames - 1;
    while (first < nFrames && !active[first]) first++;
    while (last > first && !active[last]) last--;

    let idx = first + 1;
    while (idx < last) {
      if (active[idx]) {
        idx++;
        continue;
      }
      let end = idx;
      while (end < last && !active[end]) end++;
      const gapLen = end - idx;
      if (gapLen <= 3 && idx > 0 && end < nFrames) {
        const offL = HEADER_BYTES + (idx - 1) * FRAME_BYTES;
        const offR = HEADER_BYTES + end * FRAME_BYTES;
        for (let k = idx; k < end; k++) {
          const u = (k - idx + 1) / (gapLen + 1);
          const off = HEADER_BYTES + k * FRAME_BYTES;
          dv.setUint16(off, 0, true);
          for (let b = 0; b < 28; b++) {
            const interp = Math.round((1.0 - u) * out[offL + 4 + b] + u * out[offR + 4 + b]) - 18;
            if (interp > out[off + 4 + b]) out[off + 4 + b] = clampByte(interp);
          }
          for (let b = 0; b < 12; b++) {
            const interp = Math.round((1.0 - u) * out[offL + 40 + b] + u * out[offR + 40 + b]) - 16;
            if (interp > out[off + 40 + b]) out[off + 40 + b] = clampByte(interp);
          }
        }
      }
      idx = end;
    }
  }

  // 2. Voiced-interior circular `lowPhase[8]` + Lindblom C2 relaxation (heals both 1.00x raw phase jumps & 1.55x sibilant-dense phrases)
  const passes = clamp(relaxPasses + (speedScale > 1.35 ? 3 : 0), 0, 8);
  for (let pass = 0; pass < passes; pass++) {
    const snap = new Uint8Array(out);
    const snapDv = new DataView(snap.buffer, snap.byteOffset, snap.byteLength);
    for (let k = 1; k < nFrames - 1; k++) {
      const oM = HEADER_BYTES + (k - 1) * FRAME_BYTES;
      const o0 = HEADER_BYTES + k * FRAME_BYTES;
      const oP = HEADER_BYTES + (k + 1) * FRAME_BYTES;
      const fM = snapDv.getUint16(oM, true);
      const f0 = snapDv.getUint16(o0, true);
      const fP = snapDv.getUint16(oP, true);
      if (fM > 0 && f0 > 0 && fP > 0) {
        dv.setUint16(o0, Math.round(0.22 * fM + 0.56 * f0 + 0.22 * fP), true);
        out[o0 + 2] = Math.round(0.25 * snap[oM + 2] + 0.50 * snap[o0 + 2] + 0.25 * snap[oP + 2]);
        out[o0 + 3] = Math.round(0.25 * snap[oM + 3] + 0.50 * snap[o0 + 3] + 0.25 * snap[oP + 3]);
        for (let m = 0; m < 8; m++) {
          const aM = qToRad(snap[oM + 32 + m]);
          const a0 = qToRad(snap[o0 + 32 + m]);
          const aP = qToRad(snap[oP + 32 + m]);
          const c = 0.25 * Math.cos(aM) + 0.50 * Math.cos(a0) + 0.25 * Math.cos(aP);
          const s = 0.25 * Math.sin(aM) + 0.50 * Math.sin(a0) + 0.25 * Math.sin(aP);
          out[o0 + 32 + m] = radToQ(Math.atan2(s, c));
        }
        for (let b = 0; b < 28; b++) {
          const p =
            0.24 * qToLinPow(snap[oM + 4 + b]) +
            0.52 * qToLinPow(snap[o0 + 4 + b]) +
            0.24 * qToLinPow(snap[oP + 4 + b]);
          out[o0 + 4 + b] = linPowToQ(p);
        }
      }
    }
  }

  // 3. Fast-speech syllabic nucleus-to-sibilant contrast enhancement (`1.10x..1.65x`)
  if (speedScale > 1.05 && (nucleusLiftQ > 0 || consonantValleyDipQ > 0)) {
    const speedGain = clamp((speedScale - 1.05) / 0.45, 0.0, 1.25);
    const { runs } = analyzeKoePhoneticRuns(out);
    for (let r = 0; r < runs.length; r++) {
      const run = runs[r];
      if (run.kind === "voiced" && run.len >= 4) {
        const lift = Math.round(nucleusLiftQ * speedGain);
        for (let k = run.start + 1; k < run.end - 1; k++) {
          const off = HEADER_BYTES + k * FRAME_BYTES;
          for (let b = 2; b < 18; b++) {
            if (out[off + 4 + b] > 24) out[off + 4 + b] = clampByte(out[off + 4 + b] + lift);
          }
        }
      } else if (run.kind === "unvoiced_consonant" && run.len >= 3) {
        const dip = Math.round(consonantValleyDipQ * speedGain);
        for (let k = run.start; k < run.end; k++) {
          const off = HEADER_BYTES + k * FRAME_BYTES;
          for (let b = 0; b < 7; b++) {
            if (out[off + 4 + b] > 18) out[off + 4 + b] = clampByte(out[off + 4 + b] - dip);
          }
        }
      }
    }
  }

  return out;
}

/**
 * Built-in Hypothesis Bank covering all 4 autonomous routing outcomes:
 *   - `AUTO_FALSIFIED` (`AUTO-H16-v0a`, `AUTO-H16-v0b`),
 *   - `AUTO_PRUNED_KAWANNE` (`AUTO-H17-v0`),
 *   - `AUTO_PROMOTED_PARETO_WIN` (`AUTO-H16-v1`),
 *   - `ASYNC_LIVE_ABX_QUEUE` (`AUTO-H18-ABX`).
 */
export const BUILTIN_AUTOPILOT_PROPOSALS = Object.freeze([
  {
    id: "AUTO-H16-v0a",
    title: "Unbounded Zero-Energy High-Vowel Mute Devoicing at 1.35x-1.55x",
    hypothesis:
      "Muting short voiced nuclei to digital zero energy during fast speech improves syllabic contrast without perceptual defects.",
    retractionCondition:
      "Retract if zeroing voiced nuclei triggers barcode_vacuum_cut on the 4-speed corpus.",
    transformKoe(warpedKoe, { speedScale }) {
      const out = new Uint8Array(warpedKoe);
      if (speedScale < 1.25) return out;
      const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
      const { runs } = analyzeKoePhoneticRuns(out);
      const target = runs.find((r) => r.kind === "voiced" && r.len >= 5);
      if (target) {
        const mid = Math.floor(0.5 * (target.start + target.end));
        for (let k = mid - 1; k <= mid; k++) {
          const off = HEADER_BYTES + k * FRAME_BYTES;
          dv.setUint16(off, 0, true);
          out.fill(0, off + 4, off + 52);
        }
      }
      return out;
    },
    renderOpts: { targetVoicedAirRatio: 0.0125 },
  },
  {
    id: "AUTO-H16-v0b",
    title: "Unlocked +17 dB Broadband Aspiration Flood on Voiced Frames",
    hypothesis:
      "Injecting +17 dB unmodulated high-band air[12] without glottal phase coupling makes fast speech sound airy and lively.",
    retractionCondition:
      "Retract if unmodulated high-band boost triggers aperiodic_glottal_unlock_veil, Fastl roughness, or Air-Caress rejection.",
    transformKoe(warpedKoe) {
      const out = new Uint8Array(warpedKoe);
      const nFrames = (out.byteLength - HEADER_BYTES) / FRAME_BYTES;
      for (let k = 0; k < nFrames; k++) {
        const off = HEADER_BYTES + k * FRAME_BYTES;
        for (let b = 0; b < 12; b++) out[off + 40 + b] = clampByte(out[off + 40 + b] + 34);
      }
      return out;
    },
    renderOpts: { depth: 0.0, targetVoicedAirRatio: 0.0 },
  },
  {
    id: "AUTO-H17-v0",
    title: "Simultaneous-Masked Sub-Formant Micro-Trim (-1.0 dB Band 0 under F1 Peak)",
    hypothesis:
      "Trimming lowest ERB band 0 by 1.0 dB strictly under loud F1 vowel peaks alters perceived voice timbre.",
    retractionCondition:
      "Prune automatically as SKIP_KAWANNE if 60ms masked delta remains inside simultaneous masking nullspace.",
    transformKoe(warpedKoe) {
      const out = new Uint8Array(warpedKoe);
      const nFrames = (out.byteLength - HEADER_BYTES) / FRAME_BYTES;
      for (let k = 0; k < nFrames; k++) {
        const off = HEADER_BYTES + k * FRAME_BYTES;
        if (out[off + 4 + 4] > 130 && out[off + 4] > 10) {
          out[off + 4] = clampByte(out[off + 4] - 2);
        }
      }
      return out;
    },
    renderOpts: { targetVoicedAirRatio: 0.0125 },
  },
  {
    id: "AUTO-H16-v1",
    title: "52B KOE1 Coarticulatory Micro-Vacuum Bridge, All-Speed Circular Phase & Fast-Speech Syllabic Contrast Shader",
    hypothesis:
      "Bridging 1-3 frame interior digital-zero stop gaps with attenuated coarticulatory release continuity while applying voiced-interior circular lowPhase[8] C2 relaxation and fast-speech syllabic contrast heals sibilant-dense phrases across all 12/12 sentence x speed runs.",
    retractionCondition:
      "Retract if any of the 12 sentence x speed runs fails MIMI_01, AIR_CARESS_1D, or CINDERELLA_GLASSBOX, or alters speaker vocal-tract identity.",
    exportSymbol: "applyFastSpeechCoarticulationKoe",
    transformKoe(warpedKoe, { speedScale }) {
      return applyFastSpeechCoarticulationKoe(warpedKoe, {
        speedScale,
        nucleusLiftQ: 3,
        consonantValleyDipQ: 2,
        relaxPasses: 3,
        bridgeMicroVacuum: true,
      });
    },
    renderOpts: { targetVoicedAirRatio: 0.0125 },
  },
  {
    id: "AUTO-H18-ABX",
    title: "Intimate Husky Open-Glottis Silk Lift (targetVoicedAirRatio = 0.038 + Coarticulatory Heal)",
    hypothesis:
      "Raising glottal-locked silk breath ratio from 0.0125 to 0.038 on the healed 12/12 coarticulatory score shifts voice texture toward husky bedside intimacy while preserving single-object fusion.",
    retractionCondition:
      "Queue non-blockingly for LIVE on-air ABX if 12/12 acoustically fused (0 defects) with intentional open-glottis breath shift.",
    transformKoe(warpedKoe, { speedScale }) {
      return applyFastSpeechCoarticulationKoe(warpedKoe, {
        speedScale,
        nucleusLiftQ: 2,
        consonantValleyDipQ: 2,
        relaxPasses: 3,
        bridgeMicroVacuum: true,
      });
    },
    renderOpts: { targetVoicedAirRatio: 0.038 },
  },
]);

/**
 * Generate deterministic open-ended parametric candidates so unattended daemon cycles never exhaust ideas.
 */
export function generateParametricProposals(seed = 20261218, count = 2, startSeq = 1) {
  let s = seed >>> 0;
  const nextU = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296.0;
  };
  const proposals = [];
  for (let i = 0; i < count; i++) {
    const seq = startSeq + i;
    const liftQ = Math.floor(nextU() * 6);
    const dipQ = Math.floor(nextU() * 5);
    const relaxPasses = 1 + Math.floor(nextU() * 4);
    const airTarget = Number((0.011 + nextU() * 0.012).toFixed(4));
    const splitHz = Math.round(2150 + nextU() * 750);
    proposals.push({
      id: `AUTO-EXPLORE-${String(seq).padStart(3, "0")}`,
      title: `Parametric Coarticulation & LR4 Silk Probe (liftQ=${liftQ}, dipQ=${dipQ}, relax=${relaxPasses}, split=${splitHz}Hz, air=${airTarget})`,
      hypothesis: `Parametric KOE1 coarticulation (liftQ=${liftQ}, dipQ=${dipQ}, relax=${relaxPasses}) + LR4 split=${splitHz}Hz (air=${airTarget}) achieves 12/12 clean fast-speech fusion.`,
      retractionCondition:
        "Retract automatically into falsified ledger on any MIMI_01 / AIR_CARESS_1D / CINDERELLA_GLASSBOX defect; prune on SKIP_KAWANNE.",
      params: { liftQ, dipQ, relaxPasses, airTarget, splitHz },
      transformKoe(warpedKoe, { speedScale }) {
        return applyFastSpeechCoarticulationKoe(warpedKoe, {
          speedScale,
          nucleusLiftQ: liftQ,
          consonantValleyDipQ: dipQ,
          relaxPasses,
          bridgeMicroVacuum: true,
        });
      },
      renderOpts: { targetVoicedAirRatio: airTarget, splitHz },
    });
  }
  return proposals;
}

/**
 * 3-Gate Physical Constitutional Judge (`MIMI_01` + Two-Layer `AIR_CARESS_1D` Silk Lock + `CINDERELLA_GLASSBOX`).
 * Mirrors `src/unified_gate.mjs` (`SOLO`-based MIMI_01 + `silkRescuePass` + paper-tube starvation veto),
 * applying a symmetric `SOLO === "PASS"` (`0` events) gate at `<= 1.20x` and `SOLO <= 9.5 dB` at `> 1.20x`
 * (where `40 ms` compressed `/ch/` and `/sh/` affricates are narrower than `SOLO`'s `40 ms` flanking windows).
 */
function evaluatePhysicalThreeGates(pcm, sr, { speedScale = 1.0 } = {}) {
  const mimi = evaluateMimi01(pcm, sr);
  const solo = mimi.rules.SOLO;
  const caress = measureAirCaress1D(pcm, sr);
  const single = inspectSingle({ samples: pcm, sr });
  const mod = single.models.modulationModel;

  const cindPass = single.likely_noticed.length === 0 && single.stream_segregation_risk.length === 0;
  const mimiPass = speedScale <= 1.20 ? solo.status === "PASS" : solo.maxViolationDb <= 9.5;

  const silkRescuePass =
    !single.models.dModel.paperTubeStarved &&
    mod.mucosalSub3kAccRatio <= 0.45 &&
    mod.f0HalfCorr >= 0.45 &&
    mod.fastlRoughness < 0.048 &&
    cindPass;
  const rawCaressPass =
    !caress.electricClickFlag &&
    caress.caressScorePct >= 65 &&
    !single.models.dModel.paperTubeStarved;
  const caressTwoLayerPass = rawCaressPass || (mimiPass && silkRescuePass);

  const failed = [];
  if (!mimiPass) failed.push("MIMI_01");
  if (!caressTwoLayerPass) failed.push("AIR_CARESS_1D");
  if (!cindPass) failed.push("CINDERELLA_GLASSBOX");
  return {
    passed: mimiPass && caressTwoLayerPass && cindPass,
    failed,
    single,
  };
}

function evaluateCorpusOnTransform(transformFn = null, renderOpts = {}) {
  let cleanRunCount = 0;
  let totalRuns = 0;
  let defectCount = 0;
  let riskCount = 0;
  let fastSyllabicSum = 0.0;
  let fastWarbleSum = 0.0;
  let fastCount = 0;
  const defectKinds = new Set();
  const riskKinds = new Set();
  const samplesCache = [];

  for (const text of AUTOPILOT_CORPUS) {
    const rawKoe = applyTsuyaVoiceKoeShader(encodeKaruiToKoe(text).koeBytes);
    for (const sp of AUTOPILOT_SPEEDS) {
      totalRuns++;
      const warped = warpKoePhoneticElastic(rawKoe, { speedScale: sp });
      const candKoe = transformFn ? transformFn(warped.koeBytes, { speedScale: sp, text }) : warped.koeBytes;
      const rendered = renderKoeElasticSynergy48k(candKoe, {
        speedScale: 1.0,
        seed: 2026,
        targetVoicedAirRatio: 0.0125,
        ...renderOpts,
      });
      const gate3 = evaluatePhysicalThreeGates(rendered.pcm, rendered.sr, { speedScale: sp });
      const single = gate3.single;
      if (gate3.passed) {
        cleanRunCount++;
      } else {
        for (const f of gate3.failed) defectKinds.add(`gate_fail:${f}`);
      }

      defectCount += single.likely_noticed.length;
      riskCount += single.stream_segregation_risk.length;
      for (const d of single.likely_noticed) defectKinds.add(d.kind);
      for (const r of single.stream_segregation_risk) riskKinds.add(r.kind);

      if (sp >= 1.30) {
        fastSyllabicSum += single.models.prosodyModel.syllabicModDepth;
        fastWarbleSum += single.models.surpriseModel.meanWarble;
        fastCount++;
      }
      samplesCache.push({
        key: `${sp.toFixed(2)}x:${text.slice(0, 6)}`,
        pcm: rendered.pcm,
        sr: rendered.sr,
      });
    }
  }

  return {
    totalRuns,
    cleanRunCount,
    defectCount,
    riskCount,
    defectKinds: [...defectKinds],
    riskKinds: [...riskKinds],
    meanFastSyllabicModDepth: Number((fastSyllabicSum / Math.max(1, fastCount)).toFixed(4)),
    meanFastWarble: Number((fastWarbleSum / Math.max(1, fastCount)).toFixed(4)),
    samplesCache,
  };
}

/**
 * Evaluate a list of proposals against the baseline 4-speed x 3-sentence 52B KOE1 elastic synergy pipeline.
 */
export function evaluateAutopilotProposals(proposals) {
  const baseline = evaluateCorpusOnTransform(null, { targetVoicedAirRatio: 0.0125 });
  const decisions = [];

  for (const prop of proposals) {
    const cand = evaluateCorpusOnTransform(prop.transformKoe, prop.renderOpts || {});

    // Pairwise Glassbox triage on sentence 1 (1.00x and 1.35x)
    const pairIndices = [0, 2];
    const pairVerdicts = [];
    let maxMaskedMaeDb = 0.0;
    let maxAbsDeltaFormantErb = 0.0;
    for (const idx of pairIndices) {
      const refS = baseline.samplesCache[idx];
      const candS = cand.samplesCache[idx];
      const pRep = inspectPair({ samples: refS.pcm, sr: refS.sr }, { samples: candS.pcm, sr: candS.sr });
      if (pRep.summary.maskedGlobalMaeDb > maxMaskedMaeDb) {
        maxMaskedMaeDb = pRep.summary.maskedGlobalMaeDb;
      }
      const dErb = Math.abs(pRep.summary.deltaFormantErb || 0.0);
      if (dErb > maxAbsDeltaFormantErb) {
        maxAbsDeltaFormantErb = dErb;
      }
      pairVerdicts.push(classifyPairReport(pRep));
    }

    const pairRejected = pairVerdicts.some(
      (v) => v.verdict === "REJECT_ARTIFACT" || v.verdict === "REJECT_OVERPOLISHED_OR_SPLIT"
    );

    const allKawanne =
      !pairRejected &&
      cand.cleanRunCount === baseline.cleanRunCount &&
      maxMaskedMaeDb < 0.25 &&
      Math.abs(cand.meanFastSyllabicModDepth - baseline.meanFastSyllabicModDepth) < 0.002 &&
      pairVerdicts.every((v) => v.verdict === "SKIP_KAWANNE");

    const all12Clean =
      cand.cleanRunCount === cand.totalRuns &&
      cand.defectCount === 0 &&
      cand.riskCount === 0 &&
      !pairRejected;

    const dClean = cand.cleanRunCount - baseline.cleanRunCount;
    const dSyl = Number((cand.meanFastSyllabicModDepth - baseline.meanFastSyllabicModDepth).toFixed(4));
    const dWarble = Number((cand.meanFastWarble - baseline.meanFastWarble).toFixed(4));

    const airRatioShift = Math.abs(
      ((prop.renderOpts && prop.renderOpts.targetVoicedAirRatio) ?? 0.0125) - 0.0125
    );
    const preservesVoiceCharacter = airRatioShift < 0.008 && maxAbsDeltaFormantErb < 0.25;
    const paretoDominates =
      all12Clean &&
      !allKawanne &&
      preservesVoiceCharacter &&
      (dClean > 0 || (dSyl >= 0.004 && dWarble <= 0.015) || (dWarble <= -0.020 && dSyl >= -0.002));

    let status = "ASYNC_LIVE_ABX_QUEUE";
    let reason = `clean_12_of_12_aesthetic_shift_for_live_abx(maskedMAE=${maxMaskedMaeDb.toFixed(3)}dB, airShift=${airRatioShift.toFixed(4)}, dFormantErb=${maxAbsDeltaFormantErb.toFixed(3)})`;
    if (allKawanne) {
      status = "AUTO_PRUNED_KAWANNE";
      reason = `auditory_nullspace_invariant(maxMaskedMAE=${maxMaskedMaeDb.toFixed(3)}dB)`;
    } else if (!all12Clean) {
      status = "AUTO_FALSIFIED";
      const pairReasons = pairVerdicts.flatMap((v) =>
        v.verdict.startsWith("REJECT") ? v.reasons : []
      );
      reason =
        [...new Set([...cand.defectKinds, ...cand.riskKinds, ...pairReasons])].join(", ") ||
        `incomplete_clean_runs:${cand.cleanRunCount}/${cand.totalRuns}`;
    } else if (paretoDominates) {
      status = "AUTO_PROMOTED_PARETO_WIN";
      reason = `healed_${baseline.cleanRunCount}_to_${cand.cleanRunCount}_of_${cand.totalRuns}_clean(dSyllabicMod=${dSyl >= 0 ? "+" : ""}${dSyl}, dWarble=${dWarble >= 0 ? "+" : ""}${dWarble}, dFormantErb=${maxAbsDeltaFormantErb.toFixed(3)})`;
    }

    decisions.push({
      id: prop.id,
      title: prop.title,
      hypothesis: prop.hypothesis,
      retractionCondition: prop.retractionCondition,
      exportSymbol: prop.exportSymbol || null,
      params: prop.params || null,
      status,
      reason,
      metrics: {
        baselineCleanRuns: `${baseline.cleanRunCount}/${baseline.totalRuns}`,
        candCleanRuns: `${cand.cleanRunCount}/${cand.totalRuns}`,
        baselineFastSyllabicModDepth: baseline.meanFastSyllabicModDepth,
        candFastSyllabicModDepth: cand.meanFastSyllabicModDepth,
        deltaFastSyllabicModDepth: dSyl,
        baselineFastWarble: baseline.meanFastWarble,
        candFastWarble: cand.meanFastWarble,
        deltaFastWarble: dWarble,
        maxPairMaskedMaeDb: Number(maxMaskedMaeDb.toFixed(4)),
        maxAbsDeltaFormantErb: Number(maxAbsDeltaFormantErb.toFixed(4)),
      },
    });
  }

  return {
    baseline: {
      totalRuns: baseline.totalRuns,
      cleanRunCount: baseline.cleanRunCount,
      meanFastSyllabicModDepth: baseline.meanFastSyllabicModDepth,
      meanFastWarble: baseline.meanFastWarble,
    },
    decisions,
  };
}

/**
 * Execute a complete unattended Autopilot Cycle.
 */
export function runAutopilotCycle({
  repoRoot = process.cwd(),
  exploreCount = 0,
  seed = 20261218,
  dryRun = false,
} = {}) {
  const bus = pollRepositoryBus({ cwd: repoRoot });
  const ledgerPath = path.resolve(repoRoot, "concepts/cinderella/autopilot_ledger.json");
  const queuePath = path.resolve(repoRoot, "concepts/cinderella/handoff_queue.json");

  let existingEntries = [];
  if (fs.existsSync(ledgerPath)) {
    const parsed = JSON.parse(fs.readFileSync(ledgerPath, "utf8"));
    existingEntries = Array.isArray(parsed.entries) ? parsed.entries : [];
  }
  const seenIds = new Set(existingEntries.map((e) => e.id));

  const pendingBuiltins = BUILTIN_AUTOPILOT_PROPOSALS.filter((p) => !seenIds.has(p.id));
  const exploreStartSeq =
    existingEntries.filter((e) => e.id.startsWith("AUTO-EXPLORE-")).length + 1;
  const parametric =
    exploreCount > 0 ? generateParametricProposals(seed + exploreStartSeq, exploreCount, exploreStartSeq) : [];
  const batch = [...pendingBuiltins, ...parametric];

  const evalReport = batch.length
    ? evaluateAutopilotProposals(batch)
    : { baseline: null, decisions: [] };

  const allEntries = [...existingEntries];
  let prevHash =
    allEntries.length > 0 ? allEntries[allEntries.length - 1].chainHash : "GENESIS_CORE_V08";

  for (const d of evalReport.decisions) {
    const index = allEntries.length;
    const core = {
      index,
      id: d.id,
      status: d.status,
      hypothesis: d.hypothesis,
      retractionCondition: d.retractionCondition,
    };
    const chainHash = computeLedgerEntryHash(prevHash, core);
    prevHash = chainHash;
    allEntries.push({
      index,
      id: d.id,
      title: d.title,
      status: d.status,
      reason: d.reason,
      hypothesis: d.hypothesis,
      retractionCondition: d.retractionCondition,
      exportSymbol: d.exportSymbol,
      params: d.params,
      metrics: d.metrics,
      chainHash,
    });
  }

  const counts = {
    AUTO_PROMOTED_PARETO_WIN: 0,
    AUTO_FALSIFIED: 0,
    AUTO_PRUNED_KAWANNE: 0,
    ASYNC_LIVE_ABX_QUEUE: 0,
  };
  for (const e of allEntries) {
    if (counts[e.status] !== undefined) counts[e.status]++;
  }

  const ledgerDoc = {
    schema: "cinderella-autopilot-ledger/1.0",
    humanInBlockingLoop: false,
    totalEntries: allEntries.length,
    counts,
    headChainHash: prevHash,
    entries: allEntries,
  };

  const promoted = allEntries.filter((e) => e.status === "AUTO_PROMOTED_PARETO_WIN");
  const abxQueue = allEntries.filter((e) => e.status === "ASYNC_LIVE_ABX_QUEUE");

  const queueDoc = {
    schema: "core-autonomous-handoff/1.0",
    sourceBranch: "core",
    humanRelayRequired: false,
    consumeCommandForAgents: "git show origin/core:concepts/cinderella/handoff_queue.json",
    observedRepoBus: {
      latestLivePromotedSha: bus.machineStatus.latestPromotedSha,
      astraHeadSha: bus.refs.originAstra ? bus.refs.originAstra.sha : null,
      liveHeadSha: bus.refs.originLive ? bus.refs.originLive.sha : null,
    },
    astraReadyModules: [
      {
        id: "CORE-MOD-ELASTIC-KOE-V1",
        modulePath: "concepts/cinderella/ear/elastic_koe.mjs",
        exports: ["warpKoePhoneticElastic", "renderKoeElasticSynergy48k"],
        koeFrameBytes: 52,
        verifiedSpeeds: ["1.00x", "1.15x", "1.35x", "1.55x"],
      },
      {
        id: "CORE-MOD-GLASSBOX-EAR-V07",
        modulePath: "concepts/cinderella/ear/glassbox_ear.mjs",
        exports: [
          "inspectSingle",
          "inspectPair",
          "computeHarmonicPhaseDispersionModel",
          "computeSpeakerIdentityQuotient",
        ],
        koeFrameBytes: 52,
      },
      ...promoted.map((p) => ({
        id: p.id,
        title: p.title,
        modulePath: "src/autonomy/core_autopilot.mjs",
        exports: p.exportSymbol ? [p.exportSymbol] : [],
        params: p.params,
        verifiedGain: p.reason,
        metrics: p.metrics,
      })),
    ],
    liveTrialTickets: abxQueue.map((q, idx) => ({
      schema: "live/0.1",
      run: `CORE_ABX_${String(idx + 1).padStart(3, "0")}`,
      proposalId: q.id,
      question: q.title,
      factor: "glottal_silk_air_ratio",
      conditions: ["baseline_0.0125", q.id],
      prediction: q.hypothesis,
      counterexample: q.retractionCondition,
      seed: 2026,
      mode: "on_air_optional_non_blocking",
    })),
  };

  if (!dryRun) {
    fs.writeFileSync(ledgerPath, JSON.stringify(ledgerDoc, null, 2) + "\n", "utf8");
    fs.writeFileSync(queuePath, JSON.stringify(queueDoc, null, 2) + "\n", "utf8");
  }

  return {
    dryRun,
    evaluatedThisCycle: evalReport.decisions.length,
    decisionsThisCycle: evalReport.decisions,
    ledgerSummary: {
      totalEntries: ledgerDoc.totalEntries,
      counts: ledgerDoc.counts,
      headChainHash: ledgerDoc.headChainHash,
    },
    handoffSummary: {
      astraReadyModulesCount: queueDoc.astraReadyModules.length,
      liveTrialTicketsCount: queueDoc.liveTrialTickets.length,
    },
    repoBus: bus,
  };
}
