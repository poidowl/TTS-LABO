import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzeLagRgb,
  decodeWav,
  encodeWav,
  renderLagPng,
  renderLagSvg,
  synthDemoVoice
} from "../src/index.mjs";

test("WAV encode/decode round-trip preserves sample rate and waveform", () => {
  const clip = synthDemoVoice("female_natural", 48000);
  const wavBytes = encodeWav(clip.samples, clip.sampleRate);
  const dec = decodeWav(wavBytes);
  assert.equal(dec.sampleRate, 48000);
  assert.equal(dec.samples.length, clip.samples.length);
  let maxErr = 0;
  for (let i = 0; i < 500; i++) {
    const err = Math.abs(dec.samples[i] - clip.samples[i]);
    if (err > maxErr) maxErr = err;
  }
  assert.ok(maxErr < 0.001, `Expected 16-bit PCM quantization error < 0.001, got ${maxErr}`);
});

test("3-tier Log-Lag RGB separates female-scale modal vs male-scale falsetto at matched 252Hz F0", () => {
  const fem = synthDemoVoice("female_natural", 48000);
  const fal = synthDemoVoice("male_falsetto", 48000);
  const mal = synthDemoVoice("male_chest", 48000);

  const rFem = analyzeLagRgb(fem.samples, fem.sampleRate, { skipLinear: true });
  const rFal = analyzeLagRgb(fal.samples, fal.sampleRate, { skipLinear: true });
  const rMal = analyzeLagRgb(mal.samples, mal.sampleRate, { skipLinear: true });

  // Both female_natural and male_falsetto track near ~250 Hz pitch, while male_chest tracks ~120 Hz
  assert.ok(rFem.summary.medianF0Hz > 210 && rFem.summary.medianF0Hz < 290, `female F0=${rFem.summary.medianF0Hz}`);
  assert.ok(rFal.summary.medianF0Hz > 210 && rFal.summary.medianF0Hz < 290, `falsetto F0=${rFal.summary.medianF0Hz}`);
  assert.ok(rMal.summary.medianF0Hz > 100 && rMal.summary.medianF0Hz < 145, `male chest F0=${rMal.summary.medianF0Hz}`);

  // Modal female has crisp glottal closure asymmetry (higher R core) than symmetric breathy falsetto
  assert.ok(
    rFem.summary.glottalCoreAsym > rFal.summary.glottalCoreAsym + 0.15,
    `Expected female glottalCoreAsym (${rFem.summary.glottalCoreAsym}) > falsetto (${rFal.summary.glottalCoreAsym})`
  );

  // Tier-1 vocal-tract cavity skeleton: shorter female-scale resonators sit at shorter lag (higher equiv Hz) than stretched male-scale resonators
  assert.ok(
    rFem.summary.cavityMedianMs < rFal.summary.cavityMedianMs,
    `Expected female cavityMedianMs (${rFem.summary.cavityMedianMs}) < male falsetto (${rFal.summary.cavityMedianMs})`
  );
});

test("Tier-3 macro recurrence catches flat robotic copy-paste rigidity", () => {
  const nat = synthDemoVoice("female_natural", 48000);
  const rob = synthDemoVoice("flat_robot", 48000);

  const rNat = analyzeLagRgb(nat.samples, nat.sampleRate, { skipLinear: true });
  const rRob = analyzeLagRgb(rob.samples, rob.sampleRate, { skipLinear: true });

  assert.ok(
    rRob.summary.macroRecurrenceP90 > rNat.summary.macroRecurrenceP90,
    `Expected flat robot macroRecurrenceP90 (${rRob.summary.macroRecurrenceP90}) > natural (${rNat.summary.macroRecurrenceP90})`
  );
  assert.ok(rRob.summary.flags.some(f => f.startsWith("MACRO_COPY_RIGIDITY")));
});

test("Pure-JS PNG and SVG renderers output valid headers without external libraries", () => {
  const clip = synthDemoVoice("female_natural", 48000);
  const res = analyzeLagRgb(clip.samples, clip.sampleRate, { nLog: 96, maxColumns: 80, skipLinear: true });
  const png = renderLagPng(res, { width: 480, height: 280 });
  assert.equal(png[0], 137);
  assert.equal(png[1], 80); // 'P'
  assert.equal(png[2], 78); // 'N'
  assert.equal(png[3], 71); // 'G'
  assert.ok(png.byteLength > 2000);

  const svg = renderLagSvg(res);
  assert.ok(svg.startsWith("<svg "));
  assert.ok(svg.includes("</svg>"));
});
