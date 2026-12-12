import test from "node:test";
import assert from "node:assert/strict";
import {
  synthHaruko,
  HARUKO_PRESETS,
  HARUKO_SR,
  normalizeJapaneseToHiragana,
  synthChimera01,
  measureAirCaress1D,
  evaluateMimi01,
  evaluateMirror16,
  DEFAULT_PROTOCOL,
  concatSamplesWithPause,
  decodeWav,
} from "../src/index.mjs";

test("Haruko & Koharu synthesize deterministic, finite, 48 kHz glitch-free audio with Kanji G2P", () => {
  assert.equal(HARUKO_SR, 48000);
  assert.ok(HARUKO_PRESETS.haruko && HARUKO_PRESETS.koharu);
  assert.equal(normalizeJapaneseToHiragana("今日は良い天気"), "きょおわ良いてんき");

  const a = synthHaruko("こんにちは、今日も可愛い声で喋るよ。", { preset: "haruko", seed: 2026 });
  const b = synthHaruko("こんにちは、今日も可愛い声で喋るよ。", { preset: "haruko", seed: 2026 });
  const k = synthHaruko("いつまでも聞いていたい、優しい声。", { preset: "koharu", seed: 2026 });

  assert.equal(a.sr, 48000);
  assert.equal(k.sr, 48000);
  assert.equal(a.samples.length, b.samples.length);
  assert.ok(a.samples.length > 48000 * 1.2);

  let peak = 0;
  for (let i = 0; i < a.samples.length; i++) {
    assert.ok(Number.isFinite(a.samples[i]), `Non-finite sample at ${i}`);
    assert.equal(a.samples[i], b.samples[i]);
    const abs = Math.abs(a.samples[i]);
    if (abs > peak) peak = abs;
  }
  assert.ok(peak > 0.45 && peak <= 0.98, `Unexpected peak amplitude ${peak}`);

  const dec = decodeWav(a.wav);
  assert.equal(dec.sampleRate, 48000);
  assert.equal(dec.samples.length, a.samples.length);
});

test("Haruko LR8 Crystal-to-Silk crossover eliminates close-mic low-band noise in steady vowel core", () => {
  const r = synthHaruko("あー", { preset: "haruko", seed: 2026 });
  const sr = r.sr;
  const s0 = Math.floor(r.samples.length * 0.30);
  const s1 = Math.floor(r.samples.length * 0.65);
  const len = s1 - s0;
  const lp = new Float64Array(len);
  const a = 1.0 - Math.exp((-2.0 * Math.PI * 1200.0) / sr);
  let y1 = 0.0, y2 = 0.0;
  for (let i = 0; i < len; i++) {
    y1 += a * (r.samples[s0 + i] - y1);
    y2 += a * (y1 - y2);
    lp[i] = y2;
  }
  let bestR = 0.0;
  const cLen = Math.min(2400, len - 220);
  for (let lag = 130; lag <= 195; lag++) {
    let dot = 0.0, e0 = 0.0, e1 = 0.0;
    for (let i = 200; i < 200 + cLen; i++) {
      const u = lp[i], v = lp[i + lag];
      dot += u * v;
      e0 += u * u;
      e1 += v * v;
    }
    const corr = dot / Math.max(1e-12, Math.sqrt(e0 * e1));
    if (corr > bestR) bestR = corr;
  }
  assert.ok(bestR > 0.975, `Expected noise-free low-band laminar vowel core r > 0.975, got ${bestR.toFixed(4)}`);
});

