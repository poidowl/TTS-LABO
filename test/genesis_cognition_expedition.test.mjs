import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";

import {
  GEN1_VOLATILE_SCHEMA,
  CONTINGENCY_SPECS,
  simulateVolatileEpisode,
  runGen1RegisterSweep,
  alignGen1WithYamatoPostHoc,
  DEKITA_ACOUSTICS_SCHEMA,
  REGIME_IDS,
  loadOrphanVoiceModel,
  buildSecondaryVoiceModels,
  buildDekitaBlindCorpus,
  jacobiEigenSymmetric,
  computeEffectiveDimension,
  observeWaveformBlind,
  analyzeDimensionalityAndCoupling,
  verifyProsodyAutoencoderGradients,
  trainUnsupervisedProsodyAutoencoder,
  discoverReadableProsodyRules,
  evaluateYamatoProsodyHypotheses,
  READABLE_REGIME_CODES,
  compareAkinaBaselines,
  runProsodyTransferSuite,
  runProsodyAblationSuite,
  runSecondGalacticExpedition,
  hasHygieneViolation,
} from "../concepts/genesis/cognition/index.mjs";

const BANNED_CJK = "\u672a\u6765";

test("1. Gen-1 volatile ternary simulation forbids text/EOS/clock and respects strict {-1,0,+1} states", () => {
  const sweep = runGen1RegisterSweep({ ks: [1, 2, 3, 4], seeds: 4, epochs: 160 });
  assert.equal(sweep.schema, GEN1_VOLATILE_SCHEMA);
  assert.equal(sweep.constraints.textProvided, false);
  assert.equal(sweep.constraints.wordBoundariesProvided, false);
  assert.equal(sweep.constraints.eosTokenProvided, false);
  assert.equal(sweep.constraints.clockIndexProvided, false);
  assert.equal(sweep.constraints.yamatoVisibleDuringTraining, false);
  assert.equal(sweep.levels.length, 4);

  // K=1 has only 3^1=3 ternary states for 6 distinct actions => mathematically capped at <= 0.50
  const k1 = sweep.levels.find((l) => l.K === 1);
  assert.ok(k1.bestSuccessRate <= 0.5 + 1e-9, `K=1 impossible above 0.5, got ${k1.bestSuccessRate}`);
  assert.ok(sweep.emergentRecords.airDependencyDrop > 0, "Muting volatile air channel must degrade coordination");

  // Strict {-1, 0, +1} ternary register values verified in traces
  for (const st of sweep.emergentRecords.whatHadToBeTransmitted.sampleTraces) {
    for (const tick of st.ticks) {
      for (const v of tick.sA) assert.ok(v === -1 || v === 0 || v === 1);
      for (const v of tick.sB) assert.ok(v === -1 || v === 0 || v === 1);
    }
  }

  // Post-hoc YAMATO alignment runs cleanly after training
  assert.equal(sweep.yamatoAlignment.executedPostHoc, true);
  assert.ok(Array.isArray(sweep.yamatoAlignment.mappedRegisters));
  assert.ok(Array.isArray(sweep.yamatoAlignment.unnamedRegisters));
});

test("2. Gen-1 resting state stays completely silent before volatile sensor flash (time-shift invariance)", () => {
  const sweep = runGen1RegisterSweep({ ks: [2], seeds: 1, epochs: 10 });
  const trace = sweep.emergentRecords.whatHadToBeTransmitted.sampleTraces[0];
  const zeroTick = trace.ticks.find((tr) => tr.t < trace.t0);
  assert.ok(zeroTick, "Expected silent pre-onset tick");
  assert.deepEqual(zeroTick.emitA, [0, 0, 0]);
  assert.deepEqual(zeroTick.emitB, [0, 0, 0]);
  assert.deepEqual(zeroTick.sA, [0, 0]);
  assert.deepEqual(zeroTick.sB, [0, 0]);
  const dummy = simulateVolatileEpisode(new Float64Array(69), new Float64Array(69), CONTINGENCY_SPECS[0], { K: 2, t0: 5 });
  assert.deepEqual(dummy.finalStateA, [0, 0]);
  assert.deepEqual(dummy.finalStateB, [0, 0]);
});

test("3. Blind acoustic observer rejects strings, labels, and metadata objects", () => {
  assert.throws(() => observeWaveformBlind("できた"), TypeError);
  assert.throws(() => observeWaveformBlind({ text: "できた", pcm: new Float32Array(2048) }), TypeError);
  assert.throws(() => observeWaveformBlind(new Float32Array(200)), RangeError);
  assert.throws(() => observeWaveformBlind(new Float32Array(4096), 16000), RangeError);
});

