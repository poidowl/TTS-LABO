import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { encodeFs01, parseFs01Bytes, FS01_SR } from "../neon/fs01/fs01_codec.mjs";
import {
  REAL_DSP_SR,
  REAL_DSP_AKINA_PRESETS,
  decodeFs01Sparkless,
  renderRealDspFs01,
  synthRealDspAkina,
} from "../neon/real_dsp/akina_real_dsp.mjs";
import { measureAirCaress1D } from "../src/air_caress.mjs";
import { measurePredictabilityProfile } from "../concepts/noise/anti_artifact.mjs";
import { evaluateMimi01 } from "../src/mimi_audit.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASTRA_PINNED_FS01_CODEC_SHA256 =
  "90e065ed332eee23655265ba74d3e135f5cc7e153833de1e6dace591d559a0a5";

test("neon/fs01/fs01_codec.mjs SHA256 remains bit-identical to Astra 124bfba0 pin", () => {
  const codecPath = path.resolve(__dirname, "../neon/fs01/fs01_codec.mjs");
  const digest = crypto.createHash("sha256").update(fs.readFileSync(codecPath)).digest("hex");
  assert.equal(
    digest,
    ASTRA_PINNED_FS01_CODEC_SHA256,
    "fs01_codec.mjs must stay untouched to preserve Astra timing.py SHA256 pin",
  );
});

test("decodeFs01Sparkless preserves two-tone fidelity and deterministic replay on standard FS01 bytes", () => {
  const N = 4800;
  const x = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / FS01_SR;
    x[i] = 0.4 * Math.sin(2 * Math.PI * 192 * t) + 0.2 * Math.cos(2 * Math.PI * 937 * t);
  }
  const score = encodeFs01(x, { perceptualWeight: true });
  const y1 = decodeFs01Sparkless(score, { residualScale: 0.85, glottalDepth: 0.50 });
  const y2 = decodeFs01Sparkless(score, { residualScale: 0.85, glottalDepth: 0.50 });
  assert.equal(y1.length, N);
  let sxy = 0, sx2 = 0, sy2 = 0;
  for (let i = 0; i < N; i++) {
    assert.equal(y1[i], y2[i]);
    assert.ok(Number.isFinite(y1[i]));
    sxy += x[i] * y1[i];
    sx2 += x[i] * x[i];
    sy2 += y1[i] * y1[i];
  }
  const corr = sxy / Math.sqrt(sx2 * sy2);
  assert.ok(corr > 0.98, `Expected sparkless decode corr > 0.98, got ${corr.toFixed(4)}`);
});

test("V29 Real DSP presets pass MIMI-0.1, zero-click, ERLE waterfall, and standalone FS01 replay", () => {
  const text = "きょうもいちにち、おつかれさま。もうちょっとだけ、ここにいて。";

  for (const presetId of Object.keys(REAL_DSP_AKINA_PRESETS)) {
    const res = synthRealDspAkina(text, { preset: presetId });
    assert.equal(res.sr, REAL_DSP_SR);
    assert.ok(res.fs01 instanceof Uint8Array);
    const parsed = parseFs01Bytes(res.fs01);
    assert.equal(res.samples.length, parsed.sampleCount);

    // Deterministic replay from standalone 52 B/hop FS01 bytes when useFs01 is true
    if (REAL_DSP_AKINA_PRESETS[presetId].useFs01) {
      const replay = renderRealDspFs01(res.fs01, presetId);
      assert.equal(replay.samples.length, res.samples.length);
      for (let i = 0; i < replay.samples.length; i += 64) {
        assert.equal(replay.samples[i], res.samples[i]);
      }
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
    assert.ok(maxDiff < 0.18, `${presetId} click detected: maxDiff=${maxDiff}`);

    const caress = measureAirCaress1D(res.samples, res.sr);
    assert.equal(caress.electricClickFlag, false, `${presetId} electricClickFlag must be false`);
    assert.ok(caress.caressScorePct >= 65, `${presetId} AirCaress too low: ${caress.caressScorePct}`);

    const erle = measurePredictabilityProfile(res.samples, res.sr);
    assert.ok(erle.lowDb >= 13.0, `${presetId} expected erleLow >= 13.0 dB, got ${erle.lowDb.toFixed(1)}`);
    assert.ok(
      erle.lowDb - erle.airDb >= 8.5,
      `${presetId} expected Low->Air ERLE drop >= 8.5 dB, got ${(erle.lowDb - erle.airDb).toFixed(1)}`,
    );

    const mimi = evaluateMimi01(res.samples, res.sr);
    assert.equal(
      mimi.rules.SOLO.status,
      "PASS",
      `${presetId} failed MIMI-0.1 SOLO: ${JSON.stringify(mimi.rules.SOLO)}`,
    );
  }
});

test("V29 Real DSP anti-Goodhart stress test: difficult, unseen, sibilant, and plosive phrases stay click-free and MIMI-PASS", () => {
  const stressTexts = [
    "それでね、すこしだけ、よるのかぜをかんじたの。",
    "あしたのあさは、あたたかいコーヒーをいれようね。",
    "さしすせそ、たちつてと、ぱぴぷぺぽ、ありがとう。",
  ];

  for (const text of stressTexts) {
    const res = synthRealDspAkina(text, { preset: "v29_real_dsp_fs01" });
    let maxDiff = 0;
    for (let i = 1; i < res.samples.length; i++) {
      const d = Math.abs(res.samples[i] - res.samples[i - 1]);
      if (d > maxDiff) maxDiff = d;
    }
    assert.ok(maxDiff < 0.18, `Stress click on "${text}": maxDiff=${maxDiff}`);
    const caress = measureAirCaress1D(res.samples, res.sr);
    assert.equal(caress.electricClickFlag, false, `Stress electricClickFlag on "${text}"`);
    const mimi = evaluateMimi01(res.samples, res.sr);
    assert.equal(
      mimi.rules.SOLO.status,
      "PASS",
      `Stress MIMI fail on "${text}": ${JSON.stringify(mimi.rules.SOLO)}`,
    );
  }
});
