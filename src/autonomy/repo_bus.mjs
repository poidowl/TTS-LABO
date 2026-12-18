/**
 * src/autonomy/repo_bus.mjs — Zero-Human Cross-Branch Git Telemetry Resolver
 *
 * Eliminates the human (P) copy-paste relay between `core`, `Astra`, `Carbon`, `LIVE`, and `LIVE_MACHINE`.
 * Reads cross-branch refs and `origin/LIVE_MACHINE:MACHINE_STATUS.md` strictly read-only via `git`
 * (never switches branches, never mutates working tree, and degrades cleanly in shallow CI).
 */

import { execFileSync } from "node:child_process";

function resolveGitBin() {
  for (const cand of ["/usr/local/bin/git", "/opt/homebrew/bin/git", "git"]) {
    try {
      execFileSync(cand, ["--version"], { stdio: "ignore" });
      return cand;
    } catch (_) {}
  }
  return "git";
}

function tryGit(git, args, cwd) {
  try {
    return execFileSync(git, args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch (_) {
    return null;
  }
}

/**
 * Parse sanitized public machine health & job signals from `MACHINE_STATUS.md` text.
 */
export function parseMachineStatusMarkdown(mdText) {
  if (!mdText) {
    return {
      available: false,
      latestPromotedSha: null,
      hosts: {},
      recentFailureCount: 0,
    };
  }
  const lines = mdText.split(/\r?\n/);
  let latestPromotedSha = null;
  let recentFailureCount = 0;
  for (const line of lines) {
    const m = line.match(/`([0-9a-f]{7,40})`\s+promoted/i);
    if (m && !latestPromotedSha) latestPromotedSha = m[1];
    if (/\bfailed\b|\bNG:/i.test(line)) recentFailureCount++;
  }

  const parseHost = (hostKey, headerPattern) => {
    const idx = lines.findIndex((l) => headerPattern.test(l));
    if (idx < 0) return { present: false };
    const hdr = lines[idx];
    const reachable = /到達:\s*OK/i.test(hdr);
    const stopSwitchOff = /停止スイッチ:\s*OFF/i.test(hdr);
    let okJobs = 0;
    let ngJobs = 0;
    for (let i = idx + 1; i < Math.min(lines.length, idx + 18); i++) {
      if (lines[i].startsWith("### ")) break;
      if (/^-\s+`[^`]+`.*\bOK:/i.test(lines[i])) okJobs++;
      if (/^-\s+`[^`]+`.*\bNG:/i.test(lines[i])) ngJobs++;
    }
    return {
      present: true,
      host: hostKey,
      reachable,
      stopSwitchOff,
      recentOkJobs: okJobs,
      recentNgJobs: ngJobs,
    };
  };

  return {
    available: true,
    latestPromotedSha,
    recentFailureCount,
    hosts: {
      m6: parseHost("m6", /^###\s+.*\(m6\)/i),
      galleria: parseHost("galleria", /^###\s+.*\(galleria\)/i),
    },
  };
}

/**
 * Read cross-branch state (`core`, `Astra`, `Carbon`, `LIVE`, `LIVE_MACHINE`) without human relay.
 */
export function pollRepositoryBus({ cwd = process.cwd() } = {}) {
  const git = resolveGitBin();
  const currentBranch = tryGit(git, ["branch", "--show-current"], cwd) || "detached";

  const readRefHead = (ref) => {
    const out = tryGit(git, ["log", "-n", "1", "--format=%h|%cI|%s", ref], cwd);
    if (!out) return null;
    const [sha, committedAt, ...rest] = out.split("|");
    return { ref, sha, committedAt, subject: rest.join("|") };
  };

  const refs = {
    core: readRefHead("HEAD"),
    originCore: readRefHead("origin/core"),
    originAstra: readRefHead("origin/Astra"),
    originCarbon: readRefHead("origin/Carbon"),
    originLive: readRefHead("origin/LIVE"),
    originLiveMachine: readRefHead("origin/LIVE_MACHINE"),
  };

  const machineMd = tryGit(git, ["show", "origin/LIVE_MACHINE:MACHINE_STATUS.md"], cwd);
  const machineStatus = parseMachineStatusMarkdown(machineMd);

  return {
    currentBranch,
    refs,
    machineStatus,
    syncHealthy:
      !refs.originCore ||
      !refs.core ||
      refs.core.sha === refs.originCore.sha ||
      currentBranch === "core",
  };
}
