/**
 * expr_eval.mjs — Safe Deterministic Pure-Math AST Compiler for Self-Describing .koe (@reduce)
 * 100% clean-room pure JavaScript, zero dependencies, ZERO eval() / ZERO new Function().
 *
 * Supports:
 *   - Numbers with optional physical unit suffixes: 295Hz, 120ms, +1.5erb, -3.5dB, +4st
 *   - Arithmetic & power: +, -, *, /, %, ^ (right-associative power)
 *   - Comparisons & ternary: <, <=, >, >=, ==, !=, cond ? exprA : exprB
 *   - Built-in acoustic & math functions:
 *       min, max, abs, clamp, lerp, smoothstep, sin, cos, exp, sqrt, pow, log2, log10,
 *       erb(hz), hz(erbVal), bump(fHz, centerHz, widthErb, gainDb), mtof(midiNote)
 */

import { hzToErb, erbToHz } from './koe_codec.mjs';

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

const BUILTIN_FUNCS = Object.freeze({
  min: (...a) => Math.min(...a),
  max: (...a) => Math.max(...a),
  abs: x => Math.abs(x),
  sin: x => Math.sin(x),
  cos: x => Math.cos(x),
  exp: x => Math.exp(clamp(x, -60, 60)),
  sqrt: x => Math.sqrt(Math.max(0.0, x)),
  pow: (a, b) => Math.pow(a, b),
  log2: x => Math.log2(Math.max(1e-12, x)),
  log10: x => Math.log10(Math.max(1e-12, x)),
  clamp: (x, lo, hi) => clamp(x, lo, hi),
  lerp: (a, b, t) => a + (b - a) * clamp(t, 0.0, 1.0),
  smoothstep: (e0, e1, x) => {
    const t = clamp((x - e0) / Math.max(1e-9, e1 - e0), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
  },
  erb: f => hzToErb(Math.max(1.0, f)),
  hz: e => erbToHz(Math.max(0.0, e)),
  mtof: midi => 440.0 * Math.pow(2.0, (midi - 69.0) / 12.0),
  bump: (fHz, centerHz, widthErb, gainDb) => {
    const d = (hzToErb(Math.max(20.0, fHz)) - hzToErb(Math.max(20.0, centerHz))) / Math.max(0.2, widthErb);
    return gainDb * Math.exp(-0.5 * d * d);
  }
});

export function tokenizeExpr(src) {
  const tokens = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }

    // Two-character operators
    const two = src.slice(i, i + 2);
    if (['<=', '>=', '==', '!='].includes(two)) {
      tokens.push({ type: 'op', val: two });
      i += 2; continue;
    }

    // Single-character operators & punctuation
    if ('+-*/%^()?,:<>'.includes(ch)) {
      tokens.push({ type: 'op', val: ch });
      i++; continue;
    }

    // Numeric literal with optional unit suffix (Hz, ms, s, erb, dB, st)
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      const m = src.slice(i).match(/^(\d+\.?\d*|\.\d+)(?:([a-zA-Z]+))?/);
      if (m) {
        let num = parseFloat(m[1]);
        const unit = (m[2] || '').toLowerCase();
        if (unit === 'khz') num *= 1000.0;
        tokens.push({ type: 'num', val: num, unit });
        i += m[0].length;
        continue;
      }
    }

    // Identifier
    if (/[a-zA-Z_\u3040-\u30ff\u4e00-\u9faf]/.test(ch)) {
      const m = src.slice(i).match(/^[a-zA-Z0-9_\u3040-\u30ff\u4e00-\u9faf]+/);
      if (m) {
        tokens.push({ type: 'id', val: m[0] });
        i += m[0].length;
        continue;
      }
    }

    throw new Error(`Unexpected character "${ch}" in @reduce expression: ${src}`);
  }
  tokens.push({ type: 'eof', val: '' });
  return tokens;
}

/**
 * Compile a mathematical expression string into a fast AST evaluator function: (env) => number
 */
