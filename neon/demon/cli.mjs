#!/usr/bin/env node
/**
 * neon/demon/cli.mjs — CLI for Neon Demon Voice Resolver
 *
 * Usage:
 *   node neon/demon/cli.mjs "おはよう、きょうもいいてんきだね。" --out /tmp/demon
 *   node neon/demon/cli.mjs input.koe --out /tmp/demon_rerender
 */

import fs from "node:fs";
import { resolveDemon, renderDemon } from "./demon_resolver.mjs";

const args = process.argv.slice(2);
let input = "おはよう、きょうもいいてんきだね。ねえ、わたしのこえ、ちゃんととどいてる？";
let outBase = "demon_out";
let sampleRate = 48000;
let roomFloor = true;

for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--out" && args[i + 1]) {
    outBase = args[++i];
  } else if (a === "--sr" && args[i + 1]) {
    sampleRate = Number(args[++i]);
  } else if (a === "--no-room-floor") {
    roomFloor = false;
  } else if (!a.startsWith("-")) {
    input = a;
  }
}

let koe;
if (input.endsWith(".koe") && fs.existsSync(input)) {
  koe = new Uint8Array(fs.readFileSync(input));
} else {
  const text = input.endsWith(".koes") && fs.existsSync(input)
    ? fs.readFileSync(input, "utf8")
    : input;
  const res = resolveDemon(text, { roomFloor });
  koe = res.koe;
  fs.writeFileSync(`${outBase}.koe`, koe);
}

const { wav, sr } = renderDemon(koe, { sampleRate });
fs.writeFileSync(`${outBase}.wav`, wav);
console.log(`demon -> ${outBase}.wav (${sr} Hz, ${wav.length} bytes), ${outBase}.koe (${koe.length} bytes)`);
