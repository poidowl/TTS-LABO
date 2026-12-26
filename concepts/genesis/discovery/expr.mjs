/**
 * Safe, zero-eval symbolic expression and predicate AST for `genesis.lawbook.v1`.
 *
 * Guarantees bounded complexity, explicit variable allowlists, finite outputs,
 * and canonical strings for deduplication across algebraic and LLM proposers.
 */

export const MAX_EXPR_LENGTH = 160;
export const MAX_AST_NODES = 48;
export const MAX_CONST_ABS = 500.0;

const clampNum = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

const FUNCS = Object.freeze({
  abs: { arity: 1, fn: (x) => Math.abs(x) },
  min: { arity: 2, fn: (a, b) => Math.min(a, b) },
  max: { arity: 2, fn: (a, b) => Math.max(a, b) },
  clamp: { arity: 3, fn: (x, lo, hi) => clampNum(x, Math.min(lo, hi), Math.max(lo, hi)) },
  hinge: { arity: 1, fn: (x) => (x > 0.0 ? x : 0.0) },
  step: { arity: 1, fn: (x) => (x > 0.0 ? 1.0 : 0.0) },
  sigmoid: { arity: 1, fn: (x) => 1.0 / (1.0 + Math.exp(-clampNum(x, -40.0, 40.0))) },
  bell: {
    arity: 3,
    fn: (x, mu, w) => {
      const s = Math.max(1e-3, Math.abs(w));
      const z = (x - mu) / s;
      return Math.exp(-0.5 * z * z);
    },
  },
});

const fmtNum = (n) => {
  if (Number.isInteger(n)) return String(n);
  return String(Number(n.toFixed(6)));
};

function tokenize(input) {
  const tokens = [];
  let i = 0;
  const s = input;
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
      if (!Number.isFinite(val)) throw new SyntaxError(`Invalid numeric literal "${raw}"`);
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

function normalizeAllowed(allowedVars) {
  if (allowedVars instanceof Set) return allowedVars;
  if (Array.isArray(allowedVars)) return new Set(allowedVars);
  throw new TypeError("allowedVars must be a Set or Array of variable names");
}

function makeExprParser(tokens, allowed) {
  let pos = 0;
  let nodes = 0;
  let constPenalty = 0.0;
  const varsUsed = new Set();

  const bump = () => {
    nodes++;
    if (nodes > MAX_AST_NODES) {
      throw new RangeError(`Expression exceeds MAX_AST_NODES (${MAX_AST_NODES})`);
    }
  };
  const peek = () => tokens[pos] || null;
  const next = () => tokens[pos++] || null;

  function parseAdd() {
    let left = parseMul();
    while (peek()?.type === "sym" && (peek().value === "+" || peek().value === "-")) {
      const op = next().value;
      const rhs = parseMul();
      const lhs = left;
      bump();
      const fn =
        op === "+"
          ? (ctx) => lhs.fn(ctx) + rhs.fn(ctx)
          : (ctx) => lhs.fn(ctx) - rhs.fn(ctx);
      left = { fn, canonical: `(${lhs.canonical}${op}${rhs.canonical})` };
    }
    return left;
  }

  function parseMul() {
    let left = parseUnary();
    while (peek()?.type === "sym" && (peek().value === "*" || peek().value === "/")) {
      const op = next().value;
      const rhs = parseUnary();
      const lhs = left;
      bump();
      const fn =
        op === "*"
          ? (ctx) => lhs.fn(ctx) * rhs.fn(ctx)
          : (ctx) => {
              const r = rhs.fn(ctx);
              if (!Number.isFinite(r) || Math.abs(r) < 1e-12) {
                throw new RangeError("Division by near-zero");
              }
              return lhs.fn(ctx) / r;
            };
      left = { fn, canonical: `(${lhs.canonical}${op}${rhs.canonical})` };
    }
    return left;
  }

  function parseUnary() {
    if (peek()?.type === "sym" && (peek().value === "-" || peek().value === "+")) {
      const op = next().value;
      const child = parseUnary();
      if (op === "+") return child;
      bump();
      return { fn: (ctx) => -child.fn(ctx), canonical: `(-${child.canonical})` };
    }
    return parsePrimary();
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) throw new SyntaxError("Unexpected end of expression");
    if (tok.type === "num") {
      next();
      bump();
      const val = tok.value;
      constPenalty += Math.log1p(Math.abs(val));
      return { fn: () => val, canonical: fmtNum(val) };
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
        const spec = FUNCS[name];
        if (!spec) throw new SyntaxError(`Forbidden or unknown function "${name}"`);
        next(); // consume '('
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
          throw new SyntaxError(`Missing closing parenthesis for ${name}()`);
        }
        if (args.length !== spec.arity) {
          throw new SyntaxError(`Function "${name}" expects ${spec.arity} args, got ${args.length}`);
        }
        bump();
        const fns = args.map((a) => a.fn);
        return {
          fn: (ctx) => spec.fn(...fns.map((f) => f(ctx))),
          canonical: `${name}(${args.map((a) => a.canonical).join(",")})`,
        };
      }
      if (!allowed.has(name)) {
        throw new SyntaxError(`Disallowed or unknown identifier "${name}"`);
      }
      bump();
      varsUsed.add(name);
      return {
        fn: (ctx) => {
          if (!ctx || !Object.hasOwn(ctx, name)) {
            throw new ReferenceError(`Missing feature "${name}" in evaluation context`);
          }
          const v = Number(ctx[name]);
          if (!Number.isFinite(v)) throw new RangeError(`Non-finite feature "${name}"`);
          return v;
        },
        canonical: name,
      };
    }
    throw new SyntaxError(`Unexpected token "${tok.value}"`);
  }

  return {
    parseAdd,
    getPos: () => pos,
    getStats: () => ({ nodes, constPenalty, varsUsed }),
  };
}

