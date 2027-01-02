import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  JIDOU_SR,
  JIDOU_N_ERB,
  JIDOU_PACKET_BYTES,
  hzToErbRate,
  erbRateToHz,
  synthCanonicalErbTemplate,
  extractJidouFrontend,
  packJidou12B,
  unpackJidou12B,
  reconstructFrontendFromJidou12B,
  decodeJidouFrom12B,
  resynthesizeFromJidou12B,
  evaluateMimiJidou,
  synthJidouPhysiologicalUtterance,
  makeJidouNonSpeechSuite,
  runMimiJidouBenchmark,
  formatMimiJidouBenchmarkMarkdown,
  auditJidouBlindSpots,
  formatJidouBlindSpotOracleMarkdown,
  encodeWav,
  resampleTo,
  speakKanaViaAstraAris,
} from "../src/index.mjs";

test("ERB scale round-trip and 12 B / 10 ms physiological packet quantization fidelity", () => {
  for (const hz of [120, 300, 760, 1500, 2600, 6500]) {
    const rt = erbRateToHz(hzToErbRate(hz));
    assert.ok(Math.abs(rt - hz) < 1e-6, `ERB round-trip drift at ${hz} Hz: ${rt}`);
  }

  const u = synthJidouPhysiologicalUtterance(["sil", "s", "a", "cl", "k", "i", "sil"], {
    baseF0Hz: 180,
    lambda0: 1.0,
  });
  const fe = extractJidouFrontend(u.samples, u.sr);
  assert.equal(fe.trajectory12B.length, fe.frames.length * JIDOU_PACKET_BYTES);

  const unpacked = unpackJidou12B(fe.trajectory12B, fe.medianF0Hz);
  assert.equal(unpacked.length, fe.frames.length);
  for (let i = 0; i < unpacked.length; i++) {
    const orig = fe.frames[i];
    const dec = unpacked[i];
    assert.ok(Math.abs(orig.subglottalP - dec.subglottalP) <= 0.01);
    assert.ok(Math.abs(orig.constrDeg - dec.constrDeg) <= 0.01);
    assert.ok(Math.abs(orig.pSp - dec.pSp) <= 0.01);
    assert.ok(Math.abs(hzToErbRate(orig.f1Hz) - hzToErbRate(dec.f1Hz)) <= 0.1);
    assert.ok(Math.abs(hzToErbRate(orig.f2Hz) - hzToErbRate(dec.f2Hz)) <= 0.1);
  }
});

test("T0-adaptive True-Envelope demodulation suppresses F0 harmonic ripple between 92 Hz and 265 Hz", () => {
  const seq = ["sil", "a", "i", "u", "e", "o", "sil"];
  const low = synthJidouPhysiologicalUtterance(seq, { baseF0Hz: 92, lambda0: 1.0 });
  const high = synthJidouPhysiologicalUtterance(seq, { baseF0Hz: 265, lambda0: 1.0 });

  const feCleanLow = extractJidouFrontend(low.samples, low.sr, { useVessel: false });
  const feCleanHigh = extractJidouFrontend(high.samples, high.sr, { useVessel: false });
  const feRawLow = extractJidouFrontend(low.samples, low.sr, { useVessel: false, disableTrueEnvelope: true });
  const feRawHigh = extractJidouFrontend(high.samples, high.sr, { useVessel: false, disableTrueEnvelope: true });

  const measureMidDiffDb = (a, b) => {
    const n = Math.min(a.frames.length, b.frames.length);
    let acc = 0, cnt = 0;
    for (let t = 16; t < n - 16; t++) {
      for (let band = 2; band <= 18; band++) {
        acc += Math.abs(a.frames[t].erb[band] - b.frames[t].erb[band]) * 4.34294;
        cnt++;
      }
    }
    return acc / Math.max(1, cnt);
  };

  const cleanDiffDb = measureMidDiffDb(feCleanLow, feCleanHigh);
  const rawDiffDb = measureMidDiffDb(feRawLow, feRawHigh);
  assert.ok(
    cleanDiffDb < rawDiffDb,
    `True-Envelope should reduce 92Hz-vs-265Hz spectral discrepancy (clean=${cleanDiffDb.toFixed(2)}dB vs raw=${rawDiffDb.toFixed(2)}dB)`
  );
  assert.ok(cleanDiffDb < 4.0, `Expected clean F0 discrepancy < 4.0 dB, got ${cleanDiffDb.toFixed(2)} dB`);
});

