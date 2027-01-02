import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { encodeFs01, parseFs01Bytes, buildFs01Bytes, FS01_SR, FS01_HOP } from "../neon/fs01/fs01_codec.mjs";
import {
  REAL_DSP_SR,
  REAL_DSP_AKINA_PRESETS,
  decodeFs01Sparkless,
  renderRealDspFs01,
  synthRealDspAkina,
} from "../neon/real_dsp/akina_real_dsp.mjs";
import { measureAirCaress1D } from "../src/air_caress.mjs";
import { measurePredictabilityProfile } from "../concepts/noise/anti_artifact.mjs";
import { evaluateMimi01 } from "../src/mimi_audit.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASTRA_PINNED_FS01_CODEC_SHA256 =
  "90e065ed332eee23655265ba74d3e135f5cc7e153833de1e6dace591d559a0a5";

test("neon/fs01/fs01_codec.mjs SHA256 remains bit-identical to Astra 124bfba0 pin", () => {
  const codecPath = path.resolve(__dirname, "../neon/fs01/fs01_codec.mjs");
  const digest = crypto.createHash("sha256").update(fs.readFileSync(codecPath)).digest("hex");
  assert.equal(
    digest,
    ASTRA_PINNED_FS01_CODEC_SHA256,
    "fs01_codec.mjs must stay untouched to preserve Astra timing.py SHA256 pin",
  );
});

test("decodeFs01Sparkless preserves two-tone fidelity and deterministic replay on standard FS01 bytes", () => {
  const N = 4800;
  const x = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / FS01_SR;
    x[i] = 0.4 * Math.sin(2 * Math.PI * 192 * t) + 0.2 * Math.cos(2 * Math.PI * 937 * t);
  }
  const score = encodeFs01(x, { perceptualWeight: true });
  const y1 = decodeFs01Sparkless(score, { residualScale: 0.85, glottalDepth: 0.50 });
  const y2 = decodeFs01Sparkless(score, { residualScale: 0.85, glottalDepth: 0.50 });
  assert.equal(y1.length, N);
  let sxy = 0, sx2 = 0, sy2 = 0;
  for (let i = 0; i < N; i++) {
    assert.equal(y1[i], y2[i]);
    assert.ok(Number.isFinite(y1[i]));
    sxy += x[i] * y1[i];
    sx2 += x[i] * x[i];
    sy2 += y1[i] * y1[i];
  }
  const corr = sxy / Math.sqrt(sx2 * sy2);
  assert.ok(corr > 0.98, `Expected sparkless decode corr > 0.98, got ${corr.toFixed(4)}`);
});

test("V29 Real DSP presets pass MIMI-0.1, zero-click, ERLE waterfall, and standalone FS01 replay", () => {
  const text = "きょうもいちにち、おつかれさま。もうちょっとだけ、ここにいて。";

  for (const presetId of Object.keys(REAL_DSP_AKINA_PRESETS)) {
    const res = synthRealDspAkina(text, { preset: presetId });
    assert.equal(res.sr, REAL_DSP_SR);
    assert.ok(res.fs01 instanceof Uint8Array);
    const parsed = parseFs01Bytes(res.fs01);
    assert.equal(res.samples.length, parsed.sampleCount);

    // Deterministic replay from standalone 52 B/hop FS01 bytes when useFs01 is true
    if (REAL_DSP_AKINA_PRESETS[presetId].useFs01) {
      const replay = renderRealDspFs01(res.fs01, presetId);
      assert.equal(replay.samples.length, res.samples.length);
      for (let i = 0; i < replay.samples.length; i += 64) {
        assert.equal(replay.samples[i], res.samples[i]);
      }
    }

    let maxAbs = 0;
    let maxDiff = 0;
    for (let i = 0; i < res.samples.length; i++) {
      const v = res.samples[i];
      assert.ok(Number.isFinite(v), `${presetId} produced non-finite sample`);
      const a = Math.abs(v);
      if (a > maxAbs) maxAbs = a;
      if (i > 0) {
        const d = Math.abs(v - res.samples[i - 1]);
        if (d > maxDiff) maxDiff = d;
      }
    }
    assert.ok(maxAbs > 0.1 && maxAbs <= 0.90, `${presetId} peak out of range: ${maxAbs}`);
    assert.ok(maxDiff < 0.18, `${presetId} click detected: maxDiff=${maxDiff}`);

    const caress = measureAirCaress1D(res.samples, res.sr);
    assert.equal(caress.electricClickFlag, false, `${presetId} electricClickFlag must be false`);
    assert.ok(caress.caressScorePct >= 65, `${presetId} AirCaress too low: ${caress.caressScorePct}`);

    const erle = measurePredictabilityProfile(res.samples, res.sr);
    assert.ok(erle.lowDb >= 13.0, `${presetId} expected erleLow >= 13.0 dB, got ${erle.lowDb.toFixed(1)}`);
    assert.ok(
      erle.lowDb - erle.airDb >= 8.5,
      `${presetId} expected Low->Air ERLE drop >= 8.5 dB, got ${(erle.lowDb - erle.airDb).toFixed(1)}`,
    );

    const mimi = evaluateMimi01(res.samples, res.sr);
    assert.equal(
      mimi.rules.SOLO.status,
      "PASS",
      `${presetId} failed MIMI-0.1 SOLO: ${JSON.stringify(mimi.rules.SOLO)}`,
    );
  }
});

