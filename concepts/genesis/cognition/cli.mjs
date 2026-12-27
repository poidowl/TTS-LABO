#!/usr/bin/env node
/**
 * CLI for TTS — Thinking Theory Synthesis / 思考理論合成
 * (`concepts/genesis/cognition/cli.mjs`).
 *
 * Commands:
 *   study [--json]       Run full mine -> discover -> train -> 5-agent benchmark -> ablation lab
 *   path-study [--json]  Run 10-workspace execution-path quotient & IDEAL_FP differential mirror
 *   mine [--json]        Mine TTS-LABO git history & lab docs into struggle dipoles
 *   discover [--json]    Discover counterfactual ThoughtLawBook vs naive imitation baseline
 *   ablate [--json]      Print surgical leave-one-law-out & structural ablation matrix
 *   critique [--json]    Show theoretical breakdown of Acoustic Genesis transferred to thought
 */

import { buildAcousticGenesisCritique, runCognitiveFeasibilityStudy } from "./ablation_lab.mjs";
import { mineTtsLaboCorpus } from "./corpus_miner.mjs";
import { auditThoughtLawBook, discoverThoughtLaws, induceNaiveImitationLaws } from "./law_inducer.mjs";
import { runExecutionPathUnificationStudy } from "./unfamiliar_ug_arena.mjs";

const args = process.argv.slice(2);
const cmd = args[0] || "study";
const asJson = args.includes("--json");

function printPathStudySummary(ps) {
  console.log("\n=== Execution-Path Quotient & IDEAL_FP Differential Mirror (10 Multi-File Workspaces) ===");
  for (const [key, c] of Object.entries(ps.conditions)) {
    console.log(
      `  ${key.padEnd(28)} recall=${c.truePositives}/${c.buggyCount} (${c.buggyRecall.toFixed(2)})  IDEAL_FP=${c.idealFpCount}/${c.cleanCount} (${c.idealFpRate.toFixed(2)})  sealedRepair=${c.sealedRepairPassed}/${c.buggyCount}  witnessReg=${c.witnessRegressionsVerified}/${c.buggyCount}  F1=${c.f1.toFixed(3)}`,
    );
  }
}

function printStudySummary(study) {
  console.log("=== TTS (Thinking Theory Synthesis) Feasibility Study ===");
  const s = study.corpusSummary;
  console.log(
    `Corpus: ${s.commitsAnalyzed} commits (excludedSelf=${s.excludedSelfCommits}), ${s.docsAnalyzed} lab docs, ${s.dipolesFound} struggle dipoles, ${s.totalTransitions} transitions (train=${s.trainCount}, holdout=${s.holdoutCount}, scars=${s.scarCount}, cures=${s.cureCount})`,
  );
  console.log(
    `ThoughtLawBook: ${study.lawBookAudit.ruleCount} rules, ${study.lawBookAudit.byteLength} B, audit=${study.lawBookAudit.ok ? "PASS" : "FAIL"}`,
  );
  console.log("\n--- 5-Agent Unseen Coding Arena (6 JS VM Challenges) ---");
  for (const [mode, bench] of Object.entries(study.agentBenchmarks)) {
    console.log(
      `  ${mode.padEnd(22)} devProxy=${bench.devProxyMean.toFixed(3)}  sealed=${bench.sealedPassed}/${bench.challengeCount}  reproduced=${bench.pastFailuresReproduced} [${bench.reproducedFailureIds.join(", ") || "none"}]`,
    );
  }
  console.log("\n--- Structural Ablations (baseline symbolic_law = " + study.ablation.baselineSealedPassed + "/6) ---");
  console.log(
    `  without L- (anti-scar) : ${study.ablation.withoutAntiScar.sealedPassed}/6 (${study.ablation.withoutAntiScar.deltaPassed})  reproduced=[${study.ablation.withoutAntiScar.reproducedFailureIds.join(", ")}]`,
  );
  console.log(
    `  without L|> (order)    : ${study.ablation.withoutOrderLaws.sealedPassed}/6 (${study.ablation.withoutOrderLaws.deltaPassed})  reproduced=[${study.ablation.withoutOrderLaws.reproducedFailureIds.join(", ")}]`,
  );
  console.log(
    `  neural CF 50% ablated  : ${study.ablation.neuralCf50PctUnitAblation.sealedPassed}/6 (${study.ablation.neuralCf50PctUnitAblation.deltaPassed})  reproduced=[${study.ablation.neuralCf50PctUnitAblation.reproducedFailureIds.join(", ")}]`,
  );
  console.log("\n--- Leave-One-Law-Out Ablation ---");
  for (const row of study.ablation.leaveOneOut) {
    const tag = row.deltaPassed < 0 ? `DROP ${row.deltaPassed}` : "0";
    const broken = row.brokenTasks.map((b) => `${b.id}:${b.failure}`).join(", ") || "none";
    console.log(`  -${row.ablatedRuleId.padEnd(30)} [${row.kind.padEnd(7)}] -> ${row.sealedPassed}/6 (${tag}) broken=[${broken}]`);
  }
  if (study.executionPathStudy) printPathStudySummary(study.executionPathStudy);
}

if (cmd === "mine") {
  const corpus = mineTtsLaboCorpus({ repoRoot: process.cwd() });
  console.log(JSON.stringify(asJson ? corpus : { summary: corpus.summary, docInventory: corpus.docInventory }, null, 2));
} else if (cmd === "discover") {
  const corpus = mineTtsLaboCorpus({ repoRoot: process.cwd() });
  const naive = induceNaiveImitationLaws(corpus);
  const laws = discoverThoughtLaws(corpus);
  console.log(
    JSON.stringify(
      {
        audit: auditThoughtLawBook(laws.toJSON()),
        naiveBook: naive.toJSON(),
        thoughtLawBook: laws.toJSON(),
      },
      null,
      2,
    ),
  );
} else if (cmd === "critique") {
  console.log(JSON.stringify(buildAcousticGenesisCritique(), null, 2));
} else if (cmd === "ablate") {
  const study = runCognitiveFeasibilityStudy({ repoRoot: process.cwd() });
  console.log(JSON.stringify(study.ablation, null, 2));
} else if (cmd === "path-study") {
  const corpus = mineTtsLaboCorpus({ repoRoot: process.cwd() });
  const laws = discoverThoughtLaws(corpus);
  const ps = runExecutionPathUnificationStudy({ thoughtLawBook: laws });
  if (asJson) {
    console.log(JSON.stringify(ps, null, 2));
  } else {
    printPathStudySummary(ps);
  }
} else if (cmd === "study") {
  const study = runCognitiveFeasibilityStudy({ repoRoot: process.cwd() });
  if (asJson) {
    console.log(JSON.stringify(study, null, 2));
  } else {
    printStudySummary(study);
  }
} else {
  console.error(`Unknown command "${cmd}". Use: study | path-study | mine | discover | ablate | critique [--json]`);
  process.exit(1);
}
