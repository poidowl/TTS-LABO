/**
 * GBC v1 — Compact Fixed-Width Register Operator Bytecode VM, Evolutionary Forge & Decompiler.
 *
 * Two-tier law discovery:
 *   - Search / Forge tier : 32-bit unsigned register instructions (`Uint32Array`)
 *                           `[op:8 | dst:8 | srcA:8 | srcB:8]` + quantized `i16` constants
 *                           (scale 1/256). Fast, zero string parsing during evolution.
 *   - Readable Audit tier : Deterministic decompiler lifts every winning bytecode program
 *                           back into exact zero-`eval` `genesis.lawbook.v1` symbolic ASTs
 *                           that pass all 5 Anti-Goodhart gates (`auditLawBook`, Train+MDL,
 *                           Holdout, Domain Falsifiers).
 *
 * Register Map (32 f64 registers per rule step):
 *   0..15  : Read-only input feature registers
 *   16..23 : Read-only quantized constant registers (`i16 / 256`)
 *   24..27 : Scratch work registers (zeroed each step; reg 24 is default output if last dst not set)
 *   28..31 : Causal 1-step state/hysteresis registers (strictly t-1 -> t, reset at t = 0)
 */

import { LAWBOOK_SCHEMA, LawBook, LawRule, auditLawBook } from "./core.mjs";

export const GBC_SCHEMA = "genesis.gbc.v1";
export const GBC_MAGIC = 0x31434247; // "GBC1" LE
export const GBC_MAX_INSNS = 24;
export const GBC_MAX_CONSTS = 8;
export const GBC_CONST_SCALE = 256.0;
export const GBC_N_REGS = 32;

export const GBC_OP = Object.freeze({
  MOV: 0,
  ADD: 1,
  SUB: 2,
  MUL: 3,
  DIV_SAFE: 4,
  NEG: 5,
  ABS: 6,
  MIN: 7,
  MAX: 8,
  POS_GATE: 9,
  NEG_GATE: 10,
  SMOOTH_SAT: 11,
  DIFF_PREV: 12,
  EMA_PREV: 13,
});

const OP_NAMES = Object.freeze(
  Object.fromEntries(Object.entries(GBC_OP).map(([k, v]) => [v, k])),
);

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const fmtNum = (n) => {
  if (!Number.isFinite(n)) return "0";
  const r = Number(n.toFixed(4));
  return Object.is(r, -0) ? "0" : String(r);
};

export function packInsn(op, dst, srcA = 0, srcB = 0) {
  return (((op & 255) << 24) | ((dst & 255) << 16) | ((srcA & 255) << 8) | (srcB & 255)) >>> 0;
}

