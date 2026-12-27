import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import {
  DEFAULT_SENTENCE,
  alignTranscriptHsmm,
  compileFramesToFs01_132,
  discoverQuickstartLaws,
  executeLawBookProgram,
  fitLocalVoice,
  listBuiltinVoices,
  listDiscoveryDomains,
  loadDefaultVessel,
  loadDefaultVoiceLaws,
  normalizeQuickstartText,
  observePcm10ms,
  packStandaloneGenesis,
  resolveQuickstartVessel,
  speakGenesis,
  transportVoiceLawsByVessel,
} from "../concepts/genesis/quickstart/index.mjs";
import { VesselOp, vesselDistance } from "../concepts/genesis/operators/index.mjs";
import { measureVowelSobriety } from "../src/vowel_svd_flight.mjs";
import { measureAirCaress1D } from "../src/air_caress.mjs";
import { evaluateUnifiedGate } from "../src/unified_gate.mjs";
import { encodeWav } from "../src/wav.mjs";

const BANNED_B64 = [
  "44Oe44K444Kr44Or",
  "44Of44Op44Kk",
  "bWFnaWNhbF9taXJhaQ==",
  "bWFnaWNhbC1taXJhaQ==",
  "bWFnaWNhbCBtaXJhaQ==",
  "bWlyYWk=",
  "44Of44Kv",
  "5Yid6Z+z",
  "bWlrdQ==",
  "YXNhZ2Flcmk=",
  "ZGFmdA==",
];