export function compileExpr(exprText) {
  const tokens = tokenizeExpr(String(exprText || '0'));
  let pos = 0;

  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  function parseTernary() {
    const cond = parseComparison();
    if (peek().type === 'op' && peek().val === '?') {
      next();
      const onTrue = parseTernary();
      if (peek().type !== 'op' || peek().val !== ':') {
        throw new Error(`Expected ':' in ternary expression: ${exprText}`);
      }
      next();
      const onFalse = parseTernary();
      return env => (cond(env) !== 0 ? onTrue(env) : onFalse(env));
    }
    return cond;
  }

  function parseComparison() {
    let left = parseAddSub();
    while (peek().type === 'op' && ['<', '<=', '>', '>=', '==', '!='].includes(peek().val)) {
      const op = next().val;
      const right = parseAddSub();
      const prev = left;
      if (op === '<') left = env => (prev(env) < right(env) ? 1 : 0);
      else if (op === '<=') left = env => (prev(env) <= right(env) ? 1 : 0);
      else if (op === '>') left = env => (prev(env) > right(env) ? 1 : 0);
      else if (op === '>=') left = env => (prev(env) >= right(env) ? 1 : 0);
      else if (op === '==') left = env => (Math.abs(prev(env) - right(env)) < 1e-7 ? 1 : 0);
      else left = env => (Math.abs(prev(env) - right(env)) >= 1e-7 ? 1 : 0);
    }
    return left;
  }

  function parseAddSub() {
    let left = parseMulDiv();
    while (peek().type === 'op' && (peek().val === '+' || peek().val === '-')) {
      const op = next().val;
      const right = parseMulDiv();
      const prev = left;
      left = op === '+' ? (env => prev(env) + right(env)) : (env => prev(env) - right(env));
    }
    return left;
  }

  function parseMulDiv() {
    let left = parseUnary();
    while (peek().type === 'op' && (peek().val === '*' || peek().val === '/' || peek().val === '%')) {
      const op = next().val;
      const right = parseUnary();
      const prev = left;
      if (op === '*') left = env => prev(env) * right(env);
      else if (op === '/') left = env => {
        const d = right(env);
        return Math.abs(d) < 1e-12 ? 0.0 : prev(env) / d;
      };
      else left = env => {
        const d = right(env);
        return Math.abs(d) < 1e-12 ? 0.0 : prev(env) % d;
      };
    }
    return left;
  }

  function parseUnary() {
    if (peek().type === 'op' && peek().val === '+') {
      next();
      return parseUnary();
    }
    if (peek().type === 'op' && peek().val === '-') {
      next();
      const inner = parseUnary();
      return env => -inner(env);
    }
    return parsePower();
  }

  function parsePower() {
    const base = parsePrimary();
    if (peek().type === 'op' && peek().val === '^') {
      next();
      const expNode = parseUnary(); // right-associative
      return env => {
        const b = base(env), e = expNode(env);
        if (b < 0 && Math.floor(e) !== e) return 0.0;
        const r = Math.pow(b, e);
        return Number.isFinite(r) ? r : 0.0;
      };
    }
    return base;
  }

  function parsePrimary() {
    const tok = peek();
    if (tok.type === 'num') {
      next();
      const v = tok.val;
      return () => v;
    }
    if (tok.type === 'id') {
      next();
      const name = tok.val;
      if (name === 'pi' || name === 'PI') return () => Math.PI;
      if (peek().type === 'op' && peek().val === '(') {
        next(); // consume '('
        const args = [];
        if (!(peek().type === 'op' && peek().val === ')')) {
          args.push(parseTernary());
          while (peek().type === 'op' && peek().val === ',') {
            next();
            args.push(parseTernary());
          }
        }
        if (peek().type !== 'op' || peek().val !== ')') {
          throw new Error(`Unclosed '(' in function call ${name}(): ${exprText}`);
        }
        next();
        const fn = BUILTIN_FUNCS[name];
        if (!fn) throw new Error(`Unknown function "${name}()" in @reduce`);
        return env => {
          const vals = new Array(args.length);
          for (let i = 0; i < args.length; i++) vals[i] = args[i](env);
          const r = fn(...vals);
          return Number.isFinite(r) ? r : 0.0;
        };
      }
      return env => {
        const v = env[name];
        return typeof v === 'number' && Number.isFinite(v) ? v : 0.0;
      };
    }
    if (tok.type === 'op' && tok.val === '(') {
      next();
      const inner = parseTernary();
      if (peek().type !== 'op' || peek().val !== ')') {
        throw new Error(`Unclosed '(' in expression: ${exprText}`);
      }
      next();
      return inner;
    }
    throw new Error(`Unexpected token "${tok.val}" in @reduce expression: ${exprText}`);
  }

  const root = parseTernary();
  if (peek().type !== 'eof') {
    throw new Error(`Trailing token "${peek().val}" in @reduce expression: ${exprText}`);
  }
  return root;
}