export function unpackInsn(word) {
  return {
    op: (word >>> 24) & 255,
    dst: (word >>> 16) & 255,
    srcA: (word >>> 8) & 255,
    srcB: word & 255,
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
 * Create a clean `GBC` rule program object.
 */
export function createGbcProgram({
  id = "gbc_0",
  generator,
  insns,
  consts = [],
  outReg = 24,
  featureNames = [],
}) {
  const insnArr = insns instanceof Uint32Array ? Uint32Array.from(insns) : Uint32Array.from(insns ?? []);
  if (insnArr.length === 0 || insnArr.length > GBC_MAX_INSNS) {
    throw new RangeError(`GBC program must have 1..${GBC_MAX_INSNS} instructions`);
  }
  const constArr = new Int16Array(GBC_MAX_CONSTS);
  for (let i = 0; i < Math.min(GBC_MAX_CONSTS, consts.length); i++) {
    constArr[i] = clamp(Math.round(consts[i]), -32767, 32767);
  }
  return {
    schema: GBC_SCHEMA,
    id: String(id),
    generator: String(generator),
    outReg: clamp(outReg, 24, 31),
    insns: insnArr,
    consts: constArr,
    featureNames: Array.from(featureNames),
    byteLength: 8 + constArr.byteLength + insnArr.byteLength,
  };
}

/**
 * Serialize a single `GBC` rule program to compact raw bytes:
 *   magic("GBC1":4) | insnCount(u8) | outReg(u8) | genLen(u8) | reserved(u8)
 *   | genBytes | consts(8 * i16 LE = 16 B) | insns(n * u32 LE)
 */
export function serializeGbcProgram(prog) {
  const genBytes = Buffer.from(prog.generator, "utf8");
  const total = 8 + genBytes.length + GBC_MAX_CONSTS * 2 + prog.insns.length * 4;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, GBC_MAGIC, true);
  out[4] = prog.insns.length;
  out[5] = prog.outReg;
  out[6] = genBytes.length;
  out[7] = 0;
  out.set(genBytes, 8);
  let off = 8 + genBytes.length;
  for (let i = 0; i < GBC_MAX_CONSTS; i++) {
    dv.setInt16(off + i * 2, prog.consts[i], true);
  }
  off += GBC_MAX_CONSTS * 2;
  for (let i = 0; i < prog.insns.length; i++) {
    dv.setUint32(off + i * 4, prog.insns[i], true);
  }
  return out;
}

export function deserializeGbcProgram(bytes, featureNames = []) {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u.length < 24) throw new Error("Truncated GBC program");
  const dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
  if (dv.getUint32(0, true) !== GBC_MAGIC) throw new Error("Invalid GBC magic");
  const nInsns = u[4];
  const outReg = u[5];
  const genLen = u[6];
  const gen = Buffer.from(u.subarray(8, 8 + genLen)).toString("utf8");
  let off = 8 + genLen;
  const consts = new Int16Array(GBC_MAX_CONSTS);
  for (let i = 0; i < GBC_MAX_CONSTS; i++) consts[i] = dv.getInt16(off + i * 2, true);
  off += GBC_MAX_CONSTS * 2;
  const insns = new Uint32Array(nInsns);
  for (let i = 0; i < nInsns; i++) insns[i] = dv.getUint32(off + i * 4, true);
  return createGbcProgram({ generator: gen, insns, consts, outReg, featureNames });
}

/**
 * Create a reusable stateful VM execution context (zero allocations per step).
 */
export function createGbcVmState() {
  return {
    regs: new Float64Array(GBC_N_REGS),
    prevFeat: new Float64Array(16),
    emaState: new Float64Array(GBC_N_REGS),
    hasPrev: false,
  };
}

export function resetGbcVmState(vm) {
  vm.regs.fill(0);
  vm.prevFeat.fill(0);
  vm.emaState.fill(0);
  vm.hasPrev = false;
}

/**
 * Execute one causal step of a `GBC` register program.
 * `featVec` holds up to 16 numeric feature values indexed matching `featureNames`.
 */
export function execGbcStep(prog, featVec, vm, minOut = -16.0, maxOut = 16.0) {
  const r = vm.regs;
  const nF = Math.min(16, featVec.length);
  for (let i = 0; i < nF; i++) r[i] = Number.isFinite(featVec[i]) ? featVec[i] : 0.0;
  for (let i = nF; i < 16; i++) r[i] = 0.0;
  for (let i = 0; i < GBC_MAX_CONSTS; i++) r[16 + i] = prog.consts[i] / GBC_CONST_SCALE;
  r[24] = 0;
  r[25] = 0;
  r[26] = 0;
  r[27] = 0;

  const insns = prog.insns;
  for (let pc = 0; pc < insns.length; pc++) {
    const word = insns[pc];
    const op = (word >>> 24) & 255;
    const dstRaw = (word >>> 16) & 255;
    const dst = dstRaw >= 24 && dstRaw < 32 ? dstRaw : 24;
    const sA = (word >>> 8) & 31;
    const sB = word & 31;
    const a = r[sA];
    const b = r[sB];
    let val = 0;
    switch (op) {
      case GBC_OP.MOV: val = a; break;
      case GBC_OP.ADD: val = a + b; break;
      case GBC_OP.SUB: val = a - b; break;
      case GBC_OP.MUL: val = a * b; break;
      case GBC_OP.DIV_SAFE: val = a / Math.max(0.05, Math.abs(b)); break;
      case GBC_OP.NEG: val = -a; break;
      case GBC_OP.ABS: val = Math.abs(a); break;
      case GBC_OP.MIN: val = a < b ? a : b; break;
      case GBC_OP.MAX: val = a > b ? a : b; break;
      case GBC_OP.POS_GATE: val = a > 0 ? b : 0; break;
      case GBC_OP.NEG_GATE: val = a <= 0 ? b : 0; break;
      case GBC_OP.SMOOTH_SAT: val = a / (1 + Math.abs(a)); break;
      case GBC_OP.DIFF_PREV: {
        const idx = sA & 15;
        val = vm.hasPrev ? r[idx] - vm.prevFeat[idx] : 0;
        break;
      }
      case GBC_OP.EMA_PREV: {
        val = 0.5 * vm.emaState[dst] + 0.5 * a;
        vm.emaState[dst] = val;
        break;
      }
      default: val = 0; break;
    }
    r[dst] = Number.isFinite(val) ? clamp(val, -500, 500) : 0;
  }

  for (let i = 0; i < nF; i++) vm.prevFeat[i] = r[i];
  vm.hasPrev = true;
  return clamp(r[prog.outReg], minOut, maxOut);
}

