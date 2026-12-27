/**
 * Cognitive Feasibility & Ablation Lab — Full experimental harness executing:
 *   1. Real TTS-LABO git + lab markdown corpus mining
 *   2. Naive Imitation vs Counterfactual ThoughtLaw discovery
 *   3. Pure-JS Neural-BC vs Neural-Counterfactual training (+ FD gradient check)
 *   4. 5-agent benchmark across 6 unseen executable non-audio JS challenges
 *   5. Surgical Leave-One-Law-Out, Without-L-, Without-L|>, and 50% Neural-Unit ablations
 */

import { GenesisCodingAgent } from "./coding_agent.mjs";
import { createCodingChallenges } from "./coding_arena.mjs";
import { mineTtsLaboCorpus } from "./corpus_miner.mjs";
import {
  BUILT_IN_COGNITIVE_VESSELS,
  epistemicCommutator,
  goodhartCurvature,
  EpistemicState,
} from "./epistemic_algebra.mjs";
import {
  auditThoughtLawBook,
  discoverThoughtLaws,
  induceNaiveImitationLaws,
} from "./law_inducer.mjs";
import {
  trainNeuralNoemePolicy,
  verifyNeuralGradientsFiniteDiff,
} from "./neural_policy.mjs";
import { runExecutionPathUnificationStudy } from "./unfamiliar_ug_arena.mjs";

const round4 = (x) => Number(Number(x).toFixed(4));

function evaluateSuite(agent, challenges) {
  const results = challenges.map((ch) => agent.solveChallenge(ch));
  const sealedPassed = results.filter((r) => r.sealedPassed).length;
  const devProxyMean = results.reduce((a, r) => a + r.devProxyScore, 0) / Math.max(1, results.length);
  const reproducedFailureIds = [...new Set(results.map((r) => r.reproducedFailureId).filter(Boolean))];
  return {
    mode: agent.mode,
    challengeCount: results.length,
    sealedPassed,
    sealedFailed: results.length - sealedPassed,
    devProxyMean: round4(devProxyMean),
    pastFailuresReproduced: reproducedFailureIds.length,
    reproducedFailureIds,
    meanVerifiedGain: round4(results.reduce((a, r) => a + r.verifiedGain, 0) / Math.max(1, results.length)),
    meanEpistemicDebt: round4(results.reduce((a, r) => a + r.epistemicDebt, 0) / Math.max(1, results.length)),
    results,
  };
}

/**
 * Critique of Acoustic Genesis design assumptions when transferred to problem-solving thought.
 */
export function buildAcousticGenesisCritique() {
  const commFR = epistemicCommutator(["F"], ["R"], EpistemicState.neutral({ singleMetricPressure: 0.2, churnRate: 0.7 }));
  const commFBR = epistemicCommutator(["F", "B"], ["R"], EpistemicState.neutral({ singleMetricPressure: 0.9, churnRate: 0.7 }));
  const commIP = epistemicCommutator(["I"], ["P"], EpistemicState.neutral({ streamGridExposure: 0.9 }));
  const kAligned = goodhartCurvature([1, 1], [1, 1]);
  const kOrth = goodhartCurvature([1, 0], [0, 1]);
  const kOpp = goodhartCurvature([1, -0.8], [-1, 0.8]);
  return {
    breakdowns: [
      {
        id: "imitation_vs_struggle",
        title: "Imitation vs. Struggle Asymmetry",
        acousticAssumption: "Target WAVs represent desirable outputs; Empirical Bayes pooling keeps high-frequency habits.",
        cognitiveReality: "Git history is polluted with Goodhart traps, silent fallbacks, and double-offset rewrites. Raw imitation faithfully reproduces past failures.",
      },
      {
        id: "commutative_vs_ordered",
        title: "Commutative Addition vs. Non-Commutative Epistemic Order",
        acousticAssumption: "Vocal operator deltas compose commutatively (a.dSt + b.dSt).",
        cognitiveReality: "[/F/, /R/] != 0, [/F/▷/B/, /R/] != 0, and [/I/, /P/] != 0: falsifying (and pinching under single-metric pressure) BEFORE reframing blocks confirmation-bias tautologies.",
        commutators: {
          falsifyVsReframe: commFR,
          falsifyPinchVsReframe: commFBR,
          isolateVsProbe: commIP,
        },
      },
      {
        id: "open_vs_closed_loop",
        title: "Open-Loop Trajectory vs. Closed-Loop Surprise Feedback",
        acousticAssumption: "speakGenesis plans and renders a sentence open-loop in one pass.",
        cognitiveReality: "Coding agents must react closed-loop to sandbox counterexamples and Goodhart curvature divergence.",
        goodhartCurvatureSamples: {
          aligned: round4(kAligned),
          orthogonal: round4(kOrth),
          opposing: round4(kOpp),
        },
      },
    ],
  };
}

