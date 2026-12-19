#!/usr/bin/env node
/**
 * concepts/helium/verify_helium_voice.mjs
 *
 * Comprehensive Glassbox Verification, Ablation & Anti-Goodhart Suite for glassbox_fs01_tts.mjs.
 * Uses ONLY deterministic synthetic Japanese kana inputs and unmodified TTS-LABO auditors.
 * Zero private recordings, zero impersonation claims (listening: "unrated").
 */

import { createHash } from "node:crypto";
import { synthHeliumFs01, resolveHeliumFs01, HELIUM_PRESETS } from "./glassbox_fs01_tts.mjs";
import { FS01_SR, FS01_RES_EDGES, FS01_RES_BANDS, parseFs01Bytes, decodeFs01 } from "./fs01_codec.mjs";
import { decodeFs01 as decodeFs01Live, computeEffectiveDimensionTrajectory } from "../live/fs01_d_metric.mjs";
import { evaluateMimi01 } from "../../src/mimi_audit.mjs";
import { measureAirCaress1D } from "../../src/air_caress.mjs";
import { measureCrossBandLink1D } from "../../src/cross_band_link.mjs";
import { measureVowelSobriety } from "../../src/vowel_svd_flight.mjs";
import { detectYopparai } from "../../neon/solo02_kawaii/yopparai_detector.mjs";
import { synthHaruko } from "../../src/engines/haruko.mjs";
import { synthSolo02 } from "../../src/engines/solo02.mjs";

const DEV_SENTENCES = [
  "きょうもいちにち、おつかれさま。",
  "もうちょっとだけ、ここにいて。",
  "それでね、ゆっくりはなしてみよう。",
];

const HELD_OUT_SENTENCES = [
  "あしたのあさは、あたたかいおちゃをいれようね。",
  "まどのそとで、あめがおとをたててふっているよ。",
];
const HELD_OUT_SHA256 = createHash("sha256").update(HELD_OUT_SENTENCES.join("\n")).digest("hex");

const COUNTEREXAMPLES = [
  { id: "high_f0", text: "うわあ、すごいね、ほんとうなの？", opts: { f0ShiftSt: 3.0 } },
  { id: "low_f0", text: "しずかなよるに、ゆっくりねむろう。", opts: { f0ShiftSt: -4.5 } },
  { id: "breathy_whisper", text: "ねえ、きこえる？そばにいるよ。", opts: { preset: "helium_whisper_soft" } },
  { id: "plosives_sibilants", text: "さしすせそ、たちつてと、ぱぴぷぺぽ、きゃしゅちょ。", opts: {} },
  { id: "long_vowels", text: "あーーーー、いーーーー、おーーーー。", opts: {} },
  { id: "phrase_tail", text: "それでね、すこしだけ、ここにいて。", opts: {} },
];

function median(arr) {
  if (!arr.length) return null;
  const s = arr.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return (s.length & 1) ? s[m] : 0.5 * (s[m - 1] + s[m]);
}

function std(arr) {
  if (arr.length < 2) return 0;
  const mu = arr.reduce((a, b) => a + b, 0) / arr.length;
  return Math.sqrt(arr.reduce((s, x) => s + (x - mu) ** 2, 0) / arr.length);
}

function r2(x, d = 3) {
  return x === null || !Number.isFinite(x) ? null : Number(x.toFixed(d));
}

