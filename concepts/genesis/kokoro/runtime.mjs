// One station request, one directed utterance, one binary response.
// There is no microphone, network, mixer, global state or scheduled retry.
import { realpathSync, readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { endianness } from "node:os";
import { loadVoice } from "../../akina/neon/voice.mjs";
import { decodeDm02 } from "../../akina/neon/codec.mjs";
import { DEFAULT_SEED } from "../../akina/neon/score.mjs";
import { compileLine } from "./station-score.mjs";
import render from "../on_air/render.cjs";

export function loadPrivate(env, format = "fs01") {
  const { KOKORO_DIR: dir, KOKORO_LAWS_SHA256: laws, KOKORO_UNITS_SHA256: units } = env;
  const pin = (v) => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);
  if (!dir || !isAbsolute(dir) || !pin(laws) || !pin(units))
    throw Error("Invalid private voice configuration");
  if (format === "dm02") {
    // Keep the launcher integrity contract. Never parse acoustic controls.
    const digest = name => createHash("sha256").update(readFileSync(join(dir, name))).digest("hex");
    if (digest("voice.laws.json") !== laws || digest("units.json") !== units)
      throw Error("Unexpected private voice version");
    return null;
  }
  const voice = loadVoice(join(dir, "voice.laws.json"), join(dir, "units.json"));
  if (voice.modelHash !== laws || voice.unitsHash !== units) throw Error("Unexpected private voice version");
  return voice;
}

export function renderLine(request, voice, sieve, format = "fs01") {
  if (format === "dm02" && sieve !== undefined) throw Error("Incompatible correction");
  const line = compileLine(request, voice, format);
  // The normal listener and this low-memory render share the same DM02
  // decoder and seed. Only the listener needs seven intermediate tracks.
  const pcm = line.dm02 ? decodeDm02(line.dm02, { seed: DEFAULT_SEED }) : render(line.fs01, sieve);
  if (!(pcm instanceof Float32Array) || pcm.length !== 480 * line.score.frames.length)
    throw Error("Bad PCM length");
  let min = Infinity,
    max = -Infinity;
  for (const v of pcm) {
    min = Math.min(v, min);
    max = Math.max(v, max);
  }
  if (!(max - min > 1e-6 && min > -100 && max < 100)) throw Error("Bad PCM range");
  return { ...line, pcm };
}

function packet({ marks, pcm }) {
  const header = Buffer.alloc(12 + 24 * marks.length);
  header.write("KKR1");
  header.writeUInt32LE(marks.length, 4);
  header.writeUInt32LE(pcm.length / 480, 8);
  let pos = 12;
  for (const { from, to, start, cEnd, centre, end } of marks) {
    for (const x of [from, to, start, cEnd, centre, end]) pos = header.writeUInt32LE(x, pos);
  }
  const data = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  return Buffer.concat([header, endianness() === "LE" ? data : data.swap32()]);
}

async function main(args) {
  let code = "input";
  try {
    const chunks = [];
    let length = 0;
    for await (const value of process.stdin) {
      length += value.length;
      if (length > 16384) throw Error();
      chunks.push(value);
    }
    const request = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
    code = "voice";
    const voice = loadPrivate(process.env, args[0] === "--dm02" ? "dm02" : "fs01");
    code = "sieve";
    const dm = args.length === 1 && args[0] === "--dm02";
    let sieve;
    if (!dm && args.length) {
      if (args.length !== 2 || args[0] !== "--sieve" || !args[1]) throw Error();
      sieve = JSON.parse(readFileSync(args[1], "utf8"));
      if (!sieve || typeof sieve !== "object") throw Error();
    }
    code = "render";
    const output = packet(renderLine(request, voice, sieve, dm ? "dm02" : "fs01"));
    code = "output";
    process.stdout.write(output);
  } catch {
    process.exitCode = 1;
    // Never echo the text, coordinates, a private file path or an exception.
    process.stderr.write("Kokoro rejected: " + code + "\n");
  }
}
export function mainEntry(url, path) {
  try {
    return fileURLToPath(url) === realpathSync(path);
  } catch {
    return false;
  }
}
if (process.argv[1] && mainEntry(import.meta.url, process.argv[1])) await main(process.argv.slice(2));
