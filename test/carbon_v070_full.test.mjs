import test from "node:test";
import assert from "node:assert/strict";
import {
  synthAris22Pole2ZeroDecoder,
  measureHarukoVowelSobriety,
  measureHarukoSobrietyAndGap,
  compileKanaToPhaseKoe,
  speakKanaViaAstraAris,
  formantsTo44CellAreas,
  speakKanaViaVocalTrax44,
  applyDiffVoxMcAdamsFx,
  decodeWavToMono24k,
  extractVoiceProfileGfmIaif,
  speakKanaWithClonedProfile,
  encodeWav16Bit,
} from "../src/index.mjs";

test("Haruko Dual Falsifier: separates crisp sober vowels from boomy pharyngeal mud and breath-polluted valleys", () => {
  const sr = 24000, f0 = 250.0;
  const crispPcm = synthAris22Pole2ZeroDecoder(
    Array.from({ length: 36 }, () => ({
      f0, voiced: 1.0, rd: 0.86, f1: 740, f2: 1340, f3: 2900, noiseGain: 0.002, nasalGate: 0.0,
    })),
    { sr }
  );
  assert.equal(measureHarukoSobrietyAndGap(crispPcm, sr, f0, { centerSec: 0.18 }).verdict, "PASS_SOBER_CLEAN");

  const N = Math.round(sr * 0.36), boomyPcm = new Float64Array(N);
  for (let n = 0; n < N; n++) {
    const t = n / sr;
    boomyPcm[n] = 0.95 * Math.sin(2.0 * Math.PI * 250.0 * t) + 0.04 * Math.sin(2.0 * Math.PI * 1250.0 * t);
  }
  assert.equal(measureHarukoVowelSobriety(boomyPcm, sr, { f0Hz: 250.0 }).status, "BOOMY_PHARYNGEAL_MUD");

  const breathLeakPcm = synthAris22Pole2ZeroDecoder(
    Array.from({ length: 36 }, () => ({
      f0, voiced: 1.0, rd: 1.65, f1: 740, f2: 1340, f3: 2900, noiseGain: 1.8, nasalGate: 0.0,
    })),
    { sr }
  );
  const leak = measureHarukoSobrietyAndGap(breathLeakPcm, sr, f0, { centerSec: 0.18 });
  assert.equal(leak.verdict, "FAIL_GAP_BREATH_LEAK");
  assert.equal(leak.sobriety.status, "SOBER_CRISP"); // pure breath leak, not a slur
});

test("Breath-leak detector is monotone in aspiration level: valleys fill in as noiseGain grows, clean voices keep deep valleys", () => {
  // noiseGain is the white aspiration amplitude at the glottal source, before the 22-pole tract. A coherent 8-cycle
  // harmonic line carries ~24 dB of processing gain over a noise bin, so noiseGain 0.22 still leaves valleys ~40 dB
  // below the harmonics (deeper than any human voice) and MUST pass; ~1.8 crosses the -18 / -14 dB gates.
  const sr = 24000, f0 = 250.0;
  const verdictAt = (noiseGain) => {
    const pcm = synthAris22Pole2ZeroDecoder(
      Array.from({ length: 36 }, () => ({ f0, voiced: 1.0, rd: 1.65, f1: 740, f2: 1340, f3: 2900, noiseGain, nasalGate: 0.0 })),
      { sr }
    );
    return measureHarukoSobrietyAndGap(pcm, sr, f0, { centerSec: 0.18 });
  };
  const levels = [0.002, 0.22, 0.6, 1.8];
  const gaps = levels.map((g) => verdictAt(g).gap.mid_2k_4k.gapMinusHarmonicDb);
  for (let i = 1; i < gaps.length; i++) assert.ok(gaps[i] > gaps[i - 1], "valley depth must shrink monotonically with aspiration");
  assert.equal(verdictAt(0.002).verdict, "PASS_SOBER_CLEAN");
  assert.equal(verdictAt(0.22).verdict, "PASS_SOBER_CLEAN");
  assert.equal(verdictAt(1.8).verdict, "FAIL_GAP_BREATH_LEAK");
});

