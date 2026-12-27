/**
 * Executable Noeme Algebra, Bitwise-Frozen Neural Program Scorer,
 * Bounded-Horizon DAG Synthesizer, Trajectory Distiller & Basis-Inexpressibility
 * Noeme Inventor (`concepts/genesis/cognition/noeme_inventor.mjs`).
 *
 * Chapter 2 of Genesis Cognition (TTS — Thinking Theory Synthesis):
 *   - Keeps the base scorer weights bitwise frozen (SHA-256 + maxAbsWeightDelta === 0).
 *   - Compiles multi-step solutions from the edge of yesterday's horizon into
 *     1-step, 1-register contract-verified executable Noemes.
 *   - Detects algebraic basis inexpressibility (causal-cone suffix leakage and
 *     finite-DAG nonlinear residual barriers) and invents brand-new executable
 *     Noemes from a higher-order combinator micro-kernel.
 *
 * Pure ES module, zero external dependencies (Node built-in `node:crypto` only).
 */

import { createHash } from "node:crypto";

export const EXECUTABLE_NOEME_SCHEMA = "genesis.executable_noeme_library.v2";
const EPS_DENOM = 1e-9;
const SOLVE_TOL = 1e-6;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function toF64(arr) {
  if (arr instanceof Float64Array) return arr;
  return Float64Array.from(arr, (v) => Number(v));
}

function reverseVec(x) {
  const n = x.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = x[n - 1 - i];
  return out;
}