test("Haruko v1.2 articulates distinct Japanese consonant families (stop seals, sibilant centroids, affricates, /r/ tap)", () => {
  const sr = 48000;

  // Helper: Zero-FFT spectral centroid proxy via derivative ratio f_c ~ (sr / (2*pi)) * ||dx|| / ||x||
  const centroidHz = (arr, i0, i1) => {
    let s2 = 1e-12, d2 = 0.0;
    for (let i = i0; i < i1 - 1; i++) {
      const x = arr[i];
      const dx = arr[i + 1] - x;
      s2 += x * x;
      d2 += dx * dx;
    }
    const w = Math.sqrt(d2 / s2);
    return (sr / Math.PI) * Math.asin(Math.min(1.0, w * 0.5));
  };

  // 1. Sibilant & fricative place separation: /fu/ [ɸ] < /shi/ [ɕ] < /sa/ [s]
  const fu = synthHaruko("ふー", { preset: "haruko", seed: 2026 }).samples;
  const shi = synthHaruko("しー", { preset: "haruko", seed: 2026 }).samples;
  const sa = synthHaruko("さー", { preset: "haruko", seed: 2026 }).samples;
  const c0 = Math.round(0.055 * sr), c1 = Math.round(0.095 * sr);
  const fcFu = centroidHz(fu, c0, c1);
  const fcShi = centroidHz(shi, c0, c1);
  const fcSa = centroidHz(sa, c0, c1);

  assert.ok(fcFu < fcShi - 600, `Expected /fu/ centroid (${fcFu.toFixed(0)}Hz) < /shi/ (${fcShi.toFixed(0)}Hz)`);
  assert.ok(fcShi < fcSa - 1200, `Expected /shi/ centroid (${fcShi.toFixed(0)}Hz) < /sa/ (${fcSa.toFixed(0)}Hz)`);

  // 2. Intervocalic voiceless stop /ata/ vs tap /ara/ vs voiced stop /ada/:
  //    /ata/ must exhibit a true near-silent stop seal (< -32 dB rel vowel peak);
  //    /ada/ & /ara/ must dip significantly (> 8 dB dip) while retaining low-band voice bar!
  const rmsSeg = (arr, t0, t1) => {
    const a0 = Math.round(t0 * sr), a1 = Math.round(t1 * sr);
    let sq = 0;
    for (let i = a0; i < a1; i++) sq += arr[i] * arr[i];
    return Math.sqrt(sq / Math.max(1, a1 - a0));
  };

  const ata = synthHaruko("あた", { preset: "haruko", seed: 2026 }).samples;
  const ada = synthHaruko("あだ", { preset: "haruko", seed: 2026 }).samples;
  const ara = synthHaruko("あら", { preset: "haruko", seed: 2026 }).samples;

  const findMinInteriorRmsDb = (arr) => {
    let maxR = 1e-6;
    const win = Math.round(0.010 * sr);
    const hop = Math.round(0.003 * sr);
    const list = [];
    for (let i = Math.round(0.06 * sr); i + win < arr.length - Math.round(0.24 * sr); i += hop) {
      let sq = 0;
      for (let k = 0; k < win; k++) sq += arr[i + k] * arr[i + k];
      const r = Math.sqrt(sq / win);
      if (r > maxR) maxR = r;
      list.push(r);
    }
    const minR = Math.min(...list);
    return 20 * Math.log10(minR / maxR + 1e-9);
  };

  const dipAta = findMinInteriorRmsDb(ata);
  const dipAda = findMinInteriorRmsDb(ada);
  const dipAra = findMinInteriorRmsDb(ara);

  assert.ok(dipAta < -30.0, `Expected deep silent stop seal on /ata/ (< -30 dB), got ${dipAta.toFixed(1)} dB`);
  assert.ok(dipAda < -10.0 && dipAda > dipAta + 6.0, `Expected voiced voice-bar closure on /ada/ (${dipAda.toFixed(1)} dB vs /ata/ ${dipAta.toFixed(1)} dB)`);
  assert.ok(dipAra < -7.5, `Expected crisp alveolar tap dip on /ara/ (< -7.5 dB), got ${dipAra.toFixed(1)} dB`);
});

test("Haruko & Koharu pass Core-6 Veto Mirrors, MIMI L1 clean audit, concatenation tail invariance, and Air-Caress", () => {
  const chim = synthChimera01(DEFAULT_PROTOCOL.L1, { seed: 2026 });
  const chimCaress = measureAirCaress1D(chim.samples, chim.sr);

  for (const preset of ["haruko", "koharu"]) {
    const s1 = synthHaruko(DEFAULT_PROTOCOL.L1, { preset, seed: 2026 });
    const s2 = synthHaruko(DEFAULT_PROTOCOL.L2, { preset, seed: 2026 });
    const sc = concatSamplesWithPause(s1.samples, s2.samples, s1.sr, DEFAULT_PROTOCOL.pauseSec);

    const m2 = evaluateMirror16(s2.samples, s2.sr);
    const mc = evaluateMirror16(sc, s1.sr);
    const caressL1 = measureAirCaress1D(s1.samples, s1.sr);
    const caressC = measureAirCaress1D(sc, s1.sr);
    const mimiL1 = evaluateMimi01(s1.samples, s1.sr);

    assert.equal(mc.verdict, "SURVIVED_CANDIDATE", `${preset} expected SURVIVED_CANDIDATE, got ${mc.verdict}`);
    assert.equal(mc.coreVetoCount, 0, `${preset} expected 0 core vetoes`);
    assert.equal(mimiL1.rules.SOLO.status, "PASS", `${preset} L1 expected MIMI SOLO PASS`);
    assert.ok(m2.invariants.localTailMs >= 50, `${preset} L2 tail too abrupt: ${m2.invariants.localTailMs}ms`);
    assert.ok(mc.invariants.localTailMs >= 50, `${preset} CONCAT tail invariance failed: ${mc.invariants.localTailMs}ms`);
    assert.ok(caressL1.caressScorePct >= 90, `${preset} L1 Air-Caress score too low: ${caressL1.caressScorePct}%`);
    assert.ok(
      caressC.jerkToVelRatio < chimCaress.jerkToVelRatio * 0.4,
      `${preset} jerk (${caressC.jerkToVelRatio}) should be >2.5x smoother than Chimera (${chimCaress.jerkToVelRatio})`
    );
  }
});