test("4. Jacobi eigensolver and effective dimension identities hold to machine precision", () => {
  const mat = [
    [4, 1, 0],
    [1, 3, 1],
    [0, 1, 2],
  ];
  const eig = jacobiEigenSymmetric(mat);
  assert.ok(eig.residual < 1e-12, `Expected orthogonality residual < 1e-12, got ${eig.residual}`);
  const trace = mat[0][0] + mat[1][1] + mat[2][2];
  const eigSum = eig.eigenvalues.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(trace - eigSum) < 1e-12);

  const iso = computeEffectiveDimension([
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ]);
  assert.ok(Math.abs(iso.dPR - 3) < 1e-5);
  assert.ok(Math.abs(iso.dH - 3) < 1e-5);

  const rank1 = computeEffectiveDimension([
    [2, 2],
    [2, 2],
  ]);
  assert.ok(Math.abs(rank1.dPR - 1) < 1e-5);
  assert.ok(Math.abs(rank1.dH - 1) < 1e-5);
});

let cachedFixture = null;
function getCachedFixture() {
  if (cachedFixture) return cachedFixture;
  const base = loadOrphanVoiceModel();
  const voices = buildSecondaryVoiceModels(base);
  const corpus = buildDekitaBlindCorpus({ voiceModel: base });
  const trainObs = corpus.blindClips.map((c) => ({ clipId: c.clipId, obs: observeWaveformBlind(c.pcm, c.sampleRate) }));
  const holdoutObs = corpus.holdoutBlindClips.map((c) => ({ clipId: c.clipId, obs: observeWaveformBlind(c.pcm, c.sampleRate) }));
  const dim = analyzeDimensionalityAndCoupling(trainObs.map((x) => x.obs), { nullShuffles: 64 });
  const ae = trainUnsupervisedProsodyAutoencoder(dim.standardizedRows, { epochs: 180 });
  const ruleBook = discoverReadableProsodyRules(trainObs, dim, ae, {
    holdoutObs,
    trainLabels: corpus.groundTruthVault.trainLabels,
    holdoutLabels: corpus.groundTruthVault.holdoutLabels,
  });
  cachedFixture = { base, voices, corpus, trainObs, holdoutObs, dim, ae, ruleBook };
  return cachedFixture;
}

test("5. Blind 48 kHz dekita corpus hides labels, detects 3 nuclei, and reveals strong cross-domain coupling", () => {
  const { corpus, trainObs, dim } = getCachedFixture();
  assert.equal(corpus.schema, DEKITA_ACOUSTICS_SCHEMA);
  assert.equal(corpus.blindClips.length, 40);
  assert.equal(corpus.holdoutBlindClips.length, 20);

  for (const clip of corpus.blindClips) {
    assert.deepEqual(Object.keys(clip).sort(), ["clipId", "pcm", "sampleRate"]);
    assert.ok(clip.pcm instanceof Float32Array);
    assert.equal(clip.sampleRate, 48000);
  }

  const obs = trainObs.map((x) => x.obs);
  const meanNuclei = obs.reduce((a, b) => a + b.detectedNucleiCount, 0) / obs.length;
  assert.ok(meanNuclei >= 2.7 && meanNuclei <= 3.3, `Expected ~3 nuclei on dekita, got ${meanNuclei}`);

  assert.ok(dim.jointEffDim.residual < 1e-12);
  assert.ok(dim.jointEffDim.dH < dim.nullIndependent.dHMean);
  assert.ok(dim.kappaCouple > 0.25, `Expected strong coupling contraction, got ${dim.kappaCouple}`);
  assert.ok(dim.rvMatrix.R.B > 0.4, `Expected R-B coupling, got ${dim.rvMatrix.R.B}`);
});

test("6. Unsupervised autoencoder gradient check passes via finite differences", () => {
  const gc = verifyProsodyAutoencoderGradients();
  assert.equal(gc.ok, true, `Autoencoder gradient check failed: ${gc.maxRelDiff}`);
  assert.ok(gc.maxRelDiff < 1e-5);
});

test("7. Rule discovery finds cross-domain unnamed couplings, derives blind synthesis params, generalizes on holdout, and falsifies single-axis YAMATO hypotheses", () => {
  const { corpus, trainObs, ae, ruleBook } = getCachedFixture();
  assert.equal(ae.labelsUsed, false);
  assert.equal(ruleBook.empiricalSynthesisParams.derivedFromBlindAudio, true);
  assert.equal(ruleBook.empiricalSynthesisParams.zeroGeneratorConstantsCopied, true);
  assert.ok(ruleBook.unsupervisedClustering.purityPostHoc >= 0.75);
  assert.ok(ruleBook.crossDomainVarimaxCount >= 3);
  assert.ok(ruleBook.noemeSpecs.some((s) => s.id === "N_FLUX" && s.isUnnamedCoupling));
  assert.ok(ruleBook.noemeSpecs.some((s) => s.id === "N_CHEST" && s.isUnnamedCoupling));
  assert.ok(ruleBook.holdoutEvaluation.accuracy >= 0.85, `Expected >=0.85 holdout, got ${ruleBook.holdoutEvaluation.accuracy}`);

  const yam = evaluateYamatoProsodyHypotheses(trainObs, corpus.groundTruthVault.trainLabels);
  assert.equal(yam.roleOfYamato, "hypothesis_source_not_ground_truth");
  assert.ok(yam.falsifiedCount >= 2, "Single-axis YAMATO hypotheses must be falsified");
  assert.equal(yam.hypotheses.find((h) => h.id === "H_FOUR_COUPLED_NOEMES").distinctClasses, 5);
});

