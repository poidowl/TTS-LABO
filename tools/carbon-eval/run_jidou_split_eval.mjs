#!/usr/bin/env node
/**
 * Measure Jidou kana CER / phone PER on the 12-sentence DEV set and the sealed held-out set.
 *
 * DEV is the existing carbon-eval 12 sentences × aris-nukumi / haruko.
 * Held-out uses heldout_ja.json × heldout_speakers.json and must never be used for tuning.
 *
 * Usage:
 *   node tools/carbon-eval/run_jidou_split_eval.mjs --out /tmp/jidou-split.json
 *   node tools/carbon-eval/run_jidou_split_eval.mjs --split heldout --limit 2 --out /tmp/smoke.json
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { kanaToPhoneGuide } from "./kana_phones.mjs";
import { summarizeSplit } from "./jidou_metrics.mjs";
import { hashSamples, synthDevUtterance, synthHeldoutUtterance } from "./synth_heldout.mjs";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, "../..");

function parseArgs(argv) {
  const opts = {
    split: "both",
    out: null,
    limit: 0,
    engines: ["aris", "haruko"],
    jidouModule: path.join(ROOT, "src/mimi_jidou.mjs"),
    closedLoop: true,
    strict12B: false,
    nBoot: 2000,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--split") opts.split = argv[++i];
    else if (a === "--out") opts.out = path.resolve(argv[++i]);
    else if (a === "--limit") opts.limit = Number(argv[++i]);
    else if (a === "--engines") opts.engines = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--jidou-module") opts.jidouModule = path.resolve(argv[++i]);
    else if (a === "--no-closed-loop") opts.closedLoop = false;
    else if (a === "--strict-12b") opts.strict12B = true;
    else if (a === "--n-boot") opts.nBoot = Number(argv[++i]);
    else if (a === "-h" || a === "--help") {
      console.log("Usage: node tools/carbon-eval/run_jidou_split_eval.mjs [--split both|dev|heldout] [--jidou-module path] [--strict-12b] --out report.json");
      process.exit(0);
    } else {
      throw new Error(`Unknown option: ${a}`);
    }
  }
  if (!opts.out) throw new Error("Missing --out");
  if (!["both", "dev", "heldout"].includes(opts.split)) throw new Error(`Invalid --split ${opts.split}`);
  return opts;
}

async function loadJidou(modPath) {
  return import(pathToFileURL(modPath).href);
}

function evalOne(jidou, samples, sr, closedLoop, strict12B) {
  const ev = jidou.evaluateMimiJidou(samples, sr, { closedLoop, ...(strict12B ? { strict12B: true } : {}) });
  return {
    hypKana: ev.kana || "",
    hypPhones: ev.phones || [],
    closedLoopErbMaeDb: ev.closedLoopErbMaeDb ?? null,
    hasSpeech: ev.hasSpeech,
    lambda0: ev.vessel?.lambda0 ?? null,
    medianF0Hz: ev.medianF0Hz ?? null,
  };
}

const opts = parseArgs(process.argv.slice(2));
const jidou = await loadJidou(opts.jidouModule);
const report = {
  generatedAt: new Date().toISOString(),
  jidouModule: opts.jidouModule,
  jidouVersion: null,
  evaluateOpts: { closedLoop: opts.closedLoop, strict12B: opts.strict12B },
  splits: {},
};

if (opts.split === "both" || opts.split === "dev") {
  const corpus = JSON.parse(fs.readFileSync(path.join(SCRIPT_DIR, "corpus_ja.json"), "utf8"));
  const items = opts.limit > 0 ? corpus.slice(0, opts.limit) : corpus;
  const utterances = [];
  for (const engine of opts.engines) {
    for (const item of items) {
      const wav = synthDevUtterance(engine, item);
      const ev = evalOne(jidou, wav.samples, wav.sr, opts.closedLoop, opts.strict12B);
      utterances.push({
        id: item.id,
        speaker: wav.speaker,
        kana: item.kana,
        audioSha256: hashSamples(wav.samples, wav.sr),
        ...ev,
      });
      process.stderr.write(`[dev] ${wav.speaker} ${item.id} kana=${ev.hypKana}\n`);
    }
  }
  report.splits.dev = summarizeSplit(utterances, { nBoot: opts.nBoot });
}

if (opts.split === "both" || opts.split === "heldout") {
  const corpus = JSON.parse(fs.readFileSync(path.join(SCRIPT_DIR, "heldout_ja.json"), "utf8"));
  const speakers = JSON.parse(fs.readFileSync(path.join(SCRIPT_DIR, "heldout_speakers.json"), "utf8")).speakers;
  const items = opts.limit > 0 ? corpus.slice(0, opts.limit) : corpus;
  const utterances = [];
  for (const speaker of speakers) {
    for (const item of items) {
      const wav = synthHeldoutUtterance(speaker, item);
      const ev = evalOne(jidou, wav.samples, wav.sr, opts.closedLoop, opts.strict12B);
      utterances.push({
        id: item.id,
        speaker: speaker.id,
        kana: item.kana,
        audioSha256: hashSamples(wav.samples, wav.sr),
        guidePhones: kanaToPhoneGuide(item.kana),
        ...ev,
      });
      process.stderr.write(`[heldout] ${speaker.id} ${item.id} kana=${ev.hypKana}\n`);
    }
  }
  report.splits.heldout = summarizeSplit(utterances, { nBoot: opts.nBoot, seed: 20270103 });
}

fs.mkdirSync(path.dirname(opts.out), { recursive: true });
fs.writeFileSync(opts.out, JSON.stringify(report, null, 2) + "\n");
for (const [name, split] of Object.entries(report.splits)) {
  const cer = split.kanaCer;
  const per = split.phonePer;
  console.log(
    `${name}: n=${split.n} kanaCER=${cer.pct}% [${cer.ci95[0]}, ${cer.ci95[1]}] ` +
      `phonePER=${per.pct}% [${per.ci95[0]}, ${per.ci95[1]}] MAE=${split.meanClosedLoopErbMaeDb}`
  );
}
