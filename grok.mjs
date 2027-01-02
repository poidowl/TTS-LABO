#!/usr/bin/env node
/**
 * grok.mjs — speak with the lab's existing voices.
 * Japanese text in, WAV out. Haruko family or Astra Solo 02.
 *
 *   node grok.mjs -e haruko "あした、すきなけしきをみにいこう。" -o hello.wav
 *   node grok.mjs -e solo02 "あした、すきなけしきをみにいこう。" -o hello_astra.wav
 */
import fs from "node:fs";
import path from "node:path";
import { GROK_ENGINES, resolveGrokEngine, synthGrok } from "./src/grok.mjs";

const DEFAULT_TEXT = "あした、すきなけしきをみにいこう。";

function helpText() {
  const lines = GROK_ENGINES.map((engine) => {
    const alias = engine.aliases.length ? `  alias: ${engine.aliases.join(", ")}` : "";
    return `  ${engine.id.padEnd(14)} ${engine.label}${alias}`;
  });
  return [
    "Usage:",
    "  node grok.mjs [-e <engine>] [-o <file.wav>] \"<日本語>\"",
    "  node grok.mjs --list",
    "",
    "Japanese text in, WAV out. This command calls engines already in the repo.",
    "Haruko, Koharu, Sayo and the tsuya_* voices are the 48 kHz Haruko family.",
    "solo02 (alias: astra, astra-solo02) is the committed Astra Solo 02 wasm:",
    "kana → mora → KOE1 → 24 kHz WAV.",
    "",
    "Engines:",
    ...lines,
    "",
    "Options:",
    "  -e, --engine <name>    Voice (default: haruko)",
    "  -o, --out <file.wav>   Output WAV (default: grok.wav)",
    "  --seed <n>             Haruko-family seed (default: 2026)",
    "  --rate <0.65..1.6>     Solo 02 speaking speed",
    "  --tempo <rate>         Haruko-family tempo. On solo02, speed when --rate is omitted",
    "  --list                 Print engines and exit",
    "  -h, --help",
    "",
    "Solo 02 reads kana. Words in Haruko's lexicon (今日, 春子, …) are converted",
    "with normalizeJapaneseToHiragana before the wasm runs. Kanji outside that",
    "lexicon need a kana reading. Write は and へ as they are pronounced (わ, え)",
    "when the lexicon does not rewrite them.",
    "node cli.mjs -e solo02 calls the same Solo 02 path.",
    "node cli.mjs -e astra stays the JS KUDA preset.",
  ].join("\n");
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

const argv = process.argv.slice(2);
let engineName = "haruko";
let outPath = "grok.wav";
let seed;
let rate;
let tempo;
let list = false;
const texts = [];

for (let i = 0; i < argv.length; i++) {
  const arg = argv[i];
  if (arg === "-h" || arg === "--help") {
    console.log(helpText());
    process.exit(0);
  } else if (arg === "--list") {
    list = true;
  } else if (arg === "-e" || arg === "--engine") {
    engineName = argv[++i];
    if (engineName === undefined) fail("Missing value for --engine");
  } else if (arg === "-o" || arg === "--out") {
    outPath = argv[++i];
    if (outPath === undefined) fail("Missing value for --out");
  } else if (arg === "--seed") {
    seed = Number(argv[++i]);
  } else if (arg === "--rate") {
    rate = Number(argv[++i]);
  } else if (arg === "--tempo") {
    tempo = Number(argv[++i]);
  } else if (arg.startsWith("-")) {
    fail(`Unknown option: ${arg}\n\n${helpText()}`);
  } else {
    texts.push(arg);
  }
}

if (list) {
  console.log(helpText());
  process.exit(0);
}

const engine = resolveGrokEngine(engineName, { aliases: true });
if (!engine) fail(`Unknown engine: ${engineName}\n\n${helpText()}`);

const phrase = texts.join(" ").trim() || DEFAULT_TEXT;
let spoken;
try {
  spoken = synthGrok(phrase, {
    engine: engine.id,
    ...(seed !== undefined ? { seed } : {}),
    ...(rate !== undefined ? { rate } : {}),
    ...(tempo !== undefined ? { tempo } : {}),
  });
} catch (err) {
  fail(err instanceof Error ? err.message : String(err));
}

const dst = path.resolve(outPath);
fs.mkdirSync(path.dirname(dst), { recursive: true });
fs.writeFileSync(dst, spoken.wav);
const seconds = (spoken.samples.length / spoken.sr).toFixed(2);
const reading = spoken.reading ? ` reading=${spoken.reading}` : "";
console.log(`[grok] engine=${engine.id} sr=${spoken.sr} ${seconds}s${reading} -> ${dst}`);
