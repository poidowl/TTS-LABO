#!/usr/bin/env node
/**
 * concepts/cinderella/ear/batch_triage.mjs — Stage 5 Distributed Batch Triage Harness for Astra & M6+GALLERIA
 *
 * Routes batches of `(reference, candidate)` voice pairs (WAV / KOE1 `.koe` / raw PCM) into 4 operational actions:
 *   1. `SKIP_KAWANNE`                 : Diff sits 100% inside auditory nullspace -> prune before wasting ABX / on-air slots.
 *   2. `REJECT_OVERPOLISHED_OR_SPLIT` : Stream segregation risk (paper-tube breath starvation, plastic floor, Common-Fate slip, unlocked hiss veil).
 *   3. `REJECT_ARTIFACT`              : Hard defect (barcode vacuum, Dirac glitch, 62Hz gargle roughness, 100Hz hop spark, abrupt splice, pause leak).
 *   4. `ROUTE_HUMAN_OR_LIVE_ABX`      : Acoustically fused single vocal object with kawaii silk huskiness, prosody shift, or borderline perceptual delta.
 *
 * CLI Usage:
 *   node concepts/cinderella/ear/batch_triage.mjs --demo
 *   node concepts/cinderella/ear/batch_triage.mjs --ref-dir <dirA> --cand-dir <dirB>
 *   node concepts/cinderella/ear/batch_triage.mjs --manifest <pairs.json|pairs.jsonl>
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { HARUKO_PRESETS, synthHaruko } from "../../../src/engines/haruko.mjs";
import { makeHitofude, PRESETS as KP } from "../../../src/engines/hitofude.mjs";
import { decodeFs01, encodeFs01, fftRadix2 } from "./fs01_mini.mjs";
import { WORK_SR, inspectPair } from "./glassbox_ear.mjs";

const __filename = fileURLToPath(import.meta.url);

const HARD_DEFECT_KINDS = new Set([
  "barcode_vacuum_cut",
  "unresolved_dirac_glitch",
  "periodic_warble_distortion",
  "fastl_roughness_gargle_distortion",
  "frame_hop_100hz_modulation_spark",
  "syllabic_modulation_slur_collapse",
  "consonant_landmark_pudding_collapse",
  "temporal_envelope_reversal_or_scramble",
  "harmonic_phase_dispersion_buzz",
  "retroactive_splice_discontinuity",
  "intermittent_residual_contact",
]);

const HUMAN_ABX_CONTEXT_KINDS = new Set([
  "kawaii_silk_husky_candidate",
  "lexical_pitch_accent_context_required",
  "vocal_tract_identity_context_required",
  "pitch_only_same_tract_clone",
  "shared_prefix_retroactive_context",
  "monotone_prosody_flatline",
  "aesthetic_preference_uncalibrated",
  "near_threshold_masked_shift",
]);

/**
 * Classify a single `inspectPair` report into one of the 4 Astra / M6+GALLERIA routing verdicts.
 */
export function classifyPairReport(report) {
  const hardDefects = report.likely_noticed.filter((x) => HARD_DEFECT_KINDS.has(x.kind));
  if (hardDefects.length > 0 && !hardDefects.every((x) => x.kind === "intermittent_residual_contact")) {
    return {
      verdict: "REJECT_ARTIFACT",
      reasons: [...new Set(hardDefects.map((x) => x.kind))],
    };
  }
  if (report.stream_segregation_risk.length > 0) {
    return {
      verdict: "REJECT_OVERPOLISHED_OR_SPLIT",
      reasons: report.stream_segregation_risk.map((x) => x.kind),
    };
  }
  if (hardDefects.length > 0) {
    return {
      verdict: "REJECT_ARTIFACT",
      reasons: [...new Set(hardDefects.map((x) => x.kind))],
    };
  }
  const abxTriggers = report.insufficient_evidence.filter((x) => HUMAN_ABX_CONTEXT_KINDS.has(x.kind));
  if (report.likely_noticed.length === 0 && abxTriggers.length === 0) {
    return {
      verdict: "SKIP_KAWANNE",
      reasons: report.likely_unnoticed.length
        ? [...new Set(report.likely_unnoticed.map((x) => x.kind))]
        : ["bit_or_masked_identical"],
    };
  }
  if (abxTriggers.length > 0) {
    return {
      verdict: "ROUTE_HUMAN_OR_LIVE_ABX",
      reasons: [...new Set(abxTriggers.map((x) => x.kind))],
    };
  }
  // Unmasked spectral shift with no kawaii/prosody fusion context -> reject if pause leak or large spectral error, else ABX
  return {
    verdict: report.summary.maskedGlobalMaeDb >= 2.2 ? "REJECT_ARTIFACT" : "ROUTE_HUMAN_OR_LIVE_ABX",
    reasons: [...new Set(report.likely_noticed.map((x) => x.kind))],
  };
}