function analyzeFs01Grammar(fs01Bytes, rowMeta) {
  const parsed = parseFs01Bytes(fs01Bytes);
  const midSnrDb = [];
  const upperBandDbRows = [[], [], []]; // bands 9, 10, 11 (4.9 .. 11.8 kHz)
  const lowResRelH1Db = [];
  const h1MinusH2 = [];
  const f2s = [];
  const f3s = [];
  let activeNonPause = 0;
  let zeroResActive = 0;
  let transRows = 0;
  let voicedRows = 0;
  let lowResPowSum = 0;
  let totalVoicedPowSum = 0;
  let prevAtomFreqs = new Set();
  let slotChurnSum = 0;
  let slotChurnCount = 0;
  let h1LockMisses = 0;

  for (let i = 0; i < parsed.rowCount; i++) {
    const row = parsed.rows[i];
    const meta = rowMeta[i] || { voiced: false, isPause: true, isTransition: false };
    const resPow = row.resLevels.reduce((s, v) => s + v * v, 0);
    if (!meta.isPause) {
      activeNonPause++;
      if (resPow < 1e-10) zeroResActive++;
      if (meta.isTransition) transRows++;
    }
    if (!meta.voiced) {
      prevAtomFreqs = new Set();
      continue;
    }
    voicedRows++;
    if (meta.f2Hz > 0) f2s.push(meta.f2Hz);
    if (meta.f3Hz > 0) f3s.push(meta.f3Hz);

    let atomMidPow = 0;
    let resMidPow = 0;
    let lowResPow = 0;
    let totalAtomPow = 0;
    let h1Mag = 0;
    let h2Mag = 0;
    const curFreqs = new Set();

    for (let k = 0; k < row.atoms.length; k++) {
      const a = row.atoms[k];
      if (a.magQ === 0 || a.freqQ === 0) continue;
      const p = 0.5 * a.mag * a.mag;
      totalAtomPow += p;
      curFreqs.add(Math.round(a.freqHz / 20));
      if (a.freqHz >= 1200 && a.freqHz <= 3500) atomMidPow += p;
      if (k === 0) h1Mag = a.mag;
      if (k === 1) h2Mag = a.mag;
    }
    if (h1Mag < 0.006 || (0.5 * h1Mag * h1Mag) / Math.max(1e-12, totalAtomPow) <= 0.06) {
      h1LockMisses++;
    }
    if (h1Mag > 0 && h2Mag > 0) {
      h1MinusH2.push(20 * Math.log10(h1Mag / h2Mag));
    }

    for (let b = 0; b < FS01_RES_BANDS; b++) {
      const lo = FS01_RES_EDGES[b];
      const hi = FS01_RES_EDGES[b + 1];
      const p = row.resLevels[b] * row.resLevels[b];
      if (hi <= 1500) lowResPow += p;
      if (hi >= 1200 && lo <= 3500) resMidPow += p;
      if (b >= 9) {
        const db = 20 * Math.log10(Math.max(1e-6, row.resLevels[b]));
        upperBandDbRows[b - 9].push(db);
      }
    }

    lowResPowSum += lowResPow;
    totalVoicedPowSum += totalAtomPow + resPow;

    if (atomMidPow > 1e-10) {
      midSnrDb.push(10 * Math.log10(atomMidPow / Math.max(1e-12, resMidPow)));
    }
    if (h1Mag > 1e-4) {
      lowResRelH1Db.push(20 * Math.log10(Math.max(1e-7, Math.sqrt(lowResPow)) / h1Mag));
    }
    if (prevAtomFreqs.size > 0 && curFreqs.size > 0) {
      let kept = 0;
      for (const f of curFreqs) if (prevAtomFreqs.has(f)) kept++;
      slotChurnSum += 1 - kept / curFreqs.size;
      slotChurnCount++;
    }
    prevAtomFreqs = curFreqs;
  }

  return {
    voicedRows,
    activeNonPause,
    transRowsPct: r2((100 * transRows) / Math.max(1, activeNonPause), 1),
    zeroResActivePct: r2((100 * zeroResActive) / Math.max(1, activeNonPause), 2),
    midAtomOverResDb: r2(median(midSnrDb), 2),
    upperResStdDb_b9_b10_b11: upperBandDbRows.map((arr) => r2(std(arr), 2)),
    upperResStdMeanDb: r2(
      upperBandDbRows.reduce((s, arr) => s + std(arr), 0) / 3,
      2
    ),
    lowResRelH1Db: r2(median(lowResRelH1Db), 2),
    lowResPowerPct: r2((100 * lowResPowSum) / Math.max(1e-12, totalVoicedPowSum), 3),
    h1MinusH2MedDb: r2(median(h1MinusH2), 2),
    f2MedHz: r2(median(f2s), 1),
    f3MedHz: r2(median(f3s), 1),
    slotChurnPct: r2((100 * slotChurnSum) / Math.max(1, slotChurnCount), 1),
    h1LockMisses,
  };
}

