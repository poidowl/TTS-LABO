/**
 * Domain-independent "Law Discovery -> Anti-Goodhart Falsification -> Operator Execution"
 * core engine (`genesis.lawbook.v1`).
 *
 * Replaces raw lookup/parrot tables with compact, auditable, conditional symbolic
 * operator rules promoted only after passing MDL train gain, unseen holdout gain,
 * hard anti-Goodhart falsifiers, leave-one-out ablation, and JSON roundtrip replay.
 */

import { parseLawExpr, parsePredicateExpr } from "./expr.mjs";
import { checkDimensionalConsistency } from "./algebra_forge.mjs";

export const LAWBOOK_SCHEMA = "genesis.lawbook.v1";
export const MAX_LAWBOOK_RULES = 32;
export const MAX_LAWBOOK_BYTES = 16384;

const FORBIDDEN_PARROT_KEYS = new Set([
  "env129",
  "timbre129",
  "targets",
  "samples",
  "pcm",
  "wav",
  "frames",
  "koe",
  "bank",
  "lut",
]);

const round5 = (x) => (typeof x === "number" && Number.isFinite(x) ? Number(x.toFixed(5)) : x);

/**
 * Verify a serialized `genesis.lawbook.v1` JSON document contains strictly compact
 * symbolic rules — zero recordings, zero raw spectral arrays, zero lookup banks.
 */
export function auditLawBook(doc) {
  const errors = [];
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    return { ok: false, ruleCount: 0, byteLength: 0, errors: ["LawBook must be a JSON object"] };
  }
  if (doc.schema !== LAWBOOK_SCHEMA) {
    errors.push(`Expected schema "${LAWBOOK_SCHEMA}", got "${doc.schema}"`);
  }
  if (typeof doc.domain !== "string" || !doc.domain.trim()) {
    errors.push("LawBook domain must be a non-empty string");
  }
  if (!Array.isArray(doc.rules)) {
    errors.push("LawBook rules must be an array");
  } else if (doc.rules.length > MAX_LAWBOOK_RULES) {
    errors.push(`LawBook exceeds rule cap (${doc.rules.length} > ${MAX_LAWBOOK_RULES})`);
  }

  function walk(node, path) {
    if (node === null || node === undefined) return;
    if (typeof node === "number") {
      if (!Number.isFinite(node)) errors.push(`Non-finite number at ${path}`);
      return;
    }
    if (Array.isArray(node)) {
      if (path !== "rules" && node.length > 8) {
        errors.push(`Array at ${path} exceeds anti-parrot cap (len=${node.length} > 8)`);
      }
      for (let i = 0; i < node.length; i++) walk(node[i], `${path}[${i}]`);
      return;
    }
    if (typeof node === "object") {
      for (const [k, v] of Object.entries(node)) {
        if (FORBIDDEN_PARROT_KEYS.has(k.toLowerCase())) {
          errors.push(`Forbidden parrot/audio key "${k}" at ${path || "root"}`);
        }
        walk(v, path ? `${path}.${k}` : k);
      }
    }
  }
  walk(doc, "");

  const serialized = JSON.stringify(doc);
  const byteLength =
    typeof Buffer !== "undefined"
      ? Buffer.byteLength(serialized, "utf8")
      : new TextEncoder().encode(serialized).length;
  if (byteLength > MAX_LAWBOOK_BYTES) {
    errors.push(`Serialized LawBook exceeds byte cap (${byteLength} B > ${MAX_LAWBOOK_BYTES} B)`);
  }

  return {
    ok: errors.length === 0,
    ruleCount: Array.isArray(doc.rules) ? doc.rules.length : 0,
    byteLength,
    errors,
  };
}

/**
 * Define a discovery/execution domain with symbolic features, typed generators,
 * operator composition, execution, evaluation, and Anti-Goodhart falsifiers.
 */
