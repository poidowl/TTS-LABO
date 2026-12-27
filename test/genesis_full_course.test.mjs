import test from "node:test";
import assert from "node:assert/strict";

import {
  BUILT_IN_FLOWS,
  BUILT_IN_VESSELS,
  DEFAULT_SENTENCE,
  EGraph,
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
  computeCoupledEpisodeDualGradient,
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

test("2. VesselFlowOp: exact serialization after then/inverse, pointwise subgroup scale(k), TrajectoryOp.throughFlow, and blind extraction", () => {
  const f = BUILT_IN_FLOWS.whisper_attack;
  const g = BUILT_IN_FLOWS.warm_sigh;
  const fAnchored = new VesselFlowOp({
    name: "yorukaze_whisper",
    base: BUILT_IN_VESSELS.yorukaze,
    modes: f.modes,
  });
  assert.equal(auditVesselFlowPrivacy(fAnchored.toJSON()).ok, true);
  assert.equal(fAnchored.toJSON().schema, VESSEL_FLOW_SCHEMA);

  const comp = fAnchored.then(g);
  const inv = fAnchored.inverse();
  const idFlow = fAnchored.then(inv);

  // Audit Regression A: toJSON -> fromJSON after then() / inverse() / scale() preserves 100% of time-varying flow!
  const compJson = comp.toJSON();
  const invJson = inv.toJSON();
  assert.equal(auditVesselFlowPrivacy(compJson).ok, true);
  assert.equal(auditVesselFlowPrivacy(invJson).ok, true);
  const compReloaded = VesselFlowOp.fromJSON(compJson);
  const invReloaded = VesselFlowOp.fromJSON(invJson);

  for (const tau of [0.0, 0.2, 0.5, 0.8, 1.0]) {
    assert.ok(vesselDistance(comp.at(tau), fAnchored.at(tau).then(g.at(tau))).total < 1e-11);
    assert.ok(vesselDistance(idFlow.at(tau), VesselOp.neutral()).total < 1e-11);
    assert.ok(vesselDistance(comp.at(tau), compReloaded.at(tau)).total < 1e-6);
    assert.ok(vesselDistance(inv.at(tau), invReloaded.at(tau)).total < 1e-6);

    // Audit Regression B: scale(k) is exact pointwise 1-parameter Lie subgroup power on non-neutral base
    assert.ok(vesselDistance(fAnchored.scale(0.42).at(tau), fAnchored.at(tau).scale(0.42)).total < 1e-11);
    assert.ok(
      vesselDistance(fAnchored.scale(0.3).then(fAnchored.scale(0.45)).at(tau), fAnchored.scale(0.75).at(tau)).total <
        1e-11,
    );
    assert.ok(vesselDistance(fAnchored.scale(-1).at(tau), inv.at(tau)).total < 1e-11);
  }

  // Exact TrajectoryOp.throughFlow invertibility
  const baseTraj = TrajectoryOp.fromKana("あきなのこえ、きこえる？");
  const roundtrip = baseTraj.throughFlow(fAnchored).throughFlow(fAnchored.inverse());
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

test("3. Algebra Forge: strict Z^7 dimensional units (coupled + vocal), Union-Find EGraph, collinear merge, and certified interval-dual prover", () => {
  const dyn = createDiscoveryDomain("coupled_oscillator");
  const voc = createDiscoveryDomain("vocal_operators");

  // Audit Hole A: non-zero numeric literals are concrete dimensionless scalars, never wildcard unit erasers!
  assert.equal(checkDimensionalConsistency("err + vel", dyn).ok, false);
  assert.equal(checkDimensionalConsistency("1.0 * err + vel", dyn).ok, false);
  assert.equal(checkDimensionalConsistency("0.0 * err + vel", dyn).ok, false);
  assert.equal(checkDimensionalConsistency("-2.1 * vel - 1.4 * err", dyn).ok, false);
  assert.equal(checkDimensionalConsistency("min(err, swayVel)", dyn).ok, false);
  assert.equal(checkDimensionalConsistency("bell(err, swayVel, 1.0)", dyn).ok, false);
  assert.equal(checkDimensionalConsistency({ when: "err > vel", expr: "1.0" }, dyn).ok, false);
  assert.equal(checkDimensionalConsistency("1.2 * sway - 0.5 * absSway", dyn).ok, true);
  assert.equal(checkDimensionalConsistency("-2.1 * vel", dyn).ok, true);

  // Vocal domain features carry explicit trajectory vs phonological-gate units
  assert.equal(checkDimensionalConsistency("1.0 * tau + isNucleus", voc).ok, false);
  assert.equal(checkDimensionalConsistency("1.2 * arch - 0.4 * tail", voc).ok, true);
  assert.equal(checkDimensionalConsistency("0.8 * isNucleus - 0.3 * isObstruent", voc).ok, true);

  // Sieve Gate 1b rejects `1.0 * err + vel` before running a single episode
  const engine = new GenesisDiscoveryEngine({ domain: dyn });
  const baseBook = LawBook.empty("coupled_oscillator");
  const baseEval = engine.evaluateSplit(baseBook, defaultEpisodesForDomain("coupled_oscillator").train);
  const bad = engine.sieveCandidate(
    baseBook,
    { generator: "thrust", when: "true", expr: "1.0 * err + vel" },
    defaultEpisodesForDomain("coupled_oscillator").train,
    defaultEpisodesForDomain("coupled_oscillator").holdout,
    baseEval,
    baseEval,
    "dim_bad",
  );
  assert.equal(bad.accepted, false);
  assert.equal(bad.stage, "dimensional_type");

  // Audit Hole B: Genuine EGraph with Union-Find e-classes, hashcons, and Nelson-Oppen congruence closure
  const eg = new EGraph();
  const idA = eg.add({ kind: "var", name: "a" });
  const idB = eg.add({ kind: "var", name: "b" });
  const absA = eg.add({ kind: "call", fn: "abs", children: [idA] });
  const absB = eg.add({ kind: "call", fn: "abs", children: [idB] });
  assert.notEqual(eg.find(absA), eg.find(absB));
  eg.union(idA, idB);
  eg.rebuild();
  assert.equal(eg.find(absA), eg.find(absB), "Congruence closure must merge abs(a) and abs(b) without rewrite rules");

  const c1 = canonicalizeLawExpr("0 + 1 * x + (y - y) + 1.5 * x");
  const c2 = canonicalizeLawExpr("2.5 * x");
  assert.equal(c1.expr, c2.expr);
  assert.equal(c1.canonicalKey, c2.canonicalKey);
  assert.equal(canonicalizeLawExpr("2 * x + 2 * y").expr, "2 * (x + y)");
  assert.equal(canonicalizeLawExpr("2 * (x + y) - 2 * y").expr, "2 * x");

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

  // Macro-operator invention & certified interval-dual axiom proof
  const invent = inventMacroOperators(voc, [
    { expr: "2.0 * (tau / (1 + abs(tau)))" },
    { expr: "3.5 * (arch / (1 + abs(arch)))" },
    { expr: "-1.2 * (tail / (1 + abs(tail)))" },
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
  assert.equal(satAxioms.proofStatus, "proved");
  assert.equal(satAxioms.totality, true);
  assert.equal(satAxioms.zeroFixedPoint, true);
  assert.equal(satAxioms.parity, "odd");
  assert.equal(satAxioms.monotonicity, "non_decreasing");
  assert.equal(satAxioms.dissipativity, "passive");
  assert.ok(satAxioms.lipschitzConstant <= 1.01);

  // Audit Hole C: sin(16*pi*x) hits 0 on every k/16 grid point; interval-dual prover certifies non_monotone & exact Lipschitz 16*pi
  const oscAxioms = proveOperatorAxioms({
    id: "nyquist_trap",
    fn: (x) => Math.sin(16 * Math.PI * x),
    domainMin: -2,
    domainMax: 2,
  });
  assert.equal(oscAxioms.proofStatus, "proved");
  assert.equal(oscAxioms.monotonicity, "non_monotone");
  assert.equal(oscAxioms.dissipativity, "indefinite");
  assert.ok(Math.abs(oscAxioms.lipschitzConstant - 16 * Math.PI) < 0.05);

  // Unparseable black-box closures never claim "proved": refuted or empirical_unproved
  const hiddenSin = [Math.sin][0];
  const blackBoxOsc = proveOperatorAxioms({
    id: "opaque_osc",
    fn: (x) => { const w = 16 * Math.PI; return hiddenSin(w * x); },
    domainMin: -2,
    domainMax: 2,
  });
  assert.equal(blackBoxOsc.proofStatus, "refuted");
  assert.equal(blackBoxOsc.monotonicity, "non_monotone");

  const blackBoxLin = proveOperatorAxioms({
    id: "opaque_lin",
    fn: (x) => { const k = 2; return k * x; },
    domainMin: -2,
    domainMax: 2,
  });
  assert.equal(blackBoxLin.proofStatus, "empirical_unproved");
  assert.equal(blackBoxLin.monotonicity, "unproved");

  // Multivariable Clarke interval-dual chain rule across all argument slots of bell, clamp, and step
  const bellCenterDec = proveOperatorAxioms({
    id: "bell_center_dec",
    expr: "bell(0, x, 1)",
    varName: "x",
    domainMin: 0.5,
    domainMax: 2.0,
  });
  assert.equal(bellCenterDec.proofStatus, "proved");
  assert.equal(bellCenterDec.monotonicity, "non_increasing");
  assert.ok(Math.abs(bellCenterDec.lipschitzConstant - Math.exp(-0.5)) < 1e-3);

  const bellCenterNonMono = proveOperatorAxioms({
    id: "bell_center_arch",
    expr: "bell(0, x, 1)",
    varName: "x",
    domainMin: -2.0,
    domainMax: 2.0,
  });
  assert.equal(bellCenterNonMono.proofStatus, "proved");
  assert.equal(bellCenterNonMono.monotonicity, "non_monotone");

  const clampLoDec = proveOperatorAxioms({
    id: "clamp_lo_dec",
    expr: "clamp(-10, -3 * x, 20)",
    varName: "x",
    domainMin: 0.0,
    domainMax: 1.0,
  });
  assert.equal(clampLoDec.proofStatus, "proved");
  assert.equal(clampLoDec.monotonicity, "non_increasing");
  assert.ok(Math.abs(clampLoDec.lipschitzConstant - 3.0) < 1e-6);

  const clampHiDec = proveOperatorAxioms({
    id: "clamp_hi_dec",
    expr: "clamp(10, -20, -3 * x)",
    varName: "x",
    domainMin: 0.0,
    domainMax: 1.0,
  });
  assert.equal(clampHiDec.proofStatus, "proved");
  assert.equal(clampHiDec.monotonicity, "non_increasing");
  assert.ok(Math.abs(clampHiDec.lipschitzConstant - 3.0) < 1e-6);

  const bellWidthInc = proveOperatorAxioms({
    id: "bell_width_inc",
    expr: "bell(1, 0, x)",
    varName: "x",
    domainMin: 0.5,
    domainMax: 2.0,
  });
  assert.equal(bellWidthInc.proofStatus, "proved");
  assert.equal(bellWidthInc.monotonicity, "non_decreasing");

  const stepWiggle = proveOperatorAxioms({
    id: "step_wiggle",
    expr: "step(x) - 0.1 * sin(256 * 3.141592653589793 * x)",
    varName: "x",
    domainMin: -1.0,
    domainMax: 1.0,
  });
  assert.equal(stepWiggle.proofStatus, "proved");
  assert.equal(stepWiggle.monotonicity, "non_monotone");
});

test("4. GBC v2: guarded wire roundtrip, exact closed-loop 75-step ODE dual gradient vs central FD, and multi-island Armijo forge", () => {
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
    guardThreshQ: 32,
  });
  const blob = serializeGbcProgram(prog);
  const back = deserializeGbcProgram(blob, ["err", "vel"]);
  assert.equal(back.guardMode, GBC_GUARD.ABS_GT);
  assert.equal(back.guardFeat, 0);
  assert.equal(back.guardThreshQ, 32);
  assert.equal(decompileGbcRule(back).when, "abs(err) > 0.125");

  const vmG = createGbcVmState();
  assert.equal(execGbcStep(back, [0.05, 0], vmG), 0);

  const dvm = createGbcDualVmState();
  const s1 = execGbcStepDual(back, [1.0, 0], dvm, 0);
  const s2 = execGbcStepDual(back, [3.0, 0], dvm, 0);
  assert.ok(Math.abs(s1.val - 0.75) < 1e-9);
  assert.ok(Math.abs(s1.dval - 0.25) < 1e-9);
  assert.ok(Math.abs(s2.val - 1.375) < 1e-9);
  assert.ok(Math.abs(s2.dval - 0.5) < 1e-9);
  resetGbcDualVmState(dvm);

  // Closed-loop 75-step ODE dual gradient vs central finite difference
  const dynDomain = createDiscoveryDomain("coupled_oscillator");
  const dynEps = defaultEpisodesForDomain("coupled_oscillator");
  const fNames = Object.keys(dynDomain.features);
  const odeProg = createGbcProgram({
    id: "ode_dual_probe",
    generator: "thrust",
    insns: [
      packInsn(GBC_OP.MUL, 25, 16, 2), // c0 * sway
      packInsn(GBC_OP.MUL, 26, 17, 5), // c1 * absSway
      packInsn(GBC_OP.ADD, 24, 25, 26),
    ],
    consts: [384, -128],
    outReg: 24,
    featureNames: fNames,
  });
  const hQ = 1; // dc = 1/256
  const dc = hQ / 256;
  for (let slot = 0; slot < 2; slot++) {
    const gMid = computeCoupledEpisodeDualGradient([], odeProg, dynEps.train, slot);
    const pPlus = createGbcProgram({
      ...odeProg,
      consts: odeProg.consts.map((q, idx) => (idx === slot ? q + hQ : q)),
    });
    const pMinus = createGbcProgram({
      ...odeProg,
      consts: odeProg.consts.map((q, idx) => (idx === slot ? q - hQ : q)),
    });
    const lPlus = computeCoupledEpisodeDualGradient([], pPlus, dynEps.train, slot).loss;
    const lMinus = computeCoupledEpisodeDualGradient([], pMinus, dynEps.train, slot).loss;
    const fd = (lPlus - lMinus) / (2 * dc);
    assert.ok(Math.abs(gMid.grad - fd) < 1e-4, `Closed-loop ODE dual grad mismatch on slot ${slot}: ${gMid.grad} vs ${fd}`);
  }

  const dyn = discoverBytecodeLaws(dynDomain, dynEps, {
    rounds: 4,
    islands: 3,
    populationPerRound: 48,
    seed: 108,
  });
  assert.equal(auditLawBook(dyn.lawBook.toJSON()).ok, true);
  assert.ok(dyn.final.holdoutLoss < dyn.baseline.holdoutLoss * 0.65);
  assert.equal(dyn.final.trainFalsifiers.ok, true);
  assert.equal(dyn.final.holdoutFalsifiers.ok, true);
  for (const r of dyn.lawBook.rules) {
    assert.equal(checkDimensionalConsistency(r, dynDomain).ok, true, `Rule failed strict unit check: ${r.expr}`);
  }
});

test("5. Native Blood v0.0.23 full course (2.8.1): 11/11 tests, unit-sound coupled & vocal GBC v2 forge, blind WAV inverse, and 5-model real-code proof", (t) => {
  const st = getBloodStatus();
  if (!st.available) {
    t.skip("Blood toolchain not installed");
    return;
  }
  const bt = runBloodTests();
  assert.equal(bt.ok, true);
  assert.ok(bt.testOut.includes("passed=11"));

  const dynDomain = createDiscoveryDomain("coupled_oscillator");
  const vocDomain = createDiscoveryDomain("vocal_operators");

  const dynDoc = discoverWithBlood({ domain: "coupled_oscillator", rounds: 4, islands: 4, pop: 24, seed: 108 });
  assert.equal(auditLawBook(dynDoc).ok, true);
  assert.equal(dynDoc.metadata.falsifiersOk, true);
  assert.ok(dynDoc.metadata.finalHoldoutLoss < dynDoc.metadata.baseHoldoutLoss * 0.65);
  for (const r of dynDoc.rules) {
    assert.equal(checkDimensionalConsistency(r, dynDomain).ok, true, `Blood coupled rule failed JS unit check: ${r.when} => ${r.expr}`);
  }

  // Native 48 kHz vocal_operators discovery -> valid LawBook consumed by speakGenesis
  const vocDoc = discoverWithBlood({ domain: "vocal_operators", rounds: 4, islands: 4, pop: 24, seed: 108 });
  assert.equal(vocDoc.domain, "vocal_operators");
  assert.equal(auditLawBook(vocDoc).ok, true);
  assert.equal(vocDoc.metadata.falsifiersOk, true);
  assert.ok(vocDoc.metadata.finalHoldoutLoss < vocDoc.metadata.baseHoldoutLoss * 0.85);
  for (const r of vocDoc.rules) {
    assert.equal(checkDimensionalConsistency(r, vocDomain).ok, true, `Blood vocal rule failed JS unit check: ${r.when} => ${r.expr}`);
  }
  const spoken = speakGenesis("こんにちは、じぇねしすです。", { lawBook: vocDoc });
  assert.equal(spoken.metrics.mimiSolo, 0);
  assert.equal(spoken.metrics.crossBandLink.status, "COHERENT");

  // Native blind WAV inverse on real orphan speech WAV bytes
  const wavBytes = encodeWav(spoken.wav, spoken.sampleRate);
  const inv = invertWithBlood(wavBytes, { name: "blood_orphan_inv" });
  assert.equal(inv.ok, true);
  assert.ok(inv.meanF0Hz > 140 && inv.meanF0Hz < 520, `Unexpected inverted f0: ${inv.meanF0Hz}`);
  assert.equal(auditVesselPrivacy(inv.vessel).ok, true);

  // 5-model production-connected exhaustive bounded model checker + Tarjan bottom-SCC liveness + mutation gates
  const ver = verifyWithBlood();
  assert.equal(ver.ok, true);
  assert.equal(ver.engine, "bgenesis-bounded-model-checker-v4-production");
  assert.equal(ver.scope, "exhaustive_bounded_model_checking");
  assert.equal(ver.livelockSoundnessSelfCheck, true);
  assert.equal(ver.models.length, 5);
  for (const m of ver.models) {
    assert.equal(m.verdict, "Proved");
    assert.equal(m.deadlocks, 0);
    assert.equal(m.trappingSccs, 0);
    assert.equal(m.mutantCaught, true);
  }
});
