import test from "node:test";
import assert from "node:assert/strict";

import {
  BUILT_IN_FLOWS,
  BUILT_IN_VESSELS,
  DEFAULT_SENTENCE,
  GBC_GUARD,
  GBC_OP,
  GenesisDiscoveryEngine,
  LawBook,
  OPERATOR_ALGEBRA_SCHEMA,
  TrajectoryOp,
  VESSEL_FLOW_SCHEMA,
  VesselFlowOp,
  VesselOp,
  VesselTangent,
  auditLawBook,
  auditOperatorAlgebra,
  auditVesselFlowPrivacy,
  auditVesselPrivacy,
  canonicalizeLawExpr,
  checkDimensionalConsistency,
  createDiscoveryDomain,
  createGbcDualVmState,
  createGbcProgram,
  createGbcVmState,
  decompileGbcRule,
  defaultEpisodesForDomain,
  deserializeGbcProgram,
  discoverBytecodeLaws,
  discoverWithBlood,
  execGbcStep,
  execGbcStepDual,
  extractVesselFlow,
  getBloodStatus,
  inventMacroOperators,
  invertWithBlood,
  loadDefaultVessel,
  packInsn,
  proveOperatorAxioms,
  resetGbcDualVmState,
  resolveVesselFlow,
  runBloodTests,
  serializeGbcProgram,
  simplifyLawBook,
  speakGenesis,
  verifyWithBlood,
  vesselDistance,
} from "../concepts/genesis/quickstart/index.mjs";
import { encodeWav } from "../src/wav.mjs";

test("1. Lie algebra g_vessel: exact log/exp roundtrip, skew-symmetry, Jacobi identity, and 3rd-order BCH", () => {
  const samples = [loadDefaultVessel(), ...Object.values(BUILT_IN_VESSELS)];
  for (const v of samples) {
    const xi = VesselTangent.log(v);
    const back = xi.exp(v.name);
    const dist = vesselDistance(v, back);
    assert.ok(dist.total < 1e-10, `log/exp roundtrip failed for ${v.name}: ${dist.total}`);

    const t = 0.37;
    const gScale = v.scale(t);
    const lScale = xi.scale(t).exp();
    assert.ok(vesselDistance(gScale, lScale).total < 1e-10, `scale homomorphism failed for ${v.name}`);
  }

  const X = new VesselTangent({
    uLambda: 0.08,
    uAlpha: 0.14,
    uCavityCos: [0.22, -0.15, 0.1, -0.05],
    uCavitySin: [0.11, 0.18, -0.09, 0.04],
    uPitchRange: 0.12,
    uPitchMean: 0.4,
    uSlope: -0.25,
    name: "X",
  });
  const Y = new VesselTangent({
    uLambda: -0.06,
    uAlpha: 0.09,
    uCavityCos: [-0.18, 0.12, 0.05, 0.07],
    uCavitySin: [0.09, -0.14, 0.08, -0.03],
    uPitchRange: -0.09,
    uPitchMean: -0.3,
    uBow: 0.35,
    name: "Y",
  });
  const Z = new VesselTangent({
    uLambda: 0.05,
    uAlpha: -0.11,
    uCavityCos: [0.14, 0.09, -0.12, 0.02],
    uCavitySin: [-0.1, 0.07, 0.06, 0.08],
    uPitchRange: 0.07,
    uEnding: 0.28,
    name: "Z",
  });

  // Skew-symmetry: [X, Y] + [Y, X] = 0
  assert.ok(VesselTangent.bracket(X, Y).add(VesselTangent.bracket(Y, X)).norm() < 1e-14);

  // Jacobi identity: [X,[Y,Z]] + [Y,[Z,X]] + [Z,[X,Y]] = 0
  const jacobi = VesselTangent.bracket(X, VesselTangent.bracket(Y, Z))
    .add(VesselTangent.bracket(Y, VesselTangent.bracket(Z, X)))
    .add(VesselTangent.bracket(Z, VesselTangent.bracket(X, Y)));
  assert.ok(jacobi.norm() < 1e-13, `Jacobi identity violated: ${jacobi.norm()}`);

  // 3rd-order BCH accuracy & exact O(t^4) scaling against log(exp(X) * exp(Y))
  const exact = VesselTangent.log(X.exp().then(Y.exp()));
  const bch3 = VesselTangent.bch(X, Y);
  const bchErr1 = exact.sub(bch3).norm();
  assert.ok(bchErr1 < 2e-4, `BCH error too large: ${bchErr1}`);
  const Xh = X.scale(0.5);
  const Yh = Y.scale(0.5);
  const bchErrHalf = VesselTangent.log(Xh.exp().then(Yh.exp())).sub(VesselTangent.bch(Xh, Yh)).norm();
  assert.ok(bchErr1 / bchErrHalf > 14, `Expected O(t^4) ~16x error drop, got ${bchErr1 / bchErrHalf}`);
});