export function defineDomain(spec) {
  if (!spec || typeof spec.name !== "string" || !spec.name.trim()) {
    throw new TypeError("Domain requires a non-empty name");
  }
  if (!Array.isArray(spec.features) || spec.features.length === 0) {
    throw new TypeError("Domain requires a non-empty features array");
  }
  if (!spec.generators || typeof spec.generators !== "object" || Object.keys(spec.generators).length === 0) {
    throw new TypeError("Domain requires a non-empty generators map");
  }
  for (const req of ["composeOps", "executeProgram", "evaluateEpisode"]) {
    if (typeof spec[req] !== "function") {
      throw new TypeError(`Domain "${spec.name}" missing function ${req}`);
    }
  }
  const features = spec.features.map((f) =>
    typeof f === "string"
      ? Object.freeze({ name: f, description: "", unit: null })
      : Object.freeze({
          name: String(f.name),
          description: String(f.description || ""),
          unit: f.unit ? Object.freeze({ ...f.unit }) : null,
        }),
  );
  const featureNames = new Set(features.map((f) => f.name));
  const generators = {};
  for (const [k, g] of Object.entries(spec.generators)) {
    generators[k] = Object.freeze({
      name: k,
      min: Number(g.min),
      max: Number(g.max),
      neutral: Number(g.neutral ?? 0.0),
      description: String(g.description || ""),
      binaryHint: Boolean(g.binaryHint),
      unit: g.unit !== undefined && g.unit !== null ? Object.freeze({ ...g.unit }) : null,
      toOp: g.toOp,
    });
  }
  return Object.freeze({
    name: spec.name.trim(),
    description: String(spec.description || ""),
    features: Object.freeze(features),
    featureNames,
    generators: Object.freeze(generators),
    identityOp: spec.identityOp,
    composeOps: spec.composeOps,
    executeProgram: spec.executeProgram,
    evaluateEpisode: spec.evaluateEpisode,
    falsifiers: Object.freeze(Array.isArray(spec.falsifiers) ? spec.falsifiers.slice() : []),
    extractStepContexts: spec.extractStepContexts || null,
    diagnose: spec.diagnose || null,
    basisTemplates: spec.basisTemplates || null,
    includeGenericInteractions: Boolean(spec.includeGenericInteractions),
  });
}

/**
 * Single declarative conditional symbolic operator rule.
 */
export class LawRule {
  constructor({
    id,
    generator,
    when = "true",
    expr,
    hypothesis = "",
    source = "algebraic",
    evidence = {},
  }) {
    if (!generator || typeof generator !== "string") {
      throw new TypeError("LawRule requires a generator name");
    }
    this.id = String(id || `r_${generator}`);
    this.generator = generator;
    this.when = String(when ?? "true").trim() || "true";
    this.expr = String(expr ?? "").trim();
    if (!this.expr) throw new TypeError("LawRule requires a non-empty expr");
    this.hypothesis = String(hypothesis || "");
    this.source = String(source || "algebraic");
    const cleanEv = {};
    if (evidence && typeof evidence === "object") {
      for (const [k, v] of Object.entries(evidence)) {
        if (typeof v === "number" && Number.isFinite(v)) cleanEv[k] = round5(v);
      }
    }
    this.evidence = Object.freeze(cleanEv);
    this._compiledCache = new WeakMap();
    Object.freeze(this);
  }

  compile(domain) {
    const cached = this._compiledCache.get(domain);
    if (cached) return cached;
    const gen = domain.generators[this.generator];
    if (!gen) {
      throw new SyntaxError(`Unknown generator "${this.generator}" for domain "${domain.name}"`);
    }
    const pred = parsePredicateExpr(this.when, domain.featureNames);
    const valExpr = parseLawExpr(this.expr, domain.featureNames);
    const totalComplexity = Number((pred.complexity + valExpr.complexity).toFixed(4));
    const compiled = Object.freeze({
      gen,
      pred,
      valExpr,
      totalComplexity,
      signature: `${this.generator}|${pred.canonical}|${valExpr.canonical}`,
    });
    this._compiledCache.set(domain, compiled);
    return compiled;
  }

