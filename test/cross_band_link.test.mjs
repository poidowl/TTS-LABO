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

  // Apply an artificial 60 ms high-band (>3 kHz) lag (Astra Link 01 opposing band warp)
  const { lo, hi } = splitCrossBandLr4(h.samples, h.sr, 3000.0);
  const shiftSamples = Math.round(0.060 * h.sr);
  const desynced = new Float32Array(h.samples.length);
  for (let i = 0; i < h.samples.length; i++) {
    const hiDelayed = i >= shiftSamples ? hi[i - shiftSamples] : 0.0;
    desynced[i] = lo[i] + hiDelayed;
  }

  const repBad = measureCrossBandLink1D(desynced, h.sr);
  assert.ok(
    repBad.diffCosine < repH.diffCosine - 0.25,
    `Expected >0.25 cosine drop under 60ms high-band desync (${repH.diffCosine} -> ${repBad.diffCosine})`
  );
  assert.equal(repBad.status, "DESYNC_SUSPECT");
});