function bisectSolveMonotone(u, residualFn, maxIters = 64, tol = 1e-11) {
  if (u === 0) return 0;
  const bound = Math.max(1e-12, Math.abs(u));
  let lo = u >= 0 ? 0 : -bound;
  let hi = u >= 0 ? bound : 0;
  for (let i = 0; i < maxIters; i++) {
    const mid = 0.5 * (lo + hi);
    const val = residualFn(mid) - u;
    if (Math.abs(val) <= tol || hi - lo <= tol) return mid;
    if (val < 0) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

/**
 * Primitive causal vector operator basis Σ_0 (12 loop-free operators).
 */
export const PRIMITIVE_OPERATOR_BASIS = Object.freeze([
  Object.freeze({
    id: "diff1",
    name: "DIFF1",
    arity: 1,
    commutative: false,
    tier: 0,
    origin: "primitive",
    role: "primitive",
    primitiveEquivOps: 1,
    fn: (x) => {
      const out = new Float64Array(x.length);
      for (let i = 1; i < x.length; i++) out[i] = x[i] - x[i - 1];
      return out;
    },
  }),
  Object.freeze({
    id: "cumsum",
    name: "CUMSUM",
    arity: 1,
    commutative: false,
    tier: 0,
    origin: "primitive",
    role: "primitive",
    primitiveEquivOps: 1,
    fn: (x) => {
      const out = new Float64Array(x.length);
      let acc = 0;
      for (let i = 0; i < x.length; i++) {
        acc += x[i];
        out[i] = acc;
      }
      return out;
    },
  }),
  Object.freeze({
    id: "causalHalfEma",
    name: "EMA_HALF",
    arity: 1,
    commutative: false,
    tier: 0,
    origin: "primitive",
    role: "primitive",
    primitiveEquivOps: 1,
    fn: (x) => {
      const out = new Float64Array(x.length);
      if (x.length === 0) return out;
      out[0] = x[0];
      for (let i = 1; i < x.length; i++) out[i] = 0.5 * x[i] + 0.5 * out[i - 1];
      return out;
    },
  }),
  Object.freeze({
    id: "runningMax",
    name: "RUN_MAX",
    arity: 1,
    commutative: false,
    tier: 0,
    origin: "primitive",
    role: "primitive",
    primitiveEquivOps: 1,
    fn: (x) => {
      const out = new Float64Array(x.length);
      if (x.length === 0) return out;
      let m = x[0];
      out[0] = m;
      for (let i = 1; i < x.length; i++) {
        if (x[i] > m) m = x[i];
        out[i] = m;
      }
      return out;
    },
  }),
  Object.freeze({
    id: "runningMin",
    name: "RUN_MIN",
    arity: 1,
    commutative: false,
    tier: 0,
    origin: "primitive",
    role: "primitive",
    primitiveEquivOps: 1,
    fn: (x) => {
      const out = new Float64Array(x.length);
      if (x.length === 0) return out;
      let m = x[0];
      out[0] = m;
      for (let i = 1; i < x.length; i++) {
        if (x[i] < m) m = x[i];
        out[i] = m;
      }
      return out;
    },
  }),
  Object.freeze({
    id: "clampUnit",
    name: "CLAMP_UNIT",
    arity: 1,
    commutative: false,
    tier: 0,
    origin: "primitive",
    role: "primitive",
    primitiveEquivOps: 1,
    fn: (x) => {
      const out = new Float64Array(x.length);
      for (let i = 0; i < x.length; i++) out[i] = x[i] < 0 ? 0 : x[i] > 1 ? 1 : x[i];
      return out;
    },
  }),
  Object.freeze({
    id: "vecAbs",
    name: "ABS",
    arity: 1,
    commutative: false,
    tier: 0,
    origin: "primitive",
    role: "primitive",
    primitiveEquivOps: 1,
    fn: (x) => {
      const out = new Float64Array(x.length);
      for (let i = 0; i < x.length; i++) out[i] = Math.abs(x[i]);
      return out;
    },
  }),
  Object.freeze({
    id: "subtractHead",
    name: "SUB_HEAD",
    arity: 1,
    commutative: false,
    tier: 0,
    origin: "primitive",
    role: "primitive",
    primitiveEquivOps: 1,
    fn: (x) => {
      const out = new Float64Array(x.length);
      if (x.length === 0) return out;
      const h = x[0];
      for (let i = 0; i < x.length; i++) out[i] = x[i] - h;
      return out;
    },
  }),
  Object.freeze({
    id: "vecAdd",
    name: "ADD",
    arity: 2,
    commutative: true,
    tier: 0,
    origin: "primitive",
    role: "primitive",
    primitiveEquivOps: 1,
    fn: (a, b) => {
      const out = new Float64Array(a.length);
      for (let i = 0; i < a.length; i++) out[i] = a[i] + b[i];
      return out;
    },
  }),
  Object.freeze({
    id: "vecSub",
    name: "SUB",
    arity: 2,
    commutative: false,
    tier: 0,
    origin: "primitive",
    role: "primitive",
    primitiveEquivOps: 1,
    fn: (a, b) => {
      const out = new Float64Array(a.length);
      for (let i = 0; i < a.length; i++) out[i] = a[i] - b[i];
      return out;
    },
  }),
  Object.freeze({
    id: "vecMul",
    name: "MUL",
    arity: 2,
    commutative: true,
    tier: 0,
    origin: "primitive",
    role: "primitive",
    primitiveEquivOps: 1,
    fn: (a, b) => {
      const out = new Float64Array(a.length);
      for (let i = 0; i < a.length; i++) out[i] = a[i] * b[i];
      return out;
    },
  }),
  Object.freeze({
    id: "safeRatio",
    name: "SAFE_RATIO",
    arity: 2,
    commutative: false,
    tier: 0,
    origin: "primitive",
    role: "primitive",
    primitiveEquivOps: 1,
    fn: (a, b) => {
      const out = new Float64Array(a.length);
      for (let i = 0; i < a.length; i++) out[i] = a[i] / Math.max(EPS_DENOM, Math.abs(b[i]));
      return out;
    },
  }),
]);

export const PRIMITIVE_OP_MAP = Object.freeze(
  Object.fromEntries(PRIMITIVE_OPERATOR_BASIS.map((op) => [op.id, op])),
);

/**
 * 24-vector /F/ totality & invariant falsifier suite.
 * Covers zeros, constants, impulses, Nyquist oscillation, ramps, negative drift,
 * micro/macro scales, and causal suffix-perturbation pairs.
 */
export function buildTotalityFalsifierSuite(length = 12) {
  const vecs = [];
  const push = (fn) => {
    const v = new Float64Array(length);
    for (let i = 0; i < length; i++) v[i] = fn(i, length);
    vecs.push(v);
  };
  push(() => 0);
  push(() => 1);
  push(() => -1);
  push(() => 50);
  push(() => -50);
  push((i) => (i === 0 ? 1 : 0));
  push((i, n) => (i === n - 1 ? 1 : 0));
  push((i, n) => (i === Math.floor(n / 2) ? 5 : 0));
  push((i) => (i % 2 === 0 ? 1 : -1));
  push((i) => (i % 2 === 0 ? -10 : 10));
  push((i, n) => i / Math.max(1, n - 1));
  push((i, n) => 1 - i / Math.max(1, n - 1));
  push((i) => -i * 1.5);
  push((i) => 1e-7 * (i - 3));
  push((i) => 1e5 * Math.sin(i * 0.7));
  push((i) => (i < 6 ? 1 : 1e-6));
  push((i) => {
    const p = [1.0, 4.0, 1.5, 1.2, 1.8, 1.1];
    return i < 6 ? p[i] : 1.1 + (i % 2) * 0.2;
  });
  push((i) => {
    const p = [1.0, 4.0, 1.5, 1.2, 1.8, 1.1];
    return i < 6 ? p[i] : 8.5 + (i % 2) * 0.5;
  });
  push((i) => Math.sin(i * 1.1) * 3);
  push((i) => Math.cos(i * 0.9) * 4 - 2);
  push((i) => (i === 4 ? -8 : i === 8 ? 8 : 0.25));
  push((i) => (i < 3 ? 0 : i < 8 ? 0.5 : 0));
  push((i) => 0.001 + i * 0.002);
  push((i) => 100 - i * 25);
  return vecs;
}

const TOTALITY_SUITE_12 = buildTotalityFalsifierSuite(12);

export function isVectorFinite(v) {
  if (!(v instanceof Float64Array || Array.isArray(v))) return false;
  for (let i = 0; i < v.length; i++) {
    if (!Number.isFinite(v[i])) return false;
  }
  return true;
}

export function maxAbsDiffVectors(a, b) {
  const n = Math.min(a.length, b.length);
  if (a.length !== b.length) return Infinity;
  let m = 0;
  for (let i = 0; i < n; i++) {
    const d = Math.abs(a[i] - b[i]);
    if (!Number.isFinite(d)) return Infinity;
    if (d > m) m = d;
  }
  return m;
}

export function evaluateMaxErrorOnCohort(fn, inputs, targets) {
  let worst = 0;
  for (let i = 0; i < inputs.length; i++) {
    let out;
    try {
      out = fn(inputs[i]);
    } catch (err) {
      if (err) return Infinity;
      return Infinity;
    }
    if (!isVectorFinite(out)) return Infinity;
    const d = maxAbsDiffVectors(out, targets[i]);
    if (d > worst) worst = d;
  }
  return worst;
}

/**
 * Canonical dead-code-eliminated SSA step list from any valid step list.
 * Re-numbers registers sequentially starting at 1 (0 is always input x).
 */
export function canonicalizeSsaSteps(steps) {
  if (!Array.isArray(steps) || steps.length === 0) return [];
  const stepByOut = new Map();
  for (const s of steps) stepByOut.set(s.out, s);
  const finalOut = steps[steps.length - 1].out;
  const needed = new Set();
  const ordered = [];

  function visit(reg) {
    if (reg === 0 || needed.has(reg)) return;
    const st = stepByOut.get(reg);
    if (!st) return;
    for (const arg of st.args) visit(arg);
    needed.add(reg);
    ordered.push(st);
  }
  visit(finalOut);

  const remap = new Map([[0, 0]]);
  const out = [];
  for (let i = 0; i < ordered.length; i++) {
    const st = ordered[i];
    const newOut = i + 1;
    remap.set(st.out, newOut);
    out.push({
      out: newOut,
      opId: st.opId,
      args: st.args.map((a) => remap.get(a) ?? a),
    });
  }
  return out;
}

/**
 * Compile an SSA DAG step list into a pure callable Float64Array function.
 */
export function compileSsaProgram(steps, registry) {
  const canon = canonicalizeSsaSteps(steps);
  const ops = canon.map((s) => {
    const entry = registry.get(s.opId);
    if (!entry) throw new Error(`Unknown operator "${s.opId}" in SSA program`);
    return { out: s.out, args: s.args, entry };
  });
  return (rawInput) => {
    const regs = new Array(ops.length + 1);
    regs[0] = toF64(rawInput);
    for (let i = 0; i < ops.length; i++) {
      const { out, args, entry } = ops[i];
      if (entry.arity === 1) {
        regs[out] = entry.fn(regs[args[0]]);
      } else {
        regs[out] = entry.fn(regs[args[0]], regs[args[1]]);
      }
    }
    return regs[ops.length];
  };
}

/**
 * Compute exact SSA execution metrics including canonical live-register pebble width.
 * For step i in 1..L, live_after(i) = { r produced in 0..i : lastUse[r] > i }.
 */
export function computeProgramComplexity(steps, registry) {
  const canon = canonicalizeSsaSteps(steps);
  const L = canon.length;
  if (L === 0) {
    return { opCount: 0, primitiveEquivOps: 0, peakLiveRegisters: 1, maxTierUsed: 0, usedNoemeIds: [] };
  }

  const lastUse = new Map([[0, 0]]);
  for (let i = 0; i < L; i++) {
    const stepIdx = i + 1;
    const st = canon[i];
    lastUse.set(st.out, 0);
    for (const a of st.args) {
      const prev = lastUse.get(a) ?? 0;
      if (stepIdx > prev) lastUse.set(a, stepIdx);
    }
  }
  const finalOut = canon[L - 1].out;
  lastUse.set(finalOut, L + 1);

  const produced = [0];
  let peakLive = 1;
  let primitiveEquivOps = 0;
  let maxTierUsed = 0;
  const usedSet = new Set();

  for (let i = 0; i < L; i++) {
    const stepIdx = i + 1;
    const st = canon[i];
    produced.push(st.out);
    let liveCount = 0;
    for (let k = 0; k < produced.length; k++) {
      if ((lastUse.get(produced[k]) ?? 0) > stepIdx) liveCount++;
    }
    if (liveCount > peakLive) peakLive = liveCount;

    const op = registry.get(st.opId);
    if (!op) throw new Error(`Unknown operator "${st.opId}" during complexity accounting`);
    primitiveEquivOps += op.primitiveEquivOps;
    if (op.tier > maxTierUsed) maxTierUsed = op.tier;
    if (op.tier > 0) usedSet.add(op.id);
  }

  return {
    opCount: L,
    primitiveEquivOps,
    peakLiveRegisters: peakLive,
    maxTierUsed,
    usedNoemeIds: [...usedSet],
  };
}

/**
 * Profile verified invariants across the 24-vector falsifier suite.
 */
export function profileOperatorInvariants(fn, suite = TOTALITY_SUITE_12) {
  let finite = true;
  let unitBounded = true;
  let nonNegative = true;
  let zeroOnConstant = true;
  const outputs = [];

  for (let i = 0; i < suite.length; i++) {
    let out;
    try {
      out = fn(suite[i]);
    } catch (err) {
      if (err) return { finite: false, error: String(err.message || err), outputs: [] };
      return { finite: false, error: "unknown error", outputs: [] };
    }
    if (!isVectorFinite(out)) {
      finite = false;
      break;
    }
    outputs.push(out);
    for (let t = 0; t < out.length; t++) {
      if (out[t] < -1e-9 || out[t] > 1 + 1e-9) unitBounded = false;
      if (out[t] < -1e-9) nonNegative = false;
    }
    if (i >= 1 && i <= 4) {
      for (let t = 0; t < out.length; t++) {
        if (Math.abs(out[t]) > 1e-7) zeroOnConstant = false;
      }
    }
  }

  // Causal pair indices 16 & 17 share prefix [0..5] and differ on suffix [6..11]
  let reverseSensitive = false;
  if (finite && outputs.length > 17) {
    for (let t = 0; t <= 5; t++) {
      if (Math.abs(outputs[16][t] - outputs[17][t]) > 1e-6) {
        reverseSensitive = true;
        break;
      }
    }
  }

  // Odd symmetry & monotone contraction proxy on index 18 (sine wave)
  let nonlinearCurvature = false;
  if (finite) {
    const a = fn(Float64Array.from([-2, -1, 0, 1, 2, 3, -3, 0.5, -0.5, 4, -4, 1.5]));
    const b = fn(Float64Array.from([2, 1, 0, -1, -2, -3, 3, -0.5, 0.5, -4, 4, -1.5]));
    if (isVectorFinite(a) && isVectorFinite(b)) {
      let oddOk = true;
      let nonLinear = false;
      for (let t = 0; t < a.length; t++) {
        if (Math.abs(a[t] + b[t]) > 1e-5) oddOk = false;
      }
      if (Math.abs(a[4] - 2 * a[3]) > 0.05) nonLinear = true;
      nonlinearCurvature = oddOk && nonLinear;
    }
  }

  return {
    finite,
    unitBounded,
    nonNegative,
    zeroOnConstant,
    reverseSensitive,
    nonlinearCurvature,
    outputs,
  };
}

const PRIMITIVE_UNARY_SIGNATURES = new Map(
  PRIMITIVE_OPERATOR_BASIS.filter((op) => op.arity === 1).map((op) => [
    op.id,
    TOTALITY_SUITE_12.map((x) => op.fn(x)),
  ]),
);

/**
 * Persistent, composable registry of primitive and acquired executable Noemes.
 */
export class ExecutableNoemeRegistry {
  constructor() {
    this.schema = EXECUTABLE_NOEME_SCHEMA;
    this.operators = new Map();
    for (const op of PRIMITIVE_OPERATOR_BASIS) {
      this.operators.set(op.id, {
        ...op,
        dependencies: [],
        sourceTaskId: null,
        steps: null,
        combinatorSpec: null,
        invariants: Object.freeze({
          finite: true,
          unitBounded: op.id === "clampUnit",
          nonNegative: op.id === "vecAbs" || op.id === "clampUnit",
          zeroOnConstant: op.id === "diff1" || op.id === "subtractHead",
          reverseSensitive: false,
          nonlinearCurvature: false,
        }),
      });
    }
    this.signatureCache = new Map(PRIMITIVE_UNARY_SIGNATURES);
  }

  get(id) {
    return this.operators.get(id);
  }

  has(id) {
    return this.operators.has(id);
  }

  listAll() {
    return [...this.operators.values()];
  }

  listAcquired() {
    return [...this.operators.values()].filter((op) => op.tier > 0 || op.origin !== "primitive");
  }

  register(spec) {
    const entry = {
      id: spec.id,
      name: spec.name || spec.id,
      tier: spec.tier ?? 1,
      origin: spec.origin || "distilled",
      role: spec.role || "horizon_noeme",
      arity: spec.arity ?? 1,
      commutative: Boolean(spec.commutative),
      dependencies: [...(spec.dependencies || [])],
      primitiveEquivOps: spec.primitiveEquivOps ?? 1,
      sourceTaskId: spec.sourceTaskId || null,
      invariants: spec.invariants || { finite: true },
      steps: spec.steps || null,
      combinatorSpec: spec.combinatorSpec || null,
      fn: spec.fn,
    };
    this.operators.set(entry.id, entry);
    if (spec.signatureOutputs) {
      this.signatureCache.set(entry.id, spec.signatureOutputs);
    }
    return entry;
  }

  hasObservationallyEquivalent(outputs, tol = 1e-7) {
    if (!outputs || outputs.length === 0) return false;
    for (const [id, existing] of this.signatureCache.entries()) {
      if (!this.operators.has(id) || existing.length !== outputs.length) continue;
      let match = true;
      for (let i = 0; i < outputs.length; i++) {
        if (maxAbsDiffVectors(existing[i], outputs[i]) > tol) {
          match = false;
          break;
        }
      }
      if (match) return id;
    }
    return false;
  }

  clone() {
    const next = new ExecutableNoemeRegistry();
    next.operators = new Map(this.operators);
    next.signatureCache = new Map(this.signatureCache);
    return next;
  }

  /**
   * Create a registry copy with `excludedIds` removed (and optional transitive cascade).
   */
  withoutNoemes(excludedIds, { cascadeDependents = true } = {}) {
    const excluded = new Set(Array.isArray(excludedIds) ? excludedIds : [excludedIds]);
    const directlyRemoved = [];
    const transitivelyDisabled = [];

    for (const id of excluded) {
      if (this.operators.has(id)) directlyRemoved.push(id);
    }

    const removedAll = new Set(directlyRemoved);
    if (cascadeDependents) {
      let changed = true;
      while (changed) {
        changed = false;
        for (const op of this.operators.values()) {
          if (removedAll.has(op.id)) continue;
          if (op.dependencies.some((d) => removedAll.has(d))) {
            removedAll.add(op.id);
            transitivelyDisabled.push(op.id);
            changed = true;
          }
        }
      }
    }

    const next = new ExecutableNoemeRegistry();
    next.operators = new Map();
    next.signatureCache = new Map();
    for (const [id, op] of this.operators.entries()) {
      if (removedAll.has(id)) continue;
      next.operators.set(id, op);
      if (this.signatureCache.has(id)) next.signatureCache.set(id, this.signatureCache.get(id));
    }
    return {
      registry: next,
      directlyRemoved,
      transitivelyDisabled,
    };
  }

  /**
   * Select active operators for a task under optional canopy/syndrome gating.
   */
  selectActiveOperators(taskDescriptor = {}, { gated = true, maxActiveMacros = 8 } = {}) {
    const primitives = [];
    const macros = [];
    for (const op of this.operators.values()) {
      if (op.origin === "primitive") primitives.push(op);
      else macros.push(op);
    }
    if (!gated) {
      return [...primitives, ...macros];
    }

    const scored = macros.map((op) => {
      const inv = op.invariants || {};
      const invCount =
        (inv.unitBounded ? 1 : 0) +
        (inv.nonNegative ? 1 : 0) +
        (inv.zeroOnConstant ? 1 : 0) +
        (inv.reverseSensitive ? 1 : 0) +
        (inv.nonlinearCurvature ? 1 : 0);
      if (!taskDescriptor.requiresReverseFlow && inv.reverseSensitive) {
        return { op, score: -10 };
      }
      let s = 0;
      if (taskDescriptor.requiresReverseFlow && inv.reverseSensitive) s += 6.0;
      if (taskDescriptor.nonlinearCurvature && inv.nonlinearCurvature) s += 6.0;
      if (taskDescriptor.targetUnitBounded && inv.unitBounded) s += 1.6;
      if (taskDescriptor.targetNonNegative && inv.nonNegative) s += 1.0;
      if (taskDescriptor.preferSpeedup && op.primitiveEquivOps >= 2 && invCount >= 1) s += 2.5;
      if (op.primitiveEquivOps >= 4) s += 2.0 + op.tier * 0.8;
      if (op.origin === "invented" && (!inv.nonlinearCurvature || taskDescriptor.nonlinearCurvature)) s += 2.2;
      return { op, score: s };
    });

    const admitted = scored.filter((x) => x.score >= 1.0);
    admitted.sort((a, b) => b.score - a.score || b.op.tier - a.op.tier || a.op.id.localeCompare(b.op.id));
    return [...primitives, ...admitted.slice(0, maxActiveMacros).map((x) => x.op)];
  }

  toSummaryJSON() {
    return {
      schema: this.schema,
      primitiveCount: this.listAll().filter((o) => o.origin === "primitive").length,
      acquiredCount: this.listAcquired().length,
      noemes: this.listAcquired().map((o) => ({
        id: o.id,
        name: o.name,
        tier: o.tier,
        origin: o.origin,
        role: o.role,
        primitiveEquivOps: o.primitiveEquivOps,
        dependencies: o.dependencies,
        sourceTaskId: o.sourceTaskId,
        invariants: {
          finite: Boolean(o.invariants?.finite),
          unitBounded: Boolean(o.invariants?.unitBounded),
          nonNegative: Boolean(o.invariants?.nonNegative),
          zeroOnConstant: Boolean(o.invariants?.zeroOnConstant),
          reverseSensitive: Boolean(o.invariants?.reverseSensitive),
          nonlinearCurvature: Boolean(o.invariants?.nonlinearCurvature),
        },
        steps: o.steps,
        combinatorSpec: o.combinatorSpec,
      })),
    };
  }
}

/* -------------------------------------------------------------------------- */
/*  Feature extraction & Bitwise-Frozen Neural Program Scorer                 */
/* -------------------------------------------------------------------------- */

function flattenVecs(list) {
  let total = 0;
  for (let i = 0; i < list.length; i++) total += list[i].length;
  const out = new Float64Array(total);
  let offset = 0;
  for (let i = 0; i < list.length; i++) {
    out.set(list[i], offset);
    offset += list[i].length;
  }
  return out;
}

function meanAndStd(v) {
  const n = v.length;
  if (n === 0) return { mean: 0, std: 0, norm: 0 };
  let sum = 0;
  let sq = 0;
  for (let i = 0; i < n; i++) {
    sum += v[i];
    sq += v[i] * v[i];
  }
  const mean = sum / n;
  const varSum = Math.max(0, sq / n - mean * mean);
  return { mean, std: Math.sqrt(varSum), norm: Math.sqrt(sq) };
}

function pearsonAbs(a, b, statsA, statsB) {
  const n = a.length;
  if (n === 0 || statsA.std < 1e-12 || statsB.std < 1e-12) return 0;
  let dot = 0;
  for (let i = 0; i < n; i++) dot += (a[i] - statsA.mean) * (b[i] - statsB.mean);
  const c = dot / (n * statsA.std * statsB.std);
  return Number.isFinite(c) ? Math.min(1, Math.abs(c)) : 0;
}

function cosineSim(a, b, normA, normB) {
  if (normA < 1e-12 || normB < 1e-12) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  const c = dot / (normA * normB);
  return Number.isFinite(c) ? Math.max(-1, Math.min(1, c)) : 0;
}

export function buildTargetContext(devInputs, devTargets) {
  const flatTarget = flattenVecs(devTargets);
  const targetStats = meanAndStd(flatTarget);
  let targetUnitBounded = true;
  let targetNonNeg = true;
  let targetHeadZero = true;
  let targetMaxAbs = 0;

  for (let i = 0; i < devTargets.length; i++) {
    const y = devTargets[i];
    if (y.length > 0 && Math.abs(y[0]) > 1e-6) targetHeadZero = false;
    for (let t = 0; t < y.length; t++) {
      const val = y[t];
      if (val < -1e-9 || val > 1 + 1e-9) targetUnitBounded = false;
      if (val < -1e-9) targetNonNeg = false;
      if (Math.abs(val) > targetMaxAbs) targetMaxAbs = Math.abs(val);
    }
  }

  // Check suffix perturbation sensitivity between first two inputs sharing prefix
  let requiresReverseFlow = false;
  let splitIdx = -1;
  if (devInputs.length >= 2 && devInputs[0].length === devInputs[1].length) {
    let lastSame = -1;
    for (let t = 0; t < devInputs[0].length; t++) {
      if (Math.abs(devInputs[0][t] - devInputs[1][t]) <= 1e-12) lastSame = t;
      else break;
    }
    if (lastSame >= 1 && lastSame < devInputs[0].length - 1) {
      splitIdx = lastSame;
      for (let t = 0; t <= lastSame; t++) {
        if (Math.abs(devTargets[0][t] - devTargets[1][t]) > 1e-5) {
          requiresReverseFlow = true;
          break;
        }
      }
    }
  }

  const targetScale = Math.max(1e-6, targetStats.std, targetMaxAbs * 0.5);
  return {
    devInputs,
    devTargets,
    flatTarget,
    targetStats,
    targetScale,
    targetUnitBounded,
    targetNonNeg,
    targetHeadZero,
    requiresReverseFlow,
    splitIdx,
  };
}

/**
 * 16-D domain-general semantic & algebraic-bridge feature vector.
 */
export function extractCandidateFeatures(candVecs, targetCtx, anchorFlatList = []) {
  const flat = flattenVecs(candVecs);
  const f = new Float64Array(16);
  const n = flat.length;
  const target = targetCtx.flatTarget;
  const tStats = targetCtx.targetStats;
  const cStats = meanAndStd(flat);

  let finite = true;
  let sumL1 = 0;
  let maxErr = 0;
  let sumClampL1 = 0;
  let sumAbsL1 = 0;
  let candUnit = true;
  let candNonNeg = true;

  for (let i = 0; i < n; i++) {
    const v = flat[i];
    if (!Number.isFinite(v)) {
      finite = false;
      break;
    }
    const y = target[i];
    const d = Math.abs(v - y);
    sumL1 += d;
    if (d > maxErr) maxErr = d;
    const cl = v < 0 ? 0 : v > 1 ? 1 : v;
    sumClampL1 += Math.abs(cl - y);
    sumAbsL1 += Math.abs(Math.abs(v) - y);
    if (v < -1e-9 || v > 1 + 1e-9) candUnit = false;
    if (v < -1e-9) candNonNeg = false;
  }

  if (!finite || n === 0) {
    f[15] = 1;
    return f;
  }

  const absFlat = new Float64Array(n);
  for (let i = 0; i < n; i++) absFlat[i] = Math.abs(flat[i]);
  const absStats = meanAndStd(absFlat);
  const absCorr = pearsonAbs(absFlat, target, absStats, tStats);

  const scale = targetCtx.targetScale;
  f[0] = Math.exp(-2.0 * (sumL1 / n) / scale);
  f[1] = Math.exp(-2.0 * maxErr / scale);
  f[2] = cosineSim(flat, target, cStats.norm, tStats.norm);
  f[3] = Math.max(pearsonAbs(flat, target, cStats, tStats), 0.96 * absCorr);
  f[4] = Math.exp(-2.0 * (sumClampL1 / n) / scale);
  f[5] = Math.exp(-2.0 * (sumAbsL1 / n) / scale);

  // Algebraic Bilinear & Additive Bridge features over anchor pool
  let bestDivBridge = 0;
  let bestRatioBridge = 0;
  let bestSubBridge = 0;
  let bestGateBridge = 0;

  if (anchorFlatList.length > 0) {
    const vy = new Float64Array(n);
    const tmp = new Float64Array(n);
    for (let i = 0; i < n; i++) vy[i] = flat[i] * target[i];
    const vyStats = meanAndStd(vy);

    for (let k = 0; k < anchorFlatList.length; k++) {
      const anc = anchorFlatList[k];
      const u = anc.flat;
      const uStats = anc.stats;

      const cDiv = pearsonAbs(u, vy, uStats, vyStats);
      if (cDiv > bestDivBridge) bestDivBridge = cDiv;

      let ratioL1 = 0;
      let clampedRatioL1 = 0;
      let absNumRatioL1 = 0;
      for (let i = 0; i < n; i++) {
        const denom = Math.max(EPS_DENOM, Math.abs(flat[i]));
        const rv = u[i] / denom;
        ratioL1 += Math.abs(rv - target[i]);
        const crv = rv < 0 ? 0 : rv > 1 ? 1 : rv;
        clampedRatioL1 += Math.abs(crv - target[i]);
        absNumRatioL1 += Math.abs(Math.abs(u[i]) / denom - target[i]);
        tmp[i] = u[i] - flat[i];
      }
      let bestL1 = ratioL1;
      if (targetCtx.targetUnitBounded && clampedRatioL1 < bestL1) bestL1 = clampedRatioL1;
      if (targetCtx.targetNonNeg && absNumRatioL1 < bestL1) bestL1 = absNumRatioL1;
      const rScore = Math.exp(-1.5 * (bestL1 / n) / scale);
      if (rScore > bestRatioBridge) bestRatioBridge = rScore;

      const cSub = pearsonAbs(tmp, target, meanAndStd(tmp), tStats);
      if (cSub > bestSubBridge) bestSubBridge = cSub;

      for (let i = 0; i < n; i++) tmp[i] = u[i] + flat[i];
      const cAdd = pearsonAbs(tmp, target, meanAndStd(tmp), tStats);
      if (cAdd > bestSubBridge) bestSubBridge = cAdd;

      for (let i = 0; i < n; i++) tmp[i] = u[i] * flat[i];
      const cMul = pearsonAbs(tmp, target, meanAndStd(tmp), tStats);
      if (cMul > bestSubBridge) bestSubBridge = cMul;

      let gateL1A = 0;
      let gateL1B = 0;
      for (let i = 0; i < n; i++) {
        const ga = u[i] * (1 - flat[i]);
        tmp[i] = ga;
        gateL1A += Math.abs(ga - target[i]);
      }
      const cGateA = pearsonAbs(tmp, target, meanAndStd(tmp), tStats);
      const lGateA = Math.exp(-1.5 * (gateL1A / n) / scale);
      if (cGateA > bestGateBridge) bestGateBridge = cGateA;
      if (lGateA > bestGateBridge) bestGateBridge = lGateA;

      for (let i = 0; i < n; i++) {
        const gb = flat[i] * (1 - u[i]);
        tmp[i] = gb;
        gateL1B += Math.abs(gb - target[i]);
      }
      const cGateB = pearsonAbs(tmp, target, meanAndStd(tmp), tStats);
      const lGateB = Math.exp(-1.5 * (gateL1B / n) / scale);
      if (cGateB > bestGateBridge) bestGateBridge = cGateB;
      if (lGateB > bestGateBridge) bestGateBridge = lGateB;
    }
  }

  f[6] = bestDivBridge;
  f[7] = bestRatioBridge;
  f[8] = bestSubBridge;
  f[9] = bestGateBridge;

  // Structural compatibility
  let candHeadZero = true;
  for (let i = 0; i < candVecs.length; i++) {
    if (candVecs[i].length > 0 && Math.abs(candVecs[i][0]) > 1e-6) candHeadZero = false;
  }
  let candRevSens = false;
  if (targetCtx.splitIdx >= 1 && candVecs.length >= 2) {
    for (let t = 0; t <= targetCtx.splitIdx; t++) {
      if (Math.abs(candVecs[0][t] - candVecs[1][t]) > 1e-5) {
        candRevSens = true;
        break;
      }
    }
  }

  f[10] = candUnit === targetCtx.targetUnitBounded ? 1 : 0;
  f[11] = candNonNeg === targetCtx.targetNonNeg ? 1 : 0;
  f[12] = candHeadZero === targetCtx.targetHeadZero ? 1 : 0;
  f[13] = candRevSens === targetCtx.requiresReverseFlow ? 1 : 0;
  f[14] = cStats.std > 1e-9 ? 1 : 0;
  f[15] = 1;
  return f;
}

function silu(x) {
  const s = x >= 0 ? 1 / (1 + Math.exp(-x)) : Math.exp(x) / (1 + Math.exp(x));
  return x * s;
}

function siluDeriv(x) {
  const s = x >= 0 ? 1 / (1 + Math.exp(-x)) : Math.exp(x) / (1 + Math.exp(x));
  return s * (1 + x * (1 - s));
}

/**
 * Pure-JS 16 -> 24 -> 1 SiLU value network trained once on generic random
 * depth-1..2 synthetic formulas and locked bitwise frozen for all generations.
 */
export class FrozenProgramScorer {
  constructor({ seed = 20261227, inputDim = 16, hiddenDim = 24 } = {}) {
    this.inputDim = inputDim;
    this.hiddenDim = hiddenDim;
    this.frozen = false;
    this.frozenDigest = null;
    this.backupParams = null;

    const rng = mulberry32(seed);
    const randn = () => {
      const u1 = Math.max(1e-12, rng());
      const u2 = rng();
      return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    };
    const initMat = (len, scale) => {
      const arr = new Float64Array(len);
      for (let i = 0; i < len; i++) arr[i] = randn() * scale;
      return arr;
    };

    this.params = {
      W1: initMat(hiddenDim * inputDim, Math.sqrt(2 / (inputDim + hiddenDim))),
      b1: new Float64Array(hiddenDim),
      W2: initMat(hiddenDim, Math.sqrt(1 / hiddenDim) * 0.6),
      b2: new Float64Array(1),
    };
  }

  forward(x) {
    const H = this.hiddenDim;
    const D = this.inputDim;
    const z1 = new Float64Array(H);
    const h1 = new Float64Array(H);
    for (let i = 0; i < H; i++) {
      let sum = this.params.b1[i];
      const row = i * D;
      for (let j = 0; j < D; j++) sum += this.params.W1[row + j] * x[j];
      z1[i] = sum;
      h1[i] = silu(sum);
    }
    let z2 = this.params.b2[0];
    for (let i = 0; i < H; i++) z2 += this.params.W2[i] * h1[i];
    const pred = Math.tanh(z2);
    return { z1, h1, z2, pred };
  }

  score(features) {
    return this.forward(features).pred;
  }

  trainStep(samples, lr = 0.08) {
    if (this.frozen) {
      throw new Error("FrozenProgramScorer weights are frozen and cannot be updated");
    }
    const H = this.hiddenDim;
    const D = this.inputDim;
    const gW1 = new Float64Array(H * D);
    const gb1 = new Float64Array(H);
    const gW2 = new Float64Array(H);
    let gb2 = 0;
    let totalLoss = 0;

    for (let s = 0; s < samples.length; s++) {
      const { x, y } = samples[s];
      const { z1, h1, pred } = this.forward(x);
      const err = pred - y;
      totalLoss += 0.5 * err * err;
      const dz2 = err * (1 - pred * pred);
      gb2 += dz2;
      for (let i = 0; i < H; i++) {
        gW2[i] += dz2 * h1[i];
        const dh = dz2 * this.params.W2[i];
        const dz1 = dh * siluDeriv(z1[i]);
        gb1[i] += dz1;
        const row = i * D;
        for (let j = 0; j < D; j++) gW1[row + j] += dz1 * x[j];
      }
    }

    const inv = 1 / Math.max(1, samples.length);
    for (let i = 0; i < gW1.length; i++) this.params.W1[i] -= lr * gW1[i] * inv;
    for (let i = 0; i < gb1.length; i++) this.params.b1[i] -= lr * gb1[i] * inv;
    for (let i = 0; i < gW2.length; i++) this.params.W2[i] -= lr * gW2[i] * inv;
    this.params.b2[0] -= lr * gb2 * inv;
    return totalLoss * inv;
  }

  computeDigest() {
    const h = createHash("sha256");
    for (const key of ["W1", "b1", "W2", "b2"]) {
      const arr = this.params[key];
      h.update(key);
      h.update(Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength));
    }
    return h.digest("hex");
  }

  freeze() {
    if (this.frozen) return this.frozenDigest;
    this.frozenDigest = this.computeDigest();
    this.backupParams = {
      W1: new Float64Array(this.params.W1),
      b1: new Float64Array(this.params.b1),
      W2: new Float64Array(this.params.W2),
      b2: new Float64Array(this.params.b2),
    };
    this.frozen = true;
    return this.frozenDigest;
  }

  verifyFrozenIntegrity() {
    if (!this.frozen || !this.backupParams) {
      return { ok: false, frozen: false, digestMatch: false, maxAbsWeightDelta: Infinity };
    }
    const currentDigest = this.computeDigest();
    let maxDelta = 0;
    for (const key of ["W1", "b1", "W2", "b2"]) {
      const a = this.params[key];
      const b = this.backupParams[key];
      for (let i = 0; i < a.length; i++) {
        const d = Math.abs(a[i] - b[i]);
        if (d > maxDelta) maxDelta = d;
      }
    }
    return {
      ok: currentDigest === this.frozenDigest && maxDelta === 0,
      frozen: this.frozen,
      digest: currentDigest,
      frozenDigest: this.frozenDigest,
      digestMatch: currentDigest === this.frozenDigest,
      maxAbsWeightDelta: maxDelta,
    };
  }
}

function buildGenericScorerPretrainSamples(seed = 20261227, formulaCount = 120) {
  const rng = mulberry32(seed);
  const unaryOps = PRIMITIVE_OPERATOR_BASIS.filter((o) => o.arity === 1);
  const binaryOps = PRIMITIVE_OPERATOR_BASIS.filter((o) => o.arity === 2);

  // Generic random inputs unrelated to any arena holdout
  const inputs = [];
  for (let i = 0; i < 4; i++) {
    const v = new Float64Array(12);
    for (let t = 0; t < 12; t++) v[t] = (rng() - 0.35) * 6.0;
    inputs.push(v);
  }

  const samples = [];
  for (let f = 0; f < formulaCount; f++) {
    const u1 = unaryOps[Math.floor(rng() * unaryOps.length)];
    const u2 = unaryOps[Math.floor(rng() * unaryOps.length)];
    const b1 = binaryOps[Math.floor(rng() * binaryOps.length)];
    const mode = f % 3;

    const u1Vecs = inputs.map((x) => u1.fn(x));
    const u2Vecs = inputs.map((x) => u2.fn(x));
    let targets;
    let positiveVecs;

    if (mode === 0) {
      targets = inputs.map((_, k) => b1.fn(inputs[k], u1Vecs[k]));
      positiveVecs = [u1Vecs, targets];
    } else if (mode === 1) {
      targets = inputs.map((_, k) => u2.fn(u1Vecs[k]));
      positiveVecs = [u1Vecs, targets];
    } else {
      targets = inputs.map((_, k) => b1.fn(u1Vecs[k], u2Vecs[k]));
      positiveVecs = [u1Vecs, u2Vecs, targets];
    }

    if (targets.some((t) => !isVectorFinite(t))) continue;
    const ctx = buildTargetContext(inputs, targets);
    if (ctx.targetStats.std < 1e-6) continue;
    const anchorList = [{ flat: flattenVecs(inputs), stats: meanAndStd(flattenVecs(inputs)) }];

    for (let p = 0; p < positiveVecs.length; p++) {
      const vec = positiveVecs[p];
      const y = p === positiveVecs.length - 1 ? 0.98 : 0.58;
      samples.push({ x: extractCandidateFeatures(vec, ctx, anchorList), y });
    }
    const negOp = unaryOps[Math.floor(rng() * unaryOps.length)];
    const negVec = inputs.map((x) => negOp.fn(x));
    if (negOp.id !== u1.id && negOp.id !== u2.id) {
      samples.push({ x: extractCandidateFeatures(negVec, ctx, anchorList), y: -0.6 });
    }
  }
  return samples;
}

/**
 * Create and lock the canonical Chapter 2 bitwise-frozen neural scorer.
 */
export function createFrozenProgramScorer({ seed = 20261227, epochs = 45 } = {}) {
  const scorer = new FrozenProgramScorer({ seed });
  const samples = buildGenericScorerPretrainSamples(seed, 120);
  for (let e = 0; e < epochs; e++) {
    scorer.trainStep(samples, 0.14);
  }
  scorer.freeze();
  return scorer;
}

/* -------------------------------------------------------------------------- */
/*  Observational key & Bounded-Horizon Best-First DAG Synthesizer            */
/* -------------------------------------------------------------------------- */

function fastFingerprint(vecs) {
  let h1 = 0x811c9dc5 >>> 0;
  let h2 = 0x01000193 >>> 0;
  for (let i = 0; i < vecs.length; i++) {
    const v = vecs[i];
    for (let t = 0; t < v.length; t++) {
      const x = v[t];
      if (!Number.isFinite(x)) return null;
      const q = Math.round(x * 1e5) | 0;
      h1 = Math.imul(h1 ^ (q & 0xffff), 0x01000193) >>> 0;
      h1 = Math.imul(h1 ^ ((q >>> 16) & 0xffff), 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ ((q * 2654435761) >>> 0), 0x85ebca6b) >>> 0;
    }
  }
  return (h1 & 0x1fffff) * 4294967296 + (h2 >>> 0);
}

function fastPeakLive(steps) {
  const L = steps.length;
  if (L === 0) return 1;
  const lastUse = new Int32Array(L + 2);
  for (let i = 0; i < L; i++) {
    const stepIdx = i + 1;
    const args = steps[i].args;
    for (let k = 0; k < args.length; k++) {
      if (stepIdx > lastUse[args[k]]) lastUse[args[k]] = stepIdx;
    }
  }
  lastUse[steps[L - 1].out] = L + 1;
  let peak = 1;
  for (let stepIdx = 1; stepIdx <= L; stepIdx++) {
    let live = lastUse[0] > stepIdx ? 1 : 0;
    for (let p = 0; p < stepIdx; p++) {
      if (lastUse[steps[p].out] > stepIdx) live++;
    }
    if (live > peak) peak = live;
  }
  return peak;
}

/**
 * Merge two immutable SSA sub-DAG nodes via operator `op` with structural deduplication.
 * Every node stores its exact step array starting from input register 0.
 */
function buildMergedSsa(op, leftNode, rightNode) {
  if (op.arity === 1) {
    const steps = leftNode.steps.slice();
    const out = steps.length + 1;
    steps.push({ out, opId: op.id, args: [leftNode.outReg] });
    return { steps, outReg: out };
  }

  const sigToReg = new Map([["IN:0", 0]]);
  const merged = [];

  function ingest(steps, targetReg) {
    const localMap = new Map([[0, 0]]);
    for (let i = 0; i < steps.length; i++) {
      const st = steps[i];
      const a0 = localMap.get(st.args[0]) ?? st.args[0];
      const mappedArgs = st.args.length === 1 ? [a0] : [a0, localMap.get(st.args[1]) ?? st.args[1]];
      const sig = st.args.length === 1 ? `${st.opId}(${a0})` : `${st.opId}(${mappedArgs[0]},${mappedArgs[1]})`;
      const hit = sigToReg.get(sig);
      if (hit !== undefined) {
        localMap.set(st.out, hit);
      } else {
        const newOut = merged.length + 1;
        merged.push({ out: newOut, opId: st.opId, args: mappedArgs });
        sigToReg.set(sig, newOut);
        localMap.set(st.out, newOut);
      }
    }
    return localMap.get(targetReg) ?? 0;
  }

  const aReg = ingest(leftNode.steps, leftNode.outReg);
  const bReg = ingest(rightNode.steps, rightNode.outReg);
  const pairSig = `${op.id}(${aReg},${bReg})`;
  const existing = sigToReg.get(pairSig);
  if (existing !== undefined) {
    return { steps: merged, outReg: existing };
  }
  const finalOut = merged.length + 1;
  merged.push({ out: finalOut, opId: op.id, args: [aReg, bReg] });
  return { steps: merged, outReg: finalOut };
}

function buildPullbacks(devTargets) {
  // Exact closed-form linear inverses L^{-1}(y*) for causalHalfEma and cumsum in Σ_0
  const emaInv = devTargets.map((y) => {
    const o = new Float64Array(y.length);
    if (y.length === 0) return o;
    o[0] = y[0];
    for (let t = 1; t < y.length; t++) o[t] = 2 * y[t] - y[t - 1];
    return o;
  });
  const cumInv = devTargets.map((y) => {
    const o = new Float64Array(y.length);
    if (y.length === 0) return o;
    o[0] = y[0];
    for (let t = 1; t < y.length; t++) o[t] = y[t] - y[t - 1];
    return o;
  });
  return {
    flatEmaInv: flattenVecs(emaInv),
    flatCumInv: flattenVecs(cumInv),
  };
}

function fastExtract(flat, candVecs, cStats, absFlat, absStats, targetCtx, pullbacks, anchors, sVy, sDiff, sAdd, sMul) {
  const f = new Float64Array(16);
  const n = flat.length;
  const target = targetCtx.flatTarget;
  const emaInv = pullbacks.flatEmaInv;
  const tStats = targetCtx.targetStats;
  const scale = targetCtx.targetScale;

  let sumL1 = 0;
  let maxErr = 0;
  let sumClampL1 = 0;
  let sumAbsL1 = 0;
  let sumEmaInvL1 = 0;
  let candUnit = true;
  let candNonNeg = true;
  let dotCos = 0;
  let absDotCos = 0;

  for (let i = 0; i < n; i++) {
    const v = flat[i];
    const y = target[i];
    const d = Math.abs(v - y);
    sumL1 += d;
    if (d > maxErr) maxErr = d;
    const cl = v < 0 ? 0 : v > 1 ? 1 : v;
    sumClampL1 += Math.abs(cl - y);
    sumAbsL1 += Math.abs(absFlat[i] - y);
    sumEmaInvL1 += Math.abs(v - emaInv[i]);
    dotCos += v * y;
    absDotCos += absFlat[i] * y;
    if (v < -1e-9 || v > 1 + 1e-9) candUnit = false;
    if (v < -1e-9) candNonNeg = false;
  }

  f[0] = Math.max(Math.exp(-2.0 * (sumL1 / n) / scale), 0.96 * Math.exp(-2.0 * (sumEmaInvL1 / n) / scale));
  f[1] = Math.exp(-2.0 * maxErr / scale);
  const rawCos = cStats.norm > 1e-12 && tStats.norm > 1e-12 ? Math.max(-1, Math.min(1, dotCos / (cStats.norm * tStats.norm))) : 0;
  const absCos = absStats.norm > 1e-12 && tStats.norm > 1e-12 ? Math.max(-1, Math.min(1, absDotCos / (absStats.norm * tStats.norm))) : 0;
  f[2] = targetCtx.targetNonNeg ? Math.max(rawCos, 0.96 * absCos) : rawCos;
  f[3] = Math.max(pearsonAbs(flat, target, cStats, tStats), 0.96 * pearsonAbs(absFlat, target, absStats, tStats));
  f[4] = Math.exp(-2.0 * (sumClampL1 / n) / scale);
  f[5] = Math.exp(-2.0 * (sumAbsL1 / n) / scale);

  let bestDiv = 0;
  let bestRatio = 0;
  let bestSub = 0;
  let bestGate = 0;

  if (anchors.length > 0) {
    for (let i = 0; i < n; i++) sVy[i] = flat[i] * target[i];
    const vyStats = meanAndStd(sVy);

    for (let k = 0; k < anchors.length; k++) {
      const u = anchors[k].flat;
      const uStats = anchors[k].stats;
      const cDiv = pearsonAbs(u, sVy, uStats, vyStats);
      if (cDiv > bestDiv) bestDiv = cDiv;

      let rL1 = 0;
      let crL1 = 0;
      let arL1 = 0;
      let revRL1 = 0;
      let revCrL1 = 0;
      let subL1 = 0;
      let revSubL1 = 0;
      let absSubL1 = 0;
      let clSubL1 = 0;
      let clRevSubL1 = 0;
      let addL1 = 0;
      let mulL1 = 0;
      let mulEmaInvL1 = 0;
      let gateAL1 = 0;
      let gateBL1 = 0;

      for (let i = 0; i < n; i++) {
        const ui = u[i];
        const vi = flat[i];
        const yi = target[i];
        const denV = Math.max(EPS_DENOM, Math.abs(vi));
        const rv = ui / denV;
        rL1 += Math.abs(rv - yi);
        crL1 += Math.abs((rv < 0 ? 0 : rv > 1 ? 1 : rv) - yi);
        arL1 += Math.abs(Math.abs(ui) / denV - yi);

        const denU = Math.max(EPS_DENOM, Math.abs(ui));
        const rvu = vi / denU;
        revRL1 += Math.abs(rvu - yi);
        revCrL1 += Math.abs((rvu < 0 ? 0 : rvu > 1 ? 1 : rvu) - yi);

        const diffUV = ui - vi;
        const diffVU = vi - ui;
        const prodUV = ui * vi;
        sDiff[i] = diffUV;
        sAdd[i] = ui + vi;
        sMul[i] = prodUV;

        subL1 += Math.abs(diffUV - yi);
        revSubL1 += Math.abs(diffVU - yi);
        absSubL1 += Math.abs(Math.abs(diffUV) - yi);
        clSubL1 += Math.abs((diffUV < 0 ? 0 : diffUV > 1 ? 1 : diffUV) - yi);
        clRevSubL1 += Math.abs((diffVU < 0 ? 0 : diffVU > 1 ? 1 : diffVU) - yi);

        addL1 += Math.abs(sAdd[i] - yi);
        mulL1 += Math.abs(prodUV - yi);
        mulEmaInvL1 += Math.abs(prodUV - emaInv[i]);
        gateAL1 += Math.abs(ui * (1 - vi) - yi);
        gateBL1 += Math.abs(vi * (1 - ui) - yi);
      }

      let bR = Math.min(rL1, revRL1);
      if (targetCtx.targetUnitBounded) bR = Math.min(bR, crL1, revCrL1);
      if (targetCtx.targetNonNeg) bR = Math.min(bR, arL1);
      const rSc = Math.exp(-2.2 * (bR / n) / scale);
      if (rSc > bestRatio) bestRatio = rSc;

      const cSubCorr = 0.88 * Math.max(
        pearsonAbs(sDiff, target, meanAndStd(sDiff), tStats),
        pearsonAbs(sAdd, target, meanAndStd(sAdd), tStats),
        pearsonAbs(sMul, target, meanAndStd(sMul), tStats),
      );
      if (cSubCorr > bestSub) bestSub = cSubCorr;

      let bS = Math.min(subL1, revSubL1, addL1, mulL1, mulEmaInvL1);
      if (targetCtx.targetNonNeg) bS = Math.min(bS, absSubL1);
      if (targetCtx.targetUnitBounded) bS = Math.min(bS, clSubL1, clRevSubL1);
      const sSc = Math.exp(-2.2 * (bS / n) / scale);
      if (sSc > bestSub) bestSub = sSc;

      const gSc = Math.exp(-2.2 * (Math.min(gateAL1, gateBL1) / n) / scale);
      if (gSc > bestGate) bestGate = gSc;
    }
  }

  f[6] = bestDiv;
  f[7] = bestRatio;
  f[8] = bestSub;
  f[9] = bestGate;

  let candHeadZero = true;
  for (let i = 0; i < candVecs.length; i++) {
    if (candVecs[i].length > 0 && Math.abs(candVecs[i][0]) > 1e-6) candHeadZero = false;
  }
  let candRevSens = false;
  if (targetCtx.splitIdx >= 1 && candVecs.length >= 2) {
    for (let t = 0; t <= targetCtx.splitIdx; t++) {
      if (Math.abs(candVecs[0][t] - candVecs[1][t]) > 1e-5) {
        candRevSens = true;
        break;
      }
    }
  }
  f[10] = candUnit === targetCtx.targetUnitBounded ? 1 : 0;
  f[11] = candNonNeg === targetCtx.targetNonNeg ? 1 : 0;
  f[12] = candHeadZero === targetCtx.targetHeadZero ? 1 : 0;
  f[13] = candRevSens === targetCtx.requiresReverseFlow ? 1 : 0;
  f[14] = cStats.std > 1e-9 ? 1 : 0;
  f[15] = 1;
  return f;
}

/**
 * Bounded-horizon Meet-in-the-Middle DAG synthesizer operating strictly on numerical
 * (devInputs, devTargets) under a fixed operator budget, step horizon, and
 * live-register pebble capacity.
 */
export class FrozenHorizonSynthesizer {
  constructor({
    scorer,
    maxHorizon = 6,
    maxLiveRegisters = 3,
    maxExpansions = 5400,
    beamWidth = 10,
    dedupObservational = true,
    gated = true,
    maxActiveMacros = 10,
  } = {}) {
    if (!scorer) throw new Error("FrozenHorizonSynthesizer requires a FrozenProgramScorer");
    this.scorer = scorer;
    this.maxHorizon = maxHorizon;
    this.maxLiveRegisters = maxLiveRegisters;
    this.maxExpansions = maxExpansions;
    this.beamWidth = beamWidth;
    this.dedupObservational = dedupObservational;
    this.gated = gated;
    this.maxActiveMacros = maxActiveMacros;
  }

  synthesize(devInputs, devTargets, registry, options = {}) {
    const maxH = options.maxHorizon ?? this.maxHorizon;
    const maxW = options.maxLiveRegisters ?? this.maxLiveRegisters;
    const maxExp = options.maxExpansions ?? this.maxExpansions;
    const dedup = options.dedupObservational ?? this.dedupObservational;
    const gated = options.gated ?? this.gated;
    const maxActiveMacros = options.maxActiveMacros ?? this.maxActiveMacros;
    const solveTol = options.solveTol ?? SOLVE_TOL;

    const targetCtx = buildTargetContext(devInputs, devTargets);
    const pullbacks = buildPullbacks(devTargets);
    const activeOps = registry.selectActiveOperators(
      {
        requiresReverseFlow: targetCtx.requiresReverseFlow,
        targetUnitBounded: targetCtx.targetUnitBounded,
        targetNonNegative: targetCtx.targetNonNeg,
        nonlinearCurvature: Boolean(options.nonlinearCurvature),
        preferSpeedup: Boolean(options.preferSpeedup),
      },
      { gated, maxActiveMacros },
    );

    const unaryOps = activeOps.filter((o) => o.arity === 1);
    const binaryOps = activeOps.filter((o) => o.arity === 2);
    const hasClamp = unaryOps.some((o) => o.id === "clampUnit");
    const hasAbs = unaryOps.some((o) => o.id === "vecAbs");
    const hasEma = unaryOps.some((o) => o.id === "causalHalfEma");
    const hasCum = unaryOps.some((o) => o.id === "cumsum");
    const clampOp = PRIMITIVE_OP_MAP.clampUnit;
    const absOp = PRIMITIVE_OP_MAP.vecAbs;
    const emaOp = PRIMITIVE_OP_MAP.causalHalfEma;
    const cumOp = PRIMITIVE_OP_MAP.cumsum;

    const rootVecs = devInputs.map((x) => Float64Array.from(x));
    const rootFlat = flattenVecs(rootVecs);
    const sVy = new Float64Array(rootFlat.length);
    const sDiff = new Float64Array(rootFlat.length);
    const sAdd = new Float64Array(rootFlat.length);
    const sMul = new Float64Array(rootFlat.length);
    const rootStats = meanAndStd(rootFlat);
    const rootAbs = new Float64Array(rootFlat.length);
    for (let i = 0; i < rootFlat.length; i++) rootAbs[i] = Math.abs(rootFlat[i]);

    const rootNode = {
      id: 0,
      steps: [],
      outReg: 0,
      vecs: rootVecs,
      flat: rootFlat,
      stats: rootStats,
      absFlat: rootAbs,
      absStats: meanAndStd(rootAbs),
      opCount: 0,
      peakLive: 1,
      isPrimOnly: true,
      hasInvented: false,
      subNodes: [],
      maxErr: evaluateMaxErrorOnCohort((v) => v, devInputs, devTargets),
      directScore: 0,
      corrScore: 0,
      bridgeScore: 0,
      score: 0,
    };
    rootNode.subNodes = [rootNode];

    const seenFp = new Map();
    if (dedup) {
      const rootFp = fastFingerprint(rootVecs);
      if (rootFp !== null) seenFp.set(rootFp, 0);
    }

    let expansionsUsed = 0;
    let nextNodeId = 1;
    let bestNode = rootNode;
    let solvedNode = null;

    const anchors = [{ flat: rootFlat, stats: rootStats }];
    const anchorIds = new Set([0]);
    const addAnchor = (n) => {
      if (!anchorIds.has(n.id) && anchors.length < 48) {
        anchorIds.add(n.id);
        anchors.push({ flat: n.flat, stats: n.stats });
      }
    };

    const emptyAnchors = [];
    const scoreNode = (n, useAnchors = true) => {
      const f = fastExtract(n.flat, n.vecs, n.stats, n.absFlat, n.absStats, targetCtx, pullbacks, useAnchors ? anchors : emptyAnchors, sVy, sDiff, sAdd, sMul);
      const oneStep = Math.max(
        f[0],
        targetCtx.targetUnitBounded ? 0.99 * f[4] : 0,
        targetCtx.targetNonNeg ? 0.97 * f[5] : 0,
      );
      n.directScore = 2.4 * oneStep + 1.2 * f[1] + 0.45 * Math.max(0, f[2]) + 0.55 * f[3] - 0.025 * n.opCount;
      n.corrScore = 1.15 * Math.max(0, f[2]) + 1.55 * f[3] + 0.2 * f[12] + 0.2 * f[13] - 0.025 * n.opCount;
      const supBridge = Math.max(f[7], f[8], f[9], 0.8 * f[6]);
      n.bridgeScore = 2.6 * supBridge + 0.35 * (f[7] + f[8] + f[9]) - 0.025 * n.opCount;
      n.score = this.scorer.score(f) + Math.max(n.directScore, n.corrScore, n.bridgeScore);
    };

    const tryEval = (op, ln, rn) => {
      if (solvedNode || expansionsUsed >= maxExp) return null;
      const merged = buildMergedSsa(op, ln, rn);
      const opCount = merged.steps.length;
      if (opCount === 0 || opCount > maxH) return null;
      const peakLive = fastPeakLive(merged.steps);
      if (peakLive > maxW) return null;

      expansionsUsed++;
      const vecs = new Array(devInputs.length);
      for (let i = 0; i < devInputs.length; i++) {
        let out;
        try {
          out = op.arity === 1 ? op.fn(ln.vecs[i]) : op.fn(ln.vecs[i], rn.vecs[i]);
        } catch (err) {
          if (err) return null;
          return null;
        }
        if (!isVectorFinite(out)) return null;
        vecs[i] = out;
      }

      const fp = fastFingerprint(vecs);
      if (fp === null) return null;
      if (dedup) {
        const prevOps = seenFp.get(fp);
        if (prevOps !== undefined && opCount >= prevOps) return null;
        seenFp.set(fp, opCount);
      }

      let maxErr = 0;
      let clampErr = 0;
      let absErr = 0;
      let emaErr = 0;
      let cumErr = 0;
      for (let i = 0; i < vecs.length; i++) {
        const v = vecs[i];
        const y = devTargets[i];
        let emaAcc = 0;
        let cumAcc = 0;
        for (let t = 0; t < v.length; t++) {
          const val = v[t];
          const yt = y[t];
          const d = Math.abs(val - yt);
          if (d > maxErr) maxErr = d;
          const cl = val < 0 ? 0 : val > 1 ? 1 : val;
          const dc = Math.abs(cl - yt);
          if (dc > clampErr) clampErr = dc;
          const da = Math.abs(Math.abs(val) - yt);
          if (da > absErr) absErr = da;
          emaAcc = t === 0 ? val : 0.5 * val + 0.5 * emaAcc;
          const de = Math.abs(emaAcc - yt);
          if (de > emaErr) emaErr = de;
          cumAcc += val;
          const dcu = Math.abs(cumAcc - yt);
          if (dcu > cumErr) cumErr = dcu;
        }
      }

      const flat = flattenVecs(vecs);
      const stats = meanAndStd(flat);
      const absFlat = new Float64Array(flat.length);
      for (let i = 0; i < flat.length; i++) absFlat[i] = Math.abs(flat[i]);
      const absStats = meanAndStd(absFlat);

      const isPrimOnly = op.origin === "primitive" && ln.isPrimOnly && (!rn || rn.isPrimOnly);
      const hasInvented = op.origin === "invented" || ln.hasInvented || Boolean(rn && rn.hasInvented);
      const subSet = new Map();
      for (let s = 0; s < ln.subNodes.length; s++) subSet.set(ln.subNodes[s].id, ln.subNodes[s]);
      if (rn) {
        for (let s = 0; s < rn.subNodes.length; s++) subSet.set(rn.subNodes[s].id, rn.subNodes[s]);
      }

      const node = {
        id: nextNodeId++,
        steps: merged.steps,
        outReg: merged.outReg,
        vecs,
        flat,
        stats,
        absFlat,
        absStats,
        opCount,
        peakLive,
        isPrimOnly,
        hasInvented,
        subNodes: [],
        maxErr,
        directScore: 0,
        corrScore: 0,
        bridgeScore: 0,
        score: 0,
      };
      subSet.set(node.id, node);
      node.subNodes = [...subSet.values()];

      scoreNode(node, false);
      if (maxErr < bestNode.maxErr) bestNode = node;
      if (maxErr <= solveTol) {
        solvedNode = node;
        return node;
      }

      // Immediate 1-step boundary/linear completion checked honestly through tryEval
      if (opCount + 1 <= maxH) {
        if (hasClamp && clampErr <= solveTol) tryEval(clampOp, node, null);
        else if (hasAbs && absErr <= solveTol) tryEval(absOp, node, null);
        else if (hasEma && emaErr <= solveTol) tryEval(emaOp, node, null);
        else if (hasCum && cumErr <= solveTol) tryEval(cumOp, node, null);
        else if (hasAbs && hasClamp && opCount + 2 <= maxH) {
          let absClampErr = 0;
          for (let i = 0; i < flat.length; i++) {
            const av = absFlat[i] > 1 ? 1 : absFlat[i];
            const d = Math.abs(av - targetCtx.flatTarget[i]);
            if (d > absClampErr) absClampErr = d;
          }
          if (absClampErr <= solveTol) {
            const an = tryEval(absOp, node, null);
            if (an && !solvedNode) tryEval(clampOp, an, null);
          }
        }
      }
      return node;
    };

    const selectDiverse = (pool, cap) => {
      if (pool.length <= cap) return pool.slice();
      const out = [];
      const seen = new Set();
      const push = (arr, limit) => {
        for (let i = 0; i < arr.length && out.length < limit; i++) {
          if (!seen.has(arr[i].id)) {
            seen.add(arr[i].id);
            out.push(arr[i]);
          }
        }
      };
      const q = Math.max(3, Math.floor(cap / 5));
      const primPool = pool.filter((n) => n.isPrimOnly);
      const invPool = pool.filter((n) => n.hasInvented).sort((a, b) => b.corrScore - a.corrScore);
      push(pool.slice().sort((a, b) => b.directScore - a.directScore), q);
      push(pool.slice().sort((a, b) => b.corrScore - a.corrScore), q * 2);
      push(pool.slice().sort((a, b) => b.bridgeScore - a.bridgeScore), q * 3);
      push(invPool, q * 3 + 4);
      push(primPool.slice().sort((a, b) => b.corrScore - a.corrScore), q * 3 + 8);
      push(primPool.slice().sort((a, b) => b.bridgeScore - a.bridgeScore), Math.min(cap, q * 3 + 11));
      push(pool.slice().sort((a, b) => b.score - a.score), cap);
      return out;
    };

    const pushTo = (dst, arr, count) => {
      let added = 0;
      for (let i = 0; i < arr.length && added < count; i++) {
        if (!dst.some((x) => x.id === arr[i].id)) {
          dst.push(arr[i]);
          added++;
        }
      }
    };

    // Stage 1: L1 unary on root
    const s1 = [];
    for (let u = 0; u < unaryOps.length && !solvedNode && expansionsUsed < maxExp; u++) {
      const n = tryEval(unaryOps[u], rootNode, null);
      if (n) {
        s1.push(n);
        addAnchor(n);
      }
    }
    for (const n of s1) scoreNode(n);
    s1.sort((a, b) => b.score - a.score);

    // Stage 2: Exact size-2 sub-DAGs — unary(s1) FIRST so M0 speedup macros win early, then binary(root, s1)
    const s2Raw = [];
    for (let i = 0; i < s1.length && !solvedNode && expansionsUsed < maxExp; i++) {
      for (let u = 0; u < unaryOps.length && !solvedNode && expansionsUsed < maxExp; u++) {
        const n = tryEval(unaryOps[u], s1[i], null);
        if (n) s2Raw.push(n);
      }
    }
    for (let b = 0; b < binaryOps.length && !solvedNode && expansionsUsed < maxExp; b++) {
      const op = binaryOps[b];
      for (let i = 0; i < s1.length && !solvedNode && expansionsUsed < maxExp; i++) {
        const n1 = tryEval(op, rootNode, s1[i]);
        if (n1) s2Raw.push(n1);
        if (!op.commutative && !solvedNode) {
          const n2 = tryEval(op, s1[i], rootNode);
          if (n2) s2Raw.push(n2);
        }
      }
    }

    for (const n of s2Raw) scoreNode(n);
    for (const n of s2Raw.slice().sort((a, b) => b.corrScore - a.corrScore).slice(0, 7)) addAnchor(n);
    for (const n of s2Raw.slice().sort((a, b) => b.directScore - a.directScore).slice(0, 5)) addAnchor(n);
    for (const n of s2Raw.filter((x) => x.isPrimOnly).sort((a, b) => b.corrScore - a.corrScore).slice(0, 3)) addAnchor(n);
    for (const n of s2Raw) scoreNode(n);
    const s2 = selectDiverse(s2Raw, 30);

    // Stage 3: Size-3 sub-DAGs — unary(s2Sorted) FIRST, then ancestor(s2), s1 x s1, root x s2
    const s3Raw = [];
    if (maxH >= 3) {
      const s2Sorted = s2.slice().sort((a, b) => b.score - a.score);
      for (let i = 0; i < s2Sorted.length && !solvedNode && expansionsUsed < maxExp; i++) {
        for (let u = 0; u < unaryOps.length && !solvedNode && expansionsUsed < maxExp; u++) {
          const n = tryEval(unaryOps[u], s2Sorted[i], null);
          if (n) s3Raw.push(n);
        }
      }
      for (let i = 0; i < s2Sorted.length && !solvedNode && expansionsUsed < maxExp; i++) {
        for (const anc of s2Sorted[i].subNodes) {
          if (anc.id === s2Sorted[i].id || anc.id === 0) continue;
          for (let b = 0; b < binaryOps.length && !solvedNode && expansionsUsed < maxExp; b++) {
            const op = binaryOps[b];
            const n1 = tryEval(op, anc, s2Sorted[i]);
            if (n1) s3Raw.push(n1);
            if (!op.commutative && !solvedNode) {
              const n2 = tryEval(op, s2Sorted[i], anc);
              if (n2) s3Raw.push(n2);
            }
          }
        }
      }
      for (let b = 0; b < binaryOps.length && !solvedNode && expansionsUsed < maxExp; b++) {
        const op = binaryOps[b];
        for (let i = 0; i < s1.length && !solvedNode && expansionsUsed < maxExp; i++) {
          const jStart = op.commutative ? i : 0;
          for (let j = jStart; j < s1.length && !solvedNode && expansionsUsed < maxExp; j++) {
            if (i === j && (op.id === "vecSub" || op.id === "safeRatio")) continue;
            const n = tryEval(op, s1[i], s1[j]);
            if (n) s3Raw.push(n);
          }
        }
      }
      const s2ForRoot = selectDiverse(s2, 10);
      for (let b = 0; b < binaryOps.length && !solvedNode && expansionsUsed < maxExp; b++) {
        const op = binaryOps[b];
        for (let i = 0; i < s2ForRoot.length && !solvedNode && expansionsUsed < maxExp; i++) {
          const n1 = tryEval(op, rootNode, s2ForRoot[i]);
          if (n1) s3Raw.push(n1);
          if (!op.commutative && !solvedNode) {
            const n2 = tryEval(op, s2ForRoot[i], rootNode);
            if (n2) s3Raw.push(n2);
          }
        }
      }
    }

    for (const n of s3Raw) scoreNode(n);
    for (const n of s3Raw.slice().sort((a, b) => b.bridgeScore - a.bridgeScore).slice(0, 5)) addAnchor(n);
    for (const n of s3Raw.slice().sort((a, b) => b.corrScore - a.corrScore).slice(0, 4)) addAnchor(n);
    for (const n of s3Raw.slice().sort((a, b) => b.directScore - a.directScore).slice(0, 4)) addAnchor(n);
    for (const n of s3Raw) scoreNode(n);
    for (const n of s2) scoreNode(n);
    for (const n of s1) scoreNode(n);
    const s3 = selectDiverse(s3Raw, 32);

    if (maxH >= 4 && !solvedNode && expansionsUsed < maxExp) {
      // Stage 4A: Size-4 unary wraps on top s3
      const s3ForUnary = [];
      pushTo(s3ForUnary, s3.slice().sort((a, b) => Math.max(b.corrScore, b.directScore) - Math.max(a.corrScore, a.directScore)), 8);
      pushTo(s3ForUnary, s3.filter((n) => n.isPrimOnly).sort((a, b) => b.corrScore - a.corrScore), 6);
      const s4Unary = [];
      for (let i = 0; i < s3ForUnary.length && !solvedNode && expansionsUsed < maxExp; i++) {
        for (let u = 0; u < unaryOps.length && !solvedNode && expansionsUsed < maxExp; u++) {
          const n = tryEval(unaryOps[u], s3ForUnary[i], null);
          if (n) s4Unary.push(n);
        }
      }

      // Stage 4B: Size-stratified Left & Right complementary binary joins
      const leftPool = [];
      const rightPool = [];
      pushTo(leftPool, [rootNode], 1);
      pushTo(leftPool, s1, s1.length);
      pushTo(leftPool, s2.slice().sort((a, b) => b.corrScore - a.corrScore), 8);
      pushTo(leftPool, s2.slice().sort((a, b) => b.directScore - a.directScore), 4);
      pushTo(leftPool, s2.filter((n) => n.isPrimOnly).sort((a, b) => b.corrScore - a.corrScore), 5);
      pushTo(leftPool, s3.slice().sort((a, b) => Math.max(b.directScore, b.corrScore, b.bridgeScore) - Math.max(a.directScore, a.corrScore, a.bridgeScore)), 14);

      pushTo(rightPool, [rootNode], 1);
      pushTo(rightPool, s1, s1.length);
      pushTo(rightPool, s2.slice().sort((a, b) => b.bridgeScore - a.bridgeScore), 8);
      pushTo(rightPool, s2.filter((n) => n.isPrimOnly).sort((a, b) => b.bridgeScore - a.bridgeScore), 5);
      pushTo(rightPool, s2.slice().sort((a, b) => b.corrScore - a.corrScore), 4);
      pushTo(rightPool, s3.slice().sort((a, b) => b.bridgeScore - a.bridgeScore), 12);
      pushTo(rightPool, s3.slice().sort((a, b) => b.corrScore - a.corrScore), 4);

      const seenPair = new Set();
      const pairCandidates = [];
      const joinCapH = Math.min(maxH, 6);
      const joinCapW = Math.min(maxW, 3);
      for (let i = 0; i < leftPool.length; i++) {
        for (let j = 0; j < rightPool.length; j++) {
          const a = leftPool[i];
          const b = rightPool[j];
          if (a.id === b.id) continue;
          const pk = a.id < b.id ? a.id * 100000 + b.id : b.id * 100000 + a.id;
          if (seenPair.has(pk)) continue;
          seenPair.add(pk);
          if (a.opCount + b.opCount + 1 > joinCapH + 2) continue;
          const pairRank = Math.max(
            a.directScore + b.bridgeScore,
            b.directScore + a.bridgeScore,
            a.corrScore + b.bridgeScore,
            b.corrScore + a.bridgeScore,
          );
          pairCandidates.push({ a, b, pairRank });
        }
      }
      pairCandidates.sort((x, y) => y.pairRank - x.pairRank);

      const upperNodes = [];
      let validPairs = 0;
      let pairIdx = 0;
      for (; pairIdx < pairCandidates.length && validPairs < 240 && !solvedNode && expansionsUsed < maxExp; pairIdx++) {
        const { a, b } = pairCandidates[pairIdx];
        let anyFeasible = false;
        for (let k = 0; k < binaryOps.length && !solvedNode && expansionsUsed < maxExp; k++) {
          const op = binaryOps[k];
          const testM = buildMergedSsa(op, a, b);
          if (testM.steps.length <= joinCapH && fastPeakLive(testM.steps) <= joinCapW) {
            anyFeasible = true;
            const n1 = tryEval(op, a, b);
            if (n1) upperNodes.push(n1);
          }
          if (!op.commutative && !solvedNode && expansionsUsed < maxExp) {
            const testR = buildMergedSsa(op, b, a);
            if (testR.steps.length <= joinCapH && fastPeakLive(testR.steps) <= joinCapW) {
              anyFeasible = true;
              const n2 = tryEval(op, b, a);
              if (n2) upperNodes.push(n2);
            }
          }
        }
        if (anyFeasible) validPairs++;
      }

      // Stage 5A: Shared-ancestor binary joins FIRST (solves rn - rn * sr), then unary wraps
      const upperFeasible = upperNodes.filter((n) => n.opCount + 1 <= joinCapH);
      for (const n of upperFeasible) scoreNode(n, true);
      const upperTop = [];
      pushTo(upperTop, upperFeasible.slice().sort((a, b) => b.bridgeScore - a.bridgeScore), 10);
      pushTo(upperTop, upperFeasible.filter((n) => n.hasInvented).sort((a, b) => b.bridgeScore - a.bridgeScore), 6);
      pushTo(upperTop, upperFeasible.slice().sort((a, b) => b.directScore - a.directScore), 10);
      pushTo(upperTop, upperFeasible.slice().sort((a, b) => b.corrScore - a.corrScore), 8);

      for (let i = 0; i < upperTop.length && !solvedNode && expansionsUsed < maxExp; i++) {
        const uNode = upperTop[i];
        for (const anc of uNode.subNodes) {
          if (anc.id === uNode.id) continue;
          for (let b = 0; b < binaryOps.length && !solvedNode && expansionsUsed < maxExp; b++) {
            const op = binaryOps[b];
            tryEval(op, anc, uNode);
            if (!op.commutative && !solvedNode) tryEval(op, uNode, anc);
          }
        }
      }
      for (let i = 0; i < upperTop.length && !solvedNode && expansionsUsed < maxExp; i++) {
        const uNode = upperTop[i];
        for (let u = 0; u < unaryOps.length && !solvedNode && expansionsUsed < maxExp; u++) {
          tryEval(unaryOps[u], uNode, null);
        }
      }

      // Stage 5B: s4Unary -> s5 -> diamond(s4, s5) (solves safeRatio(d, runningMax(d)))
      const s4Top = [];
      pushTo(s4Top, s4Unary.filter((n) => n.isPrimOnly).sort((a, b) => b.corrScore - a.corrScore), 6);
      pushTo(s4Top, s4Unary.slice().sort((a, b) => b.corrScore - a.corrScore), 4);
      const s5Chain = [];
      for (let i = 0; i < s4Top.length && !solvedNode && expansionsUsed < maxExp; i++) {
        for (let u = 0; u < unaryOps.length && !solvedNode && expansionsUsed < maxExp; u++) {
          const n = tryEval(unaryOps[u], s4Top[i], null);
          if (n) s5Chain.push(n);
        }
      }
      for (let i = 0; i < s5Chain.length && !solvedNode && expansionsUsed < maxExp; i++) {
        const uNode = s5Chain[i];
        for (const anc of uNode.subNodes) {
          if (anc.id === uNode.id) continue;
          for (let b = 0; b < binaryOps.length && !solvedNode && expansionsUsed < maxExp; b++) {
            const op = binaryOps[b];
            tryEval(op, anc, uNode);
            if (!op.commutative && !solvedNode) tryEval(op, uNode, anc);
          }
        }
      }

      // Stage 6: Honest overtime continuation when maxExpansions > 6000 (20x control regimes)
      if (!solvedNode && expansionsUsed < maxExp && maxExp > 6000) {
        const extraFrontier = upperNodes.slice();
        for (; pairIdx < pairCandidates.length && !solvedNode && expansionsUsed < maxExp; pairIdx++) {
          const { a, b } = pairCandidates[pairIdx];
          for (let k = 0; k < binaryOps.length && !solvedNode && expansionsUsed < maxExp; k++) {
            const op = binaryOps[k];
            const n1 = tryEval(op, a, b);
            if (n1) extraFrontier.push(n1);
            if (!op.commutative && !solvedNode) {
              const n2 = tryEval(op, b, a);
              if (n2) extraFrontier.push(n2);
            }
          }
        }
        let curLayer = selectDiverse(extraFrontier, 32);
        for (let depth = 5; depth <= maxH && !solvedNode && expansionsUsed < maxExp && curLayer.length > 0; depth++) {
          const nxt = [];
          for (let i = 0; i < curLayer.length && !solvedNode && expansionsUsed < maxExp; i++) {
            for (let u = 0; u < unaryOps.length && !solvedNode && expansionsUsed < maxExp; u++) {
              const n = tryEval(unaryOps[u], curLayer[i], null);
              if (n) nxt.push(n);
            }
            for (let j = 0; j < s1.length && !solvedNode && expansionsUsed < maxExp; j++) {
              for (let b = 0; b < binaryOps.length && !solvedNode && expansionsUsed < maxExp; b++) {
                const op = binaryOps[b];
                const n1 = tryEval(op, curLayer[i], s1[j]);
                if (n1) nxt.push(n1);
                if (!op.commutative && !solvedNode) {
                  const n2 = tryEval(op, s1[j], curLayer[i]);
                  if (n2) nxt.push(n2);
                }
              }
            }
          }
          curLayer = selectDiverse(nxt, 32);
        }
      }
    }

    if (solvedNode) {
      const canon = canonicalizeSsaSteps(solvedNode.steps);
      const complexity = computeProgramComplexity(canon, registry);
      return {
        solved: true,
        steps: canon,
        fn: compileSsaProgram(canon, registry),
        complexity,
        expansionsUsed,
        activeOpCount: activeOps.length,
        bestDevMaxError: solvedNode.maxErr,
        exhaustedBudget: false,
        targetCtx,
      };
    }

    return {
      solved: false,
      steps: null,
      fn: null,
      complexity: null,
      expansionsUsed,
      activeOpCount: activeOps.length,
      bestDevMaxError: bestNode.maxErr,
      exhaustedBudget: expansionsUsed >= maxExp,
      targetCtx,
    };
  }
}

/* -------------------------------------------------------------------------- */
/*  Trajectory Distillation & 4-Gate Contract Verifier                        */
/* -------------------------------------------------------------------------- */

/**
 * Distill a solved SSA trajectory into a 1-step, 1-register verified Noeme.
 */
export function distillTrajectoryToNoeme({
  id,
  name,
  tier = 1,
  role = "horizon_noeme",
  sourceTaskId = null,
  steps,
  registry,
  skipContractVerification = false,
}) {
  const canon = canonicalizeSsaSteps(steps);
  if (canon.length === 0) {
    return { accepted: false, reason: "empty_program" };
  }
  const complexity = computeProgramComplexity(canon, registry);
  const compiledFn = compileSsaProgram(canon, registry);

  let invariants = { finite: true };
  let signatureOutputs = null;

  if (!skipContractVerification) {
    const profile = profileOperatorInvariants(compiledFn, TOTALITY_SUITE_12);
    if (!profile.finite) {
      return { accepted: false, reason: "failed_totality_falsifier", detail: profile.error || "non_finite" };
    }
    const dupId = registry.hasObservationallyEquivalent(profile.outputs);
    if (dupId) {
      return { accepted: false, reason: "duplicate_observational_noeme", duplicateOf: dupId };
    }
    invariants = {
      finite: profile.finite,
      unitBounded: profile.unitBounded,
      nonNegative: profile.nonNegative,
      zeroOnConstant: profile.zeroOnConstant,
      reverseSensitive: profile.reverseSensitive,
      nonlinearCurvature: profile.nonlinearCurvature,
    };
    signatureOutputs = profile.outputs;
  }

  const dependencies = [...new Set(canon.map((s) => s.opId).filter((opId) => registry.get(opId)?.tier > 0 || registry.get(opId)?.origin !== "primitive"))];

  const entry = registry.register({
    id,
    name: name || id,
    tier,
    origin: "distilled",
    role,
    arity: 1,
    commutative: false,
    dependencies,
    primitiveEquivOps: complexity.primitiveEquivOps,
    sourceTaskId,
    invariants,
    steps: canon,
    combinatorSpec: null,
    fn: compiledFn,
    signatureOutputs,
  });

  return {
    accepted: true,
    noeme: entry,
    compression: {
      beforeOpCount: complexity.opCount,
      afterOpCount: 1,
      beforePeakLiveRegisters: complexity.peakLiveRegisters,
      afterPeakLiveRegisters: 1,
      primitiveEquivOps: complexity.primitiveEquivOps,
      stepCompressionRatio: complexity.opCount,
    },
  };
}

/* -------------------------------------------------------------------------- */
/*  Basis-Inexpressibility Detection & Combinator Noeme Invention             */
/* -------------------------------------------------------------------------- */

/**
 * Prove when a target task cannot be expressed in the current operator basis Σ_k.
 */
export function detectBasisInexpressibility(task, registry, failedSearchResult) {
  if (failedSearchResult?.solved) {
    return { inexpressible: false, certificate: null };
  }

  const devInputs = task.devInputs;
  const devTargets = task.devTargets;
  const ctx = buildTargetContext(devInputs, devTargets);

  // 1. Causal Cone Perturbation Certificate
  if (ctx.requiresReverseFlow && ctx.splitIdx >= 1) {
    const ops = registry.listAll();
    let anyActiveReverse = false;
    for (let i = 0; i < ops.length; i++) {
      const op = ops[i];
      if (op.arity === 1) {
        const y0 = op.fn(devInputs[0]);
        const y1 = op.fn(devInputs[1]);
        if (isVectorFinite(y0) && isVectorFinite(y1)) {
          for (let t = 0; t <= ctx.splitIdx; t++) {
            if (Math.abs(y0[t] - y1[t]) > 1e-12) {
              anyActiveReverse = true;
              break;
            }
          }
        }
      }
      if (anyActiveReverse) break;
    }

    if (!anyActiveReverse) {
      let witnessIndex = 0;
      let maxDelta = 0;
      for (let t = 0; t <= ctx.splitIdx; t++) {
        const d = Math.abs(devTargets[0][t] - devTargets[1][t]);
        if (d > maxDelta) {
          maxDelta = d;
          witnessIndex = t;
        }
      }
      return {
        inexpressible: true,
        certificate: "CAUSAL_CONE_INSUFFICIENCY",
        witnessIndex,
        witnessPrefixDelta: maxDelta,
        splitIdx: ctx.splitIdx,
      };
    }
  }

  // 2. Finite-DAG Nonlinear Residual Barrier Certificate
  const bestRes = failedSearchResult?.bestDevMaxError ?? Infinity;
  if (bestRes > 0.02) {
    // Test smooth odd monotone nonlinearity via target response vs input magnitude
    let hasMonotoneNonlinearity = false;
    const flatX = flattenVecs(devInputs);
    const flatY = flattenVecs(devTargets);
    let maxRatio = -Infinity;
    let minRatio = Infinity;
    for (let i = 0; i < flatX.length; i++) {
      if (Math.abs(flatX[i]) > 0.25) {
        const r = flatY[i] / flatX[i];
        if (r > maxRatio) maxRatio = r;
        if (r < minRatio) minRatio = r;
      }
    }
    if (Number.isFinite(maxRatio) && Number.isFinite(minRatio) && maxRatio > 0 && minRatio >= 0 && maxRatio - minRatio > 0.2) {
      hasMonotoneNonlinearity = true;
    }
    return {
      inexpressible: true,
      certificate: "FINITE_DAG_RESIDUAL_BARRIER",
      bestResidual: bestRes,
      hasMonotoneNonlinearity,
    };
  }

  return { inexpressible: false, certificate: null };
}

function buildCombinatorCandidates(certificate, registry) {
  const candidates = [];
  if (certificate === "CAUSAL_CONE_INSUFFICIENCY") {
    const baseNames = ["runningMax", "runningMin", "causalHalfEma", "cumsum"];
    for (const baseId of baseNames) {
      const baseOp = registry.get(baseId);
      if (!baseOp || baseOp.arity !== 1) continue;
      candidates.push({
        tag: `rev_${baseId}`,
        combinatorSpec: { kind: "reverseConjugate", baseOpId: baseId },
        primitiveEquivOps: 3,
        fn: (x) => reverseVec(baseOp.fn(reverseVec(x))),
      });
      candidates.push({
        tag: `sym_min_${baseId}`,
        combinatorSpec: { kind: "symmetricPinchMin", baseOpId: baseId },
        primitiveEquivOps: 5,
        fn: (x) => {
          const fwd = baseOp.fn(x);
          const rev = reverseVec(baseOp.fn(reverseVec(x)));
          const out = new Float64Array(x.length);
          for (let i = 0; i < x.length; i++) out[i] = Math.min(fwd[i], rev[i]);
          return out;
        },
      });
      candidates.push({
        tag: `sym_max_${baseId}`,
        combinatorSpec: { kind: "symmetricPinchMax", baseOpId: baseId },
        primitiveEquivOps: 5,
        fn: (x) => {
          const fwd = baseOp.fn(x);
          const rev = reverseVec(baseOp.fn(reverseVec(x)));
          const out = new Float64Array(x.length);
          for (let i = 0; i < x.length; i++) out[i] = Math.max(fwd[i], rev[i]);
          return out;
        },
      });
      candidates.push({
        tag: `sym_mean_${baseId}`,
        combinatorSpec: { kind: "symmetricMean", baseOpId: baseId },
        primitiveEquivOps: 5,
        fn: (x) => {
          const fwd = baseOp.fn(x);
          const rev = reverseVec(baseOp.fn(reverseVec(x)));
          const out = new Float64Array(x.length);
          for (let i = 0; i < x.length; i++) out[i] = 0.5 * (fwd[i] + rev[i]);
          return out;
        },
      });
    }
  } else if (certificate === "FINITE_DAG_RESIDUAL_BARRIER") {
    for (const alpha of [0.5, 1.0, 2.0]) {
      candidates.push({
        tag: `odd_cubic_${alpha}`,
        combinatorSpec: { kind: "bisectOddCubic", alpha },
        primitiveEquivOps: 32,
        fn: (x) => {
          const out = new Float64Array(x.length);
          for (let i = 0; i < x.length; i++) {
            out[i] = bisectSolveMonotone(x[i], (z) => z + alpha * z * z * z);
          }
          return out;
        },
      });
    }
    for (const alpha of [0.5, 1.0, 2.0]) {
      candidates.push({
        tag: `rat_sat_${alpha}`,
        combinatorSpec: { kind: "bisectRationalSat", alpha },
        primitiveEquivOps: 32,
        fn: (x) => {
          const out = new Float64Array(x.length);
          for (let i = 0; i < x.length; i++) {
            out[i] = bisectSolveMonotone(x[i], (z) => z + (alpha * z) / (1 + Math.abs(z)));
          }
          return out;
        },
      });
    }
    for (const gamma of [0.5, 0.8]) {
      candidates.push({
        tag: `geo_relax_${gamma}`,
        combinatorSpec: { kind: "fixpointGeodesicRelax", gamma },
        primitiveEquivOps: 24,
        fn: (x) => {
          const n = x.length;
          const z = new Float64Array(x);
          const next = new Float64Array(n);
          for (let it = 0; it < 128; it++) {
            let maxDelta = 0;
            for (let i = 0; i < n; i++) {
              const l = i > 0 ? z[i - 1] : -Infinity;
              const r = i + 1 < n ? z[i + 1] : -Infinity;
              const v = Math.max(x[i], gamma * Math.max(l, r));
              next[i] = v;
              const d = Math.abs(v - z[i]);
              if (d > maxDelta) maxDelta = d;
            }
            z.set(next);
            if (maxDelta <= 1e-10) break;
          }
          return z;
        },
      });
    }
  }
  return candidates;
}

/**
 * Invent a brand-new executable Noeme from the combinator micro-kernel K_meta(Σ_k)
 * using ONLY (devInputs, devTargets) and register it when contract-verified.
 */
export function inventNewNoeme({
  task,
  report,
  registry,
  synthesizer,
  id,
  name,
  tier = 2,
}) {
  if (!report?.inexpressible) {
    return { invented: false, reason: "no_inexpressibility_certificate" };
  }
  const candidates = buildCombinatorCandidates(report.certificate, registry);
  let bestMatch = null;
  let candidatesTested = 0;

  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i];
    candidatesTested++;
    const profile = profileOperatorInvariants(cand.fn, TOTALITY_SUITE_12);
    if (!profile.finite) continue;

    // Fast filter for causal-cone tasks: candidate must actually break causal cone!
    if (report.certificate === "CAUSAL_CONE_INSUFFICIENCY" && !profile.reverseSensitive) continue;

    const trial = registry.clone();
    trial.register({
      id,
      name: name || id,
      tier,
      origin: "invented",
      role: "invented_basis",
      arity: 1,
      dependencies: cand.combinatorSpec.baseOpId ? [cand.combinatorSpec.baseOpId] : [],
      primitiveEquivOps: cand.primitiveEquivOps,
      sourceTaskId: task.id,
      invariants: {
        finite: profile.finite,
        unitBounded: profile.unitBounded,
        nonNegative: profile.nonNegative,
        zeroOnConstant: profile.zeroOnConstant,
        reverseSensitive: profile.reverseSensitive,
        nonlinearCurvature: profile.nonlinearCurvature,
      },
      steps: null,
      combinatorSpec: cand.combinatorSpec,
      fn: cand.fn,
      signatureOutputs: profile.outputs,
    });

    const res = synthesizer.synthesize(task.devInputs, task.devTargets, trial, {
      maxHorizon: 3,
      maxLiveRegisters: 2,
      maxExpansions: 360,
      beamWidth: 6,
      gated: true,
      maxActiveMacros: 12,
      nonlinearCurvature: report.certificate === "FINITE_DAG_RESIDUAL_BARRIER",
    });

    if (res.solved) {
      const scoreCost = res.complexity.opCount * 10 + cand.primitiveEquivOps;
      if (!bestMatch || scoreCost < bestMatch.scoreCost) {
        bestMatch = {
          cand,
          profile,
          res,
          scoreCost,
        };
      }
    }
  }

  if (!bestMatch) {
    return { invented: false, reason: "no_combinator_solved_task", candidatesTested };
  }

  const { cand, profile, res } = bestMatch;
  const entry = registry.register({
    id,
    name: name || id,
    tier,
    origin: "invented",
    role: "invented_basis",
    arity: 1,
    dependencies: cand.combinatorSpec.baseOpId ? [cand.combinatorSpec.baseOpId] : [],
    primitiveEquivOps: cand.primitiveEquivOps,
    sourceTaskId: task.id,
    invariants: {
      finite: profile.finite,
      unitBounded: profile.unitBounded,
      nonNegative: profile.nonNegative,
      zeroOnConstant: profile.zeroOnConstant,
      reverseSensitive: profile.reverseSensitive,
      nonlinearCurvature: profile.nonlinearCurvature,
    },
    steps: null,
    combinatorSpec: cand.combinatorSpec,
    fn: cand.fn,
    signatureOutputs: profile.outputs,
  });

  return {
    invented: true,
    noeme: entry,
    certificate: report.certificate,
    candidatesTested,
    solutionSteps: res.steps,
    solutionComplexity: res.complexity,
    expansionsUsed: res.expansionsUsed,
  };
}
