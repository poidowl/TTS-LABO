// Build a minimal local whisper atlas from labelled FS01, without resynthesis.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  FS01_RES_BIN_RANGES, FS01_SR, FS01_WIN, parseFs01Bytes, packFs01Level,
} from "../../../neon/fs01/fs01_codec.mjs";
import { parseReading } from "./engine/score.mjs";

const centres = Array.from({ length: 52 }, (_, j) =>
  j === 51 ? 12000 : 950 * Math.expm1(j * Math.log1p(12000 / 950) / 51));

// A peak has power A²/2. Residual levels already denote RMS. We only
// know the total for each residual band, so share it over its FFT bins.
function spectrum({ atoms, resLevels }) {
  const p = new Float64Array(centres.length);
  function deposit(hz, power) {
    if (!power || hz <= 0 || hz > 12000) return;
    const j = centres.findIndex(f => f >= hz);
    const w = (hz - centres[j - 1]) / (centres[j] - centres[j - 1]);
    p[j - 1] += (1 - w) * power;
    p[j] += w * power;
  }
  for (const a of atoms) deposit(a.freqHz, a.mag ** 2 / 2);
  resLevels.forEach((x, i) => {
    if (!x) return;
    const bins = FS01_RES_BIN_RANGES[i];
    for (const k of bins) deposit(k * FS01_SR / FS01_WIN, x * x / bins.length);
  });
  return p.map(x => packFs01Level(Math.sqrt(x)));
}

// Each anchor marks the inside of a vowel, nasal or closure, never its onset.
export function makeAtlas(phrases, read) {
  assert(Array.isArray(phrases) && phrases.length, "no phrases");
  const phones = Object.create(null), codes = [], edges = [];
  for (const [id, { file, start, end, marks }] of phrases.entries()) {
    assert(Array.isArray(marks) && marks.length && marks.length <= 200, "marks");
    assert(typeof file === "string" && file.length, "missing FS01 path");
    const { rows } = parseFs01Bytes(read(file));
    assert(marks.every(m => Array.isArray(m) && m.length === 4), "bad mark");
    const points = [start, ...marks.map(m => m[3]), end];
    assert(points.every((t, i) => Number.isSafeInteger(t) && t >= 0 &&
      t <= rows.length && (!i || t > points[i - 1])), "row order or bounds");
    const gs = marks.map(([g, c, v]) => {
      assert(typeof g === "string" && /^[ァ-ヴ][ァィゥェォャュョ]?$/u.test(g) &&
        typeof c === "string" && /^[a-z]{0,3}$/.test(c) &&
        ["a", "i", "u", "e", "o", "I", "U", "cl", "N"].includes(v), "bad label");
      assert((g === "ッ") === (v === "cl") && (g === "ン") === (v === "N"), "closure or nasal");
      assert((v !== "N" && v !== "cl") || c === "", "unexpected consonant");
      const phone = [c, v === "I" || v === "U" ? v.toLowerCase() : v];
      if (phones[g]) assert.deepEqual(phones[g], phone, "inconsistent phone " + g);
      phones[g] = phone;
      return g;
    });
    const seq = ["#", "#", ...gs, "#", "#"];
    const weak = i => ["I", "U"].includes(marks[i]?.[2]);
    const offset = codes.length;
    for (let i = 0; i <= gs.length; i++) {
      const a = points[i], b = points[i + 1];
      edges.push([...seq.slice(i, i + 4), codes.length / centres.length, b - a,
        0, weak(i - 1), weak(i), i, gs.length, id]);
      for (let t = a; t < b; t++) codes.push(...spectrum(rows[t]));
    }
    assert(codes.slice(offset).some(x => x > 0), "silent phrase " + id);
  }
  // Verify the completed dictionary still parses every labelled reading.
  for (const { marks } of phrases) {
    const gs = marks.map(m => m[0]);
    assert.deepEqual(parseReading(gs.join(""), phones), gs, "ambiguous mora labels");
  }
  return { meta: { format: "whisper/0.5", centres, phones, edges }, env: Buffer.from(codes) };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [input, dir, ...rest] = process.argv.slice(2);
  assert(input && dir && !rest.length, "node atlas.mjs labels.json new-directory");
  const { meta, env } = makeAtlas(JSON.parse(readFileSync(input)),
    file => readFileSync(resolve(dirname(input), file)));
  mkdirSync(dir, { mode: 0o700 });
  writeFileSync(resolve(dir, "voice.json"), JSON.stringify(meta), { flag: "wx", mode: 0o600 });
  writeFileSync(resolve(dir, "voice.env"), env, { flag: "wx", mode: 0o600 });
  console.log(meta.edges.length, "transitions,", Object.keys(meta.phones).length, "moras");
}
