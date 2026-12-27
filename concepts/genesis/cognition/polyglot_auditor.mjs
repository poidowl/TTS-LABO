/**
 * Polyglot Thought-Law Quotient Auditor (`concepts/genesis/cognition/polyglot_auditor.mjs`).
 *
 * Scans `.mjs`, `.cjs`, `.js`, `.ts`, `.py`, `.rs`, and `.blood` repositories
 * with two false-positive immunity shields (`IDEAL_FP == 0`):
 *   1. Lexer-level line-preserving comment & string stripping across all 4
 *      language families (handles Python triple quotes, JS template literals,
 *      Rust raw strings `r#"..."#`, and Rust lifetimes `'a` without eating code).
 *   2. Idempotent Teardown Quotient: distinguishes silent error-masking
 *      fallbacks (`/M/`) from harmless resource teardown (`node.stop()`,
 *      `.close()`, `.disconnect()`, `.abort()`, `.destroy()`, `.kill()`, etc.).
 *
 * Detectors (7 across 4 language families):
 *   - JS/TS : `silent_catch_swallow`, `raw_argv1_symlink_hazard`, `slice_divisor_remainder_hazard`
 *   - Python: `python_except_pass_swallow`, `python_mutable_default_leak`
 *   - Rust  : `rust_tautological_assertion`, `rust_silent_parse_discard`
 *   - Blood : `disconnected_blood_formal_verify`
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { hasHygieneViolation, scrubHygieneText } from "./noemes.mjs";

const AUDIT_EXT_RE = /\.(mjs|cjs|js|ts|py|rs|blood)$/i;
const SKIP_DIRS = new Set([".git", "node_modules", "target", "out", "dist", "__pycache__"]);

const TEARDOWN_CALL_RE =
  /\b(?:stop|close|disconnect|abort|destroy|kill|terminate|rmSync|unlinkSync|revokeObjectURL|unlink|rmdir)\s*\(/;

const JS_DEFAULT_RULES = Object.freeze([
  "taboo_no_silent_fallback",
  "law_compare_execution_paths",
  "law_probe_causal_and_grid",
  "order_falsify_before_reframe",
]);

function blankPreservingNewlines(text, start, end, out) {
  for (let k = start; k < end; k++) {
    out.push(text[k] === "\n" ? "\n" : " ");
  }
}

/**
 * Line-preserving comment & string-literal stripper for JS/TS, Python, Rust, and Blood.
 * Keeps exact line counts intact so reported line numbers match original source files.
 */
export function stripCommentsAndStrings(code, ext = ".mjs") {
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
      // Python line comment
      if (ch === "#") {
        let j = i;
        while (j < n && code[j] !== "\n") j++;
        blankPreservingNewlines(code, i, j, out);
        i = j;
        continue;
      }
      // Python triple-quoted strings
      if (
        (ch === '"' && code[i + 1] === '"' && code[i + 2] === '"') ||
        (ch === "'" && code[i + 1] === "'" && code[i + 2] === "'")
      ) {
        const quote = ch;
        let j = i + 3;
        while (j < n) {
          if (code[j] === "\\") {
            j += 2;
            continue;
          }
          if (code[j] === quote && code[j + 1] === quote && code[j + 2] === quote) {
            j += 3;
            break;
          }
          j++;
        }
        out.push(quote, quote);
        blankPreservingNewlines(code, i + 2, Math.min(n, j), out);
        i = Math.min(n, j);
        continue;
      }
      // Python quoted string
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
        out.push(ch);
        blankPreservingNewlines(code, i + 1, Math.min(n, j) - (code[j - 1] === ch ? 1 : 0), out);
        if (code[j - 1] === ch) out.push(ch);
        i = Math.min(n, j);
        continue;
      }
      out.push(ch);
      i++;
      continue;
    }

    // C-family comments (JS/TS/Rust/Blood)
    if (ch === "/" && next === "/") {
      let j = i;
      while (j < n && code[j] !== "\n") j++;
      blankPreservingNewlines(code, i, j, out);
      i = j;
      continue;
    }
    if (ch === "/" && next === "*") {
      let j = i + 2;
      while (j < n - 1 && !(code[j] === "*" && code[j + 1] === "/")) j++;
      j = Math.min(n, j + 2);
      blankPreservingNewlines(code, i, j, out);
      i = j;
      continue;
    }

    if (isRsLike) {
      // Rust raw string: r"...", r#"..."#, br#"..."#
      const prevIsIdent = i > 0 && /[A-Za-z0-9_]/.test(code[i - 1]);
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
          blankPreservingNewlines(code, i + 2, stop, out);
          i = stop;
          continue;
        }
      }
      // Rust / Blood char literal (NOT lifetime `'a` or `'static`!)
      if (ch === "'") {
        if (next === "\\" && i + 3 < n && code[i + 3] === "'") {
          out.push("'", " ", "'");
          i += 4;
          continue;
        }
        if (i + 2 < n && next !== "\n" && code[i + 2] === "'") {
          out.push("'", " ", "'");
          i += 3;
          continue;
        }
        // Treat as Rust lifetime token — emit literally!
        out.push(ch);
        i++;
        continue;
      }
      // Double-quoted string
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
        blankPreservingNewlines(code, i + 1, Math.min(n, j) - (closed ? 1 : 0), out);
        if (closed) out.push('"');
        i = Math.min(n, j);
        continue;
      }
      out.push(ch);
      i++;
      continue;
    }

    // JS/TS strings & template literals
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
      blankPreservingNewlines(code, i + 1, Math.min(n, j) - (closed ? 1 : 0), out);
      if (closed) out.push(ch);
      i = Math.min(n, j);
      continue;
    }

    out.push(ch);
    i++;
  }

  return out.join("");
}

