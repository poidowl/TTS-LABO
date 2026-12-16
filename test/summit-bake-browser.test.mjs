import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { synthSolo02 } from "../src/engines/solo02.mjs";
import { bake, play } from "../concepts/astra/summit-bake/bake.mjs";
import { kanaReading, synthBake, wasmUrl } from "../concepts/astra/summit-bake/browser-synth.mjs";

test("the browser exports the canonical baked KOE1 and plays it without the source score", async () => {
  const { instance } = await WebAssembly.instantiate(readFileSync(wasmUrl), {});
  for (const text of ["まだかな、もういいよ。", "まるいおつきさま。"]) {
    const a = synthBake(instance.exports, text);
    const raw = synthSolo02(text, { rate: 1 }).koe;
    assert.notDeepEqual(a.koe, raw);
    assert.deepEqual(a.koe, bake(raw));
    assert.deepEqual(a.samples, play(a.koe).samples);
    assert.equal(a.sr, 48000);
    assert.ok(a.samples.every(Number.isFinite) && a.samples.some(x => Math.abs(x) > 0.01));
    assert.equal(new DataView(a.wav.buffer, a.wav.byteOffset).getUint32(24, true), 48000);
  }
});

test("the browser validates and normalizes kana", () => {
  assert.equal(kanaReading(" か\u3099！ "), "が！");
  for (const s of ["", "！？", "きょうは晴れ", "あ".repeat(1201)]) assert.throws(() => kanaReading(s));
});

test("long demo inputs join baked frames into a valid portable .koe", async () => {
  const { instance } = await WebAssembly.instantiate(readFileSync(wasmUrl), {});
  const text = "あしたも、いいてんきですね。".repeat(27);
  const result = synthBake(instance.exports, text);
  const frames = (result.koe.length - 16) / 52;
  const header = new DataView(result.koe.buffer, result.koe.byteOffset);
  assert.equal(header.getUint32(10, true), frames * header.getUint16(14, true));
  assert.equal(result.samples.length, frames * 480);
  assert.deepEqual(result.samples, play(result.koe).samples);
});

test("the pasted kana instructions with parentheses synthesize without a dictionary", async () => {
  const { makeReading } = await import("../concepts/astra/summit-bake/reading.mjs");
  const pasted = 'ニホンゴにエイジ・スージ・ユーアールエルがマジッていてもハレます(エイジ・スージわカナヨミ、ユーアールエルやフトジのキゴーわヨミトバシます)。カンジおフクムときだけヨミジショおシュトク。ブンわソトにソーシンしません。';
  const noDictionary = () => assert.fail("kana must not load a dictionary");
  const reading = await makeReading(pasted, noDictionary);
  assert.match(reading, /ハレます、エイジ・スージ/);
  assert.match(reading, /ヨミトバシます。カンジ/);
  assert.equal(kanaReading("（あのね）"), "あのね");
  assert.equal(kanaReading("あのね(きいて)うん"), "あのね、きいて、うん");
  const { instance } = await WebAssembly.instantiate(readFileSync(wasmUrl), {});
  const out = synthBake(instance.exports, reading);
  assert.equal(out.sr, 48000);
  assert.ok(out.samples.some(x => Math.abs(x) > 0.01));
  assert.ok(out.wav.length > 44);
});

test("the browser supports akina_mc (MC / TTS B) voice baking and selects it on the Summit Bake page", async () => {
  const { instance } = await WebAssembly.instantiate(readFileSync(wasmUrl), {});
  const text = "まだ、かえらへんよ。";
  const mc = synthBake(instance.exports, text, "akina_mc");
  const raw = synthSolo02(text, { rate: 0.88 }).koe;
  assert.deepEqual(mc.koe, bake(raw, "akina_mc"));
  assert.deepEqual(mc.samples, play(mc.koe).samples);
  assert.equal(mc.sr, 48000);
  assert.ok(mc.samples.every(Number.isFinite) && mc.samples.some(x => Math.abs(x) > 0.01));
  const html = readFileSync(new URL("../summit-bake.html", import.meta.url), "utf8");
  assert.match(html, /<option value="akina_mc" selected>/);
  assert.match(html, /<option value="mirai">/);
});
