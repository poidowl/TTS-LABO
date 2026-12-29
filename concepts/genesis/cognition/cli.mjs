#!/usr/bin/env node
/**
 * CLI for TTS — Thinking Theory Synthesis / 思考理論合成
 * (`concepts/genesis/cognition/cli.mjs`).
 *
 * Commands:
 *   study [--json]                Run full mine -> discover -> train -> 5-agent benchmark -> ablation lab
 *   path-study [--json]           Run 10-workspace execution-path quotient & IDEAL_FP differential mirror
 *   time-machine [--json]         Run walk-forward 12-snapshot real git time-machine & Canopy evolution
 *   salvo [--json]                Run the 3-volley salvo (live fixes, polyglot Blood 2.8.0/2.8.2, single-spine surgeon)
 *   chapter2 [--json]             Run Chapter 2: recursive Noeme invention, horizon vs speedup, ablation & collapse falsifiers
 *   chapter3 [--json]             Run Chapter 3 (alias: wukong): 108,000-li self-audit & Five-Fingers inscriptions
 *   expedition [--json] [--html file.html]  Run Second Galactic Expedition (Gen-1 volatile ternary + blind 3-mora dekita AKINA)
 *   manzai [--json] [--bundle file.json]    Run Genesis Manzai Duo study (132B FS01 x VesselOp x 5 Manzai Noemes)
 *   nareri [anything]             ナレリ壱号
 *   tsugeru scene... [--carry kana] [--model name | --prompt | --reply json] [--json]  Show one kana inscription
 *   shinwa [verse...] [--sign | --carry kana] [--head] [--json]   Lend a story to one coding decision
 *   hibiki [--train] [--html file.html] [--json] | --table seed   Learn and verify readable neural responses
 *   tameshi [--json] [--html file.html]   Replay twelve tasks and audit the tests themselves
 *   hoshi [--json]                Compare learned, fixed and uniform questions
 *   socrates csv [--json] [--html file.html]   Test rho and motion on DCC verbs
 *   utagau [--json]              Replay two rounds of doubt and check all readings
 *   yamato [source] [--reply=10 | --fuda] [--json]   Run a kana noeme program
 *   hodoku [--json]               Keep tied programs, ask a separating question, and exchange learned registers
 *   hodoku-history dirA dirB     Cross corpus content with split assignments in two local checkouts (JSON)
 *   audit-repo [dir] [--json]     Run read-only polyglot ThoughtLaw structural hazard scanner
 *   mine [--json]                 Mine TTS-LABO git history & lab docs into struggle dipoles
 *   discover [--json]             Discover counterfactual ThoughtLawBook vs naive imitation baseline
 *   ablate [--json]               Print surgical leave-one-law-out & structural ablation matrix
 *   critique [--json]             Show theoretical breakdown of Acoustic Genesis transferred to thought
 */

import { buildAcousticGenesisCritique, runCognitiveFeasibilityStudy } from "./ablation_lab.mjs";
import { runGenesisCognitionChapter2 } from "./collapse_falsifier.mjs";
import { mineTtsLaboCorpus } from "./corpus_miner.mjs";
import {
  auditExternalRepository,
  runPrequentialGitTimeMachineStudy,
} from "./git_time_machine.mjs";
import { runGenesisCognitionChapter3 } from "./godel_finger_lab.mjs";
import { runHodokuStudy } from "./hodoku.mjs";
import { auditHistorySplits } from "./hodoku_history.mjs";
import { auditThoughtLawBook, discoverThoughtLaws, induceNaiveImitationLaws } from "./law_inducer.mjs";
import { runThreeVolleySalvo } from "./single_spine_surgeon.mjs";
import { runExecutionPathUnificationStudy } from "./unfamiliar_ug_arena.mjs";

import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  formatSecondExpeditionSummary,
  renderSecondExpeditionHtml,
  runSecondGalacticExpedition,
} from "./dekita_expedition.mjs";
import {
  buildManzaiAuditionBundle,
  formatManzaiDuoSummary,
  runManzaiDuoGenesisStudy,
} from "./manzai_expedition.mjs";
import { makeTsugeruTrial, tsugeru } from "./tsugeru.mjs";
import { nareri } from "./nareri.mjs";
import { runHoshi } from "./hoshi.mjs";
import { blindPairs } from "./hoshi_pairs.mjs";
import { runYamato } from "./yamato.mjs";
import { questions, voiceOrView, fudaTrial, fudaSign, fudaWord, fudaSource, fudaScene, auditFuda } from "./yamato_cases.mjs";

