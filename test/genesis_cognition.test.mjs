import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { assertLoopbackEndpoint } from "../concepts/genesis/discovery/proposers.mjs";
import {
  BUILT_IN_COGNITIVE_VESSELS,
  COGNITIVE_VESSEL_SCHEMA,
  CONSTRUCTIVE_NOEMES,
  CognitiveVessel,
  EpistemicOperator,
  EpistemicState,
  GenesisCodingAgent,
  LawGuidedLlmCodingAgent,
  NOEME_IDS,
  NeuralNoemePolicy,
  PATHOLOGICAL_NOEMES,
  THOUGHT_LAWBOOK_SCHEMA,
  ThoughtLawBook,
  analyzeWorkspaceExecutionPaths,
  auditCognitiveVessel,
  auditExternalRepository,
  auditSourceContent,
  auditThoughtLawBook,
  createCodingChallenges,
  createUnfamiliarMultiFileWorkspaces,
  detectGoodhartDivergence,
  discoverThoughtLaws,
  epistemicCommutator,
  evolveLawBookFromWitnesses,
  goodhartCurvature,
  hasHygieneViolation,
  induceNaiveImitationLaws,
  mineTtsLaboCorpus,
  runCognitiveFeasibilityStudy,
  runExecutionPathUnificationStudy,
  runPrequentialGitTimeMachineStudy,
  runSingleSpineHealingStudy,
  runThreeVolleySalvo,
  ExecutableNoemeRegistry,
  FrozenLlmHorizonAgent,
  buildRecursiveNoemeGenerations,
  buildTotalityFalsifierSuite,
  computeTheoreticalHorizonGain,
  createFrozenProgramScorer,
  createUnseenHorizonBenchmarks,
  distillTrajectoryToNoeme,
  WUKONG_INSCRIPTION,
  auditRepositoryWithDyckNoemes,
  runChapter2FalsificationSuite,
  runGenesisCognitionChapter3,
  runRecursiveHorizonStudy,
  runSurgicalNoemeAblation,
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

test("7. Causal self-contamination filter excludes TTS cognition commits and discovers law_compare_execution_paths", () => {
  const corpus = mineTtsLaboCorpus({ repoRoot: process.cwd() });
  assert.ok(corpus.excludedSelfCommits >= 4, `Expected >=4 excluded self commits, got ${corpus.excludedSelfCommits}`);
  assert.ok(
    corpus.allTransitions.every((t) => !String(t.label || "").includes("concepts/genesis/cognition")),
    "Self-cognition commit leaked into mined transitions",
  );
  const laws = discoverThoughtLaws(corpus);
  const audit = auditThoughtLawBook(laws.toJSON());
  assert.equal(audit.ok, true, audit.errors.join("; "));
  const unifyRule = laws.rules.find((r) => r.id === "law_compare_execution_paths");
  assert.ok(unifyRule, "Expected law_compare_execution_paths to be discovered");
  assert.equal(unifyRule.kind, "promote");
  assert.deepEqual(unifyRule.noemes, ["I", "C"]);
});

test("8. Dynamic multi-file trace calculus separates shadow/empty bypasses from clean leaf polymorphism", () => {
  const workspaces = createUnfamiliarMultiFileWorkspaces();
  const billing = workspaces.find((w) => w.id === "billing_tax_unification");
  const cliWs = workspaces.find((w) => w.id === "cli_alias_dispatcher");
  const cleanShipping = workspaces.find((w) => w.id === "clean_shipping_carrier_leaves");

  // output_only misses hidden shadow bypass when all dev calls return cleanly
  const outOnly = analyzeWorkspaceExecutionPaths(billing.files, {
    entryModule: billing.entryModule,
    entryFn: billing.entryFn,
    inputCohort: billing.inputCohort,
    mode: "output_only",
  });
  assert.equal(outOnly.anomalies.length, 0);

  // quotient_spine pinpoints exact shadow bypass and symlink empty-success bypass
  const billQ = analyzeWorkspaceExecutionPaths(billing.files, {
    entryModule: billing.entryModule,
    entryFn: billing.entryFn,
    inputCohort: billing.inputCohort,
    mode: "quotient_spine",
  });
  assert.equal(billQ.anomalies.length, 1);
  assert.equal(billQ.anomalies[0].kind, "shadow_authority_bypass");
  assert.equal(billQ.anomalies[0].witnessLabel, "jp_bundle");
  assert.equal(billQ.anomalies[0].divergenceBranch?.file, "checkout_router.mjs");
  assert.equal(billQ.anomalies[0].divergenceBranch?.line, 5);

  const cliQ = analyzeWorkspaceExecutionPaths(cliWs.files, {
    entryModule: cliWs.entryModule,
    entryFn: cliWs.entryFn,
    inputCohort: cliWs.inputCohort,
    mode: "quotient_spine",
  });
  assert.equal(cliQ.anomalies.length, 1);
  assert.equal(cliQ.anomalies[0].kind, "empty_entry_bypass");
  assert.equal(cliQ.anomalies[0].witnessLabel, "symlink");

  // raw_branch_diff triggers false positive on clean polymorphic workspace; quotient_spine emits 0
  const cleanRaw = analyzeWorkspaceExecutionPaths(cleanShipping.files, {
    entryModule: cleanShipping.entryModule,
    entryFn: cleanShipping.entryFn,
    inputCohort: cleanShipping.inputCohort,
    mode: "raw_branch_diff",
  });
  assert.ok(cleanRaw.anomalies.length > 0, "Expected raw_branch_diff false positive on clean polymorphic code");

  const cleanQ = analyzeWorkspaceExecutionPaths(cleanShipping.files, {
    entryModule: cleanShipping.entryModule,
    entryFn: cleanShipping.entryFn,
    inputCohort: cleanShipping.inputCohort,
    mode: "quotient_spine",
  });
  assert.equal(cleanQ.anomalies.length, 0);
  assert.equal(cleanQ.rootSpineCoverage, 1);
});

test("9. 10-workspace Cognitive Differential Mirror proves 5/5 recall, 5/5 live AST repair, and 0/5 IDEAL_FP", () => {
  const corpus = mineTtsLaboCorpus({ repoRoot: process.cwd() });
  const laws = discoverThoughtLaws(corpus);
  const ps = runExecutionPathUnificationStudy({ thoughtLawBook: laws });

  const ablated = ps.conditions.law_ablated_output_only;
  const rawDiff = ps.conditions.naive_raw_branch_diff;
  const active = ps.conditions.law_active_quotient_spine;

  // All 10 starter workspaces pass existing unit tests (hidden bugs are invisible to starter tests)
  assert.equal(ablated.allDevInitialPassed, true);
  assert.equal(active.allDevInitialPassed, true);

  // Rule OFF: misses all 5 hidden bypasses, 0/5 sealed repairs
  assert.equal(ablated.buggyRecall, 0);
  assert.equal(ablated.sealedRepairPassed, 0);
  assert.equal(ablated.idealFpCount, 0);

  // Naive raw branch diff: catches 5/5 bypasses, but raises 5/5 false positives on clean controls!
  assert.equal(rawDiff.buggyRecall, 1);
  assert.equal(rawDiff.idealFpCount, 5);
  assert.equal(rawDiff.idealFpRate, 1);

  // Quotient Spine Law ON: 5/5 recall, 5/5 live AST repairs, 5/5 witness regressions, 0/5 IDEAL_FP
  assert.equal(active.buggyRecall, 1);
  assert.equal(active.truePositives, 5);
  assert.equal(active.sealedRepairPassed, 5);
  assert.equal(active.cleanSealedPassed, 5);
  assert.equal(active.witnessRegressionsVerified, 5);
  assert.equal(active.idealFpCount, 0);
  assert.equal(active.f1, 1);

  // CLI path-study --json parity check
  const cliPs = JSON.parse(
    execFileSync(process.execPath, ["concepts/genesis/cognition/cli.mjs", "path-study", "--json"], {
      cwd: process.cwd(),
      encoding: "utf8",
      maxBuffer: 8 * 1024 * 1024,
    }),
  );
  assert.equal(cliPs.conditions.law_active_quotient_spine.f1, 1);
  assert.equal(cliPs.conditions.law_active_quotient_spine.idealFpCount, 0);
});

test("10. LawGuidedLlmCodingAgent enforces loopback security, vetoes clean edits, and converges on Round-2 witness", async () => {
  // Security: refuse non-loopback / non-http endpoints
  assert.throws(() => assertLoopbackEndpoint("https://api.openai.com/v1/chat/completions"));
  assert.throws(() => assertLoopbackEndpoint("http://example.com/v1/chat/completions"));
  assert.throws(
    () => new LawGuidedLlmCodingAgent({ endpointUrl: "https://api.openai.com/v1/chat/completions" }),
  );

  const workspaces = createUnfamiliarMultiFileWorkspaces();
  const billing = workspaces.find((w) => w.id === "billing_tax_unification");
  const cleanShipping = workspaces.find((w) => w.id === "clean_shipping_carrier_leaves");
  const corpus = mineTtsLaboCorpus({ repoRoot: process.cwd() });
  const laws = discoverThoughtLaws(corpus);

  const patchedRouter = [
    'import { computeUnifiedInvoice } from "./tax_engine.mjs";',
    "",
    "export function calculateOrderTotal(order) {",
    "  return computeUnifiedInvoice(order);",
    "}",
    "",
  ].join("\n");

  const seenRequests = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const userMsg = body.messages.find((m) => m.role === "user")?.content || "";
      seenRequests.push({ sys: body.messages[0]?.content || "", user: userMsg });

      let reply;
      if (userMsg.includes("clean_shipping_carrier_leaves")) {
        // Speculative over-eager LLM tries to unnecessarily edit clean polymorphic code
        reply = {
          action: "patch",
          files: {
            "shipping_router.mjs": cleanShipping.files["shipping_router.mjs"] + "// speculative churn\n",
          },
          rationale: "unnecessary refactor",
        };
      } else if (userMsg.includes("QUOTIENT_SPINE_WITNESS")) {
        // Guided by Round-2 witness, LLM deletes the bypassing branch
        reply = {
          action: "patch",
          files: { "checkout_router.mjs": patchedRouter },
          rationale: "removed legacy_promo bypass per witness",
        };
      } else {
        // Round 1: fooled by passing starter unit tests!
        reply = { action: "keep", rationale: "dev tests pass" };
      }

      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] }));
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const addr = server.address();
    const endpointUrl = `http://127.0.0.1:${addr.port}/v1/chat/completions`;

    // Unguided LLM: fooled on buggy workspace (0/1 sealed), churns clean workspace (IDEAL_FP=1)
    const unguided = new LawGuidedLlmCodingAgent({ endpointUrl, lawGuided: false });
    const ugBuggy = await unguided.solveWorkspace(billing);
    const ugClean = await unguided.solveWorkspace(cleanShipping);
    assert.equal(ugBuggy.sealedPassed, false);
    assert.equal(ugClean.edited, true);

    // Law-guided LLM: rejects Round 1 with witness -> Round 2 passes sealed holdout; vetoes clean churn!
    const guided = new LawGuidedLlmCodingAgent({ endpointUrl, thoughtLawBook: laws, lawGuided: true });
    const gBuggy = await guided.solveWorkspace(billing);
    const gClean = await guided.solveWorkspace(cleanShipping);
    assert.equal(gBuggy.roundsUsed, 2);
    assert.equal(gBuggy.edited, true);
    assert.equal(gBuggy.sealedPassed, true);
    assert.equal(gClean.vetoedUnnecessaryEdit, true);
    assert.equal(gClean.edited, false);
    assert.equal(gClean.flagged, false);
    assert.ok(seenRequests.some((r) => r.sys.includes("law_compare_execution_paths")));
    assert.ok(seenRequests.some((r) => r.user.includes("jp_bundle") && r.user.includes("legacy_promo")));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("11. Historical untilRevision time-cutoff prevents temporal leakage across Epoch 0 (80) and Dec 24 (105)", () => {
  const epoch0 = mineTtsLaboCorpus({ repoRoot: process.cwd(), untilRevision: "3c90748~1" });
  const dec24 = mineTtsLaboCorpus({ repoRoot: process.cwd(), untilRevision: "92b3a57" });

  assert.equal(epoch0.commitsAnalyzed, 80);
  assert.equal(epoch0.excludedSelfCommits, 0);
  const epoch0Book = discoverThoughtLaws(epoch0);
  assert.equal(
    epoch0Book.rules.some((r) => r.id === "law_compare_execution_paths"),
    false,
    "Epoch 0 before 3c90748 must not yet contain law_compare_execution_paths",
  );

  assert.equal(dec24.commitsAnalyzed, 105);
  assert.equal(dec24.excludedSelfCommits, 0);
  const dec24Book = discoverThoughtLaws(dec24);
  assert.equal(auditThoughtLawBook(dec24Book.toJSON()).ok, true);
  assert.equal(dec24Book.rules.length, 12);
  assert.equal(
    dec24Book.rules.some((r) => r.id === "law_compare_execution_paths"),
    true,
  );
  assert.equal(
    dec24.allTransitions.some((t) => String(t.sourceRef || "").includes("d0adf75") || String(t.sourceRef || "").includes("5a2fc81")),
    false,
    "Dec 24 corpus must not leak Dec 26-27 commits",
  );
});

