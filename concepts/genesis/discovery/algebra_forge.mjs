/**
 * Operator Algebra Forge (`genesis.operator_algebra.v1`):
 *   1. Strict Dimensional (Unit) Type System — free Abelian unit group Z^7
 *      where non-zero numeric literals are concrete dimensionless scalars (`1`),
 *      bare `0` is the polymorphic zero vector `0_V`, and cross-unit operations
 *      (`err + vel`, `1.0 * err + vel`, `tau + isNucleus`, `sigmoid(err)`) are
 *      rejected in O(|AST|) before running a single episode simulation.
 *   2. True Equality-Saturation E-Graph (`EGraph`) — Union-Find e-classes,
 *      canonical e-node hashconsing, Nelson-Oppen congruence closure (`rebuild`),
 *      constant-lattice folding, bidirectional equational rules (including
 *      simultaneous distributivity & factoring `k*(a+b) <-> k*a + k*b`), and
 *      Bellman-Ford dynamic-programming minimum-MDL AST extraction.
 *   3. Macro-Operator Invention — mines recurring structural motifs across
 *      discovered `LawBook`s and promotes top MDL-saving operators.
 *   4. Certified Interval-Dual Branch-and-Bound Axiom Prover — proves totality,
 *      zero fixed point, parity (via E-Graph + interval bounds), idempotence,
 *      monotonicity, Lipschitz upper bound, and dissipativity over 100% of
 *      `[domainMin, domainMax]` using outward interval arithmetic + Clarke
 *      subdifferential dual intervals. Never claims formal proof on opaque
 *      black-box closures (`proofStatus: "proved" | "refuted" | "unproved" | "empirical_unproved"`).
 *
 * Zero external dependencies. Zero `eval`. Zero recorded audio.
 */

import { MAX_AST_NODES, MAX_CONST_ABS, MAX_EXPR_LENGTH, parseLawExpr, parsePredicateExpr } from "./expr.mjs";

export const OPERATOR_ALGEBRA_SCHEMA = "genesis.operator_algebra.v1";
export const MAX_ALGEBRA_BYTES = 8192;

export const UNIT_AXES = Object.freeze([
  "length",
  "time",
  "angle",
  "pitch_st",
  "level_db",
  "log_ratio",
  "phone_gate",
]);

const FORBIDDEN_ALGEBRA_KEYS = new Set([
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

const round5 = (x) => (Number.isFinite(x) ? Number(x.toFixed(5)) : x);
const fmtNum = (n) => {
  if (!Number.isFinite(n)) return "0";
  const r = Number(n.toFixed(7));
  return Object.is(r, -0) ? "0" : String(r);
};

// ── 1. Strict Dimensional (Unit) Type System ─────────────────────────────────

export function defineUnitDim(spec = {}) {
  const vec = new Int8Array(UNIT_AXES.length);
  if (Array.isArray(spec) || spec instanceof Int8Array) {
    for (let i = 0; i < Math.min(UNIT_AXES.length, spec.length); i++) vec[i] = spec[i] | 0;
  } else if (spec && typeof spec === "object") {
    for (let i = 0; i < UNIT_AXES.length; i++) {
      const k = UNIT_AXES[i];
      if (Object.hasOwn(spec, k)) vec[i] = Number(spec[k]) | 0;
    }
  }
  return Object.freeze(Array.from(vec));
}

export const DIMENSIONLESS = defineUnitDim({});

export function isDimensionless(dim) {
  if (!dim) return true;
  for (let i = 0; i < UNIT_AXES.length; i++) {
    if ((dim[i] | 0) !== 0) return false;
  }
  return true;
}

export function dimsEqual(a, b) {
  for (let i = 0; i < UNIT_AXES.length; i++) {
    if ((a[i] | 0) !== (b[i] | 0)) return false;
  }
  return true;
}

function addDims(a, b, sign = 1) {
  const out = new Array(UNIT_AXES.length);
  for (let i = 0; i < UNIT_AXES.length; i++) {
    out[i] = (a[i] | 0) + sign * (b[i] | 0);
  }
  return Object.freeze(out);
}

export function formatUnitDim(dim) {
  if (!dim) return "untyped";
  if (dim.kind === "untyped") return "untyped";
  if (dim.kind === "zero") return "0";
  const vec = dim.kind === "concrete" ? dim.dim : dim;
  if (isDimensionless(vec)) return "1";
  const parts = [];
  for (let i = 0; i < UNIT_AXES.length; i++) {
    const e = vec[i] | 0;
    if (e === 0) continue;
    parts.push(e === 1 ? UNIT_AXES[i] : `${UNIT_AXES[i]}^${e}`);
  }
  return parts.join("*");
}

// ── Shared Safe AST Tokenizer & Parser (zero eval) ───────────────────────────

function tokenize(input) {
  const s = String(input ?? "");
  if (s.length > MAX_EXPR_LENGTH) {
    throw new RangeError(`Expression exceeds MAX_EXPR_LENGTH (${MAX_EXPR_LENGTH})`);
  }
  const tokens = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    const two = s.slice(i, i + 2);
    if (two === "&&" || two === "||" || two === ">=" || two === "<=" || two === "==") {
      tokens.push({ type: "op", value: two });
      i += 2;
      continue;
    }
    if ("+-*/(),><".includes(ch)) {
      tokens.push({ type: "sym", value: ch });
      i++;
      continue;
    }
    if ((ch >= "0" && ch <= "9") || (ch === "." && i + 1 < s.length && s[i + 1] >= "0" && s[i + 1] <= "9")) {
      let j = i;
      while (j < s.length && ((s[j] >= "0" && s[j] <= "9") || s[j] === ".")) j++;
      if (j < s.length && (s[j] === "e" || s[j] === "E")) {
        j++;
        if (j < s.length && (s[j] === "+" || s[j] === "-")) j++;
        while (j < s.length && s[j] >= "0" && s[j] <= "9") j++;
      }
      const raw = s.slice(i, j);
      const val = Number(raw);
      if (!Number.isFinite(val)) throw new SyntaxError(`Invalid number "${raw}"`);
      if (Math.abs(val) > MAX_CONST_ABS) {
        throw new RangeError(`Constant ${val} exceeds |limit|=${MAX_CONST_ABS}`);
      }
      tokens.push({ type: "num", value: val });
      i = j;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i + 1;
      while (j < s.length && /[A-Za-z0-9_]/.test(s[j])) j++;
      tokens.push({ type: "id", value: s.slice(i, j) });
      i = j;
      continue;
    }
    throw new SyntaxError(`Unexpected character "${ch}" at index ${i}`);
  }
  return tokens;
}

const KNOWN_FUNCS = new Set([
  "abs",
  "min",
  "max",
  "clamp",
  "hinge",
  "step",
  "sigmoid",
  "bell",
  "sin",
  "cos",
  "tan",
  "exp",
  "log",
  "sqrt",
  "tanh",
]);

function parseExprAst(exprStr, allowedSet = null) {
  const tokens = tokenize(exprStr);
  let pos = 0;
  let nodes = 0;
  const peek = () => tokens[pos] || null;
  const next = () => tokens[pos++] || null;
  const bump = () => {
    nodes++;
    if (nodes > MAX_AST_NODES) throw new RangeError(`AST exceeds MAX_AST_NODES (${MAX_AST_NODES})`);
  };

  function parseAdd() {
    let left = parseMul();
    while (peek()?.type === "sym" && (peek().value === "+" || peek().value === "-")) {
      const op = next().value;
      const right = parseMul();
      bump();
      left = { kind: "bin", op, left, right };
    }
    return left;
  }

  function parseMul() {
    let left = parseUnary();
    while (peek()?.type === "sym" && (peek().value === "*" || peek().value === "/")) {
      const op = next().value;
      const right = parseUnary();
      bump();
      left = { kind: "bin", op, left, right };
    }
    return left;
  }

  function parseUnary() {
    if (peek()?.type === "sym" && (peek().value === "-" || peek().value === "+")) {
      const op = next().value;
      const child = parseUnary();
      if (op === "+") return child;
      bump();
      return { kind: "neg", child };
    }
    return parsePrimary();
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) throw new SyntaxError("Unexpected end of expression");
    if (tok.type === "num") {
      next();
      bump();
      return { kind: "num", value: tok.value };
    }
    if (tok.type === "sym" && tok.value === "(") {
      next();
      const inner = parseAdd();
      const close = next();
      if (!close || close.type !== "sym" || close.value !== ")") {
        throw new SyntaxError("Missing closing parenthesis");
      }
      return inner;
    }
    if (tok.type === "id") {
      next();
      const name = tok.value;
      if (peek()?.type === "sym" && peek().value === "(") {
        if (!KNOWN_FUNCS.has(name)) throw new SyntaxError(`Unknown function "${name}"`);
        next();
        const args = [];
        if (!(peek()?.type === "sym" && peek().value === ")")) {
          args.push(parseAdd());
          while (peek()?.type === "sym" && peek().value === ",") {
            next();
            args.push(parseAdd());
          }
        }
        const close = next();
        if (!close || close.type !== "sym" || close.value !== ")") {
          throw new SyntaxError(`Missing ')' for ${name}()`);
        }
        bump();
        return { kind: "call", name, args };
      }
      if (name === "PI" || name === "pi") {
        bump();
        return { kind: "num", value: Math.PI };
      }
      if (allowedSet && !allowedSet.has(name)) {
        throw new SyntaxError(`Disallowed identifier "${name}"`);
      }
      bump();
      return { kind: "var", name };
    }
    throw new SyntaxError(`Unexpected token "${tok.value}"`);
  }

  const ast = parseAdd();
  if (pos !== tokens.length) {
    throw new SyntaxError(`Unexpected trailing token "${tokens[pos].value}"`);
  }
  return ast;
}

function parsePredAst(predStr, allowedSet = null) {
  const s = String(predStr ?? "true").trim();
  if (!s || s === "true") return { kind: "bool", value: true };
  if (s === "false") return { kind: "bool", value: false };
  const tokens = tokenize(s);
  let pos = 0;
  const peek = () => tokens[pos] || null;
  const next = () => tokens[pos++] || null;

  function parseOr() {
    let left = parseAnd();
    while (peek()?.type === "op" && peek().value === "||") {
      next();
      left = { kind: "log", op: "||", left, right: parseAnd() };
    }
    return left;
  }

  function parseAnd() {
    let left = parseAtom();
    while (peek()?.type === "op" && peek().value === "&&") {
      next();
      left = { kind: "log", op: "&&", left, right: parseAtom() };
    }
    return left;
  }

  function collectExprTokens() {
    const start = pos;
    let depth = 0;
    while (pos < tokens.length) {
      const t = tokens[pos];
      if (
        depth === 0 &&
        ((t.type === "op" && (t.value === "&&" || t.value === "||" || t.value === ">=" || t.value === "<=" || t.value === "==")) ||
          (t.type === "sym" && (t.value === ">" || t.value === "<" || t.value === ")")))
      ) {
        break;
      }
      if (t.type === "sym" && t.value === "(") depth++;
      else if (t.type === "sym" && t.value === ")") depth--;
      pos++;
    }
    return tokens.slice(start, pos);
  }

  function tokToStr(ts) {
    return ts.map((t) => (t.type === "num" ? String(t.value) : t.value)).join(" ");
  }

  function parseAtom() {
    const tok = peek();
    if (!tok) throw new SyntaxError("Unexpected end of predicate");
    if (tok.type === "id" && (tok.value === "true" || tok.value === "false")) {
      const nx = tokens[pos + 1];
      if (!nx || (nx.type === "op" && (nx.value === "&&" || nx.value === "||")) || (nx.type === "sym" && nx.value === ")")) {
        next();
        return { kind: "bool", value: tok.value === "true" };
      }
    }
    if (tok.type === "sym" && tok.value === "(") {
      const saved = pos;
      let depth = 0;
      let hasLogicalOrCmp = false;
      for (let k = pos; k < tokens.length; k++) {
        const t = tokens[k];
        if (t.type === "sym" && t.value === "(") depth++;
        else if (t.type === "sym" && t.value === ")") {
          depth--;
          if (depth === 0) break;
        } else if (depth === 1 && (t.type === "op" || (t.type === "sym" && (t.value === ">" || t.value === "<")))) {
          hasLogicalOrCmp = true;
        }
      }
      if (hasLogicalOrCmp) {
        pos = saved + 1;
        const inner = parseOr();
        const close = next();
        if (!close || close.type !== "sym" || close.value !== ")") throw new SyntaxError("Missing ')'");
        return inner;
      }
    }
    const lhsTs = collectExprTokens();
    const cmpTok = peek();
    if (
      cmpTok &&
      ((cmpTok.type === "op" && (cmpTok.value === ">=" || cmpTok.value === "<=" || cmpTok.value === "==")) ||
        (cmpTok.type === "sym" && (cmpTok.value === ">" || cmpTok.value === "<")))
    ) {
      const op = next().value;
      const rhsTs = collectExprTokens();
      return {
        kind: "cmp",
        op,
        left: parseExprAst(tokToStr(lhsTs), allowedSet),
        right: parseExprAst(tokToStr(rhsTs), allowedSet),
      };
    }
    throw new SyntaxError(`Expected comparison in predicate near "${tok.value}"`);
  }

  const ast = parseOr();
  if (pos !== tokens.length) throw new SyntaxError(`Unexpected trailing predicate token "${tokens[pos].value}"`);
  return ast;
}

