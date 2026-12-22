// Compile each condition through the existing AKINA tools, and return the
// exact DM02 bytes used by the seven-stem instrument, then raw Float32LE.
import { readFileSync } from "node:fs";
import { compile, inspectScore, render, extract } from "../../../akina/neon/score.mjs";
const code = compile(readFileSync(0, "utf8"));
inspectScore(code);
if (!compile(extract(code)).equals(code)) throw Error("Non-replayable gesture");
const { full, audit } = render(code);
if (audit.clipSamples || !full.every(Number.isFinite)) throw Error("Clipped or invalid measurement");
process.stdout.write(code);
process.stdout.write(Buffer.from(full.buffer, full.byteOffset, full.byteLength));
