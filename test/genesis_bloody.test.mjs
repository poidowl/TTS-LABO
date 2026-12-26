import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_GVOX_PATH,
  DEFAULT_SENTENCE,
  GBC_OP,
  GVOX_PREFIX,
  GVOX_QR_MAX_BYTES,
  breedGvox,
  createDiscoveryDomain,
  createGbcProgram,
  createGbcVmState,
  decodeFs01WithBlood,
  decodeGvox,
  decompileGbcRule,
  defaultEpisodesForDomain,
  deserializeGbcProgram,
  discoverBytecodeLaws,
  discoverWithBlood,
  encodeGvox,
  execGbcStep,
  executeLawBookProgram,
  getBloodStatus,
  loadDefaultVoiceLaws,
  packInsn,
  renderFs01Sparkless,
  resolveQuickstartVessel,
  runBloodTests,
  serializeGbcProgram,
  speakGenesis,
  speakWithBlood,
  verifyWithBlood,
} from "../concepts/genesis/quickstart/index.mjs";
import { auditLawBook } from "../concepts/genesis/discovery/core.mjs";
import { evaluateMimi01 } from "../src/mimi_audit.mjs";
import { measureCrossBandLink1D } from "../src/cross_band_link.mjs";
import { evaluateUnifiedGate } from "../src/unified_gate.mjs";
import { decodeWav } from "../src/wav.mjs";

function pearsonCorrelation(a, b) {
  const n = Math.min(a.length, b.length);
  if (n === 0) return 0;
  let meanA = 0;
  let meanB = 0;
  for (let i = 0; i < n; i++) {
    meanA += a[i];
    meanB += b[i];
  }
  meanA /= n;
  meanB /= n;
  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  if (denA <= 1e-18 || denB <= 1e-18) return 0;
  return num / Math.sqrt(denA * denB);
}

test("1. GVOX v1 single-QR voice genome (<= 2953 B), vowel-free spell, 6/8 Unified Gate, and latent breeding", () => {
  const g = decodeGvox(DEFAULT_GVOX_PATH);
  assert.equal(g.audit.ok, true);
  assert.equal(g.audit.fitsSingleQr, true);
  assert.ok(g.audit.byteLength <= GVOX_QR_MAX_BYTES, `Expected <= ${GVOX_QR_MAX_BYTES} B, got ${g.audit.byteLength} B`);
  assert.equal(g.voiceLawsAudit.ok, true);

  const spell = encodeGvox(loadDefaultVoiceLaws(), resolveQuickstartVessel("orphan"), { name: "orphan" }).spell;
  assert.ok(spell.startsWith(GVOX_PREFIX));
  const payload = spell.slice(GVOX_PREFIX.length);
  assert.equal(/[aeiou]/i.test(payload), false, "GVOX spell payload must contain zero ASCII vowels");

  const spoken = speakGenesis(DEFAULT_SENTENCE, { voice: DEFAULT_GVOX_PATH });
  assert.equal(spoken.renderer, "fs01");
  assert.equal(spoken.metrics.mimiSolo, 0);
  assert.equal(spoken.metrics.crossBandLink.status, "COHERENT");

  const gate = evaluateUnifiedGate(spoken.wav, spoken.sampleRate);
  const byId = Object.fromEntries(gate.checks.map((c) => [c.id, c]));
  for (const id of [
    "MIMI_01",
    "VOWEL_SOBRIETY",
    "CROSS_BAND_LINK_01",
    "AIR_CARESS_1D",
    "MIRROR_31_CORE",
    "MIRROR_31_DIAG",
  ]) {
    assert.equal(byId[id]?.pass, true, `Expected GVOX Unified Gate check ${id} to pass (got ${JSON.stringify(byId[id])})`);
  }

  const baritone = encodeGvox(loadDefaultVoiceLaws(), resolveQuickstartVessel("haku_baritone"), { name: "haku_baritone" });
  const child = breedGvox(DEFAULT_GVOX_PATH, baritone.spell, {
    mix: 0.4,
    mutate: 0.06,
    seed: 108,
    name: "orphan_child",
  });
  assert.equal(child.audit.ok, true);
  assert.equal(child.audit.fitsSingleQr, true);
  assert.ok(child.audit.byteLength <= GVOX_QR_MAX_BYTES);
  const childSpoken = speakGenesis("こんにちは、じぇねしすです。", { voice: child.spell });
  assert.equal(childSpoken.metrics.mimiSolo, 0);
});

