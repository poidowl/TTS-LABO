/**
 * Operator Algebra Forge (`genesis.operator_algebra.v1`):
 *   1. Dimensional (Unit) Type Checker — catches physically incompatible sums,
 *      differences, comparisons, and function args (e.g. `err + vel`, `min(err, swayVel)`)
 *      in O(|AST|) before running a single episode simulation.
 *   2. E-Graph-Style Algebraic Rewrite & Canonicalizer — folds constants, applies
 *      identity/annihilator/idempotence/sign symmetries, collects like linear terms,
 *      sorts commutative operands, and merges collinear rules inside a `LawBook`.
 *   3. Macro-Operator Invention — mines recurring normalized sub-circuits across
 *      discovered rules and promotes high-MDL motifs to named reusable operators.
 *   4. Automatic Algebraic Axiom Prover — numerically verifies totality, zero fixed
 *      point, parity, idempotence, monotonicity, Lipschitz bound, dissipativity,
 *      and semigroup/invertibility laws on every operator.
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

const round5 = (x) => (Number.isFinite(x) ? Number(x.toFixed(5)) : 0);
const fmtNum = (n) => {
  if (!Number.isFinite(n)) return "0";
  const r = Number(n.toFixed(5));
  return Object.is(r, -0) ? "0" : String(r);
};

// ── 1. Dimensional (Unit) Type System ────────────────────────────────────────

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
  if (!dim || dim.free) return "scalar";
  if (isDimensionless(dim)) return "1";
  const parts = [];
  for (let i = 0; i < UNIT_AXES.length; i++) {
    const e = dim[i] | 0;
    if (e === 0) continue;
    parts.push(e === 1 ? UNIT_AXES[i] : `${UNIT_AXES[i]}^${e}`);
  }
  return parts.join("*");
}

// ── Shared Safe AST Tokenizer & Builder (zero eval) ──────────────────────────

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

const KNOWN_FUNCS = new Set(["abs", "min", "max", "clamp", "hinge", "step", "sigmoid", "bell"]);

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
      if (depth === 0 && ((t.type === "op" && (t.value === "&&" || t.value === "||" || t.value === ">=" || t.value === "<=" || t.value === "==")) || (t.type === "sym" && (t.value === ">" || t.value === "<" || t.value === ")")))) {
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
      // Speculative group
      const saved = pos;
      let depth = 0;
      let hasLogicalOrCmp = false;
      for (let k = pos; k < tokens.length; k++) {
        const t = tokens[k];
        if (t.type === "sym" && t.value === "(") depth++;
        else if (t.type === "sym" && t.value === ")") {
          depth--;
          if (depth === 0) break;
        } else if (depth === 1 && ((t.type === "op") || (t.type === "sym" && (t.value === ">" || t.value === "<")))) {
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
    if (cmpTok && ((cmpTok.type === "op" && (cmpTok.value === ">=" || cmpTok.value === "<=" || cmpTok.value === "==")) || (cmpTok.type === "sym" && (cmpTok.value === ">" || cmpTok.value === "<")))) {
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

const FREE_DIM = Object.freeze({ free: true, dim: null });
const concreteDim = (dim) => Object.freeze({ free: false, dim });

function unifyAddSub(a, b, opLabel) {
  if (a.free) return b.free ? FREE_DIM : b;
  if (b.free) return a;
  if (!dimsEqual(a.dim, b.dim)) {
    throw new Error(`dimension_mismatch: cannot apply "${opLabel}" to ${formatUnitDim(a.dim)} and ${formatUnitDim(b.dim)}`);
  }
  return a;
}

function inferAstDim(node, featMap) {
  switch (node.kind) {
    case "num":
      return FREE_DIM;
    case "var": {
      const u = featMap.get(node.name);
      return u ? concreteDim(u) : FREE_DIM;
    }
    case "neg":
      return inferAstDim(node.child, featMap);
    case "bin": {
      const l = inferAstDim(node.left, featMap);
      const r = inferAstDim(node.right, featMap);
      if (node.op === "+" || node.op === "-") return unifyAddSub(l, r, node.op);
      if (node.op === "*") {
        // Constants are polymorphic scalars: c * x stays flexible for linear gain laws.
        if (l.free || r.free) return FREE_DIM;
        return concreteDim(addDims(l.dim, r.dim, +1));
      }
      if (node.op === "/") {
        if (l.free || r.free) return FREE_DIM;
        return concreteDim(addDims(l.dim, r.dim, -1));
      }
      return FREE_DIM;
    }
    case "call": {
      const argDims = node.args.map((a) => inferAstDim(a, featMap));
      if (node.name === "abs" || node.name === "hinge") return argDims[0];
      if (node.name === "min" || node.name === "max") return unifyAddSub(argDims[0], argDims[1], node.name);
      if (node.name === "clamp") {
        const d01 = unifyAddSub(argDims[0], argDims[1], "clamp");
        return unifyAddSub(d01, argDims[2], "clamp");
      }
      if (node.name === "step" || node.name === "sigmoid") return concreteDim(DIMENSIONLESS);
      if (node.name === "bell") {
        unifyAddSub(argDims[0], argDims[1], "bell(x,mu)");
        unifyAddSub(argDims[0], argDims[2], "bell(x,w)");
        return concreteDim(DIMENSIONLESS);
      }
      return FREE_DIM;
    }
    default:
      return FREE_DIM;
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
      if (f && f.name && f.unit) m.set(f.name, defineUnitDim(f.unit));
    }
    return m;
  }
  if (featureDimsOrDomain instanceof Map) {
    for (const [k, v] of featureDimsOrDomain.entries()) m.set(k, defineUnitDim(v));
    return m;
  }
  if (typeof featureDimsOrDomain === "object") {
    for (const [k, v] of Object.entries(featureDimsOrDomain)) m.set(k, defineUnitDim(v));
  }
  return m;
}

export function inferExprDimension(exprStr, featureDims = null) {
  const featMap = buildFeatureDimMap(featureDims);
  const ast = parseExprAst(exprStr, null);
  const res = inferAstDim(ast, featMap);
  return {
    ok: true,
    freeScalar: res.free,
    dim: res.free ? null : res.dim,
    label: formatUnitDim(res.free ? { free: true } : res.dim),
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
      dim: dimRes.free ? null : dimRes.dim,
      label: formatUnitDim(dimRes.free ? { free: true } : dimRes.dim),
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

// ── 2. E-Graph-Style Rewrite Saturation & Canonicalizer ──────────────────────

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
  if (n.kind === "neg") return 0.8 + astComplexity(n.child);
  if (n.kind === "call") return 1.5 + n.args.reduce((s, a) => s + astComplexity(a), 0);
  if (n.kind === "bin") return 1.0 + astComplexity(n.left) + astComplexity(n.right);
  return 1.0;
}

function isNum(n, target = null) {
  if (n.kind !== "num") return false;
  return target === null ? true : Math.abs(n.value - target) < 1e-11;
}

function decomposeLinearTerm(node) {
  // Match k * core, -core, core -> { coeff, core }
  if (node.kind === "num") return { coeff: node.value, core: { kind: "num", value: 1 }, isConst: true };
  if (node.kind === "neg") {
    const inner = decomposeLinearTerm(node.child);
    return { coeff: -inner.coeff, core: inner.core, isConst: inner.isConst };
  }
  if (node.kind === "bin" && node.op === "*") {
    if (node.left.kind === "num") {
      const inner = decomposeLinearTerm(node.right);
      return { coeff: node.left.value * inner.coeff, core: inner.core, isConst: inner.isConst };
    }
    if (node.right.kind === "num") {
      const inner = decomposeLinearTerm(node.left);
      return { coeff: node.right.value * inner.coeff, core: inner.core, isConst: inner.isConst };
    }
  }
  return { coeff: 1.0, core: node, isConst: false };
}

function buildLinearTerm(coeff, core) {
  const c = Math.abs(coeff) < 1e-11 ? 0 : Number(coeff.toFixed(9));
  if (c === 0) return { kind: "num", value: 0 };
  if (core.kind === "num") return { kind: "num", value: c * core.value };
  if (Math.abs(c - 1) < 1e-11) return core;
  if (Math.abs(c + 1) < 1e-11) return { kind: "neg", child: core };
  return { kind: "bin", op: "*", left: { kind: "num", value: c }, right: core };
}

function flattenAddTerms(node, sign = 1, out = []) {
  if (node.kind === "bin" && node.op === "+") {
    flattenAddTerms(node.left, sign, out);
    flattenAddTerms(node.right, sign, out);
  } else if (node.kind === "bin" && node.op === "-") {
    flattenAddTerms(node.left, sign, out);
    flattenAddTerms(node.right, -sign, out);
  } else if (node.kind === "neg") {
    flattenAddTerms(node.child, -sign, out);
  } else {
    const t = decomposeLinearTerm(node);
    out.push({ coeff: sign * t.coeff, core: t.core, isConst: t.isConst });
  }
  return out;
}

function simplifyOnce(node) {
  if (node.kind === "num" || node.kind === "var") return node;
  if (node.kind === "neg") {
    const c = simplifyOnce(node.child);
    if (c.kind === "num") return { kind: "num", value: c.value === 0 ? 0 : -c.value };
    if (c.kind === "neg") return c.child;
    if (c.kind === "bin" && c.op === "*" && c.left.kind === "num") {
      return simplifyOnce({ kind: "bin", op: "*", left: { kind: "num", value: -c.left.value }, right: c.right });
    }
    return { kind: "neg", child: c };
  }
  if (node.kind === "call") {
    const args = node.args.map(simplifyOnce);
    if (args.every((a) => a.kind === "num")) {
      const vals = args.map((a) => a.value);
      if (node.name === "abs") return { kind: "num", value: Math.abs(vals[0]) };
      if (node.name === "min") return { kind: "num", value: Math.min(vals[0], vals[1]) };
      if (node.name === "max") return { kind: "num", value: Math.max(vals[0], vals[1]) };
      if (node.name === "hinge") return { kind: "num", value: Math.max(0, vals[0]) };
      if (node.name === "step") return { kind: "num", value: vals[0] > 0 ? 1 : 0 };
      if (node.name === "sigmoid") return { kind: "num", value: 1 / (1 + Math.exp(-Math.max(-40, Math.min(40, vals[0])))) };
      if (node.name === "clamp") return { kind: "num", value: Math.min(Math.max(vals[0], Math.min(vals[1], vals[2])), Math.max(vals[1], vals[2])) };
    }
    if (node.name === "abs") {
      if (args[0].kind === "neg") return { kind: "call", name: "abs", args: [args[0].child] };
      if (args[0].kind === "call" && args[0].name === "abs") return args[0];
    }
    if (node.name === "hinge" && args[0].kind === "call" && args[0].name === "hinge") {
      return args[0];
    }
    if (node.name === "min" || node.name === "max") {
      if (astKey(args[0]) === astKey(args[1])) return args[0];
      if (astKey(args[0]) > astKey(args[1])) return { kind: "call", name: node.name, args: [args[1], args[0]] };
    }
    return { kind: "call", name: node.name, args };
  }
  if (node.kind === "bin") {
    let l = simplifyOnce(node.left);
    let r = simplifyOnce(node.right);
    if (node.op === "+" || node.op === "-") {
      const terms = flattenAddTerms({ kind: "bin", op: node.op, left: l, right: r });
      const buckets = new Map();
      let constSum = 0;
      for (const t of terms) {
        if (t.isConst) {
          constSum += t.coeff;
          continue;
        }
        const k = astKey(t.core);
        const prev = buckets.get(k);
        if (prev) prev.coeff += t.coeff;
        else buckets.set(k, { coeff: t.coeff, core: t.core });
      }
      const rebuilt = [];
      for (const [k, entry] of Array.from(buckets.entries()).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
        if (Math.abs(entry.coeff) < 1e-10) continue;
        rebuilt.push(buildLinearTerm(entry.coeff, entry.core));
      }
      if (Math.abs(constSum) >= 1e-10 || rebuilt.length === 0) {
        rebuilt.push({ kind: "num", value: Math.abs(constSum) < 1e-10 ? 0 : Number(constSum.toFixed(9)) });
      }
      let acc = rebuilt[0];
      for (let i = 1; i < rebuilt.length; i++) {
        const cur = rebuilt[i];
        if (cur.kind === "num" && cur.value < 0) {
          acc = { kind: "bin", op: "-", left: acc, right: { kind: "num", value: -cur.value } };
        } else if (cur.kind === "neg") {
          acc = { kind: "bin", op: "-", left: acc, right: cur.child };
        } else if (cur.kind === "bin" && cur.op === "*" && cur.left.kind === "num" && cur.left.value < 0) {
          acc = {
            kind: "bin",
            op: "-",
            left: acc,
            right: buildLinearTerm(-cur.left.value, cur.right),
          };
        } else {
          acc = { kind: "bin", op: "+", left: acc, right: cur };
        }
      }
      return acc;
    }
    if (node.op === "*") {
      if (isNum(l, 0) || isNum(r, 0)) return { kind: "num", value: 0 };
      if (isNum(l, 1)) return r;
      if (isNum(r, 1)) return l;
      if (isNum(l, -1)) return simplifyOnce({ kind: "neg", child: r });
      if (isNum(r, -1)) return simplifyOnce({ kind: "neg", child: l });
      if (l.kind === "num" && r.kind === "num") return { kind: "num", value: Number((l.value * r.value).toFixed(9)) };
      if (l.kind === "neg" && r.kind === "neg") return simplifyOnce({ kind: "bin", op: "*", left: l.child, right: r.child });
      if (l.kind === "num" && r.kind === "bin" && r.op === "*" && r.left.kind === "num") {
        return simplifyOnce({ kind: "bin", op: "*", left: { kind: "num", value: l.value * r.left.value }, right: r.right });
      }
      if (r.kind === "num" && l.kind !== "num") {
        return simplifyOnce({ kind: "bin", op: "*", left: r, right: l });
      }
      if (l.kind !== "num" && r.kind !== "num" && astKey(l) > astKey(r)) {
        return { kind: "bin", op: "*", left: r, right: l };
      }
      return { kind: "bin", op: "*", left: l, right: r };
    }
    if (node.op === "/") {
      if (isNum(l, 0)) return { kind: "num", value: 0 };
      if (isNum(r, 1)) return l;
      if (l.kind === "num" && r.kind === "num" && Math.abs(r.value) > 1e-12) {
        return { kind: "num", value: Number((l.value / r.value).toFixed(9)) };
      }
      if (astKey(l) === astKey(r)) return { kind: "num", value: 1 };
      return { kind: "bin", op: "/", left: l, right: r };
    }
  }
  return node;
}

function saturateAst(node, maxIters = 10) {
  let cur = node;
  let prevKey = astKey(cur);
  for (let i = 0; i < maxIters; i++) {
    const next = simplifyOnce(cur);
    const k = astKey(next);
    if (k === prevKey) break;
    cur = next;
    prevKey = k;
  }
  return cur;
}

function printAst(node, parentPrec = 0) {
  if (node.kind === "num") return fmtNum(node.value);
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

function printPredAst(node) {
  if (node.kind === "bool") return node.value ? "true" : "false";
  if (node.kind === "cmp") {
    const l = printAst(saturateAst(node.left), 0);
    const r = printAst(saturateAst(node.right), 0);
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
  const sat = saturateAst(ast);
  const text = printAst(sat, 0);
  return {
    expr: text,
    canonicalKey: astKey(sat),
    complexity: Number(astComplexity(sat).toFixed(4)),
    ast: sat,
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

// Deterministic pseudo-random helper for equivalence & axiom checks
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
 * Canonicalize every rule in a `LawBook`, drop neutral no-ops, merge additive
 * rules sharing `(generator, canonicalWhen)`, and numerically verify equivalence.
 */