  applyAt(domain, ctx) {
    const c = this.compile(domain);
    if (!c.pred.test(ctx)) {
      return { fired: false, value: c.gen.neutral, op: domain.identityOp };
    }
    const value = c.valExpr.eval(ctx, c.gen.min, c.gen.max);
    return {
      fired: true,
      value,
      op: c.gen.toOp(value, ctx),
    };
  }

  withEvidence(extra) {
    return new LawRule({
      id: this.id,
      generator: this.generator,
      when: this.when,
      expr: this.expr,
      hypothesis: this.hypothesis,
      source: this.source,
      evidence: { ...this.evidence, ...extra },
    });
  }

  toJSON() {
    return {
      id: this.id,
      generator: this.generator,
      when: this.when,
      expr: this.expr,
      hypothesis: this.hypothesis,
      source: this.source,
      evidence: { ...this.evidence },
    };
  }

  static fromJSON(doc) {
    if (!doc || typeof doc !== "object") throw new TypeError("LawRule JSON must be an object");
    return new LawRule(doc);
  }
}

/**
 * Auditable ordered program of `LawRule`s (`genesis.lawbook.v1`).
 */
export class LawBook {
  constructor({ domain, rules = [], description = "", metadata = {} }) {
    if (typeof domain !== "string" || !domain.trim()) {
      throw new TypeError("LawBook requires a domain string");
    }
    this.domain = domain.trim();
    this.description = String(description || "");
    this.rules = Object.freeze(rules.map((r) => (r instanceof LawRule ? r : new LawRule(r))));
    const cleanMeta = {};
    if (metadata && typeof metadata === "object") {
      for (const [k, v] of Object.entries(metadata)) {
        if (typeof v === "string" || typeof v === "boolean") cleanMeta[k] = v;
        else if (typeof v === "number" && Number.isFinite(v)) cleanMeta[k] = round5(v);
      }
    }
    this.metadata = Object.freeze(cleanMeta);
    Object.freeze(this);
  }

  static empty(domainName, description = "Empty baseline LawBook (0 discovered rules)") {
    return new LawBook({ domain: domainName, rules: [], description });
  }

  append(rule) {
    const r = rule instanceof LawRule ? rule : new LawRule(rule);
    return new LawBook({
      domain: this.domain,
      rules: this.rules.concat([r]),
      description: this.description,
      metadata: this.metadata,
    });
  }

  without(ruleId) {
    return new LawBook({
      domain: this.domain,
      rules: this.rules.filter((r) => r.id !== ruleId),
      description: this.description,
      metadata: this.metadata,
    });
  }

  withRules(nextRules, extraMeta = {}) {
    return new LawBook({
      domain: this.domain,
      rules: nextRules,
      description: this.description,
      metadata: { ...this.metadata, ...extraMeta },
    });
  }

  operatorAt(domain, ctx) {
    let op = domain.identityOp;
    const fired = [];
    for (const rule of this.rules) {
      const res = rule.applyAt(domain, ctx);
      if (res.fired) {
        op = domain.composeOps(op, res.op);
        fired.push({
          id: rule.id,
          generator: rule.generator,
          value: round5(res.value),
        });
      }
    }
    return { op, fired };
  }

  execute(domain, input, opts = {}) {
    if (domain.name !== this.domain) {
      throw new Error(`LawBook domain mismatch: book="${this.domain}" vs domain="${domain.name}"`);
    }
    return domain.executeProgram(this, input, opts);
  }

  toJSON() {
    return {
      schema: LAWBOOK_SCHEMA,
      domain: this.domain,
      description: this.description,
      metadata: { ...this.metadata },
      rules: this.rules.map((r) => r.toJSON()),
    };
  }

  static fromJSON(doc) {
    const audit = auditLawBook(doc);
    if (!audit.ok) {
      throw new Error(`LawBook audit failed: ${audit.errors.join("; ")}`);
    }
    return new LawBook({
      domain: doc.domain,
      description: doc.description || "",
      metadata: doc.metadata || {},
      rules: doc.rules.map((r) => LawRule.fromJSON(r)),
    });
  }
}