function measureAudioSuite(samples, sr = FS01_SR) {
  let peak = 0;
  let sq = 0;
  let finite = true;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    if (!Number.isFinite(v)) { finite = false; break; }
    const av = Math.abs(v);
    if (av > peak) peak = av;
    sq += v * v;
  }
  const rms = Math.sqrt(sq / Math.max(1, samples.length));
  const mimi = evaluateMimi01(samples, sr);
  const mimiHits = mimi.rules ? Object.values(mimi.rules).reduce((s, r) => s + (r.count ?? 0), 0) : null;
  const caress = measureAirCaress1D(samples, sr);
  const link = measureCrossBandLink1D(samples, sr);
  const sobriety = measureVowelSobriety(samples, sr);
  const yopparai = detectYopparai(samples, sr);
  return {
    finite,
    durationMs: Math.round((samples.length * 1000) / sr),
    rms: r2(rms, 4),
    peak: r2(peak, 4),
    mimiHits,
    caressScorePct: r2(caress.caressScorePct, 1),
    electricClickFlag: Boolean(caress.electricClickFlag),
    vacuumPauseFlag: Boolean(caress.vacuumPauseFlag),
    linkDiffCosine: r2(link.diffCosine, 3),
    sobrietyScorePct: r2(sobriety.sobrietyScorePct ?? null, 1),
    sobrietyFlags: sobriety.flags || [],
    yopparaiScore: r2(yopparai.yopparaiScore, 1),
    yopparaiTrap: Boolean(yopparai.trapFlag),
  };
}

function runCausalityAudit() {
  const prefix = "あしたのあさは、";
  const baseText = prefix + "あたたかいおちゃをいれようね。";
  const mutText = prefix + "ざざざざざぱぴぷぺぽぐぐぐぐ。";
  const a = resolveHeliumFs01(baseText, { preset: "helium_airy", seed: 108 });
  const b = resolveHeliumFs01(mutText, { preset: "helium_airy", seed: 108 });

  const prefixOnly = resolveHeliumFs01(prefix, { preset: "helium_airy", seed: 108 });
  let prefixPauseStart = -1;
  for (let i = 0; i < prefixOnly.rowMeta.length; i++) {
    if (prefixOnly.rowMeta[i].isPause && i > 10) {
      prefixPauseStart = i;
      break;
    }
  }
  const safeRowEnd = Math.max(10, prefixPauseStart - 15);
  let payloadByteDiffs = 0;
  let headerLenByteDiffs = 0;
  const byteEnd = 16 + safeRowEnd * 52;
  for (let i = 0; i < byteEnd; i++) {
    if (a.fs01[i] !== b.fs01[i]) {
      if (i >= 8 && i < 16) headerLenByteDiffs++;
      else payloadByteDiffs++;
    }
  }
  const pcmA = synthHeliumFs01(baseText, { preset: "helium_airy", seed: 108 }).samples;
  const pcmB = synthHeliumFs01(mutText, { preset: "helium_airy", seed: 108 }).samples;
  const sampleEnd = Math.max(0, (safeRowEnd - 2) * 480);
  let sampleDiffs = 0;
  for (let i = 0; i < sampleEnd; i++) {
    if (pcmA[i] !== pcmB[i]) sampleDiffs++;
  }
  return {
    checkedRows: safeRowEnd,
    checkedSamples: sampleEnd,
    headerLengthBytesChanged: headerLenByteDiffs,
    fs01PayloadByteDiffs: payloadByteDiffs,
    pcmSampleDiffs: sampleDiffs,
    passBitExactCausal: payloadByteDiffs === 0 && sampleDiffs === 0,
  };
}

