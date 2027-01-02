#!/usr/bin/env node
/**
 * Re-score Jidou v1.0–v1.3 from git worktrees on DEV + sealed held-out.
 * Does not modify those commits. Missing APIs are recorded as not measured.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const VERSIONS = [
  { id: "v1.0", commit: "60a046e7" },
  { id: "v1.1", commit: "a3e87b32" },
  { id: "v1.2", commit: "47ac7d49" },
  { id: "v1.3", commit: "ff54f4fa" },
];

function parseArgs(argv) {
  const opts = { out: null, split: "both", limit: 0, closedLoop: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--out") opts.out = path.resolve(argv[++i]);
    else if (a === "--split") opts.split = argv[++i];
    else if (a === "--limit") opts.limit = Number(argv[++i]);
    else if (a === "--no-closed-loop") opts.closedLoop = false;
    else throw new Error(`Unknown option: ${a}`);
  }
  if (!opts.out) throw new Error("Missing --out");
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jidou-history-"));
const summary = { versions: [] };

try {
  for (const ver of VERSIONS) {
    const wt = path.join(workRoot, ver.id);
    execFileSync("git", ["worktree", "add", "--detach", wt, ver.commit], { cwd: ROOT, stdio: "pipe" });
    const mod = path.join(wt, "src/mimi_jidou.mjs");
    if (!fs.existsSync(mod)) {
      summary.versions.push({ ...ver, measured: false, reason: "src/mimi_jidou.mjs missing" });
      continue;
    }
    const out = path.join(workRoot, `${ver.id}.json`);
    const args = [
      path.join(ROOT, "tools/carbon-eval/run_jidou_split_eval.mjs"),
      "--jidou-module", mod,
      "--split", opts.split,
      "--out", out,
    ];
    if (opts.limit > 0) args.push("--limit", String(opts.limit));
    if (!opts.closedLoop) args.push("--no-closed-loop");
    try {
      execFileSync(process.execPath, args, { cwd: ROOT, stdio: "inherit" });
      const report = JSON.parse(fs.readFileSync(out, "utf8"));
      summary.versions.push({ ...ver, measured: true, splits: report.splits });
    } catch (err) {
      summary.versions.push({ ...ver, measured: false, reason: String(err.message || err) });
    }
  }
} finally {
  for (const ver of VERSIONS) {
    const wt = path.join(workRoot, ver.id);
    try {
      execFileSync("git", ["worktree", "remove", "--force", wt], { cwd: ROOT, stdio: "pipe" });
    } catch {
      // worktree may not have been created
    }
  }
}

fs.mkdirSync(path.dirname(opts.out), { recursive: true });
fs.writeFileSync(opts.out, JSON.stringify(summary, null, 2) + "\n");
console.log(`wrote ${opts.out}`);
