#!/usr/bin/env node
/**
 * cli.mjs — Zero-dependency CLI for 3-tier Zero-FFT Log-Lag RGB Waveform Analysis.
 *
 * Usage:
 *   node cli.mjs <input.wav> [--png out.png] [--svg out.svg] [--json out.json] [--max-tau 760] [--linear] [--trim]
 *   node cli.mjs <a.wav> --compare <b.wav>
 *   node cli.mjs --selftest [--png selftest.png]
 */

import fs from "node:fs";
import path from "node:path";
import {
  analyzeLagRgb,
  decodeWav,
  renderLagPng,
  renderLagSvg,
  formatTextReport,
  generateReferenceClips
} from "./src/index.mjs";

function printHelp() {
  console.log([
    "koe-rgb-lag — Zero-FFT 1D Speech 3-Tier Log-Lag (0.25ms..760ms) RGB Analyzer",
    "",
    "Usage:",
    "  node cli.mjs <input.wav> [options]",
    "  node cli.mjs --selftest [--png out_dir_or_file.png]",
    "",
    "Options:",
    "  --png <file.png>      Write 24-bit RGB lag map PNG (zero external dependencies)",
    "  --svg <file.svg>      Write standalone vector SVG lag map",
    "  --json <file.json>    Write 3-tier quantitative summary JSON",
    "  --compare <b.wav>     Compare two WAV files side-by-side in terminal",
    "  --max-tau <ms>        Upper lag bound in ms (default: 760)",
    "  --min-tau <ms>        Lower lag bound in ms (default: 0.25)",
    "  --linear              Render linear-tau scale instead of default log-tau scale",
    "  --trim                Trim leading/trailing silence before analysis",
    "  -h, --help            Show this help"
  ].join("\n"));
}

function parseArgs(argv) {
  const opts = {
    inputs: [],
    png: null,
    svg: null,
    json: null,
    compare: null,
    maxTauMs: 760,
    minTauMs: 0.25,
    scale: "log",
    trimSilence: false,
    selftest: false,
    help: false
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h" || a === "--help") opts.help = true;
    else if (a === "--selftest") opts.selftest = true;
    else if (a === "--linear") opts.scale = "lin";
    else if (a === "--trim") opts.trimSilence = true;
    else if (a === "--png") opts.png = argv[++i];
    else if (a === "--svg") opts.svg = argv[++i];
    else if (a === "--json") opts.json = argv[++i];
    else if (a === "--compare") opts.compare = argv[++i];
    else if (a === "--max-tau") opts.maxTauMs = Number(argv[++i]) || 760;
    else if (a === "--min-tau") opts.minTauMs = Number(argv[++i]) || 0.25;
    else if (!a.startsWith("-")) opts.inputs.push(a);
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
if (opts.help || (!opts.selftest && opts.inputs.length === 0)) {
  printHelp();
  process.exit(opts.help ? 0 : 1);
}

if (opts.selftest) {
  const clips = generateReferenceClips(48000);
  console.log("Running 3-Tier Zero-FFT Log-Lag RGB Self-Test (4 reference voices @ 48 kHz)...\n");
  for (const [key, item] of Object.entries(clips)) {
    const res = analyzeLagRgb(item.samples, item.sampleRate, {
      minTauMs: opts.minTauMs,
      maxTauMs: opts.maxTauMs
    });
    console.log(formatTextReport(res, `${key}: ${item.label}`));
    console.log("");
    if (opts.png && key === "female_natural") {
      fs.mkdirSync(path.dirname(path.resolve(opts.png)), { recursive: true });
      fs.writeFileSync(opts.png, renderLagPng(res, { scale: opts.scale, maxTauMs: opts.maxTauMs }));
      console.log(`Saved self-test PNG -> ${opts.png}`);
    }
  }
  process.exit(0);
}

const inPath = opts.inputs[0];
const wavA = decodeWav(fs.readFileSync(inPath));
const resA = analyzeLagRgb(wavA.samples, wavA.sampleRate, {
  minTauMs: opts.minTauMs,
  maxTauMs: opts.maxTauMs,
  trimSilence: opts.trimSilence,
  skipLinear: opts.scale === "log"
});

console.log(formatTextReport(resA, path.basename(inPath)));

if (opts.compare) {
  const wavB = decodeWav(fs.readFileSync(opts.compare));
  const resB = analyzeLagRgb(wavB.samples, wavB.sampleRate, {
    minTauMs: opts.minTauMs,
    maxTauMs: opts.maxTauMs,
    trimSilence: opts.trimSilence,
    skipLinear: opts.scale === "log"
  });
  console.log("");
  console.log(formatTextReport(resB, path.basename(opts.compare)));
  const sA = resA.summary, sB = resB.summary;
  console.log("\n=== Delta (B - A) ===");
  console.log(`  F0 Median          : ${(sB.medianF0Hz - sA.medianF0Hz).toFixed(1)} Hz`);
  console.log(`  Cavity Skeleton    : ${(sB.cavityMedianMs - sA.cavityMedianMs).toFixed(3)} ms (${sB.cavityEquivHz - sA.cavityEquivHz} Hz)`);
  console.log(`  Glottal Core (R)   : ${(sB.glottalCoreAsym - sA.glottalCoreAsym).toFixed(3)}`);
  console.log(`  Macro Recurrence   : ${(sB.macroRecurrenceP90 - sA.macroRecurrenceP90).toFixed(3)}`);
  console.log(`  Lung Drop          : ${(sB.lungDropDb - sA.lungDropDb).toFixed(2)} dB`);
}

if (opts.png) {
  fs.mkdirSync(path.dirname(path.resolve(opts.png)), { recursive: true });
  const pngBytes = renderLagPng(resA, { scale: opts.scale, maxTauMs: opts.maxTauMs });
  fs.writeFileSync(opts.png, pngBytes);
  console.log(`\nWrote PNG (${(pngBytes.length / 1024).toFixed(1)} KB) -> ${opts.png}`);
}

if (opts.svg) {
  fs.mkdirSync(path.dirname(path.resolve(opts.svg)), { recursive: true });
  const svgText = renderLagSvg(resA, { scale: opts.scale, maxTauMs: opts.maxTauMs });
  fs.writeFileSync(opts.svg, svgText, "utf8");
  console.log(`Wrote SVG (${(Buffer.byteLength(svgText) / 1024).toFixed(1)} KB) -> ${opts.svg}`);
}

if (opts.json) {
  fs.mkdirSync(path.dirname(path.resolve(opts.json)), { recursive: true });
  fs.writeFileSync(opts.json, JSON.stringify({
    file: path.basename(inPath),
    durationMs: resA.durationMs,
    summary: resA.summary
  }, null, 2), "utf8");
  console.log(`Wrote JSON -> ${opts.json}`);
}