/**
 * Human-readable disassembly listing (for inspection / debugging).
 */
export function disassembleGbc(prog) {
  const regName = (idx) => {
    if (idx < 16) return prog.featureNames[idx] ?? `f${idx}`;
    if (idx < 24) return `c${idx - 16}(${fmtNum(prog.consts[idx - 16] / GBC_CONST_SCALE)})`;
    return `r${idx}`;
  };
  const lines = [];
  for (let pc = 0; pc < prog.insns.length; pc++) {
    const { op, dst, srcA, srcB } = unpackInsn(prog.insns[pc]);
    const name = OP_NAMES[op] ?? `OP${op}`;
    if (op === GBC_OP.MOV || op === GBC_OP.NEG || op === GBC_OP.ABS || op === GBC_OP.SMOOTH_SAT || op === GBC_OP.DIFF_PREV || op === GBC_OP.EMA_PREV) {
      lines.push(`${pc}: ${regName(dst)} = ${name} ${regName(srcA)}`);
    } else {
      lines.push(`${pc}: ${regName(dst)} = ${name} ${regName(srcA)}, ${regName(srcB)}`);
    }
  }
  lines.push(`RET ${regName(prog.outReg)}`);
  return lines;
}

function isSimpleAtom(s) {
  return /^-?\d+(?:\.\d+)?$/.test(s) || /^[A-Za-z_][A-Za-z0-9_]*$/.test(s);
}

function simplifyMul(a, b) {
  if (a === "0" || b === "0") return "0";
  if (a === "1") return b;
  if (b === "1") return a;
  if (a === "-1") return isSimpleAtom(b) && !b.startsWith("-") ? `-${b}` : `(-${b})`;
  if (b === "-1") return isSimpleAtom(a) && !a.startsWith("-") ? `-${a}` : `(-${a})`;
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return fmtNum(na * nb);
  return `(${a}*${b})`;
}

function simplifyAdd(a, b) {
  if (a === "0") return b;
  if (b === "0") return a;
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return fmtNum(na + nb);
  return `(${a}+${b})`;
}

function simplifySub(a, b) {
  if (b === "0") return a;
  if (a === "0") return isSimpleAtom(b) && !b.startsWith("-") ? `-${b}` : `(-${b})`;
  if (a === b) return "0";
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return fmtNum(na - nb);
  return `(${a}-${b})`;
}

/**
 * Deterministic Decompiler: lifts a `GBC` register program into an exact zero-`eval`
 * `LawRule` symbolic specification (`{ id, generator, when, expr, source }`).
 */