test("Sobriety meter: sober ARIS vowels (incl. close vowels) pass, real F0 wobble and low-mid boom still fail", () => {
  const sr = 24000, f0 = 250.0;
  const frames = (over = {}) => Array.from({ length: 36 }, () => ({
    f0, voiced: 1.0, rd: 0.9, f1: 760, f2: 1340, f3: 2920, noiseGain: 0.0025, nasalGate: 0.0, ...over,
  }));
  // Steady sober vowels incl. close vowels (/i/, /u/ put F1 at 310-350 Hz, inside the 150-450 Hz boom window)
  for (const [f1, f2, f3] of [[760, 1340, 2920], [490, 960, 2820], [310, 2560, 3320], [350, 1420, 2760]]) {
    const pcm = synthAris22Pole2ZeroDecoder(frames({ f1, f2, f3 }), { sr });
    const m = measureHarukoSobrietyAndGap(pcm, sr, f0, { centerSec: 0.18, referenceVowel: { f0, rd: 0.9, f1, f2, f3 } });
    assert.equal(m.sobriety.status, "SOBER_CRISP", "F1=" + f1 + ": " + JSON.stringify(m.sobriety));
    assert.ok(m.sobriety.cycleJitterPct < 0.5, "steady synthesis has ~0 jitter, got " + m.sobriety.cycleJitterPct);
    assert.ok(Math.abs(m.sobriety.boomMinusCoreDb) < 1.0, "boom excess over the sober reference of the same vowel is ~0 dB: " + m.sobriety.boomMinusCoreDb);
  }
  // Genuine cycle-to-cycle F0 wobble (+-12 % random per 5 ms frame) must be flagged
  let seed = 12345;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296) * 2 - 1;
  const wobblePcm = synthAris22Pole2ZeroDecoder(
    Array.from({ length: 180 }, () => ({ f0: f0 * (1 + 0.12 * rnd()), voiced: 1.0, rd: 0.9, f1: 760, f2: 1340, f3: 2920, noiseGain: 0.0025, nasalGate: 0.0 })),
    { sr, hop: 120 }
  );
  const wob = measureHarukoSobrietyAndGap(wobblePcm, sr, f0, { centerSec: 0.45, referenceVowel: { f0, rd: 0.9, f1: 760, f2: 1340, f3: 2920 } });
  assert.equal(wob.sobriety.status, "SLURRED_DRUNK_WOBBLE", JSON.stringify(wob.sobriety));
  assert.equal(wob.verdict, "FAIL_DRUNK_SLUR");
  // Genuine pharyngeal boom: /a/ plus resonant low-mid mass (F0 region +20 dB, 380 Hz +10 dB) must be flagged
  const clean = synthAris22Pole2ZeroDecoder(frames(), { sr });
  const peaking = (x, fc, gainDb, Q) => {
    const A = Math.pow(10, gainDb / 40), w = (2 * Math.PI * fc) / sr, al = Math.sin(w) / (2 * Q);
    const b0 = 1 + al * A, b1 = -2 * Math.cos(w), b2 = 1 - al * A, a0 = 1 + al / A, a1 = b1, a2 = 1 - al / A;
    const y = new Float64Array(x.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const v = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
      x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
    }
    return y;
  };
  const boomy = peaking(peaking(clean, f0, 20, 1.5), 380, 10, 2.0);
  const bm = measureHarukoSobrietyAndGap(boomy, sr, f0, { centerSec: 0.18, referenceVowel: { f0, rd: 0.9, f1: 760, f2: 1340, f3: 2920 } });
  assert.equal(bm.sobriety.status, "BOOMY_PHARYNGEAL_MUD", JSON.stringify(bm.sobriety));
  assert.equal(bm.verdict, "FAIL_DRUNK_SLUR");
});