function defaultDiagnose(domain, lawBook, episodes, splitEval) {
  const meanLoss = splitEval.meanLoss;
  const featureStats = {};
  if (domain.extractStepContexts) {
    const steps = [];
    for (let i = 0; i < episodes.length; i++) {
      const s = domain.extractStepContexts(episodes[i], lawBook, splitEval.results[i]);
      if (Array.isArray(s)) steps.push(...s);
    }
    for (const feat of domain.features) {
      const k = feat.name;
      let sumX = 0;
      let sumR = 0;
      let cnt = 0;
      for (const st of steps) {
        if (st && typeof st[k] === "number" && typeof st.residual === "number") {
          sumX += st[k];
          sumR += st.residual;
          cnt++;
        }
      }
      if (cnt >= 3) {
        const mx = sumX / cnt;
        const mr = sumR / cnt;
        let num = 0;
        let dx2 = 0;
        let dr2 = 0;
        for (const st of steps) {
          if (st && typeof st[k] === "number" && typeof st.residual === "number") {
            const dx = st[k] - mx;
            const dr = st.residual - mr;
            num += dx * dr;
            dx2 += dx * dx;
            dr2 += dr * dr;
          }
        }
        const corr = dx2 > 1e-12 && dr2 > 1e-12 ? num / Math.sqrt(dx2 * dr2) : 0.0;
        featureStats[k] = round5(corr);
      }
    }
  }
  return { meanLoss: round5(meanLoss), ruleCount: lawBook.rules.length, featureCorrelations: featureStats };
}

/**
 * Closed-loop scientific engine:
 *   Diagnose -> Propose (Algebraic / Local LLM) -> 5-Gate Falsification Sieve -> Execute
 */
export class GenesisDiscoveryEngine {
  constructor({ domain, proposer, mdlWeight = 0.004, minGain = 0.005, maxRules = 12, pruneRedundant = true }) {
    this.domain = domain;
    this.proposer = proposer;
    this.mdlWeight = mdlWeight;
    this.minGain = minGain;
    this.maxRules = maxRules;
    this.pruneRedundant = Boolean(pruneRedundant);
  }

  evaluateSplit(lawBook, episodes, opts = {}) {
    const results = episodes.map((ep) => this.domain.evaluateEpisode(lawBook, ep, opts));
    const meanLoss =
      results.length > 0
        ? results.reduce((acc, r) => acc + r.loss, 0.0) / results.length
        : 0.0;
    return { meanLoss, results };
  }

  runFalsifiers(lawBook, episodes, splitEval) {
    const checks = [];
    const failedIds = [];
    for (const f of this.domain.falsifiers) {
      let res;
      try {
        res = f.check(lawBook, episodes, splitEval);
      } catch (err) {
        res = { ok: false, reason: `Exception: ${err.message}` };
      }
      const ok = Boolean(res?.ok);
      checks.push({
        id: f.id,
        ok,
        reason: String(res?.reason || (ok ? "PASS" : "FAILED")),
        metrics: res?.metrics || null,
      });
      if (!ok) failedIds.push(f.id);
    }
    return { ok: failedIds.length === 0, checks, failedIds };
  }

