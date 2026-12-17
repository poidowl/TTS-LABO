import test from "node:test";
import assert from "node:assert/strict";
import {
  synthHaruko,
  synthKarui,
  applyTsuyaVoiceKoeShader,
  encodeKaruiToKoe,
  renderKoeSynergy48k,
  evaluateUnifiedGate,
  evaluateCinderellaGate,
  formatUnifiedGateReport,
} from "../src/index.mjs";

test("Unified Gate runs all 8 checks with strict AND verdict and never lets low 10-Axis or glitch audio slip through", () => {
  const r = synthHaruko("あした、すきなけしきをみにいこう。", { preset: "haruko", seed: 2026 });
  const rep = evaluateUnifiedGate(r.samples, r.sr);

  assert.equal(rep.totalChecks, 8);
  assert.equal(rep.checks.length, 8);
  assert.equal(typeof rep.passed, "boolean");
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

test("Two-layer Mucosal + H1-Silk Air-Caress rescues 48 kHz open-glottis silk while Cinderella Gate rejects paper-tube starvation", () => {
  const phrase = "あさひがしずかにうみをてらす。";
  const koe = applyTsuyaVoiceKoeShader(encodeKaruiToKoe(phrase).koeBytes);
  const syn = renderKoeSynergy48k(koe, { seed: 108, targetVoicedAirRatio: 0.0125 });
  const synGate = evaluateCinderellaGate(syn.pcm, syn.sr);
  const caressCheck = synGate.checks.find((c) => c.id === "AIR_CARESS_1D");
  const cindCheck = synGate.checks.find((c) => c.id === "CINDERELLA_GLASSBOX");

  assert.equal(synGate.totalChecks, 9);
  assert.equal(caressCheck.pass, true, `Expected silk-locked voice to clear two-layer AIR_CARESS_1D: ${caressCheck.value}`);
  assert.equal(cindCheck.pass, true, `Expected tsuya_synergy to clear CINDERELLA_GLASSBOX: ${cindCheck.value}`);
  assert.equal(synGate.observations.cinderella.tier, "PASS_KAWAII_SILK_FUSED");

  const starved = synthKarui(phrase, { seed: 42 });
  const starvedGate = evaluateCinderellaGate(starved.samples, starved.sr);
  assert.equal(starvedGate.passed, false);
  assert.ok(
    starvedGate.failedIds.includes("CINDERELLA_GLASSBOX") && starvedGate.failedIds.includes("AIR_CARESS_1D"),
    `Expected paper-tube starved karui to fail both CINDERELLA_GLASSBOX and paper-tube-guarded AIR_CARESS_1D, got: ${starvedGate.failedIds.join(",")}`
  );
});
