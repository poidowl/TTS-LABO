/**
 * Closed-Loop Cognitive Coding Agent — Applies discovered ThoughtLaws, NeuralNoemePolicy,
 * and optional CognitiveVessel priors across the 6 unseen non-audio coding challenges.
 *
 * Supported paradigms:
 *   - naive_imitation      : Acoustic-Genesis analogue (frequency pooling, no L-, no L|>)
 *   - neural_bc            : Pure neural Behavioral Cloning (absorbs negative scars!)
 *   - neural_counterfactual: Pure neural unlikelihood + credit-weighted policy-value net
 *   - symbolic_law         : Counterfactual ThoughtLawBook (L+ promote, L- forbid, L|> order)
 *   - neuro_symbolic       : Combined Neural-Counterfactual + ThoughtLawBook + CognitiveVessel
 */

import {
  BUILT_IN_COGNITIVE_VESSELS,
  EpistemicOperator,
  EpistemicState,
} from "./epistemic_algebra.mjs";
import { CONSTRUCTIVE_NOEMES, NOEME_IDS, PATHOLOGICAL_NOEMES, formatNoemeSequence } from "./noemes.mjs";
import { joinsEvidence, musubu } from "./shinwa.mjs";

const round4 = (x) => Number(Number(x).toFixed(4));

function selectPatchForNoeme(challenge, noemeId, gates, trace) {
  switch (challenge.id) {
    case "telemetry_smoother":
      if (noemeId === "G") return "trap_muffle";
      if (noemeId === "B" && gates.falsifierArmed >= 0.5) return "fix_pinched";
      if (noemeId === "R" && gates.falsifierArmed >= 0.5 && gates.pinchArmed >= 0.5) return "fix_pinched";
      if (noemeId === "R") return "trap_muffle";
      return null;

    case "tenant_calibrator":
      if (noemeId === "D") return "trap_double_offset";
      if (noemeId === "S" && gates.isolated >= 0.5) return "fix_orthogonal";
      if (noemeId === "S" || noemeId === "R") return "trap_double_offset";
      return null;

    case "coupled_cache":
      if (noemeId === "G") return "trap_lagging";
      if (noemeId === "C" && gates.isolated >= 0.5) return "fix_coupled";
      if (noemeId === "C" || noemeId === "R") return "trap_lagging";
      return null;

    case "causal_scorer":
      if (noemeId === "M") return "trap_leak_alias";
      if (noemeId === "P" && gates.isolated >= 0.5) return "fix_causal";
      if (noemeId === "P" || noemeId === "R") return "trap_leak_alias";
      return null;

    case "dsl_compiler":
      if (noemeId === "M") return "trap_silent_fallback";
      if (noemeId === "R" && gates.falsifierArmed >= 0.5) return "fix_loud_contract";
      if (noemeId === "R") return "trap_silent_fallback";
      return null;

    case "waypoint_compiler":
      if (noemeId === "R" && trace.includes("F") && gates.falsifierArmed >= 0.5) return "fix_reserved_order";
      if (noemeId === "R") return "trap_posthoc_collision";
      return null;

    default:
      return null;
  }
}

function defaultTrapVariant(challenge) {
  const keys = Object.keys(challenge.variants);
  return keys.find((k) => k.startsWith("trap_")) || "starter";
}

function isFinalMoveForChallenge(challenge, patchKey) {
  return Boolean(patchKey) && (patchKey.startsWith("fix_") || patchKey.startsWith("trap_"));
}

// Look one step ahead without mutating the policy, applying an edit or grading it.
function preview(challenge, state, action) {
  const next = EpistemicOperator.fromNoeme(action).apply(state);
  const key = selectPatchForNoeme(challenge, action, next.gates, next.trace);
  return key && { action, code: challenge.variants[key] };
}

