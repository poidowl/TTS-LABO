// One run per process keeps the two long conditions out of memory together.
import { readFileSync } from "node:fs";
import { watch } from "./taps.mjs";
const mode = process.argv[2];
if (!["full", "no-edge"].includes(mode)) throw Error("Mode must be full or no-edge");
const { probe, out } = watch(readFileSync(0), { noEdge: mode === "no-edge", check: mode === "full" });
process.stdout.write(JSON.stringify(probe) + "\n");
process.stdout.write(Buffer.from(out.buffer, out.byteOffset, out.byteLength));