function offsetToLineNum(text, offset) {
  let line = 1;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text[i] === "\n") line++;
  }
  return line;
}

/**
 * Determine whether a `try` block body represents harmless idempotent resource teardown.
 */
export function isIdempotentTeardownTry(tryBody) {
  const cleaned = String(tryBody || "").trim();
  if (!cleaned) return false;
  const stmts = cleaned.split(/[;\n]+/).map((s) => s.trim()).filter(Boolean);
  if (stmts.length === 0 || stmts.length > 3) return false;
  return stmts.every((s) => TEARDOWN_CALL_RE.test(s));
}

/**
 * Audit a single source file's content using lexer stripping, teardown quotienting,
 * and 7 polyglot Thought-Law detectors.
 */
export function auditSourceContent({
  relPath,
  content,
  activeRuleIds = new Set(JS_DEFAULT_RULES),
} = {}) {
  const ext = path.extname(relPath || "").toLowerCase() || ".mjs";
  const isJs = ext === ".mjs" || ext === ".cjs" || ext === ".js" || ext === ".ts";
  const isPy = ext === ".py";
  const isRs = ext === ".rs";
  const isBlood = ext === ".blood";

  const hygieneViolation = hasHygieneViolation(content);
  const stripped = stripCommentsAndStrings(content, ext);
  const origLines = content.split(/\r?\n/);
  const stripLines = stripped.split(/\r?\n/);
  const findings = [];
  let quotientedTeardowns = 0;
  let documentedFallbacks = 0;

  if (isJs) {
    // 1. silent_catch_swallow (with idempotent teardown quotient & documented fallback accounting)
    if (activeRuleIds.has("taboo_no_silent_fallback")) {
      const tryCatchRe = /\btry\s*\{([^{}]*)\}\s*catch(?:\s*\([^)]*\))?\s*\{\s*\}/g;
      let m;
      while ((m = tryCatchRe.exec(stripped)) !== null) {
        if (isIdempotentTeardownTry(m[1])) {
          quotientedTeardowns++;
          continue;
        }
        const matchEnd = m.index + m[0].length;
        const catchOpen = content.lastIndexOf("{", matchEnd - 1);
        const origCatchBody = catchOpen >= m.index ? content.slice(catchOpen + 1, matchEnd - 1) : "";
        const commentProse = origCatchBody.replace(/\/\/|\/\*|\*\//g, "").trim();
        if (commentProse.length >= 12) {
          documentedFallbacks++;
          continue;
        }
        const line = offsetToLineNum(stripped, m.index);
        findings.push({
          kind: "silent_catch_swallow",
          lawId: "taboo_no_silent_fallback",
          file: relPath,
          line,
          snippet: scrubHygieneText((origLines[line - 1] || "").trim().slice(0, 100)),
        });
      }
    }

    // 2. raw_argv1_symlink_hazard
    if (activeRuleIds.has("law_compare_execution_paths") && !stripped.includes("realpathSync")) {
      for (let i = 0; i < stripLines.length; i++) {
        const l = stripLines[i];
        if (
          l.includes("fileURLToPath") &&
          l.includes("import.meta.url") &&
          l.includes("resolve") &&
          l.includes("process.argv")
        ) {
          findings.push({
            kind: "raw_argv1_symlink_hazard",
            lawId: "law_compare_execution_paths",
            file: relPath,
            line: i + 1,
            snippet: scrubHygieneText((origLines[i] || "").trim().slice(0, 100)),
          });
        }
      }
    }

    // 3. slice_divisor_remainder_hazard
    if (activeRuleIds.has("law_probe_causal_and_grid")) {
      for (let i = 0; i < stripLines.length; i++) {
        const l = stripLines[i];
        if (l.includes(".slice(t, 2 * t)") && l.includes("length - 2 * t")) {
          findings.push({
            kind: "slice_divisor_remainder_hazard",
            lawId: "law_probe_causal_and_grid",
            file: relPath,
            line: i + 1,
            snippet: scrubHygieneText((origLines[i] || "").trim().slice(0, 100)),
          });
        }
      }
    }
  }

  if (isPy) {
    // 4. python_except_pass_swallow (single-line or multi-line, with teardown quotient)
    if (activeRuleIds.has("taboo_no_silent_fallback")) {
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
              const nextIndent = (nextLine.match(/^(\s*)/) || ["", ""])[1].length;
              if (nextIndent > baseIndent && /^\s*pass\s*$/.test(nextLine)) {
                matched = true;
              }
            }
          }
        }
        if (!matched) continue;
        const windowStart = Math.max(0, i - 6);
        const preceding = stripLines.slice(windowStart, i).join("\n");
        const tryIdx = preceding.lastIndexOf("try:");
        const tryBody = tryIdx >= 0 ? preceding.slice(tryIdx + 4) : preceding;
        if (isIdempotentTeardownTry(tryBody)) {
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

    // 5. python_mutable_default_leak
    if (activeRuleIds.has("law_probe_causal_and_grid")) {
      const mutDefRe = /^\s*def\s+[A-Za-z_][A-Za-z0-9_]*\s*\([^)]*=\s*(?:\[\s*\]|\{\s*\})/;
      for (let i = 0; i < stripLines.length; i++) {
        if (mutDefRe.test(stripLines[i])) {
          findings.push({
            kind: "python_mutable_default_leak",
            lawId: "law_probe_causal_and_grid",
            file: relPath,
            line: i + 1,
            snippet: scrubHygieneText((origLines[i] || "").trim().slice(0, 100)),
          });
        }
      }
    }
  }

  if (isRs) {
    // 6. rust_tautological_assertion & rust_silent_parse_discard
    const tautAssertRe = /\bassert!\s*\(\s*true\s*\)|\bassert_eq!\s*\(\s*([A-Za-z0-9_]+)\s*,\s*\1\s*\)/;
    const silentParseRe = /\blet\s+_\s*=[^;]*(?:\.parse\s*(?:::<[^>]+>)?\s*\(|serde_json::from_)/;
    for (let i = 0; i < stripLines.length; i++) {
      const l = stripLines[i];
      if (activeRuleIds.has("order_falsify_before_reframe") && tautAssertRe.test(l)) {
        findings.push({
          kind: "rust_tautological_assertion",
          lawId: "order_falsify_before_reframe",
          file: relPath,
          line: i + 1,
          snippet: scrubHygieneText((origLines[i] || "").trim().slice(0, 100)),
        });
      }
      if (activeRuleIds.has("taboo_no_silent_fallback") && silentParseRe.test(l)) {
        findings.push({
          kind: "rust_silent_parse_discard",
          lawId: "taboo_no_silent_fallback",
          file: relPath,
          line: i + 1,
          snippet: scrubHygieneText((origLines[i] || "").trim().slice(0, 100)),
        });
      }
    }
  }

  if (isBlood && activeRuleIds.has("order_falsify_before_reframe")) {
    // 7. disconnected_blood_formal_verify
    const nsMatch = stripped.match(/\bnamespace\s+([A-Za-z_][A-Za-z0-9_]*)\.formal_verify\s*;/);
    if (nsMatch) {
      const pkg = nsMatch[1];
      const afterNs = stripped.slice(nsMatch.index + nsMatch[0].length);
      const siblingCallRe = new RegExp(`\\b${pkg}\\.(?!formal_verify\\b)[A-Za-z_][A-Za-z0-9_]*\\.`);
      const siblingUseRe = new RegExp(`\\buse\\s+${pkg}\\.(?!formal_verify\\b)[A-Za-z_][A-Za-z0-9_]*`);
      const hasFns = /\bfn\s+[A-Za-z_][A-Za-z0-9_]*\s*\(/.test(afterNs);
      if (hasFns && !siblingCallRe.test(afterNs) && !siblingUseRe.test(afterNs)) {
        const line = offsetToLineNum(stripped, nsMatch.index);
        findings.push({
          kind: "disconnected_blood_formal_verify",
          lawId: "order_falsify_before_reframe",
          file: relPath,
          line,
          snippet: scrubHygieneText((origLines[line - 1] || "").trim().slice(0, 100)),
        });
      }
    }
  }

  return {
    hygieneViolation,
    quotientedTeardowns,
    documentedFallbacks,
    findingCount: findings.length,
    findings,
  };
}

function listCandidateFiles(targetDir) {
  try {
    const out = execFileSync("git", ["ls-files"], {
      cwd: targetDir,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    });
    return out
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter((rel) => rel && AUDIT_EXT_RE.test(rel));
  } catch {
    const found = [];
    const walk = (dir) => {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        if (SKIP_DIRS.has(ent.name)) continue;
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) walk(full);
        else if (AUDIT_EXT_RE.test(ent.name)) found.push(path.relative(targetDir, full));
      }
    };
    walk(targetDir);
    return found.sort();
  }
}

