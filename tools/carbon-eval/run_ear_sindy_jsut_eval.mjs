#!/usr/bin/env node
/**
 * Optional JSUT basic5000 evaluation for Ear-SINDy.
 * Audio stays outside the repo. This script does not read the sealed synthetic held-out set.
 *
 * Default split: BASIC5000_4501–5000 as test (common public recipe; JSUT itself
 * does not publish an official ASR split).
 *
 * Usage:
 *   node tools/carbon-eval/run_ear_sindy_jsut_eval.mjs \
 *     --model concepts/ear-sindy/measurements/model.json \
 *     --jsut-root /tmp/jsut/jsut_ver1.1/basic5000 \
 *     --kana-json /tmp/jsut/basic5000_kana.json \
 *     --out /tmp/ear-sindy-jsut.json
 */

import fs from "node:fs";
import path from "node:path";
import { decodeWav } from "../../src/wav.mjs";
import { evaluateEarSindy } from "../../src/ear_sindy.mjs";
import { evaluateMimiJidou } from "../../src/mimi_jidou.mjs";
import { summarizeSplit } from "./jidou_metrics.mjs";

function parseArgs(argv) {
  const opts = {
    model: null,
    jsutRoot: null,
    kanaJson: null,
    out: null,
    start: 4501,
    end: 5000,
    limit: 0,
    nBoot: 2000,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--model") opts.model = path.resolve(argv[++i]);
    else if (a === "--jsut-root") opts.jsutRoot = path.resolve(argv[++i]);
    else if (a === "--kana-json") opts.kanaJson = path.resolve(argv[++i]);
    else if (a === "--out") opts.out = path.resolve(argv[++i]);
    else if (a === "--start") opts.start = Number(argv[++i]);
    else if (a === "--end") opts.end = Number(argv[++i]);
    else if (a === "--limit") opts.limit = Number(argv[++i]);
    else throw new Error(`Unknown option: ${a}`);
  }
  if (!opts.model || !opts.jsutRoot || !opts.kanaJson || !opts.out) {
    throw new Error("Need --model --jsut-root --kana-json --out");
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const model = JSON.parse(fs.readFileSync(opts.model, "utf8"));
const kanaRows = JSON.parse(fs.readFileSync(opts.kanaJson, "utf8"));
const byId = new Map(kanaRows.map((r) => [r.id, r]));
const ids = [];
for (let i = opts.start; i <= opts.end; i++) ids.push(`BASIC5000_${String(i).padStart(4, "0")}`);
const useIds = opts.limit > 0 ? ids.slice(0, opts.limit) : ids;

const sindyUtt = [];
const jidouUtt = [];
for (const id of useIds) {
  const meta = byId.get(id);
  if (!meta) throw new Error(`Missing kana for ${id}`);
  const wavPath = path.join(opts.jsutRoot, "wav", `${id}.wav`);
  const wav = decodeWav(fs.readFileSync(wavPath));
  const s = evaluateEarSindy(wav.samples, wav.sampleRate || wav.sr, model);
  const j = evaluateMimiJidou(wav.samples, wav.sampleRate || wav.sr, { closedLoop: false });
  sindyUtt.push({ id, speaker: "jsut-basic5000", kana: meta.kana, hypKana: s.kana || "", hypPhones: s.phones || [] });
  jidouUtt.push({ id, speaker: "jsut-basic5000", kana: meta.kana, hypKana: j.kana || "", hypPhones: j.phones || [] });
  process.stderr.write(`[jsut] ${id} sindy=${s.kana}\n`);
}

const report = {
  generatedAt: new Date().toISOString(),
  corpus: "JSUT basic5000",
  split: `${opts.start}-${opts.end}`,
  n: sindyUtt.length,
  kanaSource: "pykakasi hiragana conversion of JSUT transcripts; not gold phonemic labels",
  trainedOnJsut: false,
  earSindy: summarizeSplit(sindyUtt, { nBoot: opts.nBoot, seed: 20270104 }),
  jidouV13: summarizeSplit(jidouUtt, { nBoot: opts.nBoot, seed: 20270104 }),
};
fs.mkdirSync(path.dirname(opts.out), { recursive: true });
fs.writeFileSync(opts.out, JSON.stringify(report, null, 2) + "\n");
const cer = report.earSindy.kanaCer;
const per = report.earSindy.phonePer;
console.log(`jsut ear-sindy n=${report.n} kanaCER=${cer.pct}% [${cer.ci95}] PER=${per.pct}% [${per.ci95}]`);
console.log(`jsut jidou n=${report.n} kanaCER=${report.jidouV13.kanaCer.pct}% PER=${report.jidouV13.phonePer.pct}%`);