export function decompileGbcRule(prog) {
  const sym = new Array(GBC_N_REGS).fill("0");
  for (let i = 0; i < 16; i++) sym[i] = prog.featureNames[i] ?? `f${i}`;
  for (let i = 0; i < GBC_MAX_CONSTS; i++) sym[16 + i] = fmtNum(prog.consts[i] / GBC_CONST_SCALE);
  let usesStateful = false;

  for (let pc = 0; pc < prog.insns.length; pc++) {
    const { op, dst: dstRaw, srcA, srcB } = unpackInsn(prog.insns[pc]);
    const dst = dstRaw >= 24 && dstRaw < 32 ? dstRaw : 24;
    const A = sym[srcA & 31] ?? "0";
    const B = sym[srcB & 31] ?? "0";
    switch (op) {
      case GBC_OP.MOV: sym[dst] = A; break;
      case GBC_OP.ADD: sym[dst] = simplifyAdd(A, B); break;
      case GBC_OP.SUB: sym[dst] = simplifySub(A, B); break;
      case GBC_OP.MUL: sym[dst] = simplifyMul(A, B); break;
      case GBC_OP.DIV_SAFE: sym[dst] = `(${A}/max(0.05,abs(${B})))`; break;
      case GBC_OP.NEG: {
        const na = Number(A);
        sym[dst] = Number.isFinite(na) ? fmtNum(-na) : `(-${A})`;
        break;
      }
      case GBC_OP.ABS: {
        const na = Number(A);
        sym[dst] = Number.isFinite(na) ? fmtNum(Math.abs(na)) : `abs(${A})`;
        break;
      }
      case GBC_OP.MIN: sym[dst] = `min(${A},${B})`; break;
      case GBC_OP.MAX: sym[dst] = `max(${A},${B})`; break;
      case GBC_OP.POS_GATE: {
        const na = Number(A);
        if (Number.isFinite(na)) sym[dst] = na > 0 ? B : "0";
        else sym[dst] = `(step(${A})*${B})`;
        break;
      }
      case GBC_OP.NEG_GATE: {
        const na = Number(A);
        if (Number.isFinite(na)) sym[dst] = na <= 0 ? B : "0";
        else sym[dst] = `((1-step(${A}))*${B})`;
        break;
      }
      case GBC_OP.SMOOTH_SAT: sym[dst] = `(${A}/(1+abs(${A})))`; break;
      case GBC_OP.DIFF_PREV: {
        usesStateful = true;
        const fname = prog.featureNames[srcA & 15] ?? `f${srcA & 15}`;
        sym[dst] = `d_${fname}`;
        break;
      }
      case GBC_OP.EMA_PREV: {
        usesStateful = true;
        const fname = prog.featureNames[srcA & 15] ?? `f${srcA & 15}`;
        sym[dst] = `ema_${fname}`;
        break;
      }
      default: sym[dst] = "0"; break;
    }
  }

  // Strip outer redundant parens when safe
  let expr = sym[prog.outReg] ?? "0";
  while (expr.startsWith("(") && expr.endsWith(")")) {
    let depth = 0;
    let wraps = true;
    for (let i = 0; i < expr.length - 1; i++) {
      if (expr[i] === "(") depth++;
      else if (expr[i] === ")") depth--;
      if (depth === 0) {
        wraps = false;
        break;
      }
    }
    if (!wraps) break;
    expr = expr.slice(1, -1);
  }

  return {
    id: prog.id,
    generator: prog.generator,
    when: "true",
    expr,
    hypothesis: usesStateful
      ? `Decompiled causal stateful GBC bytecode (${prog.byteLength} B)`
      : `Decompiled GBC operator bytecode (${prog.byteLength} B)`,
    source: "gbc_decompiled",
    stateful: usesStateful,
  };
}

/**
 * Decompile a list of `GBC` rule programs into a full audited `genesis.lawbook.v1` `LawBook`.
 */
export function decompileGbcToLawBook(domainName, programs, metadata = {}) {
  const rules = programs.map((prog, idx) => {
    const d = decompileGbcRule(prog);
    return new LawRule({
      id: d.id || `gbc_${idx + 1}`,
      generator: d.generator,
      when: d.when,
      expr: d.expr,
      hypothesis: d.hypothesis,
      source: d.source,
    });
  });
  return new LawBook({
    domain: domainName,
    description: `Decompiled from ${programs.length} GBC v1 register bytecode program(s)`,
    rules,
    metadata: {
      schemaTier: "two_tier_gbc_decompiled",
      bytecodeBytes: programs.reduce((s, p) => s + p.byteLength, 0),
      ...metadata,
    },
  });
}

/**
 * Compile simple readable linear/constant/gated `LawBook` rules into compact `GBC` bytecode.
 */