// Dimension lattice elements:
//   - ZERO_DIM: literal 0 (polymorphic additive identity 0_V in + / - / comparisons, dimensionless in *)
//   - UNTYPED_DIM: variable from an untyped custom domain (no unit metadata declared)
//   - concreteDim(vec): concrete Z^7 unit vector (ALL non-zero numbers are concrete DIMENSIONLESS!)
const ZERO_DIM = Object.freeze({ kind: "zero", dim: null });
const UNTYPED_DIM = Object.freeze({ kind: "untyped", dim: null });
const concreteDim = (dim) => Object.freeze({ kind: "concrete", dim });

function unifyAddSub(a, b, opLabel) {
  if (a.kind === "untyped" || b.kind === "untyped") return UNTYPED_DIM;
  if (a.kind === "zero") return b;
  if (b.kind === "zero") return a;
  if (!dimsEqual(a.dim, b.dim)) {
    throw new Error(`dimension_mismatch: cannot apply "${opLabel}" to ${formatUnitDim(a.dim)} and ${formatUnitDim(b.dim)}`);
  }
  return a;
}

function inferAstDim(node, featMap) {
  switch (node.kind) {
    case "num":
      return Math.abs(node.value) === 0 ? ZERO_DIM : concreteDim(DIMENSIONLESS);
    case "var": {
      if (featMap.has(node.name)) return concreteDim(featMap.get(node.name));
      return UNTYPED_DIM;
    }
    case "neg":
      return inferAstDim(node.child, featMap);
    case "bin": {
      const l = inferAstDim(node.left, featMap);
      const r = inferAstDim(node.right, featMap);
      if (node.op === "+" || node.op === "-") return unifyAddSub(l, r, node.op);
      if (node.op === "*") {
        if (l.kind === "untyped" || r.kind === "untyped") return UNTYPED_DIM;
        const ld = l.kind === "zero" ? DIMENSIONLESS : l.dim;
        const rd = r.kind === "zero" ? DIMENSIONLESS : r.dim;
        return concreteDim(addDims(ld, rd, +1));
      }
      if (node.op === "/") {
        if (l.kind === "untyped" || r.kind === "untyped") return UNTYPED_DIM;
        const ld = l.kind === "zero" ? DIMENSIONLESS : l.dim;
        const rd = r.kind === "zero" ? DIMENSIONLESS : r.dim;
        return concreteDim(addDims(ld, rd, -1));
      }
      return UNTYPED_DIM;
    }
    case "call": {
      const argDims = node.args.map((a) => inferAstDim(a, featMap));
      if (node.name === "abs" || node.name === "hinge") {
        if (argDims.length !== 1) throw new SyntaxError(`${node.name}() expects 1 argument`);
        return argDims[0];
      }
      if (node.name === "min" || node.name === "max") {
        if (argDims.length !== 2) throw new SyntaxError(`${node.name}() expects 2 arguments`);
        return unifyAddSub(argDims[0], argDims[1], node.name);
      }
      if (node.name === "clamp") {
        if (argDims.length !== 3) throw new SyntaxError("clamp() expects 3 arguments");
        const d01 = unifyAddSub(argDims[0], argDims[1], "clamp");
        return unifyAddSub(d01, argDims[2], "clamp");
      }
      if (node.name === "step") {
        if (argDims.length !== 1) throw new SyntaxError("step() expects 1 argument");
        return argDims[0].kind === "untyped" ? UNTYPED_DIM : concreteDim(DIMENSIONLESS);
      }
      if (
        node.name === "sigmoid" ||
        node.name === "sin" ||
        node.name === "cos" ||
        node.name === "tan" ||
        node.name === "exp" ||
        node.name === "log" ||
        node.name === "tanh"
      ) {
        if (argDims.length !== 1) throw new SyntaxError(`${node.name}() expects 1 argument`);
        unifyAddSub(argDims[0], concreteDim(DIMENSIONLESS), `${node.name}(arg)`);
        return concreteDim(DIMENSIONLESS);
      }
      if (node.name === "sqrt") {
        if (argDims.length !== 1) throw new SyntaxError("sqrt() expects 1 argument");
        const a0 = argDims[0];
        if (a0.kind === "untyped") return UNTYPED_DIM;
        if (a0.kind === "zero") return ZERO_DIM;
        for (let i = 0; i < UNIT_AXES.length; i++) {
          if ((a0.dim[i] | 0) % 2 !== 0) {
            throw new Error(`dimension_mismatch: sqrt() requires even unit exponents, got ${formatUnitDim(a0.dim)}`);
          }
        }
        return concreteDim(Object.freeze(a0.dim.map((e) => (e / 2) | 0)));
      }
      if (node.name === "bell") {
        if (argDims.length !== 3) throw new SyntaxError("bell() expects 3 arguments");
        unifyAddSub(argDims[0], argDims[1], "bell(x,mu)");
        unifyAddSub(argDims[0], argDims[2], "bell(x,w)");
        return concreteDim(DIMENSIONLESS);
      }
      return UNTYPED_DIM;
    }
    default:
      return UNTYPED_DIM;
  }
}

function checkPredAstDim(node, featMap) {
  if (!node || node.kind === "bool") return;
  if (node.kind === "log") {
    checkPredAstDim(node.left, featMap);
    checkPredAstDim(node.right, featMap);
    return;
  }
  if (node.kind === "cmp") {
    const l = inferAstDim(node.left, featMap);
    const r = inferAstDim(node.right, featMap);
    unifyAddSub(l, r, `predicate ${node.op}`);
  }
}

function buildFeatureDimMap(featureDimsOrDomain) {
  const m = new Map();
  if (!featureDimsOrDomain) return m;
  if (Array.isArray(featureDimsOrDomain.features)) {
    for (const f of featureDimsOrDomain.features) {
      if (f && f.name && f.unit !== undefined && f.unit !== null) {
        m.set(f.name, defineUnitDim(f.unit));
      }
    }
    return m;
  }
  if (featureDimsOrDomain instanceof Map) {
    for (const [k, v] of featureDimsOrDomain.entries()) {
      if (v !== undefined && v !== null) m.set(k, defineUnitDim(v));
    }
    return m;
  }
  if (typeof featureDimsOrDomain === "object") {
    for (const [k, v] of Object.entries(featureDimsOrDomain)) {
      if (v !== undefined && v !== null) m.set(k, defineUnitDim(v));
    }
  }
  return m;
}

export function inferExprDimension(exprStr, featureDims = null) {
  const featMap = buildFeatureDimMap(featureDims);
  const ast = parseExprAst(exprStr, null);
  const res = inferAstDim(ast, featMap);
  const resolvedDim = res.kind === "concrete" ? res.dim : res.kind === "zero" ? DIMENSIONLESS : null;
  return {
    ok: true,
    freeScalar: res.kind !== "concrete",
    dim: resolvedDim,
    label: formatUnitDim(res),
  };
}

export function checkDimensionalConsistency(ruleOrExpr, domainOrFeatureDims = null) {
  const featMap = buildFeatureDimMap(domainOrFeatureDims);
  const exprStr = typeof ruleOrExpr === "string" ? ruleOrExpr : String(ruleOrExpr?.expr ?? "");
  const whenStr = typeof ruleOrExpr === "string" ? "true" : String(ruleOrExpr?.when ?? "true");
  try {
    const eAst = parseExprAst(exprStr, null);
    const dimRes = inferAstDim(eAst, featMap);
    const pAst = parsePredAst(whenStr, null);
    checkPredAstDim(pAst, featMap);
    return {
      ok: true,
      dim: dimRes.kind === "concrete" ? dimRes.dim : dimRes.kind === "zero" ? DIMENSIONLESS : null,
      label: formatUnitDim(dimRes),
      reason: null,
    };
  } catch (err) {
    return {
      ok: false,
      dim: null,
      label: "error",
      reason: err.message,
    };
  }
}

// ── 2. True Equality-Saturation E-Graph (Union-Find + Congruence Closure + DP) ─

function evalConstOp(node, childConsts) {
  if (node.kind === "num") return node.value;
  if (childConsts.some((v) => v === null || !Number.isFinite(v))) return null;
  if (node.kind === "neg") return childConsts[0] === 0 ? 0 : -childConsts[0];
  if (node.kind === "bin") {
    const [a, b] = childConsts;
    if (node.op === "+") return Number((a + b).toFixed(9));
    if (node.op === "-") return Number((a - b).toFixed(9));
    if (node.op === "*") return Number((a * b).toFixed(9));
    if (node.op === "/") return Math.abs(b) > 1e-12 ? Number((a / b).toFixed(9)) : null;
  }
  if (node.kind === "call") {
    const v = childConsts;
    if (node.name === "abs") return Math.abs(v[0]);
    if (node.name === "min") return Math.min(v[0], v[1]);
    if (node.name === "max") return Math.max(v[0], v[1]);
    if (node.name === "hinge") return Math.max(0, v[0]);
    if (node.name === "step") return v[0] > 0 ? 1 : 0;
    if (node.name === "sigmoid") return 1 / (1 + Math.exp(-Math.max(-40, Math.min(40, v[0]))));
    if (node.name === "clamp") {
      const lo = Math.min(v[1], v[2]);
      const hi = Math.max(v[1], v[2]);
      return Math.min(Math.max(v[0], lo), hi);
    }
    if (node.name === "bell") {
      const s = Math.max(1e-3, Math.abs(v[2]));
      const z = (v[0] - v[1]) / s;
      return Math.exp(-0.5 * z * z);
    }
    if (node.name === "sin") return Math.sin(v[0]);
    if (node.name === "cos") return Math.cos(v[0]);
    if (node.name === "tan") return Math.tan(v[0]);
    if (node.name === "exp") return Math.exp(Math.min(40, v[0]));
    if (node.name === "log") return v[0] > 0 ? Math.log(v[0]) : null;
    if (node.name === "sqrt") return v[0] >= 0 ? Math.sqrt(v[0]) : null;
    if (node.name === "tanh") return Math.tanh(v[0]);
  }
  return null;
}

/**
 * Genuine Equality-Saturation E-Graph with Union-Find e-classes, canonical
 * e-node hashconsing, congruence closure (`rebuild()`), constant-lattice
 * folding, bidirectional algebraic saturation, and Bellman-Ford DP extraction.
 */
export class EGraph {
  constructor() {
    this.parents = [];
    this.classes = new Map(); // rootId -> { id, nodes: ENode[], constVal: number|null }
    this.hashcons = new Map(); // canonicalKey -> eclassId
    this.worklist = [];
  }

  find(id) {
    let cur = id;
    while (this.parents[cur] !== cur) {
      this.parents[cur] = this.parents[this.parents[cur]];
      cur = this.parents[cur];
    }
    return cur;
  }

  canonicalizeNode(node) {
    if (node.kind === "num") {
      const v = Math.abs(node.value) < 1e-11 ? 0 : Number(node.value.toFixed(9));
      return { kind: "num", value: Object.is(v, -0) ? 0 : v, children: [] };
    }
    if (node.kind === "var") {
      return { kind: "var", name: node.name, children: [] };
    }
    const children = (node.children ?? []).map((c) => this.find(c));
    if (node.kind === "neg") return { kind: "neg", children };
    if (node.kind === "bin") return { kind: "bin", op: node.op, children };
    if (node.kind === "call") return { kind: "call", name: node.name ?? node.fn, children };
    throw new Error(`Unknown ENode kind "${node.kind}"`);
  }

  add(rawNode) {
    return this.addNode(rawNode);
  }

