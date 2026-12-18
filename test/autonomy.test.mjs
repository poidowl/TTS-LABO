import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  BUILTIN_AUTOPILOT_PROPOSALS,
  applyColloquialPhonologyKoe,
  applyFastSpeechCoarticulationKoe,
  applyTsuyaVoiceKoeShader,
  computeLedgerEntryHash,
  encodeKaruiToKoe,
  evaluateAutopilotProposals,
  generateParametricProposals,
  parseMachineStatusMarkdown,
  pollRepositoryBus,
  runAutopilotCycle,
  runConstitutionalGuard,
  warpKoePhoneticElastic,
} from "../src/index.mjs";

const GIT_BIN = fs.existsSync("/usr/local/bin/git") ? "/usr/local/bin/git" : "git";

test("Constitutional Guard passes on real repository with >= 56 preserved falsified hypotheses and 52B KOE1 invariant", () => {
  const report = runConstitutionalGuard({ repoRoot: process.cwd() });
  assert.equal(report.passed, true, `Unexpected violations: ${JSON.stringify(report.violations)}`);
  assert.equal(report.koeFrameBytes, 52);
  assert.ok(report.preservedMarkdownFalsifiedCount >= 48);
  assert.ok(report.autopilotFalsifiedCount >= 8);
  assert.ok(report.totalPreservedFalsifications >= 56);
  assert.equal(report.violations.length, 0);
});

test("Constitutional Guard blocks deleted falsified hypotheses, tampered ledger hash chains, and forbidden binaries", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttslabo-guard-test-"));
  try {
    execFileSync(GIT_BIN, ["init", "-q"], { cwd: tmpDir });
    fs.mkdirSync(path.join(tmpDir, "concepts/cinderella"), { recursive: true });

    fs.writeFileSync(
      path.join(tmpDir, "concepts/cinderella/HYPOTHESES.md"),
      "# Hypotheses\n| **`H1-v0`** | deleted others |\n",
      "utf8"
    );
    fs.writeFileSync(path.join(tmpDir, "leak.wav"), Buffer.from("RIFF0000WAVEfmt ", "ascii"));

    const genesisHash = computeLedgerEntryHash("GENESIS_CORE_V08", {
      index: 0,
      id: "AUTO-TEST-0",
      status: "AUTO_FALSIFIED",
      hypothesis: "h",
      retractionCondition: "r",
    });
    fs.writeFileSync(
      path.join(tmpDir, "concepts/cinderella/autopilot_ledger.json"),
      JSON.stringify({
        entries: [
          {
            index: 0,
            id: "AUTO-TEST-0",
            status: "AUTO_FALSIFIED",
            hypothesis: "TAMPERED_HYPOTHESIS",
            retractionCondition: "r",
            chainHash: genesisHash,
          },
        ],
      }),
      "utf8"
    );

    execFileSync(GIT_BIN, ["add", "."], { cwd: tmpDir });
    const badReport = runConstitutionalGuard({ repoRoot: tmpDir });
    assert.equal(badReport.passed, false);
    assert.ok(
      badReport.violations.some((v) => v.startsWith("falsified_hypotheses_deleted:")),
      `Expected falsified_hypotheses_deleted violation, got ${JSON.stringify(badReport.violations)}`
    );
    assert.ok(
      badReport.violations.includes("forbidden_binary_extension:leak.wav"),
      `Expected forbidden_binary_extension:leak.wav, got ${JSON.stringify(badReport.violations)}`
    );
    assert.ok(
      badReport.violations.some((v) => v.startsWith("ledger_hash_chain_tampered_at_0:")),
      `Expected ledger_hash_chain_tampered_at_0, got ${JSON.stringify(badReport.violations)}`
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Zero-Relay Cross-Branch Git Telemetry Bus parses LIVE_MACHINE status without human copy-paste", () => {
  const sampleMd = [
    "# LIVE Machine Status",
    "- `08882c6` promoted cleanly",
    "### M6 (m6) — 到達: OK / 停止スイッチ: OFF",
    "- `job_m6_01` OK: 12 passed",
    "### GALLERIA (galleria) — 到達: OK / 停止スイッチ: OFF",
    "- `job_gpu_01` OK: gpu alive",
  ].join("\n");
  const parsed = parseMachineStatusMarkdown(sampleMd);
  assert.equal(parsed.available, true);
  assert.equal(parsed.latestPromotedSha, "08882c6");
  assert.equal(parsed.hosts.m6.reachable, true);
  assert.equal(parsed.hosts.m6.stopSwitchOff, true);
  assert.equal(parsed.hosts.m6.recentOkJobs, 1);
  assert.equal(parsed.hosts.galleria.reachable, true);

  const liveBus = pollRepositoryBus({ cwd: process.cwd() });
  assert.equal(liveBus.syncHealthy, true);
  assert.ok(liveBus.refs.core && liveBus.refs.core.sha.length >= 7);
});

test("Autopilot v3 preserves historical replay, promotes Full-Ear 10-gate AUTO-H25-v1 as activeChampion, and preserves 52B KOE1", () => {
  const raw = applyTsuyaVoiceKoeShader(encodeKaruiToKoe("しずかにすこしずつちかづく。").koeBytes);
  const warped = warpKoePhoneticElastic(raw, { speedScale: 1.55 }).koeBytes;
  const healed = applyFastSpeechCoarticulationKoe(warped, { speedScale: 1.55 });
  const colloq = applyColloquialPhonologyKoe(warped, { speedScale: 1.55 });
  assert.equal(healed.byteLength, warped.byteLength);
  assert.equal(colloq.byteLength, warped.byteLength);
  assert.equal((colloq.byteLength - 16) % 52, 0);

  // Verify subset covering historical replay routing outcomes + Round-8 pudding/colloquial checks
  const subset = BUILTIN_AUTOPILOT_PROPOSALS.filter((p) =>
    ["AUTO-H17-v0", "AUTO-H18-ABX", "AUTO-H19-v0b", "AUTO-H20-v0a", "AUTO-H20-v1"].includes(p.id)
  );
  const report = evaluateAutopilotProposals(subset);
  const byId = Object.fromEntries(report.decisions.map((d) => [d.id, d]));
  assert.equal(byId["AUTO-H17-v0"].status, "AUTO_PRUNED_KAWANNE");
  assert.equal(byId["AUTO-H18-ABX"].status, "ASYNC_LIVE_ABX_QUEUE");
  assert.equal(byId["AUTO-H19-v0b"].status, "AUTO_FALSIFIED");
  assert.equal(byId["AUTO-H20-v0a"].status, "AUTO_FALSIFIED");
  assert.equal(byId["AUTO-H20-v1"].status, "AUTO_PROMOTED_PARETO_WIN");
  assert.equal(byId["AUTO-H20-v1"].metrics.candCleanRuns, "12/12");
  assert.ok(byId["AUTO-H20-v1"].metrics.minGeminateClosureDropDb >= 60.0);

  const dry = runAutopilotCycle({ repoRoot: process.cwd(), exploreCount: 1, seed: 20261218, dryRun: true });
  assert.equal(dry.dryRun, true);
  assert.equal(dry.activeChampionId, "AUTO-H25-v1");
  const explored = generateParametricProposals(42, 3, 10);
  assert.equal(explored.length, 3);
  assert.ok(explored.every((p) => p.judgeMode === "full_ear_10_gate" && typeof p.renderWaveform === "function"));
});
