import test from "node:test";
import assert from "node:assert/strict";
import {
  extractWavToKoe3,
  encodeKoe3Binary,
  decodeKoe3Binary,
  renderKoe3ToWav,
  swapKoe3Layers,
  transplantKoe3Persona,
} from "../src/koe3_persona.mjs";
import { synthHaruko } from "../src/engines/haruko.mjs";
import { synthBioReference } from "../src/bio_ref.mjs";

test("1. WAV -> KOE3 v1.1 Binary (PATL + VPHS + GCYC + EVNT) -> WAV roundtrip fidelity", () => {
  const src = synthHaruko("こんにちは、あたらしいこえのせっけいです。", { preset: "haruko" });
  const sr = src.sampleRate || 48000;
  const pcm = src.samples;

  const koe3 = extractWavToKoe3(pcm, sr);
  assert.ok(koe3.cycles.length > 40, "expected pitch-synchronous GCYC cycles");
  assert.equal(koe3.vphs.length, 6, "expected 6 vowel rows in VPHS tensor");
  assert.equal(koe3.vphs[0].length, 5, "expected 5 progression phase bins in VPHS tensor");

  const bin = encodeKoe3Binary(koe3);
  const decoded = decodeKoe3Binary(bin);
  assert.equal(decoded.cycles.length, koe3.cycles.length);
  assert.equal(decoded.vphs.length, 6);

  const curves = a => Object.values(a.attackDecayProfiles).flatMap(group =>
    Object.values(group).flatMap(values => Array.from(values, Math.fround)));
  assert.deepEqual(curves(decoded.atlas), curves(koe3.atlas));
  const broken = bin.slice();
  new DataView(broken.buffer).setUint32(36, 1024, true);
  assert.throws(() => decodeKoe3Binary(broken), /Incomplete PATL/);

  const recon = renderKoe3ToWav(decoded);
  assert.equal(recon.length, pcm.length);

  let sqOrig = 0.0, sqRec = 0.0;
  for (let i = 0; i < pcm.length; i++) {
    assert.ok(Number.isFinite(recon[i]), "reconstructed sample must be finite");
    sqOrig += pcm[i] * pcm[i];
    sqRec += recon[i] * recon[i];
  }
  const rmsDiffDb = Math.abs(10.0 * Math.log10((sqRec + 1e-12) / (sqOrig + 1e-12)));
  assert.ok(rmsDiffDb < 2.2, `expected WAV->KOE3->WAV RMS drift < 2.2 dB, got ${rmsDiffDb.toFixed(2)} dB`);

  const reExtracted = extractWavToKoe3(recon, sr);
  const f0ErrPct = Math.abs(reExtracted.atlas.f0Stats.f0MedHz - koe3.atlas.f0Stats.f0MedHz) / koe3.atlas.f0Stats.f0MedHz;
  assert.ok(f0ErrPct < 0.06, `expected median F0 error < 6%, got ${(f0ErrPct * 100).toFixed(2)}%`);
});

test("2. Independent Orthogonal Layer Swapping: each of the 5 requested layers swaps without corrupting unrelated layers", () => {
  const spkB = synthBioReference("あいうえお、かきくけこ。", { preset: "male_chest", sr: 24000 });
  const spkA = synthBioReference("さしすせそ、たちつてと。", { preset: "female_ideal", sr: 24000 });

  const koeB = extractWavToKoe3(spkB.samples, 24000);
  const koeA = extractWavToKoe3(spkA.samples, 24000);

  // (a) Swap ONLY bandPeriodicRatio: total envelope E_tot & F0 & relief must stay 100% identical to B!
  const parOnly = swapKoe3Layers(koeB, koeA, { bandPeriodicRatio: 1.0, conditioned: true });
  for (let i = 0; i < koeB.cycles.length; i++) {
    if (koeB.cycles[i].voiced > 0.5) {
      assert.equal(parOnly.cycles[i].f0Hz, koeB.cycles[i].f0Hz);
      assert.ok(Math.abs(parOnly.cycles[i].erbEnv64[18] - koeB.cycles[i].erbEnv64[18]) < 1e-9, "PAR swap must not alter total band power");
    }
  }

  // (b) Swap ONLY relativePhase: total envelope & PAR & tilt must stay 100% identical to B!
  const phaseOnly = swapKoe3Layers(koeB, koeA, { relativePhase: 1.0, conditioned: true });
  for (let i = 0; i < koeB.cycles.length; i++) {
    if (koeB.cycles[i].voiced > 0.5) {
      assert.ok(Math.abs(phaseOnly.cycles[i].erbEnv64[12] - koeB.cycles[i].erbEnv64[12]) < 1e-9, "Phase swap must not alter power spectrum");
      assert.ok(Math.abs(phaseOnly.cycles[i].bandParDb16[4] - koeB.cycles[i].bandParDb16[4]) < 1e-9, "Phase swap must not alter PAR");
    }
  }

  // (c) Swap ONLY harmonicTilt: peak-valley relief freqRelief64 must stay 100% identical to B while tilt moves to A!
  const tiltOnly = swapKoe3Layers(koeB, koeA, { harmonicTilt: 1.0, conditioned: true });
  for (let i = 0; i < koeB.cycles.length; i++) {
    if (koeB.cycles[i].voiced > 0.5) {
      assert.ok(Math.abs(tiltOnly.cycles[i].freqRelief64[20] - koeB.cycles[i].freqRelief64[20]) < 1e-9, "Tilt swap must not alter frequency relief");
    }
  }

  // (d) Swap ONLY freqIntensityDiff: harmonic tilt & macro envelope stay identical while relief changes!
  const diffOnly = swapKoe3Layers(koeB, koeA, { freqIntensityDiff: 1.0, conditioned: true });
  for (let i = 0; i < koeB.cycles.length; i++) {
    if (koeB.cycles[i].voiced > 0.5) {
      assert.equal(diffOnly.cycles[i].harmTiltSlopeHi, koeB.cycles[i].harmTiltSlopeHi);
      assert.ok(Math.abs(diffOnly.cycles[i].macroEnv64[15] - koeB.cycles[i].macroEnv64[15]) < 1e-9);
    }
  }

  // (e) Full Persona Transplant shifts F0 & acoustic scaffold while preserving vowel identity!
  const fullAB = transplantKoe3Persona(koeB, koeA);
  const wavAB = renderKoe3ToWav(fullAB);
  const reAB = extractWavToKoe3(wavAB, 24000);
  const distBefore = Math.abs(koeB.atlas.f0Stats.f0MedHz - koeA.atlas.f0Stats.f0MedHz);
  const distAfter = Math.abs(reAB.atlas.f0Stats.f0MedHz - koeA.atlas.f0Stats.f0MedHz);
  assert.ok(distAfter < distBefore * 0.35, `expected F0 to move toward Donor A (${distBefore.toFixed(1)} -> ${distAfter.toFixed(1)} Hz)`);
});