/**
 * Compile a safe scalar symbolic law expression against `allowedVars`.
 */
export function parseLawExpr(source, allowedVars) {
  if (typeof source !== "string") throw new TypeError("Expression must be a string");
  const trimmed = source.trim();
  if (!trimmed || trimmed.length > MAX_EXPR_LENGTH) {
    throw new RangeError(`Expression length must lie in 1..${MAX_EXPR_LENGTH}`);
  }
  const allowed = normalizeAllowed(allowedVars);
  const tokens = tokenize(trimmed);
  if (!tokens.length) throw new SyntaxError("Empty expression");
  const parser = makeExprParser(tokens, allowed);
  const root = parser.parseAdd();
  if (parser.getPos() !== tokens.length) {
    throw new SyntaxError(`Unexpected trailing token "${tokens[parser.getPos()].value}"`);
  }
  const { nodes, constPenalty, varsUsed } = parser.getStats();
  const complexity = Number((nodes + 0.15 * constPenalty).toFixed(4));
  return Object.freeze({
    source: trimmed,
    canonical: root.canonical,
    nodeCount: nodes,
    complexity,
    varsUsed: Object.freeze(Array.from(varsUsed).sort()),
    eval(ctx, low = -1e6, high = 1e6) {
      const val = root.fn(ctx);
      if (!Number.isFinite(val)) throw new RangeError(`Non-finite result from "${trimmed}"`);
      return clampNum(val, low, high);
    },
  });
}

/**
 * Compile a safe conditional predicate expression against `allowedVars`.
 * Supports `"true"` / `"1"`, `&&`, `||`, comparisons `>`, `>=`, `<`, `<=`, `==`,
 * or bare numeric expressions interpreted as `val > 0`.
 */