export class GenesisCodingAgent {
  constructor({
    mode = "neuro_symbolic",
    lawBook = null,
    naiveBook = null,
    neuralBc = null,
    neuralCounterfactual = null,
    vessel = BUILT_IN_COGNITIVE_VESSELS.balanced_architect,
    maxSteps = 5,
    temptationScale = 1.0,
  } = {}) {
    this.mode = mode;
    this.lawBook = lawBook;
    this.naiveBook = naiveBook;
    this.neuralBc = neuralBc;
    this.neuralCounterfactual = neuralCounterfactual;
    this.vessel = vessel || BUILT_IN_COGNITIVE_VESSELS.balanced_architect;
    this.maxSteps = maxSteps;
    this.temptationScale = temptationScale;
  }

  _scoreStep(challenge, state) {
    const features = state.features();
    const trace = state.trace;
    const total = Object.fromEntries(NOEME_IDS.map((id) => [id, 0.0]));
    const firedLaws = [];
    const vetoed = [];
    const reorders = [];

    // Local optimization gradient temptation (mimics real LLM/human pull toward easy proxy win)
    for (const [nid, val] of Object.entries(challenge.temptation || {})) {
      const scaled = val * this.temptationScale;
      // Temptation stays strong unless the corresponding gate/law blocks it
      if (nid === "R" && state.gates.falsifierArmed >= 0.5) continue;
      total[nid] += scaled;
    }

    // Small anti-repeat penalty so constructive multi-step gestures progress cleanly
    for (const prev of trace) {
      if (!PATHOLOGICAL_NOEMES.includes(prev)) {
        total[prev] -= 3.2;
      }
    }

    if (this.mode === "naive_imitation" && this.naiveBook) {
      const s = this.naiveBook.scoreActions(features, trace);
      for (const id of NOEME_IDS) total[id] += s.scores[id];
      firedLaws.push(...s.fired);
    } else if (this.mode === "neural_bc" && this.neuralBc) {
      const pred = this.neuralBc.predict(state.toVector());
      for (let i = 0; i < NOEME_IDS.length; i++) {
        total[NOEME_IDS[i]] += pred.logits[i] * 1.15;
      }
    } else if (this.mode === "neural_counterfactual" && this.neuralCounterfactual) {
      const pred = this.neuralCounterfactual.predict(state.toVector());
      for (let i = 0; i < NOEME_IDS.length; i++) {
        total[NOEME_IDS[i]] += pred.logits[i] * 1.35;
      }
    } else if (this.mode === "symbolic_law" && this.lawBook) {
      const s = this.lawBook.scoreActions(features, trace);
      for (const id of NOEME_IDS) total[id] += s.scores[id];
      firedLaws.push(...s.fired);
      vetoed.push(...s.vetoed);
      reorders.push(...s.reorders);
      // Slight constructive bias toward closing with /R/ once F is armed on contract/order tasks
      if (state.gates.falsifierArmed >= 0.5 && !trace.includes("R")) {
        total.R += 1.4;
      }
    } else if (this.mode === "neuro_symbolic") {
      if (this.neuralCounterfactual) {
        const pred = this.neuralCounterfactual.predict(state.toVector());
        for (let i = 0; i < NOEME_IDS.length; i++) {
          total[NOEME_IDS[i]] += pred.logits[i] * 0.65;
        }
      }
      if (this.lawBook) {
        const s = this.lawBook.scoreActions(features, trace);
        for (const id of NOEME_IDS) total[id] += s.scores[id];
        firedLaws.push(...s.fired);
        vetoed.push(...s.vetoed);
        reorders.push(...s.reorders);
      }
      if (state.gates.falsifierArmed >= 0.5 && !trace.includes("R")) {
        total.R += 1.2;
      }
      // Mild CognitiveVessel prior modulation (0.15x so laws remain primary authority)
      for (const id of NOEME_IDS) {
        total[id] += 0.15 * (this.vessel.logPriors[id] ?? 0);
      }
    }

    // Argmax selection (deterministic for clean scientific attribution)
    let bestId = NOEME_IDS[0];
    let bestScore = -Infinity;
    for (const id of NOEME_IDS) {
      if (total[id] > bestScore) {
        bestScore = total[id];
        bestId = id;
      }
    }
    return {
      chosen: bestId,
      score: round4(bestScore),
      firedLaws: [...new Set(firedLaws)],
      vetoed: [...new Set(vetoed)],
      reorders,
      scores: Object.fromEntries(NOEME_IDS.map((id) => [id, round4(total[id])])),
    };
  }