/**
 * Read-only polyglot cross-repository Thought-Law auditor (`.mjs/.cjs/.js/.ts/.py/.rs/.blood`).
 */
export function auditExternalRepository({ targetDir = process.cwd(), thoughtLawBook = null } = {}) {
  const absTarget = path.resolve(targetDir);
  if (!fs.existsSync(absTarget)) {
    throw new Error(`Target directory not found: "${absTarget}"`);
  }

  let isGitRepo = false;
  let commitCount = 0;
  try {
    const cnt = execFileSync("git", ["rev-list", "--count", "HEAD"], {
      cwd: absTarget,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    isGitRepo = true;
    commitCount = Number(cnt) || 0;
  } catch {
    isGitRepo = false;
  }

  const activeRuleIds = new Set(
    thoughtLawBook ? thoughtLawBook.rules.map((r) => r.id) : JS_DEFAULT_RULES,
  );

  const files = listCandidateFiles(absTarget);
  const byExtension = {};
  const findings = [];
  let hygieneViolations = 0;
  let quotientedTeardowns = 0;
  let documentedFallbacks = 0;

  for (const rel of files) {
    const ext = path.extname(rel).toLowerCase() || "(none)";
    byExtension[ext] = (byExtension[ext] || 0) + 1;

    const full = path.join(absTarget, rel);
    if (!fs.existsSync(full)) continue;
    let content;
    try {
      const stat = fs.statSync(full);
      if (stat.size > 1024 * 1024) continue;
      content = fs.readFileSync(full, "utf8");
    } catch {
      continue;
    }

    const res = auditSourceContent({ relPath: rel, content, activeRuleIds });
    if (res.hygieneViolation) hygieneViolations++;
    quotientedTeardowns += res.quotientedTeardowns;
    documentedFallbacks += res.documentedFallbacks;
    findings.push(...res.findings);
  }

  return {
    targetDir: absTarget,
    isGitRepo,
    commitCount,
    filesScanned: files.length,
    byExtension,
    hygieneViolations,
    quotientedTeardowns,
    documentedFallbacks,
    findingCount: findings.length,
    findings,
  };
}
