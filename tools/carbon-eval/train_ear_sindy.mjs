#!/usr/bin/env node
/**
 * Fit Ear-SINDy on training / DEV speech only.
 * This script must not read the sealed held-out lists.
 *
 * Usage:
 *   node tools/carbon-eval/train_ear_sindy.mjs --out /tmp/ear-sindy-model.json
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runJidouSemimarkovDp } from "../../src/mimi_jidou.mjs";
import {
  EAR_SINDY_PHONES,
  EAR_SINDY_VERSION,
  computeEarSindyFeatureRow,
  countActiveFeatures,
  extractEarSindyTrajectory,
  fitMultinomialL1,
  framesFromAlignment,
  getEarSindyLibrary,
  screenEarSindyFeatures,
  serializeEarSindyModel,
  standardizeApply,
  standardizeFit,
} from "../../src/ear_sindy.mjs";
import { kanaToPhoneGuide } from "./kana_phones.mjs";
import { EAR_SINDY_TRAIN_SPEAKERS, synthEarSindyTrainUtterance } from "./synth_ear_sindy_train.mjs";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const opts = {
    out: null,
    maxFrames: 9000,
    keep: 900,
    lambda: 0.018,
    steps: 36,
    nBoot: 24,
    seed: 20270102,
    limitSentences: 0,
    speakers: null,
    includeDev: true,
    balance: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--out") opts.out = path.resolve(argv[++i]);
    else if (a === "--max-frames") opts.maxFrames = Number(argv[++i]);
    else if (a === "--keep") opts.keep = Number(argv[++i]);
    else if (a === "--lambda") opts.lambda = Number(argv[++i]);
    else if (a === "--steps") opts.steps = Number(argv[++i]);
    else if (a === "--n-boot") opts.nBoot = Number(argv[++i]);
    else if (a === "--limit-sentences") opts.limitSentences = Number(argv[++i]);
    else if (a === "--speakers") opts.speakers = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--no-dev") opts.includeDev = false;
    else if (a === "--balance") opts.balance = true;
    else if (a === "-h" || a === "--help") {
      console.log("Usage: node tools/carbon-eval/train_ear_sindy.mjs --out model.json");
      process.exit(0);
    } else {
      throw new Error(`Unknown option: ${a}`);
    }
  }
  if (!opts.out) throw new Error("Missing --out");
  return opts;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function loadTrainItems(includeDev, limit) {
  const extra = JSON.parse(fs.readFileSync(path.join(SCRIPT_DIR, "ear_sindy_train_ja.json"), "utf8"));
  const items = extra.map((x) => ({ ...x, source: "ear-sindy-train" }));
  if (includeDev) {
    const dev = JSON.parse(fs.readFileSync(path.join(SCRIPT_DIR, "corpus_ja.json"), "utf8"));
    for (const x of dev) items.push({ id: x.id, kana: x.kana, source: "carbon-eval-dev" });
  }
  return limit > 0 ? items.slice(0, limit) : items;
}

function collectUtterance(speaker, item) {
  const wav = synthEarSindyTrainUtterance(speaker, item);
  const traj = extractEarSindyTrajectory(wav.samples, wav.sr);
  const fe = traj.frontend;
  const aligned = runJidouSemimarkovDp(fe, { guidePhones: kanaToPhoneGuide(item.kana) });
  const y = framesFromAlignment(aligned.segments, traj.numFrames);
  return {
    id: item.id,
    source: item.source,
    speaker: speaker.id,
    kana: item.kana,
    traj,
    y,
    nSpeech: Array.from(y).filter((v) => v >= 0).length,
  };
}

function sampleFrames(utterances, maxFrames, seed, balance) {
  const rng = mulberry32(seed);
  const pool = [];
  const byClass = new Map();
  for (let u = 0; u < utterances.length; u++) {
    const y = utterances[u].y;
    for (let t = 0; t < y.length; t++) {
      if (y[t] < 0) continue;
      const rec = { u, t, y: y[t] };
      pool.push(rec);
      if (!byClass.has(y[t])) byClass.set(y[t], []);
      byClass.get(y[t]).push(rec);
    }
  }
  if (!balance) {
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = pool[i];
      pool[i] = pool[j];
      pool[j] = tmp;
    }
    return { poolSize: pool.length, frames: pool.slice(0, Math.min(maxFrames, pool.length)), perClass: null, nClasses: byClass.size };
  }
  const classes = [...byClass.keys()];
  const perClass = Math.max(8, Math.floor(maxFrames / Math.max(1, classes.length)));
  const frames = [];
  for (const c of classes) {
    const arr = byClass.get(c);
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    frames.push(...arr.slice(0, Math.min(perClass, arr.length)));
  }
  for (let i = frames.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = frames[i];
    frames[i] = frames[j];
    frames[j] = tmp;
  }
  return { poolSize: pool.length, frames: frames.slice(0, maxFrames), perClass, nClasses: classes.length };
}

function materialize(utterances, library, frames, indices) {
  const P = indices.length;
  const n = frames.length;
  const X = new Float64Array(n * P);
  const y = new Int32Array(n);
  const uttIndex = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const { u, t } = frames[i];
    const traj = utterances[u].traj;
    const row = computeEarSindyFeatureRow(traj, library, t, indices);
    for (let k = 0; k < P; k++) X[i * P + k] = row[k];
    y[i] = frames[i].y;
    uttIndex[i] = u;
    if ((i + 1) % 1000 === 0) process.stderr.write(`[materialize] ${i + 1}/${n} p=${P}\n`);
  }
  return { X, y, uttIndex, n, p: P };
}

function compactModel(library, screenIds, fit, scaler, trainMeta, stability) {
  const active = countActiveFeatures(fit.weights, 1e-4);
  const featureIds = active.active.map((j) => screenIds[j]);
  const weights = active.active.map((j) => Float64Array.from(fit.weights[j]));
  const mean = Float64Array.from(active.active.map((j) => scaler.mean[j]));
  const std = Float64Array.from(active.active.map((j) => scaler.std[j]));
  const rules = featureIds.map((fid, k) => {
    const cand = library[fid];
    const w = weights[k];
    let bestC = 0;
    let bestAbs = 0;
    const byPhone = {};
    for (let c = 0; c < EAR_SINDY_PHONES.length; c++) {
      byPhone[EAR_SINDY_PHONES[c]] = Number(w[c].toFixed(4));
      if (Math.abs(w[c]) > bestAbs) {
        bestAbs = Math.abs(w[c]);
        bestC = c;
      }
    }
    return {
      featureId: fid,
      ja: cand.ja,
      en: cand.en,
      kind: cand.kind,
      topPhone: EAR_SINDY_PHONES[bestC],
      topWeight: Number(w[bestC].toFixed(4)),
      absWeight: Number(bestAbs.toFixed(4)),
      byPhone,
      stability: stability ? stability[fid] ?? 0 : null,
    };
  }).sort((a, b) => b.absWeight - a.absWeight);

  return serializeEarSindyModel({
    version: EAR_SINDY_VERSION,
    librarySize: library.length,
    phones: [...EAR_SINDY_PHONES],
    featureIds,
    mean,
    std,
    intercept: fit.intercept,
    weights,
    rules,
    train: trainMeta,
    stability,
  });
}

const opts = parseArgs(process.argv.slice(2));
const library = getEarSindyLibrary();
const items = loadTrainItems(opts.includeDev, opts.limitSentences);
const speakers = opts.speakers
  ? EAR_SINDY_TRAIN_SPEAKERS.filter((s) => opts.speakers.includes(s.id))
  : EAR_SINDY_TRAIN_SPEAKERS;

const utterances = [];
for (const speaker of speakers) {
  for (const item of items) {
    const u = collectUtterance(speaker, item);
    utterances.push(u);
    process.stderr.write(`[train-collect] ${speaker.id} ${item.id} frames=${u.traj.numFrames} labeled=${u.nSpeech}\n`);
  }
}

const sampled = sampleFrames(utterances, opts.maxFrames, opts.seed, opts.balance);
process.stderr.write(`[train] labeled pool=${sampled.poolSize} sampled=${sampled.frames.length} classes=${sampled.nClasses} perClass=${sampled.perClass} library=${library.length}\n`);

const allIdx = library.map((_, i) => i);
const full = materialize(utterances, library, sampled.frames, allIdx);
const screenLocal = screenEarSindyFeatures(full.X, full.y, full.n, full.p, EAR_SINDY_PHONES.length, opts.keep);
const screenIds = screenLocal;
process.stderr.write(`[train] screened ${screenIds.length} / ${library.length}\n`);

const screened = materialize(utterances, library, sampled.frames, screenIds);
const scaler = standardizeFit(screened.X, screened.n, screened.p);
const Z = standardizeApply(screened.X, screened.n, screened.p, scaler.mean, scaler.std);
const classCount = new Int32Array(EAR_SINDY_PHONES.length);
for (let i = 0; i < screened.n; i++) classCount[screened.y[i]]++;
const classWeight = new Float64Array(EAR_SINDY_PHONES.length);
for (let c = 0; c < EAR_SINDY_PHONES.length; c++) {
  classWeight[c] = screened.n / Math.max(1, EAR_SINDY_PHONES.length * classCount[c]);
}
const fit = fitMultinomialL1(Z, screened.y, screened.n, screened.p, EAR_SINDY_PHONES.length, {
  lambda: opts.lambda,
  steps: opts.steps,
  lr: 0.18,
  seed: opts.seed,
  classWeight: opts.balance ? classWeight : null,
});
const active = countActiveFeatures(fit.weights);
process.stderr.write(`[train] active=${active.n} loss=${fit.loss}\n`);

const stability = {};
if (opts.nBoot > 0) {
  const rng = mulberry32(opts.seed + 17);
  const hits = new Map();
  for (let b = 0; b < opts.nBoot; b++) {
    const drawU = [];
    for (let i = 0; i < utterances.length; i++) drawU.push(Math.floor(rng() * utterances.length));
    const bootFrames = [];
    for (const u of drawU) {
      const y = utterances[u].y;
      for (let t = 0; t < y.length; t++) if (y[t] >= 0 && rng() < 0.35) bootFrames.push({ u, t, y: y[t] });
    }
    if (bootFrames.length < 200) continue;
    const bootTake = bootFrames.slice(0, Math.min(2800, opts.maxFrames, bootFrames.length));
    const mat = materialize(utterances, library, bootTake, screenIds);
    const sc = standardizeFit(mat.X, mat.n, mat.p);
    const Zb = standardizeApply(mat.X, mat.n, mat.p, sc.mean, sc.std);
    const fb = fitMultinomialL1(Zb, mat.y, mat.n, mat.p, EAR_SINDY_PHONES.length, {
      lambda: opts.lambda,
      steps: Math.max(16, Math.floor(opts.steps * 0.6)),
      lr: 0.18,
      seed: opts.seed + b + 3,
      classWeight: opts.balance ? classWeight : null,
    });
    const act = countActiveFeatures(fb.weights);
    for (const j of act.active) {
      const fid = screenIds[j];
      hits.set(fid, (hits.get(fid) || 0) + 1);
    }
    process.stderr.write(`[stability] boot ${b + 1}/${opts.nBoot} active=${act.n}\n`);
  }
  for (const [fid, h] of hits) stability[fid] = Number((h / opts.nBoot).toFixed(3));
}

const model = compactModel(library, screenIds, fit, scaler, {
  nUtterances: utterances.length,
  nSentences: items.length,
  speakers: speakers.map((s) => s.id),
  sentences: items.map((x) => ({ id: x.id, kana: x.kana, source: x.source })),
  labeledPool: sampled.poolSize,
  sampledFrames: sampled.frames.length,
  screened: screenIds.length,
  lambda: opts.lambda,
  steps: opts.steps,
  nBoot: opts.nBoot,
  balance: opts.balance,
  jsutUsed: false,
  note: "Training used only repo synthesizers and carbon-eval DEV sentences. Sealed held-out sentences/speakers were not used.",
}, stability);

fs.mkdirSync(path.dirname(opts.out), { recursive: true });
fs.writeFileSync(opts.out, JSON.stringify(model, null, 2) + "\n");
const bytes = fs.statSync(opts.out).size;
console.log(JSON.stringify({
  out: opts.out,
  librarySize: library.length,
  activeRules: model.featureIds.length,
  modelFileBytes: bytes,
  modelBytesField: model.modelBytes,
  nUtterances: utterances.length,
  trainLoss: fit.loss,
}, null, 2));
