#!/usr/bin/env node
/**
 * tools/repo_guard.mjs — TTS-LABO 暴走防止ガードレール（Neon 管理）
 *
 * 目的:
 *   1. 非公開音声素材・KOEP・WAV 等の公開リポジトリ混入を自動ブロック
 *   2. ルート直下の実験フォルダ乱立・フォーマット増殖を検知
 *   3. 統一ゲート (src/unified_gate.mjs) と CI 契約の存在を保証
 *   4. 新規コーデック (src/koe3*.mjs 等) に「フレーム別 MAE / 無音床 / 因果監査」テストを要求
 *
 * 使い方:
 *   node tools/repo_guard.mjs                # 現在の作業ツリー (git ls-files) を検査
 *   node tools/repo_guard.mjs --refs branch NAME   # git switch -c の前に origin と照合
 *   node tools/repo_guard.mjs --ref origin/Carbon  # 任意のブランチ/コミットを検査
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const refIdx = args.indexOf("--ref");
const targetRef = refIdx >= 0 ? args[refIdx + 1] : null;
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function listTrackedFiles(ref) {
  const gitArgs = ref
    ? ["ls-tree", "-r", "--name-only", ref]
    : ["ls-files"];
  const out = execFileSync("git", gitArgs, { cwd: repoRoot, encoding: "utf8" });
  return out.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
}

function readRepoFile(relPath, ref) {
  if (ref) {
    try {
      return execFileSync("git", ["show", `${ref}:${relPath}`], { cwd: repoRoot, encoding: "utf8" });
    } catch {
      return null;
    }
  }
  const full = path.join(repoRoot, relPath);
  return fs.existsSync(full) ? fs.readFileSync(full, "utf8") : null;
}

// A files-backend ref is both a path and a potential directory prefix.
// Compare whole components, never string prefixes. Keep the exact spelling for Git.
function folded(s) {
  return s.normalize("NFD").toUpperCase().normalize("NFD");
}

export function conflicts(existing, proposed) {
  const names = new Map(Array.from(existing, a => [a, folded(a)]));
  const bad = new Set();
  for (const b of proposed) {
    const y = folded(b);
    for (const [a, x] of names) {
      if (a === b) continue;
      if (x === y || x.startsWith(y + "/") || y.startsWith(x + "/")) {
        bad.add([a, b].sort().join(" <> ") + (x === y ? " (case alias)" : " (file/directory)"));
      }
    }
    names.set(b, y);
  }
  return [...bad];
}

const heads = "refs/heads/";
const tracking = "refs/remotes/origin/";
function gitLines(cwd, ...argv) {
  const data = execFileSync("git", argv, { cwd, stdio: ["ignore", "pipe", "pipe"], timeout: 30_000 });
  return new TextDecoder("utf8", { fatal: true }).decode(data).split("\n").filter(Boolean);
}
function localNames(cwd, root) {
  return gitLines(cwd, "for-each-ref", "--format=%(refname)", root).map(ref => ref.slice(root.length));
}

// This installation uses one heads mapping and optional negative exclusions.
// Do not guess when an operator has configured a different namespace.
export function selectedHeads(specs, branches) {
  const positive = specs.filter(s => !s.startsWith("^"));
  const negative = specs.filter(s => s.startsWith("^"));
  if (positive.length !== 1 || positive[0].replace(/^\+/, "") !== heads + "*:" + tracking + "*" ||
      negative.some(s => !s.startsWith("^" + heads) || /\*.+|:/.test(s))) {
    throw new Error("unsupported remote.origin.fetch mapping; inspect before fetching");
  }
  return branches.filter(b => !negative.some(s => s.endsWith("*")
    ? (heads + b).startsWith(s.slice(1, -1)) : heads + b === s.slice(1)));
}

export function checkRefs(cwd, action, branch, expected) {
  if (!["fetch", "branch", "push"].includes(action)) throw new Error("expected --refs fetch|branch NAME|push NAME [expected-oid]");
  if (action !== "fetch") {
    if (!branch || branch.startsWith("-")) throw new Error("invalid branch name");
    gitLines(cwd, "check-ref-format", heads + branch);
  }
  if (action === "push") {
    const urls = gitLines(cwd, "remote", "get-url", "--push", "--all", "origin");
    if (urls.length !== 1 || urls[0] !== gitLines(cwd, "remote", "get-url", "origin")[0]) {
      throw new Error("origin push destination differs from the inspected remote");
    }
  }
  const remote = new Map();
  for (const line of gitLines(cwd, "ls-remote", "--refs", "--heads", "origin")) {
    const [oid, ref] = line.split("\t");
    if (!ref?.startsWith(heads) || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(oid)) throw new Error("invalid origin head advertisement");
    remote.set(ref.slice(heads.length), oid);
  }
  const specs = gitLines(cwd, "config", "--get-all", "remote.origin.fetch");
  const tracked = ["HEAD", ...localNames(cwd, tracking)];
  const selected = selectedHeads(specs, [...remote.keys()]);
  if (selected.includes("HEAD") || branch === "HEAD") throw new Error("reserved origin/HEAD");
  let issues;
  if (action === "fetch") {
    if (!selected.length) throw new Error("empty origin selection; refusing implicit wildcard fetch");
    issues = conflicts(tracked, selected);
  } else {
    // An exact, already published Carbon update is safe with ^refs/heads/carbon/*.
    // A NEW name has to be portable against *all* heads, including hidden ones.
    const current = remote.get(branch);
    if (expected !== undefined && (current ?? "-") !== expected) throw new Error("origin tip changed for " + branch + "; refresh before retrying");
    issues = conflicts([...localNames(cwd, heads), ...tracked, ...(current ? selected : remote.keys())], [branch]);
    if (!issues.length && !selectedHeads(specs, [branch]).length) throw new Error("branch excluded by remote.origin.fetch: " + branch);
  }
  if (issues.length) throw new Error("origin ref collision (" + issues.length + "): " + issues.slice(0, 3).join(", "));
  // No wildcard: heads added after ls-remote cannot enter this fetch.
  const prefix = specs.some(s => s.startsWith("+")) ? "+" : "";
  return action === "fetch" ? selected.map(b => prefix + heads + b + ":" + tracking + b) : [];
}

const main = import.meta.main ?? (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url));
if (main && args[0] === "--refs") {
  try {
    const plan = checkRefs(process.cwd(), ...args.slice(1));
    if (plan.length) process.stdout.write(plan.join("\n") + "\n");
  } catch (error) {
    // Never copy stderr from an authenticated transport into the log.
    const why = error.cmd ? "git " + error.cmd.split(" ")[1] + " failed (" + (error.code ?? error.status) + ")" : error.message;
    console.error("[REF] " + (args[1] ?? "") + " held: " + why);
    process.exitCode = 1;
  }
} else if (main) {
  auditRepository();
}

function auditRepository() {
const files = listTrackedFiles(targetRef);
const errors = [];
const warnings = [];
for (const root of [heads, tracking]) {
  for (const pair of conflicts([], localNames(repoRoot, root))) errors.push("[REF] " + root + " " + pair);
}

// 1. 非公開音声・メディア・KOEP 混入チェック
const ALLOWED_SYNTH_KOE = new Set([
  "01_koe_miyako_genso.koe",
]);
const ALLOWED_SYNTH_KOE_PREFIXES = [
  "concepts/koe-meta/examples/",
  "neon/",
];

const FORBIDDEN_EXT_RE = /\.(koep|wav|mp3|mp4|flac|ogg|m4a|zip|tar|gz)$/i;
const PRIVATE_PAIR_KOE_RE = /(?:^|\/)\d+_(?:69|72)\.koe$/i;

for (const f of files) {
  if (FORBIDDEN_EXT_RE.test(f)) {
    errors.push(`[LEAK] 禁止拡張子ファイルが追跡されています: ${f}`);
  }
  if (PRIVATE_PAIR_KOE_RE.test(f)) {
    errors.push(`[LEAK] 研究用ペア素材 (*.koe) が追跡されています: ${f}`);
  } else if (/\.koe$/i.test(f)) {
    const ok = ALLOWED_SYNTH_KOE.has(f) || ALLOWED_SYNTH_KOE_PREFIXES.some(p => f.startsWith(p));
    if (!ok) {
      errors.push(`[LEAK] 許可リスト外の .koe ファイルです（合成専用であることを確認のうえ許可リストへ）: ${f}`);
    }
  }
}

// 2. ルート直下の実験ディレクトリ乱立チェック
const ALLOWED_ROOT_DIRS = new Set([
  ".github",
  "concepts",
  "koe-rgb-lag",
  "lean",
  "neon",
  "src",
  "test",
  "tools",
]);
// Keep the published Pages URL and its social preview, not a new experiment root.
const PUBLIC_PAGE_FILES = new Set(["linedance/index.html", "linedance/og.png"]);
const rootDirs = new Set();
for (const f of files) {
  if (PUBLIC_PAGE_FILES.has(f)) continue;
  const slash = f.indexOf("/");
  if (slash > 0) rootDirs.add(f.slice(0, slash));
}
for (const d of rootDirs) {
  if (!ALLOWED_ROOT_DIRS.has(d)) {
    errors.push(`[CLUTTER] 未承認のルート直下ディレクトリがあります（concepts/ または neon/ 等へ整理してください）: ${d}/`);
  }
}

// 3. 統一ゲート存在チェック
if (!files.includes("src/unified_gate.mjs")) {
  warnings.push("[GATE] src/unified_gate.mjs がこのブランチに存在しません（main へのマージ前に統一ゲート準拠が必要）");
}

// 4. KOE3 等の新規コーデックに対するフレーム別 MAE・無音床テスト要求
const koe3Codecs = files.filter(f => /^src\/koe3.*\.mjs$/i.test(f));
for (const codec of koe3Codecs) {
  const testFile = codec.replace(/^src\//, "test/").replace(/\.mjs$/, ".test.mjs");
  const testBody = readRepoFile(testFile, targetRef);
  if (!testBody) {
    errors.push(`[AUDIT] 新規コーデック ${codec} に対応するテスト ${testFile} がありません`);
  } else {
    const hasSpecMae = /spec.*mae|erb.*mae|mae.*2\.0|2\.0\s*dB/i.test(testBody);
    const hasQuietCheck = /quiet|silence|floor/i.test(testBody);
    if (!hasSpecMae || !hasQuietCheck) {
      errors.push(
        `[AUDIT] ${testFile} は全体RMSだけでなくフレーム別スペクトルMAE(<=2.0dB)と無音部ノイズ検査を含める必要があります (specMae=${hasSpecMae}, quiet=${hasQuietCheck})`
      );
    }
  }
}

// 結果出力
const label = targetRef || "HEAD (working index)";
console.log(`=== TTS-LABO Repo Guard (${label}) | ${files.length} tracked files ===`);
for (const w of warnings) console.log(`  WARN : ${w}`);
for (const e of errors) console.log(`  FAIL : ${e}`);

if (errors.length > 0) {
  console.log(`\nRESULT: FAIL (${errors.length} error(s), ${warnings.length} warning(s))`);
  process.exit(1);
}
console.log(`\nRESULT: PASS (0 errors, ${warnings.length} warning(s))`);
}
