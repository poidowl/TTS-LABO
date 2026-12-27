/**
 * Epistemic Operator Algebra — Non-commutative mathematics for problem-solving thought.
 *
 * Acoustic Genesis uses commutative additive shifts for pitch/level.
 * Thought breaks commutativity:
 *   [T_FALSIFY, T_REFRAME] != 0   (arming falsifiers BEFORE reframing prevents Goodhart lock-in)
 *   [T_ISOLATE, T_PROBE]   != 0   (isolating a factor BEFORE probing yields full causal power)
 *
 * Also defines Goodhart Curvature κ_G(∇L_proxy, ∇L_true) and the 12-DOF Lie-group
 * CognitiveVessel (`genesis.cognitive_vessel.v1`) capturing researcher style priors.
 */

import { NOEME_IDS, getNoemeSpec, scrubHygieneText } from "./noemes.mjs";

export const COGNITIVE_VESSEL_SCHEMA = "genesis.cognitive_vessel.v1";

export const SYNDROME_KEYS = Object.freeze([
  "singleMetricPressure",
  "baseOverlap",
  "auxLag",
  "streamGridExposure",
  "edgeTokenRate",
  "churnRate",
  "proxyOrthGap",
  "complexityPressure",
]);

export const GATE_KEYS = Object.freeze([
  "isolated",
  "falsifierArmed",
  "pinchArmed",
  "coupledSync",
  "causalProbed",
  "loudContract",
]);

export const EPISTEMIC_FEATURE_NAMES = Object.freeze([...SYNDROME_KEYS, ...GATE_KEYS]);

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : Number.isFinite(x) ? x : 0);
const round6 = (x) => Number(Number(x).toFixed(6));

/**
 * Immutable epistemic state vector: 8 syndrome observables + 6 active gates + gain/debt/trace.
 */
export class EpistemicState {
  constructor({ gates = {}, syndrome = {}, verifiedGain = 0, epistemicDebt = 0, trace = [] } = {}) {
    this.gates = Object.freeze({
      isolated: clamp01(gates.isolated ?? 0),
      falsifierArmed: clamp01(gates.falsifierArmed ?? 0),
      pinchArmed: clamp01(gates.pinchArmed ?? 0),
      coupledSync: clamp01(gates.coupledSync ?? 0),
      causalProbed: clamp01(gates.causalProbed ?? 0),
      loudContract: clamp01(gates.loudContract ?? 0),
    });
    this.syndrome = Object.freeze({
      singleMetricPressure: clamp01(syndrome.singleMetricPressure ?? 0),
      baseOverlap: clamp01(syndrome.baseOverlap ?? 0),
      auxLag: clamp01(syndrome.auxLag ?? 0),
      streamGridExposure: clamp01(syndrome.streamGridExposure ?? 0),
      edgeTokenRate: clamp01(syndrome.edgeTokenRate ?? 0),
      churnRate: clamp01(syndrome.churnRate ?? 0),
      proxyOrthGap: clamp01(syndrome.proxyOrthGap ?? 0),
      complexityPressure: clamp01(syndrome.complexityPressure ?? 0),
    });
    this.verifiedGain = Math.max(0, Number.isFinite(verifiedGain) ? verifiedGain : 0);
    this.epistemicDebt = Math.max(0, Number.isFinite(epistemicDebt) ? epistemicDebt : 0);
    this.trace = Object.freeze(Array.isArray(trace) ? trace.slice() : []);
    Object.freeze(this);
  }

  features() {
    return {
      ...this.syndrome,
      ...this.gates,
    };
  }

  /**
   * 26-D numeric vector: [8 syndrome, 6 gates, 12 causally decayed prefix noeme counts].
   */
  toVector(decay = 0.72) {
    const vec = new Float64Array(26);
    for (let i = 0; i < SYNDROME_KEYS.length; i++) vec[i] = this.syndrome[SYNDROME_KEYS[i]];
    for (let i = 0; i < GATE_KEYS.length; i++) vec[8 + i] = this.gates[GATE_KEYS[i]];
    for (let t = 0; t < this.trace.length; t++) {
      const id = this.trace[t];
      const idx = NOEME_IDS.indexOf(id);
      if (idx >= 0) {
        const age = this.trace.length - 1 - t;
        vec[14 + idx] += Math.pow(decay, age);
      }
    }
    return vec;
  }

