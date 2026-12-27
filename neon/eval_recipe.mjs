#!/usr/bin/env node
/**
 * neon/eval_recipe.mjs — ローカルLLM＆0円ローカル探索用 ワンコマンド評価ランナー
 *
 * 使い方:
 *   node neon/eval_recipe.mjs                              # neon/voice_recipe.json を採点して簡潔なJSONを出力
 *   node neon/eval_recipe.mjs neon/voice_recipe.json --wav out.wav  # 採点＋試聴用WAV書き出し
 *   node neon/eval_recipe.mjs --auto-search 60             # LLM不要の0円ローカル山登り探索(60試行)→ベストを保存
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  synthHaruko,
  evaluateMimi01,
  measureCrossBandLink1D,
  measureAirCaress1D,
  measureVowelSobriety,
  measureFlightVowelSvd,
} from "../src/index.mjs";
import { encodeWavToKoe, analyzeClearVoiceKoe } from "../src/neon_clear_koe.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_RECIPE = path.join(__dirname, "voice_recipe.json");
const TEST_PHRASES = [
  "あした、すきなけしきをみにいこう。",
  "ねえ、もうちょっとだけ、ここにいて。",
];

// 安全範囲（ローカルLLMが極端な値を入れて壊さないためのガード）
const BOUNDS = {
  baseF0:           [245, 325],
  pitchSpanSt:      [4.0, 6.8],
  tractScale:       [0.98, 1.14],
  rdCore:           [0.75, 1.25],
  edgeRdBoost:      [0.20, 0.85],
  tsuyaGloss:       [0.0, 1.4],
  deepProsody:      [0.0, 0.85],
  chestBloom:       [0.0, 0.35],
  creakyEdge:       [0.0, 0.25],
  silkFreq:         [1750, 2450],
  tiltDbPerOct:     [-9.5, -5.0],
  softAttackMs:     [11.0, 22.0],
  silkAirDb:        [-11.0, -6.5],
  tempoRate:        [0.82, 1.08],
  articulatorAsync: [0.85, 1.30],
  openABloom:       [0.40, 1.10],
  consonantClarity: [0.85, 1.15],
  vowelRichness:    [0.80, 1.30],
};

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function clampParams(params) {
  const out = {};
  for (const [k, [lo, hi]] of Object.entries(BOUNDS)) {
    if (typeof params[k] === "number" && Number.isFinite(params[k])) {
      out[k] = Number(clamp(params[k], lo, hi).toFixed(3));
    }
  }
  return out;
}

export function evaluateRecipe(recipe, opts = {}) {
  const cleanParams = clampParams(recipe.params || {});
  const preset = recipe.basePreset || "tsuya_fresh";
  const seed = opts.seed ?? 2026;

  // フレーズ1（ラボ標準 L1）で厳格評価
  const r1 = synthHaruko(TEST_PHRASES[0], { preset, ...cleanParams, seed });
  const mimi = evaluateMimi01(r1.samples, r1.sr);
  const link = measureCrossBandLink1D(r1.samples, r1.sr);
  const caress = measureAirCaress1D(r1.samples, r1.sr);
  const sobriety = measureVowelSobriety(r1.samples, r1.sr);
  const flight = measureFlightVowelSvd(r1.samples, r1.sr);
  const koe = analyzeClearVoiceKoe(encodeWavToKoe(r1.samples, r1.sr));

  // ハードゲート（違反したら減点＋明確な理由をローカルLLMに返す）
  const failures = [];
  if (mimi.rules.SOLO.status !== "PASS") failures.push(`MIMI_FAIL(events=${mimi.rules.SOLO.count})`);
  if (link.status !== "COHERENT") failures.push(`LINK_DESYNC(cos=${link.diffCosine})`);
  if (sobriety.status !== "SOBER_CRISP") failures.push(`SOBRIETY_FAIL(comb=${sobriety.pharyngealCombDb}dB,drift=${sobriety.plateauDriftDb}dB)`);
  if (caress.caressScorePct < 65) failures.push(`CARESS_LOW(${caress.caressScorePct}%)`);
  if ((cleanParams.baseF0 ?? 278) < 255 && (cleanParams.tractScale ?? 1.0) < 0.99) failures.push("AGE_TOO_MATURE");

  // 総合スコア（0..100）: ゲート通過を最優先し、瑞々しさ・艶・澄み・滑らかさを合算
  const mimiPts = mimi.rules.SOLO.status === "PASS" ? 20 : 0;
  const sobPts = sobriety.status === "SOBER_CRISP" ? 20 * (sobriety.sobrietyScorePct / 100) : 0;
  const linkPts = 15 * clamp(link.diffCosine / 0.65, 0, 1);
  const caressPts = 15 * clamp((caress.caressScorePct - 40) / 50, 0, 1);
  const tsuyaPts = 20 * clamp(koe.tsuyaScorePct / 90, 0, 1);
  const clearPts = 10 * clamp(koe.clearVoiceScorePct / 90, 0, 1);
  const totalScore = Number((mimiPts + sobPts + linkPts + caressPts + tsuyaPts + clearPts - failures.length * 12).toFixed(2));

  return {
    name: recipe.name || "unnamed",
    pass: failures.length === 0,
    totalScore,
    failures,
    metrics: {
      mimi: mimi.rules.SOLO.status,
      linkCos: Number(link.diffCosine.toFixed(3)),
      sobrietyPct: sobriety.sobrietyScorePct,
      pharyngealCombDb: sobriety.pharyngealCombDb,
      caressPct: caress.caressScorePct,
      flightSvd: flight.tractSvd90,
      clearMarginDb: koe.clearMarginDb,
      ringGlossDb: koe.ringGlossDb,
      silkDomeDb: koe.silkDomeDb,
      tsuyaScorePct: koe.tsuyaScorePct,
    },
    _wav1: r1.wav,
    _cleanParams: cleanParams,
  };
}

export function isMainEntry(metaUrl, argv1) {
  if (!argv1) return false;
  try {
    return fs.realpathSync(fileURLToPath(metaUrl)) === fs.realpathSync(argv1);
  } catch {
    return false;
  }
}

// CLI エントリ
if (isMainEntry(import.meta.url, process.argv[1])) {
  const args = process.argv.slice(2);
  let recipePath = DEFAULT_RECIPE;
  let wavOut = null;
  let autoSteps = 0;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--wav" && args[i + 1]) { wavOut = args[++i]; }
    else if (args[i] === "--auto-search" && args[i + 1]) { autoSteps = Math.max(1, parseInt(args[++i], 10) || 30); }
    else if (!args[i].startsWith("--")) { recipePath = path.resolve(args[i]); }
  }

  const recipe = JSON.parse(fs.readFileSync(recipePath, "utf8"));

  if (autoSteps > 0) {
    // トークン0円のローカル山登り探索
    let bestRecipe = { ...recipe, params: clampParams(recipe.params || {}) };
    let bestEval = evaluateRecipe(bestRecipe);
    const keys = Object.keys(BOUNDS);
    let seed = 1337;
    const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

    for (let step = 1; step <= autoSteps; step++) {
      const candParams = { ...bestRecipe.params };
      const nMut = 1 + Math.floor(rand() * 3);
      for (let m = 0; m < nMut; m++) {
        const k = keys[Math.floor(rand() * keys.length)];
        const [lo, hi] = BOUNDS[k];
        const span = (hi - lo) * 0.14;
        const cur = candParams[k] ?? (lo + hi) * 0.5;
        candParams[k] = Number(clamp(cur + (rand() * 2 - 1) * span, lo, hi).toFixed(3));
      }
      const candRecipe = { ...bestRecipe, params: candParams };
      const ev = evaluateRecipe(candRecipe);
      if (ev.totalScore > bestEval.totalScore) {
        bestRecipe = candRecipe;
        bestEval = ev;
      }
    }
    const bestOutPath = path.join(__dirname, "best_recipe.json");
    fs.writeFileSync(bestOutPath, JSON.stringify(bestRecipe, null, 2) + "\n");
    if (wavOut) fs.writeFileSync(wavOut, bestEval._wav1);
    const { _wav1, _cleanParams, ...summary } = bestEval;
    console.log(JSON.stringify({ mode: "auto-search", steps: autoSteps, savedTo: "neon/best_recipe.json", best: summary }, null, 2));
  } else {
    const ev = evaluateRecipe(recipe);
    if (wavOut) fs.writeFileSync(wavOut, ev._wav1);
    const { _wav1, _cleanParams, ...summary } = ev;
    console.log(JSON.stringify(summary, null, 2));
  }
}
