#!/usr/bin/env node
/**
 * bunshin/bench_hayakuchi_asr.mjs — 1-Command Ultra-Hayakuchi × High-ASR-Score CLI Scorecard
 *
 * Usage:
 *   /usr/local/bin/node bunshin/bench_hayakuchi_asr.mjs
 *   /usr/local/bin/node bunshin/bench_hayakuchi_asr.mjs --json
 *   /usr/local/bin/node bunshin/bench_hayakuchi_asr.mjs --asr "cmd:whisper --model base --language ja {wav}"
 *   /usr/local/bin/node bunshin/bench_hayakuchi_asr.mjs --write-wav-dir /tmp/hayakuchi_wavs
 */

import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import {
  encodeWav16Bit,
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

if (wavDir || asrMode) {
  const outDir = wavDir || "/tmp/ttslabo_hayakuchi_asr_bench";
  fs.mkdirSync(outDir, { recursive: true });
  for (const s of report.tempoSummaries) {
    for (let idx = 0; idx < s.rows.length; idx++) {
      const r = s.rows[idx];
      const wavPath = path.join(outDir, `carbon_${r.cast}_${s.tempo.toFixed(2)}x_${idx}.wav`);
      fs.writeFileSync(wavPath, encodeWav16Bit(r.samples, r.sr));
      r.wavPath = wavPath;

      if (asrMode && asrMode.startsWith("cmd:")) {
        const tmpl = asrMode.slice(4);
        const cmd = tmpl.includes("{wav}") ? tmpl.replace(/\{wav\}/g, wavPath) : `${tmpl} "${wavPath}"`;
        try {
          r.externalAsrText = execSync(cmd, { encoding: "utf8", timeout: 30000 }).trim();
        } catch (err) {
          r.externalAsrError = String(err.message || err).split("\n")[0];
        }
      }
    }
  }
}

// Strip raw Float64Array buffers before JSON serialization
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