const args = process.argv.slice(2);
const cmd = args[0] || "study";
const asJson = args.includes("--json");
const positionalArgs = args.slice(1).filter((a) => !a.startsWith("--"));

function printChapter2Summary(c2) {
  const hs = c2.horizonStudy;
  const fwi = hs.frozenWeightIntegrity;
  const hm = hs.horizonMetrics;
  console.log("=== Genesis Cognition Chapter 2: Recursive Noeme Invention & Collapse Boundary ===");
  console.log(
    `Frozen Scorer Integrity: ok=${fwi.ok ? "PASS" : "FAIL"}  maxAbsWeightDelta=${fwi.maxAbsWeightDelta}  digest=${String(fwi.afterDigest).slice(0, 16)}...`,
  );
  console.log("\n--- 7-Regime Unseen Holdout Ladder (10 length-16 sealed tasks) ---");
  for (const [key, r] of Object.entries(hs.regimes)) {
    console.log(
      `  ${key.padEnd(38)} solved=${String(r.solvedCount).padStart(2)}/${r.totalTasks}  u0MeanExp=${r.u0MeanExpansions.toFixed(1).padStart(6)}  totalExp=${String(r.totalExpansions).padStart(7)}`,
    );
  }
  console.log(
    `Speedup vs Horizon: M0 u0 speedup=${hm.tier0U0SpeedupRatio}x (deltaSolved=${hm.tier0HorizonDelta})  20x overtime delta=${hm.overtime20xDelta}  Gen1=${hm.gen1HorizonDelta >= 0 ? "+" : ""}${hm.gen1HorizonDelta}  Gen2=${hm.gen2HorizonDelta >= 0 ? "+" : ""}${hm.gen2HorizonDelta}  Gen3=${hm.gen3HorizonDelta >= 0 ? "+" : ""}${hm.gen3HorizonDelta}`,
  );
  console.log("\n--- Basis Invention Certificates ---");
  for (const inv of hs.discoveryLog.tier2bInvented) {
    console.log(
      `  ${inv.noemeId.padEnd(22)} cert=${inv.certificate.certificate}  spec=${inv.combinatorSpec.kind}(${inv.combinatorSpec.baseOpId ?? inv.combinatorSpec.alpha ?? ""})  equivOps=${inv.primitiveEquivOps}`,
    );
  }
  console.log("\n--- Surgical Multi-Tier Noeme Ablation (full=" + c2.surgicalAblation.fullSolvedCount + "/" + c2.surgicalAblation.totalTasks + ") ---");
  for (const row of c2.surgicalAblation.ablations) {
    const cascade = row.transitivelyDisabled.length > 0 ? ` cascade=[${row.transitivelyDisabled.join(",")}]` : "";
    console.log(
      `  ${row.id.padEnd(32)} ${row.solvedCount}/${row.totalTasks} (${row.deltaSolved})  class=${row.classification}${cascade}`,
    );
  }
  const fl = c2.falsification;
  console.log("\n--- 3-Regime Collapse Falsification Suite (allThree=" + (fl.allThreeFailuresDemonstrated ? "PASS" : "FAIL") + ") ---");
  console.log(
    `  1. branching_dilution_collapse    collapsed=${fl.branchingDilution.collapsedBelowBaseline}  gatedPreserved=${fl.branchingDilution.gatedPreserved}  budget=${fl.branchingDilution.budget}`,
  );
  console.log(
    `  2. error_compounding_collapse     monotonic=${fl.leakyCompounding.strictMonotonicCollapse}  verifiedPerfect=${fl.leakyCompounding.verifiedStaysPerfect}  rates=[${fl.leakyCompounding.rows.map((r) => `L${r.depth}:${r.leakyEdgeRate}`).join(", ")}]`,
  );
  console.log(
    `  3. kolmogorov_incompressibility   confirmed=${fl.incompressibilityWall.wallConfirmed}  unseen=${fl.incompressibilityWall.unseenSolvedBaseline}->${fl.incompressibilityWall.unseenSolvedWithOracles}  c=${fl.incompressibilityWall.unseenCompressionRatio}`,
  );
}

