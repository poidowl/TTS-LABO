#!/usr/bin/env node
/**
 * Oracle upper-bound experiments for Jidou. These inject ground-truth cues
 * AFTER baseline measurement and BEFORE any v1.4 mechanism.
 *
 * (a) 2.5 ms frames vs 10 ms
 * (b) oracle place-dependent nasal anti-resonance
 * (c) oracle /r/ 15-25 ms closure
 * (d) oracle stop F2/F3 onset loci (Sussman 1991 / Delattre-Liberman 1955)
 *
 * Held-out is scored only; nothing here fits constants on held-out.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  extractJidouFrontend,
  packJidou12B,
  runJidouSemimarkovDp,
  resynthesizeFromJidou12B,
  evaluateMimiJidou,
  JIDOU_CANON_PHONES,
  JIDOU_HOP_SAMPLES,
  JIDOU_SR,
} from "../../src/index.mjs";
import { kanaToPhoneGuide } from "./kana_phones.mjs";
import { summarizeSplit } from "./jidou_metrics.mjs";
import { synthDevUtterance, synthHeldoutUtterance } from "./synth_heldout.mjs";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

// Sussman, McCaffrey & Matthews, JASA 90:1309-1325 (1991), group means, kHz axes.
// Converted to Hz: F2onset = slope * F2vowel + intercept_kHz * 1000.
const SUSSMAN_1991 = {
  labial: { slope: 0.913, interceptHz: 51 },
  alveolar: { slope: 0.538, interceptHz: 999 },
  velar: { slope: 0.786, interceptHz: 654 },
};

// Delattre, Liberman & Cooper, JASA 27:769-773 (1955).
const DELATTRE_1955_F2_LOCUS_HZ = { labial: 720, alveolar: 1800, velar: 3000 };

const STOP_PLACE = {
  p: "labial", b: "labial", py: "labial", by: "labial",
  t: "alveolar", d: "alveolar",
  k: "velar", g: "velar", ky: "velar", gy: "velar",
};

const NASALS = new Set(["m", "n", "N", "my", "ny"]);
const STOPS = new Set(Object.keys(STOP_PLACE));
const VOWELS = new Set(["a", "i", "u", "e", "o"]);

function parseArgs(argv) {
  const opts = { out: null, limit: 0, split: "both" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--out") opts.out = path.resolve(argv[++i]);
    else if (a === "--limit") opts.limit = Number(argv[++i]);
    else if (a === "--split") opts.split = argv[++i];
    else throw new Error(`Unknown option: ${a}`);
  }
  if (!opts.out) throw new Error("Missing --out");
  return opts;
}

function cloneFrames(frames) {
  return frames.map((f) => ({ ...f, erb: f.erb, glimpse: f.glimpse }));
}

function rebuild(fe, frames) {
  return { ...fe, frames, trajectory12B: packJidou12B(frames) };
}

function maeFromFrontend(fe) {
  const hopSamples = fe.hopSamples ?? JIDOU_HOP_SAMPLES;
  const parrot = resynthesizeFromJidou12B(fe.trajectory12B, {
    baseF0Hz: fe.medianF0Hz || 175,
    lambda0: fe.vessel.lambda0,
    hopSamples,
  });
  const feRe = extractJidouFrontend(parrot.samples, parrot.sr, {
    forceAnalyze: true,
    useVessel: true,
    hopSamples,
  });
  const nComp = Math.min(fe.frames.length, feRe.frames.length);
  let errAcc = 0;
  let wAcc = 0;
  const frameMae = new Float64Array(nComp);
  for (let t = 0; t < nComp; t++) {
    const w = fe.frames[t].pSp;
    let m = 0;
    for (let b = 2; b <= 19; b++) m += Math.abs(fe.frames[t].erb[b] - feRe.frames[t].erb[b]) * 4.34294;
    m /= 18;
    frameMae[t] = m;
    if (w < 0.25) continue;
    errAcc += w * m;
    wAcc += w;
  }
  return { mae: wAcc > 0 ? errAcc / wAcc : 0, frameMae };
}

function mannerMae(frameMae, segments, pred) {
  let sum = 0;
  let n = 0;
  for (const seg of segments) {
    if (!pred(seg.phone)) continue;
    const t0 = Math.max(0, seg.startFrame);
    const t1 = Math.min(frameMae.length, seg.endFrame);
    for (let t = t0; t < t1; t++) {
      sum += frameMae[t];
      n++;
    }
  }
  return n ? sum / n : null;
}

function sussmanF2(place, f2Vowel) {
  const eq = SUSSMAN_1991[place];
  let f2 = eq.slope * f2Vowel + eq.interceptHz;
  if (place === "velar" && f2Vowel < 1200) {
    // Delattre 1955: velar locus is undefined/low for back vowels; keep a low locus near the vowel.
    f2 = Math.min(f2, Math.max(DELATTRE_1955_F2_LOCUS_HZ.labial, f2Vowel));
  }
  return f2;
}

function applyNasalOracle(frames, segments) {
  const out = cloneFrames(frames);
  for (const seg of segments) {
    if (!NASALS.has(seg.phone)) continue;
    const spec = JIDOU_CANON_PHONES[seg.phone];
    for (let t = seg.startFrame; t < seg.endFrame && t < out.length; t++) {
      out[t].velumNasal = Math.max(out[t].velumNasal, spec.nasal);
      out[t].constrPlace = spec.place;
      out[t].constrDeg = Math.max(out[t].constrDeg, spec.constr);
    }
  }
  return out;
}

function applyTapOracle(frames, segments, hopSamples) {
  const out = cloneFrames(frames);
  const hopMs = (hopSamples / JIDOU_SR) * 1000;
  const targetFrames = Math.max(1, Math.round(20 / hopMs)); // 20 ms midpoint of 15-25 ms
  for (const seg of segments) {
    if (seg.phone !== "r") continue;
    const mid = (seg.startFrame + seg.endFrame) >> 1;
    const half = Math.max(1, Math.floor(targetFrames / 2));
    const t0 = Math.max(seg.startFrame, mid - half);
    const t1 = Math.min(seg.endFrame, t0 + targetFrames);
    for (let t = t0; t < t1 && t < out.length; t++) {
      out[t].subEdgeCode = 7;
      out[t].constrDeg = Math.max(out[t].constrDeg, 0.78);
      out[t].f3Hz = Math.max(1800, out[t].f3Hz - 220);
    }
  }
  return out;
}

function applyStopLocusOracle(frames, segments) {
  const out = cloneFrames(frames);
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (!STOPS.has(seg.phone)) continue;
    const next = segments[i + 1];
    if (!next || !VOWELS.has(next.phone)) continue;
    const place = STOP_PLACE[seg.phone];
    const mid = Math.min(out.length - 1, (next.startFrame + next.endFrame) >> 1);
    const f2V = out[mid].f2Hz;
    const f3V = out[mid].f3Hz;
    const f2On = sussmanF2(place, f2V);
    let f3On = f3V;
    if (place === "labial") f3On = Math.min(f3V, 2450);
    else if (place === "alveolar") f3On = Math.max(f3V, 2650);
    else f3On = Math.max(f2On + 180, Math.min(f3V, f2On + 350)); // velar pinch
    const nOn = Math.min(3, Math.max(1, next.endFrame - next.startFrame));
    for (let k = 0; k < nOn; k++) {
      const t = next.startFrame + k;
      if (t >= out.length) break;
      const a = (k + 1) / (nOn + 1);
      out[t].f2Hz = f2On * (1 - a) + f2V * a;
      out[t].f3Hz = f3On * (1 - a) + f3V * a;
    }
  }
  return out;
}

function decodeFree(fe) {
  const dp = runJidouSemimarkovDp(fe, {});
  return { hypKana: dp.kana || "", hypPhones: dp.phones || [] };
}

function collectItems(split, limit) {
  const items = [];
  if (split === "both" || split === "dev") {
    const corpus = JSON.parse(fs.readFileSync(path.join(SCRIPT_DIR, "corpus_ja.json"), "utf8"));
    const rows = limit > 0 ? corpus.slice(0, limit) : corpus;
    for (const engine of ["aris", "haruko"]) {
      for (const item of rows) {
        const wav = synthDevUtterance(engine, item);
        items.push({ split: "dev", speaker: wav.speaker, item, wav });
      }
    }
  }
  if (split === "both" || split === "heldout") {
    const corpus = JSON.parse(fs.readFileSync(path.join(SCRIPT_DIR, "heldout_ja.json"), "utf8"));
    const speakers = JSON.parse(fs.readFileSync(path.join(SCRIPT_DIR, "heldout_speakers.json"), "utf8")).speakers;
    const rows = limit > 0 ? corpus.slice(0, limit) : corpus;
    for (const speaker of speakers) {
      for (const item of rows) {
        const wav = synthHeldoutUtterance(speaker, item);
        items.push({ split: "heldout", speaker: speaker.id, item, wav });
      }
    }
  }
  return items;
}

function scoreCondition(rows) {
  return summarizeSplit(rows, { nBoot: 1000 });
}

const opts = parseArgs(process.argv.slice(2));
const items = collectItems(opts.split, opts.limit);

const buckets = {
  baseline10: { dev: [], heldout: [] },
  hop25: { dev: [], heldout: [] },
  nasal: { dev: [], heldout: [] },
  tap: { dev: [], heldout: [] },
  locus: { dev: [], heldout: [] },
};
const residual = {
  baseline10: { cl: [], p: [], r: [], nasal: [], stop: [], all: [] },
  hop25: { cl: [], p: [], r: [], nasal: [], stop: [], all: [] },
  nasal: { nasal: [], all: [] },
  tap: { r: [], all: [] },
  locus: { stop: [], all: [] },
};

for (const it of items) {
  const guide = kanaToPhoneGuide(it.item.kana);
  const baseEv = evaluateMimiJidou(it.wav.samples, it.wav.sr);
  buckets.baseline10[it.split].push({
    id: it.item.id, speaker: it.speaker, kana: it.item.kana,
    hypKana: baseEv.kana, hypPhones: baseEv.phones, closedLoopErbMaeDb: baseEv.closedLoopErbMaeDb,
  });

  const fe10 = extractJidouFrontend(it.wav.samples, it.wav.sr, { forceAnalyze: true });
  const al10 = runJidouSemimarkovDp(fe10, { guidePhones: guide });
  const mae10 = maeFromFrontend(fe10);
  residual.baseline10.all.push(mae10.mae);
  residual.baseline10.cl.push(mannerMae(mae10.frameMae, al10.segments, (p) => p === "cl"));
  residual.baseline10.p.push(mannerMae(mae10.frameMae, al10.segments, (p) => p === "p" || p === "py"));
  residual.baseline10.r.push(mannerMae(mae10.frameMae, al10.segments, (p) => p === "r"));
  residual.baseline10.nasal.push(mannerMae(mae10.frameMae, al10.segments, (p) => NASALS.has(p)));
  residual.baseline10.stop.push(mannerMae(mae10.frameMae, al10.segments, (p) => STOPS.has(p)));

  const fe25 = extractJidouFrontend(it.wav.samples, it.wav.sr, { forceAnalyze: true, hopSamples: 40 });
  const dp25 = runJidouSemimarkovDp(fe25, {});
  const mae25 = maeFromFrontend(fe25);
  const al25 = runJidouSemimarkovDp(fe25, { guidePhones: guide });
  buckets.hop25[it.split].push({
    id: it.item.id, speaker: it.speaker, kana: it.item.kana,
    hypKana: dp25.kana, hypPhones: dp25.phones, closedLoopErbMaeDb: Number(mae25.mae.toFixed(3)),
  });
  residual.hop25.all.push(mae25.mae);
  residual.hop25.cl.push(mannerMae(mae25.frameMae, al25.segments, (p) => p === "cl"));
  residual.hop25.p.push(mannerMae(mae25.frameMae, al25.segments, (p) => p === "p" || p === "py"));
  residual.hop25.r.push(mannerMae(mae25.frameMae, al25.segments, (p) => p === "r"));
  residual.hop25.nasal.push(mannerMae(mae25.frameMae, al25.segments, (p) => NASALS.has(p)));
  residual.hop25.stop.push(mannerMae(mae25.frameMae, al25.segments, (p) => STOPS.has(p)));

  const nasalFrames = applyNasalOracle(fe10.frames, al10.segments);
  const feNasal = rebuild(fe10, nasalFrames);
  const decN = decodeFree(feNasal);
  const maeN = maeFromFrontend(feNasal);
  buckets.nasal[it.split].push({
    id: it.item.id, speaker: it.speaker, kana: it.item.kana,
    hypKana: decN.hypKana, hypPhones: decN.hypPhones, closedLoopErbMaeDb: Number(maeN.mae.toFixed(3)),
  });
  residual.nasal.all.push(maeN.mae);
  residual.nasal.nasal.push(mannerMae(maeN.frameMae, al10.segments, (p) => NASALS.has(p)));

  const tapFrames = applyTapOracle(fe10.frames, al10.segments, fe10.hopSamples ?? 160);
  const feTap = rebuild(fe10, tapFrames);
  const decT = decodeFree(feTap);
  const maeT = maeFromFrontend(feTap);
  buckets.tap[it.split].push({
    id: it.item.id, speaker: it.speaker, kana: it.item.kana,
    hypKana: decT.hypKana, hypPhones: decT.hypPhones, closedLoopErbMaeDb: Number(maeT.mae.toFixed(3)),
  });
  residual.tap.all.push(maeT.mae);
  residual.tap.r.push(mannerMae(maeT.frameMae, al10.segments, (p) => p === "r"));

  const locFrames = applyStopLocusOracle(fe10.frames, al10.segments);
  const feLoc = rebuild(fe10, locFrames);
  const decL = decodeFree(feLoc);
  const maeL = maeFromFrontend(feLoc);
  buckets.locus[it.split].push({
    id: it.item.id, speaker: it.speaker, kana: it.item.kana,
    hypKana: decL.hypKana, hypPhones: decL.hypPhones, closedLoopErbMaeDb: Number(maeL.mae.toFixed(3)),
  });
  residual.locus.all.push(maeL.mae);
  residual.locus.stop.push(mannerMae(maeL.frameMae, al10.segments, (p) => STOPS.has(p)));

  process.stderr.write(`[oracle] ${it.split} ${it.speaker} ${it.item.id}\n`);
}

function mean(xs) {
  const v = xs.filter((x) => Number.isFinite(x));
  if (!v.length) return null;
  return Number((v.reduce((a, b) => a + b, 0) / v.length).toFixed(3));
}

function packResidual(obj) {
  const out = {};
  for (const [k, arr] of Object.entries(obj)) out[k] = mean(arr);
  return out;
}

const report = {
  generatedAt: new Date().toISOString(),
  citations: {
    sussman1991: "Sussman, McCaffrey & Matthews, JASA 90:1309-1325 (1991): /b/ 0.913x+0.051 kHz, /d/ 0.538x+0.999 kHz, /g/ 0.786x+0.654 kHz",
    delattre1955: "Delattre, Liberman & Cooper, JASA 27:769-773 (1955): F2 loci b=720 Hz, d=1800 Hz, g=3000 Hz (front vowels)",
  },
  conditions: {},
  residualMaeDb: {
    baseline10: packResidual(residual.baseline10),
    hop25: packResidual(residual.hop25),
    nasalOracle: packResidual(residual.nasal),
    tapOracle: packResidual(residual.tap),
    locusOracle: packResidual(residual.locus),
  },
};

for (const [cond, splits] of Object.entries(buckets)) {
  report.conditions[cond] = {};
  for (const split of ["dev", "heldout"]) {
    if (splits[split].length) report.conditions[cond][split] = scoreCondition(splits[split]);
  }
}

fs.mkdirSync(path.dirname(opts.out), { recursive: true });
fs.writeFileSync(opts.out, JSON.stringify(report, null, 2) + "\n");

for (const [cond, splits] of Object.entries(report.conditions)) {
  for (const [split, s] of Object.entries(splits)) {
    console.log(
      `${cond} ${split}: n=${s.n} CER=${s.kanaCer.pct}% [${s.kanaCer.ci95}] PER=${s.phonePer.pct}% MAE=${s.meanClosedLoopErbMaeDb}`
    );
  }
}
console.log("residual", JSON.stringify(report.residualMaeDb, null, 2));
