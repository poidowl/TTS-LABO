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
 *   node tools/repo_guard.mjs --ref origin/Carbon  # 任意のブランチ/コミットを検査
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const refIdx = args.indexOf("--ref");
const targetRef = refIdx >= 0 ? args[refIdx + 1] : null;
const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");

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

const files = listTrackedFiles(targetRef);
const errors = [];
const warnings = [];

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