/**
 * Run batch Glassbox triage over an array of `{ id, ref, cand, meta }`.
 */
export function triageBatch(items, opts = {}) {
  const counts = {
    SKIP_KAWANNE: 0,
    REJECT_OVERPOLISHED_OR_SPLIT: 0,
    REJECT_ARTIFACT: 0,
    ROUTE_HUMAN_OR_LIVE_ABX: 0,
  };
  const results = [];
  for (let idx = 0; idx < items.length; idx++) {
    const item = items[idx];
    const id = item.id || `pair_${idx + 1}`;
    const rep = inspectPair(item.ref, item.cand, opts);
    const decision = classifyPairReport(rep);
    counts[decision.verdict]++;
    results.push({
      id,
      verdict: decision.verdict,
      reasons: decision.reasons,
      summary: rep.summary,
      meta: item.meta || null,
    });
  }
  const total = results.length;
  const prunedCount =
    counts.SKIP_KAWANNE + counts.REJECT_OVERPOLISHED_OR_SPLIT + counts.REJECT_ARTIFACT;
  return {
    total,
    counts,
    abxSlotSavingsPct: total > 0 ? Number(((100 * prunedCount) / total).toFixed(1)) : 0,
    liveAbxQueueIds: results
      .filter((r) => r.verdict === "ROUTE_HUMAN_OR_LIVE_ABX")
      .map((r) => r.id),
    results,
  };
}

/**
 * Build a zero-recording 8-pair synthetic validation batch covering all 4 verdicts.
 */
export function buildSyntheticDemoBatch() {
  const text = "あのね、ちょっときいて？あさひがしずかにうみをてらす。";
  const ref = Float64Array.from(synthHaruko(text, { ...HARUKO_PRESETS.haruko, seed: 42 }).samples);
  const fsBytes = encodeFs01(ref);
  const fsA = decodeFs01(fsBytes, { seed: 108, residualScale: 1.0 });
  const fsReseed = decodeFs01(fsBytes, { seed: 345, residualScale: 1.0 });
  const fsAtoms = decodeFs01(fsBytes, { seed: 108, residualScale: 0.0 });
  const fsResid = Float64Array.from(fsA, (v, i) => v - fsAtoms[i]);

  // 1. SKIP_KAWANNE: independent random-phase breath reseed
  const pair1 = { id: "01_fs01_phase_reseed", ref: { samples: fsA, sr: WORK_SR }, cand: { samples: fsReseed, sr: WORK_SR } };

  // 2. SKIP_KAWANNE: simultaneous-masked sub-harmonic cut (80-160 Hz -18 dB)
  const N = 2048, H = 512;
  const hann = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const acc = new Float64Array(ref.length + N), wsum = new Float64Array(ref.length + N);
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let pos = 0; pos + N <= ref.length; pos += H) {
    re.fill(0); im.fill(0);
    for (let i = 0; i < N; i++) re[i] = ref[pos + i] * hann[i];
    fftRadix2(re, im, false);
    for (let k = 1; k < N >> 1; k++) {
      const f = (k * WORK_SR) / N;
      if (f >= 80 && f < 160) {
        re[k] *= 0.125; im[k] *= 0.125; re[N - k] *= 0.125; im[N - k] *= 0.125;
      }
    }
    fftRadix2(re, im, true);
    for (let i = 0; i < N; i++) { acc[pos + i] += re[i] * hann[i]; wsum[pos + i] += hann[i] * hann[i]; }
  }
  const subMasked = Float64Array.from(ref, (v, i) => (wsum[i] > 0.2 ? acc[i] / wsum[i] : v));
  const pair2 = { id: "02_simultaneous_masked_subcut", ref: { samples: ref, sr: WORK_SR }, cand: { samples: subMasked, sr: WORK_SR } };

  // 3. REJECT_OVERPOLISHED_OR_SPLIT: paper-tube zero-breath over-polishing
  const pair3 = { id: "03_overpolished_paper_tube", ref: { samples: fsA, sr: WORK_SR }, cand: { samples: fsAtoms, sr: WORK_SR } };

  // 4. REJECT_OVERPOLISHED_OR_SPLIT: +60 ms Common-Fate residual slip (MAE < 0.1 dB)
  const d60 = Math.round(0.060 * WORK_SR);
  const fsSlip = Float64Array.from(fsAtoms, (v, i) => v + fsResid[(i - d60 + fsResid.length) % fsResid.length]);
  const pair4 = { id: "04_same_mae_60ms_residual_slip", ref: { samples: fsA, sr: WORK_SR }, cand: { samples: fsSlip, sr: WORK_SR } };

  // 5. REJECT_OVERPOLISHED_OR_SPLIT: unmodulated macro-gated static hiss veil
  // 6. REJECT_ARTIFACT: 62 Hz Fastl-roughness dirty throat gargle
  // 7. ROUTE_HUMAN_OR_LIVE_ABX: H1-glottal-locked Kawaii Silk Huskiness!
  const kawaiiSilk = new Float64Array(ref.length);
  const dirtyGargle = new Float64Array(ref.length);
  const unmodVeil = new Float64Array(ref.length);
  let envLP = 0, low1 = 0, low2 = 0, lcg = 77777, hp1 = 0, hp2 = 0, mud = 0;
  const aEnv = 1 - Math.exp((-2 * Math.PI * 18) / WORK_SR);
  const a250 = 1 - Math.exp((-2 * Math.PI * 280) / WORK_SR);
  const a3500 = 1 - Math.exp((-2 * Math.PI * 3600) / WORK_SR);
  const a900 = 1 - Math.exp((-2 * Math.PI * 950) / WORK_SR);
  for (let i = 0; i < ref.length; i++) {
    const x = ref[i];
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
    unmodVeil[i] = 0.92 * x + 0.34 * envLP * silkHi;
  }
  const pair5 = { id: "05_unlocked_static_hiss_veil", ref: { samples: ref, sr: WORK_SR }, cand: { samples: unmodVeil, sr: WORK_SR } };
  const pair6 = { id: "06_dirty_62hz_gargle_roughness", ref: { samples: ref, sr: WORK_SR }, cand: { samples: dirtyGargle, sr: WORK_SR } };
  const pair7 = { id: "07_kawaii_glottal_silk_husky", ref: { samples: ref, sr: WORK_SR }, cand: { samples: kawaiiSilk, sr: WORK_SR } };

  // 8. ROUTE_HUMAN_OR_LIVE_ABX: lexical pitch-accent flip requiring text context
  const pLow = makeHitofude("だんす", { ...KP.toiki, hz: 225, seed: 7 });
  const pHigh = makeHitofude("だ'んす", { ...KP.toiki, hz: 285, seed: 7 });
  const pair8 = {
    id: "08_lexical_pitch_accent_flip",
    ref: { samples: pLow.samples || pLow, sr: pLow.sr || 24000 },
    cand: { samples: pHigh.samples || pHigh, sr: pHigh.sr || 24000 },
  };

  return [pair1, pair2, pair3, pair4, pair5, pair6, pair7, pair8];
}