  nodeKey(cnode) {
    if (cnode.kind === "num") return `num:${fmtNum(cnode.value)}`;
    if (cnode.kind === "var") return `var:${cnode.name}`;
    if (cnode.kind === "neg") return `neg:${cnode.children[0]}`;
    if (cnode.kind === "bin") return `bin:${cnode.op}:${cnode.children[0]}:${cnode.children[1]}`;
    if (cnode.kind === "call") return `call:${cnode.name}:${cnode.children.join(",")}`;
    return "?";
  }

  totalNodeCount() {
    let n = 0;
    for (const c of this.classes.values()) n += c.nodes.length;
    return n;
  }

  addConst(value) {
    return this.addNode({ kind: "num", value, children: [] });
  }

  addNode(rawNode) {
    const node = this.canonicalizeNode(rawNode);
    const key = this.nodeKey(node);
    const existing = this.hashcons.get(key);
    if (existing !== undefined) return this.find(existing);

    const id = this.parents.length;
    this.parents.push(id);
    const constVal = node.kind === "num" ? node.value : null;
    this.classes.set(id, { id, nodes: [node], constVal });
    this.hashcons.set(key, id);

    if (node.kind !== "num" && node.children.length > 0) {
      const cVals = node.children.map((cid) => this.classes.get(this.find(cid))?.constVal ?? null);
      const folded = evalConstOp(node, cVals);
      if (folded !== null && Number.isFinite(folded) && Math.abs(folded) <= MAX_CONST_ABS) {
        const cId = this.addConst(folded);
        this.union(id, cId);
      }
    }
    return this.find(id);
  }

  addAst(ast) {
    if (ast.kind === "num") return this.addConst(ast.value);
    if (ast.kind === "var") return this.addNode({ kind: "var", name: ast.name, children: [] });
    if (ast.kind === "neg") return this.addNode({ kind: "neg", children: [this.addAst(ast.child)] });
    if (ast.kind === "bin") {
      const l = this.addAst(ast.left);
      const r = this.addAst(ast.right);
      return this.addNode({ kind: "bin", op: ast.op, children: [l, r] });
    }
    if (ast.kind === "call") {
      const args = ast.args.map((a) => this.addAst(a));
      return this.addNode({ kind: "call", name: ast.name, children: args });
    }
    throw new Error(`Unsupported AST kind "${ast.kind}"`);
  }

  union(id1, id2) {
    let r1 = this.find(id1);
    let r2 = this.find(id2);
    if (r1 === r2) return r1;
    const c1 = this.classes.get(r1);
    const c2 = this.classes.get(r2);
    // Prefer keeping e-class with known constant or smaller root ID
    if ((c1.constVal === null && c2.constVal !== null) || (c1.constVal === null && c2.constVal === null && r2 < r1)) {
      const tmpR = r1;
      r1 = r2;
      r2 = tmpR;
    }
    const keep = this.classes.get(r1);
    const drop = this.classes.get(r2);
    this.parents[r2] = r1;
    for (const n of drop.nodes) keep.nodes.push(n);
    if (keep.constVal === null && drop.constVal !== null) keep.constVal = drop.constVal;
    this.classes.delete(r2);
    this.worklist.push(r1);
    return r1;
  }