export function compileSimpleRuleToGbc(rule, featureNames) {
  const fMap = new Map(featureNames.map((n, i) => [n, i]));
  const expr = String(rule.expr ?? "").trim();
  const when = String(rule.when ?? "true").trim();
  const consts = new Int16Array(GBC_MAX_CONSTS);
  let cIdx = 0;
  const addConst = (v) => {
    const idx = Math.min(GBC_MAX_CONSTS - 1, cIdx++);
    consts[idx] = clamp(Math.round(v * GBC_CONST_SCALE), -32767, 32767);
    return 16 + idx;
  };
  const insns = [];

  // Constant rule
  const cOnly = expr.match(/^(-?\d+(?:\.\d+)?)$/);
  if (cOnly) {
    const cReg = addConst(Number(cOnly[1]));
    insns.push(packInsn(GBC_OP.MOV, 24, cReg, 0));
  } else {
    // Linear c * f or f
    const lin = expr.match(/^\(?(-?\d+(?:\.\d+)?)\s*\*\s*([A-Za-z_][A-Za-z0-9_]*)\)?$/);
    if (lin && fMap.has(lin[2])) {
      const cReg = addConst(Number(lin[1]));
      insns.push(packInsn(GBC_OP.MUL, 24, cReg, fMap.get(lin[2])));
    } else if (fMap.has(expr)) {
      insns.push(packInsn(GBC_OP.MOV, 24, fMap.get(expr), 0));
    } else {
      const bi = expr.match(/^\(?(-?\d+(?:\.\d+)?)\s*\*\s*([A-Za-z_][A-Za-z0-9_]*)\s*\*\s*([A-Za-z_][A-Za-z0-9_]*)\)?$/);
      if (bi && fMap.has(bi[2]) && fMap.has(bi[3])) {
        const cReg = addConst(Number(bi[1]));
        insns.push(packInsn(GBC_OP.MUL, 25, fMap.get(bi[2]), fMap.get(bi[3])));
        insns.push(packInsn(GBC_OP.MUL, 24, cReg, 25));
      } else {
        throw new Error(`Unsupported expr pattern for simple GBC compiler: ${expr}`);
      }
    }
  }

  const whenPos = when.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*>\s*0$/);
  if (whenPos && fMap.has(whenPos[1])) {
    insns.push(packInsn(GBC_OP.POS_GATE, 24, fMap.get(whenPos[1]), 24));
  }
  return createGbcProgram({
    id: rule.id,
    generator: rule.generator,
    insns,
    consts,
    outReg: 24,
    featureNames,
  });
}

function randomCandidateProgram(domain, genName, featureNames, rng, roundIdx) {
  const nF = Math.min(16, featureNames.length);
  const fIdx = () => Math.floor(rng() * nF);
  const gen = domain.generators[genName];
  const mag = Math.min(12, Math.max(0.5, Math.max(Math.abs(gen.min), Math.abs(gen.max)) * 0.5));
  const randConst = () => {
    const raw = (rng() * 2 - 1) * mag;
    return clamp(Math.round(raw * 4) / 4 * GBC_CONST_SCALE, -32767, 32767);
  };
  const consts = new Int16Array(GBC_MAX_CONSTS);
  consts[0] = randConst();
  consts[1] = randConst();
  if (consts[0] === 0) consts[0] = Math.round(0.5 * GBC_CONST_SCALE);

  const shape = Math.floor(rng() * 6);
  const insns = [];
  const fa = fIdx();
  const fb = fIdx();

  if (shape === 0) {
    // Pure constant law
    insns.push(packInsn(GBC_OP.MOV, 24, 16, 0));
  } else if (shape === 1) {
    // Linear law: c0 * fa
    insns.push(packInsn(GBC_OP.MUL, 24, 16, fa));
  } else if (shape === 2) {
    // Gated constant: when fa > 0: c0
    insns.push(packInsn(GBC_OP.POS_GATE, 24, fa, 16));
  } else if (shape === 3) {
    // Gated linear: when fa > 0: c0 * fb
    insns.push(packInsn(GBC_OP.MUL, 25, 16, fb));
    insns.push(packInsn(GBC_OP.POS_GATE, 24, fa, 25));
  } else if (shape === 4) {
    // Bilinear interaction: c0 * fa * fb
    insns.push(packInsn(GBC_OP.MUL, 25, fa, fb));
    insns.push(packInsn(GBC_OP.MUL, 24, 16, 25));
  } else {
    // Smooth saturated proportional control: c0 * (fa / (1 + |fa|))
    insns.push(packInsn(GBC_OP.SMOOTH_SAT, 25, fa, 0));
    insns.push(packInsn(GBC_OP.MUL, 24, 16, 25));
  }
  return createGbcProgram({
    id: `gbc_r${roundIdx}`,
    generator: genName,
    insns,
    consts,
    outReg: 24,
    featureNames,
  });
}