function runCrossDecoderAudit(text) {
  const { fs01, samples } = synthHeliumFs01(text, { preset: "helium_airy", seed: 108 });
  const stdPcm = decodeFs01(fs01, { residualScale: 1.0, seed: 108 });
  const livePcm = decodeFs01Live(fs01, { residualScale: 1.0, seed: 108 });
  const liveNoRes = decodeFs01Live(fs01, { residualScale: 0.0, seed: 108 });

  const ok = (arr) => arr.length === samples.length && arr.every(Number.isFinite);
  const dFull = computeEffectiveDimensionTrajectory(Float64Array.from(livePcm)).points.filter((p) => !p.missing).map((p) => p.d);
  const dNoRes = computeEffectiveDimensionTrajectory(Float64Array.from(liveNoRes)).points.filter((p) => !p.missing).map((p) => p.d);
  return {
    fs01Bytes: fs01.byteLength,
    sparklessOk: ok(samples),
    codecStdOk: ok(stdPcm),
    liveDecoderOk: ok(livePcm),
    dualD_withResidual_med: r2(median(dFull), 3),
    dualD_zeroResidual_med: r2(median(dNoRes), 3),
    dualD_residualDelta: r2((median(dFull) ?? 0) - (median(dNoRes) ?? 0), 3),
  };
}

function evaluateConfig(label, texts, opts = {}) {
  const grammars = [];
  const suites = [];
  for (const t of texts) {
    const out = synthHeliumFs01(t, opts);
    grammars.push(analyzeFs01Grammar(out.fs01, out.rowMeta));
    suites.push(measureAudioSuite(out.samples, FS01_SR));
  }
  const avg = (arr, fn) => {
    const vals = arr.map(fn).filter((v) => typeof v === "number" && Number.isFinite(v));
    return vals.length ? r2(vals.reduce((s, v) => s + v, 0) / vals.length, 3) : null;
  };
  return {
    label,
    n: texts.length,
    grammar: {
      midAtomOverResDb: avg(grammars, (g) => g.midAtomOverResDb),
      upperResStdMeanDb: avg(grammars, (g) => g.upperResStdMeanDb),
      lowResRelH1Db: avg(grammars, (g) => g.lowResRelH1Db),
      lowResPowerPct: avg(grammars, (g) => g.lowResPowerPct),
      h1MinusH2MedDb: avg(grammars, (g) => g.h1MinusH2MedDb),
      f2MedHz: avg(grammars, (g) => g.f2MedHz),
      f3MedHz: avg(grammars, (g) => g.f3MedHz),
      transRowsPct: avg(grammars, (g) => g.transRowsPct),
      zeroResActivePct: avg(grammars, (g) => g.zeroResActivePct),
      slotChurnPct: avg(grammars, (g) => g.slotChurnPct),
      h1LockMisses: grammars.reduce((s, g) => s + g.h1LockMisses, 0),
    },
    audio: {
      allFinite: suites.every((s) => s.finite),
      maxPeak: r2(Math.max(...suites.map((s) => s.peak)), 4),
      rmsMean: avg(suites, (s) => s.rms),
      mimiHitsTotal: suites.reduce((s, x) => s + (x.mimiHits ?? 0), 0),
      caressScorePct: avg(suites, (s) => s.caressScorePct),
      clickFlags: suites.filter((s) => s.electricClickFlag).length,
      vacuumFlags: suites.filter((s) => s.vacuumPauseFlag).length,
      linkDiffCosine: avg(suites, (s) => s.linkDiffCosine),
      sobrietyScorePct: avg(suites, (s) => s.sobrietyScorePct),
      sobrietySuspects: suites.filter((s) => s.sobrietyFlags.length > 0).length,
      yopparaiScore: avg(suites, (s) => s.yopparaiScore),
      yopparaiTraps: suites.filter((s) => s.yopparaiTrap).length,
    },
  };
}

