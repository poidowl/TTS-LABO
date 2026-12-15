#!/usr/bin/env node
/**
 * bunshin/bench_hayakuchi_asr.mjs — Ultra-Hayakuchi × Real External ASR (`faster-whisper`) & Falsifier CLI
 *
 * Usage:
 *   /usr/local/bin/node bunshin/bench_hayakuchi_asr.mjs
 *   /usr/local/bin/node bunshin/bench_hayakuchi_asr.mjs --json
 *   /usr/local/bin/node bunshin/bench_hayakuchi_asr.mjs --write-wav-dir /tmp/hayakuchi_kuda_wavs
 *   /usr/local/bin/node bunshin/bench_hayakuchi_asr.mjs --asr "cmd:faster-whisper {wav}"
 */

import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import {
  REAL_WHISPER_CARBON_RESULTS,
  synthHayakuchiKudaCorpus,
  runHayakuchiAsrBenchmark,
  formatHayakuchiAsrScorecardMarkdown,
} from "../src/index.mjs";

const args = process.argv.slice(2);
let asJson = false;
let asrMode = null;
let wavDir = null;

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--json") asJson = true;
  else if (args[i] === "--asr" && args[i + 1]) asrMode = args[++i];
  else if (args[i] === "--write-wav-dir" && args[i + 1]) wavDir = args[++i];
}

const report = runHayakuchiAsrBenchmark();
report.realWhisperCarbonResults = REAL_WHISPER_CARBON_RESULTS;

if (wavDir || asrMode) {
  const outDir = wavDir || "/tmp/ttslabo_hayakuchi_kuda_bench";
  fs.mkdirSync(outDir, { recursive: true });
  const kudaItems = synthHayakuchiKudaCorpus();
  report.kudaGenerated = [];
  for (const item of kudaItems) {
    const wavPath = path.join(outDir, `${item.who}_${item.tempo.toFixed(2)}_${item.idx}.wav`);
    fs.writeFileSync(wavPath, item.wav);
    const rec = {
      who: item.who,
      tempo: item.tempo,
      idx: item.idx,
      id: item.id,
      text: item.text,
      kudaText: item.kudaText,
      durationSec: item.durationSec,
      wavPath,
    };
    if (asrMode && asrMode.startsWith("cmd:")) {
      const tmpl = asrMode.slice(4);
      const cmd = tmpl.includes("{wav}") ? tmpl.replace(/\{wav\}/g, wavPath) : `${tmpl} "${wavPath}"`;
      try {
        rec.externalAsrText = execSync(cmd, { encoding: "utf8", timeout: 45000 }).trim();
      } catch (err) {
        rec.externalAsrError = String(err.message || err).split("\n")[0];
      }
    }
    report.kudaGenerated.push(rec);
  }
}

const stripSamples = (obj) => {
  for (const s of obj.tempoSummaries) {
    for (const r of s.rows) delete r.samples;
  }
  for (const p of obj.antiPatternProbes) {
    delete p.result.samples;
  }
  return obj;
};

if (asJson) {
  console.log(JSON.stringify(stripSamples(report), null, 2));
} else {
  console.log(formatHayakuchiAsrScorecardMarkdown(report));
}