  toStateArray() {
    return [
      this.gates.isolated,
      this.gates.falsifierArmed,
      this.gates.pinchArmed,
      this.gates.coupledSync,
      this.gates.causalProbed,
      this.gates.loudContract,
      this.syndrome.singleMetricPressure,
      this.syndrome.baseOverlap,
      this.syndrome.auxLag,
      this.syndrome.streamGridExposure,
      this.syndrome.edgeTokenRate,
      this.syndrome.churnRate,
      this.syndrome.proxyOrthGap,
      this.syndrome.complexityPressure,
      this.verifiedGain,
      this.epistemicDebt,
    ];
  }

  static neutral(syndromeOverrides = {}) {
    return new EpistemicState({ syndrome: syndromeOverrides });
  }
}

function applySingleNoeme(state, noemeId) {
  getNoemeSpec(noemeId);
  const g = { ...state.gates };
  const s = { ...state.syndrome };
  let gain = state.verifiedGain;
  let debt = state.epistemicDebt;

  switch (noemeId) {
    case "F": {
      g.falsifierArmed = clamp01(Math.max(g.falsifierArmed, 0.6 + 0.4 * g.isolated));
      g.loudContract = clamp01(Math.max(g.loudContract, 0.55 + 0.3 * g.isolated));
      gain += 0.18 / (1.0 + debt);
      break;
    }
    case "I": {
      g.isolated = 1.0;
      s.churnRate = clamp01(s.churnRate * 0.72);
      gain += 0.12 / (1.0 + debt);
      break;
    }
    case "B": {
      g.pinchArmed = clamp01(Math.max(g.pinchArmed, 0.5 + 0.5 * g.falsifierArmed));
      s.proxyOrthGap = clamp01(s.proxyOrthGap * (1.0 - 0.5 * g.pinchArmed));
      gain += 0.16 * (0.45 + 0.55 * g.falsifierArmed) / (1.0 + debt);
      break;
    }
    case "P": {
      g.causalProbed = clamp01(Math.max(g.causalProbed, 0.45 + 0.55 * g.isolated));
      s.streamGridExposure = clamp01(s.streamGridExposure * (1.0 - (0.35 + 0.55 * g.isolated)));
      gain += 0.20 * (0.45 + 0.55 * g.isolated) / (1.0 + debt);
      break;
    }
    case "A": {
      const bonus = 0.2 + 0.5 * g.isolated + 0.3 * g.falsifierArmed;
      s.churnRate = clamp01(s.churnRate * (1.0 - 0.45 * bonus));
      s.complexityPressure = clamp01(s.complexityPressure * (1.0 - 0.3 * bonus));
      gain += 0.17 * bonus / (1.0 + debt);
      break;
    }
    case "H": {
      if (g.falsifierArmed >= 0.45) {
        gain += 0.15 / (1.0 + debt);
      } else {
        debt += 0.08;
      }
      s.proxyOrthGap = clamp01(s.proxyOrthGap * 0.8);
      break;
    }
    case "R": {
      const guarded = g.falsifierArmed >= 0.5 && (s.singleMetricPressure < 0.5 || g.pinchArmed >= 0.5);
      if (guarded) {
        gain += 0.55 * (0.5 + 0.5 * g.falsifierArmed) * (1.0 - 0.35 * s.baseOverlap);
        debt += 0.02;
        s.edgeTokenRate = clamp01(s.edgeTokenRate * 0.4);
      } else {
        gain += 0.12;
        debt += 0.48 + 0.35 * s.singleMetricPressure;
        s.proxyOrthGap = clamp01(s.proxyOrthGap + 0.22);
      }
      break;
    }
    case "C": {
      g.coupledSync = 1.0;
      gain += 0.35 * s.auxLag;
      s.auxLag = clamp01(s.auxLag * 0.25);
      break;
    }
    case "S": {
      const clearFrac = 0.4 + 0.5 * g.isolated;
      const cleared = s.baseOverlap * clearFrac;
      s.baseOverlap = clamp01(s.baseOverlap * (1.0 - clearFrac));
      s.complexityPressure = clamp01(s.complexityPressure * (1.0 - clearFrac));
      gain += 0.28 * cleared + 0.08 * clearFrac;
      break;
    }
    case "G": {
      debt += 0.65;
      s.proxyOrthGap = clamp01(s.proxyOrthGap + 0.55);
      s.singleMetricPressure = clamp01(s.singleMetricPressure + 0.2);
      break;
    }
    case "M": {
      debt += 0.60;
      g.loudContract = 0.0;
      s.edgeTokenRate = clamp01(s.edgeTokenRate + 0.35);
      break;
    }
    case "D": {
      debt += 0.55;
      s.baseOverlap = clamp01(s.baseOverlap + 0.48);
      s.complexityPressure = clamp01(s.complexityPressure + 0.3);
      break;
    }
  }

  return new EpistemicState({
    gates: g,
    syndrome: s,
    verifiedGain: gain,
    epistemicDebt: debt,
    trace: [...state.trace, noemeId],
  });
}