  /**
   * Nelson-Oppen congruence closure + constant-lattice propagation to fixpoint.
   */
  rebuild() {
    let guard = 0;
    while (guard++ < 64) {
      this.worklist.length = 0;
      let mergedAny = false;
      const nextHashcons = new Map();
      const pendingConsts = [];

      for (const [cid, ecls] of Array.from(this.classes.entries())) {
        const root = this.find(cid);
        if (root !== cid) continue;
        const dedup = [];
        const seenKeys = new Set();
        for (const raw of ecls.nodes) {
          const cn = this.canonicalizeNode(raw);
          const key = this.nodeKey(cn);
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            dedup.push(cn);
          }
          if (cn.kind !== "num" && cn.children.length > 0) {
            const cVals = cn.children.map((ch) => this.classes.get(this.find(ch))?.constVal ?? null);
            const folded = evalConstOp(cn, cVals);
            if (folded !== null && Number.isFinite(folded) && Math.abs(folded) <= MAX_CONST_ABS) {
              pendingConsts.push([root, folded]);
            }
          }
          const prev = nextHashcons.get(key);
          if (prev !== undefined && this.find(prev) !== this.find(root)) {
            this.union(prev, root);
            mergedAny = true;
          } else {
            nextHashcons.set(key, this.find(root));
          }
        }
        ecls.nodes = dedup;
      }

      this.hashcons = nextHashcons;
      for (const [targetRoot, val] of pendingConsts) {
        const curRoot = this.find(targetRoot);
        const cId = this.addConst(val);
        if (this.find(cId) !== curRoot) {
          this.union(curRoot, cId);
          mergedAny = true;
        }
      }
      if (!mergedAny && this.worklist.length === 0) break;
    }
  }

  /**
   * Saturate the E-Graph with bidirectional algebraic equivalences.
   */
  saturate({ maxIters = 6, maxNodes = 900 } = {}) {
    const zeroId = this.addConst(0);
    const oneId = this.addConst(1);
    const negOneId = this.addConst(-1);
    const twoId = this.addConst(2);
    this.rebuild();

    let iter = 0;
    for (; iter < maxIters; iter++) {
      if (this.totalNodeCount() >= maxNodes) break;
      const beforeClasses = this.classes.size;
      const beforeNodes = this.totalNodeCount();
      const unions = [];

      const snapshot = Array.from(this.classes.values()).map((c) => ({
        id: c.id,
        constVal: c.constVal,
        nodes: c.nodes.slice(),
      }));

      // Index mul-by-term nodes per class for bidirectional factoring/distributivity
      const classMuls = new Map(); // rootId -> Array<{ left, right }>
      const classAdds = new Map(); // rootId -> Array<{ left, right }>
      const classNegs = new Map(); // rootId -> Array<childId>
      for (const c of snapshot) {
        const muls = [];
        const adds = [];
        const negs = [];
        for (const n of c.nodes) {
          if (n.kind === "bin" && n.op === "*") muls.push({ left: this.find(n.children[0]), right: this.find(n.children[1]) });
          if (n.kind === "bin" && n.op === "+") adds.push({ left: this.find(n.children[0]), right: this.find(n.children[1]) });
          if (n.kind === "neg") negs.push(this.find(n.children[0]));
        }
        if (muls.length) classMuls.set(c.id, muls);
        if (adds.length) classAdds.set(c.id, adds);
        if (negs.length) classNegs.set(c.id, negs);
      }

      for (const c of snapshot) {
        const cid = this.find(c.id);
        for (const n of c.nodes) {
          if (n.kind === "neg") {
            const a = this.find(n.children[0]);
            // -a == (-1) * a
            unions.push([cid, this.addNode({ kind: "bin", op: "*", children: [negOneId, a] })]);
            // -(-a) == a
            const innerNegs = classNegs.get(a);
            if (innerNegs) {
              for (const x of innerNegs) unions.push([cid, x]);
            }
          } else if (n.kind === "bin") {
            const a = this.find(n.children[0]);
            const b = this.find(n.children[1]);
            const aConst = this.classes.get(a)?.constVal ?? null;
            const bConst = this.classes.get(b)?.constVal ?? null;

            if (n.op === "+") {
              // Commutativity: a + b == b + a
              unions.push([cid, this.addNode({ kind: "bin", op: "+", children: [b, a] })]);
              // Identity: a + 0 == a
              if (b === this.find(zeroId) || (bConst !== null && Math.abs(bConst) < 1e-11)) unions.push([cid, a]);
              if (a === this.find(zeroId) || (aConst !== null && Math.abs(aConst) < 1e-11)) unions.push([cid, b]);
              // Self addition: a + a == 2 * a
              if (a === b) unions.push([cid, this.addNode({ kind: "bin", op: "*", children: [twoId, a] })]);
              // Cancellation: a + (-a) == 0
              const bNegs = classNegs.get(b);
              if (bNegs && bNegs.some((x) => this.find(x) === a)) unions.push([cid, zeroId]);

              // Associativity (bounded): (x + y) + b == x + (y + b)
              const aAdds = classAdds.get(a);
              if (aAdds && this.totalNodeCount() < maxNodes) {
                for (let idx = 0; idx < Math.min(2, aAdds.length); idx++) {
                  const { left: x, right: y } = aAdds[idx];
                  const yPlusB = this.addNode({ kind: "bin", op: "+", children: [y, b] });
                  unions.push([cid, this.addNode({ kind: "bin", op: "+", children: [x, yPlusB] })]);
                }
              }

              // Bidirectional Factoring: k1 * x + k2 * x == (k1 + k2) * x, and k * x + k * y == k * (x + y)
              const mulsA = classMuls.get(a) || [];
              const mulsB = classMuls.get(b) || [];
              for (const ma of mulsA) {
                // ma.left * ma.right + b (when ma.right === b -> (ma.left + 1) * b)
                if (ma.right === b) {
                  const coeff = this.addNode({ kind: "bin", op: "+", children: [ma.left, oneId] });
                  unions.push([cid, this.addNode({ kind: "bin", op: "*", children: [coeff, b] })]);
                }
                for (const mb of mulsB) {
                  if (ma.right === mb.right) {
                    const sumK = this.addNode({ kind: "bin", op: "+", children: [ma.left, mb.left] });
                    unions.push([cid, this.addNode({ kind: "bin", op: "*", children: [sumK, ma.right] })]);
                  }
                  if (ma.left === mb.left) {
                    const sumXY = this.addNode({ kind: "bin", op: "+", children: [ma.right, mb.right] });
                    unions.push([cid, this.addNode({ kind: "bin", op: "*", children: [ma.left, sumXY] })]);
                  }
                }
              }
              for (const mb of mulsB) {
                if (mb.right === a) {
                  const coeff = this.addNode({ kind: "bin", op: "+", children: [oneId, mb.left] });
                  unions.push([cid, this.addNode({ kind: "bin", op: "*", children: [coeff, a] })]);
                }
              }
              // Subtraction recovery for clean extraction: a + (-x) == a - x
              if (bNegs) {
                for (const posB of bNegs) {
                  unions.push([cid, this.addNode({ kind: "bin", op: "-", children: [a, posB] })]);
                }
              }
              for (const mb of mulsB) {
                const cLeft = this.classes.get(mb.left)?.constVal ?? null;
                if (cLeft !== null && cLeft < 0) {
                  const posC = this.addConst(-cLeft);
                  const posTerm = Math.abs(-cLeft - 1) < 1e-11
                    ? mb.right
                    : this.addNode({ kind: "bin", op: "*", children: [posC, mb.right] });
                  unions.push([cid, this.addNode({ kind: "bin", op: "-", children: [a, posTerm] })]);
                }
              }
            } else if (n.op === "-") {
              // a - a == 0, a - 0 == a, 0 - b == -b, a - b == a + (-b)
              if (a === b) unions.push([cid, zeroId]);
              if (b === this.find(zeroId) || (bConst !== null && Math.abs(bConst) < 1e-11)) unions.push([cid, a]);
              if (a === this.find(zeroId) || (aConst !== null && Math.abs(aConst) < 1e-11)) {
                unions.push([cid, this.addNode({ kind: "neg", children: [b] })]);
              }
              const negB = this.addNode({ kind: "neg", children: [b] });
              unions.push([cid, this.addNode({ kind: "bin", op: "+", children: [a, negB] })]);
            } else if (n.op === "*") {
              // Commutativity: a * b == b * a
              unions.push([cid, this.addNode({ kind: "bin", op: "*", children: [b, a] })]);
              // Identity & Annihilator: a * 1 == a, a * 0 == 0, (-1) * b == -b
              if (b === this.find(oneId) || (bConst !== null && Math.abs(bConst - 1) < 1e-11)) unions.push([cid, a]);
              if (a === this.find(oneId) || (aConst !== null && Math.abs(aConst - 1) < 1e-11)) unions.push([cid, b]);
              if (b === this.find(zeroId) || a === this.find(zeroId) || (aConst !== null && Math.abs(aConst) < 1e-11) || (bConst !== null && Math.abs(bConst) < 1e-11)) {
                unions.push([cid, zeroId]);
              }
              if (a === this.find(negOneId) || (aConst !== null && Math.abs(aConst + 1) < 1e-11)) {
                unions.push([cid, this.addNode({ kind: "neg", children: [b] })]);
              }
              const bNegsMul = classNegs.get(b);
              if (bNegsMul) {
                for (const posB of bNegsMul) {
                  const prod = this.addNode({ kind: "bin", op: "*", children: [a, posB] });
                  unions.push([cid, this.addNode({ kind: "neg", children: [prod] })]);
                }
              }
              // Associativity: (x * y) * b == x * (y * b)
              const aMuls = classMuls.get(a);
              if (aMuls && this.totalNodeCount() < maxNodes) {
                for (let idx = 0; idx < Math.min(2, aMuls.length); idx++) {
                  const { left: x, right: y } = aMuls[idx];
                  const yMulB = this.addNode({ kind: "bin", op: "*", children: [y, b] });
                  unions.push([cid, this.addNode({ kind: "bin", op: "*", children: [x, yMulB] })]);
                }
              }
              // Bidirectional Distributivity: a * (x + y) == a * x + a * y
              const bAdds = classAdds.get(b);
              if (bAdds && this.totalNodeCount() < maxNodes) {
                for (let idx = 0; idx < Math.min(2, bAdds.length); idx++) {
                  const { left: x, right: y } = bAdds[idx];
                  const ax = this.addNode({ kind: "bin", op: "*", children: [a, x] });
                  const ay = this.addNode({ kind: "bin", op: "*", children: [a, y] });
                  unions.push([cid, this.addNode({ kind: "bin", op: "+", children: [ax, ay] })]);
                }
              }
            } else if (n.op === "/") {
              if (b === this.find(oneId) || (bConst !== null && Math.abs(bConst - 1) < 1e-11)) unions.push([cid, a]);
              const bDefinitelyNonZero = bConst === null || Math.abs(bConst) > 1e-11;
              if ((a === this.find(zeroId) || (aConst !== null && Math.abs(aConst) < 1e-11)) && bDefinitelyNonZero) {
                unions.push([cid, zeroId]);
              }
              if (a === b && bDefinitelyNonZero && aConst === null) {
                unions.push([cid, oneId]);
              }
              // (-x) / b == -(x / b)
              const aNegs = classNegs.get(a);
              if (aNegs) {
                for (const posA of aNegs) {
                  const q = this.addNode({ kind: "bin", op: "/", children: [posA, b] });
                  unions.push([cid, this.addNode({ kind: "neg", children: [q] })]);
                }
              }
            }
          } else if (n.kind === "call") {
            const args = n.children.map((ch) => this.find(ch));
            if (n.name === "abs") {
              const a0 = args[0];
              const negs = classNegs.get(a0);
              if (negs) {
                for (const pos of negs) {
                  unions.push([cid, this.addNode({ kind: "call", name: "abs", children: [pos] })]);
                }
              }
              const cls0 = this.classes.get(a0);
              if (cls0) {
                for (const sub of cls0.nodes) {
                  if (sub.kind === "call" && sub.name === "abs") unions.push([cid, a0]);
                }
              }
            } else if (n.name === "hinge") {
              const a0 = args[0];
              const cls0 = this.classes.get(a0);
              if (cls0) {
                for (const sub of cls0.nodes) {
                  if (sub.kind === "call" && sub.name === "hinge") unions.push([cid, a0]);
                }
              }
            } else if (n.name === "min" || n.name === "max") {
              if (args[0] === args[1]) unions.push([cid, args[0]]);
              unions.push([cid, this.addNode({ kind: "call", name: n.name, children: [args[1], args[0]] })]);
            }
          }
        }
      }

      for (const [u, v] of unions) {
        if (this.totalNodeCount() > maxNodes * 1.35) break;
        this.union(u, v);
      }
      this.rebuild();

      // Linear e-class polynomial collector (unions multi-term additive chains with collected normal form)
      this._collectAdditiveChains();
      this.rebuild();

      if (this.classes.size === beforeClasses && this.totalNodeCount() === beforeNodes) {
        iter++;
        break;
      }
    }
    return {
      iterations: iter,
      eclasses: this.classes.size,
      enodes: this.totalNodeCount(),
    };
  }

  _collectAdditiveChains() {
    // Pick one representative linear decomposition per e-class to unify multi-term sums
    const pickAddNode = (rootId) => {
      const cls = this.classes.get(this.find(rootId));
      if (!cls) return null;
      if (cls.constVal !== null) return { kind: "const", val: cls.constVal };
      for (const n of cls.nodes) {
        if (n.kind === "bin" && (n.op === "+" || n.op === "-")) return { kind: "add", op: n.op, l: this.find(n.children[0]), r: this.find(n.children[1]) };
      }
      for (const n of cls.nodes) {
        if (n.kind === "bin" && n.op === "*") {
          const lc = this.classes.get(this.find(n.children[0]))?.constVal ?? null;
          const rc = this.classes.get(this.find(n.children[1]))?.constVal ?? null;
          if (lc !== null) return { kind: "scale", coeff: lc, base: this.find(n.children[1]) };
          if (rc !== null) return { kind: "scale", coeff: rc, base: this.find(n.children[0]) };
        }
        if (n.kind === "neg") return { kind: "scale", coeff: -1, base: this.find(n.children[0]) };
      }
      return { kind: "atom", id: this.find(rootId) };
    };

    const roots = Array.from(this.classes.keys());
    for (const root of roots) {
      const top = pickAddNode(root);
      if (!top || top.kind !== "add") continue;
      const coeffs = new Map();
      let cSum = 0;
      let leaves = 0;
      const visit = (cid, sign, depth) => {
        if (depth > 8) {
          const r = this.find(cid);
          coeffs.set(r, (coeffs.get(r) || 0) + sign);
          leaves++;
          return;
        }
        const rep = pickAddNode(cid);
        if (!rep) return;
        if (rep.kind === "const") {
          cSum += sign * rep.val;
          leaves++;
        } else if (rep.kind === "add") {
          visit(rep.l, sign, depth + 1);
          visit(rep.r, rep.op === "+" ? sign : -sign, depth + 1);
        } else if (rep.kind === "scale") {
          const b = this.find(rep.base);
          coeffs.set(b, (coeffs.get(b) || 0) + sign * rep.coeff);
          leaves++;
        } else {
          coeffs.set(rep.id, (coeffs.get(rep.id) || 0) + sign);
          leaves++;
        }
      };
      visit(root, 1, 0);
      if (leaves < 2) continue;

      const terms = [];
      const sortedEntries = Array.from(coeffs.entries()).sort((a, b) => a[0] - b[0]);
      for (const [baseId, rawC] of sortedEntries) {
        const c = Math.abs(rawC) < 1e-10 ? 0 : Number(rawC.toFixed(9));
        if (c === 0) continue;
        terms.push({ baseId, coeff: c });
      }
      const c0 = Math.abs(cSum) < 1e-10 ? 0 : Number(cSum.toFixed(9));
      if (terms.length === 0) {
        this.union(root, this.addConst(c0));
        continue;
      }
      let accId = null;
      for (const t of terms) {
        let termId;
        if (Math.abs(t.coeff - 1) < 1e-10) termId = t.baseId;
        else if (Math.abs(t.coeff + 1) < 1e-10) termId = this.addNode({ kind: "neg", children: [t.baseId] });
        else {
          const kId = this.addConst(t.coeff);
          termId = this.addNode({ kind: "bin", op: "*", children: [kId, t.baseId] });
        }
        accId = accId === null ? termId : this.addNode({ kind: "bin", op: "+", children: [accId, termId] });
      }
      if (c0 !== 0) {
        const cId = this.addConst(Math.abs(c0));
        accId = this.addNode({ kind: "bin", op: c0 > 0 ? "+" : "-", children: [accId, cId] });
      }
      if (accId !== null) this.union(root, accId);
    }
  }

  /**
   * Bottom-up Bellman-Ford dynamic programming minimum-MDL AST extraction.
   */
  extractBest(rootId) {
    this.rebuild();
    const best = new Map(); // rootClassId -> { cost, ast, text, key }

    const nodeMdlCost = (n, childInfos) => {
      if (n.kind === "num") {
        if (Math.abs(n.value) < 1e-12) return 0.5;
        return n.value < 0 ? 1.15 : 1.0;
      }
      if (n.kind === "var") return 1.0;
      if (n.kind === "neg") return 0.75 + childInfos[0].cost;
      if (n.kind === "bin") {
        let opPenalty = n.op === "-" ? 1.02 : 1.0;
        if (n.op === "*" && childInfos[1].ast.kind === "num" && childInfos[0].ast.kind !== "num") {
          opPenalty += 1e-4;
        }
        return opPenalty + childInfos[0].cost + childInfos[1].cost;
      }
      if (n.kind === "call") {
        return 1.5 + childInfos.reduce((s, c) => s + c.cost, 0);
      }
      return 1e9;
    };

    const buildAst = (n, childInfos) => {
      if (n.kind === "num") return { kind: "num", value: n.value };
      if (n.kind === "var") return { kind: "var", name: n.name };
      if (n.kind === "neg") return { kind: "neg", child: childInfos[0].ast };
      if (n.kind === "bin") return { kind: "bin", op: n.op, left: childInfos[0].ast, right: childInfos[1].ast };
      if (n.kind === "call") return { kind: "call", name: n.name, args: childInfos.map((c) => c.ast) };
      return { kind: "num", value: 0 };
    };

    let changed = true;
    let pass = 0;
    while (changed && pass++ < 64) {
      changed = false;
      for (const [cid, ecls] of this.classes.entries()) {
        const r = this.find(cid);
        if (r !== cid) continue;
        let curBest = best.get(r) || null;
        for (const n of ecls.nodes) {
          const childInfos = [];
          let ready = true;
          for (const ch of n.children) {
            const info = best.get(this.find(ch));
            if (!info) {
              ready = false;
              break;
            }
            childInfos.push(info);
          }
          if (!ready) continue;
          const cost = Number(nodeMdlCost(n, childInfos).toFixed(6));
          const ast = buildAst(n, childInfos);
          const text = printAst(ast, 0);
          const key = astKey(ast);
          const better =
            !curBest ||
            cost < curBest.cost - 1e-9 ||
            (Math.abs(cost - curBest.cost) <= 1e-9 && text < curBest.text);
          if (better) {
            curBest = { cost, ast, text, key };
            changed = true;
          }
        }
        if (curBest) best.set(r, curBest);
      }
    }

    const ans = best.get(this.find(rootId));
    if (!ans) {
      return { cost: 0.5, ast: { kind: "num", value: 0 }, text: "0", key: "#0" };
    }
    return ans;
  }
}

function astKey(n) {
  if (n.kind === "num") return `#${fmtNum(n.value)}`;
  if (n.kind === "var") return `$${n.name}`;
  if (n.kind === "neg") return `(-${astKey(n.child)})`;
  if (n.kind === "call") return `${n.name}(${n.args.map(astKey).join(",")})`;
  if (n.kind === "bin") return `(${n.op} ${astKey(n.left)} ${astKey(n.right)})`;
  return "?";
}

function astComplexity(n) {
  if (n.kind === "num") return Math.abs(n.value) < 1e-12 ? 0.5 : 1.0;
  if (n.kind === "var") return 1.0;
  if (n.kind === "neg") return 0.75 + astComplexity(n.child);
  if (n.kind === "call") return 1.5 + n.args.reduce((s, a) => s + astComplexity(a), 0);
  if (n.kind === "bin") return 1.0 + astComplexity(n.left) + astComplexity(n.right);
  return 1.0;
}

function printAst(node, parentPrec = 0) {
  if (node.kind === "num") {
    const s = fmtNum(node.value);
    return node.value < 0 && parentPrec >= 3 ? `(${s})` : s;
  }
  if (node.kind === "var") return node.name;
  if (node.kind === "neg") {
    const inner = printAst(node.child, 3);
    const s = `-${inner}`;
    return parentPrec > 3 ? `(${s})` : s;
  }
  if (node.kind === "call") return `${node.name}(${node.args.map((a) => printAst(a, 0)).join(", ")})`;
  if (node.kind === "bin") {
    const prec = node.op === "+" || node.op === "-" ? 1 : 2;
    const ls = printAst(node.left, prec);
    const rs = printAst(node.right, node.op === "-" || node.op === "/" ? prec + 1 : prec);
    const s = `${ls} ${node.op} ${rs}`;
    return parentPrec > prec ? `(${s})` : s;
  }
  return "0";
}

function saturateViaEGraph(ast, opts = {}) {
  const eg = new EGraph();
  const root = eg.addAst(ast);
  const stats = eg.saturate(opts);
  const best = eg.extractBest(root);
  return { best, stats, egraph: eg, root };
}

