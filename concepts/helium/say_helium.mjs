#!/usr/bin/env node
/**
 * concepts/helium/say_helium.mjs
 *
 * Local audition CLI for the original zero-neural Helium FS01 vocal-tract engine.
 * Writes WAV / FS01 strictly to an explicit path outside the git repository (e.g., /tmp/helium_out).
 *
 * Usage:
 *   node concepts/helium/say_helium.mjs "きょうもいちにち、おつかれさま。" /tmp/helium_demo --preset helium_airy
 */

import fs from "node:fs";
import path from "node:path";
import { synthHeliumFs01, HELIUM_PRESETS } from "./glassbox_fs01_tts.mjs";
import { encodeWav } from "../../src/wav.mjs";

const args = process.argv.slice(2);
const text = args[0];
const outStem = args[1];
const pIdx = args.indexOf("--preset");
const preset = pIdx >= 0 && args[pIdx + 1] ? args[pIdx + 1] : "helium_airy";

if (!text || !outStem) {
  console.error("Usage: node concepts/helium/say_helium.mjs <text> <outStemOutsideRepo> [--preset helium_airy|helium_modal|helium_whisper_soft]");
  process.exit(1);
}
if (!HELIUM_PRESETS[preset]) {
  console.error(`Unknown preset: ${preset}. Valid: ${Object.keys(HELIUM_PRESETS).join(", ")}`);
  process.exit(1);
}

const absStem = path.resolve(outStem);
const repoRoot = path.resolve(new URL("../..", import.meta.url).pathname);
if (absStem.startsWith(repoRoot + path.sep)) {
  console.error("Refusing to write audio/FS01 artifacts inside the git repository. Choose a path outside (e.g. /tmp/helium_demo).");
  process.exit(1);
}

const out = synthHeliumFs01(text, { preset });
fs.mkdirSync(path.dirname(absStem), { recursive: true });
fs.writeFileSync(`${absStem}.fs01`, out.fs01);
fs.writeFileSync(`${absStem}.wav`, Buffer.from(encodeWav(out.samples, out.sr)));
console.log(JSON.stringify({
  preset: out.preset,
  sr: out.sr,
  rows: out.rowCount,
  fs01Bytes: out.fs01.byteLength,
  wavPath: `${absStem}.wav`,
  fs01Path: `${absStem}.fs01`,
  elapsedMs: out.elapsedMs,
  listening: out.listening,
}));