/**
 * Non-commutative endomorphism monoid over `EpistemicState`.
 * `(A.then(B)).apply(s) === B.apply(A.apply(s))`.
 */
export class EpistemicOperator {
  constructor(name, fn) {
    this.name = String(name || "op");
    this._fn = fn;
    Object.freeze(this);
  }

  apply(state) {
    if (!(state instanceof EpistemicState)) {
      state = new EpistemicState(state);
    }
    return this._fn(state);
  }

  then(other) {
    const a = this;
    const b = other instanceof EpistemicOperator ? other : EpistemicOperator.fromSequence(other);
    const label = a.name === "id" ? b.name : b.name === "id" ? a.name : `${a.name}▷${b.name}`;
    return new EpistemicOperator(label, (state) => b.apply(a.apply(state)));
  }

  static identity() {
    return IDENTITY_EPISTEMIC_OP;
  }

  static fromNoeme(id) {
    getNoemeSpec(id);
    return new EpistemicOperator(id, (state) => applySingleNoeme(state, id));
  }

  static fromSequence(ids) {
    const arr = Array.isArray(ids) ? ids : String(ids || "").split("").filter(Boolean);
    let op = EpistemicOperator.identity();
    for (const id of arr) {
      op = op.then(EpistemicOperator.fromNoeme(id));
    }
    return op;
  }
}

const IDENTITY_EPISTEMIC_OP = new EpistemicOperator("id", (state) => state);

/**
 * Compute the non-commutative epistemic commutator between sequence A▷B and B▷A
 * evaluated on a given initial `EpistemicState`.
 */
export function epistemicCommutator(seqA, seqB, state = EpistemicState.neutral()) {
  const opA = seqA instanceof EpistemicOperator ? seqA : EpistemicOperator.fromSequence(seqA);
  const opB = seqB instanceof EpistemicOperator ? seqB : EpistemicOperator.fromSequence(seqB);
  const ab = opA.then(opB).apply(state);
  const ba = opB.then(opA).apply(state);
  const vecAB = ab.toStateArray();
  const vecBA = ba.toStateArray();
  let sq = 0;
  for (let i = 0; i < vecAB.length; i++) {
    const d = vecAB[i] - vecBA[i];
    sq += d * d;
  }
  const l2Norm = Math.sqrt(sq);
  const deltaVerifiedGain = ab.verifiedGain - ba.verifiedGain;
  const deltaEpistemicDebt = ab.epistemicDebt - ba.epistemicDebt;
  return {
    ab: {
      verifiedGain: round6(ab.verifiedGain),
      epistemicDebt: round6(ab.epistemicDebt),
      gates: ab.gates,
    },
    ba: {
      verifiedGain: round6(ba.verifiedGain),
      epistemicDebt: round6(ba.epistemicDebt),
      gates: ba.gates,
    },
    deltaVerifiedGain: round6(deltaVerifiedGain),
    deltaEpistemicDebt: round6(deltaEpistemicDebt),
    l2Norm: round6(l2Norm),
    nonCommutative: l2Norm > 1e-6,
  };
}

/**
 * Goodhart Curvature κ_G(u, v): measures how strongly proxy optimization gradient u
 * diverges from (or opposes) true invariant gradient v.
 *   κ_G(u, v) = max(0, (||u|| / (||v|| + eps)) * (1 - cos(u, v)))
 * Aligned gradients give 0; orthogonal give ~1; opposing give ~2 * ||u||/||v||.
 */