test("Astra Phase .koe -> ARIS 22-Pole/2-Zero Japanese TTS & 44-Section VocalTrax + DiffVox FX", () => {
  const gestures = compileKanaToPhaseKoe("さんぽ、あんない、りんご。");
  const nasals = gestures.filter((g) => g.kind === "NASAL_MORA");
  assert.equal(nasals.length, 3);
  assert.equal(nasals[0].nz1, 880);
  assert.equal(nasals[1].nz1, 1060);
  assert.equal(nasals[2].nz1, 1240);

  const res = speakKanaViaAstraAris("こんにちは、はるこです。んー、まっすぐなこえ！");
  assert.equal(res.audit.verdict, "PASS_SOBER_CLEAN");

  const areasA = formantsTo44CellAreas(760, 1340, 2920, 0.0, 44);
  const areasI = formantsTo44CellAreas(310, 2560, 3320, 0.0, 44);
  assert.ok(areasA[43] > areasI[43]);

  const vtRes = speakKanaViaVocalTrax44("あかるいこえ。", { biphonicMix: 0.0 });
  const fxOut = applyDiffVoxMcAdamsFx(vtRes.samples, vtRes.sr, { brightness: 0.45, spaciousness: 0.35 });
  assert.ok(fxOut.every((x) => Number.isFinite(x) && Math.abs(x) <= 1.0));
});

test("GFM-IAIF (3rd-order Glottis + 28th-order Tract) + Wakita 44-Cell Voice Cloner extracts F0/Rd/Tract from WAV", () => {
  const sr = 24000;
  // Synthesize a distinct baritone reference voice (F0 = 148 Hz, tense Rd = 0.65) and encode to 16-bit WAV
  const refPcm = synthAris22Pole2ZeroDecoder(
    Array.from({ length: 50 }, () => ({
      f0: 148.0, voiced: 1.0, rd: 0.65, f1: 660, f2: 1180, f3: 2480, noiseGain: 0.002, nasalGate: 0.0,
    })),
    { sr }
  );
  const wavBytes = encodeWav16Bit(refPcm, sr);
  const decoded = decodeWavToMono24k(wavBytes, 24000);
  assert.equal(decoded.samples.length, refPcm.length);

  const profile = extractVoiceProfileGfmIaif(decoded.samples, decoded.sr);
  assert.ok(Math.abs(profile.f0Hz - 148.0) < 8.0, `Expected F0 near 148 Hz, got ${profile.f0Hz}`);
  assert.equal(profile.areas44.length, 44);
  assert.equal(profile.glottalLp3.length, 4);

  const cloned = speakKanaWithClonedProfile("こんにちは、ひょういテストです。", profile, { engine: "aris" });
  assert.ok(cloned.samples.length > 20000);
});

test("Synthesizer-independent breath-leak falsifier: analytic harmonic comb + controlled white noise", () => {
  const sr = 24000, f0 = 250.0;
  const N = Math.round(sr * 0.36);
  const evalNoise = (noiseAmp) => {
    const pcm = new Float64Array(N);
    let seed = 0x13579bdf;
    const nextNoise = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed / 4294967296.0) * 2.0 - 1.0;
    };
    for (let n = 0; n < N; n++) {
      const t = n / sr;
      let v = 0.0;
      for (let k = 1; k <= 24; k++) {
        const freq = k * f0;
        const w = 1.0 / (1.0 + Math.pow((freq - 740.0) / 180.0, 2));
        v += w * Math.sin(2.0 * Math.PI * freq * t);
      }
      pcm[n] = 0.2 * v + noiseAmp * nextNoise();
    }
    return measureHarukoSobrietyAndGap(pcm, sr, f0, { centerSec: 0.18 });
  };

  const levels = [0.0, 0.0002, 0.0015, 0.015];
  const results = levels.map(evalNoise);
  const midGaps = results.map((r) => r.gap.mid_2k_4k.gapMinusHarmonicDb);
  for (let i = 1; i < midGaps.length; i++) {
    assert.ok(midGaps[i] > midGaps[i - 1], `mid gap must rise monotonically: ${midGaps.join(", ")}`);
  }
  assert.equal(results[0].verdict, "PASS_SOBER_CLEAN");
  assert.equal(results[3].verdict, "FAIL_GAP_BREATH_LEAK");
  assert.equal(results[3].sobriety.status, "SOBER_CRISP");
});