function evaluateExternalBaseline(label, fn) {
  const suites = DEV_SENTENCES.map((t) => {
    const out = fn(t);
    return measureAudioSuite(out.samples, out.sr || out.sampleRate || 48000);
  });
  const avg = (fn2) => {
    const vals = suites.map(fn2).filter((v) => typeof v === "number" && Number.isFinite(v));
    return vals.length ? r2(vals.reduce((s, v) => s + v, 0) / vals.length, 3) : null;
  };
  return {
    label,
    n: suites.length,
    audio: {
      allFinite: suites.every((s) => s.finite),
      maxPeak: r2(Math.max(...suites.map((s) => s.peak)), 4),
      rmsMean: avg((s) => s.rms),
      mimiHitsTotal: suites.reduce((s, x) => s + (x.mimiHits ?? 0), 0),
      caressScorePct: avg((s) => s.caressScorePct),
      clickFlags: suites.filter((s) => s.electricClickFlag).length,
      vacuumFlags: suites.filter((s) => s.vacuumPauseFlag).length,
      linkDiffCosine: avg((s) => s.linkDiffCosine),
      sobrietyScorePct: avg((s) => s.sobrietyScorePct),
      sobrietySuspects: suites.filter((s) => s.sobrietyFlags.length > 0).length,
      yopparaiScore: avg((s) => s.yopparaiScore),
      yopparaiTraps: suites.filter((s) => s.yopparaiTrap).length,
    },
  };
}

const report = {
  experiment: "Helium Glassbox FS01 Vocal-Tract Verification & Ablation Suite",
  note: "Original textbook-phonetics pure-JS DSP (no recordings, no impersonation, listening: unrated)",
  heldOutSha256: HELD_OUT_SHA256,
  causality: runCausalityAudit(),
  crossDecoder: runCrossDecoderAudit(DEV_SENTENCES[0]),
  devPresets: [
    evaluateConfig("helium_airy", DEV_SENTENCES, { preset: "helium_airy" }),
    evaluateConfig("helium_modal", DEV_SENTENCES, { preset: "helium_modal" }),
    evaluateConfig("helium_whisper_soft", DEV_SENTENCES, { preset: "helium_whisper_soft" }),
  ],
  externalBaselines: [
    evaluateExternalBaseline("repo_haruko_default", (t) => synthHaruko(t)),
    evaluateExternalBaseline("repo_solo02_default", (t) => synthSolo02(t)),
  ],
  ablations: [
    evaluateConfig("ablation_all_handoff_flaws", DEV_SENTENCES, {
      preset: "helium_airy",
      lorentzSmear: true,
      staticUpperRes: true,
      vacuumGaps: true,
      lowBandSpill: true,
    }),
    evaluateConfig("ablation_lorentz_smear", DEV_SENTENCES, { preset: "helium_airy", lorentzSmear: true }),
    evaluateConfig("ablation_static_upper_res", DEV_SENTENCES, { preset: "helium_airy", staticUpperRes: true }),
    evaluateConfig("ablation_vacuum_gaps", DEV_SENTENCES, { preset: "helium_airy", vacuumGaps: true }),
    evaluateConfig("ablation_low_band_spill", DEV_SENTENCES, { preset: "helium_airy", lowBandSpill: true }),
    evaluateConfig("ablation_reset_phase", DEV_SENTENCES, { preset: "helium_airy", resetPhase: true }),
    evaluateConfig("ablation_no_coarticulation", DEV_SENTENCES, { preset: "helium_airy", noCoarticulation: true }),
    evaluateConfig("ablation_no_anticipation", DEV_SENTENCES, { preset: "helium_airy", noAnticipation: true }),
  ],
  counterexamples: COUNTEREXAMPLES.map((ce) =>
    evaluateConfig(`ce_${ce.id}`, [ce.text], { preset: "helium_airy", ...ce.opts })
  ),
  heldOut: evaluateConfig("held_out_helium_airy", HELD_OUT_SENTENCES, { preset: "helium_airy" }),
};

console.log(JSON.stringify(report, null, 2));
