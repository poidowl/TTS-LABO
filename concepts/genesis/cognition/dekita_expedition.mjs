/**
 * Carbon提督 第二次銀河遠征 — Integrated Runner & Report / HTML Builder
 * (`dekita_expedition.mjs`).
 *
 * Unites:
 *   1. Gen-1 character-free volatile air & ternary register emergence (K = 1..4)
 *      with post-hoc YAMATO alignment.
 *   2. Non-circular 48 kHz blind "できた" acoustic corpus & 5-domain observer
 *      (Pitch, Resonance, Timing, Breath, AR(1) Information Innovation).
 *   3. Exact effective dimensions (d_PR, d_H), coupling contraction κ_couple, and RV matrix.
 *   4. Unsupervised neural bottleneck exploration + finite-difference gradient check
 *      + Varimax & 4 readable noemes (including unnamed aerodynamic dipoles).
 *   5. Honest AKINA baselines (B0/B1/B2/B3), FS01 & DM02 round-trip re-execution,
 *      closed-loop blind 5/5 recovery, zero-shot transfer (4 lines × 3 voices),
 *      and leave-one-out ablation with exact restoration.
 */

import { runGen1RegisterSweep } from "./volatile_air_gen1.mjs";
import {
  REGIME_IDS,
  REGIME_JA,
  loadOrphanVoiceModel,
  buildSecondaryVoiceModels,
  buildDekitaBlindCorpus,
  observeWaveformBlind,
  analyzeDimensionalityAndCoupling,
} from "./dekita_blind_acoustics.mjs";
import {
  verifyProsodyAutoencoderGradients,
  trainUnsupervisedProsodyAutoencoder,
  discoverReadableProsodyRules,
  evaluateYamatoProsodyHypotheses,
} from "./dekita_rule_discovery.mjs";
import {
  READABLE_REGIME_CODES,
  compareAkinaBaselines,
  runProsodyTransferSuite,
  runProsodyAblationSuite,
} from "./dekita_akina_reexec.mjs";

export const SECOND_EXPEDITION_SCHEMA = "tts-labo.expedition.second-galactic.v1";

/**
 * Execute the full Second Galactic Expedition end-to-end.
 */
export function runSecondGalacticExpedition({
  gen1Seeds = 6,
  gen1Epochs = 260,
  nullShuffles = 128,
} = {}) {
  const startedAt = performance.now();

  // Stage 1: Gen-1 character-free volatile air & ternary register emergence
  const gen1 = runGen1RegisterSweep({
    ks: [1, 2, 3, 4],
    seeds: gen1Seeds,
    epochs: gen1Epochs,
  });

  // Stage 2: Non-circular blind 48 kHz acoustic corpus & strict raw-PCM observation
  const baseModel = loadOrphanVoiceModel();
  const voiceModels = buildSecondaryVoiceModels(baseModel);
  const corpus = buildDekitaBlindCorpus({ voiceModel: baseModel });

  const trainObs = corpus.blindClips.map((c) => ({
    clipId: c.clipId,
    obs: observeWaveformBlind(c.pcm, c.sampleRate),
  }));
  const holdoutObs = corpus.holdoutBlindClips.map((c) => ({
    clipId: c.clipId,
    obs: observeWaveformBlind(c.pcm, c.sampleRate),
  }));

  const dimAnalysis = analyzeDimensionalityAndCoupling(
    trainObs.map((x) => x.obs),
    { nullShuffles },
  );

  // Per-regime mean observables (post-hoc summary from sealed vault for reporting ONLY)
  const regimeAcousticMeans = {};
  for (const rId of REGIME_IDS) {
    const rows = trainObs
      .filter((x) => corpus.groundTruthVault.trainLabels[x.clipId] === rId)
      .map((x) => x.obs);
    const avg = (fn) => Number((rows.reduce((a, b) => a + fn(b), 0) / Math.max(1, rows.length)).toFixed(4));
    regimeAcousticMeans[rId] = {
      jaName: REGIME_JA[rId],
      detectedNucleiMean: avg((o) => o.detectedNucleiCount),
      pSlope: avg((o) => o.domains.P.pSlope),
      pBow: avg((o) => o.domains.P.pBow),
      pLastCurv: avg((o) => o.domains.P.pLastCurv),
      pTailVel: avg((o) => o.domains.P.pTailVel),
      rChestRatio: avg((o) => o.domains.R.rChestRatio),
      tLogLastFirst: avg((o) => o.domains.T.tLogLastFirst),
      tClosureRatio: avg((o) => o.domains.T.tClosureRatio),
      bMean: avg((o) => o.domains.B.bMean),
      bTailDelta: avg((o) => o.domains.B.bTailDelta),
      iTimeCog: avg((o) => o.domains.I.iTimeCog),
      withinEffDim: avg((o) => o.domains.I.iEffDim),
    };
  }

  // Stage 3: Unsupervised neural bottleneck + readable 4-noeme rule distillation + YAMATO test
  const gradientCheck = verifyProsodyAutoencoderGradients();
  const autoencoder = trainUnsupervisedProsodyAutoencoder(dimAnalysis.standardizedRows);
  const ruleBook = discoverReadableProsodyRules(trainObs, dimAnalysis, autoencoder, {
    holdoutObs,
    trainLabels: corpus.groundTruthVault.trainLabels,
    holdoutLabels: corpus.groundTruthVault.holdoutLabels,
  });
  const yamatoHypotheses = evaluateYamatoProsodyHypotheses(
    trainObs,
    corpus.groundTruthVault.trainLabels,
  );

  // Stage 4: Honest AKINA baselines (B0/B1/B2/B3), transfer & surgical ablation
  const baselines = compareAkinaBaselines(baseModel, voiceModels.orphan.unit, ruleBook);
  const transfer = runProsodyTransferSuite(voiceModels, ruleBook);
  const ablation = runProsodyAblationSuite(baseModel, voiceModels.orphan.unit, ruleBook);

  const elapsedMs = Number((performance.now() - startedAt).toFixed(1));

  // Trim large standardizedRows array before returning compact serializable report
  const { standardizedRows: _dropRows, ...compactDim } = dimAnalysis;

  return {
    schema: SECOND_EXPEDITION_SCHEMA,
    elapsedMs,
    branchIsolationNote: "Research-only branch carbon/second-expedition; production paths untouched.",
    gen1,
    blindAcoustics: {
      corpusTrainCount: corpus.blindClips.length,
      corpusHoldoutCount: corpus.holdoutBlindClips.length,
      sampleRate: corpus.sampleRate,
      dimAnalysis: compactDim,
      regimeAcousticMeans,
    },
    discovery: {
      gradientCheck,
      ...ruleBook,
      yamatoHypotheses,
    },
    akina: {
      baselines,
      transfer,
      ablation,
      readableCodes: READABLE_REGIME_CODES,
    },
  };
}

