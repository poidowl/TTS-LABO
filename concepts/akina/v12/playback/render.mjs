// Standalone playback. No phonetic code, voice profile or audio input.
import fs from "node:fs";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { decodeFs01Sparkless } from "./spark.mjs";
export function wav(bytes, options) {
  const v = decodeFs01Sparkless(bytes, {
      restartAfterRest: true,
      rowLocal: false,
      ...options,
    }),
    buf = Buffer.alloc(44 + 2 * v.length);
  buf.write("RIFF");
  buf.writeUInt32LE(buf.length - 8, 4);
  buf.write("WAVEfmt ", 8);
  for (const [p, x] of [
    [16, 16],
    [24, 48000],
    [28, 96000],
    [40, 2 * v.length],
  ])
    buf.writeUInt32LE(x, p);
  for (const [p, x] of [
    [20, 1],
    [22, 1],
    [32, 2],
    [34, 16],
  ])
    buf.writeUInt16LE(x, p);
  buf.write("data", 36);
  // A peak in one clause must not change another. Only the last 5% of
  // full scale uses a smooth saturating knee, applied sample by sample.
  v.forEach((x, i) => {
    assert(Number.isFinite(x));
    const y =
      Math.abs(x) <= 0.95
        ? x
        : Math.sign(x) * (0.95 + 0.05 * Math.tanh((Math.abs(x) - 0.95) / 0.05));
    buf.writeInt16LE(Math.round(y * 32767), 44 + 2 * i);
  });
  return buf;
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const [input, output, ...flags] = process.argv.slice(2);
  assert(flags.every(f => f === "--local" || f === "--v2") &&
    new Set(flags).size === flags.length, "optional flags --local --v2");
  assert(input && output, "node render.mjs score.koe output.wav [--local] [--v2]");
  fs.writeFileSync(
    output,
    wav(fs.readFileSync(input), { rowLocal: flags.includes("--local"), version: flags.includes("--v2") ? 2 : 1 }),
    { flag: "wx" },
  );
}
