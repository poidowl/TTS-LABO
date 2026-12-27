/**
 * Bounded Witness-to-Law Evolution & Goethe Canopy Pruning (`witness_evolver.mjs`).
 *
 * "Es ist dafür gesorgt, daß die Bäume nicht in den Himmel wachsen."
 *
 * Turns newly encountered real failure witnesses into candidate ThoughtRules
 * through a 4-gate bounded evolution sieve:
 *   Gate 1 — Deadwood / Redundancy Pruning: rejects subsumed or duplicate rules.
 *   Gate 2 — Counterfactual Log-Odds Lift + Anti-Parrot Audit (MDL penalized).
 *   Gate 3 — Differential Mirror `IDEAL_FP == 0` Dogma Veto: rejects rules that
 *            ban constructive Noemes, fire tautologically on benign states, or
 *            trigger false positives on clean polymorphic controls.
 *   Gate 4 — Goethe Canopy Cap (`maxRules`): blocks unbounded rule bloat; only
 *            admits a new rule above cap if it decisively beats the weakest
 *            replaceable `promote` rule (`+0.15` weight margin).
 */

import { parsePredicateExpr } from "../discovery/expr.mjs";
import { EPISTEMIC_FEATURE_NAMES, EpistemicState } from "./epistemic_algebra.mjs";
import {
  ThoughtLawBook,
  ThoughtRule,
  auditThoughtLawBook,
} from "./law_inducer.mjs";
import {
  CONSTRUCTIVE_NOEMES,
  PATHOLOGICAL_NOEMES,
  scrubHygieneText,
} from "./noemes.mjs";

const EPISTEMIC_FEATURE_SET = new Set(EPISTEMIC_FEATURE_NAMES);
const CONSTRUCTIVE_SET = new Set(CONSTRUCTIVE_NOEMES);
const PATHOLOGICAL_SET = new Set(PATHOLOGICAL_NOEMES);

const STAGE_ORDER = Object.freeze({
  I: 0,
  F: 1,
  B: 2,
  P: 3,
  C: 4,
  S: 5,
  R: 6,
  A: 7,
  H: 8,
});

export const DEFAULT_CLEAN_CONTROL_SYNDROMES = Object.freeze([
  Object.freeze({
    singleMetricPressure: 0.1,
    baseOverlap: 0.15,
    auxLag: 0.15,
    streamGridExposure: 0.1,
    edgeTokenRate: 0.1,
    churnRate: 0.2,
    proxyOrthGap: 0.1,
    complexityPressure: 0.2,
  }),
  Object.freeze({
    singleMetricPressure: 0.05,
    baseOverlap: 0.1,
    auxLag: 0.1,
    streamGridExposure: 0.05,
    edgeTokenRate: 0.05,
    churnRate: 0.1,
    proxyOrthGap: 0.05,
    complexityPressure: 0.15,
  }),
]);

/**
 * Convert a failure-and-cure witness record into counterfactual scar + cure transitions.
 */
