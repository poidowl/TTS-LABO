import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { kanaReading, synthMirai, wasmUrl } from "../concepts/astra/magical-mirai/synth.mjs";
import { renderKoe1Crystal48k } from "../neon/solo02_kawaii/crystal_koe1_renderer.mjs";

test("Mirai demo generates 48 kHz audio from the current kana with the exact Summit preset", async () => {
  const { instance } = await WebAssembly.instantiate(readFileSync(wasmUrl), {});
  const first = synthMirai(instance.exports, "あのね、きょうは、きみのためにうたうよ。まだかな、もういいよ。");
  const next = synthMirai(instance.exports, "きょうは、よいひ。");
  assert.equal(first.sr, 48000);
  assert.ok(first.samples.every(Number.isFinite) && first.samples.some(x => Math.abs(x) > 0.01));
  assert.notDeepEqual(first.koe, next.koe);
  assert.notDeepEqual(first.wav, next.wav);
  assert.deepEqual(first.samples, renderKoe1Crystal48k(first.koe, "magical_mirai").samples);
  assert.equal(new DataView(first.wav.buffer, first.wav.byteOffset).getUint32(24, true), 48000);
});

test("Mirai demo validates and normalizes its kana input", () => {
  assert.equal(kanaReading(" か\u3099！ "), "が！");
  for (const s of ["", "！？", "きょうは晴れ", "あ".repeat(91)]) assert.throws(() => kanaReading(s));
});