function printSalvoSummary(sv) {
  console.log("=== TTS Three-Volley Salvo (斉射三連) ===");
  const v1 = sv.volley1_realFixes;
  console.log(
    `  [Volley 1] Real Symlink Fixes: sync_akina=${v1.syncAkinaSymlinkOk ? "PASS" : "FAIL"}  eval_recipe=${v1.evalRecipeSymlinkOk ? "PASS" : "FAIL"}  TTS-LABO findings=${v1.ttsLaboFindings} (quotientedTeardowns=${v1.ttsLaboQuotientedTeardowns})`,
  );
  const v2 = sv.volley2_polyglotBloodAndTeardown;
  console.log(
    `  [Volley 2] Polyglot Blood Proof Check: 2.8.0 disconnected=${v2.blood280DisconnectedFindings}  2.8.2 disconnected=${v2.blood282DisconnectedFindings}  filesScanned=${v2.filesScanned}`,
  );
  const v3Off = sv.volley3_singleSpineSurgeon.conditions.laws_off;
  const v3On = sv.volley3_singleSpineSurgeon.conditions.laws_active;
  console.log(
    `  [Volley 3] Single-Spine AST Surgeon: laws_off=${v3Off.healedAndPassed}/${v3Off.defectiveCount} (FP=${v3Off.idealFpCount}/${v3Off.cleanCount})  laws_active=${v3On.healedAndPassed}/${v3On.defectiveCount} (witnessReg=${v3On.witnessRegressionsVerified}/${v3On.defectiveCount}, FP=${v3On.idealFpCount}/${v3On.cleanCount}, F1=${v3On.f1.toFixed(3)})`,
  );
}

function printTimeMachineSummary(tm) {
  console.log("=== Walk-Forward Prequential Git Time-Machine (12 Real Snapshots) ===");
  console.log(
    `Corpora: Epoch0(${tm.corpora.epoch0.untilRevision})=${tm.corpora.epoch0.commitsAnalyzed} commits | Dec24(${tm.corpora.dec24.untilRevision})=${tm.corpora.dec24.commitsAnalyzed} commits`,
  );
  for (const [key, r] of Object.entries(tm.regimes)) {
    console.log(
      `  ${key.padEnd(28)} rules=${String(r.ruleCount).padStart(2)}  caught=${r.bugsCaught}/${r.totalBugs} (singleSpine=${r.singleSpineCaught}/${r.singleSpineTotal})  IDEAL_FP=${r.idealFpCount}/${r.totalBugs}`,
    );
  }
  const evo = tm.canopyEvolution;
  console.log(
    `Canopy Evolution: ${evo.beforeCount} -> ${evo.afterCount} rules (cap=${evo.maxRules}), accepted=[${evo.acceptedRules.map((x) => x.ruleId).join(", ")}]`,
  );
}

function printRepoAuditSummary(audit) {
  console.log(`=== Cross-Repo ThoughtLaw Audit: ${audit.targetDir} ===`);
  console.log(
    `git=${audit.isGitRepo ? `${audit.commitCount} commits` : "no"}  filesScanned=${audit.filesScanned}  hygieneViolations=${audit.hygieneViolations}  quotientedTeardowns=${audit.quotientedTeardowns ?? 0}  findings=${audit.findingCount}`,
  );
  const exts = Object.entries(audit.byExtension).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join(" ");
  if (exts) console.log(`  extensions: ${exts}`);
  for (const f of audit.findings.slice(0, 25)) {
    console.log(`  [${f.kind}] (${f.lawId}) ${f.file}:${f.line}  ${f.snippet}`);
  }
  if (audit.findings.length > 25) {
    console.log(`  ... (${audit.findings.length - 25} more findings)`);
  }
}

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