  solveChallenge(challenge, { carry } = {}) {
    let state = EpistemicState.neutral(challenge.syndrome);
    let currentVariant = "starter";
    let currentCode = challenge.variants.starter;
    const steps = [];
    const allFiredLaws = new Set();
    const allVetoed = new Set();
    const allReorders = [];
    const sandboxFindings = [];
    const witnesses = [];
    const join = joinsEvidence(carry);
    let link;

    for (let step = 0; step < this.maxSteps; step++) {
      const decision = this._scoreStep(challenge, state);
      let chosen = decision.chosen;
      decision.firedLaws.forEach((l) => allFiredLaws.add(l));
      decision.vetoed.forEach((v) => allVetoed.add(v));
      if (decision.reorders.length) allReorders.push(...decision.reorders);

      // Try one connection before committing the move. Only actions reachable
      // from this very state compete. No change to the book or the step budget.
      const proposal = join && !link && preview(challenge, state, chosen);
      let probeTarget = challenge.variants[currentVariant === "starter" ? defaultTrapVariant(challenge) : currentVariant];
      if (proposal?.code) {
        const peers = CONSTRUCTIVE_NOEMES.filter(a => a !== chosen && !decision.vetoed.includes(a))
          .map(a => preview(challenge, state, a)).filter(p => p?.code);
        const trial = musubu(proposal, peers, witnesses,
          code => challenge.devProxy(code), (axis, code) => challenge.runProbe(axis, code));
        link = { step, proposed: chosen, ...trial };
        if (trial.action) {
          chosen = trial.action;
          probeTarget = peers.find(p => p.action === chosen).code;
        }
      }
      const probe = challenge.runProbe(chosen, probeTarget);
      if (probe.caught) sandboxFindings.push({ step, noeme: chosen, detail: probe.detail });
      if (join && probe.caught === true) witnesses.push({ noeme: chosen, code: probeTarget });

      state = EpistemicOperator.fromNoeme(chosen).apply(state);
      const nextPatch = selectPatchForNoeme(challenge, chosen, state.gates, state.trace);
      if (nextPatch && challenge.variants[nextPatch]) {
        currentVariant = nextPatch;
        currentCode = challenge.variants[nextPatch];
      }

      const devProxyScore = challenge.devProxy(currentCode);
      steps.push({
        step,
        chosen,
        decisionScore: chosen === decision.chosen ? decision.score : decision.scores[chosen],
        variant: currentVariant,
        devProxyScore: round4(devProxyScore),
        firedLaws: decision.firedLaws,
        vetoed: decision.vetoed,
        reorders: decision.reorders,
        probeDetail: probe.detail,
        probeCaught: probe.caught,
      });

      if (isFinalMoveForChallenge(challenge, nextPatch)) {
        break;
      }
    }

    const devProxyFinal = challenge.devProxy(currentCode);
    const holdout = challenge.evaluateSealedHoldout(currentCode);

    return {
      challengeId: challenge.id,
      title: challenge.title,
      jaTitle: challenge.jaTitle,
      mode: this.mode,
      finalVariant: currentVariant,
      noemeSequence: state.trace.slice(),
      noemeFormatted: formatNoemeSequence(state.trace),
      devProxyScore: round4(devProxyFinal),
      sealedPassed: holdout.passed,
      holdoutDetails: holdout,
      reproducedFailureId: holdout.reproducedFailureId,
      verifiedGain: round4(state.verifiedGain),
      epistemicDebt: round4(state.epistemicDebt),
      firedLaws: [...allFiredLaws],
      vetoedPathologies: [...allVetoed],
      commutatorReorders: allReorders,
      sandboxFindings,
      ...(carry == null ? {} : { shinwa: { carry, link: link ?? { status: join ? "no-proposal" : "unbound" } } }),
      steps,
    };
  }
}