function mutateProgram(prog, rng, domain) {
  const gen = domain.generators[prog.generator];
  const mag = Math.min(12, Math.max(0.5, Math.max(Math.abs(gen.min), Math.abs(gen.max)) * 0.65));
  const consts = Int16Array.from(prog.consts);
  const delta = Math.round(((rng() * 2 - 1) * mag * 0.45) * GBC_CONST_SCALE);
  consts[0] = clamp(consts[0] + delta, -32767, 32767);
  if (rng() < 0.35) consts[0] = -consts[0];
  return createGbcProgram({
    id: prog.id,
    generator: prog.generator,
    insns: Uint32Array.from(prog.insns),
    consts,
    outReg: prog.outReg,
    featureNames: prog.featureNames,
  });
}

/**
 * Evolutionary Register Bytecode Discovery (`GBC v1` -> Decompiled `genesis.lawbook.v1`).
 *
 * Searches directly in compact `Uint32Array` register bytecode space with tournament
 * mutation & coordinate constant tuning, then lifts every candidate through the exact
 * 5-stage Anti-Goodhart sieve (`auditLawBook`, Train+MDL, Holdout, Domain Falsifiers).
 */
export function discoverBytecodeLaws(domain, episodes, opts = {}) {
  const train = episodes.train ?? [];
  const holdout = episodes.holdout ?? [];
  const rounds = opts.rounds ?? 4;
  const populationPerRound = opts.populationPerRound ?? 24;
  const maxRules = opts.maxRules ?? 6;
  const minGain = opts.minGain ?? 0.008;
  const mdlWeight = opts.mdlWeight ?? 0.004;
  const rng = makeXoshiro(opts.seed ?? 108);

  const featureNames = domain.features.map((f) => f.name);
  const genNames = Object.keys(domain.generators);

  const evalBook = (lb, eps) => {
    const results = eps.map((ep) => domain.evaluateEpisode(lb, ep, { fast: false }));
    const meanLoss = results.length
      ? results.reduce((s, r) => s + r.loss, 0) / results.length
      : 0;
    return { meanLoss, results };
  };

  const runFalsifiers = (lb, eps, sp) => {
    const failedIds = [];
    for (const f of domain.falsifiers) {
      const ok = Boolean(f.check(lb, eps, sp)?.ok);
      if (!ok) failedIds.push(f.id);
    }
    return { ok: failedIds.length === 0, failedIds };
  };

  let curPrograms = [];
  let curBook = LawBook.empty(domain.name);
  let baseTrain = evalBook(curBook, train);
  let baseHoldout = holdout.length ? evalBook(curBook, holdout) : { meanLoss: 0, results: [] };
  const initialTrainLoss = baseTrain.meanLoss;
  const initialHoldoutLoss = baseHoldout.meanLoss;
  const history = [];

  for (let round = 1; round <= rounds && curPrograms.length < maxRules; round++) {
    let best = null;

    // 1. Random bytecode population
    const pop = [];
    for (let i = 0; i < populationPerRound; i++) {
      const genName = genNames[i % genNames.length];
      pop.push(randomCandidateProgram(domain, genName, featureNames, rng, round));
    }

    // 2. Evaluate fast on train in bytecode-decompiled space
    for (const cand of pop) {
      let rule;
      try {
        const d = decompileGbcRule(cand);
        rule = new LawRule({ ...d, id: `gbc_${round}` });
        rule.compile(domain);
      } catch {
        continue;
      }
      const nextBook = curBook.append(rule);
      if (!auditLawBook(nextBook.toJSON()).ok) continue;
      let tr;
      try {
        tr = evalBook(nextBook, train);
      } catch {
        continue;
      }
      const gain = baseTrain.meanLoss - tr.meanLoss;
      if (Number.isFinite(gain) && (!best || gain > best.gain)) {
        best = { prog: cand, rule, nextBook, tr, gain };
      }
    }

    if (!best) {
      history.push({ round, accepted: false, reason: "no_improving_candidate" });
      continue;
    }

    // 3. Coordinate mutation refinement on the winning bytecode buffer
    for (let m = 0; m < 12; m++) {
      const mutated = mutateProgram(best.prog, rng, domain);
      try {
        const d = decompileGbcRule(mutated);
        const r = new LawRule({ ...d, id: `gbc_${round}` });
        r.compile(domain);
        const nb = curBook.append(r);
        if (!auditLawBook(nb.toJSON()).ok) continue;
        const tr = evalBook(nb, train);
        const gain = baseTrain.meanLoss - tr.meanLoss;
        if (Number.isFinite(gain) && gain > best.gain) {
          best = { prog: mutated, rule: r, nextBook: nb, tr, gain };
        }
      } catch {
        // Ignore invalid mutant
      }
    }

    // 4. Full 5-stage Anti-Goodhart sieve
    const compiled = best.rule.compile(domain);
    const threshold = minGain + mdlWeight * compiled.totalComplexity;
    if (best.gain < threshold) {
      history.push({ round, accepted: false, reason: `train_mdl (${best.gain.toFixed(4)} < ${threshold.toFixed(4)})` });
      continue;
    }
    const ho = holdout.length ? evalBook(best.nextBook, holdout) : { meanLoss: 0, results: [] };
    const hoGain = baseHoldout.meanLoss - ho.meanLoss;
    if (holdout.length > 0 && (!Number.isFinite(hoGain) || hoGain <= 0)) {
      history.push({ round, accepted: false, reason: `holdout_regressed (${hoGain.toFixed(4)})` });
      continue;
    }
    const trFals = runFalsifiers(best.nextBook, train, best.tr);
    const hoFals = holdout.length ? runFalsifiers(best.nextBook, holdout, ho) : { ok: true, failedIds: [] };
    if (!trFals.ok || !hoFals.ok) {
      history.push({
        round,
        accepted: false,
        reason: `falsifier (${[...trFals.failedIds, ...hoFals.failedIds].join(",")})`,
      });
      continue;
    }

    curPrograms.push({ ...best.prog, id: `gbc_${curPrograms.length + 1}` });
    curBook = decompileGbcToLawBook(domain.name, curPrograms, {
      discoveryEngine: "gbc_evolutionary_vm",
      rounds,
    });
    baseTrain = evalBook(curBook, train);
    baseHoldout = holdout.length ? evalBook(curBook, holdout) : { meanLoss: 0, results: [] };
    history.push({
      round,
      accepted: true,
      id: curPrograms.at(-1).id,
      bytes: curPrograms.at(-1).byteLength,
      decompiled: best.rule.expr,
      generator: best.rule.generator,
      trainLoss: Number(baseTrain.meanLoss.toFixed(5)),
      holdoutLoss: Number(baseHoldout.meanLoss.toFixed(5)),
    });
  }

  const finalTrainFals = runFalsifiers(curBook, train, baseTrain);
  const finalHoldoutFals = holdout.length ? runFalsifiers(curBook, holdout, baseHoldout) : { ok: true, failedIds: [] };
  const audit = auditLawBook(curBook.toJSON());

  return {
    schema: GBC_SCHEMA,
    domain: domain.name,
    programs: curPrograms,
    totalBytecodeBytes: curPrograms.reduce((s, p) => s + p.byteLength, 0),
    lawBook: curBook,
    audit,
    baseline: {
      trainLoss: Number(initialTrainLoss.toFixed(5)),
      holdoutLoss: Number(initialHoldoutLoss.toFixed(5)),
    },
    final: {
      trainLoss: Number(baseTrain.meanLoss.toFixed(5)),
      holdoutLoss: Number(baseHoldout.meanLoss.toFixed(5)),
      trainFalsifiers: finalTrainFals,
      holdoutFalsifiers: finalHoldoutFals,
    },
    history,
  };
}
