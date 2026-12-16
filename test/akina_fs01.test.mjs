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
import { measureAirCaress1D } from "../src/air_caress.mjs";
import { measurePredictabilityProfile } from "../concepts/noise/anti_artifact.mjs";
import { evaluateMimi01 } from "../src/mimi_audit.mjs";

test("FS01 pure-JS codec matches Astra FS01 binary layout and roundtrips two independent tones", () => {
  for (const n of [1, 479, 480, 481, 960, 961]) {
    const buf = encodeFs01(new Float32Array(n));
    assert.equal(buf.length, FS01_HEADER_BYTES + FS01_ROW_BYTES * Math.ceil(n / FS01_HOP));
    const y = decodeFs01(buf);
    assert.equal(y.length, n);
    for (let i = 0; i < n; i++) assert.equal(y[i], 0);
  }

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

  assert.throws(() => parseFs01Bytes(buf.subarray(0, 10)));
  const badMagic = new Uint8Array(buf);
  badMagic[0] = 0x4b;
  assert.throws(() => parseFs01Bytes(badMagic));
});

test("V27.2 Akina FS01-TTS passes MIMI-0.1, AirCaress, ERLE waterfall, and deterministic replay", () => {
  const text = "きょうもいちにち、おつかれさま。もうちょっとだけ、ここにいて。";

  for (const presetId of Object.keys(AKINA_FS01_PRESETS)) {
    const res = synthAkinaFs01(text, { preset: presetId });
    assert.equal(res.sr, FS01_SR);
    assert.ok(res.fs01 instanceof Uint8Array);
    const parsed = parseFs01Bytes(res.fs01);
    assert.equal(res.samples.length, parsed.sampleCount);

    // Deterministic replay from standalone 52 B/hop FS01 bytes
    const replay = renderAkinaFs01(res.fs01, presetId);
    assert.equal(replay.samples.length, res.samples.length);
    for (let i = 0; i < replay.samples.length; i += 64) {
      assert.equal(replay.samples[i], res.samples[i]);
    }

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
    assert.ok(maxDiff < 0.20, `${presetId} click detected: maxDiff=${maxDiff}`);

    const caress = measureAirCaress1D(res.samples, res.sr);
    assert.ok(caress.caressScorePct >= 75, `${presetId} AirCaress too low: ${caress.caressScorePct}`);
    assert.equal(caress.electricClickFlag, false, `${presetId} electricClickFlag must be false`);

    const erle = measurePredictabilityProfile(res.samples, res.sr);
    assert.ok(erle.lowDb >= 15.0, `${presetId} expected erleLow >= 15 dB, got ${erle.lowDb.toFixed(1)}`);
    assert.ok(
      erle.lowDb - erle.airDb >= 10.0,
      `${presetId} expected Low->Air ERLE drop >= 10 dB, got ${(erle.lowDb - erle.airDb).toFixed(1)}`
    );

    if (presetId !== "v27_2_fs01_pure10") {
      const mimi = evaluateMimi01(res.samples, res.sr);
      assert.equal(mimi.rules.SOLO.status, "PASS", `${presetId} failed MIMI-0.1 SOLO: ${JSON.stringify(mimi.rules.SOLO)}`);
    }
  }
});