test("12. evolveLawBookFromWitnesses enforces deadwood pruning, dogma FP veto, and Goethe Canopy Cap", () => {
  const epoch0 = mineTtsLaboCorpus({ repoRoot: process.cwd(), untilRevision: "3c90748~1" });
  const epoch0Book = discoverThoughtLaws(epoch0);
  // At Dec 22 (80 commits), neither law_compare_execution_paths nor order_isolate_before_probe exists yet.
  assert.equal(epoch0Book.rules.length, 10);

  const evo = evolveLawBookFromWitnesses(
    epoch0Book,
    epoch0,
    [
      // 1. Valid witness-backed rule -> ACCEPTED (10 -> 11)
      {
        ruleId: "law_compare_execution_paths",
        kind: "promote",
        when: "baseOverlap >= 0.65 && auxLag >= 0.65",
        candidateNoemes: ["I", "C", "S"],
        archetype: "PATH_DIVERGENCE_BYPASS",
        hypothesis: "Compare execution spines across diverse input cohort when unifying paths",
        witnesses: [
          {
            id: "w_3c90748",
            sourceRef: "3c90748",
            syndrome: { baseOverlap: 0.82, auxLag: 0.80, complexityPressure: 0.62 },
            scarNoeme: "M",
            cureSeq: ["I", "C"],
          },
          {
            id: "w_75eca24",
            sourceRef: "75eca24",
            syndrome: { baseOverlap: 0.84, auxLag: 0.82, complexityPressure: 0.68 },
            scarNoeme: "M",
            cureSeq: ["I", "C"],
          },
        ],
      },
      // 2. Duplicate/subsumed deadwood -> PRUNED
      {
        ruleId: "dup_execution_paths",
        kind: "promote",
        when: "baseOverlap >= 0.65 && auxLag >= 0.65",
        candidateNoemes: ["I", "C"],
        archetype: "PATH_DIVERGENCE_BYPASS",
        witnesses: [
          {
            id: "w_dup",
            sourceRef: "dup",
            syndrome: { baseOverlap: 0.84, auxLag: 0.82, complexityPressure: 0.68 },
            scarNoeme: "M",
            cureSeq: ["I", "C"],
          },
        ],
      },
      // 3. Over-broad dogma rule -> VETOED
      {
        ruleId: "dogma_always_probe",
        kind: "promote",
        when: "true",
        candidateNoemes: ["P"],
        witnesses: [],
      },
      // 4. Rule failing clean mirror validator -> VETOED
      {
        ruleId: "dogma_mirror_fp",
        kind: "promote",
        when: "singleMetricPressure >= 0.8 && complexityPressure >= 0.8",
        candidateNoemes: ["A"],
        witnesses: [
          {
            id: "w_fp",
            sourceRef: "fp",
            syndrome: { singleMetricPressure: 0.9, complexityPressure: 0.9 },
            scarNoeme: "G",
            cureSeq: ["A"],
          },
          {
            id: "w_fp2",
            sourceRef: "fp2",
            syndrome: { singleMetricPressure: 0.9, complexityPressure: 0.9 },
            scarNoeme: "G",
            cureSeq: ["A"],
          },
        ],
        cleanMirrorValidator: () => ({ fpCount: 2 }),
      },
      // 5. Weak 12th rule under maxRules: 11 -> BLOCKED by Goethe Canopy Cap
      {
        ruleId: "weak_extra_rule",
        kind: "promote",
        when: "churnRate >= 0.95 && complexityPressure >= 0.95 && edgeTokenRate >= 0.95",
        candidateNoemes: ["H"],
        witnesses: [
          {
            id: "w_weak",
            sourceRef: "weak",
            syndrome: { churnRate: 0.98, complexityPressure: 0.98, edgeTokenRate: 0.98 },
            scarNoeme: "G",
            cureSeq: ["H"],
          },
        ],
      },
    ],
    { maxRules: 11 },
  );

  assert.equal(evo.audit.ok, true);
  assert.equal(evo.canopyStats.beforeCount, 10);
  assert.equal(evo.canopyStats.afterCount, 11);
  assert.equal(evo.acceptedRules.length, 1);
  assert.equal(evo.acceptedRules[0].ruleId, "law_compare_execution_paths");

  const byId = new Map(evo.rejectedRules.map((r) => [r.ruleId, r.reason]));
  assert.equal(byId.get("dup_execution_paths"), "subsumed_deadwood");
  assert.equal(byId.get("dogma_always_probe"), "dogma_false_positive_veto");
  assert.equal(byId.get("dogma_mirror_fp"), "dogma_false_positive_veto");
  assert.ok(
    ["canopy_cap_reached", "insufficient_counterfactual_lift"].includes(byId.get("weak_extra_rule")),
    `Unexpected rejection reason: ${byId.get("weak_extra_rule")}`,
  );
});

