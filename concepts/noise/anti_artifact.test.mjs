import test from "node:test";
import assert from "node:assert/strict";
import { synthSolo02 } from "../../src/engines/solo02.mjs";
import { bake, playImagination } from "../astra/summit-bake/bake.mjs";
import { measureAirCaress1D } from "../../src/air_caress.mjs";
import {
  measurePredictabilityProfile,
  separateRoboticLock,
  applyAdaptiveAntiRobot,
  applyAntiresonanceNotch,
  sculptVoiceWithAnc,
} from "./anti_artifact.mjs";

function makeSine(sr, hz, durSec = 0.6) {
  const n = Math.round(sr * durSec);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = 0.4 * Math.sin((2 * Math.PI * hz * i) / sr);
  return out;
}

function makeWhiteNoise(sr, durSec = 0.6) {
  const n = Math.round(sr * durSec);
  const out = new Float32Array(n);
  let rng = 0x12345678 >>> 0;
  for (let i = 0; i < n; i++) {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    out[i] = ((rng / 4294967296) * 2 - 1) * 0.25;
  }
  return out;
}

function rmsSlice(x, startFrac = 0.25, endFrac = 0.9) {
  const a = Math.floor(x.length * startFrac);
  const b = Math.floor(x.length * endFrac);
  let sq = 0;
  for (let i = a; i < b; i++) sq += x[i] * x[i];
  return Math.sqrt(sq / Math.max(1, b - a));
}

test("NLMS ANC mirror distinguishes stationary periodic sine (high ERLE) from white breath noise (low ERLE)", () => {
  const sr = 48000;
  const sine = makeSine(sr, 220, 0.8);
  const noise = makeWhiteNoise(sr, 0.8);
  const pSine = measurePredictabilityProfile(sine, sr);
  const pNoise = measurePredictabilityProfile(noise, sr);
  assert.ok(pSine.lowDb > 12, `expected pure 220 Hz sine Low ERLE > 12 dB, got ${pSine.lowDb.toFixed(2)}`);
  assert.ok(pNoise.fullDb < 1.5, `expected white noise ERLE < 1.5 dB, got ${pNoise.fullDb.toFixed(2)}`);
});

test("separateRoboticLock cancels predictable upper-band tone via anti-phase while preserving white breath noise", () => {
  const sr = 48000;
  const tone = makeSine(sr, 2400, 0.8);
  const noise = makeWhiteNoise(sr, 0.8);

  const toneSep = separateRoboticLock(tone, sr, { midCancel: 0, coreCancel: 0.95, airCancel: 0.95, matchRms: false });
  const noiseSep = separateRoboticLock(noise, sr, { midCancel: 0, coreCancel: 0.95, airCancel: 0.95, matchRms: false });

  const toneDropDb = 20 * Math.log10(rmsSlice(tone) / Math.max(1e-9, rmsSlice(toneSep.sculpted)));
  const noiseDropDb = 20 * Math.log10(rmsSlice(noise) / Math.max(1e-9, rmsSlice(noiseSep.sculpted)));

  assert.ok(toneDropDb > 12, `expected >12 dB anti-phase cancellation of steady 2.4 kHz tone, got ${toneDropDb.toFixed(2)} dB`);
  assert.ok(noiseDropDb < 2.0, `expected unpredictable noise preserved (<2.0 dB drop), got ${noiseDropDb.toFixed(2)} dB`);
});

test("applyAntiresonanceNotch carves target mid-band frequency via phase interference while leaving Low untouched", () => {
  const sr = 48000;
  const midTone = makeSine(sr, 900, 0.5);
  const lowTone = makeSine(sr, 220, 0.5);

  const midOut = applyAntiresonanceNotch(midTone, sr, { notchHz: 900, depth: 0.70, matchRms: false });
  const lowOut = applyAntiresonanceNotch(lowTone, sr, { notchHz: 900, depth: 0.70, matchRms: false });

  const midDropDb = 20 * Math.log10(rmsSlice(midTone) / Math.max(1e-9, rmsSlice(midOut)));
  const lowDropDb = Math.abs(20 * Math.log10(rmsSlice(lowTone) / Math.max(1e-9, rmsSlice(lowOut))));

  assert.ok(midDropDb > 5.0, `expected >5 dB destructive notch at 900 Hz, got ${midDropDb.toFixed(2)} dB`);
  assert.ok(lowDropDb < 0.3, `expected 220 Hz fundamental untouched (<0.3 dB), got ${lowDropDb.toFixed(2)} dB`);
});

test("sculptVoiceWithAnc reduces upper-band robotic lock on akina_mc while keeping click-free high AirCaress", () => {
  const src = synthSolo02("あんまりこう、じょせいとしたり、ははおやとしたりしては、もくひょうにはしたくないんです。", { rate: 0.88 }).koe;
  const baked = bake(src, "akina_mc");
  const base = playImagination(baked);

  const sculpted = sculptVoiceWithAnc(base.samples, base.sr);
  assert.equal(sculpted.length, base.samples.length);
  assert.ok(sculpted.every(Number.isFinite));

  // Deterministic replay
  const sculpted2 = sculptVoiceWithAnc(base.samples, base.sr);
  assert.deepEqual(sculpted, sculpted2);

  const pBase = measurePredictabilityProfile(base.samples, base.sr);
  const pAnc = measurePredictabilityProfile(sculpted, base.sr);
  assert.ok(pAnc.airDb < pBase.airDb - 0.5, `expected Air ERLE drop > 0.5 dB: base=${pBase.airDb.toFixed(2)}, anc=${pAnc.airDb.toFixed(2)}`);
  assert.ok(pAnc.lowToAirDropDb > pBase.lowToAirDropDb + 0.5, `expected stronger human-like Low-to-Air gradient: base=${pBase.lowToAirDropDb.toFixed(2)}, anc=${pAnc.lowToAirDropDb.toFixed(2)}`);

  const ac = measureAirCaress1D(sculpted, base.sr);
  assert.equal(ac.electricClickFlag, false);
  assert.ok(ac.caressScorePct >= 88, `expected clean AirCaress >= 88%, got ${ac.caressScorePct.toFixed(1)}%`);

  // Also ensure applyAdaptiveAntiRobot runs cleanly standalone
  const antiOnly = applyAdaptiveAntiRobot(base.samples, base.sr);
  assert.equal(antiOnly.length, base.samples.length);
  assert.ok(antiOnly.every(Number.isFinite));
});
