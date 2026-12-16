import test from "node:test";
import assert from "node:assert/strict";
import {
  FS01_SR,
  FS01_HOP,
  FS01_HEADER_BYTES,
  FS01_ROW_BYTES,
  encodeFs01,
  decodeFs01,
  parseFs01Bytes,
} from "../neon/fs01/fs01_codec.mjs";
import {
  AKINA_FS01_PRESETS,
  synthAkinaFs01,
  renderAkinaFs01,
} from "../neon/fs01/akina_fs01_tts.mjs";
import { measurePredictabilityProfile } from "../concepts/noise/anti_artifact.mjs";

test("FS01 pure-JS codec matches Astra FS01 binary layout and roundtrips two independent tones", () => {
  // Silence & exact byte size across boundary lengths
  for (const n of [1, 479, 480, 481, 960, 961]) {
    const buf = encodeFs01(new Float32Array(n));
    assert.equal(buf.length, FS01_HEADER_BYTES + FS01_ROW_BYTES * Math.ceil(n / FS01_HOP));
    const y = decodeFs01(buf);
    assert.equal(y.length, n);
    for (let i = 0; i < n; i++) assert.equal(y[i], 0);
  }

  // Two independent non-harmonic tones (271 Hz + 937 Hz, same fixture as Astra test_fs01.py)
  const N = 4800;
  const x = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / FS01_SR;
    x[i] = 0.4 * Math.sin(2 * Math.PI * 271 * t) + 0.2 * Math.cos(2 * Math.PI * 937 * t);
  }
  const buf = encodeFs01(x);
  const parsed = parseFs01Bytes(buf);
  const f0 = parsed.rows[4].atoms[0].freqHz;
  const f1 = parsed.rows[4].atoms[1].freqHz;
  assert.ok(Math.abs(f0 - 271) <= 2, `Expected ~271 Hz, got ${f0}`);
  assert.ok(Math.abs(f1 - 937) <= 2, `Expected ~937 Hz, got ${f1}`);

  const y = decodeFs01(buf);
  let sxy = 0, sx2 = 0, sy2 = 0;
  for (let i = 0; i < N; i++) { sxy += x[i] * y[i]; sx2 += x[i] * x[i]; sy2 += y[i] * y[i]; }
  const corr = sxy / Math.sqrt(sx2 * sy2);
  assert.ok(corr > 0.98, `Expected roundtrip corr > 0.98, got ${corr.toFixed(4)}`);

  // Invalid headers must throw
  assert.throws(() => parseFs01Bytes(buf.subarray(0, 10)));
  const badMagic = new Uint8Array(buf);
  badMagic[0] = 0x4b; // 'K'
  assert.throws(() => parseFs01Bytes(badMagic));
});

test("V27 Akina FS01-TTS produces valid replayable 52 B/hop FS01 scores across all presets with zero clicks", () => {
  const sentences = [
    "きょうもいちにち、おつかれさま。もうちょっとだけ、ここにいて。",
    "それでね、すこしだけ、よるのかぜをかんじたの。",
    "あしたのあさは、あたたかいコーヒーをいれようね。",
  ];

  for (const presetId of Object.keys(AKINA_FS01_PRESETS)) {
    const res = synthAkinaFs01(sentences[0], { preset: presetId });
    assert.equal(res.sr, FS01_SR);
    assert.ok(res.fs01 instanceof Uint8Array);
    const parsed = parseFs01Bytes(res.fs01);
    assert.equal(res.samples.length, parsed.sampleCount);

    // Deterministic replay from FS01 bytes alone
    const replay = renderAkinaFs01(res.fs01, presetId);
    assert.equal(replay.samples.length, res.samples.length);
    for (let i = 0; i < replay.samples.length; i += 64) {
      assert.equal(replay.samples[i], res.samples[i]);
    }

    // Zero NaN, bounded peak, zero clicks, positive Low -> Air ERLE drop
    let maxAbs = 0;
    let maxDiff = 0;
    for (let i = 0; i < res.samples.length; i++) {
      const v = res.samples[i];
      assert.ok(Number.isFinite(v), `${presetId} produced non-finite sample`);
      const a = Math.abs(v);
      if (a > maxAbs) maxAbs = a;
      if (i > 0) {
        const d = Math.abs(v - res.samples[i - 1]);
        if (d > maxDiff) maxDiff = d;
      }
    }
    assert.ok(maxAbs > 0.1 && maxAbs <= 0.90, `${presetId} peak out of range: ${maxAbs}`);
    assert.ok(maxDiff < 0.25, `${presetId} click detected: maxDiff=${maxDiff}`);

    const erle = measurePredictabilityProfile(res.samples, res.sr);
    assert.ok(
      erle.lowDb > erle.airDb + 2.0,
      `${presetId} expected positive Low->Air ERLE drop > 2.0 dB, got ${(erle.lowDb - erle.airDb).toFixed(2)} dB`
    );
  }

  // Unseen sentences generalization check
  for (const text of sentences.slice(1)) {
    const res = synthAkinaFs01(text, { preset: "v27_fs01_akina" });
    let maxDiff = 0;
    for (let i = 1; i < res.samples.length; i++) {
      const d = Math.abs(res.samples[i] - res.samples[i - 1]);
      if (d > maxDiff) maxDiff = d;
    }
    assert.ok(maxDiff < 0.25, `Unseen sentence click detected: ${maxDiff}`);
  }
});
