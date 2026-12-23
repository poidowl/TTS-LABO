// The updater supplies ONLY a reading. It checks the order and mark ranges
// independently. No fixture voice, expected labels, canned audio or writes.
import { readFileSync, existsSync } from "node:fs";
import { endianness } from "node:os";
import { encode8, instrument } from "../../akina/neon/score.mjs";
import { encode132 } from "../algebra/desk-engine.mjs";
import render from "../on_air/render.cjs";
import { loadPrivate, mainEntry, renderLine } from "./runtime.mjs";
import { performanceVoice } from "./performance.mjs";
import { planLine } from "./station-score.mjs";

const toKatakana = (s) => s.replace(/[ぁ-ゖ]/gu, (c) => String.fromCharCode(c.charCodeAt(0) + 96));
const b64 = (a) => Buffer.from(a).toString("base64");
function samples(f32) {
  const data = Buffer.from(f32.buffer, f32.byteOffset, f32.byteLength);
  return (endianness() === "LE" ? data : Buffer.from(data).swap32()).toString("base64");
}

export function proof(reading, voice, sieve, format = "fs01") {
  // Production takes these from the Rust score. Reconstruct the spelling
  // without joining a long mark to the preceding mora or merging closures.
  if (typeof reading !== "string" || reading.length > 360) throw Error("Invalid reading");
  const moras = toKatakana(reading).match(/[ァ-ヶ][ャュョァィゥェォ]?|ー/gu) ?? [];
  const request = { text: reading, moras };
  const before = planLine(request, format === "dm02" ? performanceVoice() : voice);
  // The independent comparison exercises the research player with taps
  // against the actual station path. Both start from the unsliced reading.
  const dm = format === "dm02" ? encode8(before.score.frames) : null;
  const original = dm ? dm.bytes : Buffer.from(encode132(before.score.frames));
  const unmarked = dm ? instrument(dm).full : render(original, sieve);
  const marked = renderLine(request, voice, sieve, format);
  const actual = marked.score.names.flatMap((s) => s.match(/[^ー]+|ー/gu));
  return {
    moras: actual,
    marks: marked.marks.map((m) => [m.start, m.centre, m.end]),
    [format]: b64(marked[format]),
    ["before_" + format]: b64(original),
    pcm_f32: samples(marked.pcm),
    before_pcm_f32: samples(unmarked),
  };
}

if (process.argv[1] && mainEntry(import.meta.url, process.argv[1])) {
  try {
    const { reading } = JSON.parse(readFileSync(0, "utf8"));
    const dm = process.argv[2] === "--dm02";
    if (process.argv.length !== (dm ? 3 : 2)) throw Error();
    const sieve = !dm && existsSync("model.json") ? JSON.parse(readFileSync("model.json", "utf8")) : undefined;
    if (sieve !== undefined && (!sieve || typeof sieve !== "object")) throw Error();
    process.stdout.write(JSON.stringify(proof(reading, loadPrivate(process.env, dm ? "dm02" : "fs01"), sieve, dm ? "dm02" : "fs01")));
  } catch {
    process.exitCode = 1;
    process.stderr.write("Private station clock probe failed\n");
  }
}
