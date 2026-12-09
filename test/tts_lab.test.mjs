import test from "node:test";
import assert from "node:assert/strict";
import {
  synthChimera01,
  synthKuda,
  synthHikkoshi,
  synthKusanagi,
  KUSANAGI_PRESETS,
  KUSANAGI_SR,
  evaluate10Axes,
  encodeWav,
  decodeWav,
} from "../src/index.mjs";

const PHRASE = "わたし、にほんご、ちょっとしゃべれます。きょうも、きっと、うまくいくよ";

test("WAV encode/decode roundtrip preserves sample rate and waveform", () => {
  const orig = new Float32Array(2400);
  for (let i = 0; i < orig.length; i++) orig[i] = 0.4 * Math.sin((2 * Math.PI * 220 * i) / 24000);
  const wav = encodeWav(orig, 24000);
  const dec = decodeWav(wav);
  assert.equal(dec.sampleRate, 24000);
  assert.equal(dec.samples.length, orig.length);
  assert.ok(Math.abs(dec.samples[123] - orig[123]) < 1e-3);
});

test("Chimera Unit-01 synthesizes deterministic, finite, glitch-free audio", () => {
  const a = synthChimera01("わたし、にほんご、ちょっとしゃべれます", { seed: 2024 });
  const b = synthChimera01("わたし、にほんご、ちょっとしゃべれます", { seed: 2024 });
  assert.equal(a.sr, 44100);
  assert.equal(a.samples.length, b.samples.length);
  let peak = 0;
  for (let i = 0; i < a.samples.length; i++) {
    assert.ok(Number.isFinite(a.samples[i]), `Non-finite sample at ${i}`);
    assert.equal(a.samples[i], b.samples[i]);
    if (Math.abs(a.samples[i]) > peak) peak = Math.abs(a.samples[i]);
  }
  assert.ok(peak > 0.15 && peak <= 0.90, `Unexpected peak amplitude ${peak}`);
});

test("Chimera Unit-01 achieves >= 85% on 10-Axis Zero-FFT 1D Filter and outperforms all 3 parent baselines", () => {
  const c = evaluate10Axes(synthChimera01(PHRASE, { seed: 2024 }).samples, 44100);
  const a = evaluate10Axes(synthKuda(PHRASE, { preset: "astra", srOut: 44100, seed: 2024 }).samples, 44100);
  const h = evaluate10Axes(synthHikkoshi(PHRASE, { preset: "kawaii", seed: 2024 }).samples, 44100);
  const k = evaluate10Axes(synthKusanagi(PHRASE, { ...KUSANAGI_PRESETS.toiki, seed: 2024 }).samples, KUSANAGI_SR);

  assert.ok(c.total10Pct >= 85, `Expected Chimera Unit-01 >= 85%, got ${c.total10Pct}%`);
  assert.ok(c.microGroupPct >= 85, `Expected Chimera Micro >= 85%, got ${c.microGroupPct}%`);
  assert.ok(c.ledgerGroupPct >= 80, `Expected Chimera Ledger >= 80%, got ${c.ledgerGroupPct}%`);
  assert.ok(c.total10Pct > a.total10Pct + 20, `Chimera (${c.total10Pct}%) must beat Astra (${a.total10Pct}%)`);
  assert.ok(c.total10Pct > h.total10Pct + 20, `Chimera (${c.total10Pct}%) must beat Hikkoshi (${h.total10Pct}%)`);
  assert.ok(c.total10Pct > k.total10Pct + 20, `Chimera (${c.total10Pct}%) must beat Kusanagi (${k.total10Pct}%)`);
});