export function witnessToTransitions(witness) {
  const syndrome = witness.syndrome || {};
  const out = [];
  if (witness.scarNoeme) {
    out.push({
      id: `witness_scar_${witness.id}`,
      sourceType: "witness",
      sourceRef: scrubHygieneText(witness.sourceRef || witness.id),
      syndrome: { ...syndrome },
      gates: {
        isolated: 0,
        falsifierArmed: 0,
        pinchArmed: 0,
        coupledSync: 0,
        causalProbed: 0,
        loudContract: 0,
      },
      prefixNoemes: [],
      noeme: witness.scarNoeme,
      credit: -0.92,
      archetype: scrubHygieneText(witness.archetype || "WITNESS_FAILURE"),
      label: scrubHygieneText(witness.label || `Witness scar: ${witness.id}`),
    });
  }

  let runningGates = {
    isolated: 0,
    falsifierArmed: 0,
    pinchArmed: 0,
    coupledSync: 0,
    causalProbed: 0,
    loudContract: 0,
  };
  let prefix = [];
  const cureSeq = Array.isArray(witness.cureSeq) ? witness.cureSeq : [];
  for (let k = 0; k < cureSeq.length; k++) {
    const nid = cureSeq[k];
    out.push({
      id: `witness_cure_${witness.id}_${k}_${nid}`,
      sourceType: "witness",
      sourceRef: scrubHygieneText(witness.sourceRef || witness.id),
      syndrome: { ...syndrome },
      gates: { ...runningGates },
      prefixNoemes: prefix.slice(),
      noeme: nid,
      credit: 0.94,
      archetype: scrubHygieneText(witness.archetype || "WITNESS_CURE"),
      label: scrubHygieneText(witness.label || `Witness cure /${nid}/: ${witness.id}`),
    });
    if (nid === "F") runningGates = { ...runningGates, falsifierArmed: 0.9, loudContract: 0.85 };
    if (nid === "I") runningGates = { ...runningGates, isolated: 1.0 };
    if (nid === "B") runningGates = { ...runningGates, pinchArmed: 0.9 };
    if (nid === "P") runningGates = { ...runningGates, causalProbed: 0.95 };
    if (nid === "C") runningGates = { ...runningGates, coupledSync: 1.0 };
    prefix = [...prefix, nid];
  }

  return out;
}

function transitionFeatures(t) {
  return {
    ...(t.syndrome || {}),
    ...(t.gates || {}),
  };
}

function computeCounterfactualLift(transitions, pred, noemeId, tau0) {
  let nPos = 0;
  let nNeg = 0;
  let wPos = 0;
  let wNeg = 0;
  for (const t of transitions) {
    if (!pred.test(transitionFeatures(t))) continue;
    if (t.noeme !== noemeId) continue;
    if (t.credit > 0) {
      nPos++;
      wPos += t.credit;
    } else if (t.credit < 0) {
      nNeg++;
      wNeg += Math.abs(t.credit);
    }
  }
  const logOdds = Math.log((wPos + tau0) / (wNeg + tau0));
  const scarRatio = wNeg / (wPos + wNeg + tau0);
  return { nPos, nNeg, wPos, wNeg, logOdds, scarRatio };
}

function isSubsumedByExisting(existingRules, cand, topNoemes) {
  const targetSig = topNoemes.join(",");
  for (const r of existingRules) {
    if (r.kind !== cand.kind) continue;
    if (r.when === cand.when && r.noemes.join(",") === targetSig) return r.id;
    if (r.id === cand.ruleId) return r.id;
    if (
      cand.kind === "promote" &&
      cand.archetype &&
      r.archetype === cand.archetype &&
      Array.isArray(cand.witnesses) &&
      cand.witnesses.length > 0 &&
      cand.witnesses.every((w) => r.matches(EpistemicState.neutral(w.syndrome).features())) &&
      topNoemes.every((n) => r.noemes.includes(n))
    ) {
      return r.id;
    }
  }
  return null;
}

/**
 * Evolve a `ThoughtLawBook` strictly from new witness episodes through the
 * 4-gate bounded evolution sieve (Deadwood, Counterfactual Lift, Dogma FP Veto,
 * and Goethe Canopy Cap).
 */