function loadDirPairs(refDir, candDir) {
  const exts = new Set([".wav", ".koe"]);
  const refFiles = fs.readdirSync(refDir).filter((f) => exts.has(path.extname(f).toLowerCase())).sort();
  const candMap = new Map();
  for (const f of fs.readdirSync(candDir)) {
    const ext = path.extname(f).toLowerCase();
    if (exts.has(ext)) candMap.set(path.basename(f, ext), path.join(candDir, f));
  }
  const items = [];
  for (const rf of refFiles) {
    const stem = path.basename(rf, path.extname(rf));
    if (candMap.has(stem)) {
      items.push({ id: stem, ref: path.join(refDir, rf), cand: candMap.get(stem) });
    }
  }
  return items;
}

function loadManifestPairs(manifestPath) {
  const raw = fs.readFileSync(manifestPath, "utf8").trim();
  if (!raw) return [];
  if (raw.startsWith("[")) return JSON.parse(raw);
  return raw.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const args = process.argv.slice(2);
  let items = null;
  if (args.includes("--demo")) {
    items = buildSyntheticDemoBatch();
  } else if (args.includes("--manifest")) {
    const idx = args.indexOf("--manifest");
    items = loadManifestPairs(path.resolve(args[idx + 1]));
  } else if (args.includes("--ref-dir") && args.includes("--cand-dir")) {
    const rIdx = args.indexOf("--ref-dir");
    const cIdx = args.indexOf("--cand-dir");
    items = loadDirPairs(path.resolve(args[rIdx + 1]), path.resolve(args[cIdx + 1]));
  } else {
    console.error(
      "Usage:\n" +
      "  node concepts/cinderella/ear/batch_triage.mjs --demo\n" +
      "  node concepts/cinderella/ear/batch_triage.mjs --ref-dir <dirA> --cand-dir <dirB>\n" +
      "  node concepts/cinderella/ear/batch_triage.mjs --manifest <pairs.json|pairs.jsonl>"
    );
    process.exit(1);
  }
  console.log(JSON.stringify(triageBatch(items), null, 2));
}