test("2. VesselFlowOp: pointwise group inverse, TrajectoryOp.throughFlow, speakGenesis --flow, and blind extraction", () => {
  const f = BUILT_IN_FLOWS.whisper_attack;
  const g = BUILT_IN_FLOWS.warm_sigh;
  assert.equal(auditVesselFlowPrivacy(f.toJSON()).ok, true);
  assert.equal(f.toJSON().schema, VESSEL_FLOW_SCHEMA);

  const comp = f.then(g);
  const idFlow = f.then(f.inverse());
  for (const tau of [0.0, 0.2, 0.5, 0.8, 1.0]) {
    assert.ok(vesselDistance(comp.at(tau), f.at(tau).then(g.at(tau))).total < 1e-11);
    assert.ok(vesselDistance(idFlow.at(tau), VesselOp.neutral()).total < 1e-11);
  }

  // Exact TrajectoryOp.throughFlow invertibility
  const baseTraj = TrajectoryOp.fromKana("あきなのこえ、きこえる？");
  const roundtrip = baseTraj.throughFlow(f).throughFlow(f.inverse());
  assert.equal(baseTraj.hops, roundtrip.hops);
  const sA = baseTraj.evalStates().states;
  const sB = roundtrip.evalStates().states;
  assert.equal(sA.length, sB.length);
  for (let i = 0; i < sA.length; i++) {
    if (sA[i] === null) assert.equal(sB[i], null);
    else assert.ok(Math.abs(sA[i].st - sB[i].st) < 1e-8);
  }

  // Speak with expressive Lie tangent flow & verify MIMI 0.1 + Cross-Band Link
  const blended = resolveVesselFlow("whisper_attack:0.65+warm_sigh:0.35");
  const spoken = speakGenesis(DEFAULT_SENTENCE, { flow: blended });
  assert.equal(spoken.flowAudit.ok, true);
  assert.equal(spoken.metrics.mimiSolo, 0);
  assert.equal(spoken.metrics.crossBandLink.status, "COHERENT");

  // Blind flow extraction from raw PCM
  const extracted = extractVesselFlow(spoken.wav, spoken.sampleRate, { name: "blind_flow" });
  const exDoc = extracted.toJSON();
  assert.equal(auditVesselFlowPrivacy(exDoc).ok, true);
  assert.equal(exDoc.modes.length, 3);
});

