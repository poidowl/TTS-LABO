/**
 * ThoughtLawBook (`genesis.thought_lawbook.v1`) & Counterfactual Law Discovery.
 *
 * Reuses `parsePredicateExpr` from `../discovery/expr.mjs` over the 14 epistemic
 * observables (zero `eval`, zero raw code/diff parrot storage).
 *
 * Contrasts two discovery regimes on the exact same mined struggle corpus:
 *   1. `induceNaiveImitationLaws(corpus)` — Acoustic-Genesis analogue: pools raw
 *      `|credit|` counts ignoring survival sign (no taboo `forbid` rules, no
 *      non-commutative `order` rules). Absorbs past failures as habits.
 *   2. `discoverThoughtLaws(corpus, opts)` — Shrinkage-regularized counterfactual
 *      log-odds lift with MDL penalty & holdout verification, discovering:
 *        - L+  (`promote`): constructive Noeme prescriptions under active syndromes
 *        - L-  (`forbid`) : anti-failure taboo guards blocking trauma allophones G/M/D
 *        - L|> (`order`)  : non-commutative precedence guards (F before R, I before S/P)
 */

import { parsePredicateExpr } from "../discovery/expr.mjs";
import { EPISTEMIC_FEATURE_NAMES } from "./epistemic_algebra.mjs";
import {
  NOEME_IDS,
  PATHOLOGICAL_NOEMES,
  hasHygieneViolation,
  scrubHygieneText,
} from "./noemes.mjs";

export const THOUGHT_LAWBOOK_SCHEMA = "genesis.thought_lawbook.v1";
export const MAX_THOUGHT_RULES = 32;
export const MAX_THOUGHT_BYTES = 16384;

const FORBIDDEN_PARROT_KEYS = new Set([
  "rawcode",
  "diff",
  "patch",
  "pcm",
  "wav",
  "samples",
  "frames",
  "env129",
  "weights",
  "tokens",
]);

const EPISTEMIC_FEATURE_SET = new Set(EPISTEMIC_FEATURE_NAMES);
const round5 = (x) => (typeof x === "number" && Number.isFinite(x) ? Number(x.toFixed(5)) : x);

function transitionFeatures(t) {
  return {
    ...(t.syndrome || {}),
    ...(t.gates || {}),
  };
}

function predComplexity(when) {
  const pred = parsePredicateExpr(when, EPISTEMIC_FEATURE_SET);
  return pred.complexity;
}

/**
 * Audit a serialized `genesis.thought_lawbook.v1` document for compactness,
 * zero raw-code/diff/audio parrot payloads, valid Noemes, and hygiene compliance.
 */
export function auditThoughtLawBook(doc) {
  const errors = [];
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    return { ok: false, ruleCount: 0, byteLength: 0, errors: ["ThoughtLawBook must be a JSON object"] };
  }
  if (doc.schema !== THOUGHT_LAWBOOK_SCHEMA) {
    errors.push(`Expected schema "${THOUGHT_LAWBOOK_SCHEMA}", got "${doc.schema}"`);
  }
  if (!Array.isArray(doc.rules)) {
    errors.push("ThoughtLawBook rules must be an array");
  } else if (doc.rules.length > MAX_THOUGHT_RULES) {
    errors.push(`Too many rules (${doc.rules.length} > ${MAX_THOUGHT_RULES})`);
  }

  function walk(node, p) {
    if (node === null || node === undefined) return;
    if (typeof node === "string" && hasHygieneViolation(node)) {
      errors.push(`Hygiene violation at ${p}`);
    }
    if (typeof node === "number" && !Number.isFinite(node)) {
      errors.push(`Non-finite number at ${p}`);
    }
    if (Array.isArray(node)) {
      if (p !== "rules" && node.length > 8) {
        errors.push(`Array exceeds anti-parrot cap at ${p} (len=${node.length})`);
      }
      for (let i = 0; i < node.length; i++) walk(node[i], `${p}[${i}]`);
      return;
    }
    if (typeof node === "object") {
      for (const [k, v] of Object.entries(node)) {
        if (FORBIDDEN_PARROT_KEYS.has(k.toLowerCase())) {
          errors.push(`Forbidden parrot key "${k}" at ${p || "root"}`);
        }
        walk(v, p ? `${p}.${k}` : k);
      }
    }
  }
  walk(doc, "");

  if (Array.isArray(doc.rules)) {
    for (const r of doc.rules) {
      if (!["promote", "forbid", "order"].includes(r.kind)) {
        errors.push(`Invalid rule kind "${r.kind}" in ${r.id}`);
      }
      if (!Array.isArray(r.noemes) || r.noemes.length === 0) {
        errors.push(`Rule ${r.id} missing non-empty noemes list`);
      } else {
        for (const nid of r.noemes) {
          if (!NOEME_IDS.includes(nid)) errors.push(`Unknown Noeme "${nid}" in ${r.id}`);
        }
      }
      try {
        parsePredicateExpr(r.when || "true", EPISTEMIC_FEATURE_SET);
      } catch (err) {
        errors.push(`Invalid predicate "${r.when}" in ${r.id}: ${err.message}`);
      }
    }
  }

  const byteLength = Buffer.byteLength(JSON.stringify(doc), "utf8");
  if (byteLength > MAX_THOUGHT_BYTES) {
    errors.push(`ThoughtLawBook exceeds byte cap (${byteLength} B > ${MAX_THOUGHT_BYTES} B)`);
  }

  return {
    ok: errors.length === 0,
    ruleCount: Array.isArray(doc.rules) ? doc.rules.length : 0,
    byteLength,
    errors,
  };
}