function printPredAst(node) {
  if (node.kind === "bool") return node.value ? "true" : "false";
  if (node.kind === "cmp") {
    const l = saturateViaEGraph(node.left).best.text;
    const r = saturateViaEGraph(node.right).best.text;
    return `${l} ${node.op} ${r}`;
  }
  if (node.kind === "log") {
    const parts = [];
    const collect = (x) => {
      if (x.kind === "log" && x.op === node.op) {
        collect(x.left);
        collect(x.right);
      } else {
        parts.push(printPredAst(x));
      }
    };
    collect(node);
    const unique = Array.from(new Set(parts)).sort();
    return unique.join(` ${node.op} `);
  }
  return "true";
}

export function canonicalizeLawExpr(exprStr, allowedVars = null) {
  const allowed = allowedVars ? new Set(allowedVars) : null;
  const ast = parseExprAst(exprStr, allowed);
  const { best, stats } = saturateViaEGraph(ast);
  return {
    expr: best.text,
    canonicalKey: best.key,
    complexity: Number(astComplexity(best.ast).toFixed(4)),
    ast: best.ast,
    egraphStats: stats,
  };
}

export function canonicalizePredicateExpr(predStr, allowedVars = null) {
  const allowed = allowedVars ? new Set(allowedVars) : null;
  const ast = parsePredAst(predStr, allowed);
  const text = printPredAst(ast);
  return {
    when: text,
    ast,
  };
}