test("2. GBC v1 register operator bytecode VM, roundtrip serialization, decompiler parity, and discovery", () => {
  const prog = createGbcProgram({
    id: "gbc_parity",
    generator: "thrust",
    insns: [
      packInsn(GBC_OP.SMOOTH_SAT, 25, 0, 0),
      packInsn(GBC_OP.MUL, 24, 16, 25),
    ],
    consts: [512],
    outReg: 24,
    featureNames: ["err", "vel"],
  });
  const blob = serializeGbcProgram(prog);
  const restored = deserializeGbcProgram(blob);
  assert.deepEqual(Array.from(restored.insns), Array.from(prog.insns));
  assert.deepEqual(Array.from(restored.consts), Array.from(prog.consts));

  const vm = createGbcVmState();
  const x = 1.25;
  const vmOut = execGbcStep(restored, [x, 0], vm);
  const decompiled = decompileGbcRule({ ...restored, featureNames: ["err", "vel"] });
  const expected = 2.0 * (x / (1.0 + Math.abs(x)));
  assert.ok(Math.abs(vmOut - expected) < 1e-6, `Expected VM output ${expected}, got ${vmOut}`);
  assert.equal(decompiled.expr.includes("err"), true);

  const dyn = discoverBytecodeLaws(
    createDiscoveryDomain("coupled_oscillator"),
    defaultEpisodesForDomain("coupled_oscillator"),
    { rounds: 5, populationPerRound: 28, seed: 108 },
  );
  assert.equal(auditLawBook(dyn.lawBook.toJSON()).ok, true);
  assert.ok(dyn.lawBook.rules.length >= 1);
  assert.ok(dyn.final.holdoutLoss < dyn.baseline.holdoutLoss * 0.65);
  assert.equal(dyn.final.trainFalsifiers.ok, true);
  assert.equal(dyn.final.holdoutFalsifiers.ok, true);

  const voc = discoverBytecodeLaws(
    createDiscoveryDomain("vocal_operators", { mode: "ear" }),
    defaultEpisodesForDomain("vocal_operators"),
    { rounds: 4, populationPerRound: 24, seed: 108 },
  );
  assert.equal(auditLawBook(voc.lawBook.toJSON()).ok, true);
  assert.ok(voc.lawBook.rules.length >= 1);
  assert.ok(voc.final.holdoutLoss < voc.baseline.holdoutLoss * 0.85);
  assert.equal(voc.final.trainFalsifiers.ok, true);
  assert.equal(voc.final.holdoutFalsifiers.ok, true);
});

test("3. Native Blood v0.0.23 bgenesis: tests, FS01 parity (>0.999), standalone GVOX say, multi-island discover, and formal verify", (t) => {
  const status = getBloodStatus();
  if (!status.available) {
    t.skip("Blood toolchain not installed in this environment");
    return;
  }

  const bloodTestRes = runBloodTests();
  assert.equal(bloodTestRes.ok, true);
  assert.ok(bloodTestRes.checkOut.includes("ok: check"));

  // Sample-accurate FS01 + Sparkless parity between pure-JS and native zero-GC Blood
  const jsSpoken = speakGenesis(DEFAULT_SENTENCE);
  const jsPcm = renderFs01Sparkless(jsSpoken.fs01Bytes, jsSpoken.vessel, { seed: 108 });
  const bloodWavBytes = decodeFs01WithBlood(jsSpoken.fs01Bytes, {
    depthScale: jsSpoken.vessel.depthScale,
    seed: 108,
  });
  const bloodDecoded = decodeWav(bloodWavBytes);
  assert.equal(bloodDecoded.sampleRate, 48000);
  const corr = pearsonCorrelation(jsPcm, bloodDecoded.samples);
  assert.ok(corr > 0.999, `Expected JS <-> Blood Sparkless correlation > 0.999, got ${corr}`);

  // Standalone native Blood synthesis straight from 2,933 B orphan.gvox.txt
  const bSay = speakWithBlood(DEFAULT_SENTENCE);
  assert.equal(bSay.info.ok, true);
  assert.equal(bSay.info.fitsSingleQr, true);
  assert.equal(bSay.info.nanCount, 0);
  const bPcm = decodeWav(bSay.wavBytes);
  assert.equal(bPcm.sampleRate, 48000);
  const bMimi = evaluateMimi01(bPcm.samples, 48000);
  const bLink = measureCrossBandLink1D(bPcm.samples, 48000);
  assert.equal(bMimi.rules.SOLO.events.length, 0, `Expected native bgenesis say MIMI SOLO=0, got ${bMimi.rules.SOLO.events.length}`);
  assert.equal(bLink.status, "COHERENT", `Expected native bgenesis say COHERENT, got ${bLink.status} (${bLink.diffCosine})`);

  // Native multi-island concurrent Blood GBC forge -> JS-audited LawBook execution
  const doc = discoverWithBlood({ rounds: 4, islands: 4, pop: 28, seed: 108 });
  assert.equal(auditLawBook(doc).ok, true);
  assert.equal(doc.metadata.falsifiersOk, true);
  assert.ok(doc.metadata.finalHoldoutLoss < doc.metadata.baseHoldoutLoss * 0.65);
  const execRes = executeLawBookProgram(doc);
  assert.ok(execRes.trace.length > 0);

  // Native exhaustive finite-state BFS + iterative Tarjan SCC formal model checker + mutation gates
  const ver = verifyWithBlood();
  assert.equal(ver.ok, true);
  const names = ver.models.map((m) => m.name);
  for (const req of [
    "tokyo_phonology_devoicing_safety",
    "sparkless_phrase_reset_liveness",
    "anti_goodhart_five_gate_sieve",
  ]) {
    assert.ok(names.includes(req), `Missing formal model: ${req}`);
  }
  for (const m of ver.models) {
    assert.equal(m.verdict, "Proved");
    assert.equal(m.deadlocks, 0);
    assert.equal(m.mutantCaught, true);
  }
  const mermaid = verifyWithBlood({ mermaid: true });
  assert.ok(mermaid.includes("stateDiagram-v2"));
});
