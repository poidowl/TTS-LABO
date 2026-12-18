#!/usr/bin/env node
/**
 * tools/core_autopilot.mjs — Unattended CLI / Cron / Launchd Daemon Runner for `core`
 *
 * Usage:
 *   node tools/core_autopilot.mjs                           # Run pending built-in cycle + update ledger/outbox
 *   node tools/core_autopilot.mjs --explore 2 --seed 42     # Explore N new parametric hypotheses autonomously
 *   node tools/core_autopilot.mjs --verify                  # CI read-only verification (0 disk writes + guard check)
 *   node tools/core_autopilot.mjs --commit                  # Auto-commit clean ledger/outbox on `core` (autopush handles push!)
 *   node tools/core_autopilot.mjs --daemon --interval-sec 900 --max-cycles 4 --explore 1 --commit
 */

import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { runAutopilotCycle } from "../src/autonomy/core_autopilot.mjs";
import { runConstitutionalGuard } from "./constitutional_guard.mjs";

const __filename = fileURLToPath(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(__filename), "..");

function resolveGitBin() {
  for (const cand of ["/usr/local/bin/git", "/opt/homebrew/bin/git", "git"]) {
    try {
      execFileSync(cand, ["--version"], { stdio: "ignore" });
      return cand;
    } catch (_) {}
  }
  return "git";
}

function autoCommitLedgerIfChanged(repoRoot, summary) {
  const git = resolveGitBin();
  const branch = execFileSync(git, ["branch", "--show-current"], {
    cwd: repoRoot,
    encoding: "utf8",
  }).trim();

  // Safety rail: never auto-commit on `main` or `LIVE_MACHINE`
  if (branch === "main" || branch === "LIVE_MACHINE" || !branch) {
    return { committed: false, reason: `protected_or_detached_branch:${branch}` };
  }

  const targets = [
    "concepts/cinderella/autopilot_ledger.json",
    "concepts/cinderella/handoff_queue.json",
  ];
  const diff = execFileSync(git, ["status", "--porcelain", "--", ...targets], {
    cwd: repoRoot,
    encoding: "utf8",
  }).trim();
  if (!diff) {
    return { committed: false, reason: "no_ledger_or_queue_changes" };
  }

  // Constitutional firewall MUST pass before staging or committing anything!
  const guard = runConstitutionalGuard({ repoRoot, extraPaths: targets });
  if (!guard.passed) {
    throw new Error(`Constitutional Guard blocked autonomous commit: ${guard.violations.join(", ")}`);
  }

  execFileSync(git, ["add", "--", ...targets], { cwd: repoRoot });
  const msg = `chore(autopilot): cycle ledger=${summary.totalEntries} (win=${summary.counts.AUTO_PROMOTED_PARETO_WIN}, falsified=${summary.counts.AUTO_FALSIFIED}, pruned=${summary.counts.AUTO_PRUNED_KAWANNE})`;
  execFileSync(git, ["commit", "-m", msg], { cwd: repoRoot });
  const sha = execFileSync(git, ["rev-parse", "--short", "HEAD"], {
    cwd: repoRoot,
    encoding: "utf8",
  }).trim();
  return { committed: true, branch, sha, message: msg };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const argv = process.argv.slice(2);
  let verifyOnly = false;
  let daemon = false;
  let autoCommit = false;
  let exploreCount = 0;
  let seed = 20261218;
  let intervalSec = 900;
  let maxCycles = Infinity;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--verify" || a === "--dry-run") verifyOnly = true;
    else if (a === "--daemon") daemon = true;
    else if (a === "--commit") autoCommit = true;
    else if (a === "--explore") exploreCount = Number(argv[++i]);
    else if (a === "--seed") seed = Number(argv[++i]);
    else if (a === "--interval-sec") intervalSec = Math.max(5, Number(argv[++i]));
    else if (a === "--max-cycles") maxCycles = Math.max(1, Number(argv[++i]));
    else if (a === "-h" || a === "--help") {
      console.log(
        [
          "Usage: node tools/core_autopilot.mjs [options]",
          "  --verify              Dry-run verification + Constitutional Guard check (exit 1 on violation)",
          "  --explore <N>         Autonomously synthesize, attack & judge N new parametric hypotheses",
          "  --seed <int>          Deterministic PRNG seed for parametric exploration",
          "  --commit              Stage & commit updated autopilot_ledger.json + handoff_queue.json (autopush syncs origin)",
          "  --daemon              Continuous unattended loop (--interval-sec 900 --max-cycles M)",
        ].join("\n")
      );
      process.exit(0);
    }
  }

  let cycleNum = 0;
  do {
    cycleNum++;
    const cycleRes = runAutopilotCycle({
      repoRoot: REPO_ROOT,
      exploreCount,
      seed: seed + cycleNum - 1,
      dryRun: verifyOnly,
    });
    const guard = runConstitutionalGuard({ repoRoot: REPO_ROOT });
    let commitRes = { committed: false, reason: "commit_flag_not_set" };
    if (!verifyOnly && autoCommit && guard.passed) {
      commitRes = autoCommitLedgerIfChanged(REPO_ROOT, cycleRes.ledgerSummary);
    }

    console.log(
      JSON.stringify(
        {
          cycle: cycleNum,
          guardPassed: guard.passed,
          totalPreservedFalsifications: guard.totalPreservedFalsifications,
          evaluatedThisCycle: cycleRes.evaluatedThisCycle,
          decisionsThisCycle: cycleRes.decisionsThisCycle.map((d) => ({
            id: d.id,
            status: d.status,
            reason: d.reason,
          })),
          ledgerSummary: cycleRes.ledgerSummary,
          handoffSummary: cycleRes.handoffSummary,
          commit: commitRes,
          violations: guard.violations,
        },
        null,
        2
      )
    );

    if (!guard.passed) process.exit(1);
    if (!daemon || cycleNum >= maxCycles) break;
    await sleep(intervalSec * 1000);
  } while (true);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