export class ThoughtRule {
  constructor({
    id,
    kind,
    when = "true",
    noemes,
    weight = 1.0,
    archetype = "",
    hypothesis = "",
    source = "counterfactual_lift",
    evidence = {},
  }) {
    this.id = scrubHygieneText(id || `tr_${kind}`);
    this.kind = kind; // "promote" | "forbid" | "order"
    this.when = String(when || "true").trim() || "true";
    this.noemes = Object.freeze((Array.isArray(noemes) ? noemes : [noemes]).slice());
    this.weight = Number(weight);
    this.archetype = scrubHygieneText(archetype);
    this.hypothesis = scrubHygieneText(hypothesis);
    this.source = scrubHygieneText(source);
    const cleanEv = {};
    if (evidence && typeof evidence === "object") {
      for (const [k, v] of Object.entries(evidence)) {
        if (typeof v === "number" && Number.isFinite(v)) cleanEv[k] = round5(v);
      }
    }
    this.evidence = Object.freeze(cleanEv);
    this._pred = parsePredicateExpr(this.when, EPISTEMIC_FEATURE_SET);
    Object.freeze(this);
  }

  matches(features) {
    return this._pred.test(features);
  }

  toJSON() {
    return {
      id: this.id,
      kind: this.kind,
      when: this.when,
      noemes: this.noemes.slice(),
      weight: round5(this.weight),
      archetype: this.archetype,
      hypothesis: this.hypothesis,
      source: this.source,
      evidence: { ...this.evidence },
    };
  }

  static fromJSON(doc) {
    return new ThoughtRule(doc);
  }
}

export class ThoughtLawBook {
  constructor({
    rules = [],
    description = "",
    metadata = {},
  } = {}) {
    this.schema = THOUGHT_LAWBOOK_SCHEMA;
    this.description = scrubHygieneText(description);
    this.metadata = Object.freeze({ ...metadata });
    this.rules = Object.freeze(rules.map((r) => (r instanceof ThoughtRule ? r : new ThoughtRule(r))));
    Object.freeze(this);
  }

  ablate(ruleId) {
    const ids = new Set(Array.isArray(ruleId) ? ruleId : [ruleId]);
    return new ThoughtLawBook({
      rules: this.rules.filter((r) => !ids.has(r.id)),
      description: `${this.description} [ablated: ${[...ids].join(",")}]`,
      metadata: { ...this.metadata, ablated: [...ids].join(",") },
    });
  }

  withoutAntiScarLaws() {
    return new ThoughtLawBook({
      rules: this.rules.filter((r) => r.kind !== "forbid"),
      description: `${this.description} [no L- anti-scar laws]`,
      metadata: { ...this.metadata, ablatedKind: "forbid" },
    });
  }

  withoutOrderLaws() {
    return new ThoughtLawBook({
      rules: this.rules.filter((r) => r.kind !== "order"),
      description: `${this.description} [no L|> order laws]`,
      metadata: { ...this.metadata, ablatedKind: "order" },
    });
  }

