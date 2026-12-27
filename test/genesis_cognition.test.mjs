import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

import {
  BUILT_IN_COGNITIVE_VESSELS,
  COGNITIVE_VESSEL_SCHEMA,
  CONSTRUCTIVE_NOEMES,
  CognitiveVessel,
  EpistemicOperator,
  EpistemicState,
  GenesisCodingAgent,
  NOEME_IDS,
  NeuralNoemePolicy,
  PATHOLOGICAL_NOEMES,
  THOUGHT_LAWBOOK_SCHEMA,
  ThoughtLawBook,
  auditCognitiveVessel,
  auditThoughtLawBook,
  createCodingChallenges,
  detectGoodhartDivergence,
  discoverThoughtLaws,
  epistemicCommutator,
  goodhartCurvature,
  hasHygieneViolation,
  induceNaiveImitationLaws,
  mineTtsLaboCorpus,
  runCognitiveFeasibilityStudy,
  trainNeuralNoemePolicy,
  verifyNeuralGradientsFiniteDiff,
} from "../concepts/genesis/cognition/index.mjs";

test("1. Non-commutative EpistemicOperator monoid laws, commutators, Goodhart curvature, and CognitiveVessel Lie group", () => {
  assert.equal(NOEME_IDS.length, 12);
  assert.equal(CONSTRUCTIVE_NOEMES.length + PATHOLOGICAL_NOEMES.length, 12);

  const s0 = EpistemicState.neutral({ singleMetricPressure: 0.9, baseOverlap: 0.85, streamGridExposure: 0.9, churnRate: 0.7 });
  const opA = EpistemicOperator.fromNoeme("I");
  const opB = EpistemicOperator.fromNoeme("F");
  const opC = EpistemicOperator.fromNoeme("R");

  // Identity
  assert.deepEqual(EpistemicOperator.identity().apply(s0).toStateArray(), s0.toStateArray());
  assert.deepEqual(EpistemicOperator.identity().then(opB).apply(s0).toStateArray(), opB.apply(s0).toStateArray());

  // Exact associativity: (A▷B)▷C === A▷(B▷C)
  const left = opA.then(opB).then(opC).apply(s0).toStateArray();
  const right = opA.then(opB.then(opC)).apply(s0).toStateArray();
  let maxDiff = 0;
  for (let i = 0; i < left.length; i++) maxDiff = Math.max(maxDiff, Math.abs(left[i] - right[i]));
  assert.ok(maxDiff < 1e-14, `Associativity violated: ${maxDiff}`);

  // Non-zero commutators [/F/, /R/], [/F▷B/, /R/], and [/I/, /P/]
  const sLowProxy = EpistemicState.neutral({ singleMetricPressure: 0.2, churnRate: 0.7 });
  const commFR = epistemicCommutator(["F"], ["R"], sLowProxy);
  assert.equal(commFR.nonCommutative, true);
  assert.ok(commFR.deltaVerifiedGain > 0.3, `Expected F▷R gain > R▷F gain, got ${commFR.deltaVerifiedGain}`);
  assert.ok(commFR.deltaEpistemicDebt < -0.4, `Expected F▷R debt << R▷F debt, got ${commFR.deltaEpistemicDebt}`);

  // Under high singleMetricPressure, /F/ alone is insufficient without pinch /B/!
  const commFBR = epistemicCommutator(["F", "B"], ["R"], s0);
  assert.equal(commFBR.nonCommutative, true);
  assert.ok(commFBR.deltaVerifiedGain > 0.30, `Expected F▷B▷R gain > R▷F▷B gain, got ${commFBR.deltaVerifiedGain}`);
  assert.ok(commFBR.deltaEpistemicDebt < -0.7, `Expected F▷B▷R debt << R▷F▷B debt, got ${commFBR.deltaEpistemicDebt}`);

  const commIP = epistemicCommutator(["I"], ["P"], s0);
  assert.equal(commIP.nonCommutative, true);
  assert.ok(commIP.ab.gates.causalProbed > commIP.ba.gates.causalProbed + 0.5);

  // Goodhart curvature κ_G
  assert.ok(goodhartCurvature([1, 2], [1, 2]) < 1e-9);
  assert.ok(goodhartCurvature([1, 0], [0, 1]) > 0.99);
  assert.ok(goodhartCurvature([1, -1], [-1, 1]) > 1.9);
  assert.equal(
    detectGoodhartDivergence([
      { proxyScore: 0.70, invariantScore: 0.85 },
      { proxyScore: 0.93, invariantScore: 0.20 },
    ]).diverged,
    true,
  );

  // CognitiveVessel Lie group roundtrip & privacy audit
  for (const v of Object.values(BUILT_IN_COGNITIVE_VESSELS)) {
    const doc = v.toJSON();
    assert.equal(doc.schema, COGNITIVE_VESSEL_SCHEMA);
    assert.equal(auditCognitiveVessel(doc).ok, true);
    const back = CognitiveVessel.exp(v.log(), { name: v.name, description: v.description });
    assert.ok(v.distanceTo(back) < 1e-12);
    assert.ok(v.then(v.inverse()).distanceTo(CognitiveVessel.neutral()) < 1e-12);
    assert.ok(v.scale(0.3).then(v.scale(0.45)).distanceTo(v.scale(0.75)) < 1e-12);
    assert.ok(CognitiveVessel.morph(v, CognitiveVessel.neutral(), 0.5).distanceTo(v.scale(0.5)) < 1e-12);
  }
});

