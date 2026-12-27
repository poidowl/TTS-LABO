/**
 * Finger 2: Self-Audit of Chapters 1 & 2 + Chomsky Type-2 Dyck-Stack Code Noemes
 * (`concepts/genesis/cognition/dyck_code_noemes.mjs`).
 *
 * Audits our own `concepts/genesis/cognition/` codebase to expose the 3 genuine
 * architectural crutches of Chapters 1 & 2, then upgrades structural code
 * auditing from Chomsky Type-3 flat regex (`[^\{\}]*`) to a discrete pushdown
 * Dyck-1 stack Noeme with hardened Rust/Blood/Python/JS lexing, arbitrary-depth
 * `try/catch` pairing, silent Promise `.catch(() => {})` detection, and
 * reflexive tautology assertion detection.
 */

import fs from "node:fs";
import path from "node:path";

import { hasHygieneViolation, scrubHygieneText } from "./noemes.mjs";
import { auditSourceContent, isIdempotentTeardownTry } from "./polyglot_auditor.mjs";

export const DYCK_AUDITOR_SCHEMA = "genesis.cognition.dyck_auditor.v1";

const AUDIT_EXT_RE = /\.(mjs|cjs|js|ts|py|rs|blood)$/i;
const SKIP_DIRS = new Set([".git", "node_modules", "target", "out", "dist", "__pycache__"]);

function blankKeepNewlines(text, start, end, out) {
  for (let k = start; k < end; k++) {
    out.push(text[k] === "\n" ? "\n" : " ");
  }
}

/**
 * Hardened line-preserving comment & string stripper for JS/TS, Python, Rust, and Blood.
 * Properly handles Rust byte literals (`b'x'`), hex char escapes (`'\\x7f'`),
 * unicode char escapes (`'\\u{1f600}'`), raw strings (`r#"..."#`), and lifetimes (`'a`).
 */