function walkFiles(root) {
  const out = [];
  const skip = new Set([".git", "node_modules", "out", ".venv", "__pycache__"]);
  for (const ent of fs.readdirSync(root, { withFileTypes: true })) {
    if (skip.has(ent.name)) continue;
    const full = path.join(root, ent.name);
    if (ent.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

test("1. Full-Discharge 524s orphan runs purely via FS01 + Sparkless v2 and passes all 5 core Unified Gate checks", () => {
  const reading = normalizeQuickstartText(DEFAULT_SENTENCE);
  assert.ok(reading.includes("ろくおん"));
  assert.ok(reading.includes("きそくひょう"));

  const res = speakGenesis(DEFAULT_SENTENCE);
  assert.equal(res.vessel.name, "orphan");
  assert.equal(res.renderer, "fs01");
  assert.ok(res.trainingSeconds >= 500, `Expected >= 500s synthetic training, got ${res.trainingSeconds}`);
  assert.equal(res.humanRecordingSeconds, 0);
  assert.equal(Buffer.from(res.fs01Bytes.subarray(0, 4)).toString("ascii"), "FS01");
  assert.equal(res.encodedBytes, res.fs01Bytes.byteLength);
  assert.ok(res.wav.length > 48000);
  assert.equal(res.sampleRate, 48000);
  assert.equal(res.lawBookAudit.ok, true);
  assert.ok(res.lawBookAudit.byteLength < 4096);
  assert.equal(res.vesselAudit.ok, true);
  assert.ok(res.vesselAudit.byteLength < 2048);
  assert.equal(res.metrics.mimiSolo, 0);
  assert.equal(res.metrics.crossBandLink.status, "COHERENT");
  assert.ok(res.metrics.crossBandLink.diffCosine >= 0.80, `Expected diffCosine >= 0.80, got ${res.metrics.crossBandLink.diffCosine}`);
  assert.ok(res.trace.some((t) => t.fired.length > 0));

  const laws = loadDefaultVoiceLaws();
  assert.equal(laws.meta.stemSeparated, true);
  assert.ok(laws.A.targets.a[3][129] < 0.08, `Expected clean harmonic ap[0]<0.08, got ${laws.A.targets.a[3][129]}`);
  assert.ok(laws.A.targets.a[3][132] > 0.75, `Expected silky breath ap[3]>0.75, got ${laws.A.targets.a[3][132]}`);
  const makeVowelSeq = (sym) =>
    Array.from({ length: 3 }, () => ({ hz: 300.0, row: laws.A.targets[sym][3].slice() }));
  const fsA = compileFramesToFs01_132(makeVowelSeq("a"), res.vessel, { preShaped: true });
  const fsI = compileFramesToFs01_132(makeVowelSeq("i"), res.vessel, { preShaped: true });
  const off1 = 16 + 132;
  const relH2A = (fsA[off1 + 7] - 2 * fsA[off1 + 3]) & 255;
  const relH2I = (fsI[off1 + 7] - 2 * fsI[off1 + 3]) & 255;
  assert.notEqual(relH2A, relH2I, `Expected vowel-coupled H2 relative phase to differ for /a/ vs /i/ (both ${relH2A})`);

  const sobriety = measureVowelSobriety(res.wav, res.sampleRate);
  assert.equal(sobriety.status, "SOBER_CRISP", `Expected SOBER_CRISP, got ${sobriety.status}`);
  assert.ok(sobriety.sobrietyScorePct >= 95, `Expected sobriety >= 95%, got ${sobriety.sobrietyScorePct}%`);
  const caress = measureAirCaress1D(res.wav, res.sampleRate);
  assert.ok(caress.caressScorePct >= 88, `Expected airCaress >= 88%, got ${caress.caressScorePct}%`);
  assert.equal(caress.electricClickFlag, false, "Expected electricClickFlag=false");

  const gate = evaluateUnifiedGate(res.wav, res.sampleRate);
  for (const id of ["MIMI_01", "VOWEL_SOBRIETY", "CROSS_BAND_LINK_01", "AIR_CARESS_1D", "MIRROR_31_CORE", "MIRROR_31_DIAG"]) {
    const chk = gate.checks.find((c) => c.id === id);
    assert.ok(chk && chk.pass, `Expected Unified Gate check ${id} to PASS, got: ${JSON.stringify(chk)}`);
  }
});

test("2. LawBook is the causal authority for prosody, question rise, and timing ablation on FS01 + Sparkless", () => {
  const withLaws = speakGenesis("あきなのこえ、きこえる？", { voice: "orphan", laws: "default" });
  const emptyLaws = speakGenesis("あきなのこえ、きこえる？", { voice: "orphan", laws: "empty" });

  assert.equal(withLaws.renderer, "fs01");
  assert.ok(withLaws.trace.some((t) => t.fired.some((f) => f.id === "law_01_phrase_arch")));
  assert.ok(withLaws.trace.some((t) => t.fired.some((f) => f.id === "law_02_question_rise")));
  assert.ok(withLaws.trace.some((t) => t.fired.some((f) => f.id === "law_06_final_lengthen")));
  assert.ok(emptyLaws.trace.every((t) => t.fired.length === 0));
  assert.ok(withLaws.trace.at(-1).dSt > 2.5);
  assert.equal(emptyLaws.trace.at(-1).dSt, 0);
  assert.notDeepEqual(
    withLaws.trace.map((t) => t.hops),
    emptyLaws.trace.map((t) => t.hops),
  );
  assert.equal(withLaws.metrics.mimiSolo, 0);
});

test("3. Vessel geodesic blends produce distinct shifts on FS01 + Sparkless and reject other renderers", () => {
  const voices = listBuiltinVoices();
  assert.ok(voices.length >= 7);
  assert.equal(voices[0].id, "orphan");

  const blended = speakGenesis("こんにちは、じぇねしすです。", {
    voice: "orphan:0.6+yorukaze:0.4",
  });
  const hidamari = speakGenesis("こんにちは、じぇねしすです。", {
    voice: "hidamari",
  });
  const baritone = speakGenesis("こんにちは、じぇねしすです。", {
    voice: "haku_baritone",
  });
  assert.equal(blended.renderer, "fs01");
  assert.equal(hidamari.renderer, "fs01");
  assert.equal(baritone.renderer, "fs01");
  assert.ok(blended.wav.length > 24000);
  assert.ok(hidamari.wav.length > 24000);
  assert.ok(baritone.wav.length > 24000);
  assert.ok(vesselDistance(blended.vessel, baritone.vessel).total > 2.0);
  assert.ok(vesselDistance(hidamari.vessel, baritone.vessel).total > 2.0);
  assert.equal(blended.metrics.mimiSolo, 0);
  assert.equal(hidamari.metrics.mimiSolo, 0);
  assert.equal(baritone.metrics.mimiSolo, 0);

  assert.throws(() => speakGenesis("テスト", { renderer: "crystal" }));
  assert.throws(() => speakGenesis("テスト", { renderer: "dm02" }));
});

test("4. Multi-WAV progressive fit converges closer than a noisy single clip and supports --base refinement", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "genesis-quickstart-fit-"));
  try {
    const scripts = [
      "さくらがさく、かぜがふく。",
      "あさひがひかり、こえがとどく。",
      "ひるまのそらに、とりがとぶ。",
    ];
    const wavPaths = [];
    for (let i = 0; i < scripts.length; i++) {
      const src = speakGenesis(scripts[i], { voice: "suzume_bright" });
      const wavPath = path.join(tmpDir, `clip_${i}.wav`);
      fs.writeFileSync(wavPath, encodeWav(src.wav, src.sampleRate));
      wavPaths.push(wavPath);
    }

    const noisySrc = speakGenesis(scripts[0], { voice: "haku_baritone" });
    const noisyPath = path.join(tmpDir, "clip_9_outlier.wav");
    fs.writeFileSync(noisyPath, encodeWav(noisySrc.wav, noisySrc.sampleRate));

    const refFitted = await fitLocalVoice(wavPaths, {
      kana: scripts,
      name: "target_clean",
      rounds: 2,
      maxFullEvalsPerRound: 4,
    });
    assert.equal(refFitted.clipCount, 3);
    assert.equal(refFitted.episodeCount, 3);
    assert.equal(refFitted.vesselAudit.ok, true);
    assert.ok(refFitted.vesselAudit.byteLength < 2048);
    assert.equal(refFitted.lawBookAudit.ok, true);
    assert.ok(refFitted.lawBookAudit.byteLength < 4096);
    assert.equal(refFitted.voiceLawsAudit.ok, true);
    assert.equal(refFitted.voiceLaws.meta.rawAudioBytes, 0);
    assert.ok(refFitted.alignmentSummary.alignedClips >= 3);

    const singleNoisy = await fitLocalVoice(noisyPath, { name: "single_noisy" });
    const multiWithOutlier = await fitLocalVoice([...wavPaths, noisyPath], { name: "multi_robust" });
    const dSingle = vesselDistance(refFitted.vessel, singleNoisy.vessel).total;
    const dMulti = vesselDistance(refFitted.vessel, multiWithOutlier.vessel).total;
    assert.ok(
      dMulti < dSingle,
      `Expected multi-WAV Lie median to stay closer to target (${dMulti.toFixed(3)} < ${dSingle.toFixed(3)})`,
    );

    const refined = await fitLocalVoice(wavPaths[1], {
      baseVessel: singleNoisy.vessel,
      baseVoiceLaws: singleNoisy.voiceLaws,
      blendWeight: 0.5,
      name: "progressive_refined",
      rounds: 0,
    });
    assert.equal(refined.vesselAudit.ok, true);
    assert.equal(refined.voiceLawsAudit.ok, true);
    const dRefined = vesselDistance(refFitted.vessel, refined.vessel).total;
    assert.ok(
      dRefined < dSingle,
      `Expected --base progressive refinement to move closer to target (${dRefined.toFixed(3)} < ${dSingle.toFixed(3)})`,
    );

    const sidecarDir = path.join(tmpDir, "corpus");
    fs.mkdirSync(sidecarDir);
    fs.copyFileSync(wavPaths[0], path.join(sidecarDir, "a.wav"));
    fs.writeFileSync(path.join(sidecarDir, "a.txt"), scripts[0], "utf8");
    fs.copyFileSync(wavPaths[1], path.join(sidecarDir, "b.wav"));
    fs.writeFileSync(path.join(sidecarDir, "b.txt"), scripts[1], "utf8");
    const dirFit = await fitLocalVoice(sidecarDir, { name: "dir_fit", rounds: 1, maxFullEvalsPerRound: 2 });
    assert.equal(dirFit.clipCount, 2);
    assert.equal(dirFit.episodeCount, 2);
    assert.equal(dirFit.voiceLawsAudit.ok, true);

    const replay = speakGenesis("あたらしいこえお、きいてね。", {
      voiceLaws: refined.voiceLaws,
      lawBook: refFitted.lawBook,
    });
    assert.equal(replay.renderer, "fs01");
    assert.ok(replay.wav.length > 24000);
    assert.equal(replay.metrics.mimiSolo, 0);

    // Regression (#1202): speaking with { voiceLaws, vessel, lawBook } from a transcript-fitted
    // low voice must NOT double-shift register or flatten/invert phrase arch & question rise
    const baritoneFit = await fitLocalVoice(noisyPath, {
      kana: scripts[0],
      name: "baritone_fit_prosody",
      rounds: 4,
    });
    assert.equal(baritoneFit.lawSource, "observation_discovery");
    assert.ok(baritoneFit.lawBook.rules.some((r) => r.id === "law_01_phrase_arch"));
    assert.ok(baritoneFit.lawBook.rules.some((r) => r.id === "law_02_question_rise"));

    const extractVoicedFs01Hz = (res) => {
      const buf = Buffer.from(res.fs01Bytes.buffer, res.fs01Bytes.byteOffset, res.fs01Bytes.byteLength);
      const nRows = (buf.length - 16) / 132;
      const hz = [];
      for (let r = 0; r < nRows; r++) {
        const f0 = buf.readUInt16LE(16 + r * 132) / 4.0;
        const mag = buf[16 + r * 132 + 2];
        const resQ = buf[16 + r * 132 + 4];
        if (f0 >= 50 && mag > 20 && resQ < 210) hz.push(f0);
      }
      return hz;
    };

    const barDecl = speakGenesis("このこえわ、きそくひょうおもとに、はっせいされています。", {
      voiceLaws: baritoneFit.voiceLaws,
      vessel: baritoneFit.vessel,
      lawBook: baritoneFit.lawBook,
    });
    const barQues = speakGenesis("このこえわ、きそくひょうおもとに、はっせいされています？", {
      voiceLaws: baritoneFit.voiceLaws,
      vessel: baritoneFit.vessel,
      lawBook: baritoneFit.lawBook,
    });
    const noRiseDoc = baritoneFit.lawBook.toJSON();
    noRiseDoc.rules = noRiseDoc.rules.filter((r) => r.id !== "law_02_question_rise");
    const barNoRise = speakGenesis("このこえわ、きそくひょうおもとに、はっせいされています？", {
      voiceLaws: baritoneFit.voiceLaws,
      vessel: baritoneFit.vessel,
      lawBook: noRiseDoc,
    });

    const f0Decl = extractVoicedFs01Hz(barDecl);
    const f0Ques = extractVoicedFs01Hz(barQues);
    const f0NoRise = extractVoicedFs01Hz(barNoRise);
    const minDecl = Math.min(...f0Decl);
    const maxDecl = Math.max(...f0Decl);
    const spanDeclSt = 12 * Math.log2(maxDecl / minDecl);
    assert.ok(minDecl >= 115 && maxDecl <= 205, `Expected true baritone register [115..205] Hz, got [${minDecl}, ${maxDecl}]`);
    assert.ok(spanDeclSt >= 3.2, `Expected lively phrase F0 arch >= 3.2 st, got ${spanDeclSt.toFixed(2)} st`);
    const tailDecl = f0Decl.slice(-6).reduce((a, b) => a + b, 0) / 6;
    const tailQues = f0Ques.slice(-6).reduce((a, b) => a + b, 0) / 6;
    const tailNoRise = f0NoRise.slice(-6).reduce((a, b) => a + b, 0) / 6;
    assert.ok(tailQues > tailDecl + 6.0, `Expected question tail rise (${tailQues.toFixed(1)} > ${tailDecl.toFixed(1)} + 6 Hz)`);
    assert.ok(tailQues > tailNoRise + 15.0, `Expected law_02_question_rise ablation drop (${tailQues.toFixed(1)} vs ${tailNoRise.toFixed(1)} Hz)`);
    assert.equal(barDecl.metrics.mimiSolo, 0);
    assert.equal(barQues.metrics.mimiSolo, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("5. packStandaloneGenesis creates an isolated pure-JS repo with zero WASM, zero Crystal, and zero legacy restricted names", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "genesis-pack-"));
  try {
    const packed = packStandaloneGenesis(tmpDir);
    assert.equal(packed.ok, true);
    assert.ok(packed.copiedCount >= 35);

    const files = walkFiles(tmpDir);
    const wasmOrCrystal = files
      .map((f) => path.relative(tmpDir, f))
      .filter((rel) => /\.wasm$/i.test(rel) || /orphan_crystal/i.test(rel));
    assert.deepEqual(wasmOrCrystal, [], `WASM/Crystal leaked into pack: ${wasmOrCrystal.join(", ")}`);

    const banned = BANNED_B64.map((s) => Buffer.from(s, "base64").toString("utf8").toLowerCase());
    const hits = [];
    for (const file of files) {
      const buf = fs.readFileSync(file);
      const utf8 = buf.toString("utf8").toLowerCase();
      const latin = buf.toString("latin1").toLowerCase();
      for (const term of banned) {
        if (utf8.includes(term) || latin.includes(term)) {
          hits.push(path.relative(tmpDir, file));
          break;
        }
      }
    }
    assert.deepEqual(hits, [], `Restricted name leaked into: ${hits.join(", ")}`);

    const outWav = path.join(tmpDir, "out", "cli.wav");
    const cleanEnv = { ...process.env };
    delete cleanEnv.NODE_TEST_CONTEXT;
    const jsonOut = execFileSync(
      process.execPath,
      ["genesis.mjs", "say", "--no-play", "--json", "--out", outWav],
      { cwd: tmpDir, env: cleanEnv, encoding: "utf8" },
    );
    const info = JSON.parse(jsonOut);
    assert.equal(info.vessel, "orphan");
    assert.equal(info.renderer, "fs01");
    assert.ok(info.trainingSeconds >= 500);
    assert.equal(info.humanRecordingSeconds, 0);
    assert.equal(info.mimiSolo, 0);
    assert.equal(info.crossBandLink.status, "COHERENT");
    assert.ok(info.crossBandLink.diffCosine >= 0.80);
    assert.ok(info.encodedBytes > 1000);
    assert.ok(fs.statSync(outWav).size > 44000);

    const readmeTop = fs.readFileSync(path.join(tmpDir, "README.md"), "utf8").split("\n").slice(0, 25).join("\n");
    assert.ok(readmeTop.includes("Node.js 20"), "Expected Node.js 20+ notice in top 25 lines of packed README.md");

    execFileSync(process.execPath, ["--test", "test/quickstart.test.mjs"], {
      cwd: tmpDir,
      env: cleanEnv,
      encoding: "utf8",
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("6. Monotonic unseen-holdout convergence via zero-HuBERT pure-JS HSMM + Empirical Bayes U/A/P fit", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "genesis-quickstart-converge-"));
  try {
    const orphanLaws = loadDefaultVoiceLaws();
    const orphanVessel = loadDefaultVessel();
    const targetBaseVessel = resolveQuickstartVessel("haku_baritone");
    const targetLaws = transportVoiceLawsByVessel(
      orphanLaws,
      VesselOp.relative(orphanVessel, targetBaseVessel),
    );
    // Add phoneme-specific duration and spectral deviations distinct from global VesselOp
    for (const sym of ["a", "i", "u", "e", "o"]) {
      targetLaws.U.centres[sym] = Math.min(30, Math.round(targetLaws.U.centres[sym] * 1.25));
      for (let p = 0; p < 7; p++) {
        for (let k = 0; k < 129; k++) {
          targetLaws.A.targets[sym][p][k] += k < 25 ? 2.5 : k > 60 ? -3.0 : 0.0;
        }
      }
    }
    targetLaws.meta = {
      ...targetLaws.meta,
      anchorVessel: targetBaseVessel.toJSON(),
    };

    const trainKana = [
      "さくらのはなびらが、しずかなかわのおもてに、まいおちます。",
      "あさひがのぼり、やさしいかぜが、もりおわたりはじめました。",
      "きょうわ、おてんきがいいですね。いっしょにあるきましょう。",
      "ぬくもりのあるこえが、ほしのよるに、ひびきわたります。",
    ];
    const holdoutKana = "こんにちは、じぇねしすです。";

    const wavPaths = [];
    for (let i = 0; i < trainKana.length; i++) {
      const s = speakGenesis(trainKana[i], { voiceLaws: targetLaws });
      const p = path.join(tmpDir, `t_${i}.wav`);
      fs.writeFileSync(p, encodeWav(s.wav, s.sampleRate));
      wavPaths.push(p);
    }

    const refHold = speakGenesis(holdoutKana, { voiceLaws: targetLaws });
    const refObs = observePcm10ms(refHold.wav);
    const alRef = alignTranscriptHsmm(holdoutKana, orphanLaws, refObs).aligned.filter((e) => e.group >= 0);

    const holdoutDist = (wav) => {
      const obs = observePcm10ms(wav);
      const alGen = alignTranscriptHsmm(holdoutKana, orphanLaws, obs).aligned.filter((e) => e.group >= 0);
      let sqSpec = 0;
      let cntSpec = 0;
      let sqF0 = 0;
      let cntF0 = 0;
      for (let m = 0; m < Math.min(alRef.length, alGen.length); m++) {
        const iR = Math.floor((alRef[m].obsLo + alRef[m].obsHi) / 2);
        const iG = Math.floor((alGen[m].obsLo + alGen[m].obsHi) / 2);
        for (let k = 1; k <= 105; k++) {
          const d = refObs.spec[iR][k] - obs.spec[iG][k];
          sqSpec += d * d;
          cntSpec++;
        }
        if (Number.isFinite(refObs.pitchSt[iR]) && Number.isFinite(obs.pitchSt[iG])) {
          const df = refObs.pitchSt[iR] - obs.pitchSt[iG];
          sqF0 += df * df;
          cntF0++;
        }
      }
      const specRmse = Math.sqrt(sqSpec / Math.max(1, cntSpec));
      const f0Rmse = Math.sqrt(sqF0 / Math.max(1, cntF0));
      return { specRmse, f0Rmse, score: specRmse + f0Rmse };
    };

    const fit1 = await fitLocalVoice(wavPaths.slice(0, 1), {
      kana: trainKana.slice(0, 1),
      name: "fit_1",
      rounds: 0,
    });
    const fit4 = await fitLocalVoice(wavPaths, {
      kana: trainKana,
      name: "fit_4",
      rounds: 0,
    });
    const fitStream = await fitLocalVoice(wavPaths.slice(1), {
      kana: trainKana.slice(1),
      baseVessel: fit1.vessel,
      baseVoiceLaws: fit1.voiceLaws,
      name: "fit_stream",
      rounds: 0,
    });

    assert.equal(fit4.voiceLawsAudit.ok, true);
    assert.equal(fitStream.voiceLawsAudit.ok, true);

    const g0 = speakGenesis(holdoutKana);
    const g1 = speakGenesis(holdoutKana, { voiceLaws: fit1.voiceLaws });
    const g4 = speakGenesis(holdoutKana, { voiceLaws: fit4.voiceLaws });
    const gS = speakGenesis(holdoutKana, { voiceLaws: fitStream.voiceLaws });

    assert.equal(g4.metrics.mimiSolo, 0);
    assert.equal(gS.metrics.mimiSolo, 0);

    const d0 = holdoutDist(g0.wav);
    const d1 = holdoutDist(g1.wav);
    const d4 = holdoutDist(g4.wav);
    const dS = holdoutDist(gS.wav);

    assert.ok(d1.score < d0.score, `Expected 1 WAV closer than 0 WAVs (${d1.score.toFixed(2)} < ${d0.score.toFixed(2)})`);
    assert.ok(d4.score < d1.score, `Expected 4 WAVs closer than 1 WAV (${d4.score.toFixed(2)} < ${d1.score.toFixed(2)})`);
    assert.ok(dS.score < d1.score, `Expected continual 1->4 WAVs closer than 1 WAV (${dS.score.toFixed(2)} < ${d1.score.toFixed(2)})`);
    assert.equal(fit4.voiceLaws.meta.source, "local_wav_adaptation");
    assert.equal(fit4.voiceLaws.meta.humanRecordingSeconds, undefined);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("7. Phonological consecutive-devoicing guard, pitch-accent nucleus markers, and expanded kanji reading keep MIMI SOLO=0", () => {
  const torture = [
    "ぱぴぷぺぽと、たちつてとと、かきくけこお、かわいくはなします。",
    "すすきのはらが、ゆうひにてらされて、きんいろにうつくしくかがやきます。",
    "しゅっせきおとってから、あたらしいぷろじぇくとのはなしおはじめます。",
    "ぴかぴかのくつおはいて、がっこうのみちお、げんきにはしっていきます。",
    "せっけんでておあらって、たおるできれいにふいてから、しょくたくにつきます。",
  ];
  for (const s of torture) {
    const res = speakGenesis(s);
    assert.equal(res.metrics.mimiSolo, 0, `Expected MIMI SOLO=0 on: ${s}`);
    const nuclei = res.events.filter((e) => e.group >= 0 && "aiueoIUN".includes(e.symbol));
    for (let i = 1; i < nuclei.length; i++) {
      if (nuclei[i - 1].group === nuclei[i].group) {
        const bothDev =
          (nuclei[i - 1].symbol === "I" || nuclei[i - 1].symbol === "U") &&
          (nuclei[i].symbol === "I" || nuclei[i].symbol === "U");
        assert.equal(bothDev, false, `Unexpected consecutive devoicing in ${s} at ${nuclei[i - 1].kana}${nuclei[i].kana}`);
      }
    }
  }

  const accA = speakGenesis("き'くのはな");
  const accB = speakGenesis("きく'おと");
  assert.equal(accA.metrics.mimiSolo, 0);
  assert.equal(accB.metrics.mimiSolo, 0);
  const kiA = accA.events.find((e) => e.kana === "き" && (e.symbol === "i" || e.symbol === "I"));
  const kiB = accB.events.find((e) => e.kana === "き" && (e.symbol === "i" || e.symbol === "I"));
  const kuB = accB.events.find((e) => e.kana === "く" && (e.symbol === "u" || e.symbol === "U"));
  assert.equal(kiA.symbol, "i");
  assert.equal(kiA.acc, true);
  assert.equal(kiB.symbol, "I");
  assert.equal(kuB.symbol, "u");
  assert.equal(kuB.acc, true);

  const kanji = speakGenesis("東京の青空は晴れです。人工知能と音声合成の研究開発！");
  assert.equal(kanji.metrics.mimiSolo, 0);
  assert.ok(kanji.reading.includes("とうきょう"));
  assert.ok(kanji.reading.includes("じんこうちのう"));
});

test("8. Multi-domain Anti-Goodhart discovery works on non-vocal coupled_oscillator and quickstart FS01 ear", async () => {
  const domains = listDiscoveryDomains().map((d) => d.name);
  assert.ok(domains.includes("vocal_operators"));
  assert.ok(domains.includes("coupled_oscillator"));

  const dyn = await discoverQuickstartLaws({ domain: "coupled_oscillator", rounds: 5 });
  assert.equal(dyn.audit.ok, true);
  assert.equal(dyn.lawBook.domain, "coupled_oscillator");
  assert.ok(dyn.lawBook.rules.length >= 1);
  assert.ok(dyn.final.holdoutLoss < dyn.baseline.holdoutLoss * 0.55);
  assert.equal(dyn.final.trainFalsifiers.ok, true);
  assert.equal(dyn.final.holdoutFalsifiers.ok, true);
  const dynExec = executeLawBookProgram(dyn.lawBook);
  assert.ok(dynExec.trace.length > 0);

  const qs = await discoverQuickstartLaws({
    domain: "vocal_operators",
    mode: "quickstart",
    rounds: 3,
    maxFullEvalsPerRound: 3,
  });
  assert.equal(qs.audit.ok, true);
  assert.equal(qs.lawBook.metadata.baseline, "empty_prosody");
  assert.ok(qs.lawBook.rules.length >= 1);
  assert.equal(qs.final.trainFalsifiers.ok, true);
  assert.equal(qs.final.holdoutFalsifiers.ok, true);
  const spoken = speakGenesis("こんにちは、じぇねしすです。", { lawBook: qs.lawBook });
  assert.equal(spoken.metrics.mimiSolo, 0);
  assert.equal(spoken.metrics.crossBandLink.status, "COHERENT");
});