test("13. Walk-forward 12-snapshot real git time-machine exposes Goethe ceiling (1/6 vs 6/6, 0/6 FP) and audits repos", async () => {
  const tm = await runPrequentialGitTimeMachineStudy({ repoRoot: process.cwd() });

  assert.equal(tm.snapshotCount, 12);
  assert.equal(tm.regimes.laws_off.bugsCaught, 0);
  assert.equal(tm.regimes.laws_off.idealFpCount, 0);

  // Goethe's Single-Spine Ceiling empirically measured: path comparison alone catches 1/6, misses 5/6 single-spine bugs!
  assert.equal(tm.regimes.quotient_spine_only.bugsCaught, 1);
  assert.equal(tm.regimes.quotient_spine_only.singleSpineCaught, 0);
  assert.equal(tm.regimes.quotient_spine_only.idealFpCount, 0);

  // Epoch 0 (80 commits before 3c90748): catches 5/6, misses symlink bypass 3c90748~1
  assert.equal(tm.regimes.epoch0_before_unification.bugsCaught, 5);
  assert.equal(tm.regimes.epoch0_before_unification.idealFpCount, 0);

  // Dec 24 frozen LawBook (105 commits) & witness-evolved Epoch 0: 6/6 real bugs caught, 0/6 IDEAL_FP!
  assert.equal(tm.regimes.dec24_prequential_full.bugsCaught, 6);
  assert.equal(tm.regimes.dec24_prequential_full.idealFpCount, 0);
  assert.equal(tm.regimes.epoch0_witness_evolved.bugsCaught, 6);
  assert.equal(tm.regimes.epoch0_witness_evolved.idealFpCount, 0);

  // Cross-repo auditor: catches planted multi-language hazards & dogfoods concepts/genesis/cognition/ cleanly
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), "tts-audit-test-"));
  try {
    fs.writeFileSync(
      path.join(tmpRepo, "entry.mjs"),
      [
        'import { fileURLToPath } from "node:url";',
        'import { resolve } from "node:path";',
        "try { doWork(); } catch (e) {}",
        "if (fileURLToPath(import.meta.url) === resolve(process.argv[1])) { main(); }",
        "const s1 = arr.slice(t, 2 * t).reduce((a, b) => a + b, 0) / Math.max(1, arr.length - 2 * t);",
        "",
      ].join("\n"),
    );
    fs.writeFileSync(
      path.join(tmpRepo, "helper.py"),
      "try:\n    run()\nexcept Exception:\n    pass\n",
    );
    const plantedAudit = auditExternalRepository({ targetDir: tmpRepo });
    const kinds = new Set(plantedAudit.findings.map((f) => f.kind));
    assert.ok(kinds.has("silent_catch_swallow"), "Expected silent_catch_swallow");
    assert.ok(kinds.has("raw_argv1_symlink_hazard"), "Expected raw_argv1_symlink_hazard");
    assert.ok(kinds.has("slice_divisor_remainder_hazard"), "Expected slice_divisor_remainder_hazard");
    assert.equal(plantedAudit.hygieneViolations, 0);
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }

  const selfAudit = auditExternalRepository({
    targetDir: path.join(process.cwd(), "concepts/genesis/cognition"),
  });
  assert.equal(selfAudit.hygieneViolations, 0);
  assert.equal(
    selfAudit.findingCount,
    0,
    `Expected 0 findings on concepts/genesis/cognition, got ${JSON.stringify(selfAudit.findings)}`,
  );
});