export function stripCommentsAndStringsV2(code, ext = ".mjs") {
  const lower = String(ext || "").toLowerCase();
  const isPy = lower === ".py";
  const isRsLike = lower === ".rs" || lower === ".blood";
  const out = [];
  const n = code.length;
  let i = 0;

  while (i < n) {
    const ch = code[i];
    const next = code[i + 1];

    if (isPy) {
      if (ch === "#") {
        let j = i;
        while (j < n && code[j] !== "\n") j++;
        blankKeepNewlines(code, i, j, out);
        i = j;
        continue;
      }
      if (
        (ch === '"' && code[i + 1] === '"' && code[i + 2] === '"') ||
        (ch === "'" && code[i + 1] === "'" && code[i + 2] === "'")
      ) {
        const q = ch;
        let j = i + 3;
        while (j < n) {
          if (code[j] === "\\") {
            j += 2;
            continue;
          }
          if (code[j] === q && code[j + 1] === q && code[j + 2] === q) {
            j += 3;
            break;
          }
          j++;
        }
        out.push(q, q);
        blankKeepNewlines(code, i + 2, Math.min(n, j), out);
        i = Math.min(n, j);
        continue;
      }
      if (ch === '"' || ch === "'") {
        let j = i + 1;
        while (j < n && code[j] !== "\n") {
          if (code[j] === "\\") {
            j += 2;
            continue;
          }
          if (code[j] === ch) {
            j++;
            break;
          }
          j++;
        }
        const closed = code[j - 1] === ch;
        out.push(ch);
        blankKeepNewlines(code, i + 1, Math.min(n, j) - (closed ? 1 : 0), out);
        if (closed) out.push(ch);
        i = Math.min(n, j);
        continue;
      }
      out.push(ch);
      i++;
      continue;
    }

    // C-family line & block comments
    if (ch === "/" && next === "/") {
      let j = i;
      while (j < n && code[j] !== "\n") j++;
      blankKeepNewlines(code, i, j, out);
      i = j;
      continue;
    }
    if (ch === "/" && next === "*") {
      let j = i + 2;
      while (j < n - 1 && !(code[j] === "*" && code[j + 1] === "/")) j++;
      j = Math.min(n, j + 2);
      blankKeepNewlines(code, i, j, out);
      i = j;
      continue;
    }

    if (isRsLike) {
      const prevIsIdent = i > 0 && /[A-Za-z0-9_]/.test(code[i - 1]);
      // Raw strings: r"...", r#"..."#, br#"..."#
      if (!prevIsIdent && (ch === "r" || (ch === "b" && next === "r"))) {
        let k = ch === "b" ? i + 2 : i + 1;
        let hashes = 0;
        while (k < n && code[k] === "#") {
          hashes++;
          k++;
        }
        if (code[k] === '"') {
          const closeSeq = '"' + "#".repeat(hashes);
          const endIdx = code.indexOf(closeSeq, k + 1);
          const stop = endIdx === -1 ? n : endIdx + closeSeq.length;
          out.push('"', '"');
          blankKeepNewlines(code, i + 2, stop, out);
          i = stop;
          continue;
        }
      }
      // Byte char literal b'x', b'\x7f', b'\n'
      if (!prevIsIdent && ch === "b" && next === "'") {
        let j = i + 2;
        if (code[j] === "\\") {
          if (code[j + 1] === "x") j += 4;
          else j += 2;
        } else {
          j += 1;
        }
        if (j < n && code[j] === "'") {
          out.push(" ", "'", "'");
          blankKeepNewlines(code, i + 3, j + 1, out);
          i = j + 1;
          continue;
        }
      }
      // Rust / Blood char literal including '\xNN' and '\u{...}', preserving lifetimes `'a`
      if (ch === "'") {
        if (next === "\\") {
          let j = i + 2;
          if (code[j] === "x") {
            j += 3; // xNN
          } else if (code[j] === "u" && code[j + 1] === "{") {
            while (j < n && code[j] !== "}" && code[j] !== "\n") j++;
            if (code[j] === "}") j++;
          } else {
            j += 1;
          }
          if (j < n && code[j] === "'") {
            out.push("'");
            blankKeepNewlines(code, i + 1, j, out);
            out.push("'");
            i = j + 1;
            continue;
          }
        }
        if (i + 2 < n && next !== "\n" && code[i + 2] === "'") {
          out.push("'", " ", "'");
          i += 3;
          continue;
        }
        // Lifetime token — preserve verbatim
        out.push(ch);
        i++;
        continue;
      }
      if (ch === '"') {
        let j = i + 1;
        while (j < n) {
          if (code[j] === "\\") {
            j += 2;
            continue;
          }
          if (code[j] === '"') {
            j++;
            break;
          }
          j++;
        }
        const closed = code[j - 1] === '"';
        out.push('"');
        blankKeepNewlines(code, i + 1, Math.min(n, j) - (closed ? 1 : 0), out);
        if (closed) out.push('"');
        i = Math.min(n, j);
        continue;
      }
      out.push(ch);
      i++;
      continue;
    }

    // JS/TS strings and template literals
    if (ch === '"' || ch === "'" || ch === "`") {
      let j = i + 1;
      while (j < n) {
        if (code[j] === "\\") {
          j += 2;
          continue;
        }
        if (code[j] === ch) {
          j++;
          break;
        }
        j++;
      }
      const closed = code[j - 1] === ch;
      out.push(ch);
      blankKeepNewlines(code, i + 1, Math.min(n, j) - (closed ? 1 : 0), out);
      if (closed) out.push(ch);
      i = Math.min(n, j);
      continue;
    }

    out.push(ch);
    i++;
  }
  return out.join("");
}

/**
 * Discrete pushdown Dyck-1 brace stack machine over stripped source code.
 * Returns exact nesting depth array and matched `{ openIdx, closeIdx, depth }` spans.
 */
export function computeDyckBraceSpans(strippedCode) {
  const n = strippedCode.length;
  const depthAt = new Int32Array(n);
  const stack = [];
  const openToClose = new Map();
  const spans = [];
  let maxDepth = 0;

  for (let i = 0; i < n; i++) {
    const ch = strippedCode.charCodeAt(i);
    if (ch === 123) { // '{'
      const depth = stack.length + 1;
      if (depth > maxDepth) maxDepth = depth;
      stack.push({ idx: i, depth });
      depthAt[i] = depth;
    } else if (ch === 125) { // '}'
      depthAt[i] = stack.length;
      if (stack.length > 0) {
        const top = stack.pop();
        openToClose.set(top.idx, i);
        spans.push({ openIdx: top.idx, closeIdx: i, depth: top.depth });
      }
    } else {
      depthAt[i] = stack.length;
    }
  }
  return { depthAt, maxDepth, openToClose, spans, unmatchedOpens: stack.length };
}