export function simplifyLawBook(domain, lawBook, { seed = 108 } = {}) {
  const allowed = domain.featureNames;
  const rules = Array.isArray(lawBook?.rules) ? lawBook.rules : [];
  const docProto = lawBook.toJSON ? lawBook.toJSON() : { schema: "genesis.lawbook.v1", domain: domain.name, metadata: {}, rules: [] };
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
    const key = `${r.generator}|${cPred.when}`;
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

  // Equivalence spot-check against original lawbook on random feature contexts (ignoring clamping edge cases)
  const rng = makeXoshiro(seed);
  const featNames = Array.from(allowed);
  let maxEquivalenceError = 0.0;
  for (let s = 0; s < 24; s++) {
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

// ── 3. Macro-Operator Invention & Automatic Axiom Prover ─────────────────────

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
      // Keep small structural constants like 0, 1, 2; abstract general gains into p0..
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

/**
 * Automatically prove 8 algebraic properties on a 1D (or primary-input) operator.
 */
export function proveOperatorAxioms({
  id = "op",
  fn,
  inverseFn = null,
  semigroupFn = null,
  domainMin = -2.0,
  domainMax = 2.0,
  seed = 108,
} = {}) {
  const rng = makeXoshiro(seed);
  const xs = [];
  for (let i = 0; i <= 32; i++) xs.push(domainMin + ((domainMax - domainMin) * i) / 32);
  for (let i = 0; i < 64; i++) xs.push(domainMin + (domainMax - domainMin) * rng());

  let totality = true;
  let zeroFixedPoint = true;
  let maxOddErr = 0;
  let maxEvenErr = 0;
  let maxIdempErr = 0;
  let nonDec = true;
  let nonInc = true;
  let lipschitz = 0;
  let passive = true;
  let antiPassive = true;

  const evalSafe = (x) => {
    try {
      const y = fn(x);
      return Number.isFinite(y) ? y : NaN;
    } catch {
      return NaN;
    }
  };

  const y0 = evalSafe(0);
  if (!Number.isFinite(y0)) totality = false;
  zeroFixedPoint = Number.isFinite(y0) && Math.abs(y0) < 1e-7;

  const grid = [];
  for (let i = 0; i <= 32; i++) {
    const x = xs[i];
    const y = evalSafe(x);
    if (!Number.isFinite(y)) totality = false;
    grid.push([x, y]);
  }
  for (let i = 1; i < grid.length; i++) {
    const [x1, y1] = grid[i - 1];
    const [x2, y2] = grid[i];
    if (!Number.isFinite(y1) || !Number.isFinite(y2)) continue;
    const dx = x2 - x1;
    const dy = y2 - y1;
    if (dy < -1e-7) nonDec = false;
    if (dy > 1e-7) nonInc = false;
    if (Math.abs(dx) > 1e-9) lipschitz = Math.max(lipschitz, Math.abs(dy / dx));
  }

  for (const x of xs) {
    const y = evalSafe(x);
    const yn = evalSafe(-x);
    const yy = Number.isFinite(y) ? evalSafe(y) : NaN;
    if (!Number.isFinite(y) || !Number.isFinite(yn)) {
      totality = false;
      continue;
    }
    maxOddErr = Math.max(maxOddErr, Math.abs(yn + y));
    maxEvenErr = Math.max(maxEvenErr, Math.abs(yn - y));
    if (Number.isFinite(yy)) maxIdempErr = Math.max(maxIdempErr, Math.abs(yy - y));
    if (x * y < -1e-7) passive = false;
    if (x * y > 1e-7) antiPassive = false;
  }

  const parity = maxOddErr < 1e-6 ? "odd" : maxEvenErr < 1e-6 ? "even" : "general";
  const monotonicity = nonDec ? "non_decreasing" : nonInc ? "non_increasing" : "non_monotone";
  const dissipativity = passive ? "passive" : antiPassive ? "anti_passive" : "indefinite";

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
      for (let i = 0; i < 16; i++) {
        const x = xs[i * 2];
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
    for (const x of xs) {
      const y = evalSafe(x);
      const back = inverseFn(y);
      maxErr = Math.max(maxErr, Math.abs(back - x));
    }
    invertibilityError = Number(maxErr.toExponential(3));
    invertibilityOk = maxErr < 1e-7;
  }

  return {
    id,
    totality,
    zeroFixedPoint,
    parity,
    idempotence: maxIdempErr < 1e-6,
    monotonicity,
    lipschitzConstant: round5(lipschitz),
    dissipativity,
    semigroupOk,
    semigroupError,
    invertibilityOk,
    invertibilityError,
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
 * promote top MDL-saving motifs into named macro-operators, and machine-prove
 * their algebraic axioms.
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
      ast = saturateAst(parseExprAst(r.expr, domain?.featureNames ?? null));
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
      // Compression saving: (occurrences - 1) * (complexity - 1.5)
      mdlGain: round5((m.occurrences - 1) * Math.max(0, m.complexity - 1.2)),
    }))
    .filter((m) => m.occurrences >= minOccurrences && m.mdlGain > 0)
    .sort((a, b) => b.mdlGain - a.mdlGain || b.complexity - a.complexity);

  const selected = ranked.slice(0, maxOperators);
  const operators = selected.map((m, idx) => {
    const allowedSet = new Set(m.params);
    const compiled = parseLawExpr(m.templateExpr, allowedSet);
    const probeCtx = {};
    for (const p of m.params) probeCtx[p] = p === "k" ? 1.0 : 0.0;
    const axioms = proveOperatorAxioms({
      id: `op_${idx + 1}`,
      fn: (x) => {
        const c = { ...probeCtx };
        if (m.params.length > 0) c[m.params[0]] = x;
        if (m.params.length > 1 && m.params[1] !== "k") c[m.params[1]] = 0.5;
        return compiled.eval(c, -500, 500);
      },
      seed: seed + idx * 17,
    });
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