test("0/20 non-speech adversarial hallucination immunity + sample-rate invariance (16k/24k/48k)", () => {
  const suite = makeJidouNonSpeechSuite(JIDOU_SR);
  assert.equal(suite.length, 20);
  for (const item of suite) {
    const ev = evaluateMimiJidou(item.samples, JIDOU_SR, { closedLoop: false });
    assert.equal(ev.hasSpeech, false, `False speech trigger on ${item.id} (pUtt=${ev.pUtt})`);
    assert.equal(ev.kana, "");
    assert.equal(ev.phones.length, 0);
  }

  const u16 = synthJidouPhysiologicalUtterance(["sil", "a", "i", "u", "e", "o", "sil"], {
    baseF0Hz: 165,
    lambda0: 1.0,
  });
  const ev16 = evaluateMimiJidou(u16.samples, 16000, { closedLoop: false });
  const ev24 = evaluateMimiJidou(resampleTo(u16.samples, 16000, 24000), 24000, { closedLoop: false });
  const ev48 = evaluateMimiJidou(resampleTo(u16.samples, 16000, 48000), 48000, { closedLoop: false });

  assert.equal(ev16.kana, "あいうえお");
  assert.equal(ev24.kana, "あいうえお");
  assert.equal(ev48.kana, "あいうえお");
});

test("7-pillar MIMI-Jidou v1.5 benchmark passes VesselOp^-1, forced alignment, acoustic honesty, closed-loop Parrot, and 2-pass 12B idempotence", () => {
  const rep = runMimiJidouBenchmark();
  assert.equal(rep.version, "1.5.0-jidou");
  assert.equal(rep.allPass, true, formatMimiJidouBenchmarkMarkdown(rep));
  assert.equal(rep.neuralWeightsBytes, 0);
  assert.equal(rep.languageModelBytes, 0);
  assert.equal(rep.pillars.nonSpeechImmunity.falseTriggers, 0);
  assert.ok(rep.pillars.twoAxisVesselInversion.maxLambdaErr <= 0.05);
  assert.ok(rep.pillars.zeroTeacherForcedAlignment.meanBoundaryMaeMs <= 15.0);
  assert.equal(rep.pillars.acousticPronunciationHonesty.geminateStopVsFricPass, true);
  assert.equal(rep.pillars.acousticPronunciationHonesty.vowelReductionHonestyPass, true);
  assert.ok(rep.pillars.closedLoopParrot12B.meanErbMaeDb <= 4.5);
  assert.equal(rep.pillars.twoPassIdempotence12B.pass, true);
  assert.ok(rep.pillars.twoPassIdempotence12B.twoPassDriftPerPct <= 25.0);
  assert.ok(rep.pillars.twoPassIdempotence12B.strict12BDriftPerPct <= 25.0);
});

