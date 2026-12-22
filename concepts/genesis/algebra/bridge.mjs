// Use the same AKINA/DM02 codec for listening, measuring and editing.
import sparkless from "../on_air/sparkless.cjs";
import station from "../on_air/render.cjs";
import { readFileSync } from "node:fs";
import { readMono } from "../../akina/neon/audio.mjs";
import { encodeDm02, buildDm02Bytes } from "../../akina/neon/codec.mjs";
import { compile, encode8, inspectScore, extract, render } from "../../akina/neon/score.mjs";
import { kanaToMoras } from "../../akina/neon/resolver.mjs";

const [op, randomSeed = "108"] = process.argv.slice(2);
const input = readFileSync(0);
const print = (data) => process.stdout.write(JSON.stringify(data));
if (op === "measure") {
  const pitch = [];
  const score = encodeDm02(readMono(input), 48000, { onPitch: (v) => pitch.push(v) });
  print({ pitch, rows: inspectScore(score) });
} else if (op === "moras") {
  print(kanaToMoras(input.toString("utf8")));
} else if (op === "akina") {
  const { bytes, score, audit, rows } = encode8(JSON.parse(input));
  if (!compile(score).equals(bytes)) throw Error("AKINA score and DM02 disagree");
  // Preserve the Python laboratory's trace schema, including pre-quantization values.
  const clamped = audit.bounded.map(i => {
    const { f0, driveDb, f1, f2, f3, nasal, constr, place } = rows[i];
    return { i, hz: f0, db: driveDb, body: [f1, f2, f3, nasal, constr, place] };
  });
  print({ score, report: { clamped, quiet: audit.quiet, unvoiced: audit.unvoiced } });
} else if (op === "write") {
  const bytes = buildDm02Bytes(JSON.parse(input));
  const text = extract(bytes);
  if (!compile(text).equals(bytes)) throw Error("AKINA score and DM02 disagree");
  process.stdout.write(text);
} else if (op === "station" || op === "play") {
  const seed = Number(randomSeed);
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw Error("Invalid seed");
  const x =
    op === "station"
      ? station(input)
      : sparkless(input, {
          glottalDepth: 0,
          plosiveGuard: false,
          residualScale: 1,
          seed,
        });
  process.stdout.write(Buffer.from(x.buffer, x.byteOffset, x.byteLength));
} else if (op === "render") {
  const { full } = render(compile(input.toString("utf8")));
  process.stdout.write(Buffer.from(full.buffer, full.byteOffset, full.byteLength));
} else throw Error("Expected measure, moras, akina, write, play, station or render");
