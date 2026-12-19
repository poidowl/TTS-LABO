#!/usr/bin/env node
/**
 * concepts/helium/test_helium_voice.mjs
 *
 * Automated Glassbox unit & invariant tests for glassbox_fs01_tts.mjs and pinned fs01_codec.mjs.
 * Runs under Node's built-in test runner (`node --test concepts/helium/test_helium_voice.mjs`).
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";

import { resolveHeliumFs01, synthHeliumFs01, renderHeliumFs01 } from "./glassbox_fs01_tts.mjs";
import { FS01_SR, parseFs01Bytes, decodeFs01 } from "./fs01_codec.mjs";
import { decodeFs01 as decodeFs01Live } from "../live/fs01_d_metric.mjs";
import { evaluateMimi01 } from "../../src/mimi_audit.mjs";
import { measureAirCaress1D } from "../../src/air_caress.mjs";
import { detectYopparai } from "../../neon/solo02_kawaii/yopparai_detector.mjs";

const EXPECTED_CODEC_SHA = "90e065ed332eee23655265ba74d3e135f5cc7e153833de1e6dace591d559a0a5";

test("fs01_codec.mjs matches Astra pinned SHA-256 bit-for-bit", () => {
  const bytes = fs.readFileSync(new URL("./fs01_codec.mjs", import.meta.url));
  const sha = createHash("sha256").update(bytes).digest("hex");
  assert.equal(sha, EXPECTED_CODEC_SHA);
});

test("strict causality: mutating text >= k+2 gives 0 payload byte diff and 0 PCM sample diff", () => {
  const prefix = "あしたのあさは、";
  const a = resolveHeliumFs01(prefix + "あたたかいおちゃをいれようね。", { preset: "helium_airy", seed: 108 });
  const b = resolveHeliumFs01(prefix + "ざざざざざぱぴぷぺぽぐぐぐぐ。", { preset: "helium_airy", seed: 108 });
  const pref = resolveHeliumFs01(prefix, { preset: "helium_airy", seed: 108 });
  const pauseIdx = pref.rowMeta.findIndex((m, idx) => idx > 10 && m.isPause);
  const safeRows = Math.max(10, pauseIdx - 15);

  // Header bytes 8..15 hold total utterance length; payload bytes 16.. must be bit-identical
  for (let i = 16; i < 16 + safeRows * 52; i++) {
    assert.equal(a.fs01[i], b.fs01[i], `Payload byte mismatch at offset ${i}`);
  }
  const pcmA = renderHeliumFs01(a.fs01, { seed: 108 }).samples;
  const pcmB = renderHeliumFs01(b.fs01, { seed: 108 }).samples;
  const safeSamples = (safeRows - 2) * 480;
  for (let i = 0; i < safeSamples; i++) {
    assert.equal(pcmA[i], pcmB[i], `PCM mismatch at sample ${i}`);
  }
});

test("52 B/hop FS01 cross-decoder interoperability (Sparkless, std codec, LIVE decoder)", () => {
  const { fs01, samples, rowCount } = synthHeliumFs01("きょうもいちにち、おつかれさま。", { preset: "helium_airy" });
  assert.equal(fs01.byteLength, 16 + rowCount * 52);
  const parsed = parseFs01Bytes(fs01);
  assert.equal(parsed.rowCount, rowCount);

  const stdPcm = decodeFs01(fs01, { residualScale: 1.0, seed: 108 });
  const livePcm = decodeFs01Live(fs01, { residualScale: 1.0, seed: 108 });
  assert.equal(stdPcm.length, samples.length);
  assert.equal(livePcm.length, samples.length);
  assert.ok(samples.every(Number.isFinite));
  assert.ok(stdPcm.every(Number.isFinite));
  assert.ok(livePcm.every(Number.isFinite));
});

test("dev & held-out sentences pass MIMI-0.1=0, zero vacuum/click flags, no clipping, no chipmunk trap", () => {
  const lines = [
    "きょうもいちにち、おつかれさま。",
    "もうちょっとだけ、ここにいて。",
    "それでね、ゆっくりはなしてみよう。",
    "あしたのあさは、あたたかいおちゃをいれようね。",
    "まどのそとで、あめがおとをたててふっているよ。",
  ];
  for (const line of lines) {
    const out = synthHeliumFs01(line, { preset: "helium_airy" });
    assert.equal(out.listening, "unrated");
    let peak = 0;
    for (let i = 0; i < out.samples.length; i++) peak = Math.max(peak, Math.abs(out.samples[i]));
    assert.ok(peak > 0.15 && peak < 0.85, `Peak out of range (${peak}) for ${line}`);

    const mimi = evaluateMimi01(out.samples, FS01_SR);
    assert.equal(mimi.rules.SOLO.count, 0, `MIMI spike on ${line}`);

    const caress = measureAirCaress1D(out.samples, FS01_SR);
    assert.equal(caress.vacuumPauseFlag, false, `Vacuum pause flag on ${line}`);
    assert.equal(caress.electricClickFlag, false, `Electric click flag on ${line}`);

    const yop = detectYopparai(out.samples, FS01_SR);
    assert.equal(yop.trapFlag, false, `Yopparai trap on ${line}`);
  }
});

test("ablation sanity: HANDOFF_ASTRA flaw flags genuinely degrade structural axes", () => {
  const line = "きょうもいちにち、おつかれさま。";
  const clean = resolveHeliumFs01(line, { preset: "helium_airy" });
  const flawed = resolveHeliumFs01(line, {
    preset: "helium_airy",
    lorentzSmear: true,
    staticUpperRes: true,
    vacuumGaps: true,
    lowBandSpill: true,
  });
  const lowBandPow = (res) => {
    let sum = 0;
    let n = 0;
    for (let i = 0; i < res.rowCount; i++) {
      if (!res.rowMeta[i].voiced) continue;
      const r = res.rows[i].resLevels;
      sum += r[0] * r[0] + r[1] * r[1] + r[2] * r[2] + r[3] * r[3];
      n++;
    }
    return sum / Math.max(1, n);
  };
  assert.ok(lowBandPow(clean) * 100 < lowBandPow(flawed), "Clean low-band residual must be far quieter than flawed lowBandSpill");
});
