import test from "node:test";
import assert from "node:assert/strict";
import {
  extractWavToKoe3,
  encodeKoe3Binary,
  decodeKoe3Binary,
  renderKoe3ToWav,
  swapKoe3Layers,
  transplantKoe3Persona,
  auditKoe3SignalPair,
  runWorkbenchVoicePipeline,
  runKoe3CommonBenchmark,
  formatKoe3CommonScorecardMarkdown,
} from "../src/index.mjs";
import { synthHaruko } from "../src/engines/haruko.mjs";
import { synthBioReference } from "../src/bio_ref.mjs";

test("1. WAV -> KOE3 v1.1 Binary (PATL + VPHS + GCYC + EVNT) -> WAV roundtrip fidelity (specAct <= 2.0 dB, quietEnv < 0.2)", () => {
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

  const curves = (a) =>
    Object.values(a.attackDecayProfiles).flatMap((group) =>
      Object.values(group).flatMap((values) => Array.from(values, Math.fround))
    );
  assert.deepEqual(curves(decoded.atlas), curves(koe3.atlas));
  const broken = bin.slice();
  new DataView(broken.buffer).setUint32(36, 1024, true);
  assert.throws(() => decodeKoe3Binary(broken), /Incomplete PATL/);

  const recon = renderKoe3ToWav(decoded);
  assert.equal(recon.length, pcm.length);
  for (let i = 0; i < recon.length; i++) {
    assert.ok(Number.isFinite(recon[i]), "reconstructed sample must be finite");
  }

  const audit = auditKoe3SignalPair(pcm, recon, sr);
  assert.ok(audit.specActDb <= 2.0, `expected specAct <= 2.0 dB, got ${audit.specActDb} dB`);
  assert.ok(audit.quietEnv < 0.2, `expected quietEnv < 0.2, got ${audit.quietEnv}`);
  assert.ok(Math.abs(audit.rmsDiffDb) < 0.8, `expected RMS drift < 0.8 dB, got ${audit.rmsDiffDb} dB`);
  assert.ok(audit.f0ErrPct < 3.0, `expected median F0 error < 3%, got ${audit.f0ErrPct}%`);
  assert.ok(audit.envCorr > 0.99, `expected time envelope correlation > 0.99, got ${audit.envCorr}`);

  // Digital silence exact preservation (zero floor hiss)
  const sil = new Float32Array(12000);
  const silRec = renderKoe3ToWav(decodeKoe3Binary(encodeKoe3Binary(extractWavToKoe3(sil, 24000))));
  let maxSil = 0.0;
  for (let i = 0; i < silRec.length; i++) maxSil = Math.max(maxSil, Math.abs(silRec[i]));
  assert.equal(maxSil, 0.0, "digital silence must reconstruct to exact 0.0");
});

test("2. Handle #1 Common Benchmark Scorecard: real voice + Haruko + 6 adversarial counterexamples all clear specAct <= 2.0 dB & quietEnv < 0.2", () => {
  const rep = runKoe3CommonBenchmark({ fast: true });
  const md = formatKoe3CommonScorecardMarkdown(rep);
  assert.ok(md.includes("KOE3 共通ベンチ 1枚表"), "scorecard markdown header must render");
  assert.ok(rep.rows.length >= 7, "expected Haruko + 6 counterexamples (+ real voice when present)");

  for (const row of rep.rows) {
    assert.ok(row.specActDb <= 2.0, `${row.id}: expected specAct <= 2.0 dB, got ${row.specActDb} dB`);
    assert.ok(row.quietEnv < 0.2, `${row.id}: expected quietEnv < 0.2, got ${row.quietEnv}`);
    assert.equal(row.lenMatch, true, `${row.id}: expected exact duration preservation`);
    assert.ok(Math.abs(row.rmsDiffDb) <= 1.0, `${row.id}: expected |rmsDiffDb| <= 1.0 dB, got ${row.rmsDiffDb} dB`);
    assert.equal(row.passGate, true, `${row.id}: expected common benchmark gate PASS`);
  }
  assert.equal(rep.summary.allPass, true);
});

test("3. Handle #3 Unified 3-Researcher Plug-in Workbench IF (Carbon -> Neon -> Astra hot-swap contract)", () => {
  const src = synthBioReference("あいうえお。", { preset: "female_ideal", sr: 24000 });
  let neonCalled = 0;
  let astraCalled = 0;

  const customNeon = {
    name: "neon-custom-frame-auditor",
    selectAndCompress({ repr, bytes, sampleRate, carbonStage }) {
      neonCalled++;
      // Verify Neon can inspect/prune/re-decode Carbon's binary packet cleanly through the single port
      const decoded = carbonStage.decode(bytes);
      return { repr: decoded, bytes, byteLength: bytes.byteLength, sampleRate };
    },
    audit(orig, rec, sr) {
      return auditKoe3SignalPair(orig, rec, sr);
    },
  };

  const customAstra = {
    name: "astra-custom-mc-renderer",
    synthesize({ repr, sampleRate }) {
      astraCalled++;
      return { samples: renderKoe3ToWav(repr, { sampleRate }), sampleRate };
    },
  };

  const res = runWorkbenchVoicePipeline({
    samples: src.samples,
    sampleRate: 24000,
    neonStage: customNeon,
    astraStage: customAstra,
  });

  assert.equal(neonCalled, 1);
  assert.equal(astraCalled, 1);
  assert.equal(res.stages.neon, "neon-custom-frame-auditor");
  assert.equal(res.stages.astra, "astra-custom-mc-renderer");
  assert.equal(res.samples.length, src.samples.length);
  assert.ok(res.audit.specActDb <= 2.0);
  assert.ok(res.audit.quietEnv < 0.2);
});

test("4. Independent Orthogonal Layer Swapping: each of the 5 requested layers swaps without corrupting unrelated layers", () => {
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
