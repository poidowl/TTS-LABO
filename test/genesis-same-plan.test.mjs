import test from "node:test";
import assert from "node:assert/strict";
import { rules, unit } from "./kokoro-fixture.mjs";
import { compare, wave } from "../concepts/genesis/algebra/replay/same-plan.mjs";
import { decodeWav } from "../src/wav.mjs";
import { renderLine } from "../concepts/genesis/kokoro/runtime.mjs";
import { synth } from "../concepts/genesis/kokoro/voice.mjs";

test("one plan, unscaled float WAV, desk invariant to H1 bypass and stock sensitive", () => {
  const voice = { model: rules, unit };
  const request = { text: "あき、きた。", moras: ["ア", "キ", "キ", "タ"] };
  const { tracks, stockUsesH1 } = compare(request, voice);
  const line = renderLine(request, voice);
  assert.deepEqual(tracks.DM02, synth(line.score, "dm").samples);
  assert.deepEqual(tracks["FS01-stock"], line.pcm);
  assert.deepEqual(tracks["FS01-desk-noH1"], synth(line.score, "fs").samples);
  assert.equal(stockUsesH1, true);
  for (const samples of Object.values(tracks)) {
    const audio = decodeWav(wave(samples));
    assert.equal(audio.sampleRate, 48000);
    assert.equal(audio.channels, 1);
    assert.deepEqual(audio.samples, samples);
    assert(samples.some(x => x !== 0));
  }
});