  sieveCandidate(baseBook, candidateSpec, train, holdout, baseTrainEval, baseHoldoutEval, nextRuleId) {
    let rule;
    let compiled;
    try {
      rule = new LawRule({
        id: candidateSpec.id || nextRuleId,
        generator: candidateSpec.generator,
        when: candidateSpec.when ?? "true",
        expr: candidateSpec.expr,
        hypothesis: candidateSpec.hypothesis || "",
        source: candidateSpec.source || "algebraic",
      });
      compiled = rule.compile(this.domain);
    } catch (err) {
      return {
        accepted: false,
        stage: "syntax_or_eval",
        reason: err.message,
        candidate: candidateSpec,
      };
    }

    const dimCheck = checkDimensionalConsistency(rule, this.domain);
    if (!dimCheck.ok) {
      return {
        accepted: false,
        stage: "dimensional_type",
        reason: dimCheck.reason,
        signature: compiled.signature,
        candidate: rule.toJSON(),
      };
    }

    const candBook = baseBook.append(rule);
    const audit = auditLawBook(candBook.toJSON());
    if (!audit.ok) {
      return {
        accepted: false,
        stage: "audit",
        reason: audit.errors.join("; "),
        signature: compiled.signature,
        candidate: rule.toJSON(),
      };
    }

    let trainEval;
    try {
      trainEval = this.evaluateSplit(candBook, train, { fast: false });
    } catch (err) {
      return {
        accepted: false,
        stage: "syntax_or_eval",
        reason: err.message,
        signature: compiled.signature,
        candidate: rule.toJSON(),
      };
    }

    const trainGain = baseTrainEval.meanLoss - trainEval.meanLoss;
    const threshold = this.minGain + this.mdlWeight * compiled.totalComplexity;

    if (!Number.isFinite(trainGain) || trainGain < threshold) {
      return {
        accepted: false,
        stage: "train_mdl",
        reason: `trainGain ${trainGain.toFixed(4)} < min+MDL ${threshold.toFixed(4)}`,
        trainGain: round5(trainGain),
        holdoutGain: null,
        complexity: compiled.totalComplexity,
        signature: compiled.signature,
        candidate: rule.toJSON(),
      };
    }

    let holdoutEval;
    try {
      holdoutEval = holdout.length > 0
        ? this.evaluateSplit(candBook, holdout, { fast: false })
        : { meanLoss: 0, results: [] };
    } catch (err) {
      return {
        accepted: false,
        stage: "syntax_or_eval",
        reason: err.message,
        signature: compiled.signature,
        candidate: rule.toJSON(),
      };
    }

    const holdoutGain = baseHoldoutEval.meanLoss - holdoutEval.meanLoss;

    if (holdout.length > 0 && (!Number.isFinite(holdoutGain) || holdoutGain <= 0.0)) {
      return {
        accepted: false,
        stage: "holdout",
        reason: `holdoutGain ${holdoutGain.toFixed(4)} <= 0 (did not generalize)`,
        trainGain: round5(trainGain),
        holdoutGain: round5(holdoutGain),
        complexity: compiled.totalComplexity,
        signature: compiled.signature,
        candidate: rule.toJSON(),
      };
    }

    const fTrain = this.runFalsifiers(candBook, train, trainEval);
    const fHold = holdout.length > 0 ? this.runFalsifiers(candBook, holdout, holdoutEval) : { ok: true, failedIds: [], checks: [] };
    if (!fTrain.ok || !fHold.ok) {
      const failed = Array.from(new Set([...fTrain.failedIds, ...fHold.failedIds]));
      const detail = [...fTrain.checks, ...fHold.checks]
        .filter((c) => !c.ok)
        .map((c) => `${c.id}: ${c.reason}`)
        .join("; ");
      return {
        accepted: false,
        stage: "falsifier",
        reason: detail || `Failed falsifiers: ${failed.join(", ")}`,
        failedFalsifiers: failed,
        trainGain: round5(trainGain),
        holdoutGain: round5(holdoutGain),
        complexity: compiled.totalComplexity,
        signature: compiled.signature,
        candidate: rule.toJSON(),
      };
    }

    const promotedRule = rule.withEvidence({
      trainLossBefore: baseTrainEval.meanLoss,
      trainLossAfter: trainEval.meanLoss,
      holdoutLossBefore: baseHoldoutEval.meanLoss,
      holdoutLossAfter: holdoutEval.meanLoss,
      trainGain,
      holdoutGain,
      complexity: compiled.totalComplexity,
    });
    const nextBook = baseBook.append(promotedRule);
    return {
      accepted: true,
      stage: "promoted",
      reason: "Passed MDL train gain, unseen holdout gain, and all falsifiers",
      rule: promotedRule,
      nextBook,
      trainEval,
      holdoutEval,
      trainGain: round5(trainGain),
      holdoutGain: round5(holdoutGain),
      complexity: compiled.totalComplexity,
      score: trainGain - this.mdlWeight * compiled.totalComplexity,
      signature: compiled.signature,
      candidate: promotedRule.toJSON(),
    };
  }