export function parsePredicateExpr(source, allowedVars) {
  if (source === undefined || source === null || String(source).trim() === "" || String(source).trim() === "true") {
    return Object.freeze({
      source: "true",
      canonical: "true",
      complexity: 0.5,
      varsUsed: Object.freeze([]),
      test: () => true,
    });
  }
  if (typeof source !== "string") throw new TypeError("Predicate must be a string");
  const trimmed = source.trim();
  if (trimmed === "1") {
    return Object.freeze({
      source: "1",
      canonical: "true",
      complexity: 0.5,
      varsUsed: Object.freeze([]),
      test: () => true,
    });
  }
  if (trimmed.length > MAX_EXPR_LENGTH) {
    throw new RangeError(`Predicate length must lie in 1..${MAX_EXPR_LENGTH}`);
  }
  const allowed = normalizeAllowed(allowedVars);
  const tokens = tokenize(trimmed);
  let pos = 0;
  let totalNodes = 0;
  let totalConstPenalty = 0.0;
  const varsUsed = new Set();

  const peek = () => tokens[pos] || null;
  const next = () => tokens[pos++] || null;

  function parseOr() {
    let left = parseAnd();
    while (peek()?.type === "op" && peek().value === "||") {
      next();
      const rhs = parseAnd();
      const lhs = left;
      totalNodes++;
      if (totalNodes > MAX_AST_NODES) throw new RangeError("Predicate exceeds MAX_AST_NODES");
      left = {
        fn: (ctx) => lhs.fn(ctx) || rhs.fn(ctx),
        canonical: `(${lhs.canonical}||${rhs.canonical})`,
      };
    }
    return left;
  }

  function parseAnd() {
    let left = parseAtom();
    while (peek()?.type === "op" && peek().value === "&&") {
      next();
      const rhs = parseAtom();
      const lhs = left;
      totalNodes++;
      if (totalNodes > MAX_AST_NODES) throw new RangeError("Predicate exceeds MAX_AST_NODES");
      left = {
        fn: (ctx) => lhs.fn(ctx) && rhs.fn(ctx),
        canonical: `(${lhs.canonical}&&${rhs.canonical})`,
      };
    }
    return left;
  }

  function parseSubExpr() {
    const start = pos;
    let depth = 0;
    while (pos < tokens.length) {
      const t = tokens[pos];
      if (t.type === "sym" && t.value === "(") depth++;
      else if (t.type === "sym" && t.value === ")") {
        if (depth === 0) break;
        depth--;
      } else if (depth === 0) {
        if (t.type === "op") break;
        if (t.type === "sym" && (t.value === ">" || t.value === "<")) break;
      }
      pos++;
    }
    const slice = tokens.slice(start, pos);
    if (!slice.length) throw new SyntaxError("Empty operand in predicate");
    const parser = makeExprParser(slice, allowed);
    const root = parser.parseAdd();
    if (parser.getPos() !== slice.length) {
      throw new SyntaxError(`Unexpected token in predicate operand`);
    }
    const stats = parser.getStats();
    totalNodes += stats.nodes;
    totalConstPenalty += stats.constPenalty;
    if (totalNodes > MAX_AST_NODES) throw new RangeError("Predicate exceeds MAX_AST_NODES");
    for (const v of stats.varsUsed) varsUsed.add(v);
    return root;
  }

  function parseAtom() {
    if (peek()?.type === "sym" && peek().value === "(") {
      // Distinguish grouped predicate `(a>0 && b>0)` from numeric paren `(a+b)>0`
      let depth = 0;
      let hasPredOp = false;
      for (let k = pos; k < tokens.length; k++) {
        const tk = tokens[k];
        if (tk.type === "sym" && tk.value === "(") depth++;
        else if (tk.type === "sym" && tk.value === ")") {
          depth--;
          if (depth === 0) break;
        } else if (depth === 1 && (tk.type === "op" || (tk.type === "sym" && (tk.value === ">" || tk.value === "<")))) {
          hasPredOp = true;
          break;
        }
      }
      if (hasPredOp) {
        next();
        const inner = parseOr();
        const close = next();
        if (!close || close.type !== "sym" || close.value !== ")") {
          throw new SyntaxError("Missing closing parenthesis in predicate");
        }
        return inner;
      }
    }
    if (peek()?.type === "id" && peek().value === "true") {
      next();
      totalNodes++;
      return { fn: () => true, canonical: "true" };
    }
    if (peek()?.type === "id" && peek().value === "false") {
      next();
      totalNodes++;
      return { fn: () => false, canonical: "false" };
    }
    const lhs = parseSubExpr();
    const opTok = peek();
    if (
      opTok &&
      ((opTok.type === "op" && (opTok.value === ">=" || opTok.value === "<=" || opTok.value === "==")) ||
        (opTok.type === "sym" && (opTok.value === ">" || opTok.value === "<")))
    ) {
      const op = next().value;
      const rhs = parseSubExpr();
      totalNodes++;
      if (totalNodes > MAX_AST_NODES) throw new RangeError("Predicate exceeds MAX_AST_NODES");
      const cmp =
        op === ">"
          ? (a, b) => a > b
          : op === ">="
            ? (a, b) => a >= b
            : op === "<"
              ? (a, b) => a < b
              : op === "<="
                ? (a, b) => a <= b
                : (a, b) => Math.abs(a - b) <= 1e-9;
      return {
        fn: (ctx) => {
          const a = lhs.fn(ctx);
          const b = rhs.fn(ctx);
          return Number.isFinite(a) && Number.isFinite(b) && cmp(a, b);
        },
        canonical: `(${lhs.canonical}${op}${rhs.canonical})`,
      };
    }
    return {
      fn: (ctx) => {
        const a = lhs.fn(ctx);
        return Number.isFinite(a) && a > 0.0;
      },
      canonical: `(${lhs.canonical}>0)`,
    };
  }

  const root = parseOr();
  if (pos !== tokens.length) {
    throw new SyntaxError(`Unexpected trailing predicate token "${tokens[pos].value}"`);
  }
  const complexity = Number((totalNodes + 0.15 * totalConstPenalty).toFixed(4));
  return Object.freeze({
    source: trimmed,
    canonical: root.canonical,
    complexity,
    varsUsed: Object.freeze(Array.from(varsUsed).sort()),
    test: (ctx) => Boolean(root.fn(ctx)),
  });
}