test("3. Algebra Forge: dimensional typechecker, e-graph canonicalizer, collinear merge, macro invention, and axiom prover", () => {
  const dyn = createDiscoveryDomain("coupled_oscillator");
  assert.equal(checkDimensionalConsistency("err + vel", dyn).ok, false);
  assert.equal(checkDimensionalConsistency("min(err, swayVel)", dyn).ok, false);
  assert.equal(checkDimensionalConsistency("bell(err, swayVel, 1.0)", dyn).ok, false);
  assert.equal(checkDimensionalConsistency({ when: "err > vel", expr: "1.0" }, dyn).ok, false);
  assert.equal(checkDimensionalConsistency("-2.1 * vel - 1.4 * err", dyn).ok, true);
  assert.equal(checkDimensionalConsistency("2.0 * absSway", dyn).ok, true);

  // Sieve Gate 1b rejects dimensionally invalid rule before episode simulation
  const engine = new GenesisDiscoveryEngine({ domain: dyn });
  const baseBook = LawBook.empty("coupled_oscillator");
  const baseEval = engine.evaluateSplit(baseBook, defaultEpisodesForDomain("coupled_oscillator").train);
  const bad = engine.sieveCandidate(
    baseBook,
    { generator: "thrust", when: "true", expr: "err + vel" },
    defaultEpisodesForDomain("coupled_oscillator").train,
    defaultEpisodesForDomain("coupled_oscillator").holdout,
    baseEval,
    baseEval,
    "dim_bad",
  );
  assert.equal(bad.accepted, false);
  assert.equal(bad.stage, "dimensional_type");

  // E-graph canonicalization
  const c1 = canonicalizeLawExpr("0 + 1 * x + (y - y) + 1.5 * x");
  const c2 = canonicalizeLawExpr("2.5 * x");
  assert.equal(c1.expr, c2.expr);
  assert.equal(c1.canonicalKey, c2.canonicalKey);

  // Collinear rule merge inside LawBook
  const lb = LawBook.fromJSON({
    schema: "genesis.lawbook.v1",
    domain: "coupled_oscillator",
    rules: [
      { id: "r1", generator: "thrust", when: "true", expr: "1.2 * vel" },
      { id: "r2", generator: "thrust", when: "true", expr: "0.8 * vel" },
      { id: "r3", generator: "thrust", when: "true", expr: "0" },
    ],
  });
  const simp = simplifyLawBook(dyn, lb);
  assert.equal(simp.lawBook.rules.length, 1);
  assert.equal(simp.mergedRules, 1);
  assert.equal(simp.droppedRules, 1);
  assert.ok(simp.maxEquivalenceError < 1e-10);

  // Macro-operator invention & automatic axiom proof
  const invent = inventMacroOperators(dyn, [
    { expr: "2.0 * (vel / (1 + abs(vel)))" },
    { expr: "3.5 * (err / (1 + abs(err)))" },
    { expr: "-1.2 * (sway / (1 + abs(sway)))" },
  ], { minOccurrences: 2 });
  assert.equal(invent.schema, OPERATOR_ALGEBRA_SCHEMA);
  assert.equal(auditOperatorAlgebra(invent).ok, true);
  assert.ok(invent.operators.length >= 1);

  const satAxioms = proveOperatorAxioms({
    id: "smooth_sat",
    fn: (x) => x / (1 + Math.abs(x)),
    domainMin: -3,
    domainMax: 3,
  });
  assert.equal(satAxioms.totality, true);
  assert.equal(satAxioms.zeroFixedPoint, true);
  assert.equal(satAxioms.parity, "odd");
  assert.equal(satAxioms.monotonicity, "non_decreasing");
  assert.equal(satAxioms.dissipativity, "passive");
  assert.ok(satAxioms.lipschitzConstant <= 1.01);
});

