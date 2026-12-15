import test from "node:test";
import assert from "node:assert/strict";

import {
  LEX_OPEN,
  LEX_CLOSE,
  annotateLexicalWords,
  splitCodeIdentifier,
  englishCodeToPhoneticMorae,
  CONSONANT_PROFILES,
  tokenizeJapaneseKana,
  compileKanaToPhaseKoe,
  speakKanaViaAstraAris,
  HAYAKUCHI_BENCH_CORPUS,
  decodeWaveformPhoneticTokens,
  evaluateHayakuchiAsrSample,
  runHayakuchiAsrBenchmark,
} from "../src/carbon_v070_index.mjs";

test("Lexical markers ⟪単語⟫ wrap dictionary content words while protecting particles and constant tempo", () => {
  const marked = annotateLexicalWords("隣の客は切符は get_user_id と小さな事から計算しとんねん！");
  assert.ok(marked.includes(`${LEX_OPEN}となりのきゃく${LEX_CLOSE}わ${LEX_OPEN}きっぷ${LEX_CLOSE}わ`), `marked=${marked}`);
  assert.ok(marked.includes(`${LEX_OPEN}get_user_id${LEX_CLOSE}`), `marked=${marked}`);
  assert.ok(marked.includes(`と${LEX_OPEN}ちいさな${LEX_CLOSE}${LEX_OPEN}こと${LEX_CLOSE}から${LEX_OPEN}けいさん${LEX_CLOSE}しとんねん`), `marked=${marked}`);

  // Word-internal は inside kanji compound 発表 must NOT turn into わ
  const happyou = annotateLexicalWords("切符と発表と出席");
  assert.ok(happyou.includes(`${LEX_OPEN}はっぴょう${LEX_CLOSE}`), `happyou=${happyou}`);

  // At 1.85x Ultra-Hayakuchi, ⟪単語⟫ vowels receive reallocated duration & gain relief from compressed clitics with zero tempo inflation
  const sample = evaluateHayakuchiAsrSample(
    "ちょっと待って、さっきから小さな事からこつこつと計算しとんねん！",
    { cast: "pc", tempo: 1.85, antiPattern: "CARBON_CLEAN" }
  );
  assert.ok(sample.tempoFidelityRatio >= 1.0, `Expected zero tempo inflation, got ${sample.tempoFidelityRatio}`);
  assert.ok(
    sample.lexicalVowelMeanMs > sample.glueVowelMeanMs + 6.0,
    `Expected lexical vowels (${sample.lexicalVowelMeanMs}ms) > glue vowels (${sample.glueVowelMeanMs}ms)`
  );
  assert.ok(sample.wordVsGlueGainDb >= 0.75, `Expected figure-ground gain relief >= 0.75 dB, got ${sample.wordVsGlueGainDb}`);
});

test("Function-name & code-identifier English G2P splits snake/camel/acronyms/digits with compact CODA releases", () => {
  assert.deepEqual(splitCodeIdentifier("get_user_id"), ["get", "user", "id"]);
  assert.deepEqual(splitCodeIdentifier("encodeWav16Bit"), ["encode", "Wav", "16", "Bit"]);
  assert.deepEqual(splitCodeIdentifier("parseJSON"), ["parse", "JSON"]);
  assert.deepEqual(splitCodeIdentifier("fetchHTTP2Data"), ["fetch", "HTTP", "2", "Data"]);

  // English /l/ vs retroflex /ɹ/ (`en_r`) F3 distinction
  assert.ok(
    CONSONANT_PROFILES.l.f3Locus - CONSONANT_PROFILES.en_r.f3Locus >= 1000,
    "English /l/ and retroflex /ɹ/ must be separated by >= 1000 Hz in F3"
  );

  const morae = englishCodeToPhoneticMorae("encodeWav16Bit", true);
  assert.ok(morae.some((m) => m.kind === "CODA"), "Closed English syllables should emit epenthesis-free CODA morae");
  assert.ok(morae.every((m) => m.inLexicalWord), "Identifier morae must carry inLexicalWord=true");

  const macCode = speakKanaViaAstraAris("MacとPCが get_user_id と fetchData を超早口で呼ぶ！", {
    cast: "mac",
    tempo: 1.80,
  });
  const codaKnots = macCode.knots.filter((k) => k.isCoda);
  assert.ok(codaKnots.length >= 2, "Expected compact CODA consonant knots in mixed code utterance");
  for (const ck of codaKnots) {
    assert.ok(ck.tEnd - ck.tStart <= 0.032, `CODA knot should stay compact (<=32ms), got ${ck.tEnd - ck.tStart}`);
  }
  assert.equal(macCode.audit.verdict, "PASS_SOBER_CLEAN");
});