/**
 * Plain-text expedition summary for CLI output.
 */
export function formatSecondExpeditionSummary(report) {
  const lines = [];
  lines.push("=== Carbon提督 第二次銀河遠征 (Second Galactic Expedition) ===");
  lines.push(`Elapsed: ${report.elapsedMs} ms | Schema: ${report.schema}`);
  lines.push("");

  lines.push("--- [第一世代] 文字なし・揮発空気・三値レジスタ (K = 1..4) ---");
  for (const row of report.gen1.levels) {
    lines.push(
      `  K=${row.K} (3^K=${String(row.theoreticalStatesPerAgent).padStart(2)})  ` +
      `mean=${row.meanSuccessRate.toFixed(3)}  best=${row.bestSuccessRate.toFixed(3)}  ` +
      `pairs=${row.distinguishedPairCount}/${row.totalPairCount}  ` +
      `airDrop=${row.airDependencyDrop.toFixed(3)}`,
    );
  }
  lines.push(`  YAMATO事後照合: ${report.gen1.yamatoAlignment.verdict}`);
  lines.push("");

  const dim = report.blindAcoustics.dimAnalysis;
  lines.push("--- [第二世代] 盲目48kHz音響観測・実効次元と連動 ---");
  lines.push(
    `  Per-domain d_H: P=${dim.domainDims.P.dH.toFixed(2)}  R=${dim.domainDims.R.dH.toFixed(2)}  ` +
    `T=${dim.domainDims.T.dH.toFixed(2)}  B=${dim.domainDims.B.dH.toFixed(2)}  I=${dim.domainDims.I.dH.toFixed(2)}  (sum=${dim.sumOfDomainDh.toFixed(2)})`,
  );
  lines.push(
    `  Joint d_H=${dim.jointEffDim.dH.toFixed(3)} (d_PR=${dim.jointEffDim.dPR.toFixed(3)}) vs ` +
    `Null d_H=${dim.nullIndependent.dHMean.toFixed(3)}  =>  κ_couple=${(dim.kappaCouple * 100).toFixed(1)}%  ` +
    `JacobiRes=${dim.jointEffDim.residual.toExponential(1)}`,
  );
  lines.push(
    `  AE gradCheck=${report.discovery.gradientCheck.ok ? "PASS" : "FAIL"} ` +
    `(relErr=${report.discovery.gradientCheck.maxRelDiff.toExponential(2)})  ` +
    `selectedM=${report.discovery.autoencoder.selectedIntrinsicDim}  ` +
    `kMeansPurity=${report.discovery.unsupervisedClustering.purityPostHoc}  ` +
    `crossDomainVarimax=${report.discovery.crossDomainVarimaxCount}/4  ` +
    `holdout=${report.discovery.holdoutEvaluation.correct}/${report.discovery.holdoutEvaluation.total}`,
  );
  lines.push("");

  lines.push("--- 既存AKINA比較と再実行 (B0 / B1 / B2 / B3) ---");
  const bs = report.akina.baselines.summary;
  lines.push(`  B0_NEUTRAL_UAP          : ${bs.B0_NEUTRAL_UAP.correct}/5 (音高軸=${bs.B0_NEUTRAL_UAP.pitchOnlyCorrect}/5)`);
  lines.push(`  B1_STOCK_MIND_9D        : ${bs.B1_STOCK_MIND_9D.correct}/5 (音高軸=${bs.B1_STOCK_MIND_9D.pitchOnlyCorrect}/5, 五角形到達可能=${bs.B1_STOCK_MIND_9D.reachableCount}/5)`);
  lines.push(`  B2_STOCK_INTONATION_4D  : ${bs.B2_STOCK_INTONATION_4D.correct}/5 (音高軸=${bs.B2_STOCK_INTONATION_4D.pitchOnlyCorrect}/5, b2d78ab型 単一節4係数)`);
  lines.push(`  B3_READABLE_NOEMES_FS01 : ${bs.B3_READABLE_NOEMES_FS01.correct}/5 (音高軸=${bs.B3_READABLE_NOEMES_FS01.pitchOnlyCorrect}/5, 閉ループ盲目再観測)`);
  lines.push(`  B3_READABLE_NOEMES_DM02 : ${bs.B3_READABLE_NOEMES_DM02.correct}/5 (8バイト往復一致=${bs.B3_READABLE_NOEMES_DM02.allRoundTripExact})`);
  lines.push("");

  lines.push("--- 別台詞×別声へのゼロショット移植 ---");
  lines.push(
    `  4/4 質的対比保持: ${report.akina.transfer.fullContrastPreservedPairs}/${report.akina.transfer.totalVoiceLinePairs}  ` +
    `(baritone DM02 215Hz下限到達=${report.akina.transfer.baritoneDm02LowerBoundHit})`,
  );
  lines.push("");

  lines.push("--- 考素の一つずつ取り外し (Ablation) ---");
  for (const row of report.akina.ablation.ablations) {
    lines.push(
      `  -${row.droppedNoeme.padEnd(8)} : ${row.correct}/5 (Δ=${row.deltaFromFull})  ` +
      `collapsed=[${row.collapsedPairs.join(", ") || "none"}]`,
    );
  }
  lines.push(`  復元完全一致: ${report.akina.ablation.restoredExact} (maxDiff=${report.akina.ablation.maxRestoreDiff})`);
  lines.push("");

  lines.push("--- YAMATO 仮説検証 (仮説供給源として扱い、正解視しない) ---");
  for (const h of report.discovery.yamatoHypotheses.hypotheses) {
    lines.push(`  ${h.id.padEnd(26)} ${h.distinctClasses}/${h.totalClasses}  [${h.status}]`);
  }
  return lines.join("\n");
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * Render a concise self-contained offline HTML report snapshot (used by `--html`).
 */
export function renderSecondExpeditionHtml(report) {
  const jsonSafe = JSON.stringify(report).replaceAll("</", "<\\/");
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<title>第二次銀河遠征 — 考素・盲目音響・AKINA再実行レポート</title>
<style>
  body { font-family: system-ui, sans-serif; background: #0d1117; color: #e6edf3; margin: 24px auto; max-width: 960px; padding: 0 16px; line-height: 1.55; }
  h1, h2 { border-bottom: 1px solid #30363d; padding-bottom: 6px; }
  pre { background: #161b22; padding: 12px; border-radius: 8px; overflow-x: auto; font-size: 12px; border: 1px solid #30363d; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin: 16px 0; }
  .card { background: #161b22; border: 1px solid #30363d; border-radius: 8px; padding: 12px; }
  .val { font-size: 1.4rem; font-weight: 700; color: #79c0ff; }
  .lbl { font-size: 0.78rem; color: #8b949e; }
</style>
</head>
<body>
<h1>Carbon提督 第二次銀河遠征</h1>
<div class="grid">
  <div class="card"><div class="lbl">連動次元縮約率 κ_couple</div><div class="val">${(report.blindAcoustics.dimAnalysis.kappaCouple * 100).toFixed(1)}%</div></div>
  <div class="card"><div class="lbl">盲目ホールドアウト</div><div class="val">${report.discovery.holdoutEvaluation.correct}/${report.discovery.holdoutEvaluation.total}</div></div>
  <div class="card"><div class="lbl">AKINA B3 FS01 閉ループ</div><div class="val">${report.akina.baselines.summary.B3_READABLE_NOEMES_FS01.correct}/5</div></div>
  <div class="card"><div class="lbl">ゼロショット移植 (4/4)</div><div class="val">${report.akina.transfer.fullContrastPreservedPairs}/${report.akina.transfer.totalVoiceLinePairs}</div></div>
</div>
<h2>要約</h2>
<pre>${escapeHtml(formatSecondExpeditionSummary(report))}</pre>
<h2>生JSON</h2>
<pre id="raw"></pre>
<script>document.getElementById("raw").textContent = JSON.stringify(${jsonSafe}, null, 2);</script>
</body>
</html>`;
}
