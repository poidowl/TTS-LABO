import test from "node:test";
import assert from "node:assert/strict";
import {
  synthHaruko,
  evaluateUnifiedGate,
  formatUnifiedGateReport,
} from "../src/index.mjs";

test("Unified Gate retains eight checks and separates profile observations from physical vetoes", () => {
  const r = synthHaruko("あした、すきなけしきをみにいこう。", { preset: "haruko", seed: 2026 });
  const rep = evaluateUnifiedGate(r.samples, r.sr);

  assert.equal(rep.totalChecks, 8);
  assert.equal(rep.checks.length, 8);
  assert.equal(rep.passed, true);
  assert.deepEqual(rep.observations.diagnostics.map(c => c.id), rep.checks.map(c => c.id));
  assert.ok(rep.observations.diagnostics.some(c => !c.pass));
  assert.equal(rep.verdict, rep.passed ? "PASS_ALL_GATES" : "REJECT");

  // Strict AND invariant: if any check fails, verdict MUST be REJECT
  const anyFail = rep.checks.some((c) => !c.pass);
  assert.equal(rep.passed, !anyFail);

  // Injecting a harsh 20ms high-frequency burst MUST trigger MIMI_01 FAIL and REJECT
  const bad = new Float32Array(r.samples);
  const start = Math.floor(r.sr * 0.4);
  for (let i = 0; i < Math.floor(r.sr * 0.02); i++) {
    bad[start + i] += 0.6 * Math.sin(2 * Math.PI * 5500 * (i / r.sr));
  }
  const badRep = evaluateUnifiedGate(bad, r.sr);
  assert.equal(badRep.passed, false);
  assert.equal(badRep.verdict, "REJECT");
  assert.ok(badRep.failedIds.includes("MIMI_01"), `Expected MIMI_01 failure, got ${badRep.failedIds.join(",")}`);

  const text = formatUnifiedGateReport(badRep, "glitch_sample");
  assert.ok(text.includes("[Unified Gate] glitch_sample -> REJECT"));
  assert.ok(text.includes("[FAIL] MIMI_01"));
});

test("Unified Gate & T26/F94 catch isolated 5.5-8.5 kHz bandpass hiss shelf (shari-shari cutoff) while passing broadband air", () => {
  const sr = 48000;
  const dur = 1.2;
  const n = Math.round(sr * dur);
  let seed = 9401;
  const rng = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const bp4 = (src, fc, bw) => {
    const g = Math.tan((Math.PI * fc) / sr);
    const k = Math.max(0.08, bw / fc);
    const a1 = 1 / (1 + g * (g + k));
    const a2 = g * a1;
    const a3 = g * a2;
    const out = new Float32Array(src.length);
    let ic1 = 0, ic2 = 0, ic3 = 0, ic4 = 0;
    for (let i = 0; i < src.length; i++) {
      const v3a = src[i] - ic2, v1a = a1 * ic1 + a2 * v3a, v2a = ic2 + a2 * ic1 + a3 * v3a;
      ic1 = 2 * v1a - ic1; ic2 = 2 * v2a - ic2;
      const y1 = k * v1a;
      const v3b = y1 - ic4, v1b = a1 * ic3 + a2 * v3b, v2b = ic4 + a2 * ic3 + a3 * v3b;
      ic3 = 2 * v1b - ic3; ic4 = 2 * v2b - ic4;
      out[i] = k * v1b;
    }
    return out;
  };

  const base = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const env = Math.min(1, t / 0.08) * Math.min(1, (dur - t) / 0.16);
    ph += (2 * Math.PI * (270 + 18 * Math.sin(2 * Math.PI * 2.2 * t))) / sr;
    base[i] = 0.25 * env * (Math.sin(ph) + 0.45 * Math.sin(2 * ph) + 0.18 * Math.sin(3 * ph));
  }
  const white = Float32Array.from({ length: n }, () => rng() * 2 - 1);
  const shelfNoise = bp4(white, 6700, 1800);
  const broadAir = bp4(white, 8500, 7500);

  const withShelf = new Float32Array(n);
  const withAir = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const env = Math.min(1, (i / sr) / 0.08) * Math.min(1, (dur - i / sr) / 0.16);
    withShelf[i] = base[i] + 0.035 * env * shelfNoise[i];
    withAir[i] = base[i] + 0.025 * env * broadAir[i];
  }

  const shelfGate = evaluateUnifiedGate(withShelf, sr);
  const airGate = evaluateUnifiedGate(withAir, sr);
  const t26Shelf = shelfGate.raw.mirror.mirrors.find((m) => m.id === "T26_BANDPASS_HISS_SHELF");
  const t26Air = airGate.raw.mirror.mirrors.find((m) => m.id === "T26_BANDPASS_HISS_SHELF");
  const f94Shelf = shelfGate.raw.yata.falsifiers.find((f) => f.id === "F94_BANDPASS_HISS_SHELF");

  assert.equal(t26Shelf.triggered, true, t26Shelf.evidence);
  assert.equal(f94Shelf.triggered, true, f94Shelf.evidence);
  assert.equal(shelfGate.verdict, "REJECT");
  assert.ok(shelfGate.failedIds.includes("YATA_EAR_F79_F93"), `Expected YATA_EAR fail, got ${shelfGate.failedIds.join(",")}`);
  assert.equal(t26Air.triggered, false, t26Air.evidence);
  assert.equal(airGate.passed, true, airGate.failedIds.join(","));
  assert.equal(airGate.raw.caress.electricClickFlag, false);
});