function makeXoshiro(seed = 108) {
  let s0 = (seed >>> 0) ^ 0x9e3779b9;
  let s1 = Math.imul(s0 ^ 0x85ebca6b, 0xc2b2ae35) >>> 0;
  let s2 = Math.imul(s1 ^ 0x27d4eb2f, 0x165667b1) >>> 0;
  let s3 = Math.imul(s2 ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  return () => {
    const t = (s1 << 9) >>> 0;
    let r = Math.imul(s1, 5) >>> 0;
    r = ((r << 7) | (r >>> 25)) >>> 0;
    r = Math.imul(r, 9) >>> 0;
    s2 ^= s0;
    s3 ^= s1;
    s1 ^= s2;
    s0 ^= s3;
    s2 ^= t;
    s3 = ((s3 << 11) | (s3 >>> 21)) >>> 0;
    return (r >>> 0) / 4294967296;
  };
}

/**
 * Canonicalize every rule in a `LawBook` via `EGraph` equality saturation,
 * drop neutral no-ops, merge additive rules sharing `(generator, canonicalWhen)`
 * when dimensionally compatible, and verify equivalence.
 */
export function simplifyLawBook(domain, lawBook, { seed = 108 } = {}) {
  const allowed = domain.featureNames;
  const rules = Array.isArray(lawBook?.rules) ? lawBook.rules : [];
  const docProto = lawBook.toJSON
    ? lawBook.toJSON()
    : { schema: "genesis.lawbook.v1", domain: domain.name, metadata: {}, rules: [] };
  const beforeComplexity = rules.reduce((s, r) => s + canonicalizeLawExpr(r.expr, allowed).complexity, 0);

  const grouped = new Map();
  let droppedRules = 0;
  let mergedRules = 0;

  for (const r of rules) {
    const gen = domain.generators[r.generator];
    if (!gen) continue;
    const cPred = canonicalizePredicateExpr(r.when, allowed);
    const cExpr = canonicalizeLawExpr(r.expr, allowed);
    if (cPred.when === "false" || (cExpr.ast.kind === "num" && Math.abs(cExpr.ast.value - gen.neutral) < 1e-9)) {
      droppedRules++;
      continue;
    }
    const dimInfo = checkDimensionalConsistency({ when: cPred.when, expr: cExpr.expr }, domain);
    const unitBucket = dimInfo.ok ? dimInfo.label : `raw_${grouped.size}`;
    const key = `${r.generator}|${cPred.when}|${unitBucket}`;
    if (!grouped.has(key)) {
      grouped.set(key, {
        id: r.id,
        generator: r.generator,
        when: cPred.when,
        exprs: [cExpr.expr],
        hypothesis: r.hypothesis || "",
        source: r.source || "simplified",
        evidence: r.evidence || {},
      });
    } else {
      const g = grouped.get(key);
      g.exprs.push(cExpr.expr);
      mergedRules++;
    }
  }

  const outRules = [];
  for (const g of grouped.values()) {
    const combinedRaw = g.exprs.length === 1 ? g.exprs[0] : g.exprs.map((e) => `(${e})`).join(" + ");
    const simplified = canonicalizeLawExpr(combinedRaw, allowed);
    const gen = domain.generators[g.generator];
    if (simplified.ast.kind === "num" && Math.abs(simplified.ast.value - gen.neutral) < 1e-9) {
      droppedRules++;
      continue;
    }
    outRules.push({
      id: g.id,
      generator: g.generator,
      when: g.when,
      expr: simplified.expr,
      hypothesis: g.hypothesis,
      source: g.exprs.length > 1 ? `${g.source}+merged` : g.source,
      evidence: g.evidence,
    });
  }

  const afterComplexity = outRules.reduce((s, r) => s + canonicalizeLawExpr(r.expr, allowed).complexity, 0);

  const rng = makeXoshiro(seed);
  const featNames = Array.from(allowed);
  let maxEquivalenceError = 0.0;
  for (let s = 0; s < 32; s++) {
    const ctx = {};
    for (const f of featNames) ctx[f] = (rng() * 2 - 1) * 1.5;
    for (const genName of Object.keys(domain.generators)) {
      const origSum = rules
        .filter((r) => r.generator === genName && parsePredicateExpr(r.when, allowed).test(ctx))
        .reduce((acc, r) => acc + parseLawExpr(r.expr, allowed).eval(ctx, -1e6, 1e6), 0);
      const simpSum = outRules
        .filter((r) => r.generator === genName && parsePredicateExpr(r.when, allowed).test(ctx))
        .reduce((acc, r) => acc + parseLawExpr(r.expr, allowed).eval(ctx, -1e6, 1e6), 0);
      maxEquivalenceError = Math.max(maxEquivalenceError, Math.abs(origSum - simpSum));
    }
  }

  const simplifiedDoc = {
    ...docProto,
    rules: outRules,
    metadata: {
      ...(docProto.metadata || {}),
      simplified: true,
      beforeComplexity: round5(beforeComplexity),
      afterComplexity: round5(afterComplexity),
      mergedRules,
      droppedRules,
    },
  };
  const nextBook = lawBook.constructor.fromJSON ? lawBook.constructor.fromJSON(simplifiedDoc) : simplifiedDoc;

  return {
    lawBook: nextBook,
    beforeComplexity: round5(beforeComplexity),
    afterComplexity: round5(afterComplexity),
    mergedRules,
    droppedRules,
    maxEquivalenceError: Number(maxEquivalenceError.toExponential(3)),
  };
}

// ── 3. Certified Interval-Dual Branch-and-Bound Axiom Prover ─────────────────

function ivAdd(aLo, aHi, bLo, bHi) {
  return [aLo + bLo, aHi + bHi];
}

function ivSub(aLo, aHi, bLo, bHi) {
  return [aLo - bHi, aHi - bLo];
}

function extMul(p, q) {
  return p === 0 || q === 0 ? 0 : p * q;
}

function ivMul(aLo, aHi, bLo, bHi) {
  const p1 = extMul(aLo, bLo);
  const p2 = extMul(aLo, bHi);
  const p3 = extMul(aHi, bLo);
  const p4 = extMul(aHi, bHi);
  return [Math.min(p1, p2, p3, p4), Math.max(p1, p2, p3, p4)];
}

function ivSqr(aLo, aHi) {
  if (aLo <= 0 && aHi >= 0) return [0, Math.max(aLo * aLo, aHi * aHi)];
  const s1 = aLo * aLo;
  const s2 = aHi * aHi;
  return [Math.min(s1, s2), Math.max(s1, s2)];
}

function ivSin(aLo, aHi) {
  if (!Number.isFinite(aLo) || !Number.isFinite(aHi)) return [-1, 1];
  const twoPi = 2 * Math.PI;
  if (aHi - aLo >= twoPi) return [-1, 1];
  let lo = Math.min(Math.sin(aLo), Math.sin(aHi));
  let hi = Math.max(Math.sin(aLo), Math.sin(aHi));
  if (Math.ceil((aLo - Math.PI / 2) / twoPi) <= Math.floor((aHi - Math.PI / 2) / twoPi)) {
    hi = 1;
  }
  if (Math.ceil((aLo + Math.PI / 2) / twoPi) <= Math.floor((aHi + Math.PI / 2) / twoPi)) {
    lo = -1;
  }
  return [lo, hi];
}

function ivCos(aLo, aHi) {
  return ivSin(aLo + Math.PI / 2, aHi + Math.PI / 2);
}

function evalAstPoint(node, varName, x, ctx) {
  if (node.kind === "num") return node.value;
  if (node.kind === "var") return node.name === varName ? x : Number(ctx[node.name] ?? 0);
  if (node.kind === "neg") return -evalAstPoint(node.child, varName, x, ctx);
  if (node.kind === "bin") {
    const l = evalAstPoint(node.left, varName, x, ctx);
    const r = evalAstPoint(node.right, varName, x, ctx);
    if (node.op === "+") return l + r;
    if (node.op === "-") return l - r;
    if (node.op === "*") return l * r;
    if (node.op === "/") return Math.abs(r) <= 1e-15 ? NaN : l / r;
  }
  if (node.kind === "call") {
    const a = node.args.map((arg) => evalAstPoint(arg, varName, x, ctx));
    switch (node.name) {
      case "abs": return Math.abs(a[0]);
      case "hinge": return Math.max(0, a[0]);
      case "min": return Math.min(a[0], a[1]);
      case "max": return Math.max(a[0], a[1]);
      case "clamp": {
        const lo = Math.min(a[1], a[2]);
        const hi = Math.max(a[1], a[2]);
        return Math.min(Math.max(a[0], lo), hi);
      }
      case "step": return a[0] > 0 ? 1 : 0;
      case "sigmoid": return 1 / (1 + Math.exp(-Math.max(-40, Math.min(40, a[0]))));
      case "bell": {
        const w = Math.max(1e-3, Math.abs(a[2]));
        const z = (a[0] - a[1]) / w;
        return Math.exp(-0.5 * z * z);
      }
      case "sin": return Math.sin(a[0]);
      case "cos": return Math.cos(a[0]);
      case "tan": return Math.tan(a[0]);
      case "exp": return Math.exp(a[0]);
      case "log": return a[0] > 0 ? Math.log(a[0]) : NaN;
      case "sqrt": return a[0] >= 0 ? Math.sqrt(a[0]) : NaN;
      case "tanh": return Math.tanh(a[0]);
    }
  }
  return NaN;
}

function ivConstDual(c) {
  return { vLo: c, vHi: c, dLo: 0, dHi: 0, total: Number.isFinite(c), hasJump: false };
}

function ivSubDual(l, r) {
  if (!l.total || !r.total) {
    return { vLo: NaN, vHi: NaN, dLo: NaN, dHi: NaN, total: false, hasJump: l.hasJump || r.hasJump };
  }
  const [vLo, vHi] = ivSub(l.vLo, l.vHi, r.vLo, r.vHi);
  const [dLo, dHi] = ivSub(l.dLo, l.dHi, r.dLo, r.dHi);
  return { vLo, vHi, dLo, dHi, total: Number.isFinite(vLo) && Number.isFinite(vHi), hasJump: l.hasJump || r.hasJump };
}

function ivDivDual(l, r) {
  const hasJump = l.hasJump || r.hasJump;
  if (!l.total || !r.total || (r.vLo <= 1e-15 && r.vHi >= -1e-15)) {
    return { vLo: NaN, vHi: NaN, dLo: NaN, dHi: NaN, total: false, hasJump };
  }
  const invLo = 1 / r.vHi;
  const invHi = 1 / r.vLo;
  const [vLo, vHi] = ivMul(l.vLo, l.vHi, invLo, invHi);
  const [t1Lo, t1Hi] = ivMul(l.dLo, l.dHi, r.vLo, r.vHi);
  const [t2Lo, t2Hi] = ivMul(l.vLo, l.vHi, r.dLo, r.dHi);
  const [numLo, numHi] = ivSub(t1Lo, t1Hi, t2Lo, t2Hi);
  const [denLo, denHi] = ivSqr(r.vLo, r.vHi);
  const [dLo, dHi] = ivMul(numLo, numHi, 1 / denHi, 1 / denLo);
  return { vLo, vHi, dLo, dHi, total: Number.isFinite(vLo) && Number.isFinite(vHi), hasJump };
}

function ivAbsDual(u) {
  if (!u.total) return u;
  let vLo;
  let vHi;
  let sLo;
  let sHi;
  if (u.vLo >= 0) {
    vLo = u.vLo;
    vHi = u.vHi;
    sLo = u.vHi === 0 ? -1 : 1;
    sHi = 1;
  } else if (u.vHi <= 0) {
    vLo = -u.vHi;
    vHi = -u.vLo;
    sLo = -1;
    sHi = u.vLo === 0 ? 1 : -1;
  } else {
    vLo = 0;
    vHi = Math.max(-u.vLo, u.vHi);
    sLo = -1;
    sHi = 1;
  }
  const [dLo, dHi] = ivMul(sLo, sHi, u.dLo, u.dHi);
  return { vLo, vHi, dLo, dHi, total: true, hasJump: u.hasJump };
}

function ivMinDual(a, b) {
  const hasJump = a.hasJump || b.hasJump;
  if (!a.total || !b.total) {
    return { vLo: NaN, vHi: NaN, dLo: NaN, dHi: NaN, total: false, hasJump };
  }
  const vLo = Math.min(a.vLo, b.vLo);
  const vHi = Math.min(a.vHi, b.vHi);
  if (a.vHi < b.vLo) return { vLo, vHi, dLo: a.dLo, dHi: a.dHi, total: true, hasJump };
  if (b.vHi < a.vLo) return { vLo, vHi, dLo: b.dLo, dHi: b.dHi, total: true, hasJump };
  return { vLo, vHi, dLo: Math.min(a.dLo, b.dLo), dHi: Math.max(a.dHi, b.dHi), total: true, hasJump };
}

function ivMaxDual(a, b) {
  const hasJump = a.hasJump || b.hasJump;
  if (!a.total || !b.total) {
    return { vLo: NaN, vHi: NaN, dLo: NaN, dHi: NaN, total: false, hasJump };
  }
  const vLo = Math.max(a.vLo, b.vLo);
  const vHi = Math.max(a.vHi, b.vHi);
  if (a.vLo > b.vHi) return { vLo, vHi, dLo: a.dLo, dHi: a.dHi, total: true, hasJump };
  if (b.vLo > a.vHi) return { vLo, vHi, dLo: b.dLo, dHi: b.dHi, total: true, hasJump };
  return { vLo, vHi, dLo: Math.min(a.dLo, b.dLo), dHi: Math.max(a.dHi, b.dHi), total: true, hasJump };
}

/**
 * Interval + Clarke Subdifferential Forward-Mode Dual Evaluator over `[xLo, xHi]`.
 * Guarantees `v in [vLo, vHi]` and generalized derivative `f'(x) in [dLo, dHi]`
 * for EVERY `x in [xLo, xHi]`, propagating partial derivatives across ALL argument slots.
 */
function evalIntervalDual(node, varName, xLo, xHi, ctx) {
  if (node.kind === "num") {
    return ivConstDual(node.value);
  }
  if (node.kind === "var") {
    if (node.name === varName) {
      return { vLo: xLo, vHi: xHi, dLo: 1, dHi: 1, total: true, hasJump: false };
    }
    return ivConstDual(Number(ctx[node.name] ?? 0));
  }
  if (node.kind === "neg") {
    const c = evalIntervalDual(node.child, varName, xLo, xHi, ctx);
    return { vLo: -c.vHi, vHi: -c.vLo, dLo: -c.dHi, dHi: -c.dLo, total: c.total, hasJump: c.hasJump };
  }
  if (node.kind === "bin") {
    const l = evalIntervalDual(node.left, varName, xLo, xHi, ctx);
    const r = evalIntervalDual(node.right, varName, xLo, xHi, ctx);
    if (!l.total || !r.total) {
      return { vLo: NaN, vHi: NaN, dLo: NaN, dHi: NaN, total: false, hasJump: l.hasJump || r.hasJump };
    }
    const hasJump = l.hasJump || r.hasJump;
    if (node.op === "+") {
      const [vLo, vHi] = ivAdd(l.vLo, l.vHi, r.vLo, r.vHi);
      const [dLo, dHi] = ivAdd(l.dLo, l.dHi, r.dLo, r.dHi);
      return { vLo, vHi, dLo, dHi, total: Number.isFinite(vLo) && Number.isFinite(vHi), hasJump };
    }
    if (node.op === "-") {
      return ivSubDual(l, r);
    }
    if (node.op === "*") {
      const [vLo, vHi] = ivMul(l.vLo, l.vHi, r.vLo, r.vHi);
      const [t1Lo, t1Hi] = ivMul(l.dLo, l.dHi, r.vLo, r.vHi);
      const [t2Lo, t2Hi] = ivMul(l.vLo, l.vHi, r.dLo, r.dHi);
      const [dLo, dHi] = ivAdd(t1Lo, t1Hi, t2Lo, t2Hi);
      return { vLo, vHi, dLo, dHi, total: Number.isFinite(vLo) && Number.isFinite(vHi), hasJump };
    }
    if (node.op === "/") {
      return ivDivDual(l, r);
    }
  }
  if (node.kind === "call") {
    const args = node.args.map((a) => evalIntervalDual(a, varName, xLo, xHi, ctx));
    if (args.some((a) => !a.total)) {
      return { vLo: NaN, vHi: NaN, dLo: NaN, dHi: NaN, total: false, hasJump: args.some((a) => a.hasJump) };
    }
    const hasJump = args.some((a) => a.hasJump);
    const u = args[0];
    if (node.name === "abs") {
      return ivAbsDual(u);
    }
    if (node.name === "hinge") {
      return ivMaxDual(ivConstDual(0), u);
    }
    if (node.name === "min") {
      return ivMinDual(u, args[1]);
    }
    if (node.name === "max") {
      return ivMaxDual(u, args[1]);
    }
    if (node.name === "clamp") {
      // Exact Clarke subdifferential across all 3 arguments (x, lo, hi):
      // clamp(x, a, b) === min(max(x, min(a, b)), max(a, b))
      const lo = ivMinDual(args[1], args[2]);
      const hi = ivMaxDual(args[1], args[2]);
      return ivMinDual(ivMaxDual(u, lo), hi);
    }
    if (node.name === "step") {
      if (u.vLo > 0) return { vLo: 1, vHi: 1, dLo: 0, dHi: 0, total: true, hasJump };
      if (u.vHi <= 0) return { vLo: 0, vHi: 0, dLo: 0, dHi: 0, total: true, hasJump };
      // Stieltjes jump direction delta(u) * u'(x) across u = 0+:
      const dLo = !u.hasJump && u.dLo >= 0 ? 0 : -Infinity;
      const dHi = !u.hasJump && u.dHi <= 0 ? 0 : Infinity;
      return { vLo: 0, vHi: 1, dLo, dHi, total: true, hasJump: true };
    }
    if (node.name === "sigmoid") {
      const uc = ivMinDual(ivMaxDual(u, ivConstDual(-40)), ivConstDual(40));
      const sLo = 1 / (1 + Math.exp(-uc.vLo));
      const sHi = 1 / (1 + Math.exp(-uc.vHi));
      const g1 = sLo * (1 - sLo);
      const g2 = sHi * (1 - sHi);
      const gLo = Math.min(g1, g2);
      const gHi = uc.vLo <= 0 && uc.vHi >= 0 ? 0.25 : Math.max(g1, g2);
      const [dLo, dHi] = ivMul(gLo, gHi, uc.dLo, uc.dHi);
      return { vLo: sLo, vHi: sHi, dLo, dHi, total: true, hasJump: uc.hasJump };
    }
    if (node.name === "sin") {
      const [vLo, vHi] = ivSin(u.vLo, u.vHi);
      const [cLo, cHi] = ivCos(u.vLo, u.vHi);
      const [dLo, dHi] = ivMul(cLo, cHi, u.dLo, u.dHi);
      return { vLo, vHi, dLo, dHi, total: true, hasJump };
    }
    if (node.name === "cos") {
      const [vLo, vHi] = ivCos(u.vLo, u.vHi);
      const [sLo, sHi] = ivSin(u.vLo, u.vHi);
      const [dLo, dHi] = ivMul(-sHi, -sLo, u.dLo, u.dHi);
      return { vLo, vHi, dLo, dHi, total: true, hasJump };
    }
    if (node.name === "tan") {
      const [cLo, cHi] = ivCos(u.vLo, u.vHi);
      if (cLo <= 1e-12 && cHi >= -1e-12) return { vLo: NaN, vHi: NaN, dLo: NaN, dHi: NaN, total: false, hasJump };
      const vLo = Math.tan(u.vLo);
      const vHi = Math.tan(u.vHi);
      const [c2Lo, c2Hi] = ivSqr(cLo, cHi);
      const [dLo, dHi] = ivMul(1 / c2Hi, 1 / c2Lo, u.dLo, u.dHi);
      return { vLo: Math.min(vLo, vHi), vHi: Math.max(vLo, vHi), dLo, dHi, total: true, hasJump };
    }
    if (node.name === "exp") {
      if (u.vHi > 650) return { vLo: NaN, vHi: NaN, dLo: NaN, dHi: NaN, total: false, hasJump };
      const vLo = Math.exp(u.vLo);
      const vHi = Math.exp(u.vHi);
      const [dLo, dHi] = ivMul(vLo, vHi, u.dLo, u.dHi);
      return { vLo, vHi, dLo, dHi, total: true, hasJump };
    }
    if (node.name === "log") {
      if (u.vLo <= 0) return { vLo: NaN, vHi: NaN, dLo: NaN, dHi: NaN, total: false, hasJump };
      const vLo = Math.log(u.vLo);
      const vHi = Math.log(u.vHi);
      const [dLo, dHi] = ivMul(1 / u.vHi, 1 / u.vLo, u.dLo, u.dHi);
      return { vLo, vHi, dLo, dHi, total: true, hasJump };
    }
    if (node.name === "sqrt") {
      if (u.vLo < 0) return { vLo: NaN, vHi: NaN, dLo: NaN, dHi: NaN, total: false, hasJump };
      const vLo = Math.sqrt(u.vLo);
      const vHi = Math.sqrt(u.vHi);
      if (vLo === 0) return { vLo, vHi, dLo: u.dLo >= 0 ? 0 : -Infinity, dHi: u.dHi <= 0 ? 0 : Infinity, total: true, hasJump };
      const [dLo, dHi] = ivMul(1 / (2 * vHi), 1 / (2 * vLo), u.dLo, u.dHi);
      return { vLo, vHi, dLo, dHi, total: true, hasJump };
    }
    if (node.name === "tanh") {
      const vLo = Math.tanh(u.vLo);
      const vHi = Math.tanh(u.vHi);
      const [t2Lo, t2Hi] = ivSqr(vLo, vHi);
      const [dLo, dHi] = ivMul(Math.max(0, 1 - t2Hi), 1 - t2Lo, u.dLo, u.dHi);
      return { vLo, vHi, dLo, dHi, total: true, hasJump };
    }
    if (node.name === "bell") {
      // Exact multivariable chain rule across (u, mu, w):
      // s = max(1e-3, |w|), z = (u - mu) / s, f = exp(-0.5 * z^2)
      const s = ivMaxDual(ivConstDual(1e-3), ivAbsDual(args[2]));
      const diff = ivSubDual(u, args[1]);
      const z = ivDivDual(diff, s);
      if (!z.total) return z;
      const [z2Lo, z2Hi] = ivSqr(z.vLo, z.vHi);
      const vLo = Math.exp(-0.5 * z2Hi);
      const vHi = Math.exp(-0.5 * z2Lo);
      // Exact image of psi'(z) = -z * exp(-0.5 * z^2) on [z.vLo, z.vHi] (extrema strictly at z = +-1)
      const psiPrime = (zv) => -zv * Math.exp(-0.5 * zv * zv);
      const cands = [psiPrime(z.vLo), psiPrime(z.vHi)];
      if (z.vLo <= -1.0 && z.vHi >= -1.0) cands.push(psiPrime(-1.0));
      if (z.vLo <= 1.0 && z.vHi >= 1.0) cands.push(psiPrime(1.0));
      const gLo = Math.min(...cands);
      const gHi = Math.max(...cands);
      const [dLo, dHi] = ivMul(gLo, gHi, z.dLo, z.dHi);
      return { vLo, vHi, dLo, dHi, total: Number.isFinite(vLo) && Number.isFinite(vHi), hasJump: hasJump || z.hasJump };
    }
  }
  return { vLo: NaN, vHi: NaN, dLo: NaN, dHi: NaN, total: false, hasJump: false };
}

function substituteVarAst(node, varName, replacementAst) {
  if (node.kind === "num") return node;
  if (node.kind === "var") return node.name === varName ? replacementAst : node;
  if (node.kind === "neg") return { kind: "neg", child: substituteVarAst(node.child, varName, replacementAst) };
  if (node.kind === "bin") {
    return {
      kind: "bin",
      op: node.op,
      left: substituteVarAst(node.left, varName, replacementAst),
      right: substituteVarAst(node.right, varName, replacementAst),
    };
  }
  if (node.kind === "call") {
    return {
      kind: "call",
      name: node.name,
      args: node.args.map((a) => substituteVarAst(a, varName, replacementAst)),
    };
  }
  return node;
}

function egraphEquivalent(astA, astB) {
  const eg = new EGraph();
  const rA = eg.addAst(astA);
  const rB = eg.addAst(astB);
  eg.saturate({ maxIters: 6, maxNodes: 900 });
  if (eg.find(rA) === eg.find(rB)) return true;
  return eg.extractBest(rA).key === eg.extractBest(rB).key;
}

/**
 * Safely lift a pure single-expression JS arrow/function `(x) => <expr>` into our
 * symbolic AST so `proveOperatorAxioms({ fn })` runs true Interval-Dual proof.
 * Rejects any closure with statements, loops, assignments, or free external vars.
 */
function tryParsePureJsFnToAst(fn) {
  if (typeof fn !== "function") return null;
  const src = String(fn).trim();
  let param = null;
  let body = null;

  const arrow = src.match(/^(?:\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)|([A-Za-z_][A-Za-z0-9_]*))\s*=>\s*([\s\S]+)$/);
  if (arrow) {
    param = arrow[1] || arrow[2];
    body = arrow[3].trim();
    if (body.startsWith("{")) {
      const ret = body.match(/^\{\s*return\s+([^;{}]+);?\s*\}$/);
      if (!ret) return null;
      body = ret[1].trim();
    }
  } else {
    const classic = src.match(/^function\s*[A-Za-z0-9_]*\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)\s*\{\s*return\s+([^;{}]+);?\s*\}$/);
    if (!classic) return null;
    param = classic[1];
    body = classic[2].trim();
  }
  if (!param || !body || /[;{}[\]=?:]/.test(body)) return null;

  const translated = body
    .replace(/\bMath\.PI\b/g, "3.141592653589793")
    .replace(/\bMath\.E\b/g, "2.718281828459045")
    .replace(/\bMath\.(sin|cos|tan|abs|min|max|exp|log|sqrt|tanh)\b/g, "$1");
  try {
    const ast = parseExprAst(translated, new Set([param]));
    return { ast, param, exprText: translated };
  } catch {
    return null;
  }
}