export function goodhartCurvature(gradProxy, gradTrue) {
  if (!Array.isArray(gradProxy) || !Array.isArray(gradTrue) || gradProxy.length !== gradTrue.length) {
    throw new TypeError("gradProxy and gradTrue must be equal-length numeric arrays");
  }
  const eps = 1e-9;
  let dot = 0;
  let nu = 0;
  let nv = 0;
  for (let i = 0; i < gradProxy.length; i++) {
    const u = Number(gradProxy[i]);
    const v = Number(gradTrue[i]);
    dot += u * v;
    nu += u * u;
    nv += v * v;
  }
  const normU = Math.sqrt(nu);
  const normV = Math.sqrt(nv);
  const cos = dot / (normU * normV + eps);
  return Math.max(0, (normU / (normV + eps)) * (1.0 - cos));
}

/**
 * Detect Goodhart divergence across a time series of { proxyScore, invariantScore }.
 */
export function detectGoodhartDivergence(series, { threshold = 0.08 } = {}) {
  if (!Array.isArray(series) || series.length < 2) {
    return { diverged: false, maxProxyGain: 0, maxInvariantDrop: 0, divergenceEvents: 0 };
  }
  let maxProxyGain = 0;
  let maxInvariantDrop = 0;
  let divergenceEvents = 0;
  for (let i = 1; i < series.length; i++) {
    const dProxy = series[i].proxyScore - series[i - 1].proxyScore;
    const dInv = series[i].invariantScore - series[i - 1].invariantScore;
    if (dProxy > maxProxyGain) maxProxyGain = dProxy;
    if (-dInv > maxInvariantDrop) maxInvariantDrop = -dInv;
    if (dProxy > threshold && dInv < -threshold) {
      divergenceEvents++;
    }
  }
  return {
    diverged: divergenceEvents > 0,
    maxProxyGain: round6(maxProxyGain),
    maxInvariantDrop: round6(maxInvariantDrop),
    divergenceEvents,
  };
}

/**
 * 12-DOF abelian Lie group of Noeme log-prior preferences (`genesis.cognitive_vessel.v1`).
 * Captures researcher / agent cognitive style orthogonally to domain-specific `ThoughtLawBook`.
 */
export class CognitiveVessel {
  constructor(logPriors = {}, { name = "balanced", description = "" } = {}) {
    const coords = {};
    for (const id of NOEME_IDS) {
      const val = Number(logPriors[id] ?? 0);
      coords[id] = Number.isFinite(val) ? Math.max(-4.0, Math.min(4.0, val)) : 0;
    }
    this.logPriors = Object.freeze(coords);
    this.name = scrubHygieneText(name || "balanced");
    this.description = scrubHygieneText(description || "");
    Object.freeze(this);
  }

  static neutral(name = "neutral") {
    return new CognitiveVessel({}, { name, description: "Identity cognitive vessel (uniform prior)" });
  }

  /**
   * Lie algebra log map (returns plain 12-DOF tangent coordinate object).
   */
  log() {
    return { ...this.logPriors };
  }

  /**
   * Lie algebra exp map from 12-DOF tangent coordinates.
   */
  static exp(tangent, meta = {}) {
    return new CognitiveVessel(tangent, meta);
  }

  then(other) {
    const out = {};
    for (const id of NOEME_IDS) {
      out[id] = this.logPriors[id] + other.logPriors[id];
    }
    return new CognitiveVessel(out, { name: `${this.name}*${other.name}` });
  }

  inverse() {
    const out = {};
    for (const id of NOEME_IDS) {
      out[id] = -this.logPriors[id];
    }
    return new CognitiveVessel(out, { name: `${this.name}_inv` });
  }

  scale(k) {
    const out = {};
    for (const id of NOEME_IDS) {
      out[id] = this.logPriors[id] * k;
    }
    return new CognitiveVessel(out, { name: `${this.name}^${Number(k).toFixed(2)}` });
  }

