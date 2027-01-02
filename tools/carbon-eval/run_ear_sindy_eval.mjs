#!/usr/bin/env node
/**
 * Evaluate Ear-SINDy on carbon-eval DEV and, only when asked, the sealed held-out set.
 * Held-out must not be used for fitting or threshold search.
 *
 * Usage:
 *   node tools/carbon-eval/run_ear_sindy_eval.mjs --model model.json --split dev --out /tmp/dev.json
 *   node tools/carbon-eval/run_ear_sindy_eval.mjs --model model.json --split heldout --out /tmp/held.json
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { evaluateEarSindy } from "../../src/ear_sindy.mjs";
import { evaluateMimiJidou } from "../../src/mimi_jidou.mjs";
import { kanaToPhoneGuide } from "./kana_phones.mjs";
import { summarizeSplit } from "./jidou_metrics.mjs";
import { hashSamples, synthDevUtterance, synthHeldoutUtterance } from "./synth_heldout.mjs";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const opts = {
    split: "dev",
    out: null,
    model: null,
    limit: 0,
    nBoot: 2000,
    compareJidou: true,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--split") opts.split = argv[++i];
    else if (a === "--out") opts.out = path.resolve(argv[++i]);
    else if (a === "--model") opts.model = path.resolve(argv[++i]);
    else if (a === "--limit") opts.limit = Number(argv[++i]);
    else if (a === "--n-boot") opts.nBoot = Number(argv[++i]);
    else if (a === "--no-jidou") opts.compareJidou = false;
    else if (a === "-h" || a === "--help") {
      console.log("Usage: node tools/carbon-eval/run_ear_sindy_eval.mjs --model model.json --split dev|heldout --out report.json");
      process.exit(0);
    } else {
      throw new Error(`Unknown option: ${a}`);
    }
  }
  if (!opts.out) throw new Error("Missing --out");
  if (!opts.model) throw new Error("Missing --model");
  if (!["dev", "heldout"].includes(opts.split)) throw new Error(`Invalid --split ${opts.split}`);
  return opts;
}

function evalSindy(model, samples, sr) {
  const ev = evaluateEarSindy(samples, sr, model);
  return {
    hypKana: ev.kana || "",
    hypPhones: ev.phones || [],
    hasSpeech: ev.hasSpeech,
  };
}

function evalJidou(samples, sr) {
  const ev = evaluateMimiJidou(samples, sr, { closedLoop: false });
  return {
    hypKana: ev.kana || "",
    hypPhones: ev.phones || [],
    hasSpeech: ev.hasSpeech,
  };
}

function pairedDelta(aRecords, bRecords, kind, { nBoot = 2000, seed = 20270102 } = {}) {
  const n = Math.min(aRecords.length, bRecords.length);
  const diffs = [];
  for (let i = 0; i < n; i++) {
    const a = kind === "kana" ? aRecords[i].kanaCerPct : aRecords[i].phonePerPct;
    const b = kind === "kana" ? bRecords[i].kanaCerPct : bRecords[i].phonePerPct;
    diffs.push(a - b);
  }
  const mean = diffs.reduce((s, x) => s + x, 0) / Math.max(1, diffs.length);
  const rng = (() => {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  })();
  const samples = [];
  for (let b = 0; b < nBoot; b++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += diffs[Math.floor(rng() * n)];
    samples.push(s / n);
  }
  samples.sort((x, y) => x - y);
  const pct = (p) => samples[Math.min(samples.length - 1, Math.max(0, Math.round((p / 100) * (samples.length - 1))))];
  return {
    n,
    meanDeltaPct: Number(mean.toFixed(2)),
    ci95: [Number(pct(2.5).toFixed(2)), Number(pct(97.5).toFixed(2))],
    note: "Ear-SINDy minus Jidou; negative means Ear-SINDy is lower (better).",
  };
}

const opts = parseArgs(process.argv.slice(2));
const model = JSON.parse(fs.readFileSync(opts.model, "utf8"));
const sindyUtt = [];
const jidouUtt = [];

if (opts.split === "dev") {
  const corpus = JSON.parse(fs.readFileSync(path.join(SCRIPT_DIR, "corpus_ja.json"), "utf8"));
  const items = opts.limit > 0 ? corpus.slice(0, opts.limit) : corpus;
  for (const engine of ["aris", "haruko"]) {
    for (const item of items) {
      const wav = synthDevUtterance(engine, item);
      const s = evalSindy(model, wav.samples, wav.sr);
      sindyUtt.push({
        id: item.id,
        speaker: wav.speaker,
        kana: item.kana,
        audioSha256: hashSamples(wav.samples, wav.sr),
        ...s,
      });
      if (opts.compareJidou) {
        const j = evalJidou(wav.samples, wav.sr);
        jidouUtt.push({
          id: item.id,
          speaker: wav.speaker,
          kana: item.kana,
          ...j,
        });
      }
      process.stderr.write(`[dev] ${wav.speaker} ${item.id} sindy=${s.hypKana}\n`);
    }
  }
}

if (opts.split === "heldout") {
  const corpus = JSON.parse(fs.readFileSync(path.join(SCRIPT_DIR, "heldout_ja.json"), "utf8"));
  const speakers = JSON.parse(fs.readFileSync(path.join(SCRIPT_DIR, "heldout_speakers.json"), "utf8")).speakers;
  const items = opts.limit > 0 ? corpus.slice(0, opts.limit) : corpus;
  for (const speaker of speakers) {
    for (const item of items) {
      const wav = synthHeldoutUtterance(speaker, item);
      const s = evalSindy(model, wav.samples, wav.sr);
      sindyUtt.push({
        id: item.id,
        speaker: speaker.id,
        kana: item.kana,
        audioSha256: hashSamples(wav.samples, wav.sr),
        guidePhones: kanaToPhoneGuide(item.kana),
        ...s,
      });
      if (opts.compareJidou) {
        const j = evalJidou(wav.samples, wav.sr);
        jidouUtt.push({
          id: item.id,
          speaker: speaker.id,
          kana: item.kana,
          ...j,
        });
      }
      process.stderr.write(`[heldout] ${speaker.id} ${item.id} sindy=${s.hypKana}\n`);
    }
  }
}

const seed = opts.split === "heldout" ? 20270103 : 20270102;
const sindySplit = summarizeSplit(sindyUtt, { nBoot: opts.nBoot, seed });
const report = {
  generatedAt: new Date().toISOString(),
  split: opts.split,
  modelPath: opts.model,
  modelBytes: model.modelBytes ?? fs.statSync(opts.model).size,
  librarySize: model.librarySize,
  activeRules: model.featureIds?.length ?? null,
  earSindy: sindySplit,
};

if (opts.compareJidou) {
  const jidouSplit = summarizeSplit(jidouUtt, { nBoot: opts.nBoot, seed });
  report.jidouV13 = jidouSplit;
  report.paired = {
    kanaCer: pairedDelta(sindySplit.utterances, jidouSplit.utterances, "kana", { nBoot: opts.nBoot, seed }),
    phonePer: pairedDelta(sindySplit.utterances, jidouSplit.utterances, "phones", { nBoot: opts.nBoot, seed: seed + 1 }),
  };
}

fs.mkdirSync(path.dirname(opts.out), { recursive: true });
fs.writeFileSync(opts.out, JSON.stringify(report, null, 2) + "\n");
const cer = sindySplit.kanaCer;
const per = sindySplit.phonePer;
console.log(
  `ear-sindy ${opts.split}: n=${sindySplit.n} kanaCER=${cer.pct}% [${cer.ci95[0]}, ${cer.ci95[1]}] ` +
    `phonePER=${per.pct}% [${per.ci95[0]}, ${per.ci95[1]}] rules=${report.activeRules} modelBytes=${report.modelBytes}`
);
if (report.jidouV13) {
  const jc = report.jidouV13.kanaCer;
  const jp = report.jidouV13.phonePer;
  console.log(
    `jidou-v1.3 ${opts.split}: n=${report.jidouV13.n} kanaCER=${jc.pct}% [${jc.ci95[0]}, ${jc.ci95[1]}] ` +
      `phonePER=${jp.pct}% [${jp.ci95[0]}, ${jp.ci95[1]}]`
  );
  console.log(
    `paired CER delta=${report.paired.kanaCer.meanDeltaPct} [${report.paired.kanaCer.ci95}] ` +
      `PER delta=${report.paired.phonePer.meanDeltaPct} [${report.paired.phonePer.ci95}]`
  );
}
