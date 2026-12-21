#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const EXTRACT_SCRIPT = path.join(SCRIPT_DIR, "extract.mjs");
const SPEC_SCRIPT = path.join(SCRIPT_DIR, "render_spec.py");
const HTML_SCRIPT = path.join(SCRIPT_DIR, "build_html.py");

const USAGE = [
  "Usage: node tools/dm02-stem-lab/run.mjs <out_dir> [options]",
  "",
  "Options (forwarded to extract.mjs):",
  "  --ref <git_ref>     Git commit/branch for dm02 codec/resolver (default: 8519dac)",
  "  --codec <path>      Local dm02_body_codec.mjs path (overrides --ref)",
  "  --resolver <path>   Local demon_dm02_resolver.mjs path (overrides --ref)",
  "  --text <string>     Japanese utterance to synthesize",
  "  --dm02 <path>       Pre-encoded .dm02 binary score (skips resolver)",
  "  --seed <int>        PRNG seed (default: 20260419)",
  "  --gain <num|auto>   WAV & embedded stem export gain (default: 4.0)",
  "",
  "Pipeline options:",
  "  --no-spec           Skip spectrogram PNG rendering",
  "  --no-html           Skip interactive HTML generation (also skipped if --no-spec)",
].join("\n");

function parseArgs(argv) {
  let outDir = null;
  let noSpec = false;
  let noHtml = false;
  const extractFlags = [];
  const valueFlags = new Set(["--ref", "--codec", "--resolver", "--text", "--dm02", "--seed", "--gain"]);

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      console.log(USAGE);
      process.exit(0);
    } else if (arg === "--no-spec") {
      noSpec = true;
    } else if (arg === "--no-html") {
      noHtml = true;
    } else if (valueFlags.has(arg)) {
      if (i + 1 >= argv.length) {
        console.error(`Error: ${arg} requires a value\n\n${USAGE}`);
        process.exit(1);
      }
      extractFlags.push(arg, argv[++i]);
    } else if (arg.startsWith("-")) {
      console.error(`Error: Unknown option: ${arg}\n\n${USAGE}`);
      process.exit(1);
    } else if (outDir === null) {
      outDir = path.resolve(arg);
    } else {
      console.error(`Error: Unexpected positional argument: ${arg}\n\n${USAGE}`);
      process.exit(1);
    }
  }

  if (!outDir) {
    console.error(`Error: Missing required <out_dir> argument\n\n${USAGE}`);
    process.exit(1);
  }
  return { outDir, noSpec, noHtml, extractFlags };
}

const { outDir, noSpec, noHtml, extractFlags } = parseArgs(process.argv.slice(2));
fs.mkdirSync(outDir, { recursive: true });

execFileSync(process.execPath, [EXTRACT_SCRIPT, outDir, ...extractFlags], { stdio: "inherit" });

if (!noSpec) {
  execFileSync("python3", ["-B", SPEC_SCRIPT, outDir], { stdio: "inherit" });
}
if (!noSpec && !noHtml) {
  execFileSync("python3", ["-B", HTML_SCRIPT, outDir], { stdio: "inherit" });
}

console.log("\n=== dm02-stem-lab outputs ===");
console.log(`  dir  : ${outDir}`);
console.log(`  wav  : ${path.join(outDir, "full.wav")} (+ 7 stem_*.wav + 4 mix WAVs)`);
console.log(`  json : ${path.join(outDir, "stems_payload.json")}`);
if (!noSpec) console.log(`  png  : ${path.join(outDir, "stem_spectrogram.png")}`);
if (!noSpec && !noHtml) console.log(`  html : ${path.join(outDir, "stem_lab.html")}`);