test("V29 Real DSP anti-Goodhart stress test: difficult, unseen, sibilant, and plosive phrases stay click-free and MIMI-PASS", () => {
  const stressTexts = [
    "それでね、すこしだけ、よるのかぜをかんじたの。",
    "あしたのあさは、あたたかいコーヒーをいれようね。",
    "さしすせそ、たちつてと、ぱぴぷぺぽ、ありがとう。",
  ];

  for (const text of stressTexts) {
    const res = synthRealDspAkina(text, { preset: "v29_real_dsp_fs01" });
    let maxDiff = 0;
    for (let i = 1; i < res.samples.length; i++) {
      const d = Math.abs(res.samples[i] - res.samples[i - 1]);
      if (d > maxDiff) maxDiff = d;
    }
    assert.ok(maxDiff < 0.18, `Stress click on "${text}": maxDiff=${maxDiff}`);
    const caress = measureAirCaress1D(res.samples, res.sr);
    assert.equal(caress.electricClickFlag, false, `Stress electricClickFlag on "${text}"`);
    const mimi = evaluateMimi01(res.samples, res.sr);
    assert.equal(
      mimi.rules.SOLO.status,
      "PASS",
      `Stress MIMI fail on "${text}": ${JSON.stringify(mimi.rules.SOLO)}`,
    );
  }
});

