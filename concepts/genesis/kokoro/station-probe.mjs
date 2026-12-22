// The updater supplies ONLY a reading. It checks the order and mark ranges
// independently. No fixture voice, expected labels, canned audio or writes.
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { endianness } from "node:os";
import { encode132 } from "../algebra/desk-engine.mjs";
import render from "../on_air/render.cjs";
import { loadPrivate, renderLine } from "./runtime.mjs";
import { planLine } from "./station-score.mjs";

const toKatakana = (s) => s.replace(/[ぁ-ゖ]/gu, (c) => String.fromCharCode(c.charCodeAt(0) + 96));
const b64 = (a) => Buffer.from(a).toString("base64");
function samples(f32) {
  const data = Buffer.from(f32.buffer, f32.byteOffset, f32.byteLength);
  return (endianness() === "LE" ? data : Buffer.from(data).swap32()).toString("base64");
}

export function proof(reading, voice, sieve) {
  // Production takes these from the Rust score. Reconstruct the spelling
  // without joining a long mark to the preceding mora or merging closures.
  if (typeof reading !== "string" || reading.length > 360) throw Error("Invalid reading");
  const moras = toKatakana(reading).match(/[ァ-ヶ][ャュョァィゥェォ]?|ー/gu) ?? [];
  const request = { text: reading, moras };
  const before = planLine(request, voice);
  const original = Buffer.from(encode132(before.score.frames));
  const unmarked = render(original, sieve);
  const marked = renderLine(request, voice, sieve);
  const actual = marked.score.names.flatMap((s) => s.match(/[^ー]+|ー/gu));
  return {
    moras: actual,
    marks: marked.marks.map((m) => [m.start, m.centre, m.end]),
    fs01: b64(marked.fs01),
    before_fs01: b64(original),
    pcm_f32: samples(marked.pcm),
    before_pcm_f32: samples(unmarked),
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    const { reading } = JSON.parse(readFileSync(0, "utf8"));
    const sieve = existsSync("model.json") ? JSON.parse(readFileSync("model.json", "utf8")) : undefined;
    if (sieve !== undefined && (!sieve || typeof sieve !== "object")) throw Error();
    process.stdout.write(JSON.stringify(proof(reading, loadPrivate(process.env), sieve)));
  } catch {
    process.exitCode = 1;
    process.stderr.write("Private station clock probe failed\n");
  }
}