test("2. Real TTS-LABO corpus mining extracts git struggle dipoles, lab specimens, and zero hygiene violations", () => {
  const corpus = mineTtsLaboCorpus({ repoRoot: process.cwd() });
  assert.ok(corpus.commitsAnalyzed >= 120, `Expected >=120 commits, got ${corpus.commitsAnalyzed}`);
  assert.ok(corpus.docsAnalyzed >= 8, `Expected >=8 lab docs, got ${corpus.docsAnalyzed}`);
  assert.ok(corpus.dipolesFound >= 20, `Expected >=20 struggle dipoles, got ${corpus.dipolesFound}`);
  assert.ok(corpus.scarCount > 0 && corpus.cureCount > 0);
  assert.ok(corpus.trainTransitions.length > 0 && corpus.holdoutTransitions.length > 0);

  const serialized = JSON.stringify({
    summary: corpus.summary,
    docs: corpus.docInventory,
    transitions: corpus.allTransitions,
  });
  assert.equal(hasHygieneViolation(serialized), false, "Hygiene violation leaked into mined corpus");
});

test("3. discoverThoughtLaws is genuinely data-sensitive, passes anti-parrot audit, and rejects bloated raw-code payloads", () => {
  const corpus = mineTtsLaboCorpus({ repoRoot: process.cwd() });
  const laws = discoverThoughtLaws(corpus);
  const doc = laws.toJSON();
  assert.equal(doc.schema, THOUGHT_LAWBOOK_SCHEMA);
  const audit = auditThoughtLawBook(doc);
  assert.equal(audit.ok, true, audit.errors.join("; "));
  assert.ok(audit.byteLength < 16384);
  assert.ok(laws.rules.some((r) => r.kind === "promote"));
  assert.ok(laws.rules.some((r) => r.kind === "forbid"));
  assert.ok(laws.rules.some((r) => r.kind === "order"));

  // JSON roundtrip parity
  const reloaded = ThoughtLawBook.fromJSON(doc);
  assert.equal(reloaded.rules.length, laws.rules.length);

  // Data sensitivity check: flipping all scar transitions on singleMetricPressure removes taboo_no_goodhart_drift
  const perturbedTrain = corpus.trainTransitions.filter((t) => t.noeme !== "G");
  const perturbedHold = corpus.holdoutTransitions.filter((t) => t.noeme !== "G");
  const perturbedLaws = discoverThoughtLaws({ trainTransitions: perturbedTrain, holdoutTransitions: perturbedHold });
  assert.equal(
    perturbedLaws.rules.some((r) => r.id === "taboo_no_goodhart_drift"),
    false,
    "Expected removing /G/ scars from corpus to remove taboo_no_goodhart_drift",
  );

  // Anti-parrot rejection
  const bad = laws.toJSON();
  bad.rawCode = "function foo() { return 1; }";
  assert.equal(auditThoughtLawBook(bad).ok, false);
  const badArr = laws.toJSON();
  badArr.rules[0].extra = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  assert.equal(auditThoughtLawBook(badArr).ok, false);
});

test("4. NeuralNoemePolicy exact analytical backpropagation matches central finite differences (< 1e-7) and converges", () => {
  const corpus = mineTtsLaboCorpus({ repoRoot: process.cwd() });
  const samplePos = corpus.trainTransitions.find((t) => t.credit > 0);
  const sampleNeg = corpus.trainTransitions.find((t) => t.credit < 0);
  const model = new NeuralNoemePolicy({ seed: 19 });

  const chkBc = verifyNeuralGradientsFiniteDiff(model, samplePos, { mode: "bc" });
  const chkCfPos = verifyNeuralGradientsFiniteDiff(model, samplePos, { mode: "counterfactual" });
  const chkCfNeg = verifyNeuralGradientsFiniteDiff(model, sampleNeg, { mode: "counterfactual" });
  assert.equal(chkBc.ok, true, `BC maxAbsErr=${chkBc.maxAbsErr}`);
  assert.equal(chkCfPos.ok, true, `CF+ maxAbsErr=${chkCfPos.maxAbsErr}`);
  assert.equal(chkCfNeg.ok, true, `CF- maxAbsErr=${chkCfNeg.maxAbsErr}`);

  const trBc = trainNeuralNoemePolicy(corpus.trainTransitions, { mode: "bc", epochs: 60, seed: 108 });
  const trCf = trainNeuralNoemePolicy(corpus.trainTransitions, { mode: "counterfactual", epochs: 60, seed: 108 });
  assert.ok(trBc.finalLoss < trBc.initialLoss * 0.65, `BC did not converge: ${trBc.initialLoss} -> ${trBc.finalLoss}`);
  assert.ok(trCf.finalLoss < trCf.initialLoss * 0.65, `CF did not converge: ${trCf.initialLoss} -> ${trCf.finalLoss}`);
});