test("Sparkless v2 handles >380 Hz high pitch, H2>H1 pressed voices, voiced fricatives, plosive pre-echo, and strict causality", () => {
  const TWO_PI = 2 * Math.PI;
  const HOP_SEC = 0.01;

  // Helper: measure high-band (>3.5 kHz) envelope modulation amplitude at target frequency fHz
  function highEnvModAt(pcm, fHz) {
    // Simple 2-stage high-pass difference (removes <3 kHz tones cleanly)
    const n = pcm.length;
    const env = new Float64Array(n);
    for (let i = 2; i < n; i++) {
      const hp = pcm[i] - 2 * pcm[i - 1] + pcm[i - 2];
      env[i] = Math.abs(hp);
    }
    let mean = 0;
    const s0 = Math.floor(n * 0.2);
    const s1 = Math.floor(n * 0.8);
    for (let i = s0; i < s1; i++) mean += env[i];
    mean /= Math.max(1, s1 - s0);
    let re = 0, im = 0, sq = 0;
    for (let i = s0; i < s1; i++) {
      const v = env[i] - mean;
      sq += v * v;
      const ang = (TWO_PI * fHz * i) / FS01_SR;
      re += v * Math.cos(ang);
      im += v * Math.sin(ang);
    }
    return Math.hypot(re, im) / (Math.sqrt(sq * (s1 - s0)) + 1e-12);
  }

  // 1) High-pitch soprano/otome (460 Hz > old 380 Hz cap) locks residual onto 460 Hz
  const hiRows = [];
  for (let i = 0; i < 30; i++) {
    const res = new Float64Array(12);
    res[9] = 0.015; res[10] = 0.012;
    hiRows.push({
      atoms: [
        { freqHz: 460, mag: 0.20, phaseRad: (TWO_PI * 460 * i * HOP_SEC) % TWO_PI },
        { freqHz: 920, mag: 0.09, phaseRad: (TWO_PI * 920 * i * HOP_SEC) % TWO_PI },
        { freqHz: 1380, mag: 0.05, phaseRad: (TWO_PI * 1380 * i * HOP_SEC) % TWO_PI },
      ],
      resLevels: res,
    });
  }
  const hiBuf = buildFs01Bytes(hiRows, hiRows.length * FS01_HOP);
  const hiLocked = decodeFs01Sparkless(hiBuf, { glottalDepth: 0.60, residualScale: 1.0 });
  const hiUnlocked = decodeFs01Sparkless(hiBuf, { glottalDepth: 0.0, residualScale: 1.0 });
  assert.ok(
    highEnvModAt(hiLocked, 460) > highEnvModAt(hiUnlocked, 460) * 3.0,
    "Expected Sparkless v2 to lock residual onto 460 Hz fundamental",
  );

  // 2) Pressed voice with H2 (320 Hz) +6 dB louder than H1 (160 Hz): must lock onto 160 Hz, NOT 320 Hz!
  const h2Rows = [];
  for (let i = 0; i < 30; i++) {
    const res = new Float64Array(12);
    res[9] = 0.015; res[10] = 0.012;
    h2Rows.push({
      atoms: [
        { freqHz: 160, mag: 0.10, phaseRad: (TWO_PI * 160 * i * HOP_SEC) % TWO_PI },
        { freqHz: 320, mag: 0.20, phaseRad: (TWO_PI * 320 * i * HOP_SEC) % TWO_PI },
        { freqHz: 480, mag: 0.08, phaseRad: (TWO_PI * 480 * i * HOP_SEC) % TWO_PI },
        { freqHz: 640, mag: 0.05, phaseRad: (TWO_PI * 640 * i * HOP_SEC) % TWO_PI },
      ],
      resLevels: res,
    });
  }
  const h2Buf = buildFs01Bytes(h2Rows, h2Rows.length * FS01_HOP);
  const h2Pcm = decodeFs01Sparkless(h2Buf, { glottalDepth: 0.60, residualScale: 1.0 });
  const mod160 = highEnvModAt(h2Pcm, 160);
  const mod320 = highEnvModAt(h2Pcm, 320);
  assert.ok(
    mod160 > mod320 * 1.4,
    `Expected H1=160 Hz lock to dominate H2=320 Hz (got mod160=${mod160.toFixed(3)}, mod320=${mod320.toFixed(3)})`,
  );

  // 3) Voiced fricative (/z/) guard relaxes modulation when high-band frication surges
  const zRows = [];
  for (let i = 0; i < 30; i++) {
    const res = new Float64Array(12);
    res[8] = 0.06; res[9] = 0.08; res[10] = 0.07; // strong dental frication
    zRows.push({
      atoms: [{ freqHz: 200, mag: 0.14, phaseRad: (TWO_PI * 200 * i * HOP_SEC) % TWO_PI }],
      resLevels: res,
    });
  }
  const zBuf = buildFs01Bytes(zRows, zRows.length * FS01_HOP);
  const zGuarded = decodeFs01Sparkless(zBuf, { glottalDepth: 0.60, fricativeGuard: true, residualScale: 1.0 });
  const zUnguarded = decodeFs01Sparkless(zBuf, { glottalDepth: 0.60, fricativeGuard: false, residualScale: 1.0 });
  assert.ok(
    highEnvModAt(zGuarded, 200) < highEnvModAt(zUnguarded, 200) * 0.7,
    "Expected fricativeGuard to relax glottal modulation on strong voiced fricative",
  );

  // 4) Plosive pre-echo guard reduces leading-edge pre-echo on sharp burst after silence while preserving RMS
  const pRows = [];
  for (let i = 0; i < 12; i++) {
    const res = new Float64Array(12);
    if (i === 5) { res[7] = 0.04; res[8] = 0.05; res[9] = 0.04; }
    pRows.push({ atoms: [], resLevels: res });
  }
  const pBuf = buildFs01Bytes(pRows, pRows.length * FS01_HOP);
  const pGuarded = decodeFs01Sparkless(pBuf, { plosiveGuard: true, residualScale: 1.0 });
  const pUnguarded = decodeFs01Sparkless(pBuf, { plosiveGuard: false, residualScale: 1.0 });
  // Row 5 spans pad-adjusted samples [5*480 - 240 .. 5*480 + 720]; leading 240 samples are pre-burst!
  let preG = 0, preU = 0, totG = 0, totU = 0;
  for (let s = 2160; s < 2400; s++) { preG += pGuarded[s] ** 2; preU += pUnguarded[s] ** 2; }
  for (let s = 2160; s < 3120; s++) { totG += pGuarded[s] ** 2; totU += pUnguarded[s] ** 2; }
  assert.ok(preG < preU * 0.45, `Expected plosiveGuard to cut pre-echo energy by >55% (got ${(preG / preU).toFixed(3)})`);
  const rmsRatio = Math.sqrt(totG / totU);
  assert.ok(rmsRatio > 0.85 && rmsRatio < 1.15, `Expected burst RMS preserved, got ratio=${rmsRatio.toFixed(3)}`);

  // 5) Strict causality: mutating rows >= t+1 leaves decoded PCM through t*480 + 240 bit-identical
  const mutRows = hiRows.map(r => ({ atoms: r.atoms.map(a => ({ ...a })), resLevels: new Float64Array(r.resLevels) }));
  const tPivot = 12;
  for (let i = tPivot + 1; i < mutRows.length; i++) {
    mutRows[i].atoms[0].freqHz = 210;
    mutRows[i].resLevels[9] = 0.05;
  }
  const pcmA = decodeFs01Sparkless(hiBuf, { glottalDepth: 0.60, residualScale: 1.0 });
  const pcmB = decodeFs01Sparkless(buildFs01Bytes(mutRows, mutRows.length * FS01_HOP), { glottalDepth: 0.60, residualScale: 1.0 });
  const safeEnd = tPivot * FS01_HOP + (FS01_HOP >> 1);
  for (let i = 0; i < safeEnd; i++) {
    assert.equal(pcmA[i], pcmB[i], `Sparkless v2 causality leak at sample ${i}`);
  }

  // 6) AKINA 0.12 parity: restartAfterRest & rowLocal keep phrase 2 bit-identical when phrase 1 changes
  const makeTwoPhrase = (p1Len) => {
    const rows = [];
    for (let i = 0; i < p1Len; i++) {
      const res = new Float64Array(12);
      res[8] = 0.02;
      rows.push({ atoms: [{ freqHz: 220, mag: 0.15, phaseRad: (i * 0.7) % TWO_PI }], resLevels: res });
    }
    for (let i = 0; i < 3; i++) rows.push({ atoms: [], resLevels: new Float64Array(12) }); // rest
    for (let i = 0; i < 8; i++) {
      const res = new Float64Array(12);
      res[9] = 0.025;
      rows.push({ atoms: [{ freqHz: 240, mag: 0.16, phaseRad: (i * 0.5) % TWO_PI }], resLevels: res });
    }
    return buildFs01Bytes(rows, rows.length * FS01_HOP);
  };
  const tpA = makeTwoPhrase(5);
  const tpB = makeTwoPhrase(9);
  for (const mode of [{ restartAfterRest: true }, { rowLocal: true }]) {
    const outA = decodeFs01Sparkless(tpA, { glottalDepth: 0.58, residualScale: 0.85, ...mode });
    const outB = decodeFs01Sparkless(tpB, { glottalDepth: 0.58, residualScale: 0.85, ...mode });
    const tailLen = 6 * FS01_HOP; // interior of phrase 2
    for (let i = 0; i < tailLen; i++) {
      assert.equal(
        outA[outA.length - tailLen + i],
        outB[outB.length - tailLen + i],
        `Phrase 2 drifted under ${JSON.stringify(mode)} at offset ${i}`,
      );
    }
  }
});
