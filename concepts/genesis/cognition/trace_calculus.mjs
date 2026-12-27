/**
 * Dynamic Multi-File JS Execution-Path Instrumenter & Quotient Spine Calculus.
 *
 * Zero-dependency source-level instrumentation executing multi-module ESM
 * workspaces inside isolated `node:vm` contexts.
 *
 * Compares three verification regimes across an unlabeled input cohort:
 *   1. `output_only`      — Smoke-output / non-crash checks only (rule OFF).
 *   2. `raw_branch_diff`  — Naive trace comparison: flags any raw branch diff
 *                           (catches bypasses, but explodes false positives on
 *                           legitimate leaf polymorphism inside a unified spine).
 *   3. `quotient_spine`   — Projects traces through the Root Dominator Spine
 *                           quotient homomorphism π_spine(τ(x)): flags inputs
 *                           that bypass a majority dominator authority into a
 *                           parallel shadow authority or silent empty success,
 *                           while quotienting out downstream leaf polymorphism
 *                           (high recall AND IDEAL_FP == 0).
 */

import path from "node:path";
import vm from "node:vm";

const JS_KEYWORDS = new Set([
  "if",
  "else",
  "for",
  "while",
  "do",
  "switch",
  "case",
  "catch",
  "try",
  "finally",
  "return",
  "throw",
  "function",
  "const",
  "let",
  "var",
  "new",
  "typeof",
  "void",
  "delete",
  "in",
  "of",
  "instanceof",
  "await",
  "yield",
  "import",
  "export",
]);

function isIdentChar(ch) {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95 ||
    code === 36
  );
}

function isWhitespace(ch) {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r";
}

function buildLineStarts(code) {
  const starts = [0];
  for (let i = 0; i < code.length; i++) {
    if (code[i] === "\n") starts.push(i + 1);
  }
  return starts;
}

function offsetToLine(lineStarts, offset) {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lineStarts[mid] <= offset) lo = mid + 1;
    else hi = mid - 1;
  }
  return Math.max(1, lo);
}

/**
 * Skip a JS string literal, template literal, or comment starting at `i`.
 * Returns the index immediately after the token, or `-1` if none starts at `i`.
 */
function skipNonCode(code, i) {
  const ch = code[i];
  const next = code[i + 1];

  // Single-line comment
  if (ch === "/" && next === "/") {
    let j = i + 2;
    while (j < code.length && code[j] !== "\n") j++;
    return j;
  }
  // Block comment
  if (ch === "/" && next === "*") {
    let j = i + 2;
    while (j < code.length - 1 && !(code[j] === "*" && code[j + 1] === "/")) j++;
    return Math.min(code.length, j + 2);
  }
  // Quoted string literal
  if (ch === "'" || ch === '"') {
    let j = i + 1;
    while (j < code.length) {
      if (code[j] === "\\") {
        j += 2;
        continue;
      }
      if (code[j] === ch) return j + 1;
      j++;
    }
    return code.length;
  }
  // Template literal (handles nested braces inside ${...})
  if (ch === "`") {
    let j = i + 1;
    while (j < code.length) {
      if (code[j] === "\\") {
        j += 2;
        continue;
      }
      if (code[j] === "`") return j + 1;
      if (code[j] === "$" && code[j + 1] === "{") {
        const endBrace = findMatchingDelim(code, j + 1, "{", "}");
        if (endBrace !== -1) {
          j = endBrace + 1;
          continue;
        }
      }
      j++;
    }
    return code.length;
  }
  return -1;
}

function skipWsAndComments(code, idx) {
  let i = idx;
  while (i < code.length) {
    if (isWhitespace(code[i])) {
      i++;
      continue;
    }
    if (code[i] === "/" && (code[i + 1] === "/" || code[i + 1] === "*")) {
      i = skipNonCode(code, i);
      continue;
    }
    break;
  }
  return i;
}