test("Complete 6-class consonant physics: velar pinch, affricate stop onset, place fricBw, sokuon gate & comma separation", () => {
  // 1. Stevens/Blumstein /k/ velar pinch: き (front) > か (open) > こ (back)
  const ki = compileKanaToPhaseKoe("き", { cast: "mac" }).find((g) => g.kind === "CONSONANT_PHASE");
  const ka = compileKanaToPhaseKoe("か", { cast: "mac" }).find((g) => g.kind === "CONSONANT_PHASE");
  const ko = compileKanaToPhaseKoe("こ", { cast: "mac" }).find((g) => g.kind === "CONSONANT_PHASE");
  assert.ok(ki.f2 > ka.f2 && ka.f2 > ko.f2, `Expected velar pinch F2(ki=${ki.f2}) > F2(ka=${ka.f2}) > F2(ko=${ko.f2})`);
  assert.ok(ki.fricHz > ka.fricHz && ka.fricHz > ko.fricHz, "Expected velar burst center to track front/open/back vowel");

  // 2. Place-specific frication bandwidth: sharp alveolar /s/ < postalveolar /sh/ < diffuse /h, f/
  assert.ok(
    CONSONANT_PROFILES.s.fricBw < CONSONANT_PROFILES.sh.fricBw &&
      CONSONANT_PROFILES.sh.fricBw < CONSONANT_PROFILES.f.fricBw
  );

  // 3. Affricate /ts/ silent stop onset vs fricative /s/ immediate turbulence onset at 1.85x
  const tsuRes = speakKanaViaAstraAris("つ", { cast: "mac", tempo: 1.85 });
  const suRes = speakKanaViaAstraAris("す", { cast: "mac", tempo: 1.85 });
  assert.equal(tsuRes.frames[0].fricGain, 0.0, "Affricate /ts/ must start with a silent stop closure frame");
  assert.ok(suRes.frames[0].fricGain > 0.0, "Fricative /s/ must begin frication immediately without stop hold");

  // 4. Comma pause floor (>= 68 ms) stays cleanly separated from 35-42 ms geminate `っ` at 1.85x
  const fast = speakKanaViaAstraAris("さっき、切符、発表！", { cast: "pc", tempo: 1.85 });
  const closures = fast.knots.filter((k) => k.kind === "CLOSURE").map((k) => k.tEnd - k.tStart);
  const commas = fast.knots.filter((k) => k.kind === "PAUSE" && k.kana === "、").map((k) => k.tEnd - k.tStart);
  assert.ok(closures.length >= 2 && commas.length >= 2);
  const maxQ = Math.max(...closures);
  const minComma = Math.min(...commas);
  assert.ok(
    minComma >= maxQ * 1.55 && minComma >= 0.066,
    `Comma pause (${(minComma * 1000).toFixed(1)}ms) must stay >= 1.55x geminate っ (${(maxQ * 1000).toFixed(1)}ms)`
  );
});

