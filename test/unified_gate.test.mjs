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

test("MIMI keeps the same energy event but distinguishes a moving resonance from a fixed tone", () => {
  for (const sr of [24000, 48000]) {
    const event = (slope) => {
      const x = new Float32Array(sr / 2);
      for (let i = 0; i < sr * 0.02; i++) {
        const t = i / sr;
        const envelope = Math.min(1, t / 0.003, (0.02 - t) / 0.003);
        x[sr / 4 + i] = 0.25 * envelope * Math.sin(2 * Math.PI * (3600 + 0.5 * slope * t) * t);
      }
      return evaluateUnifiedGate(x, sr);
    };
    const steady = event(0);
    const moving = event(120000);
    assert.ok(steady.raw.mimi.rules.SOLO.count && moving.raw.mimi.rules.SOLO.count);
    assert.ok(steady.failedIds.includes("MIMI_01"));
    assert.ok(!moving.failedIds.includes("MIMI_01"));
  }
});

// Additional offline controls for this regression (no recordings in git).
// kyutai/tts-voices 323332d33f997de8394f24a193e1a76df720e01a, original voice-donations/
// WAVs excluding enhanced files, Hub siblings in order, zero-based indices
// 3,11,32,38,41,43,46,54,67,80,84,100,101,114,117,120,121,127,154,165,168,172,178,183,188,208,217,224.
// First holdout, entries 1–10 per recursive rhasspy/dataset-voice-* tree (WAV/FLAC).
// After fixing the tone estimator use the next 10 per speaker as a new holdout.
// flemishguy 2576e9c8e5b6eec92e45010b5ede87c4f836f21e, kathleen c51cb971036a127359b43c621f26ca5081eab13e,
// kerstin f73127135cf80d6ef52aef6af58c49774f4fd625, nathalie 3b3e91f39d13e2e681d8937575efb9bd3b3d8f5c.
// Native rate, mono PCM16 (mean stereo). Controls use x scaled to peak 0.5. Compare
// LP(x) and LP(x + 0.03*h/std(h)), h = BP(default_rng(2027 + index).standard_normal(n)).
// SciPy Butterworth sosfiltfilt, LP(10,7800 Hz), BP(8,5500–8100 Hz). Use source indices
// above or 0–39 then 40–79 in listed order. Round *32767 to PCM16 and run npm run gate -- file.wav --json.
// On the second 40 (new recordings, same four speakers) neither raw nor LP alone vetoed.
// T26 was unavailable on 11 raw and all 40 LP. C5 was unavailable on 3 raw.
// All 40 LP+hiss copies vetoed specifically on T26. This is one injection level.
test("Unified Gate & T26/F94 catch isolated 5.5-8.5 kHz bandpass hiss shelf (shari-shari cutoff) while passing broadband air", () => {
  for (const sr of [24000, 48000]) exerciseShelf(sr);
});

function exerciseShelf(sr) {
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

  // The same missing upper band with and without a persistent noise shelf.
  // Both inputs contain broadband excitation below the cutoff.
  const limited = base.slice();
  for (let hz = 1000; hz < 7700; hz += 37) {
    const phase = rng() * 2 * Math.PI;
    for (let i = 0; i < n; i++) limited[i] += 0.0005 * Math.sin(2 * Math.PI * hz * i / sr + phase);
  }
  const noisy = limited.map((v, i) => v + 0.10 * shelfNoise[i]);
  const clean = evaluateUnifiedGate(limited, sr);
  const dirty = evaluateUnifiedGate(noisy, sr);
  const id = t26Shelf.id;
  assert.ok(clean.raw.mirror.invariants.hfShelfCliffDb >= 16.5);
  assert.ok(clean.raw.mirror.invariants.hfShelfPresenceDb >= -48.5);
  assert.ok(clean.raw.mirror.invariants.hfShelfLagR < 0.45);
  assert.ok(clean.passed);
  assert.ok(clean.observations.unobserved.includes(id));
  assert.match(formatUnifiedGateReport(clean), /\[N\/A\] YATA_EAR/);
  assert.ok(!dirty.passed && !dirty.observations.unobserved.includes(id));
  assert.ok(dirty.checks.flatMap(c => c.defects).includes(id));
  for (const g of [clean, dirty]) {
    const m = g.raw.mirror.mirrors.find(t => t.id === id);
    const f = g.raw.yata.falsifiers.find(t => t.id === f94Shelf.id);
    assert.equal(f.observed, m.observed);
    assert.equal(f.triggered, m.triggered);
  }
}

test("T26 distinguishes an unavailable band or duration from a measured result", () => {
  for (const [sr, ms] of [[16000, 1000], [48000, 500]]) {
    const x = Float32Array.from({ length: sr * ms / 1000 }, (_, i) => 0.1 * Math.sin(i));
    const g = evaluateUnifiedGate(x, sr);
    const t = g.raw.mirror.mirrors.find(m => m.id.startsWith("T26_"));
    assert.equal(t.observed, false);
    assert.equal(t.triggered, false);
    assert.ok(g.observations.unobserved.includes(t.id));
    assert.ok(t.evidence.includes(sr + "Hz"));
  }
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