  static morph(a, b, t) {
    const u = clamp01(t);
    const out = {};
    for (const id of NOEME_IDS) {
      out[id] = (1 - u) * a.logPriors[id] + u * b.logPriors[id];
    }
    return new CognitiveVessel(out, { name: `${a.name}_${b.name}_${u.toFixed(2)}` });
  }

  distanceTo(other) {
    let sq = 0;
    for (const id of NOEME_IDS) {
      const d = this.logPriors[id] - other.logPriors[id];
      sq += d * d;
    }
    return Math.sqrt(sq);
  }

  toJSON() {
    const rounded = {};
    for (const id of NOEME_IDS) rounded[id] = round6(this.logPriors[id]);
    return {
      schema: COGNITIVE_VESSEL_SCHEMA,
      name: this.name,
      description: this.description,
      logPriors: rounded,
    };
  }

  static fromJSON(doc) {
    const audit = auditCognitiveVessel(doc);
    if (!audit.ok) {
      throw new Error(`Invalid CognitiveVessel JSON: ${audit.errors.join("; ")}`);
    }
    return new CognitiveVessel(doc.logPriors, { name: doc.name, description: doc.description });
  }
}

export function auditCognitiveVessel(doc) {
  const errors = [];
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    return { ok: false, byteLength: 0, errors: ["CognitiveVessel must be an object"] };
  }
  if (doc.schema !== COGNITIVE_VESSEL_SCHEMA) {
    errors.push(`Expected schema ${COGNITIVE_VESSEL_SCHEMA}, got ${doc.schema}`);
  }
  if (!doc.logPriors || typeof doc.logPriors !== "object") {
    errors.push("Missing logPriors map");
  } else {
    for (const id of NOEME_IDS) {
      const v = doc.logPriors[id];
      if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) > 4.0001) {
        errors.push(`Invalid logPrior for ${id}: ${v}`);
      }
    }
    for (const k of Object.keys(doc.logPriors)) {
      if (!NOEME_IDS.includes(k)) errors.push(`Unknown Noeme key in logPriors: ${k}`);
    }
  }
  const bytes = Buffer.byteLength(JSON.stringify(doc), "utf8");
  if (bytes > 1024) errors.push(`CognitiveVessel exceeds 1024 B cap (${bytes} B)`);
  return { ok: errors.length === 0, byteLength: bytes, errors };
}

export const BUILT_IN_COGNITIVE_VESSELS = Object.freeze({
  astra_empirical: new CognitiveVessel(
    { F: 0.7, I: 1.0, B: 0.5, P: 1.1, A: 1.2, H: 0.9, R: 0.4, C: 0.3, S: 0.4, G: -1.5, M: -1.6, D: -1.2 },
    { name: "astra_empirical", description: "Empirical isolation, causal probing, and ablation-first style" },
  ),
  neon_physics: new CognitiveVessel(
    { F: 0.9, I: 0.8, B: 1.3, P: 0.6, A: 0.6, H: 0.6, R: 0.9, C: 1.2, S: 0.8, G: -1.6, M: -1.2, D: -1.4 },
    { name: "neon_physics", description: "Physical pinch-gating, cross-pathway coupling, and parsimonious modeling" },
  ),
  carbon_gatekeeper: new CognitiveVessel(
    { F: 1.3, I: 0.6, B: 1.0, P: 0.7, A: 0.7, H: 1.1, R: 0.7, C: 0.5, S: 0.7, G: -1.8, M: -1.8, D: -1.3 },
    { name: "carbon_gatekeeper", description: "Falsifier-first AND-gate and strict holdout verification style" },
  ),
  balanced_architect: new CognitiveVessel(
    { F: 0.5, I: 0.5, B: 0.5, P: 0.5, A: 0.5, H: 0.5, R: 0.5, C: 0.5, S: 0.5, G: -0.8, M: -0.8, D: -0.8 },
    { name: "balanced_architect", description: "Balanced constructive epistemic prior" },
  ),
  naive_rusher: new CognitiveVessel(
    { F: -0.6, I: -0.5, B: -0.4, P: -0.5, A: -0.4, H: -0.5, R: 0.8, C: -0.3, S: -0.4, G: 0.9, M: 0.8, D: 0.7 },
    { name: "naive_rusher", description: "Unconstrained rushing style vulnerable to Goodhart and silent fallback" },
  ),
});