  async discover({
    train,
    holdout = [],
    seedLawBook = null,
    rounds = 5,
    maxFullEvalsPerRound = 8,
  }) {
    if (!Array.isArray(train) || train.length === 0) {
      throw new Error("Discovery requires non-empty train episodes");
    }
    let currentBook = seedLawBook || LawBook.empty(this.domain.name);
    let curTrainEval = this.evaluateSplit(currentBook, train, { fast: false });
    let curHoldoutEval = this.evaluateSplit(currentBook, holdout, { fast: false });

    const baseline = {
      trainLoss: round5(curTrainEval.meanLoss),
      holdoutLoss: round5(curHoldoutEval.meanLoss),
      trainFalsifiers: this.runFalsifiers(currentBook, train, curTrainEval),
      holdoutFalsifiers:
        holdout.length > 0 ? this.runFalsifiers(currentBook, holdout, curHoldoutEval) : { ok: true, checks: [], failedIds: [] },
    };

    const ledger = [];
    const history = [];
    const seenSignatures = new Set();
    const notes = [];
    for (const r of currentBook.rules) {
      seenSignatures.add(r.compile(this.domain).signature);
    }

    for (let round = 1; round <= rounds; round++) {
      if (currentBook.rules.length >= this.maxRules) break;
      const diagnosis = this.domain.diagnose
        ? this.domain.diagnose(this.domain, currentBook, train, curTrainEval)
        : defaultDiagnose(this.domain, currentBook, train, curTrainEval);

      const proposalRes = await this.proposer.propose({
        domain: this.domain,
        currentBook,
        diagnosis,
        train,
        curTrainEval,
        round,
        ledger,
        seenSignatures,
        mdlWeight: this.mdlWeight,
      });

      const candidates = Array.isArray(proposalRes) ? proposalRes : proposalRes?.candidates || [];
      if (proposalRes?.notes?.length) notes.push(...proposalRes.notes);

      // Prioritize external/LLM hypotheses before algebraic candidates so they are always tested
      const prioritized = [
        ...candidates.filter((c) => c.source && c.source !== "algebraic"),
        ...candidates.filter((c) => !c.source || c.source === "algebraic"),
      ];

      let evalCount = 0;
      let bestPromoted = null;
      const roundEntries = [];

      for (const cand of prioritized) {
        if (evalCount >= maxFullEvalsPerRound) break;
        // Pre-deduplicate syntactically valid candidates already tested
        let preSig = null;
        try {
          const preRule = new LawRule({
            id: `probe`,
            generator: cand.generator,
            when: cand.when ?? "true",
            expr: cand.expr,
            source: cand.source || "algebraic",
          });
          preSig = preRule.compile(this.domain).signature;
          if (seenSignatures.has(preSig)) continue;
        } catch {
          // Let sieveCandidate record syntax error cleanly
        }

        evalCount++;
        const nextId = `r${round}_${currentBook.rules.length + 1}`;
        const verdict = this.sieveCandidate(
          currentBook,
          cand,
          train,
          holdout,
          curTrainEval,
          curHoldoutEval,
          nextId,
        );
        // Only lock out rejected candidates permanently; valid runner-ups stay eligible next round.
        if (!verdict.accepted) {
          if (verdict.signature) seenSignatures.add(verdict.signature);
          else if (preSig) seenSignatures.add(preSig);
        }

        const entry = {
          round,
          accepted: verdict.accepted,
          stage: verdict.stage,
          source: cand.source || "algebraic",
          generator: cand.generator,
          when: cand.when ?? "true",
          expr: cand.expr,
          hypothesis: cand.hypothesis || "",
          trainGain: verdict.trainGain ?? null,
          holdoutGain: verdict.holdoutGain ?? null,
          complexity: verdict.complexity ?? null,
          failedFalsifiers: verdict.failedFalsifiers || [],
          reason: verdict.reason,
        };
        ledger.push(entry);
        roundEntries.push(entry);

        if (verdict.accepted) {
          if (!bestPromoted || verdict.score > bestPromoted.score) {
            bestPromoted = verdict;
          }
        }
      }

      if (!bestPromoted) {
        history.push({
          round,
          promoted: null,
          tested: roundEntries.length,
          trainLoss: round5(curTrainEval.meanLoss),
          holdoutLoss: round5(curHoldoutEval.meanLoss),
        });
        break;
      }

      if (bestPromoted.signature) seenSignatures.add(bestPromoted.signature);
      currentBook = bestPromoted.nextBook;
      curTrainEval = bestPromoted.trainEval;
      curHoldoutEval = bestPromoted.holdoutEval;
      history.push({
        round,
        promoted: bestPromoted.rule.toJSON(),
        tested: roundEntries.length,
        trainLoss: round5(curTrainEval.meanLoss),
        holdoutLoss: round5(curHoldoutEval.meanLoss),
      });
    }

    // Post-discovery greedy backward causal pruning (drops redundant rules with ablationDelta <= 0)
    if (this.pruneRedundant && currentBook.rules.length > 1) {
      let pruned = true;
      while (pruned && currentBook.rules.length > 1) {
        pruned = false;
        let worst = null;
        for (const r of currentBook.rules) {
          const withoutBook = currentBook.without(r.id);
          const withoutTrainEval = this.evaluateSplit(withoutBook, train, { fast: false });
          const ablationDelta = withoutTrainEval.meanLoss - curTrainEval.meanLoss;
          if (ablationDelta <= 1e-6 && (!worst || ablationDelta < worst.ablationDelta)) {
            worst = { rule: r, withoutBook, withoutTrainEval, ablationDelta };
          }
        }
        if (worst) {
          const withoutHoldEval = holdout.length > 0
            ? this.evaluateSplit(worst.withoutBook, holdout, { fast: false })
            : { meanLoss: 0, results: [] };
          const holdOk = holdout.length === 0 || withoutHoldEval.meanLoss <= curHoldoutEval.meanLoss + 1e-9;
          const fTrain = this.runFalsifiers(worst.withoutBook, train, worst.withoutTrainEval);
          const fHold = holdout.length > 0
            ? this.runFalsifiers(worst.withoutBook, holdout, withoutHoldEval)
            : { ok: true, checks: [], failedIds: [] };
          if (holdOk && fTrain.ok && fHold.ok) {
            currentBook = worst.withoutBook;
            curTrainEval = worst.withoutTrainEval;
            curHoldoutEval = withoutHoldEval;
            notes.push(`Pruned redundant rule ${worst.rule.id} (ablationDelta=${worst.ablationDelta.toFixed(5)})`);
            pruned = true;
          }
        }
      }
    }

    // Post-discovery leave-one-out ablation on train (every kept rule proves causal worth)
    const ablatedRules = currentBook.rules.map((r) => {
      const withoutEval = this.evaluateSplit(currentBook.without(r.id), train, { fast: false });
      const ablationDelta = withoutEval.meanLoss - curTrainEval.meanLoss;
      return r.withEvidence({ ablationDelta });
    });

    const finalJson = currentBook
      .withRules(ablatedRules, {
        roundsCompleted: history.length,
        trainLossBaseline: baseline.trainLoss,
        trainLossFinal: round5(curTrainEval.meanLoss),
        holdoutLossBaseline: baseline.holdoutLoss,
        holdoutLossFinal: round5(curHoldoutEval.meanLoss),
      })
      .toJSON();

    // Gate 5: strict JSON serialization roundtrip verification
    const finalBook = LawBook.fromJSON(finalJson);
    const audit = auditLawBook(finalJson);

    return {
      lawBook: finalBook,
      audit,
      baseline,
      final: {
        trainLoss: round5(curTrainEval.meanLoss),
        holdoutLoss: round5(curHoldoutEval.meanLoss),
        trainFalsifiers: this.runFalsifiers(finalBook, train, curTrainEval),
        holdoutFalsifiers:
          holdout.length > 0 ? this.runFalsifiers(finalBook, holdout, curHoldoutEval) : { ok: true, checks: [], failedIds: [] },
      },
      ledger,
      history,
      notes,
    };
  }
}