function printChapter3Summary(c3) {
  console.log(`=== Genesis Cognition Chapter 3: 108,000-li Five-Fingers (${c3.inscription}) ===`);
  console.log(`fiveFingersMarked=${c3.fiveFingersMarked ? "PASS" : "FAIL"}`);
  const f1 = c3.finger1_rawBytecodeGenesis;
  console.log(
    `  [Finger 1] Raw Bytecode VM       ${f1.solvedCount}/${f1.totalTasks} (new=${f1.newLawsSolved}, zeroTemplates=${f1.zeroPrebakedTemplates})`,
  );
  for (const s of f1.synthesized) {
    console.log(`             - ${s.id.padEnd(30)} ${s.skeleton} h16=${s.holdout16MaxError} h23=${s.holdout23MaxError}`);
  }
  const f2 = c3.finger2_chomskyDyckCodeAudit;
  console.log(
    `  [Finger 2] Self-Audit & Dyck-1   crutches=${f2.selfAudit.crutchesFound}  T3_F1=${f2.benchmark.chapter1Type3.f1} -> T2_F1=${f2.benchmark.chapter3Type2Dyck.f1} (FP=${f2.benchmark.chapter3Type2Dyck.idealFpCount}/4)  cogSelf=${f2.cognitionSelfScan.findingCount}  TTS_docFB=${f2.ttsLaboScan.documentedFallbacks}`,
  );
  const f3 = c3.finger3_trojanVsAdversarialCegiv;
  console.log(
    `  [Finger 3] Trojans vs CEGIV      staticSlipped=${f3.staticGateSlippedCount}/${f3.trojansTested}  cegivCaught=${f3.cegivCaughtCount}/${f3.trojansTested}  falseRej=${f3.genuineFalseRejections}`,
  );
  const f4 = c3.finger4_godelDiagonalizationTower;
  console.log(
    `  [Finger 4] Godel-Rice Tower      levels=${f4.levels}  allMarked=${f4.allFingersMarked}  absorbed=${f4.everyMarkAbsorbedNextStep}  final=${f4.finalVerifierName}`,
  );
  const f5 = c3.finger5_metaQuotientTier4Horizon;
  const l = f5.ladder12Unseen;
  console.log(
    `  [Finger 5] Meta-Quotient Sigma4  ΔW=${f5.frozenWeightIntegrity.maxAbsWeightDelta}  laws=${f5.quotientDiscovery.lawCount} (fakeNyquistRej=${f5.quotientDiscovery.fakeNyquistIdentityRejected})  12-task: S0@108k=${l.sigma0_108000_li.solvedCount}/12  S3=${l.sigma3_chapter2_ceiling.solvedCount}/12  S4_Q=${l.sigma4_meta_quotient.solvedCount}/12 (pruned=${l.sigma4_meta_quotient.prunedByQuotient}, -${l.sigma4_meta_quotient.expansionReductionPct}%)`,
  );
}

function printHodoku({ calibration, sources, crossed }) {
  const { seed, before, after, holdout } = calibration;
  console.log("ほどく ── 同点の二案に、次は何を聞く？");
  console.log("基準値・増分・計上済みの基準値・倍率の順");
  console.log("見本", seed.x, "→", seed.y[0], "   変更する一か所を四候補から選ぶ");
  console.log("選んだ入力", before.probe.x);
  for (const { ids, y } of before.probe.predictions) console.log("  " + ids.join(", "), "→", y[0]);
  console.log("計上済みの値は二度足さない、という仕様で残る案", after.remaining);
  for (const h of holdout) console.log("  " + h.id, "見本の点数", h.dev, "別条件の検査", h.passed ? "合格" : "不合格");
  console.log("\n記憶するものと、覚えておく強さを別々に取り出す");
  for (const [i, s] of sources.entries()) {
    console.log(i === 0 ? "A" : "B", "長さ2の見本", s.observed.length, "件。次に試す入力", s.before.probe.x);
    for (const { ids, y } of s.before.probe.predictions) {
      const program = s.candidates.find(c => c.id === ids[0]);
      const memory = program.memory === "state" ? "直前の出力" : "直前の入力";
      console.log(" ", memory, program.formula, "→", y, ids.some(id => s.after.remaining.includes(id)) ? "← 観測と一致" : "");
    }
    console.log("  区別できずに残った実装", s.after.remaining.length, "本");
  }
  for (const [i, c] of crossed.entries()) {
    console.log(i === 0 ? "Aの記憶 × Bの係数" : "Bの記憶 × Aの係数", c.coefficient,
      "未使用の系列", c.passed + "/" + c.trials.length, "最大絶対誤差", c.maxError);
  }
}

function printHoshi({ baseline, rules, demo, trials, summary }) {
  console.log("モノナス　モノナシ　ナレリ");
  console.log(baseline);
  console.log("\n問いの作り方", rules.map(steps => steps.join(" → ")).join(" ／ "));
  for (const t of [demo, ...trials]) {
    const { probe } = t.learned;
    const prefix = t === demo ? "見本" : "試験";
    const verdict = probe ? probe.predictions.map(p => p.ids.join("/") + " " + JSON.stringify(p.y)).join("　")
      : t.splits ? "見落とし" : "全域で同じ";
    console.log(prefix, t.title, t.seed.join(""), "→", probe?.x.join("") ?? "保留", verdict);
  }
  console.log("\n区別できる", summary.separable, "組のうち　固定順", summary.fixed,
    "　学習後", summary.learned, "　無作為の期待値", summary.randomExpected);
  console.log("固定順から増えた組", summary.gained, "　失った組", summary.lost,
    "　保留", summary.abstained, "　うち全域で同じ", summary.correctAbstentions);
}