test("8. AKINA baselines expose B1 pentagon blocks & B2 gaps, while B3 closes 5/5 FS01 loop and DM02 byte round-trip", () => {
  const { base, voices, ruleBook } = getCachedFixture();
  const cmp = compareAkinaBaselines(base, voices.orphan.unit, ruleBook);
  assert.equal(cmp.summary.B0_NEUTRAL_UAP.correct, 1);
  assert.ok(cmp.summary.B2_STOCK_INTONATION_4D.pitchOnlyCorrect >= cmp.summary.B2_STOCK_INTONATION_4D.correct);
  const prideB1 = cmp.details.b1.find((r) => r.regimeId === "pride");
  assert.equal(prideB1.reachable, false);
  assert.ok(prideB1.blockedReasons.includes("level_above_height"));
  assert.equal(cmp.summary.B3_READABLE_NOEMES_FS01.correct, 5);
  assert.equal(cmp.summary.B3_READABLE_NOEMES_DM02.allRoundTripExact, true);
  assert.ok(cmp.lostByB2.reliefFinalMoraStretchDelta > 0.2);
  assert.ok(cmp.lostByB2.prideChestResonanceDelta > 1.0);
  assert.ok(cmp.lostByB2.questionFinalCurvatureDelta > 0.5);
});

test("9. Zero-shot transfer preserves contrasts across 4 unseen lines & 3 voices (including sokuon & DM02 lower bound)", () => {
  const { voices, ruleBook } = getCachedFixture();
  const tr = runProsodyTransferSuite(voices, ruleBook);
  assert.equal(tr.totalVoiceLinePairs, 12);
  assert.ok(tr.fullContrastPreservedPairs >= 8);
  assert.equal(tr.baritoneDm02LowerBoundHit, true);
  for (const r of tr.results) {
    assert.equal(r.sokuonPreserved, true);
    assert.equal(r.dm02RoundTripExact, true);
  }
  const orphanAll = tr.results.filter((r) => r.voiceId === "orphan");
  assert.ok(orphanAll.every((r) => r.contrastsPassed === 4));
  const mezzoAll = tr.results.filter((r) => r.voiceId === "mezzo_mc");
  assert.ok(mezzoAll.every((r) => r.contrastsPassed === 4));
});

test("10. Leave-one-out ablation proves N_BOUND, N_FLUX, N_CHEST, and N_SCOOP load-bearing with exact waveform restoration", () => {
  const { base, voices, ruleBook } = getCachedFixture();
  const ab = runProsodyAblationSuite(base, voices.orphan.unit, ruleBook);
  assert.equal(ab.full.correct, 5);
  assert.equal(ab.allDropped.correct, 1);
  assert.equal(ab.restoredExact, true);
  assert.equal(ab.maxRestoreDiff, 0);

  const byId = Object.fromEntries(ab.ablations.map((r) => [r.droppedNoeme, r]));
  assert.ok(byId.N_BOUND.correct < 5, "Dropping N_BOUND must remove open terminal rise budget");
  assert.ok(byId.N_FLUX.correct < 5, "Dropping N_FLUX must collapse discovery/relief");
  assert.ok(byId.N_CHEST.correct < 5, "Dropping N_CHEST must collapse pride");
  assert.ok(byId.N_SCOOP.waveformChangeScore > 0, "Dropping N_SCOOP must alter final-mora scoop curvature");
  assert.deepEqual(Object.keys(READABLE_REGIME_CODES).sort(), [...REGIME_IDS].sort());
});

test("11. CLI expedition --json and --html execute cleanly in temp dir", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "exp-cli-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const htmlPath = path.join(dir, "out.html");
  const out = execFileSync(
    process.execPath,
    ["concepts/genesis/cognition/cli.mjs", "expedition", "--json", "--html", htmlPath],
    { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 },
  );
  const parsed = JSON.parse(out);
  assert.equal(parsed.akina.baselines.summary.B3_READABLE_NOEMES_FS01.correct, 5);
  assert.ok(fs.existsSync(htmlPath));
  assert.ok(fs.statSync(htmlPath).size > 2000);
});

test("12. Strict vocabulary and hygiene check across all expedition files", () => {
  const cogDir = path.resolve("concepts/genesis/cognition");
  const targets = [
    path.join(cogDir, "volatile_air_gen1.mjs"),
    path.join(cogDir, "dekita_blind_acoustics.mjs"),
    path.join(cogDir, "dekita_rule_discovery.mjs"),
    path.join(cogDir, "dekita_akina_reexec.mjs"),
    path.join(cogDir, "dekita_expedition.mjs"),
    path.join(cogDir, "DEKITA_EXPEDITION.md"),
    path.resolve("test/genesis_cognition_expedition.test.mjs"),
  ];
  for (const file of targets) {
    if (!fs.existsSync(file)) continue;
    const text = fs.readFileSync(file, "utf8");
    assert.equal(hasHygieneViolation(text), false, `Hygiene violation in ${file}`);
    assert.equal(text.includes(BANNED_CJK), false, `Forbidden CJK token in ${file}`);
  }
});
