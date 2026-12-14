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
  for (const s of ["", "！？", "きょうは晴れ", "あ".repeat(361)]) assert.throws(() => kanaReading(s));
});
