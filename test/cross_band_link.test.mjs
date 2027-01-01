import test from "node:test";
import assert from "node:assert/strict";
import {
  measureCrossBandLink1D,
  splitCrossBandLr4,
  synthHaruko,
  DEFAULT_PROTOCOL,
} from "../src/index.mjs";

test("Cross-Band Link 1D meter passes coherent Haruko/Koharu speech and catches 60ms opposing high-band desync (Link 01)", () => {
  const h = synthHaruko(DEFAULT_PROTOCOL.L1, { preset: "haruko", seed: 2026 });
  const k = synthHaruko(DEFAULT_PROTOCOL.L1, { preset: "koharu", seed: 2026 });

  const repH = measureCrossBandLink1D(h.samples, h.sr);
  const repK = measureCrossBandLink1D(k.samples, k.sr);

  assert.equal(repH.status, "COHERENT", `Expected Haruko L1 COHERENT, got ${repH.diffCosine}`);
  assert.equal(repK.status, "COHERENT", `Expected Koharu L1 COHERENT, got ${repK.diffCosine}`);
  assert.ok(repH.diffCosine > 0.45, `Expected strong cross-band comodulation (>0.45), got ${repH.diffCosine}`);

  // The high band can lag or lead the low band.
  const { lo, hi } = splitCrossBandLr4(h.samples, h.sr);
  const shift = Math.round(0.060 * h.sr);
  for (const offset of [-shift, shift]) {
    const desynced = lo.map((v, i) => v + (hi[i + offset] ?? 0));
    const repBad = measureCrossBandLink1D(desynced, h.sr);
    assert.ok(
      repBad.diffCosine < repH.diffCosine - 0.25,
      `Expected >0.25 cosine drop under ±60ms high-band desync (${repH.diffCosine} -> ${repBad.diffCosine})`
    );
    assert.equal(repBad.status, "DESYNC_SUSPECT");
  }
});

test("Link counts only adjacent voiced pairs and retains opposing envelope motion", () => {
  const sr = 48000;
  let seed = 241;
  const noise = Float32Array.from({ length: sr }, () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296 - 0.5;
  });
  const { lo, hi } = splitCrossBandLr4(noise, sr);
  const voice = (sign) => Float32Array.from({ length: sr }, (_, i) => {
    const phase = 2 * Math.PI * i / sr;
    const env = 0.5 * Math.sin(5 * phase);
    return 0.3 * (1 + env) * Math.sin(200 * phase) +
      0.04 * (1 + sign * env) * Math.sin(4000 * phase);
  });
  const clean = voice(1);
  const opposite = voice(-1);
  const mixed = clean.slice();
  mixed.set(hi.subarray(0, sr / 5), 2 * sr / 5);

  for (const x of [lo, hi]) {
    assert.equal(measureCrossBandLink1D(x, sr).status, "INSUFFICIENT_VOICING");
  }
  const a = measureCrossBandLink1D(clean, sr);
  const b = measureCrossBandLink1D(mixed, sr);
  const c = measureCrossBandLink1D(opposite, sr);
  assert.equal(a.status, "COHERENT");
  assert.equal(b.status, "COHERENT");
  // 20 unvoiced frames exclude 19 internal pairs and both boundary pairs.
  assert.equal(b.activeFrames, a.activeFrames - 21);
  assert.equal(c.activeFrames, a.activeFrames);
  assert.ok(c.diffCosine < 0);
  assert.equal(c.status, "DESYNC_SUSPECT");
});