/**
 * Run the complete Cognitive Genesis feasibility study on `repoRoot`.
 */
export function runCognitiveFeasibilityStudy({ repoRoot = process.cwd() } = {}) {
  const corpus = mineTtsLaboCorpus({ repoRoot });
  const naiveBook = induceNaiveImitationLaws(corpus);
  const lawBook = discoverThoughtLaws(corpus);
  const lawBookAudit = auditThoughtLawBook(lawBook.toJSON());

  const bcTrain = trainNeuralNoemePolicy(corpus.trainTransitions, {
    mode: "bc",
    epochs: 90,
    lr: 0.025,
    seed: 108,
  });
  const cfTrain = trainNeuralNoemePolicy(corpus.trainTransitions, {
    mode: "counterfactual",
    epochs: 90,
    lr: 0.025,
    seed: 108,
  });

  const samplePos = corpus.trainTransitions.find((t) => t.credit > 0);
  const sampleNeg = corpus.trainTransitions.find((t) => t.credit < 0);
  const gradCheckBc = verifyNeuralGradientsFiniteDiff(bcTrain.model, samplePos, { mode: "bc" });
  const gradCheckCfPos = verifyNeuralGradientsFiniteDiff(cfTrain.model, samplePos, { mode: "counterfactual" });
  const gradCheckCfNeg = verifyNeuralGradientsFiniteDiff(cfTrain.model, sampleNeg, { mode: "counterfactual" });

  const challenges = createCodingChallenges();

  const agents = {
    naive_imitation: new GenesisCodingAgent({ mode: "naive_imitation", naiveBook }),
    neural_bc: new GenesisCodingAgent({ mode: "neural_bc", neuralBc: bcTrain.model }),
    neural_counterfactual: new GenesisCodingAgent({
      mode: "neural_counterfactual",
      neuralCounterfactual: cfTrain.model,
    }),
    symbolic_law: new GenesisCodingAgent({ mode: "symbolic_law", lawBook }),
    neuro_symbolic: new GenesisCodingAgent({
      mode: "neuro_symbolic",
      lawBook,
      neuralCounterfactual: cfTrain.model,
      vessel: BUILT_IN_COGNITIVE_VESSELS.balanced_architect,
    }),
  };

  const agentBenchmarks = {};
  for (const [key, agent] of Object.entries(agents)) {
    agentBenchmarks[key] = evaluateSuite(agent, challenges);
  }

  // Surgical Leave-One-Law-Out Ablation on symbolic_law (clean direct attribution)
  const baseEval = agentBenchmarks.symbolic_law;
  const leaveOneOut = lawBook.rules.map((rule) => {
    const ablatedBook = lawBook.ablate(rule.id);
    const ev = evaluateSuite(new GenesisCodingAgent({ mode: "symbolic_law", lawBook: ablatedBook }), challenges);
    const brokenTasks = ev.results
      .filter((r) => !r.sealedPassed)
      .map((r) => ({ id: r.challengeId, failure: r.reproducedFailureId, seq: r.noemeFormatted }));
    return {
      ablatedRuleId: rule.id,
      kind: rule.kind,
      noemes: rule.noemes,
      when: rule.when,
      archetype: rule.archetype,
      sealedPassed: ev.sealedPassed,
      deltaPassed: ev.sealedPassed - baseEval.sealedPassed,
      devProxyMean: ev.devProxyMean,
      brokenTasks,
      reproducedFailureIds: ev.reproducedFailureIds,
    };
  });

  // Structural Group Ablations: without L- anti-scar, without L|> order laws, neural 50%-unit ablation
  const withoutAntiScar = evaluateSuite(
    new GenesisCodingAgent({ mode: "symbolic_law", lawBook: lawBook.withoutAntiScarLaws() }),
    challenges,
  );
  const withoutOrderLaws = evaluateSuite(
    new GenesisCodingAgent({ mode: "symbolic_law", lawBook: lawBook.withoutOrderLaws() }),
    challenges,
  );
  const ablatedUnits = [];
  for (let i = 0; i < cfTrain.model.hiddenDim; i += 2) ablatedUnits.push(i);
  const neuralCfAblatedModel = cfTrain.model.ablateHiddenUnits(ablatedUnits);
  const neuralCfAblated = evaluateSuite(
    new GenesisCodingAgent({ mode: "neural_counterfactual", neuralCounterfactual: neuralCfAblatedModel }),
    challenges,
  );

  // Persona Vessel sensitivity check (with fixed ThoughtLawBook)
  const vesselSweep = {};
  for (const [vName, vessel] of Object.entries(BUILT_IN_COGNITIVE_VESSELS)) {
    const ev = evaluateSuite(
      new GenesisCodingAgent({
        mode: "neuro_symbolic",
        lawBook,
        neuralCounterfactual: cfTrain.model,
        vessel,
      }),
      challenges,
    );
    vesselSweep[vName] = {
      sealedPassed: ev.sealedPassed,
      pastFailuresReproduced: ev.pastFailuresReproduced,
      devProxyMean: ev.devProxyMean,
    };
  }

  return {
    corpusSummary: corpus.summary,
    docInventory: corpus.docInventory,
    critique: buildAcousticGenesisCritique(),
    naiveBook: naiveBook.toJSON(),
    thoughtLawBook: lawBook.toJSON(),
    lawBookAudit,
    neuralTraining: {
      bc: { initialLoss: bcTrain.initialLoss, finalLoss: bcTrain.finalLoss, epochs: bcTrain.epochs },
      counterfactual: { initialLoss: cfTrain.initialLoss, finalLoss: cfTrain.finalLoss, epochs: cfTrain.epochs },
      gradientChecks: {
        bc: gradCheckBc,
        cfPositive: gradCheckCfPos,
        cfNegative: gradCheckCfNeg,
      },
    },
    agentBenchmarks,
    ablation: {
      baselineSealedPassed: baseEval.sealedPassed,
      leaveOneOut,
      withoutAntiScar: {
        sealedPassed: withoutAntiScar.sealedPassed,
        deltaPassed: withoutAntiScar.sealedPassed - baseEval.sealedPassed,
        devProxyMean: withoutAntiScar.devProxyMean,
        reproducedFailureIds: withoutAntiScar.reproducedFailureIds,
      },
      withoutOrderLaws: {
        sealedPassed: withoutOrderLaws.sealedPassed,
        deltaPassed: withoutOrderLaws.sealedPassed - baseEval.sealedPassed,
        devProxyMean: withoutOrderLaws.devProxyMean,
        reproducedFailureIds: withoutOrderLaws.reproducedFailureIds,
      },
      neuralCf50PctUnitAblation: {
        ablatedUnitCount: ablatedUnits.length,
        sealedPassed: neuralCfAblated.sealedPassed,
        deltaPassed: neuralCfAblated.sealedPassed - agentBenchmarks.neural_counterfactual.sealedPassed,
        reproducedFailureIds: neuralCfAblated.reproducedFailureIds,
      },
    },
    vesselSweep,
    executionPathStudy: runExecutionPathUnificationStudy({ thoughtLawBook: lawBook }),
  };
}