test("Unified Gate identifies the injected fault, including a cut hidden at a zero crossing", () => {
  const sr = 48000;
  const clean = Float32Array.from({ length: sr }, (_, i) => {
    const t = i / sr;
    return 0.24 * Math.sin(2 * Math.PI * (205 * t + 4 * Math.sin(12 * t))) *
      Math.min(i / 3900, 1, (sr - i) / 5100);
  });
  assert.ok(evaluateUnifiedGate(clean, sr).passed);
  const reject = (x, reason) => {
    const g = evaluateUnifiedGate(x, sr);
    assert.equal(g.verdict, "REJECT", reason);
    const found = g.checks.flatMap(c => c.defects);
    assert.ok(found.includes(reason), reason + " missing in " + found);
  };

  const click = clean.slice();
  click[4005] += 0.46;
  reject(click, "isolated step or impulse");
  const train = clean.slice();
  for (let i = 0; i < sr; i += 168) train[i] += 0.3;
  reject(train, "isolated step or impulse");
  reject(clean.map(v => Math.max(-0.15, Math.min(0.15, v))), "C6_CLIP_OR_JUMP_GLITCH");
  reject(clean.slice().fill(0, 16000, 30600), "T10_DEAD_DIGITAL_PAUSE");
  // A 350 ms dropout must remain visible inside an otherwise airy pause.
  const quiet = clean.slice();
  for (let i = 11000; i < 37000; i++) quiet[i] *= 0.01;
  assert.equal(evaluateUnifiedGate(quiet, sr).raw.mirror.invariants.deadPauseCount, 0);
  const nearSilence = quiet.slice().fill(1 / 32768, 15600, 32400);
  assert.equal(evaluateUnifiedGate(nearSilence, sr).raw.mirror.invariants.deadPauseCount, 0);
  reject(quiet.fill(0, 15600, 32400), "T10_DEAD_DIGITAL_PAUSE");
  const crossing = clean.findIndex((v, i) => i > sr / 2 && v >= 0 && clean[i - 1] < 0);
  assert.ok(crossing > 0);
  reject(clean.slice().fill(0, crossing), "C5_LOCAL_ABRUPT_TAIL");
  reject(clean.map((_, i) => 0.3 * Math.sin(2 * Math.PI * 300 * i / sr)), "C2_RIGID_ZERO_DRIFT");
  reject(new Float32Array(sr), "No signal");
  assert.throws(() => evaluateUnifiedGate([], sr), RangeError);
  assert.throws(() => evaluateUnifiedGate([NaN], sr), RangeError);
});
