#!/usr/bin/env node
/**
 * cli.mjs — TTS研究所 (tts-lab) Zero-Dependency Node.js CLI
 */
import fs from "node:fs";
import path from "node:path";
import {
  synthChimera01,
  synthKuda,
  synthHikkoshi,
  synthKusanagi,
  KUSANAGI_PRESETS,
  KUSANAGI_SR,
  evaluate10Axes,
  formatLabReport,
  encodeWav,
  decodeWav,
} from "./src/index.mjs";

const BENCH_PHRASE = "わたし、にほんご、ちょっとしゃべれます。きょうも、きっと、うまくいくよ";

function runEngine(engine, text, opts = {}) {
  const seed = opts.seed ?? 2024;
  if (engine === "chimera") {
    return synthChimera01(text, { seed, eps: opts.eps, coStiff: opts.co, inertiaMs: opts.inertia, lungRateScale: opts.lung });
  }
  if (engine === "astra") {
    return synthKuda(text, { preset: "astra", srOut: 44100, seed });
  }
  if (engine === "hikkoshi") {
    const r = synthHikkoshi(text, { preset: "kawaii", seed });
    return { samples: r.samples, sr: r.sampleRate, wav: encodeWav(r.samples, r.sampleRate) };
  }
  if (engine === "kusanagi") {
    const r = synthKusanagi(text, { ...KUSANAGI_PRESETS.toiki, seed });
    const samples = r.samples || r;
    return { samples, sr: KUSANAGI_SR, wav: encodeWav(samples, KUSANAGI_SR) };
  }
  throw new Error(`Unknown engine: ${engine} (expected chimera|astra|hikkoshi|kusanagi)`);
}

const argv = process.argv.slice(2);
let engine = "chimera";
let outPath = null;
let inspectWav = null;
let runBench = false;
let jsonOut = false;
let seed = 2024;
let eps, co, inertia, lung;
const texts = [];

for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "--bench") runBench = true;
  else if (a === "--json" || (a === "--format" && argv[i + 1] === "json")) { if (a === "--format") i++; jsonOut = true; }
  else if (a === "-e" || a === "--engine") engine = argv[++i];
  else if (a === "-o" || a === "--out") outPath = argv[++i];
  else if (a === "--inspect") inspectWav = argv[++i];
  else if (a === "--seed") seed = Number(argv[++i]);
  else if (a === "--eps") eps = Number(argv[++i]);
  else if (a === "--co") co = Number(argv[++i]);
  else if (a === "--inertia") inertia = Number(argv[++i]);
  else if (a === "--lung") lung = Number(argv[++i]);
  else if (a === "-h" || a === "--help") {
    console.log([
      "Usage:",
      "  node cli.mjs [options] \"<日本語テキスト>\"",
      "  node cli.mjs --bench [--json]",
      "  node cli.mjs --inspect <audio.wav> [--json]",
      "",
      "Options:",
      "  -e, --engine <chimera|astra|hikkoshi|kusanagi>  Engine to synthesize (default: chimera)",
      "  -o, --out <file.wav>                            Save synthesized 16-bit PCM WAV",
      "  --eps <num> / --co <num> / --inertia <ms> / --lung <scale>  Chimera Unit-01 physical knobs",
      "  --seed <int>                                    Deterministic RNG seed (default: 2024)",
      "  --json                                          Output machine/LLM-friendly JSON",
    ].join("\n"));
    process.exit(0);
  } else if (!a.startsWith("-")) {
    texts.push(a);
  } else {
    console.error(`Unknown option: ${a}`);
    process.exit(1);
  }
}

if (inspectWav) {
  const dec = decodeWav(fs.readFileSync(inspectWav));
  const rep = evaluate10Axes(dec.samples, dec.sampleRate);
  if (jsonOut) console.log(JSON.stringify({ file: inspectWav, ...rep }, null, 2));
  else console.log(formatLabReport(path.basename(inspectWav), rep));
  process.exit(0);
}

if (runBench) {
  const phrase = texts.join(" ").trim() || BENCH_PHRASE;
  const engines = ["chimera", "astra", "hikkoshi", "kusanagi"];
  const results = {};
  for (const eng of engines) {
    const r = runEngine(eng, phrase, { seed });
    const rep = evaluate10Axes(r.samples, r.sr);
    results[eng] = rep;
    if (!jsonOut) console.log(formatLabReport(eng, rep));
  }
  if (jsonOut) console.log(JSON.stringify({ phrase, seed, results }, null, 2));
  process.exit(0);
}

const phrase = texts.join(" ").trim() || BENCH_PHRASE;
const res = runEngine(engine, phrase, { seed, eps, co, inertia, lung });
const rep = evaluate10Axes(res.samples, res.sr);
if (outPath) {
  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  fs.writeFileSync(outPath, res.wav);
}
if (jsonOut) {
  console.log(JSON.stringify({ engine, phrase, outPath, ...rep }, null, 2));
} else {
  console.log(formatLabReport(engine, rep));
  if (outPath) console.log(`Saved WAV -> ${outPath}`);
}
