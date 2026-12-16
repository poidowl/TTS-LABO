import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseFs01Bytes } from "../neon/fs01/fs01_codec.mjs";
import { compile } from "../concepts/akina/v12/engine/gestures.mjs";
import { example } from "../concepts/akina/v12/example.mjs";
import { wav } from "../concepts/akina/v12/playback/render.mjs";

const file = (path) => readFileSync(new URL("../concepts/akina/v12/" + path, import.meta.url), "utf8");
const settings = JSON.parse(file("engine/settings.json"));
const run = (text) => compile("AKINA 0.12\n" + text, example(), settings);

test("A kana score renders in isolation, with deterministic FS01 bytes", () => {
  const source = file("contrast.akina");
  const a = compile(source, example(), settings);
  const bytes = Buffer.from(a.koe);
  assert(bytes.equals(compile(source, example(), settings).koe));
  assert.equal(bytes.length, 16 + 52 * a.rows);
  const parsed = parseFs01Bytes(bytes);
  assert.equal(parsed.sampleCount, a.rows * 480);
  const pcm = wav(bytes);
  assert(pcm.equals(wav(Uint8Array.from(bytes))));
  assert.equal(pcm.length, 44 + 2 * parsed.sampleCount);
  assert(pcm.subarray(44).some(Boolean));
  assert.deepEqual(a.trace.filter(e => e.tie).map(e => e.tie.weight), [0, 1]);
  assert.deepEqual(a.trace.slice(-5).map(e => e.r), ["イ", "ッ", "テ", "イ", "#"]);
});

test("Only the marked gesture depends on CONTEXT in this example", () => {
  const score = (scope) => run("CONTEXT " + scope + "\nSAY あいあ~い。");
  const a = score("SHORT"), b = score("LONG"), c = score("AUTO");
  const t = c.trace.find(e => e.tie);
  assert.equal(t.tie.weight, 0); // (3,1) clips to SHORT
  assert.deepEqual(c.koe, a.koe);
  assert.equal(a.rows, b.rows);
  assert.notDeepEqual(a.koe, b.koe);
  const [l, r] = [t.from, t.from + t.n].map(n => 16 + 52 * n);
  assert.deepEqual(a.koe.slice(0, l), b.koe.slice(0, l));
  assert.deepEqual(a.koe.slice(r), b.koe.slice(r));
  const mid = run("SAY あいあ~いあい。").trace.find(e => e.tie);
  assert.equal(mid.tie.weight, 3 / 13);
});

test("A pause isolates the following gesture and malformed readings fail", () => {
  const a = run("SAY あい。\nREST 18\nSAY いってい。");
  const b = run("SAY いってい。");
  const suffix = (u) => u.koe.slice(16 + 52 * u.trace.at(-5).from);
  assert.deepEqual(suffix(a), suffix(b));
  for (const s of ["SAY ~あ", "SAY いっ。", "SAY いっって", "SAY よ", "CONTEXT MIDDLE\nSAY あい"])
    assert.throws(() => run(s));
});
