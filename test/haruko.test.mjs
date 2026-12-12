import test from "node:test";
import assert from "node:assert/strict";
import {
  synthHaruko,
  HARUKO_PRESETS,
  HARUKO_SR,
  normalizeJapaneseToHiragana,
  synthChimera01,
  measureAirCaress1D,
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
  assert.ok(peak > 0.45 && peak <= 0.95, `Unexpected peak amplitude ${peak}`);

  const dec = decodeWav(a.wav);
  assert.equal(dec.sampleRate, 48000);
  assert.equal(dec.samples.length, a.samples.length);
});

test("Haruko LR8 Crystal-to-Silk crossover eliminates close-mic low-band noise in steady vowel core", () => {
  const r = synthHaruko("あー", { preset: "haruko", seed: 2026 });
  // Low-pass filter (< 1200 Hz) the interior steady vowel core and verify near-pure laminar periodicity (r > 0.97)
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
  // Search fundamental period lag around 300 Hz (lag 130..190 samples @ 48 kHz)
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

test("Haruko & Koharu pass Core-6 Veto Mirrors, concatenation tail invariance, and Air-Caress 1D smoothness", () => {
  const chim = synthChimera01(DEFAULT_PROTOCOL.L1, { seed: 2026 });
  const chimCaress = measureAirCaress1D(chim.samples, chim.sr);

  for (const preset of ["haruko", "koharu"]) {
    const s1 = synthHaruko(DEFAULT_PROTOCOL.L1, { preset, seed: 2026 });
    const s2 = synthHaruko(DEFAULT_PROTOCOL.L2, { preset, seed: 2026 });
    const sc = concatSamplesWithPause(s1.samples, s2.samples, s1.sr, DEFAULT_PROTOCOL.pauseSec);

    const m2 = evaluateMirror16(s2.samples, s2.sr);
    const mc = evaluateMirror16(sc, s1.sr);
    const caress = measureAirCaress1D(sc, s1.sr);

    assert.equal(mc.verdict, "SURVIVED_CANDIDATE", `${preset} expected SURVIVED_CANDIDATE, got ${mc.verdict}`);
    assert.equal(mc.coreVetoCount, 0, `${preset} expected 0 core vetoes`);
    assert.ok(m2.invariants.localTailMs >= 50, `${preset} L2 tail too abrupt: ${m2.invariants.localTailMs}ms`);
    assert.ok(mc.invariants.localTailMs >= 50, `${preset} CONCAT tail invariance failed: ${mc.invariants.localTailMs}ms`);
    assert.ok(caress.caressScorePct >= 70, `${preset} Air-Caress score too low: ${caress.caressScorePct}%`);
    assert.ok(
      caress.jerkToVelRatio < chimCaress.jerkToVelRatio * 0.4,
      `${preset} jerk (${caress.jerkToVelRatio}) should be >2.5x smoother than Chimera (${chimCaress.jerkToVelRatio})`
    );
  }
});