test("Blind waveform-only ASR decoder & Ultra-Hayakuchi (1.32x..2.00x) coexistence benchmark", () => {
  // Verify 100% blind cardinal 5-vowel recovery directly from synthesized PCM
  for (const [kana, expectedV] of [["あ", "a"], ["い", "i"], ["う", "u"], ["え", "e"], ["お", "o"]]) {
    const r = speakKanaViaAstraAris(kana, { cast: "mac", tempo: 1.0 });
    const dec = decodeWaveformPhoneticTokens(r.samples, r.sr);
    assert.equal(dec.tokens[0], expectedV, `Blind LPC decoder should recover /${expectedV}/ from "${kana}", got ${dec.tokens}`);
  }

  const report = runHayakuchiAsrBenchmark({
    tempos: [1.32, 1.60, 1.85, 2.00],
    corpus: HAYAKUCHI_BENCH_CORPUS,
  });

  for (const s of report.tempoSummaries) {
    assert.ok(s.meanTempoFidelity >= 1.0, `Tempo ${s.tempo}x slowed down: ${s.meanTempoFidelity}`);
    assert.ok(s.meanCvVowelSharePct >= 60.0, `Tempo ${s.tempo}x vowel core share too small: ${s.meanCvVowelSharePct}%`);
    assert.ok(s.meanF2ReachPct >= 98.0, `Tempo ${s.tempo}x F2 reach undershot: ${s.meanF2ReachPct}%`);
    assert.ok(s.meanSokuonValleyDb >= 38.0, `Tempo ${s.tempo}x sokuon valley too shallow: ${s.meanSokuonValleyDb} dB`);
    assert.ok(s.meanPhoneticAccPct >= 70.0, `Tempo ${s.tempo}x blind ASR accuracy too low: ${s.meanPhoneticAccPct}%`);
    for (const row of s.rows) {
      assert.equal(row.auditVerdict, "PASS_SOBER_CLEAN", `${s.tempo}x ${row.text} failed sobriety audit`);
      assert.equal(row.mimiStatus, "PASS", `${s.tempo}x ${row.text} failed interior MIMI click audit`);
    }
  }

  // 8+1 Anti-Pattern Falsifier Matrix: CARBON_CLEAN passes all 9 gates; every NG1..NG8 fails its causal gate!
  const byId = Object.fromEntries(report.antiPatternProbes.map((p) => [p.meta.id, p.result]));
  assert.equal(byId.CARBON_CLEAN.allGatesPass, true, "CARBON_CLEAN must pass all 9 gates");
  assert.equal(byId.AP1_UNBUDGETED_FLOOR_INFLATION.gates.tempoGate, false);
  assert.equal(byId.AP2_SLOW_CONSONANT_RATIO_STARVATION.gates.vowelCoreGate, false);
  assert.equal(byId.AP2_SLOW_CONSONANT_RATIO_STARVATION.gates.blindAsrGate, false);
  assert.equal(byId.AP3A_LOW_PITCH_DOUBLE_TRACT_NOTCH.gates.mudClarityGate, false);
  assert.equal(byId.AP3A_LOW_PITCH_DOUBLE_TRACT_NOTCH.gates.blindAsrGate, false);
  assert.equal(byId.AP3B_HIGH_PITCH_BOUNCE_OVERSPREAD.gates.lexReliefGate, false);
  assert.equal(byId.AP3B_HIGH_PITCH_BOUNCE_OVERSPREAD.allGatesPass, false);
  assert.ok(
    byId.AP3B_HIGH_PITCH_BOUNCE_OVERSPREAD.phoneticAccPct < byId.CARBON_CLEAN.phoneticAccPct,
    "AP3B high-pitch double-shift + per-vowel bounce must degrade blind ASR accuracy below CARBON_CLEAN"
  );
  assert.equal(byId.AP4_FIXED_MS_SMOOTHING_UNDERSHOOT.gates.f2ReachGate, false);
  assert.equal(byId.AP4_FIXED_MS_SMOOTHING_UNDERSHOOT.gates.soberCleanGate, false);
  assert.equal(byId.AP5_DEADZONE_155X_THRESHOLD.gates.soberCleanGate, false);
  assert.equal(byId.AP5_DEADZONE_155X_THRESHOLD.gates.mimiGate, false);
  assert.equal(byId.AP6_SOKUON_RINGING_AND_REVERB_SMEAR.gates.sokuonGate, false);
  assert.equal(byId.AP7_FRICATION_SPRAY_AND_DEVOICING_CASCADE.gates.soberCleanGate, false);
  assert.equal(byId.AP7_FRICATION_SPRAY_AND_DEVOICING_CASCADE.allGatesPass, false);
  assert.ok(
    byId.AP7_FRICATION_SPRAY_AND_DEVOICING_CASCADE.phoneticAccPct < byId.CARBON_CLEAN.phoneticAccPct,
    "AP7 high-vowel devoicing + frication spray must degrade blind ASR accuracy below CARBON_CLEAN"
  );
  assert.equal(byId.AP8_FLAT_LEXICAL_GLUE_PARITY.gates.lexReliefGate, false);
});