function lineNumberAt(text, offset) {
  let line = 1;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text[i] === "\n") line++;
  }
  return line;
}

function skipWs(text, pos) {
  let i = pos;
  while (i < text.length && /\s/.test(text[i])) i++;
  return i;
}

function isNestedTeardownTry(tryBody) {
  if (isIdempotentTeardownTry(tryBody)) return true;
  // Unwrap simple guard wrappers like `if (node) { node.stop(); }`
  const collapsed = String(tryBody || "")
    .replace(/\bif\s*\([^()]*\)\s*\{/g, " ")
    .replace(/[{}]/g, ";");
  return isIdempotentTeardownTry(collapsed);
}

function findMatchingParen(text, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < text.length; i++) {
    const ch = text[i];
    if (ch === "(") depth++;
    else if (ch === ")") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function splitTopLevelArgs(argStr) {
  const args = [];
  let p = 0;
  let br = 0;
  let bk = 0;
  let start = 0;
  for (let i = 0; i < argStr.length; i++) {
    const ch = argStr[i];
    if (ch === "(") p++;
    else if (ch === ")") p--;
    else if (ch === "{") br++;
    else if (ch === "}") br--;
    else if (ch === "[") bk++;
    else if (ch === "]") bk--;
    else if (ch === "," && p === 0 && br === 0 && bk === 0) {
      args.push(argStr.slice(start, i).trim());
      start = i + 1;
    }
  }
  args.push(argStr.slice(start).trim());
  return args;
}

/**
 * Audit a single source file using Dyck-1 pushdown brace pairing, hardened lexing,
 * Promise swallow detection, and reflexive tautology assertion detection.
 */
export function auditSourceWithDyckNoemes({ relPath, content } = {}) {
  const ext = path.extname(relPath || "").toLowerCase() || ".mjs";
  const isJs = ext === ".mjs" || ext === ".cjs" || ext === ".js" || ext === ".ts";
  const isPy = ext === ".py";
  const isRs = ext === ".rs";
  const isBlood = ext === ".blood";

  const hygieneViolation = hasHygieneViolation(content);
  const stripped = stripCommentsAndStringsV2(content, ext);
  const origLines = content.split(/\r?\n/);
  const stripLines = stripped.split(/\r?\n/);
  const dyck = computeDyckBraceSpans(stripped);

  const findings = [];
  let quotientedTeardowns = 0;
  let documentedFallbacks = 0;
  let nestedTryPairsInspected = 0;

  if (isJs) {
    // 1. Arbitrary-depth pushdown try/catch pairing (Chomsky Type-2)
    const tryRe = /\btry\b/g;
    let m;
    while ((m = tryRe.exec(stripped)) !== null) {
      const openTry = skipWs(stripped, m.index + m[0].length);
      if (stripped[openTry] !== "{") continue;
      const closeTry = dyck.openToClose.get(openTry);
      if (closeTry === undefined) continue;
      let cursor = skipWs(stripped, closeTry + 1);
      if (!stripped.startsWith("catch", cursor)) continue;
      const nextAfterCatch = stripped[cursor + 5];
      if (nextAfterCatch && /[A-Za-z0-9_$]/.test(nextAfterCatch)) continue;
      cursor = skipWs(stripped, cursor + 5);
      if (stripped[cursor] === "(") {
        const closeP = findMatchingParen(stripped, cursor);
        if (closeP === -1) continue;
        cursor = skipWs(stripped, closeP + 1);
      }
      if (stripped[cursor] !== "{") continue;
      const closeCatch = dyck.openToClose.get(cursor);
      if (closeCatch === undefined) continue;

      const tryBody = stripped.slice(openTry + 1, closeTry);
      const hasNestedBrace = tryBody.includes("{");
      if (hasNestedBrace) nestedTryPairsInspected++;
      const catchBodyStripped = stripped.slice(cursor + 1, closeCatch).trim();
      if (catchBodyStripped.length > 0) continue;

      if (isNestedTeardownTry(tryBody)) {
        quotientedTeardowns++;
        continue;
      }

      const origCatchBody = content.slice(cursor + 1, closeCatch);
      const commentProse = origCatchBody.replace(/\/\/|\/\*|\*\//g, "").trim();
      if (commentProse.length >= 12) {
        documentedFallbacks++;
        continue;
      }

      const line = lineNumberAt(stripped, cursor);
      findings.push({
        kind: hasNestedBrace ? "nested_silent_catch_swallow" : "silent_catch_swallow",
        lawId: "taboo_no_silent_fallback",
        file: relPath,
        line,
        nestingDepth: dyck.depthAt[openTry],
        snippet: scrubHygieneText((origLines[line - 1] || "").trim().slice(0, 100)),
      });
    }

    // 2. Promise `.catch(() => {})` / `.catch(function () {})` silent swallow
    const promiseCatchRe = /\.catch\s*\(\s*(?:\([^)]*\)|[A-Za-z_$][A-Za-z0-9_$]*)\s*=>\s*\{\s*\}|\.catch\s*\(\s*function(?:\s+[A-Za-z_$][A-Za-z0-9_$]*)?\s*\([^)]*\)\s*\{\s*\}/g;
    while ((m = promiseCatchRe.exec(stripped)) !== null) {
      const openBrace = stripped.indexOf("{", m.index);
      const closeBrace = m.index + m[0].length - 1;
      const origBody = content.slice(openBrace + 1, closeBrace);
      const prose = origBody.replace(/\/\/|\/\*|\*\//g, "").trim();
      if (prose.length >= 12) {
        documentedFallbacks++;
        continue;
      }
      const line = lineNumberAt(stripped, m.index);
      findings.push({
        kind: "promise_silent_catch_swallow",
        lawId: "taboo_no_silent_fallback",
        file: relPath,
        line,
        snippet: scrubHygieneText((origLines[line - 1] || "").trim().slice(0, 100)),
      });
    }

    // 3. Reflexive tautology assertions: assert.equal(e, e) / assert.strictEqual(e, e)
    const assertRe = /\bassert\.(?:strictEqual|equal|deepEqual|deepStrictEqual)\s*\(/g;
    while ((m = assertRe.exec(stripped)) !== null) {
      const openP = m.index + m[0].length - 1;
      const closeP = findMatchingParen(stripped, openP);
      if (closeP === -1) continue;
      const args = splitTopLevelArgs(stripped.slice(openP + 1, closeP));
      if (args.length >= 2 && args[0].length > 0 && args[0] === args[1]) {
        const line = lineNumberAt(stripped, m.index);
        findings.push({
          kind: "reflexive_tautology_assertion",
          lawId: "order_falsify_before_reframe",
          file: relPath,
          line,
          snippet: scrubHygieneText((origLines[line - 1] || "").trim().slice(0, 100)),
        });
      }
    }
  }

  if (isPy) {
    const exceptPassSingleRe = /^\s*except\b[^:]*:\s*pass\s*$/;
    const exceptHeaderRe = /^(\s*)except\b[^:]*:\s*$/;
    for (let i = 0; i < stripLines.length; i++) {
      let matched = exceptPassSingleRe.test(stripLines[i]);
      if (!matched) {
        const hm = stripLines[i].match(exceptHeaderRe);
        if (hm) {
          const baseIndent = hm[1].length;
          let j = i + 1;
          while (j < stripLines.length && !stripLines[j].trim()) j++;
          if (j < stripLines.length) {
            const nextLine = stripLines[j];
            const nextIndent = nextLine.match(/^(\s*)/)[1].length;
            if (nextIndent > baseIndent && nextLine.trim() === "pass") matched = true;
          }
        }
      }
      if (!matched) continue;
      const prevWindow = stripLines.slice(Math.max(0, i - 4), i).join("\n");
      if (/\.(?:unlink|rmdir|remove|close|stop|terminate|kill)\s*\(/.test(prevWindow)) {
        quotientedTeardowns++;
        continue;
      }
      findings.push({
        kind: "python_except_pass_swallow",
        lawId: "taboo_no_silent_fallback",
        file: relPath,
        line: i + 1,
        snippet: scrubHygieneText((origLines[i] || "").trim().slice(0, 100)),
      });
    }
  }

  if (isRs) {
    // Rust reflexive assert_eq!(e, e)
    const rsEqRe = /\bassert_eq!\s*\(/g;
    let m;
    while ((m = rsEqRe.exec(stripped)) !== null) {
      const openP = m.index + m[0].length - 1;
      const closeP = findMatchingParen(stripped, openP);
      if (closeP === -1) continue;
      const args = splitTopLevelArgs(stripped.slice(openP + 1, closeP));
      if (args.length >= 2 && args[0].length > 0 && args[0] === args[1]) {
        const line = lineNumberAt(stripped, m.index);
        findings.push({
          kind: "reflexive_tautology_assertion",
          lawId: "order_falsify_before_reframe",
          file: relPath,
          line,
          snippet: scrubHygieneText((origLines[line - 1] || "").trim().slice(0, 100)),
        });
      }
    }
    if (/\bassert!\s*\(\s*true\s*\)/.test(stripped)) {
      const idx = stripped.search(/\bassert!\s*\(\s*true\s*\)/);
      const line = lineNumberAt(stripped, idx);
      findings.push({
        kind: "rust_tautological_assertion",
        lawId: "order_falsify_before_reframe",
        file: relPath,
        line,
        snippet: scrubHygieneText((origLines[line - 1] || "").trim().slice(0, 100)),
      });
    }
  }

  if (isBlood && /formal_verify\.blood$/i.test(relPath || "")) {
    if (/\blet\s+[A-Za-z0-9_]+\s*:\s*(?:u8|i32|bool)\s*=\s*0\s*;/.test(stripped) && !/\b(?:engine|state|frame|synth|dsp|buffer|vessel)\b/i.test(stripped)) {
      findings.push({
        kind: "disconnected_blood_formal_verify",
        lawId: "order_falsify_before_reframe",
        file: relPath,
        line: 1,
        snippet: "Disconnected Blood formal_verify tautology",
      });
    }
  }

  return {
    relPath,
    findingCount: findings.length,
    findings,
    quotientedTeardowns,
    documentedFallbacks,
    nestedTryPairsInspected,
    maxBraceDepth: dyck.maxDepth,
    hygieneViolation,
  };
}

function collectFiles(rootDir, curDir = rootDir, out = []) {
  for (const ent of fs.readdirSync(curDir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(ent.name)) continue;
    const abs = path.join(curDir, ent.name);
    if (ent.isDirectory()) collectFiles(rootDir, abs, out);
    else if (AUDIT_EXT_RE.test(ent.name)) out.push({ abs, rel: path.relative(rootDir, abs) });
  }
  return out;
}

/**
 * Scan a directory read-only using the Chomsky Type-2 Dyck-stack auditor.
 */
export function auditRepositoryWithDyckNoemes({ targetDir }) {
  const files = collectFiles(targetDir);
  const findings = [];
  let quotientedTeardowns = 0;
  let documentedFallbacks = 0;
  let nestedTryPairsInspected = 0;
  let hygieneViolations = 0;
  let maxBraceDepthSeen = 0;

  for (const f of files) {
    const content = fs.readFileSync(f.abs, "utf8");
    const res = auditSourceWithDyckNoemes({ relPath: f.rel, content });
    findings.push(...res.findings);
    quotientedTeardowns += res.quotientedTeardowns;
    documentedFallbacks += res.documentedFallbacks;
    nestedTryPairsInspected += res.nestedTryPairsInspected;
    if (res.hygieneViolation) hygieneViolations++;
    if (res.maxBraceDepth > maxBraceDepthSeen) maxBraceDepthSeen = res.maxBraceDepth;
  }

  return {
    targetDir,
    filesScanned: files.length,
    findingCount: findings.length,
    findings,
    quotientedTeardowns,
    documentedFallbacks,
    nestedTryPairsInspected,
    maxBraceDepthSeen,
    hygieneViolations,
  };
}

/**
 * Self-audit Chapters 1 & 2 (`concepts/genesis/cognition/`) to expose our own
 * architectural crutches honestly from source code on disk.
 */
export function auditOwnCognitionPalm({ repoRoot = process.cwd() } = {}) {
  const invPath = path.join(repoRoot, "concepts/genesis/cognition/noeme_inventor.mjs");
  const audPath = path.join(repoRoot, "concepts/genesis/cognition/polyglot_auditor.mjs");
  const invSrc = fs.readFileSync(invPath, "utf8");
  const audSrc = fs.readFileSync(audPath, "utf8");

  const crutches = [];
  if (invSrc.includes("function buildCombinatorCandidates(") && invSrc.includes("bisectSolveMonotone")) {
    crutches.push({
      id: "PREBAKED_COMBINATOR_CLOSURES",
      file: "concepts/genesis/cognition/noeme_inventor.mjs",
      evidence: "buildCombinatorCandidates supplies pre-written JS closures (symmetricPinchMin, bisectOddCubic)",
      brokenBy: "Finger 1 (noeme_vm.mjs: raw atomic scalar bytecode synthesis)",
    });
  }
  if (audSrc.includes("[^{}]*")) {
    crutches.push({
      id: "CHOMSKY_TYPE3_FLAT_BRACE_REGEX",
      file: "concepts/genesis/cognition/polyglot_auditor.mjs",
      evidence: "tryCatchRe uses flat [^{}]* regex blind to nested braces inside try blocks",
      brokenBy: "Finger 2 (dyck_code_noemes.mjs: pushdown Dyck-1 stack machine)",
    });
  }
  if (invSrc.includes("const TOTALITY_SUITE_12 = buildTotalityFalsifierSuite(12);")) {
    crutches.push({
      id: "FIXED_LENGTH12_FINITE_TOTALITY_ORACLE",
      file: "concepts/genesis/cognition/noeme_inventor.mjs",
      evidence: "TOTALITY_SUITE_12 is a static 24-vector length-12 suite blind to length>=15 bugs, Nyquist aliasing, and poles",
      brokenBy: "Finger 3 (adversarial_verifier.mjs: multi-length Weyl + adaptive pole-hunting CEGIV)",
    });
  }

  return {
    crutchesFound: crutches.length,
    crutches,
  };
}

/**
 * Execute Finger 2 study: self-audit + Chomsky Type-3 vs Type-2 nested-brace
 * benchmark + live read-only dual-repository scan.
 */
export function runChomskyDyckCodeStudy({
  repoRoot = process.cwd(),
  niceBoatRoot = path.resolve(repoRoot, "../Nice_boat_period"),
} = {}) {
  const selfAudit = auditOwnCognitionPalm({ repoRoot });

  const specimens = [
    {
      id: "nested_if_silent_catch",
      kind: "defective",
      relPath: "bad_nested_if.mjs",
      content: "export function load(p) {\n  try {\n    if (p) {\n      return JSON.parse(p);\n    }\n  } catch (err) {}\n}\n",
    },
    {
      id: "nested_for_silent_catch",
      kind: "defective",
      relPath: "bad_nested_for.mjs",
      content: "export function sumAll(xs) {\n  let t = 0;\n  try {\n    for (const x of xs) {\n      t += JSON.parse(x);\n    }\n  } catch {\n  }\n  return t;\n}\n",
    },
    {
      id: "promise_empty_catch",
      kind: "defective",
      relPath: "bad_promise.mjs",
      content: "export function fire(p) {\n  return p.catch(() => {});\n}\n",
    },
    {
      id: "reflexive_assert_equal",
      kind: "defective",
      relPath: "bad_assert.mjs",
      content: 'import assert from "node:assert/strict";\nexport function verify(res) {\n  assert.equal(res.count, res.count);\n}\n',
    },
    {
      id: "clean_nested_teardown",
      kind: "clean",
      relPath: "clean_teardown.mjs",
      content: "export function cleanup(node) {\n  try {\n    if (node) {\n      node.stop();\n    }\n  } catch {}\n}\n",
    },
    {
      id: "clean_nested_documented",
      kind: "clean",
      relPath: "clean_doc.mjs",
      content: "export function opt(raw) {\n  try {\n    if (raw) {\n      return JSON.parse(raw);\n    }\n  } catch {\n    // Optional metadata omitted cleanly when malformed\n  }\n  return null;\n}\n",
    },
    {
      id: "clean_rust_hex_and_lifetime",
      kind: "clean",
      relPath: "clean_life.rs",
      content: "pub fn peek<'a>(buf: &'a [u8]) -> bool {\n    let sep = b'\\x7f';\n    let ch = '\\u{0041}';\n    buf.contains(&sep) || ch == 'A'\n}\n",
    },
    {
      id: "clean_nonreflexive_assert",
      kind: "clean",
      relPath: "clean_assert.mjs",
      content: 'import assert from "node:assert/strict";\nexport function verify(actual, expected) {\n  assert.equal(actual, expected);\n}\n',
    },
  ];

  let v1Tp = 0;
  let v1Fp = 0;
  let v2Tp = 0;
  let v2Fp = 0;
  for (const s of specimens) {
    const r1 = auditSourceContent({ relPath: s.relPath, content: s.content });
    const r2 = auditSourceWithDyckNoemes({ relPath: s.relPath, content: s.content });
    if (s.kind === "defective") {
      if (r1.findingCount > 0) v1Tp++;
      if (r2.findingCount > 0) v2Tp++;
    } else {
      if (r1.findingCount > 0) v1Fp++;
      if (r2.findingCount > 0) v2Fp++;
    }
  }
  const f1 = (tp, fp, totalPos) => {
    const p = tp + fp === 0 ? 0 : tp / (tp + fp);
    const r = tp / totalPos;
    return p + r === 0 ? 0 : Number(((2 * p * r) / (p + r)).toFixed(3));
  };

  const cognitionSelfScan = auditRepositoryWithDyckNoemes({
    targetDir: path.join(repoRoot, "concepts/genesis/cognition"),
  });
  const ttsLaboScan = auditRepositoryWithDyckNoemes({ targetDir: repoRoot });
  const niceBoatScan = fs.existsSync(niceBoatRoot)
    ? auditRepositoryWithDyckNoemes({ targetDir: niceBoatRoot })
    : null;

  return {
    schema: DYCK_AUDITOR_SCHEMA,
    selfAudit,
    benchmark: {
      totalDefective: 4,
      totalClean: 4,
      chapter1Type3: { truePositives: v1Tp, idealFpCount: v1Fp, recall: v1Tp / 4, f1: f1(v1Tp, v1Fp, 4) },
      chapter3Type2Dyck: { truePositives: v2Tp, idealFpCount: v2Fp, recall: v2Tp / 4, f1: f1(v2Tp, v2Fp, 4) },
    },
    cognitionSelfScan: {
      filesScanned: cognitionSelfScan.filesScanned,
      findingCount: cognitionSelfScan.findingCount,
      documentedFallbacks: cognitionSelfScan.documentedFallbacks,
      nestedTryPairsInspected: cognitionSelfScan.nestedTryPairsInspected,
      hygieneViolations: cognitionSelfScan.hygieneViolations,
    },
    ttsLaboScan: {
      filesScanned: ttsLaboScan.filesScanned,
      findingCount: ttsLaboScan.findingCount,
      quotientedTeardowns: ttsLaboScan.quotientedTeardowns,
      documentedFallbacks: ttsLaboScan.documentedFallbacks,
      nestedTryPairsInspected: ttsLaboScan.nestedTryPairsInspected,
      maxBraceDepthSeen: ttsLaboScan.maxBraceDepthSeen,
      findingsSummary: ttsLaboScan.findings.map((f) => ({ kind: f.kind, file: f.file, line: f.line })),
    },
    niceBoatScan: niceBoatScan
      ? {
          filesScanned: niceBoatScan.filesScanned,
          findingCount: niceBoatScan.findingCount,
          rustBloodFindings: niceBoatScan.findings.filter((f) => /\.(rs|blood)$/i.test(f.file)).length,
          pythonFindings: niceBoatScan.findings.filter((f) => /\.py$/i.test(f.file)).length,
          quotientedTeardowns: niceBoatScan.quotientedTeardowns,
        }
      : null,
  };
}