function inlineContextConstants(node, varName, context) {
  if (node.kind === "var" && node.name !== varName && Object.hasOwn(context, node.name)) {
    const v = Number(context[node.name]);
    if (Number.isFinite(v)) return { kind: "num", value: v };
  }
  if (node.kind === "neg") return { kind: "neg", child: inlineContextConstants(node.child, varName, context) };
  if (node.kind === "bin") {
    return {
      kind: "bin",
      op: node.op,
      left: inlineContextConstants(node.left, varName, context),
      right: inlineContextConstants(node.right, varName, context),
    };
  }
  if (node.kind === "call") {
    return {
      kind: "call",
      name: node.name,
      args: node.args.map((a) => inlineContextConstants(a, varName, context)),
    };
  }
  return node;
}

/**
 * Certified Interval-Dual Branch-and-Bound + E-Graph Axiom Prover.
 *
 * When a symbolic `expr` (or pure mathematical arrow `fn`) is available, proves
 * properties across 100% of `[domainMin, domainMax]` with zero point-sampling
 * blind spots (`proofStatus: "proved" | "unproved"`).
 * When an opaque black-box JS closure is passed, runs multi-scale irrational &
 * Chebyshev falsification and reports `proofStatus: "refuted" | "empirical_unproved"`,
 * NEVER falsely claiming a formal continuum proof on an uninspectable closure.
 */
export function proveOperatorAxioms({
  id = "op",
  expr = null,
  param = "x",
  context = {},
  fn = null,
  inverseFn = null,
  semigroupFn = null,
  domainMin = -2.0,
  domainMax = 2.0,
  maxDepth = 12,
  seed = 108,
} = {}) {
  const lo = Math.min(domainMin, domainMax);
  const hi = Math.max(domainMin, domainMax);

  let ast = null;
  let varName = param;
  if (typeof expr === "string" && expr.trim()) {
    const allowed = new Set([param, ...Object.keys(context || {})]);
    ast = inlineContextConstants(parseExprAst(expr, allowed), param, context || {});
  } else if (expr && typeof expr === "object" && expr.kind) {
    ast = inlineContextConstants(expr, param, context || {});
  } else if (typeof fn === "function") {
    const lifted = tryParsePureJsFnToAst(fn);
    if (lifted) {
      ast = lifted.ast;
      varName = lifted.param;
    }
  }

  // ── Certified Symbolic + Interval-Dual Continuum Prover ───────────────────
  if (ast !== null) {
    const evalPt = (x) => evalAstPoint(ast, varName, x, context);
    const baseSlices = 128;
    const initialStack = [];
    const pushRange = (a, b) => {
      const m = Math.max(1, Math.ceil((baseSlices * (b - a)) / Math.max(1e-12, hi - lo)));
      for (let i = m - 1; i >= 0; i--) {
        const sLo = a + ((b - a) * i) / m;
        const sHi = a + ((b - a) * (i + 1)) / m;
        initialStack.push({ a: sLo, b: sHi, depth: 0 });
      }
    };
    if (lo < 0 && hi > 0) {
      pushRange(0, hi);
      pushRange(lo, 0);
    } else {
      pushRange(lo, hi);
    }

    let totality = true;
    let hasJumpAny = false;
    let allNonDecProved = true;
    let allNonIncProved = true;
    let allPassiveProved = true;
    let allAntiPassiveProved = true;
    let foundIncPair = false;
    let foundDecPair = false;
    let foundNonPassivePt = false;
    let foundNonAntiPassivePt = false;
    let lipschitzUpper = 0;

    const y0 = evalIntervalDual(ast, varName, 0, 0, context);
    const zeroFixedPoint = y0.total && y0.vLo <= 1e-11 && y0.vHi >= -1e-11;

    // Concrete point probe on boundaries & golden-ratio points for fast refutation
    let prevX = lo;
    let prevY = evalPt(lo);
    if (!Number.isFinite(prevY)) totality = false;
    for (let i = 1; i <= 256; i++) {
      const x = lo + ((hi - lo) * i) / 256;
      const y = evalPt(x);
      if (!Number.isFinite(y)) {
        totality = false;
        break;
      }
      if (y > prevY + 1e-11) foundIncPair = true;
      if (y < prevY - 1e-11) foundDecPair = true;
      if (x * y < -1e-11) foundNonPassivePt = true;
      if (x * y > 1e-11) foundNonAntiPassivePt = true;
      lipschitzUpper = Math.max(lipschitzUpper, Math.abs((y - prevY) / (x - prevX)));
      prevX = x;
      prevY = y;
    }

    const stack = initialStack;
    while (stack.length > 0) {
      const { a, b, depth } = stack.pop();
      const iv = evalIntervalDual(ast, varName, a, b, context);
      if (!iv.total || !Number.isFinite(iv.vLo) || !Number.isFinite(iv.vHi)) {
        if (depth < maxDepth && b - a > 1e-9) {
          const mid = 0.5 * (a + b);
          const ym = evalPt(mid);
          if (!Number.isFinite(ym)) {
            totality = false;
            break;
          }
          stack.push({ a: mid, b, depth: depth + 1 });
          stack.push({ a, b: mid, depth: depth + 1 });
          continue;
        }
        totality = false;
        break;
      }
      if (iv.hasJump) hasJumpAny = true;

      const ya = evalPt(a);
      const yb = evalPt(b);
      const mid = 0.5 * (a + b);
      const ym = evalPt(mid);
      if (!Number.isFinite(ya) || !Number.isFinite(yb) || !Number.isFinite(ym)) {
        totality = false;
        break;
      }
      if (ym > ya + 1e-11 || yb > ym + 1e-11 || yb > ya + 1e-11) foundIncPair = true;
      if (ym < ya - 1e-11 || yb < ym - 1e-11 || yb < ya - 1e-11) foundDecPair = true;
      if (a * ya < -1e-11 || mid * ym < -1e-11 || b * yb < -1e-11) foundNonPassivePt = true;
      if (a * ya > 1e-11 || mid * ym > 1e-11 || b * yb > 1e-11) foundNonAntiPassivePt = true;

      const subNonDec = iv.dLo >= -1e-11;
      const subNonInc = iv.dHi <= 1e-11;
      const [xyLo, xyHi] = ivMul(a, b, iv.vLo, iv.vHi);
      // Mean Value Theorem at 0: if 0 is an endpoint, f(0)=0, and f' >= 0 on [a,b], then x*f(x) = f'(xi)*x^2 >= 0!
      const mvtPassive = zeroFixedPoint && (a === 0 || b === 0) && iv.dLo >= -1e-11;
      const mvtAntiPassive = zeroFixedPoint && (a === 0 || b === 0) && iv.dHi <= 1e-11;
      const subPassive = xyLo >= -1e-11 || mvtPassive;
      const subAntiPassive = xyHi <= 1e-11 || mvtAntiPassive;

      const needRefineMono =
        (!subNonDec && !foundDecPair) ||
        (!subNonInc && !foundIncPair) ||
        (!subPassive && !foundNonPassivePt) ||
        (!subAntiPassive && !foundNonAntiPassivePt);
      const derivSpread = Number.isFinite(iv.dHi - iv.dLo) ? iv.dHi - iv.dLo : Infinity;
      const needRefineLip = !iv.hasJump && derivSpread > 0.02 * Math.max(1, Math.abs(iv.dLo), Math.abs(iv.dHi)) && depth < 6;

      if ((needRefineMono || needRefineLip) && depth < maxDepth && b - a > 1e-10) {
        stack.push({ a: mid, b, depth: depth + 1 });
        stack.push({ a, b: mid, depth: depth + 1 });
        continue;
      }

      if (!subNonDec) allNonDecProved = false;
      if (!subNonInc) allNonIncProved = false;
      if (!subPassive) allPassiveProved = false;
      if (!subAntiPassive) allAntiPassiveProved = false;
      lipschitzUpper = Math.max(lipschitzUpper, Math.abs(iv.dLo), Math.abs(iv.dHi));
    }

    // Algebraic parity & idempotence proofs via E-Graph
    const negVarAst = { kind: "neg", child: { kind: "var", name: varName } };
    const fOfNegX = substituteVarAst(ast, varName, negVarAst);
    const negFOfX = { kind: "neg", child: ast };
    const oddProved = totality && egraphEquivalent(fOfNegX, negFOfX);
    const evenProved = totality && !oddProved && egraphEquivalent(fOfNegX, ast);
    const parity = oddProved ? "odd" : evenProved ? "even" : "general";

    const fOfFX = substituteVarAst(ast, varName, ast);
    const idempotence = totality && egraphEquivalent(fOfFX, ast);

    let monotonicity;
    let monoCertified = true;
    if (!totality) {
      monotonicity = "non_monotone";
    } else if (allNonDecProved) {
      monotonicity = "non_decreasing";
    } else if (allNonIncProved) {
      monotonicity = "non_increasing";
    } else if (foundIncPair && foundDecPair) {
      monotonicity = "non_monotone";
    } else {
      monotonicity = "unproved";
      monoCertified = false;
    }

    let dissipativity;
    let dissCertified = true;
    if (!totality) {
      dissipativity = "indefinite";
    } else if (allPassiveProved) {
      dissipativity = "passive";
    } else if (allAntiPassiveProved) {
      dissipativity = "anti_passive";
    } else if (foundNonPassivePt && foundNonAntiPassivePt) {
      dissipativity = "indefinite";
    } else {
      dissipativity = "unproved";
      dissCertified = false;
    }

    const semigroupRes = checkOptionalCallbacks(evalPt, semigroupFn, inverseFn, lo, hi, seed);

    return {
      id,
      proofStatus: monoCertified && dissCertified ? "proved" : "unproved",
      proofMethod: "interval_autodiff_egraph",
      totality,
      zeroFixedPoint,
      parity,
      idempotence,
      monotonicity,
      lipschitzConstant: hasJumpAny && !Number.isFinite(lipschitzUpper) ? Infinity : round5(lipschitzUpper),
      dissipativity,
      ...semigroupRes,
    };
  }

  // ── Black-Box Closure Falsifier (Honest empirical status, multi-scale irrational probes) ──
  if (typeof fn !== "function") {
    throw new TypeError("proveOperatorAxioms requires either `expr` or `fn`");
  }
  const rng = makeXoshiro(seed);
  const evalSafe = (x) => {
    try {
      const y = fn(x);
      return Number.isFinite(y) ? y : NaN;
    } catch {
      return NaN;
    }
  };

  // Combine prime-count Chebyshev extrema, golden-ratio Kronecker sequence, and random probes
  const probeSet = [0, lo, hi];
  const N_PRIME = 257;
  const PHI_CONJ = 0.6180339887498949;
  for (let i = 0; i <= N_PRIME; i++) {
    const uLin = i / N_PRIME;
    const uCheb = 0.5 - 0.5 * Math.cos((Math.PI * i) / N_PRIME);
    const uKron = (i * PHI_CONJ) % 1;
    probeSet.push(lo + (hi - lo) * uLin);
    probeSet.push(lo + (hi - lo) * uCheb);
    probeSet.push(lo + (hi - lo) * uKron);
  }
  for (let i = 0; i < 128; i++) probeSet.push(lo + (hi - lo) * rng());
  const sorted = Array.from(new Set(probeSet.filter((x) => x >= lo && x <= hi))).sort((a, b) => a - b);

  let totality = true;
  const y0 = evalSafe(0);
  if (!Number.isFinite(y0)) totality = false;
  const zeroFixedPoint = Number.isFinite(y0) && Math.abs(y0) < 1e-7;

  let sawInc = false;
  let sawDec = false;
  let sawPosXY = false;
  let sawNegXY = false;
  let maxOddErr = 0;
  let maxEvenErr = 0;
  let maxIdempErr = 0;
  let lipschitz = 0;

  let prevX = sorted[0];
  let prevY = evalSafe(prevX);
  if (!Number.isFinite(prevY)) totality = false;

  for (let i = 0; i < sorted.length; i++) {
    const x = sorted[i];
    const y = evalSafe(x);
    if (!Number.isFinite(y)) {
      totality = false;
      break;
    }
    if (i > 0) {
      const dx = x - prevX;
      const dy = y - prevY;
      if (dy > 1e-9) sawInc = true;
      if (dy < -1e-9) sawDec = true;
      if (dx > 1e-12) lipschitz = Math.max(lipschitz, Math.abs(dy / dx));
      prevX = x;
      prevY = y;
    }
    // Multi-scale local derivative probes at incommensurate offsets
    for (const eps of [1e-6, 1.7320508e-4, 3.1415926e-3]) {
      if (x + eps <= hi) {
        const yp = evalSafe(x + eps);
        if (Number.isFinite(yp)) {
          const dy = yp - y;
          if (dy > 1e-9) sawInc = true;
          if (dy < -1e-9) sawDec = true;
          lipschitz = Math.max(lipschitz, Math.abs(dy / eps));
        }
      }
    }
    if (-x >= lo && -x <= hi) {
      const yn = evalSafe(-x);
      if (Number.isFinite(yn)) {
        maxOddErr = Math.max(maxOddErr, Math.abs(yn + y));
        maxEvenErr = Math.max(maxEvenErr, Math.abs(yn - y));
      }
    }
    if (y >= lo && y <= hi) {
      const yy = evalSafe(y);
      if (Number.isFinite(yy)) maxIdempErr = Math.max(maxIdempErr, Math.abs(yy - y));
    }
    if (x * y > 1e-9) sawPosXY = true;
    if (x * y < -1e-9) sawNegXY = true;
  }

  const monoRefuted = sawInc && sawDec;
  const monotonicity = !totality || monoRefuted
    ? "non_monotone"
    : "unproved";
  const dissipativity = !totality || (sawPosXY && sawNegXY)
    ? "indefinite"
    : "unproved";
  const parity = maxOddErr > 1e-6 && maxEvenErr > 1e-6 ? "general" : "unproved";
  const semigroupRes = checkOptionalCallbacks(evalSafe, semigroupFn, inverseFn, lo, hi, seed);

  return {
    id,
    proofStatus: !totality || monoRefuted ? "refuted" : "empirical_unproved",
    proofMethod: "blackbox_falsifier",
    totality,
    zeroFixedPoint,
    parity,
    idempotence: maxIdempErr > 1e-6 ? false : false,
    monotonicity,
    lipschitzConstant: round5(lipschitz),
    dissipativity,
    ...semigroupRes,
  };
}