test("4. GBC v2: guarded wire roundtrip, exact dual-number autodiff vs central FD, and multi-island forge", () => {
  const prog = createGbcProgram({
    id: "gbc_v2_test",
    generator: "thrust",
    insns: [
      packInsn(GBC_OP.SMOOTH_SAT, 25, 0, 0),
      packInsn(GBC_OP.MUL, 26, 16, 25),
      packInsn(GBC_OP.ADD, 27, 26, 17),
      packInsn(GBC_OP.EMA_PREV, 28, 27, 0),
    ],
    consts: [Math.round(2.0 * 256), Math.round(0.5 * 256)],
    outReg: 28,
    featureNames: ["err", "vel"],
    guardMode: GBC_GUARD.ABS_GT,
    guardFeat: 0,
    guardThreshQ: 32, // abs(err) > 0.125
  });
  const blob = serializeGbcProgram(prog);
  const back = deserializeGbcProgram(blob, ["err", "vel"]);
  assert.equal(back.guardMode, GBC_GUARD.ABS_GT);
  assert.equal(back.guardFeat, 0);
  assert.equal(back.guardThreshQ, 32);
  assert.equal(decompileGbcRule(back).when, "abs(err) > 0.125");

  // Guard blocks small input
  const vmG = createGbcVmState();
  assert.equal(execGbcStep(back, [0.05, 0], vmG), 0);

  // Dual derivative vs central finite difference across 2 causal EMA steps
  const dvm = createGbcDualVmState();
  const s1 = execGbcStepDual(back, [1.0, 0], dvm, 0);
  const s2 = execGbcStepDual(back, [3.0, 0], dvm, 0);
  // Analytical check:
  // step1: c0*0.5 + 0.5 = 1.5 -> ema = 0.75, d = 0.5*0.5 = 0.25
  // step2: c0*0.75 + 0.5 = 2.0 -> ema = 0.5*0.75 + 0.5*2.0 = 1.375, d = 0.5*0.25 + 0.5*0.75 = 0.5
  assert.ok(Math.abs(s1.val - 0.75) < 1e-9);
  assert.ok(Math.abs(s1.dval - 0.25) < 1e-9);
  assert.ok(Math.abs(s2.val - 1.375) < 1e-9);
  assert.ok(Math.abs(s2.dval - 0.5) < 1e-9);
  resetGbcDualVmState(dvm);

  const dyn = discoverBytecodeLaws(
    createDiscoveryDomain("coupled_oscillator"),
    defaultEpisodesForDomain("coupled_oscillator"),
    { rounds: 4, islands: 3, populationPerRound: 48, seed: 108 },
  );
  assert.equal(auditLawBook(dyn.lawBook.toJSON()).ok, true);
  assert.ok(dyn.final.holdoutLoss < dyn.baseline.holdoutLoss * 0.65);
  assert.equal(dyn.final.trainFalsifiers.ok, true);
  assert.equal(dyn.final.holdoutFalsifiers.ok, true);
});

test("5. Native Blood v0.0.23 full course: 10/10 tests, vocal GBC v2 forge, blind WAV inverse, and 5-model formal proof", (t) => {
  const st = getBloodStatus();
  if (!st.available) {
    t.skip("Blood toolchain not installed");
    return;
  }
  const bt = runBloodTests();
  assert.equal(bt.ok, true);
  assert.ok(bt.testOut.includes("passed=10"));

  // Native 48 kHz vocal_operators discovery -> valid LawBook consumed by speakGenesis
  const vocDoc = discoverWithBlood({ domain: "vocal_operators", rounds: 4, islands: 4, pop: 24, seed: 108 });
  assert.equal(vocDoc.domain, "vocal_operators");
  assert.equal(auditLawBook(vocDoc).ok, true);
  assert.equal(vocDoc.metadata.falsifiersOk, true);
  assert.ok(vocDoc.metadata.finalHoldoutLoss < vocDoc.metadata.baseHoldoutLoss * 0.85);
  const spoken = speakGenesis("こんにちは、じぇねしすです。", { lawBook: vocDoc });
  assert.equal(spoken.metrics.mimiSolo, 0);
  assert.equal(spoken.metrics.crossBandLink.status, "COHERENT");

  // Native blind WAV inverse on real orphan speech WAV bytes
  const wavBytes = encodeWav(spoken.wav, spoken.sampleRate);
  const inv = invertWithBlood(wavBytes, { name: "blood_orphan_inv" });
  assert.equal(inv.ok, true);
  assert.ok(inv.meanF0Hz > 140 && inv.meanF0Hz < 520, `Unexpected inverted f0: ${inv.meanF0Hz}`);
  assert.equal(auditVesselPrivacy(inv.vessel).ok, true);

  // 5-model formal verifier + mutation gates
  const ver = verifyWithBlood();
  assert.equal(ver.ok, true);
  assert.equal(ver.models.length, 5);
  for (const m of ver.models) {
    assert.equal(m.verdict, "Proved");
    assert.equal(m.deadlocks, 0);
    assert.equal(m.mutantCaught, true);
  }
});
