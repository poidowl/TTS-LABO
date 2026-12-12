import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateMimi01,
  synthHaruko,
  DEFAULT_PROTOCOL,
} from "../src/index.mjs";

test("MIMI 0.1 Pure-JS detector passes smooth signals and catches isolated >3 kHz 20ms glitch bursts", () => {
  const sr = 48000;
  const n = sr * 1; // 1.0 s
  const clean = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    clean[i] = 0.25 * Math.sin(2 * Math.PI * 300 * t) + 0.04 * Math.sin(2 * Math.PI * 3600 * t);
  }
  const repClean = evaluateMimi01(clean, sr);
  assert.equal(repClean.rules.SOLO.status, "PASS");
  assert.equal(repClean.rules.SOLO.count, 0);

  // Inject a 15ms high-frequency 6.5 kHz transient spike around t = 450 ms (+22 dB above flanking high band)
  const glitchy = Float32Array.from(clean);
  const s0 = Math.round(0.450 * sr);
  const s1 = Math.round(0.465 * sr);
  for (let i = s0; i < s1; i++) {
    glitchy[i] += 0.55 * Math.sin((2 * Math.PI * 6500 * i) / sr);
  }
  const repGlitch = evaluateMimi01(glitchy, sr, clean);
  assert.equal(repGlitch.rules.SOLO.status, "REVIEW");
  assert.equal(repGlitch.rules.SOLO.count, 1);
  assert.ok(repGlitch.rules.SOLO.events[0].peakMs >= 445 && repGlitch.rules.SOLO.events[0].peakMs <= 470);
  assert.ok(repGlitch.rules.SOLO.maxViolationDb > 3.0);

  assert.equal(repGlitch.rules.REF.status, "REVIEW");
  assert.equal(repGlitch.rules.REF.count, 1);
});

test("Haruko v1.1 clears MIMI 0.1 SOLO on L1 & L2 and exhibits genuine asynchronous organ dynamics & Open-/a/ bloom", () => {
  const asyncOn = synthHaruko("あおい、うみへいこう。", { preset: "haruko", articulatorAsync: 1.0, openABloom: 0.65, seed: 2026 });
  const asyncOff = synthHaruko("あおい、うみへいこう。", { preset: "haruko", articulatorAsync: 0.0, openABloom: 0.0, seed: 2026 });

  assert.equal(asyncOn.samples.length, asyncOff.samples.length);
  let diffEnergy = 0;
  for (let i = 0; i < asyncOn.samples.length; i++) {
    const d = asyncOn.samples[i] - asyncOff.samples[i];
    diffEnergy += d * d;
  }
  const rmsDiff = Math.sqrt(diffEnergy / asyncOn.samples.length);
  assert.ok(rmsDiff > 0.02, `Expected audible trajectory difference from async articulators & open-/a/ bloom, got ${rmsDiff}`);

  const l1Haruko = synthHaruko(DEFAULT_PROTOCOL.L1, { preset: "haruko", seed: 2026 });
  const l2Haruko = synthHaruko(DEFAULT_PROTOCOL.L2, { preset: "haruko", seed: 2026 });
  const l1Koharu = synthHaruko(DEFAULT_PROTOCOL.L1, { preset: "koharu", seed: 2026 });

  assert.equal(evaluateMimi01(l1Haruko.samples, l1Haruko.sr).rules.SOLO.status, "PASS");
  assert.equal(evaluateMimi01(l2Haruko.samples, l2Haruko.sr).rules.SOLO.status, "PASS");
  assert.equal(evaluateMimi01(l1Koharu.samples, l1Koharu.sr).rules.SOLO.status, "PASS");
});