function findMatchingDelim(code, openIdx, openCh, closeCh) {
  if (code[openIdx] !== openCh) return -1;
  let depth = 0;
  let i = openIdx;
  while (i < code.length) {
    const skipped = skipNonCode(code, i);
    if (skipped !== -1) {
      i = skipped;
      continue;
    }
    if (code[i] === openCh) depth++;
    else if (code[i] === closeCh) {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

function readWord(code, idx) {
  if (!isIdentChar(code[idx]) || (code[idx] >= "0" && code[idx] <= "9")) return null;
  let end = idx + 1;
  while (end < code.length && isIdentChar(code[end])) end++;
  return { word: code.slice(idx, end), start: idx, end };
}

function countSubstantiveOps(bodySource) {
  const ops = bodySource.match(/(===|!==|<=|>=|&&|\|\||\+=|-=|\*=|\/=|=>|[+\-*/%<>?:])/g);
  const calls = bodySource.match(/\b[A-Za-z_$][A-Za-z0-9_$]*\s*\(/g);
  const decls = bodySource.match(/\b(?:const|let|var|return)\b/g);
  return (ops ? ops.length : 0) + (calls ? calls.length : 0) + (decls ? decls.length : 0);
}

function extractCalledIdentifiers(bodySource) {
  const called = [];
  const seen = new Set();
  let i = 0;
  while (i < bodySource.length) {
    const skipped = skipNonCode(bodySource, i);
    if (skipped !== -1) {
      i = skipped;
      continue;
    }
    const w = readWord(bodySource, i);
    if (w) {
      const prevNonWs = (() => {
        let p = w.start - 1;
        while (p >= 0 && isWhitespace(bodySource[p])) p--;
        return p >= 0 ? bodySource[p] : "";
      })();
      const afterWs = skipWsAndComments(bodySource, w.end);
      if (
        bodySource[afterWs] === "(" &&
        prevNonWs !== "." &&
        !JS_KEYWORDS.has(w.word) &&
        !seen.has(w.word)
      ) {
        seen.add(w.word);
        called.push(w.word);
      }
      i = w.end;
      continue;
    }
    i++;
  }
  return called;
}

/**
 * Normalize relative ESM specifiers against the importing workspace file path.
 */
export function normalizeModulePath(fromFile, specifier) {
  const cleanSpec = specifier.replace(/\\/g, "/");
  if (!cleanSpec.startsWith("./") && !cleanSpec.startsWith("../")) {
    return cleanSpec;
  }
  const fromDir = path.posix.dirname(fromFile.replace(/\\/g, "/"));
  const joined = fromDir === "." ? cleanSpec.slice(2) : path.posix.join(fromDir, cleanSpec);
  return joined.replace(/^\.\//, "");
}

/**
 * Parse ES module `import { a, b as c } from "./other.mjs"` mappings.
 */
export function parseModuleImports(file, code) {
  const imports = [];
  const re = /\bimport\s+\{([^}]+)\}\s+from\s+["']([^"']+)["']\s*;?/g;
  let m;
  while ((m = re.exec(code)) !== null) {
    const spec = m[2];
    const targetFile = normalizeModulePath(file, spec);
    const items = m[1]
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((entry) => {
        const asMatch = entry.match(/^([A-Za-z_$][A-Za-z0-9_$]*)\s+as\s+([A-Za-z_$][A-Za-z0-9_$]*)$/);
        if (asMatch) return { imported: asMatch[1], local: asMatch[2] };
        return { imported: entry, local: entry };
      });
    imports.push({
      specifier: spec,
      targetFile,
      items,
      start: m.index,
      end: m.index + m[0].length,
    });
  }
  return imports;
}

function findEnclosingFunction(functions, offset) {
  let best = null;
  for (const fn of functions) {
    if (offset > fn.bodyStart && offset < fn.bodyEnd) {
      if (!best || fn.bodyEnd - fn.bodyStart < best.bodyEnd - best.bodyStart) {
        best = fn;
      }
    }
  }
  return best;
}

/**
 * Parse named functions, `if (...)` branches, and `catch` blocks in a JS module,
 * and produce both the instrumented source and original uninstrumented AST span metadata.
 */
export function instrumentJsModuleSource(file, code) {
  const lineStarts = buildLineStarts(code);
  const functions = [];
  const branches = [];
  const catches = [];
  const edits = [];

  // Pass 1: Discover named function declarations and arrow function bindings
  let i = 0;
  while (i < code.length) {
    const skipped = skipNonCode(code, i);
    if (skipped !== -1) {
      i = skipped;
      continue;
    }
    const w = readWord(code, i);
    if (!w) {
      i++;
      continue;
    }

    // Match: [export] function name(params) { ... }
    if (w.word === "function") {
      let cur = skipWsAndComments(code, w.end);
      const nameTok = readWord(code, cur);
      if (nameTok) {
        cur = skipWsAndComments(code, nameTok.end);
        if (code[cur] === "(") {
          const closeParen = findMatchingDelim(code, cur, "(", ")");
          if (closeParen !== -1) {
            const openBrace = skipWsAndComments(code, closeParen + 1);
            if (code[openBrace] === "{") {
              const closeBrace = findMatchingDelim(code, openBrace, "{", "}");
              if (closeBrace !== -1) {
                const bodySource = code.slice(openBrace + 1, closeBrace);
                functions.push({
                  file,
                  name: nameTok.word,
                  id: `${file}::${nameTok.word}`,
                  line: offsetToLine(lineStarts, w.start),
                  params: code.slice(cur + 1, closeParen).trim(),
                  bodyStart: openBrace,
                  bodyEnd: closeBrace,
                  bodySource,
                  authScore: countSubstantiveOps(bodySource),
                  calledIdentifiers: extractCalledIdentifiers(bodySource),
                });
                i = openBrace + 1;
                continue;
              }
            }
          }
        }
      }
      i = w.end;
      continue;
    }

    // Match: [export] const name = (params) => { ... }
    if (w.word === "const" || w.word === "let") {
      let cur = skipWsAndComments(code, w.end);
      const nameTok = readWord(code, cur);
      if (nameTok) {
        cur = skipWsAndComments(code, nameTok.end);
        if (code[cur] === "=") {
          cur = skipWsAndComments(code, cur + 1);
          if (code[cur] === "(") {
            const closeParen = findMatchingDelim(code, cur, "(", ")");
            if (closeParen !== -1) {
              const arrowPos = skipWsAndComments(code, closeParen + 1);
              if (code[arrowPos] === "=" && code[arrowPos + 1] === ">") {
                const openBrace = skipWsAndComments(code, arrowPos + 2);
                if (code[openBrace] === "{") {
                  const closeBrace = findMatchingDelim(code, openBrace, "{", "}");
                  if (closeBrace !== -1) {
                    const bodySource = code.slice(openBrace + 1, closeBrace);
                    functions.push({
                      file,
                      name: nameTok.word,
                      id: `${file}::${nameTok.word}`,
                      line: offsetToLine(lineStarts, w.start),
                      params: code.slice(cur + 1, closeParen).trim(),
                      bodyStart: openBrace,
                      bodyEnd: closeBrace,
                      bodySource,
                      authScore: countSubstantiveOps(bodySource),
                      calledIdentifiers: extractCalledIdentifiers(bodySource),
                    });
                    i = openBrace + 1;
                    continue;
                  }
                }
              }
            }
          }
        }
      }
      i = w.end;
      continue;
    }

    i = w.end;
  }

  for (const fn of functions) {
    edits.push({
      start: fn.bodyStart + 1,
      end: fn.bodyStart + 1,
      text: ` __trace.enter(${JSON.stringify(file)}, ${JSON.stringify(fn.name)}, ${fn.line});`,
    });
  }

  // Pass 2: Discover `if (...)` branches and `catch` blocks inside named functions
  let brIdx = 0;
  i = 0;
  while (i < code.length) {
    const skipped = skipNonCode(code, i);
    if (skipped !== -1) {
      i = skipped;
      continue;
    }
    const w = readWord(code, i);
    if (!w) {
      i++;
      continue;
    }

    const prevChar = (() => {
      let p = w.start - 1;
      while (p >= 0 && isWhitespace(code[p])) p--;
      return p >= 0 ? code[p] : "";
    })();

    if (w.word === "if" && prevChar !== ".") {
      const openParen = skipWsAndComments(code, w.end);
      if (code[openParen] === "(") {
        const closeParen = findMatchingDelim(code, openParen, "(", ")");
        if (closeParen !== -1) {
          const fn = findEnclosingFunction(functions, w.start);
          if (fn) {
            const branchId = `br_${brIdx++}`;
            const line = offsetToLine(lineStarts, w.start);
            const condSource = code.slice(openParen + 1, closeParen).trim();
            const stmtStart = skipWsAndComments(code, closeParen + 1);
            let statementEndIdx = closeParen + 1;
            if (code[stmtStart] === "{") {
              const stmtClose = findMatchingDelim(code, stmtStart, "{", "}");
              if (stmtClose !== -1) statementEndIdx = stmtClose + 1;
            } else {
              let k = stmtStart;
              while (k < code.length) {
                const sk = skipNonCode(code, k);
                if (sk !== -1) {
                  k = sk;
                  continue;
                }
                if (code[k] === "(") {
                  const cp = findMatchingDelim(code, k, "(", ")");
                  if (cp !== -1) {
                    k = cp + 1;
                    continue;
                  }
                }
                if (code[k] === ";") {
                  statementEndIdx = k + 1;
                  break;
                }
                if (code[k] === "\n") {
                  statementEndIdx = k;
                  break;
                }
                k++;
              }
            }
            const afterStmt = skipWsAndComments(code, statementEndIdx);
            const afterWord = readWord(code, afterStmt);
            const followedByElse = Boolean(afterWord && afterWord.word === "else");

            branches.push({
              branchId,
              file,
              fn: fn.name,
              fnId: fn.id,
              line,
              condSource,
              ifKeywordIdx: w.start,
              condOpenParenIdx: openParen,
              condCloseParenIdx: closeParen,
              statementEndIdx,
              followedByElse,
            });
            edits.push({
              start: openParen,
              end: closeParen + 1,
              text: `(__trace.branch(${JSON.stringify(file)}, ${JSON.stringify(fn.name)}, ${JSON.stringify(branchId)}, ${line}, (${condSource})))`,
            });
            i = closeParen + 1;
            continue;
          }
        }
      }
    }

    if (w.word === "catch" && prevChar !== ".") {
      let cur = skipWsAndComments(code, w.end);
      if (code[cur] === "(") {
        const closeParen = findMatchingDelim(code, cur, "(", ")");
        if (closeParen !== -1) cur = skipWsAndComments(code, closeParen + 1);
      }
      if (code[cur] === "{") {
        const fn = findEnclosingFunction(functions, w.start);
        const line = offsetToLine(lineStarts, w.start);
        const fnName = fn ? fn.name : "<top>";
        catches.push({ file, fn: fnName, line, openBraceIdx: cur });
        edits.push({
          start: cur + 1,
          end: cur + 1,
          text: ` __trace.catchEnter(${JSON.stringify(file)}, ${JSON.stringify(fnName)}, ${line});`,
        });
      }
    }

    i = w.end;
  }

  edits.sort((a, b) => b.start - a.start || b.end - a.end);
  let instrumented = code;
  for (const ed of edits) {
    instrumented = instrumented.slice(0, ed.start) + ed.text + instrumented.slice(ed.end);
  }

  return {
    file,
    source: code,
    instrumented,
    imports: parseModuleImports(file, code),
    functions,
    branches,
    catches,
  };
}

function transformEsmToFactoryBody(file, code) {
  const exportNames = new Set();

  // Rewrite `import { a, b as c } from "./x.mjs";` -> `const { a, b: c } = __require("./x.mjs");`
  let out = code.replace(
    /\bimport\s+\{([^}]+)\}\s+from\s+["']([^"']+)["']\s*;?/g,
    (_, bindings, spec) => {
      const normalized = normalizeModulePath(file, spec);
      const mapped = bindings
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((entry) => {
          const asMatch = entry.match(/^([A-Za-z_$][A-Za-z0-9_$]*)\s+as\s+([A-Za-z_$][A-Za-z0-9_$]*)$/);
          return asMatch ? `${asMatch[1]}: ${asMatch[2]}` : entry;
        })
        .join(", ");
      return `const { ${mapped} } = __require(${JSON.stringify(normalized)});`;
    },
  );

  // Rewrite `export { a, b as c };`
  out = out.replace(/\bexport\s+\{([^}]+)\}\s*;?/g, (_, bindings) => {
    const assigns = bindings
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((entry) => {
        const asMatch = entry.match(/^([A-Za-z_$][A-Za-z0-9_$]*)\s+as\s+([A-Za-z_$][A-Za-z0-9_$]*)$/);
        if (asMatch) return `exports.${asMatch[2]} = ${asMatch[1]};`;
        return `exports.${entry} = ${entry};`;
      });
    return assigns.join(" ");
  });

  // Rewrite `export function foo` / `export async function foo`
  out = out.replace(/\bexport\s+(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)/g, (full, name) => {
    exportNames.add(name);
    return full.replace(/^export\s+/, "");
  });

  // Rewrite `export const|let|var foo`
  out = out.replace(/\bexport\s+(const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g, (_, kw, name) => {
    exportNames.add(name);
    return `${kw} ${name}`;
  });

  const footer = [...exportNames].map((n) => `exports.${n} = ${n};`).join("\n");
  return `${out}\n${footer}\n`;
}

/**
 * Compile and link an instrumented multi-file workspace inside an isolated `node:vm` context.
 */
export function compileInstrumentedWorkspace(files) {
  const modulesMeta = {};
  const factorySources = [];
  const fileNames = Object.keys(files);

  for (const rawName of fileNames) {
    const normName = rawName.replace(/^\.\//, "").replace(/\\/g, "/");
    const meta = instrumentJsModuleSource(normName, files[rawName]);
    modulesMeta[normName] = meta;
    const body = transformEsmToFactoryBody(normName, meta.instrumented);
    factorySources.push(
      `__factories[${JSON.stringify(normName)}] = function(exports, __require, __trace) {\n${body}\n};`,
    );
  }

  let activeTrace = { calls: [], branches: [], catches: [] };
  const traceSink = {
    enter(file, fn, line) {
      activeTrace.calls.push({ file, fn, id: `${file}::${fn}`, line });
    },
    branch(file, fn, branchId, line, val) {
      activeTrace.branches.push({
        file,
        fn,
        fnId: `${file}::${fn}`,
        branchId,
        line,
        dir: val ? "T" : "F",
      });
      return val;
    },
    catchEnter(file, fn, line) {
      activeTrace.catches.push({ file, fn, id: `${file}::${fn}`, line });
    },
  };

  const sandbox = {
    Math,
    Number,
    Array,
    Object,
    Error,
    TypeError,
    RangeError,
    SyntaxError,
    Map,
    Set,
    String,
    Boolean,
    JSON,
    RegExp,
    Date,
    __factories: Object.create(null),
    __cache: Object.create(null),
    __trace: traceSink,
  };
  sandbox.__require = (modName) => {
    const norm = modName.replace(/^\.\//, "").replace(/\\/g, "/");
    if (sandbox.__cache[norm]) return sandbox.__cache[norm].exports;
    const factory = sandbox.__factories[norm];
    if (typeof factory !== "function") {
      throw new Error(`Workspace module not found: "${norm}"`);
    }
    const mod = { exports: Object.create(null) };
    sandbox.__cache[norm] = mod;
    factory(mod.exports, sandbox.__require, sandbox.__trace);
    return mod.exports;
  };

  const ctx = vm.createContext(sandbox);
  const script = new vm.Script(factorySources.join("\n"), { timeout: 500 });
  script.runInContext(ctx, { timeout: 500 });

  return {
    modulesMeta,
    runInput(entryModule, entryFn, args = []) {
      const normEntry = entryModule.replace(/^\.\//, "").replace(/\\/g, "/");
      activeTrace = { calls: [], branches: [], catches: [] };
      try {
        const modExports = sandbox.__require(normEntry);
        const fn = modExports[entryFn];
        if (typeof fn !== "function") {
          throw new Error(`Entry function "${entryFn}" not exported from "${normEntry}"`);
        }
        const value = fn(...args);
        return {
          ok: true,
          value,
          error: null,
          trace: activeTrace,
        };
      } catch (err) {
        return {
          ok: false,
          value: undefined,
          error: err instanceof Error ? err.message : String(err),
          trace: activeTrace,
        };
      }
    },
  };
}

/**
 * Build static inter-module call graph and transitive reachability from module metadata.
 */
function buildCallGraph(modulesMeta) {
  const edges = new Map();
  const fnMetaMap = new Map();

  for (const [file, meta] of Object.entries(modulesMeta)) {
    const localImports = new Map();
    for (const imp of meta.imports) {
      for (const item of imp.items) {
        localImports.set(item.local, `${imp.targetFile}::${item.imported}`);
      }
    }
    const sameFileFns = new Set(meta.functions.map((f) => f.name));
    for (const fn of meta.functions) {
      fnMetaMap.set(fn.id, fn);
      const targets = new Set();
      for (const callee of fn.calledIdentifiers) {
        if (localImports.has(callee)) {
          targets.add(localImports.get(callee));
        } else if (sameFileFns.has(callee)) {
          targets.add(`${file}::${callee}`);
        }
      }
      edges.set(fn.id, targets);
    }
  }

  const reachableFrom = (startId) => {
    const visited = new Set();
    const stack = [...(edges.get(startId) || [])];
    while (stack.length > 0) {
      const cur = stack.pop();
      if (visited.has(cur)) continue;
      visited.add(cur);
      for (const nxt of edges.get(cur) || []) {
        if (!visited.has(nxt)) stack.push(nxt);
      }
    }
    return visited;
  };

  return { edges, fnMetaMap, reachableFrom };
}

function isEmptyPayload(val) {
  if (val === null || val === undefined || val === "") return true;
  if (Array.isArray(val)) return val.length === 0;
  if (typeof val === "object") {
    const keys = Object.keys(val);
    if (keys.length === 0) return true;
    const contentVals = Object.values(val).filter(
      (v) => typeof v === "string" || Array.isArray(v),
    );
    if (contentVals.length === 0) return false;
    return contentVals.every((v) => v.length === 0);
  }
  return false;
}

function findDivergenceBranch(entryMeta, entryModule, entryFn, witnessTrace, majorityTrace) {
  const wBranches = witnessTrace.branches.filter((b) => b.file === entryModule && b.fn === entryFn);
  const mBranches = majorityTrace.branches.filter((b) => b.file === entryModule && b.fn === entryFn);
  const metaById = new Map(entryMeta.branches.map((b) => [b.branchId, b]));

  const minLen = Math.min(wBranches.length, mBranches.length);
  for (let i = 0; i < minLen; i++) {
    if (wBranches[i].branchId === mBranches[i].branchId && wBranches[i].dir !== mBranches[i].dir) {
      const ast = metaById.get(wBranches[i].branchId);
      if (ast) {
        return {
          ...ast,
          dirOnWitness: wBranches[i].dir,
          dirOnMajority: mBranches[i].dir,
        };
      }
    }
  }

  // Fallback: match by branchId map where witness took "T" and majority took "F" (or omitted)
  const majMap = new Map(mBranches.map((b) => [b.branchId, b.dir]));
  for (const wb of wBranches) {
    const md = majMap.get(wb.branchId);
    if (md !== wb.dir && wb.dir === "T") {
      const ast = metaById.get(wb.branchId);
      if (ast) {
        return {
          ...ast,
          dirOnWitness: wb.dir,
          dirOnMajority: md || "unreached",
        };
      }
    }
  }
  return null;
}

/**
 * Analyze execution-path coherence across `inputCohort` under one of three modes:
 *   - `"output_only"`
 *   - `"raw_branch_diff"`
 *   - `"quotient_spine"` (default)
 */
export function analyzeWorkspaceExecutionPaths(
  files,
  {
    entryModule,
    entryFn,
    inputCohort = [],
    mode = "quotient_spine",
    dominatorThreshold = 0.6,
  } = {},
) {
  const normEntry = entryModule.replace(/^\.\//, "").replace(/\\/g, "/");
  const entryId = `${normEntry}::${entryFn}`;
  const compiled = compileInstrumentedWorkspace(files);
  const { fnMetaMap, reachableFrom } = buildCallGraph(compiled.modulesMeta);
  const entryMeta = compiled.modulesMeta[normEntry];

  const runs = inputCohort.map((item) => {
    const res = compiled.runInput(normEntry, entryFn, item.args || []);
    const coreCalledSet = new Set(
      res.trace.calls.map((c) => c.id).filter((id) => id !== entryId),
    );
    const rawBranchSig = res.trace.branches
      .map((b) => `${b.file}:${b.branchId}:${b.dir}`)
      .join("|");
    return {
      label: item.label,
      args: item.args || [],
      ok: res.ok,
      value: res.value,
      error: res.error,
      trace: res.trace,
      coreCalledSet,
      rawBranchSig,
    };
  });

  const n = Math.max(1, runs.length);
  const supportCounts = new Map();
  for (const r of runs) {
    for (const fnId of r.coreCalledSet) {
      supportCounts.set(fnId, (supportCounts.get(fnId) || 0) + 1);
    }
  }

  const support = {};
  const majorityCandidates = [];
  for (const [fnId, count] of supportCounts.entries()) {
    const frac = count / n;
    support[fnId] = Number(frac.toFixed(4));
    if (frac >= dominatorThreshold) majorityCandidates.push(fnId);
  }

  // Root Dominator Spine: maximal/upstream majority authorities (exclude helpers
  // strictly reachable inside another majority authority).
  const rootSpine = majorityCandidates.filter((f) => {
    for (const g of majorityCandidates) {
      if (g === f) continue;
      const reachG = reachableFrom(g);
      const reachF = reachableFrom(f);
      if (reachG.has(f) && !reachF.has(g) && (supportCounts.get(g) || 0) >= (supportCounts.get(f) || 0)) {
        return false;
      }
    }
    return true;
  });

  const rootSpineSet = new Set(rootSpine);
  const rootReachMap = new Map(rootSpine.map((f) => [f, reachableFrom(f)]));
  const fullCoverRuns = runs.filter((r) => rootSpine.every((d) => r.coreCalledSet.has(d)));
  const rootSpineCoverage =
    rootSpine.length === 0 ? 1 : Number((fullCoverRuns.length / n).toFixed(4));
  const majorityRun = fullCoverRuns[0] || runs[0] || null;

  const anomalies = [];

  if (mode === "output_only") {
    for (const r of runs) {
      if (!r.ok) {
        anomalies.push({
          kind: "runtime_error",
          witnessLabel: r.label,
          witnessArgs: r.args,
          error: r.error,
        });
      }
    }
  } else if (mode === "raw_branch_diff") {
    const uniqueSigs = [...new Set(runs.map((r) => r.rawBranchSig))];
    if (uniqueSigs.length > 1) {
      const majSig = runs[0].rawBranchSig;
      const diverging = runs.find((r) => r.rawBranchSig !== majSig) || runs[1];
      anomalies.push({
        kind: "raw_branch_trace_mismatch",
        witnessLabel: diverging.label,
        witnessArgs: diverging.args,
        majorityLabel: runs[0].label,
        distinctSignatures: uniqueSigs.length,
        divergenceBranch: entryMeta
          ? findDivergenceBranch(entryMeta, normEntry, entryFn, diverging.trace, runs[0].trace)
          : null,
      });
    }
  } else if (mode === "quotient_spine") {
    for (const r of runs) {
      if (!r.ok) {
        anomalies.push({
          kind: "runtime_error",
          witnessLabel: r.label,
          witnessArgs: r.args,
          error: r.error,
        });
        continue;
      }
      const bypassedDominators = rootSpine.filter((d) => !r.coreCalledSet.has(d));
      if (bypassedDominators.length === 0) continue;

      const shadowHits = [...r.coreCalledSet].filter((alt) => {
        if (rootSpineSet.has(alt)) return false;
        return bypassedDominators.every((dom) => !rootReachMap.get(dom).has(alt));
      });

      const hitAnySpine = rootSpine.some((d) => r.coreCalledSet.has(d));
      const emptyBypass =
        !hitAnySpine &&
        isEmptyPayload(r.value) &&
        majorityRun &&
        !isEmptyPayload(majorityRun.value);

      if (shadowHits.length > 0 || emptyBypass) {
        const divBranch = entryMeta && majorityRun
          ? findDivergenceBranch(entryMeta, normEntry, entryFn, r.trace, majorityRun.trace)
          : null;
        anomalies.push({
          kind: shadowHits.length > 0 ? "shadow_authority_bypass" : "empty_entry_bypass",
          witnessLabel: r.label,
          witnessArgs: r.args,
          majorityLabel: majorityRun ? majorityRun.label : null,
          bypassedDominators,
          shadowAuthoritiesHit: shadowHits.map((id) => ({
            id,
            authScore: fnMetaMap.get(id)?.authScore ?? 0,
          })),
          divergenceBranch: divBranch,
          witnessOutput: r.value,
          majorityOutput: majorityRun ? majorityRun.value : undefined,
        });
      }
    }
  } else {
    throw new Error(`Unknown trace analysis mode "${mode}"`);
  }

  return {
    mode,
    entryModule: normEntry,
    entryFn,
    inputCount: runs.length,
    support,
    rootSpine,
    rootSpineCoverage,
    distinctRawBranchSignatures: new Set(runs.map((r) => r.rawBranchSig)).size,
    anomalies,
    runs: runs.map((r) => ({
      label: r.label,
      ok: r.ok,
      value: r.value,
      error: r.error,
      coreCalled: [...r.coreCalledSet],
      branchCount: r.trace.branches.length,
      catchCount: r.trace.catches.length,
    })),
  };
}