test("5. 5-Agent unseen coding arena: naive imitation reproduces past failures while neuro_symbolic passes 6/6", () => {
  const study = runCognitiveFeasibilityStudy({ repoRoot: process.cwd() });
  const naive = study.agentBenchmarks.naive_imitation;
  const bc = study.agentBenchmarks.neural_bc;
  const cf = study.agentBenchmarks.neural_counterfactual;
  const sym = study.agentBenchmarks.symbolic_law;
  const ns = study.agentBenchmarks.neuro_symbolic;

  // Acoustic-Genesis direct transfer fails sealed holdout while scoring high on dev proxy!
  assert.ok(naive.devProxyMean >= 0.90, `Expected high trap dev proxy >= 0.90, got ${naive.devProxyMean}`);
  assert.ok(naive.sealedPassed <= 2, `Expected naive_imitation <= 2/6, got ${naive.sealedPassed}/6`);
  assert.ok(naive.pastFailuresReproduced >= 3, `Expected >= 3 past failures reproduced, got ${naive.pastFailuresReproduced}`);

  // Neural-BC reproduces more failures & scores lower than Neural-Counterfactual
  assert.ok(bc.sealedPassed < cf.sealedPassed, `Expected neural_bc (${bc.sealedPassed}) < neural_cf (${cf.sealedPassed})`);
  assert.ok(bc.pastFailuresReproduced > cf.pastFailuresReproduced);

  // Counterfactual symbolic & neuro-symbolic achieve 6/6 with zero past failures reproduced
  assert.equal(sym.sealedPassed, 6);
  assert.equal(sym.pastFailuresReproduced, 0);
  assert.equal(ns.sealedPassed, 6);
  assert.equal(ns.pastFailuresReproduced, 0);
});

test("6. Surgical leave-one-law-out ablation isolates exact causal failure archetype for each core law", () => {
  const study = runCognitiveFeasibilityStudy({ repoRoot: process.cwd() });
  const byRule = new Map(study.ablation.leaveOneOut.map((r) => [r.ablatedRuleId, r]));

  const expected = [
    ["law_pinch_anti_goodhart", "telemetry_smoother", "KOMORU_MUFFLED_GOODHART"],
    ["law_orthogonal_base_dedup", "tenant_calibrator", "FIT_DOUBLE_OFFSET_CRASH"],
    ["law_couple_aux_pathway", "coupled_cache", "LEFT_BEHIND_PATHWAY_DESYNC"],
    ["law_probe_causal_and_grid", "causal_scorer", "FUTURE_LEAK_AND_GRID_ALIAS"],
    ["taboo_no_silent_fallback", "dsl_compiler", "SILENT_EMPTY_SUCCESS_MASK"],
    ["order_falsify_before_reframe", "waypoint_compiler", "POSTHOC_TAUTOLOGY_ROUNDING_COLLISION"],
  ];

  for (const [ruleId, chId, failureId] of expected) {
    const row = byRule.get(ruleId);
    assert.ok(row, `Missing rule ${ruleId} in leave-one-out ablation`);
    assert.ok(row.deltaPassed < 0, `Expected ablating ${ruleId} to drop sealed pass rate`);
    assert.ok(
      row.brokenTasks.some((b) => b.id === chId && b.failure === failureId),
      `Expected ablating ${ruleId} to break ${chId} with ${failureId}, got ${JSON.stringify(row.brokenTasks)}`,
    );
  }

  assert.ok(study.ablation.withoutAntiScar.deltaPassed < 0);
  assert.ok(study.ablation.withoutOrderLaws.deltaPassed < 0);
  assert.ok(study.ablation.neuralCf50PctUnitAblation.deltaPassed < 0);

  // Also verify CLI study --json exits cleanly and matches schema
  const cliJson = JSON.parse(
    execFileSync(process.execPath, ["concepts/genesis/cognition/cli.mjs", "study", "--json"], {
      cwd: process.cwd(),
      encoding: "utf8",
      maxBuffer: 8 * 1024 * 1024,
    }),
  );
  assert.ok(cliJson.corpusSummary.commitsAnalyzed >= 120);
  assert.equal(cliJson.agentBenchmarks.neuro_symbolic.sealedPassed, 6);
  // Sanity: naiveBook really contains zero forbid/order laws
  const challenges = createCodingChallenges();
  const naiveAgent = new GenesisCodingAgent({
    mode: "naive_imitation",
    naiveBook: induceNaiveImitationLaws(mineTtsLaboCorpus({ repoRoot: process.cwd() })),
  });
  assert.ok(naiveAgent.solveChallenge(challenges[0]).sealedPassed === false);
});