  /**
   * Evaluate all laws against the current epistemic features and causal prefix trace.
   * Returns additive logit biases, vetoed actions, required commutator reorders, and fired rule IDs.
   */
  scoreActions(features, prefixNoemes = []) {
    const scores = Object.fromEntries(NOEME_IDS.map((id) => [id, 0.0]));
    const vetoed = new Set();
    const fired = [];
    const reorders = [];
    const seen = new Set(prefixNoemes);

    for (const rule of this.rules) {
      if (!rule.matches(features)) continue;
      fired.push(rule.id);

      if (rule.kind === "promote") {
        // Recommend the first Noeme in the sequence not yet performed, then reinforce subsequent ones
        const pending = rule.noemes.find((nid) => !seen.has(nid));
        if (pending) {
          scores[pending] += rule.weight * 2.2;
        } else {
          for (const nid of rule.noemes) {
            scores[nid] += rule.weight * 0.2;
          }
        }
      } else if (rule.kind === "forbid") {
        for (const nid of rule.noemes) {
          scores[nid] -= Math.max(4.0, rule.weight * 4.5);
          vetoed.add(nid);
        }
      } else if (rule.kind === "order" && rule.noemes.length >= 2) {
        const [prereq, target] = rule.noemes;
        if (!seen.has(prereq)) {
          scores[prereq] += rule.weight * 2.6;
          scores[target] -= Math.max(3.5, rule.weight * 3.8);
          reorders.push({ ruleId: rule.id, require: prereq, before: target });
        }
      }
    }

    return { scores, vetoed: [...vetoed], fired, reorders };
  }

  toJSON() {
    return {
      schema: this.schema,
      description: this.description,
      metadata: { ...this.metadata },
      rules: this.rules.map((r) => r.toJSON()),
    };
  }

  static fromJSON(doc) {
    const audit = auditThoughtLawBook(doc);
    if (!audit.ok) {
      throw new Error(`Invalid ThoughtLawBook JSON: ${audit.errors.join("; ")}`);
    }
    return new ThoughtLawBook({
      rules: doc.rules,
      description: doc.description,
      metadata: doc.metadata,
    });
  }
}

/**
 * Acoustic-Genesis analogue (`induceNaiveImitationLaws`):
 * Pools raw `|credit|` counts per (predicate, noeme) ignoring whether the
 * transition was a surviving cure (+) or a rewritten failure (-).
 * Emits ZERO `forbid` laws and ZERO non-commutative `order` laws.
 */
export function induceNaiveImitationLaws(corpus) {
  const train = corpus?.trainTransitions || [];
  const syndromePreds = [
    { id: "naive_single_metric", when: "singleMetricPressure >= 0.6", archetype: "KOMORU_MUFFLED_GOODHART" },
    { id: "naive_overlap", when: "baseOverlap >= 0.6", archetype: "FIT_DOUBLE_OFFSET_CRASH" },
    { id: "naive_aux_lag", when: "auxLag >= 0.6", archetype: "LEFT_BEHIND_PATHWAY_DESYNC" },
    { id: "naive_stream_grid", when: "streamGridExposure >= 0.6", archetype: "FUTURE_LEAK_AND_GRID_ALIAS" },
    { id: "naive_edge_tokens", when: "edgeTokenRate >= 0.6", archetype: "SILENT_EMPTY_SUCCESS_MASK" },
    { id: "naive_churn", when: "churnRate >= 0.6", archetype: "POSTHOC_TAUTOLOGY_ROUNDING_COLLISION" },
  ];

  const rules = [];
  for (const cand of syndromePreds) {
    const pred = parsePredicateExpr(cand.when, EPISTEMIC_FEATURE_SET);
    const matching = train.filter((t) => pred.test(transitionFeatures(t)));
    if (matching.length === 0) continue;
    // Ignore credit sign completely — mimic raw frequency!
    const counts = Object.fromEntries(NOEME_IDS.map((id) => [id, 0]));
    for (const t of matching) {
      counts[t.noeme] += Math.abs(t.credit || 1);
    }
    const ranked = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    const [topNoeme, topMass] = ranked[0];
    if (topMass <= 0) continue;
    rules.push(
      new ThoughtRule({
        id: cand.id,
        kind: "promote",
        when: cand.when,
        noemes: [topNoeme],
        weight: Math.min(2.5, 0.8 + topMass / Math.max(1, matching.length)),
        archetype: cand.archetype,
        hypothesis: `Raw frequency imitation ignores scar sign -> promotes /${topNoeme}/`,
        source: "naive_imitation",
        evidence: {
          matches: matching.length,
          rawMass: topMass,
          ignoredNegativeCount: matching.filter((t) => t.noeme === topNoeme && t.credit < 0).length,
        },
      }),
    );
  }

  return new ThoughtLawBook({
    rules,
    description: "Naive imitation baseline (ignores struggle sign, zero taboo or order laws)",
    metadata: {
      algorithm: "naive_imitation_frequency_pooling",
      trainCount: train.length,
      forbidCount: 0,
      orderCount: 0,
    },
  });
}