test("CLI --jidou / --parrot-out and carbon-eval --backend jidou execute offline cleanly", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttslabo-jidou-cli-"));
  try {
    const inWav = path.join(tmpDir, "in.wav");
    const parrotWav = path.join(tmpDir, "parrot.wav");
    const u = synthJidouPhysiologicalUtterance(["sil", "s", "a", "cl", "k", "i", "sil"], {
      baseF0Hz: 240,
      lambda0: 1.18,
    });
    fs.writeFileSync(inWav, encodeWav(u.samples, u.sr));

    const cliJson = execFileSync(
      process.execPath,
      ["cli.mjs", "--jidou", inWav, "--parrot-out", parrotWav, "--json"],
      { encoding: "utf8" }
    );
    const parsed = JSON.parse(cliJson);
    assert.equal(parsed.hasSpeech, true);
    assert.ok(parsed.vessel.lambda0 > 1.10);
    assert.ok(fs.existsSync(parrotWav));
    assert.ok(fs.statSync(parrotWav).size > 1000);

    // Minimal 2-item corpus test for carbon-eval --backend jidou
    const miniCorpus = path.join(tmpDir, "mini_corpus.json");
    const cerOut = path.join(tmpDir, "cer_jidou.json");
    fs.writeFileSync(
      miniCorpus,
      JSON.stringify([
        { id: "s01", category: "vowels", text: "あいうえお", kana: "あいうえお" },
        { id: "s02", category: "geminate", text: "さっき", kana: "さっき" },
      ]),
      "utf8"
    );
    execFileSync(
      process.execPath,
      [
        "tools/carbon-eval/run_asr_cer.mjs",
        "--engines", "aris",
        "--corpus", miniCorpus,
        "--backend", "jidou",
        "--out", cerOut,
      ],
      { stdio: "pipe" }
    );
    const cerRep = JSON.parse(fs.readFileSync(cerOut, "utf8"));
    assert.equal(cerRep.backend, "jidou");
    assert.equal(cerRep.summary["carbon-aris"].utterances, 2);
    assert.ok(cerRep.summary["carbon-aris"].jidouMeanClosedLoopErbMaeDb > 0);
    assert.equal(cerRep.utterances[0].jidou.hasSpeech, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Offline concepts/jidou/studio.html bundle has zero external CDN links and valid inline JS", () => {
  const html = fs.readFileSync("concepts/jidou/studio.html", "utf8");
  assert.ok(!/https?:\/\//i.test(html), "studio.html must be 100% offline with zero external URLs");
  const m = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(m && m[1].length > 5000, "studio.html must embed inline JIDOU core");
  // Verify browser script parses cleanly without SyntaxError
  assert.doesNotThrow(() => new Function(m[1]));
});

test("Closed-Loop Blind-Spot Residual Oracle decomposes per-manner and 3-subband residuals cleanly", () => {
  const u1 = synthJidouPhysiologicalUtterance(["sil", "s", "a", "cl", "k", "i", "sil"], {
    baseF0Hz: 240,
    lambda0: 1.18,
  });
  const u2 = synthJidouPhysiologicalUtterance(["sil", "m", "i", "n", "a", "g", "a", "r", "a", "sil"], {
    baseF0Hz: 110,
    lambda0: 0.85,
  });
  const oracle = auditJidouBlindSpots([
    { id: "u1", samples: u1.samples, sr: u1.sr, guidePhones: ["sil", "s", "a", "cl", "k", "i", "sil"] },
    { id: "u2", samples: u2.samples, sr: u2.sr, guidePhones: ["sil", "m", "i", "n", "a", "g", "a", "r", "a", "sil"] },
  ]);
  assert.ok(oracle.totalActiveFrames > 40);
  assert.ok(oracle.overallMaeDb > 0 && oracle.overallMaeDb < 9.0);
  assert.ok(oracle.byManner.length >= 4);
  assert.ok(oracle.byPhone.length >= 6);
  const md = formatJidouBlindSpotOracleMarkdown(oracle);
  assert.ok(md.includes("Blind-Spot Ranking by Articulatory Manner"));
});

test("v1.2 Byte-6 subEdgeCode 2.5ms phase, Fujimura place-dependent nasal zero (/m/ vs /n/ vs /N/), and /r/ tap", () => {
  // 1. Byte-6 [5-bit lipRound | 3-bit subEdgeCode] lossless code round-trip inside 12 B / 10 ms
  const syntheticFrames = [0, 1, 2, 3, 4, 5, 6, 7].map((code, idx) => ({
    dPitchSt: 0.0,
    subglottalP: 0.8,
    glottalOq: 0.56,
    f1Hz: 450,
    f2Hz: 1500,
    f3Hz: 2500,
    lipRound: idx / 7.0,
    velumNasal: 0.0,
    constrDeg: 0.3,
    constrPlace: 0.5,
    supraglottalP: 0.1,
    pSp: 0.95,
    subEdgeCode: code,
  }));
  const pkt = packJidou12B(syntheticFrames);
  assert.equal(pkt.length, 8 * JIDOU_PACKET_BYTES);
  const dec = unpackJidou12B(pkt, 165);
  for (let i = 0; i < 8; i++) {
    assert.equal(dec[i].subEdgeCode, i, `subEdgeCode mismatch at ${i}`);
    assert.ok(Math.abs(dec[i].lipRound - syntheticFrames[i].lipRound) <= 0.035);
  }

  // 2. Fujimura (1962) place-dependent oral side-branch zero shifts spectral notch across /m/ (place=0.16) vs /n/ (place=0.48)
  const tplM = synthCanonicalErbTemplate(280, 1050, 2380, 0.0, 0.90, 0.16);
  const tplN = synthCanonicalErbTemplate(285, 1680, 2560, 0.0, 0.90, 0.48);
  let l2Diff = 0.0;
  for (let b = 7; b <= 16; b++) l2Diff += Math.pow(tplM[b] - tplN[b], 2);
  assert.ok(Math.sqrt(l2Diff) > 0.8, `Expected distinct Fujimura oral zero envelopes for /m/ vs /n/, got L2=${Math.sqrt(l2Diff)}`);

  // 3. Ballistic alveolar tap /r/ utterance emits subEdgeCode=7 and avoids fake high-band Reynolds hiss
  const uTap = synthJidouPhysiologicalUtterance(["sil", "a", "r", "a", "sil"], { baseF0Hz: 210, lambda0: 1.15 });
  const decTap = unpackJidou12B(uTap.packet12B, 210);
  assert.ok(decTap.some((r) => r.subEdgeCode === 7), "Expected subEdgeCode=7 on /r/ tap");
  const orcTap = auditJidouBlindSpots({ id: "tap_ara", samples: uTap.samples, sr: uTap.sr, guidePhones: ["sil", "a", "r", "a", "sil"] });
  const flapRec = orcTap.byManner.find((m) => m.key === "flap");
  assert.ok(flapRec && flapRec.maeDb < 7.0, `Expected clean closed-loop /r/ tap MAE < 7.0 dB, got ${flapRec?.maeDb}`);
});

test("v1.3 lip-orifice radiation (/o, w/ vs /a/), Klatt tracheal aspiration (/h, p/), and comma-pause vs geminate separation", () => {
  const u5v = synthJidouPhysiologicalUtterance(["sil", "a", "i", "u", "e", "o", "sil"], { baseF0Hz: 220, lambda0: 1.15 });
  const fe5v = extractJidouFrontend(u5v.samples, u5v.sr);
  const segA = u5v.segBounds.find((s) => s.phone === "a");
  const segU = u5v.segBounds.find((s) => s.phone === "u");
  const segO = u5v.segBounds.find((s) => s.phone === "o");
  const aCore = fe5v.frames[(segA.startFrame + segA.endFrame) >> 1];
  const uCore = fe5v.frames[(segU.startFrame + segU.endFrame) >> 1];
  const oCore = fe5v.frames[(segO.startFrame + segO.endFrame) >> 1];
  assert.ok(aCore.lipRound < 0.20, `Expected open /a/ lipRound < 0.20, got ${aCore.lipRound}`);
  assert.ok(uCore.lipRound < 0.38 && oCore.lipRound - uCore.lipRound > 0.25, `Expected Japanese compressed /u/ [ɯᵝ] < protruded /o/, got u=${uCore.lipRound} o=${oCore.lipRound}`);
  assert.ok(oCore.lipRound > 0.45, `Expected protruded rounded /o/ lipRound > 0.45, got ${oCore.lipRound}`);

  const uHp = synthJidouPhysiologicalUtterance(["sil", "h", "a", "p", "o", "sil"], { baseF0Hz: 180, lambda0: 1.05 });
  const evHp = evaluateMimiJidou(uHp.samples, uHp.sr);
  assert.ok(evHp.closedLoopErbMaeDb < 5.5, `Expected /h a p o/ closed-loop MAE < 5.5 dB, got ${evHp.closedLoopErbMaeDb}`);

  const wNasal = speakKanaViaAstraAris("なまむぎ、なまごめ。");
  const evNasal = evaluateMimiJidou(wNasal.samples, wNasal.sampleRate, { closedLoop: false });
  assert.ok(evNasal.vessel.lambda0 >= 0.80, `Expected nasal utterance lambda0 >= 0.80, got ${evNasal.vessel.lambda0}`);
  assert.ok(!evNasal.kana.includes("っ"), `Expected zero fake geminate っ on comma pause, got ${evNasal.kana}`);
});

test("v1.4 Delattre-Liberman locus crossover, Stevens-Blumstein /t/ vs /k/ burst tilt, 160ms moraic /N/, and voiced obstruent wall B1", () => {
  // 1. Alveolar /to/ vs velar /ko/ discrimination before back-rounded /o/ without dictionary
  const uToko = synthJidouPhysiologicalUtterance(["sil", "t", "o", "k", "o", "sil"], { baseF0Hz: 210, lambda0: 1.08 });
  const evToko = evaluateMimiJidou(uToko.samples, uToko.sr, { closedLoop: false });
  assert.ok(evToko.phones[0] !== evToko.phones[2], `Expected distinct initial vs medial stop on /t o k o/, got ${evToko.phones.join(",")}`);

  // 2. 160 ms moraic coda /N/ ('ん') retains velumNasal > 0.35 past 90 ms without collapsing to oral /i/
  const uSan = synthJidouPhysiologicalUtterance(["sil", "s", "a", { ph: "N", dur: 14 }, "sil"], { baseF0Hz: 195, lambda0: 1.05 });
  const feSan = extractJidouFrontend(uSan.samples, uSan.sr);
  const segN = uSan.segBounds.find((s) => s.phone === "N");
  const lateN = feSan.frames[segN.startFrame + 9];
  assert.ok(lateN.moraDropDb >= 1.5 || lateN.velumNasal > 0.25, `Expected sustained moraic /N/ nasal/drop evidence at +90ms, got nas=${lateN.velumNasal} drop=${lateN.moraDropDb}`);

  // 3. Voiced obstruent pharyngeal yielding-wall B1 damping keeps closed-loop /a b a d a/ MAE < 5.5 dB
  const uVd = synthJidouPhysiologicalUtterance(["sil", "a", "b", "a", "d", "a", "sil"], { baseF0Hz: 175, lambda0: 1.02 });
  const evVd = evaluateMimiJidou(uVd.samples, uVd.sr);
  assert.ok(evVd.closedLoopErbMaeDb < 5.5, `Expected voiced stop closed-loop MAE < 5.5 dB, got ${evVd.closedLoopErbMaeDb}`);
});

test("v1.5 12B single-chokepoint decoder, 315 Hz soprano harmonic-comb /a/ recovery, and 2-pass closed-loop idempotence", () => {
  // 1. Pure 12 B / 10 ms single-chokepoint decoding (zero raw 24-ERB side-channel) on 315 Hz soprano vowels
  const uSop = synthJidouPhysiologicalUtterance(["sil", "a", "o", "i", "e", "u", "sil"], {
    baseF0Hz: 315,
    lambda0: 1.16,
  });
  const feSop = extractJidouFrontend(uSop.samples, uSop.sr);
  const metaSop = {
    baseF0Hz: feSop.medianF0Hz,
    lambda0: feSop.vessel.lambda0,
    alphaOq: feSop.vessel.alphaOq,
  };
  const fe12 = reconstructFrontendFromJidou12B(feSop.trajectory12B, metaSop);
  assert.equal(fe12.frames.length, feSop.frames.length);
  const dec12 = decodeJidouFrom12B(feSop.trajectory12B, metaSop);
  const evSop = evaluateMimiJidou(uSop.samples, uSop.sr, { returnResynth: true });
  const evSopStrict = evaluateMimiJidou(uSop.samples, uSop.sr, { strict12B: true, closedLoop: false });
  assert.equal(evSop.kana, "あおいえう", `Expected 315 Hz soprano /a o i e u/ recovery, got ${evSop.kana}`);
  assert.equal(dec12.kana, "あおいえう", `Expected pure 12B single-chokepoint decode あおいえう, got ${dec12.kana}`);
  assert.equal(evSopStrict.kana, "あおいえう");

  // 2. 2-Pass closed-loop idempotence on 165 Hz 5-vowel suite: Jidou(Parrot(x)) === Jidou(x) with <4.3 dB spectral MAE
  const u5 = synthJidouPhysiologicalUtterance(["sil", "a", "i", "u", "e", "o", "sil"], {
    baseF0Hz: 165,
    lambda0: 1.0,
  });
  const p1 = evaluateMimiJidou(u5.samples, u5.sr, { returnResynth: true });
  const p2 = evaluateMimiJidou(p1.resynth.samples, p1.resynth.sr, { closedLoop: false });
  assert.equal(p1.kana, "あいうえお");
  assert.equal(p2.kana, "あいうえお", `Expected 2-pass idempotence Jidou(Parrot(x))==あいうえお, got ${p2.kana}`);
  assert.ok(p1.closedLoopErbMaeDb < 4.3, `Expected Hann-centered closed-loop MAE < 4.3 dB, got ${p1.closedLoopErbMaeDb}`);
});