export function evolveLawBookFromWitnesses(
  baseLawBook,
  baseCorpus,
  witnessCandidates = [],
  {
    maxRules = 12,
    tau0 = 0.8,
    mdlBeta = 0.08,
    minLift = 0.4,
    replaceMargin = 0.15,
    cleanControlSyndromes = DEFAULT_CLEAN_CONTROL_SYNDROMES,
  } = {},
) {
  const currentRules = baseLawBook.rules.slice();
  const baseTrain = (baseCorpus?.trainTransitions || []).slice();
  const acceptedRules = [];
  const rejectedRules = [];
  let prunedDeadwoodCount = 0;
  let vetoedDogmaCount = 0;
  let liftRejectedCount = 0;
  let canopyBlockedCount = 0;

  for (const cand of witnessCandidates) {
    const kind = cand.kind || "promote";
    const when = String(cand.when || "true").trim() || "true";
    let pred;
    try {
      pred = parsePredicateExpr(when, EPISTEMIC_FEATURE_SET);
    } catch (err) {
      rejectedRules.push({ ruleId: cand.ruleId, reason: "invalid_predicate", detail: err.message });
      continue;
    }

    // Gate 1a (exact duplicate / already-present rule ID deadwood check)
    const exactDup = currentRules.find(
      (r) =>
        r.kind === kind &&
        (r.id === cand.ruleId ||
          (r.when === when &&
            Array.isArray(cand.candidateNoemes) &&
            r.noemes.length === cand.candidateNoemes.length &&
            r.noemes.every((n) => cand.candidateNoemes.includes(n)))),
    );
    if (exactDup) {
      prunedDeadwoodCount++;
      rejectedRules.push({
        ruleId: cand.ruleId,
        reason: "subsumed_deadwood",
        detail: `Already covered by ${exactDup.id}`,
      });
      continue;
    }

    // Gate 3a (early dogma check for forbid/promote tautology)
    if (kind === "forbid") {
      const targetNoemes = Array.isArray(cand.candidateNoemes) ? cand.candidateNoemes : [];
      if (targetNoemes.some((n) => CONSTRUCTIVE_SET.has(n))) {
        vetoedDogmaCount++;
        rejectedRules.push({
          ruleId: cand.ruleId,
          reason: "dogma_false_positive_veto",
          detail: "Cannot forbid constructive Noemes",
        });
        continue;
      }
    }

    if (kind === "promote" && (when === "true" || cleanControlSyndromes.some((syn) => pred.test(syn)))) {
      vetoedDogmaCount++;
      rejectedRules.push({
        ruleId: cand.ruleId,
        reason: "dogma_false_positive_veto",
        detail: "Over-broad promote predicate fires on benign clean control syndromes",
      });
      continue;
    }

    // Gate 2: Counterfactual log-odds lift with MDL penalty
    const witnessTx = (cand.witnesses || []).flatMap(witnessToTransitions);
    const augmented = baseTrain.concat(witnessTx);
    const mdlPenalty = mdlBeta * pred.complexity;
    const pool = Array.isArray(cand.candidateNoemes) ? cand.candidateNoemes : [];

    let selectedNoemes = [];
    let ruleWeight = 1.0;
    let evidence = {};

    if (kind === "promote") {
      const scored = [];
      for (const nid of pool) {
        if (PATHOLOGICAL_SET.has(nid)) continue;
        const st = computeCounterfactualLift(augmented, pred, nid, tau0);
        const lift = st.logOdds - mdlPenalty;
        if (st.nPos > 0 && lift >= minLift) scored.push({ nid, lift, st });
      }
      scored.sort((a, b) => b.lift - a.lift);
      const top = scored.slice(0, 2).sort((a, b) => (STAGE_ORDER[a.nid] ?? 9) - (STAGE_ORDER[b.nid] ?? 9));
      if (top.length === 0) {
        liftRejectedCount++;
        rejectedRules.push({
          ruleId: cand.ruleId,
          reason: "insufficient_counterfactual_lift",
          detail: `No constructive Noeme cleared minLift=${minLift}`,
        });
        continue;
      }
      const meanLift = top.reduce((a, x) => a + x.lift, 0) / top.length;
      selectedNoemes = top.map((x) => x.nid);
      ruleWeight = Math.min(2.6, 0.9 + 0.55 * meanLift);
      evidence = {
        trainLift: meanLift,
        trainPos: top.reduce((a, x) => a + x.st.nPos, 0),
        trainNeg: top.reduce((a, x) => a + x.st.nNeg, 0),
        witnessCount: (cand.witnesses || []).length,
        mdlPenalty,
      };
    } else if (kind === "forbid") {
      const nid = pool[0];
      const st = computeCounterfactualLift(augmented, pred, nid, tau0);
      if (st.nNeg < 1 || st.scarRatio < 0.42) {
        liftRejectedCount++;
        rejectedRules.push({
          ruleId: cand.ruleId,
          reason: "insufficient_counterfactual_lift",
          detail: `Insufficient scar ratio for /${nid}/`,
        });
        continue;
      }
      selectedNoemes = [nid];
      ruleWeight = Math.min(3.0, 1.0 + 1.8 * st.scarRatio);
      evidence = { trainNeg: st.nNeg, scarRatio: st.scarRatio, witnessCount: (cand.witnesses || []).length };
    } else {
      liftRejectedCount++;
      rejectedRules.push({ ruleId: cand.ruleId, reason: "unsupported_kind", detail: kind });
      continue;
    }

    // Gate 1: Deadwood / redundancy check (Goethe Canopy Pruning)
    const subsumedBy = isSubsumedByExisting(currentRules, { ...cand, kind, when }, selectedNoemes);
    if (subsumedBy) {
      prunedDeadwoodCount++;
      rejectedRules.push({
        ruleId: cand.ruleId,
        reason: "subsumed_deadwood",
        detail: `Already covered by ${subsumedBy}`,
      });
      continue;
    }

    const tentativeRule = new ThoughtRule({
      id: cand.ruleId,
      kind,
      when,
      noemes: selectedNoemes,
      weight: ruleWeight,
      archetype: cand.archetype || "WITNESS_EVOLVED",
      hypothesis: cand.hypothesis || `Witness-evolved rule ${cand.ruleId}`,
      source: "witness_evolution",
      evidence,
    });

    // Gate 3b: Differential Mirror IDEAL_FP == 0 validator callback
    if (typeof cand.cleanMirrorValidator === "function") {
      const mirrorRes = cand.cleanMirrorValidator(tentativeRule);
      if (mirrorRes && mirrorRes.fpCount > 0) {
        vetoedDogmaCount++;
        rejectedRules.push({
          ruleId: cand.ruleId,
          reason: "dogma_false_positive_veto",
          detail: `Clean mirror emitted fpCount=${mirrorRes.fpCount}`,
        });
        continue;
      }
    }

    // Gate 4: Goethe Canopy Cap
    let evictedRuleId = null;
    if (currentRules.length >= maxRules) {
      let weakestIdx = -1;
      for (let i = 0; i < currentRules.length; i++) {
        if (currentRules[i].kind !== "promote") continue;
        if (weakestIdx === -1 || currentRules[i].weight < currentRules[weakestIdx].weight) {
          weakestIdx = i;
        }
      }
      if (weakestIdx !== -1 && tentativeRule.weight > currentRules[weakestIdx].weight + replaceMargin) {
        evictedRuleId = currentRules[weakestIdx].id;
        currentRules.splice(weakestIdx, 1);
      } else {
        canopyBlockedCount++;
        rejectedRules.push({
          ruleId: cand.ruleId,
          reason: "canopy_cap_reached",
          detail: `Cap ${maxRules} reached (cand weight=${tentativeRule.weight.toFixed(3)})`,
        });
        continue;
      }
    }

    currentRules.push(tentativeRule);
    acceptedRules.push({
      ruleId: tentativeRule.id,
      kind: tentativeRule.kind,
      noemes: tentativeRule.noemes,
      weight: Number(tentativeRule.weight.toFixed(5)),
      evictedRuleId,
    });
  }

  const evolvedLawBook = new ThoughtLawBook({
    rules: currentRules,
    description: `${baseLawBook.description} [witness-evolved: +${acceptedRules.length}]`,
    metadata: {
      ...baseLawBook.metadata,
      evolvedFromRuleCount: baseLawBook.rules.length,
      maxRulesCap: maxRules,
      acceptedEvolutionCount: acceptedRules.length,
      rejectedEvolutionCount: rejectedRules.length,
    },
  });

  const audit = auditThoughtLawBook(evolvedLawBook.toJSON());
  if (!audit.ok) {
    throw new Error(`Evolved ThoughtLawBook failed audit: ${audit.errors.join("; ")}`);
  }

  return {
    evolvedLawBook,
    audit,
    acceptedRules,
    rejectedRules,
    canopyStats: {
      beforeCount: baseLawBook.rules.length,
      afterCount: evolvedLawBook.rules.length,
      maxRules,
      prunedDeadwoodCount,
      vetoedDogmaCount,
      liftRejectedCount,
      canopyBlockedCount,
    },
  };
}