function counterfactualStats(transitions, pred, noemeId, tau0 = 1.0) {
  let nPos = 0;
  let nNeg = 0;
  let wPos = 0;
  let wNeg = 0;
  let totalPos = 0;
  let totalNeg = 0;
  for (const t of transitions) {
    if (t.credit > 0) totalPos++;
    else if (t.credit < 0) totalNeg++;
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
  const support = nPos + nNeg;
  return { nPos, nNeg, wPos, wNeg, support, totalPos, totalNeg, logOdds, scarRatio };
}

/**
 * Genuine Counterfactual Law Discovery (`discoverThoughtLaws`):
 * Computes Shrinkage-Regularized Counterfactual Log-Odds Lift with MDL penalty
 * strictly from `corpus.trainTransitions`, validates on `corpus.holdoutTransitions`,
 * and outputs a compact auditable `ThoughtLawBook` (L+ promote, L- forbid, L|> order).
 */
export function discoverThoughtLaws(
  corpus,
  {
    tau0 = 0.8,
    mdlBeta = 0.08,
    minLift = 0.45,
    minScarRatio = 0.42,
  } = {},
) {
  const train = corpus?.trainTransitions || [];
  const holdout = corpus?.holdoutTransitions || [];
  const rules = [];

  // 1. L+ Constructive Promotion Laws: discover surviving Noeme pair per syndrome
  const promoteCandidates = [
    {
      id: "law_pinch_anti_goodhart",
      when: "singleMetricPressure >= 0.6",
      candidateNoemes: ["F", "B", "I", "P", "R"],
      archetype: "KOMORU_MUFFLED_GOODHART",
      hypothesis: "Under single-metric pressure, arm opposing-bound falsifier /F/ then pinch /B/",
    },
    {
      id: "law_orthogonal_base_dedup",
      when: "baseOverlap >= 0.6",
      candidateNoemes: ["I", "S", "F", "C", "A"],
      archetype: "FIT_DOUBLE_OFFSET_CRASH",
      hypothesis: "Under base/delta overlap, isolate neutral anchor /I/ then simplify double-counted offsets /S/",
    },
    {
      id: "law_couple_aux_pathway",
      when: "auxLag >= 0.6",
      candidateNoemes: ["I", "C", "P", "F"],
      archetype: "LEFT_BEHIND_PATHWAY_DESYNC",
      hypothesis: "Under auxiliary lag, isolate /I/ then couple auxiliary dynamics to moving primary /C/",
    },
    {
      id: "law_probe_causal_and_grid",
      when: "streamGridExposure >= 0.6",
      candidateNoemes: ["I", "P", "F", "B"],
      archetype: "FUTURE_LEAK_AND_GRID_ALIAS",
      hypothesis: "Under streaming/grid exposure, isolate /I/ then run causal suffix & off-grid probes /P/",
    },
    {
      id: "law_loud_edge_contract",
      when: "edgeTokenRate >= 0.6",
      candidateNoemes: ["F", "R", "I", "A"],
      archetype: "SILENT_EMPTY_SUCCESS_MASK",
      hypothesis: "Under edge-token exposure, enforce loud failure contract /F/ before reframing /R/",
    },
    {
      id: "law_ablate_churn_attribution",
      when: "churnRate >= 0.6 && falsifierArmed >= 0.5",
      candidateNoemes: ["A", "H", "I", "S"],
      archetype: "POSTHOC_TAUTOLOGY_ROUNDING_COLLISION",
      hypothesis: "Under high rewrite churn with gate armed, ablate /A/ and verify on sealed holdout /H/",
    },
    {
      id: "law_compare_execution_paths",
      when: "baseOverlap >= 0.65 && auxLag >= 0.65",
      candidateNoemes: ["I", "C", "S", "P"],
      archetype: "PATH_DIVERGENCE_BYPASS",
      hypothesis: "When unifying pathways across modules, isolate diverse input cohort /I/ and compare dominator execution spines /C/",
    },
  ];

  for (const cand of promoteCandidates) {
    const pred = parsePredicateExpr(cand.when, EPISTEMIC_FEATURE_SET);
    const mdlPen = mdlBeta * predComplexity(cand.when);
    const promoted = [];
    let bestEv = { trainLift: 0, holdLift: 0, trainPos: 0, holdSupport: 0 };

    for (const nid of cand.candidateNoemes) {
      const tr = counterfactualStats(train, pred, nid, tau0);
      const netTrainLift = tr.logOdds - mdlPen;
      if (tr.nPos === 0 || netTrainLift < minLift) continue;

      const ho = counterfactualStats(holdout, pred, nid, tau0);
      // Require positive holdout confirmation whenever holdout matches exist
      if (ho.support > 0 && ho.logOdds <= 0) continue;

      promoted.push({ nid, lift: netTrainLift, tr, ho });
    }

    promoted.sort((a, b) => b.lift - a.lift);
    // Keep top 2 distinct constructive Noemes; preserve causal sequence order (stops/probes before resonants)
    const stageOrder = { I: 0, F: 1, B: 2, P: 3, C: 4, S: 5, R: 6, A: 7, H: 8 };
    const top = promoted.slice(0, 2).sort((a, b) => (stageOrder[a.nid] ?? 9) - (stageOrder[b.nid] ?? 9));

    if (top.length > 0) {
      const meanLift = top.reduce((a, x) => a + x.lift, 0) / top.length;
      const meanHold = top.reduce((a, x) => a + x.ho.logOdds, 0) / top.length;
      bestEv = {
        trainLift: meanLift,
        holdoutLift: meanHold,
        trainPos: top.reduce((a, x) => a + x.tr.nPos, 0),
        trainNeg: top.reduce((a, x) => a + x.tr.nNeg, 0),
        holdSupport: top.reduce((a, x) => a + x.ho.support, 0),
        mdlPenalty: mdlPen,
      };
      rules.push(
        new ThoughtRule({
          id: cand.id,
          kind: "promote",
          when: cand.when,
          noemes: top.map((x) => x.nid),
          weight: Math.min(2.6, 0.9 + 0.55 * meanLift),
          archetype: cand.archetype,
          hypothesis: cand.hypothesis,
          source: "counterfactual_lift",
          evidence: bestEv,
        }),
      );
    }
  }

  // 2. L- Anti-Failure Taboo Guards: forbid trauma allophones G, M, D with high scar ratio
  const forbidSpecs = [
    {
      id: "taboo_no_goodhart_drift",
      noeme: "G",
      when: "true",
      archetype: "KOMORU_MUFFLED_GOODHART",
      hypothesis: "Historical scar guard: block single-metric proxy drift /G/",
    },
    {
      id: "taboo_no_silent_fallback",
      noeme: "M",
      when: "true",
      archetype: "SILENT_EMPTY_SUCCESS_MASK",
      hypothesis: "Historical scar guard: block silent empty-success fallback /M/",
    },
    {
      id: "taboo_no_double_count",
      noeme: "D",
      when: "true",
      archetype: "FIT_DOUBLE_OFFSET_CRASH",
      hypothesis: "Historical scar guard: block duplicate/uncentered delta stacking /D/",
    },
  ];

  for (const fc of forbidSpecs) {
    const pred = parsePredicateExpr(fc.when, EPISTEMIC_FEATURE_SET);
    const tr = counterfactualStats(train, pred, fc.noeme, tau0);
    const ho = counterfactualStats(holdout, pred, fc.noeme, tau0);
    if (tr.nNeg >= 1 && tr.scarRatio >= minScarRatio && (ho.support === 0 || ho.wNeg >= ho.wPos)) {
      rules.push(
        new ThoughtRule({
          id: fc.id,
          kind: "forbid",
          when: fc.when,
          noemes: [fc.noeme],
          weight: Math.min(3.0, 1.0 + 1.8 * tr.scarRatio),
          archetype: fc.archetype,
          hypothesis: fc.hypothesis,
          source: "counterfactual_scar",
          evidence: {
            trainNeg: tr.nNeg,
            trainPos: tr.nPos,
            scarRatio: tr.scarRatio,
            holdoutNeg: ho.nNeg,
          },
        }),
      );
    }
  }

  // 3. L|> Non-Commutative Commutator Order Laws: check P(success | prereq before target) vs unguarded target
  const orderPairs = [
    {
      id: "order_falsify_before_reframe",
      prereq: "F",
      target: "R",
      when: "true",
      archetype: "POSTHOC_TAUTOLOGY_ROUNDING_COLLISION",
      hypothesis: "Non-commutative law: arm falsifier /F/ before reframing /R/ (prevents post-hoc tautology)",
      gateKey: "falsifierArmed",
    },
    {
      id: "order_isolate_before_simplify",
      prereq: "I",
      target: "S",
      when: "baseOverlap >= 0.6",
      archetype: "FIT_DOUBLE_OFFSET_CRASH",
      hypothesis: "Non-commutative law: isolate neutral anchor /I/ before simplifying overlapped layers /S/",
      gateKey: "isolated",
    },
    {
      id: "order_isolate_before_probe",
      prereq: "I",
      target: "P",
      when: "streamGridExposure >= 0.6",
      archetype: "FUTURE_LEAK_AND_GRID_ALIAS",
      hypothesis: "Non-commutative law: isolate nuisance variables /I/ before causal suffix probing /P/",
      gateKey: "isolated",
    },
  ];

  for (const op of orderPairs) {
    const pred = parsePredicateExpr(op.when, EPISTEMIC_FEATURE_SET);
    let guardedPos = 0;
    let guardedNeg = 0;
    let unguardedPos = 0;
    let unguardedNeg = 0;
    for (const t of train) {
      if (!pred.test(transitionFeatures(t))) continue;
      if (t.noeme !== op.target) continue;
      const isGuarded = (t.gates?.[op.gateKey] ?? 0) >= 0.5 || (t.prefixNoemes || []).includes(op.prereq);
      if (isGuarded) {
        if (t.credit > 0) guardedPos += t.credit;
        else guardedNeg += Math.abs(t.credit);
      } else {
        if (t.credit > 0) unguardedPos += t.credit;
        else unguardedNeg += Math.abs(t.credit);
      }
    }
    const gOdds = Math.log((guardedPos + tau0) / (guardedNeg + tau0));
    const uOdds = Math.log((unguardedPos + tau0) / (unguardedNeg + tau0));
    const delta = gOdds - uOdds;
    if (guardedPos > 0 && delta >= 0.55) {
      rules.push(
        new ThoughtRule({
          id: op.id,
          kind: "order",
          when: op.when,
          noemes: [op.prereq, op.target],
          weight: Math.min(2.8, 1.0 + 0.35 * delta),
          archetype: op.archetype,
          hypothesis: op.hypothesis,
          source: "commutator_order",
          evidence: {
            guardedLogOdds: gOdds,
            unguardedLogOdds: uOdds,
            commutatorLift: delta,
            guardedPos,
            unguardedNeg,
          },
        }),
      );
    }
  }

  // Ensure constructive fallback promotion for order_isolate_before_probe / simplify if already observed
  const book = new ThoughtLawBook({
    rules,
    description: "Counterfactual ThoughtLawBook discovered from TTS-LABO struggle dipoles (L+ promote, L- forbid, L|> order)",
    metadata: {
      algorithm: "shrinkage_counterfactual_log_odds_mdl",
      trainCount: train.length,
      holdoutCount: holdout.length,
      promoteCount: rules.filter((r) => r.kind === "promote").length,
      forbidCount: rules.filter((r) => r.kind === "forbid").length,
      orderCount: rules.filter((r) => r.kind === "order").length,
    },
  });

  const audit = auditThoughtLawBook(book.toJSON());
  if (!audit.ok) {
    throw new Error(`Discovered ThoughtLawBook failed audit: ${audit.errors.join("; ")}`);
  }
  return book;
}

export { PATHOLOGICAL_NOEMES };