function checkOptionalCallbacks(evalFn, semigroupFn, inverseFn, lo, hi, seed) {
  const rng = makeXoshiro(seed);
  let semigroupError = null;
  let semigroupOk = null;
  if (typeof semigroupFn === "function") {
    let maxErr = 0;
    const pairs = [
      [0.2, 0.3],
      [-0.4, 0.25],
      [0.5, -0.5],
      [0.15, 0.6],
    ];
    for (const [s, t] of pairs) {
      for (let i = 0; i < 24; i++) {
        const x = lo + (hi - lo) * rng();
        const lhs = semigroupFn(s, semigroupFn(t, x));
        const rhs = semigroupFn(s + t, x);
        maxErr = Math.max(maxErr, Math.abs(lhs - rhs));
      }
    }
    semigroupError = Number(maxErr.toExponential(3));
    semigroupOk = maxErr < 1e-7;
  }

  let invertibilityError = null;
  let invertibilityOk = null;
  if (typeof inverseFn === "function") {
    let maxErr = 0;
    for (let i = 0; i < 64; i++) {
      const x = lo + (hi - lo) * (i / 63);
      const y = evalFn(x);
      const back = inverseFn(y);
      maxErr = Math.max(maxErr, Math.abs(back - x));
    }
    invertibilityError = Number(maxErr.toExponential(3));
    invertibilityOk = maxErr < 1e-7;
  }

  return {
    semigroupOk,
    semigroupError,
    invertibilityOk,
    invertibilityError,
  };
}

// ── 4. Macro-Operator Invention & Operator Algebra Audit ─────────────────────

function collectSubtrees(node, out = []) {
  if (!node || node.kind === "num" || node.kind === "var") return out;
  out.push(node);
  if (node.kind === "neg") collectSubtrees(node.child, out);
  else if (node.kind === "bin") {
    collectSubtrees(node.left, out);
    collectSubtrees(node.right, out);
  } else if (node.kind === "call") {
    for (const a of node.args) collectSubtrees(a, out);
  }
  return out;
}

function abstractMotif(node) {
  const vars = [];
  const map = new Map();
  function rec(n) {
    if (n.kind === "num") {
      if (n.value === 0 || n.value === 1 || n.value === 2 || n.value === 0.5) return n;
      return { kind: "var", name: "k" };
    }
    if (n.kind === "var") {
      let slot = map.get(n.name);
      if (!slot) {
        slot = `x${vars.length}`;
        map.set(n.name, slot);
        vars.push(slot);
      }
      return { kind: "var", name: slot };
    }
    if (n.kind === "neg") return { kind: "neg", child: rec(n.child) };
    if (n.kind === "bin") return { kind: "bin", op: n.op, left: rec(n.left), right: rec(n.right) };
    if (n.kind === "call") return { kind: "call", name: n.name, args: n.args.map(rec) };
    return n;
  }
  const absAst = rec(node);
  const templateExpr = printAst(absAst, 0);
  const params = vars.slice();
  if (templateExpr.includes("k") && !params.includes("k")) params.push("k");
  return {
    key: astKey(absAst),
    templateExpr,
    arity: vars.length,
    params,
    complexity: astComplexity(absAst),
    ast: absAst,
  };
}

export function auditOperatorAlgebra(doc) {
  const errors = [];
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    return { ok: false, operatorCount: 0, byteLength: 0, errors: ["Document must be a JSON object"] };
  }
  if (doc.schema !== OPERATOR_ALGEBRA_SCHEMA) {
    errors.push(`Expected schema "${OPERATOR_ALGEBRA_SCHEMA}", got "${doc.schema}"`);
  }
  if (!Array.isArray(doc.operators)) {
    errors.push("operators must be an array");
  }
  function walk(node, path) {
    if (node === null || node === undefined) return;
    if (typeof node === "number" && !Number.isFinite(node)) errors.push(`Non-finite at ${path}`);
    if (Array.isArray(node)) {
      if (node.length > 16) errors.push(`Array too long at ${path}`);
      node.forEach((v, i) => walk(v, `${path}[${i}]`));
      return;
    }
    if (typeof node === "object") {
      for (const [k, v] of Object.entries(node)) {
        if (FORBIDDEN_ALGEBRA_KEYS.has(k.toLowerCase())) errors.push(`Forbidden key "${k}" at ${path}`);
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
  if (byteLength > MAX_ALGEBRA_BYTES) {
    errors.push(`Operator algebra exceeds byte cap (${byteLength} > ${MAX_ALGEBRA_BYTES})`);
  }
  return {
    ok: errors.length === 0,
    operatorCount: Array.isArray(doc.operators) ? doc.operators.length : 0,
    byteLength,
    errors,
  };
}

/**
 * Mine recurring structural operator motifs across one or more `LawBook`s,
 * promote top MDL-saving motifs into named macro-operators, and formally prove
 * their algebraic axioms via Interval-Dual Branch-and-Bound + E-Graph.
 */
export function inventMacroOperators(domain, lawBooksOrRules, { maxOperators = 6, minOccurrences = 2, seed = 108 } = {}) {
  const inputs = Array.isArray(lawBooksOrRules) ? lawBooksOrRules : [lawBooksOrRules];
  const allRules = [];
  for (const item of inputs) {
    if (!item) continue;
    if (Array.isArray(item.rules)) allRules.push(...item.rules);
    else if (item.expr) allRules.push(item);
  }

  const counts = new Map();
  for (const r of allRules) {
    let ast;
    try {
      ast = canonicalizeLawExpr(r.expr, domain?.featureNames ?? null).ast;
    } catch {
      continue;
    }
    for (const sub of collectSubtrees(ast)) {
      if (astComplexity(sub) < 2.2) continue;
      const motif = abstractMotif(sub);
      if (motif.arity === 0 || motif.arity > 3) continue;
      const cur = counts.get(motif.key);
      if (cur) {
        cur.occurrences++;
      } else {
        counts.set(motif.key, {
          ...motif,
          occurrences: 1,
          sampleExpr: printAst(sub, 0),
        });
      }
    }
  }

  const ranked = Array.from(counts.values())
    .map((m) => ({
      ...m,
      mdlGain: round5((m.occurrences - 1) * Math.max(0, m.complexity - 1.2)),
    }))
    .filter((m) => m.occurrences >= minOccurrences && m.mdlGain > 0)
    .sort((a, b) => b.mdlGain - a.mdlGain || b.complexity - a.complexity);

  const selected = ranked.slice(0, maxOperators);
  const operators = selected.map((m, idx) => {
    const primaryParam = m.params[0] || "x0";
    const probeCtx = {};
    for (let pi = 1; pi < m.params.length; pi++) {
      const p = m.params[pi];
      probeCtx[p] = p === "k" ? 1.0 : 0.5;
    }
    const axioms = proveOperatorAxioms({
      id: `op_${idx + 1}`,
      expr: m.templateExpr,
      param: primaryParam,
      context: probeCtx,
      seed: seed + idx * 17,
    });
    if (!Number.isFinite(axioms.lipschitzConstant)) {
      axioms.lipschitzConstant = 1e6;
    }
    return {
      id: `op_${idx + 1}`,
      arity: m.arity,
      params: m.params,
      templateExpr: m.templateExpr,
      sampleExpr: m.sampleExpr,
      occurrences: m.occurrences,
      mdlGain: m.mdlGain,
      axioms,
    };
  });

  const doc = {
    schema: OPERATOR_ALGEBRA_SCHEMA,
    domain: domain?.name ?? "generic",
    ruleCount: allRules.length,
    operators,
  };
  return {
    ...doc,
    audit: auditOperatorAlgebra(doc),
  };
}