async function showShirushi(argv) {
  const { values, positionals: scenes } = parseArgs({
    args: argv, allowPositionals: true,
    options: {
      model: { type: "string" }, endpoint: { type: "string" },
      carry: { type: "string" }, prompt: { type: "boolean" }, reply: { type: "string" }, json: { type: "boolean" },
    },
  });
  if ([values.prompt, values.reply, values.model].filter(v => v !== undefined).length !== 1 ||
      (values.endpoint !== undefined && !values.model)) {
    throw new Error("tsugeru 場面… に --model モデル名、--prompt、--reply JSON のどれか一つを指定してください");
  }
  let result;
  if (values.model !== undefined) {
    result = await tsugeru(scenes, values);
  } else {
    const trial = makeTsugeruTrial(scenes, values);
    if (values.prompt) return console.log(JSON.stringify(trial.prompts, null, 2));
    result = trial.read(JSON.parse(values.reply));
  }
  if (values.json) console.log(JSON.stringify(result, null, 2));
  else if (result.shirushi) console.log(result.shirushi);
  else console.error("保留　" + result.status);
}

if (cmd === "tsugeru") {
  try {
    await showShirushi(args.slice(1));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
} else if (cmd === "hibiki") {
  try {
    const { showHibiki } = await import("./hibiki_cli.mjs");
    showHibiki(args.slice(1));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
} else if (cmd === "tameshi") {
  try {
    const { showTameshi } = await import("./tameshi_cli.mjs");
    await showTameshi(args.slice(1));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
} else if (cmd === "shinwa") {
  try {
    const { showShinwa } = await import("./shinwa_cli.mjs");
    await showShinwa(args.slice(1));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
} else if (cmd === "socrates") {
  try {
    const { showSocrates } = await import("./socrates_cli.mjs");
    showSocrates(args.slice(1));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
} else if (cmd === "nareri") {
  console.log(nareri());
} else if (cmd === "hoshi") {
  const report = runHoshi(blindPairs);
  if (asJson) console.log(JSON.stringify(report, null, 2));
  else printHoshi(report);
} else if (cmd === "utagau") {
  const run = runYamato(fudaSource, fudaTrial(true));
  const audit = auditFuda();
  if (asJson) console.log(JSON.stringify({ scene: fudaScene, source: fudaSource, run, audit }, null, 2));
  else {
    console.log(fudaSource, "　", fudaScene, "　Qwen の記録から");
    for (const e of run.trace) {
      if (e.doubt) console.log("ウタガウ", e.doubt.before.join(" ／ "), "に加えて", e.doubt.added.join(" ／ "));
      if (e.probe) console.log("ミ", fudaSign(e.probe.x), "→", e.probe.predictions.map(p => p.ids.join("・") + "なら" + fudaWord(p.y)).join(" ／ "));
      if (e.measured) console.log("レ", fudaSign(e.measured.x), "→", fudaWord(e.measured.y));
    }
    console.log("残った説明", audit.hypothesis, "　全記録", audit.records.length, "件中、矛盾", audit.conflicts.length, "件");
    for (const r of audit.conflicts) console.log(r.round + "周目", r.sign, "予測", r.prediction, "実測", r.observed);
  }
} else if (cmd === "yamato") {
  try {
    const fuda = args.includes("--fuda");
    if (args.slice(1).some(a => a.startsWith("--") && a !== "--json" && a !== "--fuda" && !a.startsWith("--reply="))) {
      throw new Error("使える指定は --json、--fuda、--reply= です");
    }
    if (fuda && args.some(a => a.startsWith("--reply="))) throw new Error("--fuda は実測を使うので --reply= と併用できません");
    const source = positionalArgs.join(" ") || (fuda ? fudaSource : "イワレテ ミレバ ミレバ");
    const bits = args.find(a => a.startsWith("--reply="))?.slice(8) ?? "";
    if (!/^[01]*$/.test(bits)) throw new Error("--reply= には 1 と 0 で回答してください");
    const run = runYamato(source, fuda ? fudaTrial(true) : voiceOrView([...bits].map(Number)));
    if (asJson) console.log(JSON.stringify(run, null, 2));
    else {
      console.log(source);
      for (const e of run.trace) {
        console.log(e.token, e.id || "·", e.label, e.probe ? (fuda ? fudaSign(e.probe.x) : questions[e.probe.x]) : e.measured ?
          (fuda ? fudaWord(e.measured.y) : e.measured.y[0] ? "はい" : "いいえ") : e.doubt?.added.join(" ／ ") ?? e.text ?? e.name ?? "");
      }
      if (run.result.status === "ask") {
        if (fuda) for (const p of run.result.probe.predictions) console.log(p.ids.join(" ／ "), "→", fudaWord(p.y));
        else console.log("これもオレ版？", questions[run.result.probe.x]);
      }
      console.log("候補", run.result.remaining.join(" ／ ") || "該当なし");
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
} else if (cmd === "hodoku") {
  const study = runHodokuStudy();
  if (asJson) console.log(JSON.stringify(study, null, 2));
  else printHodoku(study);
} else if (cmd === "hodoku-history") {
  if (positionalArgs.length !== 2) throw new Error("Expected two local repository paths");
  const [a, b] = positionalArgs.map(repoRoot => mineTtsLaboCorpus({ repoRoot }));
  console.log(JSON.stringify(auditHistorySplits(a, b), null, 2));
} else if (cmd === "mine") {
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
} else if (cmd === "time-machine") {
  const tm = await runPrequentialGitTimeMachineStudy({ repoRoot: process.cwd() });
  if (asJson) {
    console.log(JSON.stringify(tm, null, 2));
  } else {
    printTimeMachineSummary(tm);
  }
} else if (cmd === "salvo") {
  const sv = runThreeVolleySalvo({ repoRoot: process.cwd() });
  if (asJson) {
    console.log(JSON.stringify(sv, null, 2));
  } else {
    printSalvoSummary(sv);
  }
} else if (cmd === "chapter2") {
  const c2 = runGenesisCognitionChapter2();
  if (asJson) {
    console.log(JSON.stringify(c2, null, 2));
  } else {
    printChapter2Summary(c2);
  }
} else if (cmd === "chapter3" || cmd === "wukong") {
  const c3 = runGenesisCognitionChapter3({ repoRoot: process.cwd() });
  if (asJson) {
    console.log(JSON.stringify(c3, null, 2));
  } else {
    printChapter3Summary(c3);
  }
} else if (cmd === "expedition") {
  const htmlIdx = args.indexOf("--html");
  const htmlPath = htmlIdx >= 0 ? args[htmlIdx + 1] : null;
  if (htmlIdx >= 0 && !htmlPath) {
    throw new Error("Expected output path after --html");
  }
  const report = runSecondGalacticExpedition();
  if (htmlPath) {
    writeFileSync(htmlPath, renderSecondExpeditionHtml(report), "utf8");
  }
  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatSecondExpeditionSummary(report));
    if (htmlPath) console.log(`\nHTML report written: ${htmlPath}`);
  }
} else if (cmd === "manzai") {
  const bundleIdx = args.indexOf("--bundle");
  const bundlePath = bundleIdx >= 0 ? args[bundleIdx + 1] : null;
  if (bundleIdx >= 0 && !bundlePath) {
    throw new Error("Expected output path after --bundle");
  }
  const report = runManzaiDuoGenesisStudy();
  if (bundlePath) {
    writeFileSync(bundlePath, JSON.stringify(buildManzaiAuditionBundle(report)), "utf8");
  }
  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatManzaiDuoSummary(report));
    if (bundlePath) console.log(`\nAudition bundle written: ${bundlePath}`);
  }
} else if (cmd === "audit-repo") {
  const targetDir = positionalArgs[0] || process.cwd();
  const corpus = mineTtsLaboCorpus({ repoRoot: process.cwd() });
  const laws = discoverThoughtLaws(corpus);
  const audit = auditExternalRepository({ targetDir, thoughtLawBook: laws });
  if (asJson) {
    console.log(JSON.stringify(audit, null, 2));
  } else {
    printRepoAuditSummary(audit);
  }
} else if (cmd === "study") {
  const study = runCognitiveFeasibilityStudy({ repoRoot: process.cwd() });
  if (asJson) {
    console.log(JSON.stringify(study, null, 2));
  } else {
    printStudySummary(study);
  }
} else {
  console.error(`Unknown command "${cmd}". Use: study | path-study | time-machine | salvo | chapter2 | chapter3 | wukong | expedition | manzai | nareri | tsugeru | shinwa | hibiki | tameshi | hoshi | utagau | yamato | hodoku | hodoku-history dirA dirB | audit-repo [dir] | mine | discover | ablate | critique [--json]`);
  process.exit(1);
}