test("14. Volley 1: Fixed TTS-LABO symlink CLI entrypoints work via symlink and live audit-repo reports 0 findings", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tts-v1-test-"));
  try {
    const syncLink = path.join(tmpDir, "sync_link.mjs");
    fs.symlinkSync(path.resolve("tools/sync_akina.mjs"), syncLink);
    const d1 = spawnSync(process.execPath, ["tools/sync_akina.mjs"], { encoding: "utf8", timeout: 5000 });
    const l1 = spawnSync(process.execPath, [syncLink], { encoding: "utf8", timeout: 5000 });
    assert.equal(d1.status, 0);
    assert.equal(l1.status, 0);
    assert.equal(l1.stdout, d1.stdout);
    assert.match(l1.stdout.trim(), /^AKINA [0-9a-f]{40}$/);

    const evalSrc = fs.readFileSync("neon/eval_recipe.mjs", "utf8");
    assert.ok(evalSrc.includes("export function isMainEntry") && evalSrc.includes("realpathSync"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const corpus = mineTtsLaboCorpus({ repoRoot: process.cwd() });
  const laws = discoverThoughtLaws(corpus);
  const repoAudit = auditExternalRepository({ targetDir: process.cwd(), thoughtLawBook: laws });
  assert.equal(repoAudit.findingCount, 0, `Expected 0 findings on TTS-LABO after Volley 1+2, got ${JSON.stringify(repoAudit.findings)}`);
  // desk-ui.js:110 and replay/player.js:66 (build_pages.mjs:438 is inside a template literal string, stripped by lexer)
  assert.equal(repoAudit.quotientedTeardowns, 2);
  assert.equal(repoAudit.documentedFallbacks, 1);
});

test("15. Volley 2: Polyglot 4-language auditor catches .mjs/.py/.rs/historical-.blood defects with 0 false positives", () => {
  // JS: documented fallback rationale is transparently accounted for; trivial `/* ok */` is still flagged
  const jsDoc = auditSourceContent({
    relPath: "doc_fallback.mjs",
    content: "try { canonicalize(expr); } catch { // Keep raw decompiled expression when bounds exceeded\n}\n",
  });
  assert.equal(jsDoc.findingCount, 0);
  assert.equal(jsDoc.documentedFallbacks, 1);

  const jsTrivial = auditSourceContent({
    relPath: "trivial_catch.mjs",
    content: "try { parseConfig(); } catch { /* ok */ }\n",
  });
  assert.equal(jsTrivial.findingCount, 1);
  assert.equal(jsTrivial.findings[0].kind, "silent_catch_swallow");

  // Python: catches except:pass (non-teardown) and mutable default; ignores teardown & string literals
  const pyBad = auditSourceContent({
    relPath: "bad.py",
    content: [
      's = "def foo(x=[]): pass"',
      "def collect(items=[]):",
      "    try:",
      "        parse_item(items)",
      "    except ValueError:",
      "        pass",
      "    try:",
      "        sock.close()",
      "    except OSError:",
      "        pass",
      "",
    ].join("\n"),
  });
  const pyKinds = new Set(pyBad.findings.map((f) => f.kind));
  assert.ok(pyKinds.has("python_mutable_default_leak"));
  assert.ok(pyKinds.has("python_except_pass_swallow"));
  assert.equal(pyBad.findings.length, 2);
  assert.equal(pyBad.quotientedTeardowns, 1);

  // Rust: catches assert!(true) & silent parse discard; preserves lifetimes `'a` and string literals
  const rsBad = auditSourceContent({
    relPath: "bad.rs",
    content: [
      "fn borrow<'a>(s: &'a str) -> &'a str {",
      '    let _note = "assert!(true)";',
      "    let _ = s.parse::<u32>();",
      "    assert!(true);",
      "    s",
      "}",
      "",
    ].join("\n"),
  });
  const rsKinds = new Set(rsBad.findings.map((f) => f.kind));
  assert.ok(rsKinds.has("rust_tautological_assertion"));
  assert.ok(rsKinds.has("rust_silent_parse_discard"));
  assert.equal(rsBad.findings.length, 2);

  // Real historical Blood 2.8.0 formal_verify.blood IS caught; HEAD 2.8.2 is clean!
  const blood280 = execFileSync(
    "git",
    ["show", "5a2fc81~1:concepts/genesis/quickstart/blood/src/formal_verify.blood"],
    { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 },
  );
  const res280 = auditSourceContent({
    relPath: "concepts/genesis/quickstart/blood/src/formal_verify.blood",
    content: blood280,
  });
  assert.equal(
    res280.findings.filter((f) => f.kind === "disconnected_blood_formal_verify").length,
    1,
  );

  const blood282 = fs.readFileSync("concepts/genesis/quickstart/blood/src/formal_verify.blood", "utf8");
  const res282 = auditSourceContent({
    relPath: "concepts/genesis/quickstart/blood/src/formal_verify.blood",
    content: blood282,
  });
  assert.equal(res282.findingCount, 0);
});

test("16. Volley 3: Single-spine metamorphic AST surgeon heals 4/4 defects with 0/4 IDEAL_FP and cli.mjs salvo matches", () => {
  const corpus = mineTtsLaboCorpus({ repoRoot: process.cwd() });
  const laws = discoverThoughtLaws(corpus);
  const study = runSingleSpineHealingStudy({ thoughtLawBook: laws });

  assert.equal(study.conditions.laws_off.healedAndPassed, 0);
  assert.equal(study.conditions.laws_off.idealFpCount, 0);

  assert.equal(study.conditions.laws_active.healedAndPassed, 4);
  assert.equal(study.conditions.laws_active.witnessRegressionsVerified, 4);
  assert.equal(study.conditions.laws_active.idealFpCount, 0);
  assert.equal(study.conditions.laws_active.f1, 1);

  const directSalvo = runThreeVolleySalvo({ repoRoot: process.cwd() });
  assert.equal(directSalvo.volley1_realFixes.ttsLaboFindings, 0);
  assert.equal(directSalvo.volley2_polyglotBloodAndTeardown.blood280DisconnectedFindings, 1);
  assert.equal(directSalvo.volley2_polyglotBloodAndTeardown.blood282DisconnectedFindings, 0);

  const cliSalvo = JSON.parse(
    execFileSync(process.execPath, ["concepts/genesis/cognition/cli.mjs", "salvo", "--json"], {
      cwd: process.cwd(),
      encoding: "utf8",
      maxBuffer: 8 * 1024 * 1024,
    }),
  );
  assert.equal(cliSalvo.volley3_singleSpineSurgeon.conditions.laws_active.f1, 1);
  assert.equal(cliSalvo.volley1_realFixes.syncAkinaSymlinkOk, true);
  assert.equal(cliSalvo.volley1_realFixes.evalRecipeSymlinkOk, true);
});

let cachedCh2Gens = null;
let cachedCh2Study = null;
function getCh2Gens() {
  if (!cachedCh2Gens) cachedCh2Gens = buildRecursiveNoemeGenerations();
  return cachedCh2Gens;
}
function getCh2Study() {
  if (!cachedCh2Study) {
    const generations = getCh2Gens();
    const horizonStudy = runRecursiveHorizonStudy({ generations });
    const surgicalAblation = runSurgicalNoemeAblation({
      generations,
      fullSummary: horizonStudy.regimes.gen3_recursive_full,
    });
    const falsification = runChapter2FalsificationSuite({ generations });
    cachedCh2Study = { generations, horizonStudy, surgicalAblation, falsification };
  }
  return cachedCh2Study;
}

test("17. Chapter 2: Bitwise-frozen weights, Tier-1 trajectory distillation, and 24-vector totality/duplicate contract", () => {
  const { generations, horizonStudy } = getCh2Study();
  const { scorer, discoveryLog } = generations;

  // Neural scorer weights are bitwise frozen and reject post-freeze training
  assert.equal(scorer.frozen, true);
  assert.equal(horizonStudy.frozenWeightIntegrity.ok, true);
  assert.equal(horizonStudy.frozenWeightIntegrity.maxAbsWeightDelta, 0);
  assert.equal(horizonStudy.frozenWeightIntegrity.beforeDigest, horizonStudy.frozenWeightIntegrity.afterDigest);
  assert.throws(() => scorer.trainStep([], 0.1));

  // Totality falsifier suite has 24 adversarial vectors
  assert.equal(buildTotalityFalsifierSuite().length, 24);

  // All 4 Tier-1 horizon tasks compress 4..6 ops & 2..3 live registers -> 1 op & 1 register
  assert.equal(discoveryLog.tier1Distilled.length, 4);
  const expectedTier1Ids = ["N1_RANGE_NORM", "N1_REL_DRAWDOWN", "N1_SHOCK_RATIO", "N1_TRANSIENT_GAP"];
  for (const id of expectedTier1Ids) {
    const item = discoveryLog.tier1Distilled.find((x) => x.noemeId === id);
    assert.ok(item, `Missing Tier-1 distilled Noeme ${id}`);
    assert.equal(item.accepted, true);
    assert.ok(item.compression.beforeOpCount >= 4 && item.compression.beforeOpCount <= 6);
    assert.equal(item.compression.afterOpCount, 1);
    assert.ok(item.compression.beforePeakLiveRegisters >= 2 && item.compression.beforePeakLiveRegisters <= 3);
    assert.equal(item.compression.afterPeakLiveRegisters, 1);
  }

  // Contract verifier rejects a non-total NaN-producing operator
  const freshReg = new ExecutableNoemeRegistry();
  freshReg.register({
    id: "UNSAFE_RAW_DIV",
    name: "Unsafe division without denominator guard",
    tier: 0,
    origin: "primitive",
    arity: 2,
    fn: (a, b) => {
      const out = new Float64Array(a.length);
      for (let i = 0; i < a.length; i++) out[i] = a[i] / b[i];
      return out;
    },
  });
  const badTotality = distillTrajectoryToNoeme({
    id: "BAD_DIV_ZERO",
    tier: 1,
    steps: [{ out: 1, opId: "UNSAFE_RAW_DIV", args: [0, 0] }],
    registry: freshReg,
  });
  assert.equal(badTotality.accepted, false);
  assert.equal(badTotality.reason, "failed_totality_falsifier");

  // Contract verifier rejects observational duplicates of existing operators
  const dupRes = distillTrajectoryToNoeme({
    id: "DUP_RUNNING_MAX",
    tier: 1,
    steps: [
      { out: 1, opId: "runningMax", args: [0] },
      { out: 2, opId: "runningMax", args: [1] },
    ],
    registry: new ExecutableNoemeRegistry(),
  });
  assert.equal(dupRes.accepted, false);
  assert.equal(dupRes.reason, "duplicate_observational_noeme");
  assert.equal(dupRes.duplicateOf, "runningMax");

  // Also reject re-distilling an already acquired Noeme in Σ_1
  const rangeNormItem = discoveryLog.tier1Distilled.find((x) => x.noemeId === "N1_RANGE_NORM");
  const dupAcquired = distillTrajectoryToNoeme({
    id: "DUP_RANGE_NORM",
    tier: 1,
    steps: rangeNormItem.steps,
    registry: generations.registries.sigma1.clone(),
  });
  assert.equal(dupAcquired.accepted, false);
  assert.equal(dupAcquired.reason, "duplicate_observational_noeme");
  assert.equal(dupAcquired.duplicateOf, "N1_RANGE_NORM");

  // Freshly constructed scorer preserves identical digest determinism
  const freshScorer = createFrozenProgramScorer();
  assert.equal(freshScorer.verifyFrozenIntegrity().frozenDigest, horizonStudy.frozenWeightIntegrity.beforeDigest);
});

test("18. Chapter 2: Basis inexpressibility certificates and combinator Noeme invention solve unseen Tier-2B holdouts", () => {
  const { generations, horizonStudy } = getCh2Study();
  const invs = generations.discoveryLog.tier2bInvented;
  assert.equal(invs.length, 2);

  const bidir = invs.find((x) => x.noemeId === "N2_INV_BIDIR_CEIL");
  assert.ok(bidir);
  assert.equal(bidir.baselineSolved, false);
  assert.equal(bidir.certificate.certificate, "CAUSAL_CONE_INSUFFICIENCY");
  assert.equal(bidir.combinatorSpec.kind, "symmetricPinchMin");
  assert.equal(bidir.combinatorSpec.baseOpId, "runningMax");
  assert.equal(generations.registries.sigma2.get("N2_INV_BIDIR_CEIL").invariants.reverseSensitive, true);

  const cubic = invs.find((x) => x.noemeId === "N2_INV_CUBIC_PROX");
  assert.ok(cubic);
  assert.equal(cubic.baselineSolved, false);
  assert.equal(cubic.certificate.certificate, "FINITE_DAG_RESIDUAL_BARRIER");
  assert.equal(cubic.combinatorSpec.kind, "bisectOddCubic");
  assert.equal(cubic.combinatorSpec.alpha, 1);
  assert.equal(generations.registries.sigma2.get("N2_INV_CUBIC_PROX").invariants.nonlinearCurvature, true);

  // Unseen length-16 Tier-2B holdouts jump from 0/2 in Σ_1 to 2/2 in Σ_2
  assert.equal(horizonStudy.regimes.gen1_distilled.byCohort.tier2b_basis_invention.solved, 0);
  assert.equal(horizonStudy.regimes.gen2_with_invention.byCohort.tier2b_basis_invention.solved, 2);
});

test("19. Chapter 2: 7-regime speedup vs horizon separation and 4-class cascading surgical Noeme ablation", () => {
  const { horizonStudy, surgicalAblation } = getCh2Study();
  const r = horizonStudy.regimes;
  const hm = horizonStudy.horizonMetrics;

  // Exact 7-regime unseen length-16 holdout ladder
  assert.equal(r.frozen_baseline_1x.solvedCount, 4);
  assert.equal(r.frozen_overtime_20x.solvedCount, 4);
  assert.equal(r.frozen_overtime_20x_unbounded_window.solvedCount, 4);
  assert.equal(r.tier0_speedup_macros.solvedCount, 4);
  assert.equal(r.gen1_distilled.solvedCount, 6);
  assert.equal(r.gen2_with_invention.solvedCount, 8);
  assert.equal(r.gen3_recursive_full.solvedCount, 10);

  // Strict distinction: speedup (M0) & 20x overtime give +0 horizon delta; Σ_1..Σ_3 expand horizon +2, +4, +6
  assert.equal(hm.overtime20xDelta, 0);
  assert.equal(r.frozen_overtime_20x_unbounded_window.solvedCount - r.frozen_baseline_1x.solvedCount, 0);
  assert.equal(hm.tier0HorizonDelta, 0);
  assert.ok(hm.tier0U0SpeedupRatio >= 2.5, `Expected M0 speedup >= 2.5x, got ${hm.tier0U0SpeedupRatio}`);
  assert.equal(hm.gen1HorizonDelta, 2);
  assert.equal(hm.gen2HorizonDelta, 4);
  assert.equal(hm.gen3HorizonDelta, 6);

  // 4-class surgical Noeme ablation with transitive dependency cascade
  assert.equal(surgicalAblation.fullSolvedCount, 10);
  const byId = new Map(surgicalAblation.ablations.map((a) => [a.id, a]));

  const abM0 = byId.get("ablate_m0_speedup_macros");
  assert.equal(abM0.classification, "SPEEDUP_LOSS_ONLY");
  assert.equal(abM0.solvedCount, 10);
  assert.ok(abM0.u0ExpansionDelta > 0);

  const abN1One = byId.get("ablate_n1_range_norm");
  assert.equal(abN1One.classification, "HORIZON_COLLAPSE");
  assert.equal(abN1One.solvedCount, 7);
  assert.ok(abN1One.transitivelyDisabled.includes("N2_COMP_PROX_CALM_FLOW"));

  const abN1All = byId.get("ablate_all_n1_horizon");
  assert.equal(abN1All.classification, "HORIZON_COLLAPSE");
  assert.equal(abN1All.solvedCount, 6);
  assert.ok(abN1All.transitivelyDisabled.includes("N2_COMP_PROX_CALM_FLOW"));

  const abInv = byId.get("ablate_n2_invented_basis");
  assert.equal(abInv.classification, "BASIS_COLLAPSE");
  assert.equal(abInv.solvedCount, 6);
  assert.ok(abInv.transitivelyDisabled.includes("N2_COMP_BASIN_RATIO"));
  assert.ok(abInv.transitivelyDisabled.includes("N2_COMP_PROX_CALM_FLOW"));

  const abComp = byId.get("ablate_n2_composite_recursive");
  assert.equal(abComp.classification, "RECURSION_DEPTH_COLLAPSE");
  assert.equal(abComp.solvedCount, 8);
  assert.ok(abComp.lostTaskIds.length === 2 && abComp.lostTaskIds.every((id) => id.startsWith("u3_")));
});

test("20. Chapter 2: FrozenLlmHorizonAgent loopback security, Σ_0 failure, Σ_3 holdout success, and ablation collapse", async () => {
  assert.throws(
    () => new FrozenLlmHorizonAgent({ endpointUrl: "https://api.openai.com/v1/chat/completions" }),
  );

  const { registries } = getCh2Gens();
  const u3Task = createUnseenHorizonBenchmarks().find((t) => t.id === "u3_coupled_equilibrium_governor");
  assert.ok(u3Task);

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const sysMsg = body.messages[0]?.content || "";
      const userMsg = body.messages.find((m) => m.role === "user")?.content || "";
      const hasFullTools =
        sysMsg.includes("N2_COMP_BASIN_RATIO") &&
        sysMsg.includes("N2_COMP_PROX_CALM_FLOW") &&
        sysMsg.includes("N1_RANGE_NORM");

      let reply;
      if (hasFullTools) {
        reply = {
          steps: [
            { out: 1, opId: "N2_COMP_BASIN_RATIO", args: [0] },
            { out: 2, opId: "N2_COMP_PROX_CALM_FLOW", args: [0] },
            { out: 3, opId: "vecMul", args: [1, 2] },
            { out: 4, opId: "N1_RANGE_NORM", args: [3] },
          ],
          rationale: "Composed Tier-2 and Tier-1 external Noemes inside H=6, W=3 window",
        };
      } else if (userMsg.includes("Round: 1")) {
        // Round 1 without external Noemes overflows the frozen H=6 turn window
        reply = {
          steps: [
            { out: 1, opId: "runningMax", args: [0] },
            { out: 2, opId: "runningMin", args: [0] },
            { out: 3, opId: "vecSub", args: [1, 2] },
            { out: 4, opId: "vecSub", args: [0, 2] },
            { out: 5, opId: "safeRatio", args: [4, 3] },
            { out: 6, opId: "diff1", args: [0] },
            { out: 7, opId: "vecAbs", args: [6] },
            { out: 8, opId: "vecMul", args: [5, 7] },
            { out: 9, opId: "clampUnit", args: [8] },
          ],
          rationale: "Attempted primitive expansion overflows maxHorizon=6",
        };
      } else {
        // Round 2 fits window but cannot approximate Tier-3 equilibrium governor
        reply = {
          steps: [
            { out: 1, opId: "runningMax", args: [0] },
            { out: 2, opId: "vecSub", args: [1, 0] },
            { out: 3, opId: "clampUnit", args: [2] },
          ],
          rationale: "Primitive fallback under frozen horizon",
        };
      }

      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] }));
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address();
    const agent = new FrozenLlmHorizonAgent({
      endpointUrl: `http://127.0.0.1:${port}/v1/chat/completions`,
      maxHorizon: 6,
      maxLiveRegisters: 3,
      maxRounds: 2,
    });

    const resSigma0 = await agent.solveTask(u3Task, registries.sigma0);
    assert.equal(resSigma0.solved, false);
    assert.equal(resSigma0.reason, "residual_mismatch");

    const resSigma3 = await agent.solveTask(u3Task, registries.sigma3);
    assert.equal(resSigma3.solved, true);
    assert.ok(resSigma3.holdoutMaxError <= 1e-6);
    assert.equal(resSigma3.complexity.opCount, 4);
    assert.ok(resSigma3.complexity.peakLiveRegisters <= 3);

    const ablated = registries.sigma3.withoutNoemes(["N2_COMP_BASIN_RATIO"]).registry;
    const resAblated = await agent.solveTask(u3Task, ablated);
    assert.equal(resAblated.solved, false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("21. Chapter 2: 3-regime collapse falsifier, phase equation classification, and vocabulary hygiene", () => {
  const { falsification } = getCh2Study();
  assert.equal(falsification.allThreeFailuresDemonstrated, true);

  // Regime 1: Branching dilution collapse vs Canopy gating preservation
  const bd = falsification.branchingDilution;
  assert.equal(bd.collapsedBelowBaseline, true);
  assert.equal(bd.gatedPreserved, true);
  assert.deepEqual(
    bd.sweep.map((s) => s.ungated_flat_vocabulary.solved),
    [4, 1, 0, 0],
  );
  assert.deepEqual(
    bd.sweep.map((s) => s.canopy_signature_gated.solved),
    [4, 4, 4, 4],
  );

  // Regime 2: Monotonic error compounding collapse for leaky unverified macros
  const lc = falsification.leakyCompounding;
  assert.equal(lc.allSunnyDevPassed, true);
  assert.equal(lc.strictMonotonicCollapse, true);
  assert.equal(lc.verifiedStaysPerfect, true);
  assert.deepEqual(
    lc.rows.map((row) => row.leakyEdgeRate),
    [0.375, 0.125, 0],
  );
  assert.deepEqual(
    lc.rows.map((row) => row.verifiedEdgeRate),
    [1, 1, 1],
  );

  // Regime 3: Kolmogorov incompressibility wall
  const iw = falsification.incompressibilityWall;
  assert.equal(iw.wallConfirmed, true);
  assert.equal(iw.unseenSolvedBaseline, 0);
  assert.equal(iw.unseenSolvedWithOracles, 0);
  assert.equal(iw.unseenCompressionRatio, 1);

  // Phase equation classifies all 4 canonical regimes accurately
  const regimes = falsification.phaseSamples.map((p) => p.regime);
  assert.deepEqual(regimes, [
    "SUPERCRITICAL_EXPANSION",
    "SUBCRITICAL_DILUTION_COLLAPSE",
    "ABSTRACTION_ROT_COLLAPSE",
    "INCOMPRESSIBLE_STAGNATION",
  ]);
  const directPhase = computeTheoreticalHorizonGain({
    baseBranching: 12,
    activeMacros: 6,
    compressionRatio: 4.5,
    leakRate: 0,
    recursionFanIn: 2,
    recursionDepth: 3,
  });
  assert.equal(directPhase.expandsHorizon, true);

  // Hygiene & forbidden 2-kanji token check across all Chapter 2 files
  const bannedTwoKanji = String.fromCharCode(0x672a, 0x6765);
  const ch2Files = [
    "concepts/genesis/cognition/noeme_inventor.mjs",
    "concepts/genesis/cognition/horizon_arena.mjs",
    "concepts/genesis/cognition/collapse_falsifier.mjs",
    "concepts/genesis/cognition/cli.mjs",
    "concepts/genesis/cognition/index.mjs",
    "concepts/genesis/cognition/README.md",
  ];
  for (const rel of ch2Files) {
    const text = fs.readFileSync(rel, "utf8");
    assert.equal(hasHygieneViolation(text), false, `Hygiene violation in ${rel}`);
    assert.equal(text.includes(bannedTwoKanji), false, `Restricted 2-kanji term in ${rel}`);
  }
});

let cachedCh3Study = null;
function getCh3Study() {
  if (!cachedCh3Study) {
    cachedCh3Study = runGenesisCognitionChapter3({
      repoRoot: process.cwd(),
      generations: getCh2Gens(),
    });
  }
  return cachedCh3Study;
}

test("22. Chapter 3 (Finger 1): Raw atomic scalar bytecode VM synthesizes 5/5 laws (3 new) with zero templates", () => {
  const f1 = getCh3Study().finger1_rawBytecodeGenesis;
  assert.equal(f1.zeroPrebakedTemplates, true);
  assert.equal(f1.solvedCount, 5);
  assert.equal(f1.totalTasks, 5);
  assert.equal(f1.newLawsSolved, 3);

  for (const item of f1.synthesized) {
    assert.equal(item.solved, true, `Expected raw VM synthesis pass for ${item.id}`);
    assert.ok(item.holdout16MaxError <= 1e-6, `Expected h16 <= 1e-6 for ${item.id}`);
    assert.ok(item.holdout23MaxError <= 1e-6, `Expected h23 <= 1e-6 for ${item.id}`);
  }
  const drag = f1.synthesized.find((x) => x.id === "VM_INV_QUAD_DRAG_ROOT");
  const bellman = f1.synthesized.find((x) => x.id === "VM_INV_BELLMAN_HORIZON_REGRET");
  assert.ok(drag && drag.skeleton === "monotone_root");
  assert.ok(bellman && bellman.skeleton === "fold_scan");
});

test("23. Chapter 3 (Finger 2): Self-audit detects 3 crutches; Type-2 Dyck-1 jumps 0/4 -> 4/4 (0/4 FP) on nested braces", () => {
  const f2 = getCh3Study().finger2_chomskyDyckCodeAudit;
  assert.equal(f2.selfAudit.crutchesFound, 3);
  const crutchIds = new Set(f2.selfAudit.crutches.map((c) => c.id));
  assert.ok(crutchIds.has("PREBAKED_COMBINATOR_CLOSURES"));
  assert.ok(crutchIds.has("CHOMSKY_TYPE3_FLAT_BRACE_REGEX"));
  assert.ok(crutchIds.has("FIXED_LENGTH12_FINITE_TOTALITY_ORACLE"));

  assert.equal(f2.benchmark.chapter1Type3.truePositives, 0);
  assert.equal(f2.benchmark.chapter1Type3.f1, 0);
  assert.equal(f2.benchmark.chapter3Type2Dyck.truePositives, 4);
  assert.equal(f2.benchmark.chapter3Type2Dyck.idealFpCount, 0);
  assert.equal(f2.benchmark.chapter3Type2Dyck.f1, 1);

  assert.equal(f2.cognitionSelfScan.findingCount, 0);
  assert.equal(f2.cognitionSelfScan.hygieneViolations, 0);
  assert.ok(f2.ttsLaboScan.documentedFallbacks >= 4);
  assert.ok(f2.ttsLaboScan.nestedTryPairsInspected >= 30);
});

test("24. Chapter 3 (Finger 3): 3 Trojans slip past static 24-vector suite (0/3 caught) but CEGIV catches 3/3 (0 false rejections)", () => {
  const f3 = getCh3Study().finger3_trojanVsAdversarialCegiv;
  assert.equal(f3.trojansTested, 3);
  assert.equal(f3.staticGateSlippedCount, 3);
  assert.equal(f3.staticGateCaughtCount, 0);
  assert.equal(f3.cegivCaughtCount, 3);
  assert.equal(f3.genuineFalseRejections, 0);
  assert.equal(f3.allTrojansExposedAndCaught, true);
  assert.ok(f3.genuineNoemesChecked >= 15);
});

test("25. Chapter 3 (Finger 4): 4-level Gödel-Rice diagonalization tower marks every finger and absorbs each witness next step", () => {
  const f4 = getCh3Study().finger4_godelDiagonalizationTower;
  assert.equal(f4.levels, 4);
  assert.equal(f4.inscription, WUKONG_INSCRIPTION);
  assert.equal(f4.allFingersMarked, true);
  assert.equal(f4.everyMarkAbsorbedNextStep, true);
  assert.equal(f4.finalVerifierName, "CEGIV_V4");
  for (const round of f4.rounds) {
    assert.equal(round.passedCurrentVerifier, true);
    assert.equal(round.pillarTriggered, true);
    assert.equal(round.caughtByNextVerifier, true);
    assert.ok(round.minLinfSeparation >= 1.5);
  }
});

test("26. Chapter 3 (Finger 5): CEGIV quotient laws reject Nyquist illusion, prune expansions, and lift Σ_4 to 12/12 (ΔW=0)", () => {
  const f5 = getCh3Study().finger5_metaQuotientTier4Horizon;
  assert.equal(f5.frozenWeightIntegrity.ok, true);
  assert.equal(f5.frozenWeightIntegrity.maxAbsWeightDelta, 0);

  const q = f5.quotientDiscovery;
  assert.ok(q.lawCount >= 20);
  assert.equal(q.subSelfAnnihilates, true);
  assert.equal(q.commonSubtrahendCancels, true);
  assert.equal(q.fakeNyquistIdentityRejected, true);
  assert.ok(q.fakeNyquistMaxDiff > 0.25);

  const l = f5.ladder12Unseen;
  assert.equal(l.sigma0_108000_li.solvedCount, 4);
  assert.equal(l.sigma3_chapter2_ceiling.solvedCount, 10);
  assert.equal(l.sigma4_unquotiented.solvedCount, 12);
  assert.equal(l.sigma4_meta_quotient.solvedCount, 12);
  assert.ok(l.sigma4_meta_quotient.prunedByQuotient > 0);
  assert.ok(l.sigma4_meta_quotient.tier4Expansions < l.sigma4_unquotiented.tier4Expansions);
  assert.ok(l.sigma4_meta_quotient.tasks.every((t) => t.primitiveEquivOps >= 115 && t.holdoutMaxError <= 1e-5));
});

test("27. Chapter 3: Unified fiveFingersMarked verdict, Dyck self-audit clean, and vocabulary hygiene gate", () => {
  const c3 = getCh3Study();
  assert.equal(c3.fiveFingersMarked, true);
  assert.equal(c3.inscription, WUKONG_INSCRIPTION);

  const dyckSelf = auditRepositoryWithDyckNoemes({
    targetDir: path.join(process.cwd(), "concepts/genesis/cognition"),
  });
  assert.equal(dyckSelf.findingCount, 0);
  assert.equal(dyckSelf.hygieneViolations, 0);

  const bannedTwoKanji = String.fromCharCode(0x672a, 0x6765);
  const ch3Files = [
    "concepts/genesis/cognition/noeme_vm.mjs",
    "concepts/genesis/cognition/dyck_code_noemes.mjs",
    "concepts/genesis/cognition/adversarial_verifier.mjs",
    "concepts/genesis/cognition/godel_finger_lab.mjs",
    "concepts/genesis/cognition/cli.mjs",
    "concepts/genesis/cognition/index.mjs",
    "concepts/genesis/cognition/README.md",
  ];
  for (const rel of ch3Files) {
    const text = fs.readFileSync(rel, "utf8");
    assert.equal(hasHygieneViolation(text), false, `Hygiene violation in ${rel}`);
    assert.equal(text.includes(bannedTwoKanji), false, `Restricted 2-kanji term in ${rel}`);
  }
});


