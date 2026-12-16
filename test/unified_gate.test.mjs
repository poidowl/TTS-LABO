import test from "node:test";
import assert from "node:assert/strict";
import {
  synthHaruko,
  evaluateUnifiedGate,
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
