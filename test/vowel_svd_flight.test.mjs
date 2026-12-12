import test from "node:test";
import assert from "node:assert/strict";
import {
  VOICED_HZ_GRID,
  FLIGHT_8_LINES,
  computeSvdStatsFromShapeRows,
  measureFlightFromKoeBytes,
  measureVowelSobriety,
  extractFlightShapeFromSamples,
  evaluateFlight8Corpus,
  synthHaruko,
  evaluateMimi01,
  measureCrossBandLink1D,
} from "../src/index.mjs";

function simulateDrunkShinchanDistortion(samples, sr) {
  const out = new Float32Array(samples.length);
  const freqs = [570, 1080, 1480];
  const st = [new Float64Array(4), new Float64Array(4), new Float64Array(4)];
  const coeffs = [new Float64Array(5), new Float64Array(5), new Float64Array(5)];
  const setPeak = (c, fHz, Q, db) => {
    const A = Math.pow(10.0, db / 40.0);
    const w0 = (2.0 * Math.PI * fHz) / sr;
    const alpha = Math.sin(w0) / (2.0 * Q);
    const invA0 = 1.0 / (1.0 + alpha / A);
    c[0] = (1.0 + alpha * A) * invA0;
    c[1] = -2.0 * Math.cos(w0) * invA0;
    c[2] = (1.0 - alpha * A) * invA0;
    c[3] = c[1];
    c[4] = (1.0 - alpha / A) * invA0;
  };
  for (let n = 0; n < samples.length; n++) {
    if ((n & 31) === 0) {
      const t = n / sr;
      const w1 = Math.sin(2.0 * Math.PI * 6.5 * t);
      const w2 = Math.cos(2.0 * Math.PI * 4.2 * t);
      setPeak(coeffs[0], freqs[0], 3.9, +11.5 * w1);
      setPeak(coeffs[1], freqs[1], 3.9, -12.0 * w1 + 5.0 * w2);
      setPeak(coeffs[2], freqs[2], 3.9, +10.5 * w2);
    }
    let x = samples[n];
    for (let k = 0; k < 3; k++) {
      const c = coeffs[k], s = st[k];
      const y = c[0] * x + c[1] * s[0] + c[2] * s[1] - c[3] * s[2] - c[4] * s[3];
      s[1] = s[0]; s[0] = x; s[3] = s[2]; s[2] = y;
      x = y;
    }
    out[n] = x;
  }
  return out;
}

test("Flight 28-Band SVD Jacobi eigensolver recovers exact synthetic rank-2 and rank-8 subspaces & KOE1 v1 binary", () => {
  const nFrames = 100;
  const buf = new Uint8Array(16 + nFrames * 52);
  const dv = new DataView(buf.buffer);
  buf[0] = 0x4b; buf[1] = 0x4f; buf[2] = 0x45; buf[3] = 0x31;
  dv.setUint16(4, 1, true);
  dv.setUint32(6, 24000, true);
  dv.setUint32(10, 24000, true);
  dv.setUint16(14, 240, true);

  const tilt = new Float64Array(28);
  const mid = new Float64Array(28);
  for (let b = 0; b < 28; b++) {
    const h = VOICED_HZ_GRID[b];
    tilt[b] = Math.max(0, Math.min(1, (h - 750) / 2000)) - 0.5;
    mid[b] = Math.max(0, Math.min(1, (h - 850) / 500)) * Math.max(0, Math.min(1, (5500 - h) / 2200)) - 0.3;
  }

  for (let t = 0; t < nFrames; t++) {
    const base = 16 + t * 52;
    const voiced = t < 50 || t >= 55;
    dv.setUint16(base, voiced ? 300 * 32 : 0, true);
    const a0 = Math.sin((2 * Math.PI * t) / 20);
    const a1 = Math.cos((2 * Math.PI * t) / 11);
    for (let b = 0; b < 28; b++) {
      const val = Math.round(125 + 22 * (a0 * tilt[b] + a1 * mid[b]));
      buf[base + 4 + b] = Math.max(0, Math.min(255, val));
    }
  }

  const koeRep = measureFlightFromKoeBytes(buf);
  assert.equal(koeRep.voicedFrames, 95);
  assert.equal(koeRep.svd90, 2, `Expected exact rank-2 KOE1 signal to have svd90=2, got ${koeRep.svd90}`);
  assert.ok(koeRep.weight2DirSharePct > 98.5, `Expected >98.5% weight(h) 2-dir share, got ${koeRep.weight2DirSharePct}%`);

  const rows8 = [];
  for (let t = 0; t < 160; t++) {
    const row = new Float64Array(28);
    let mu = 0;
    for (let b = 0; b < 28; b++) {
      let s = 0;
      for (let k = 1; k <= 8; k++) {
        s += Math.cos((Math.PI * k * (b + 0.5)) / 28) * Math.sin((2 * Math.PI * k * t) / 160 + k);
      }
      row[b] = s * 6.0;
      mu += row[b] / 28;
    }
    for (let b = 0; b < 28; b++) row[b] -= mu;
    rows8.push(row);
  }
  const rep8 = computeSvdStatsFromShapeRows(rows8);
  assert.equal(rep8.svd90, 8, `Expected equal-energy 8-axis basis to have svd90=8, got ${rep8.svd90}`);
  assert.ok(rep8.top2SharePct <= 26.0, `Expected top2SharePct ~ 25%, got ${rep8.top2SharePct}%`);
});

test("Anti-Drunk / Anti-Shin-chan Sobriety Falsifier passes sober Haruko/Koharu v1.3.1 and flags mid-band pharyngeal honk & slurring", () => {
  const monoHaruko = synthHaruko("あああああ", { preset: "haruko", vowelRichness: 1.0, seed: 2026 });
  const monoKoharu = synthHaruko("あああああ", { preset: "koharu", vowelRichness: 1.0, seed: 2026 });
  const sobMonoH = measureVowelSobriety(monoHaruko.samples, monoHaruko.sr, { monophthong: true });
  const sobMonoK = measureVowelSobriety(monoKoharu.samples, monoKoharu.sr, { monophthong: true });

  assert.equal(sobMonoH.status, "SOBER_CRISP", `Expected Haruko monophthong to pass SOBER_CRISP: ${JSON.stringify(sobMonoH)}`);
  assert.equal(sobMonoK.status, "SOBER_CRISP", `Expected Koharu monophthong to pass SOBER_CRISP: ${JSON.stringify(sobMonoK)}`);
  assert.ok(sobMonoH.coreSpreadDb <= 1.55, `Expected rock-steady /a/ coreSpreadDb <= 1.55 dB, got ${sobMonoH.coreSpreadDb}`);
  assert.ok(sobMonoH.plateauDriftDb <= 0.30, `Expected plateauDriftDb <= 0.30 dB on /a/, got ${sobMonoH.plateauDriftDb}`);

  const line0Base = synthHaruko(FLIGHT_8_LINES[0], { preset: "haruko", vowelRichness: 0.0, seed: 2026 });
  const line0Sober = synthHaruko(FLIGHT_8_LINES[0], { preset: "haruko", vowelRichness: 1.0, seed: 2026 });
  const sobLine = measureVowelSobriety(line0Sober.samples, line0Sober.sr);
  assert.equal(sobLine.status, "SOBER_CRISP", `Expected conversational Haruko v1.3.1 to pass SOBER_CRISP: ${JSON.stringify(sobLine)}`);

  // Verify F1/F2 (354..2307 Hz, Bands 5..16) vowel identity zone stays <= 1.35 dB RMS from clean v1.2 baseline!
  const shBase = extractFlightShapeFromSamples(line0Base.samples, line0Base.sr).tractRows;
  const shSober = extractFlightShapeFromSamples(line0Sober.samples, line0Sober.sr).tractRows;
  const nCmp = Math.min(shBase.length, shSober.length);
  let f1f2DiffSq = 0, cnt = 0;
  for (let t = 0; t < nCmp; t++) {
    for (let b = 5; b <= 16; b++) {
      const d = shSober[t][b] - shBase[t][b];
      f1f2DiffSq += d * d;
      cnt++;
    }
  }
  const f1f2RmsDriftDb = Math.sqrt(f1f2DiffSq / Math.max(1, cnt));
  assert.ok(f1f2RmsDriftDb <= 1.35, `Expected F1/F2 identity RMS drift <= 1.35 dB vs v1.2, got ${f1f2RmsDriftDb.toFixed(3)} dB`);

  // Simulated "Drunk Shin-chan" mid-band wobble/comb MUST be caught on BOTH monophthong and conversational speech!
  const drunkMono = simulateDrunkShinchanDistortion(monoHaruko.samples, monoHaruko.sr);
  const drunkLine = simulateDrunkShinchanDistortion(line0Base.samples, line0Base.sr);
  const sobDrunkMono = measureVowelSobriety(drunkMono, monoHaruko.sr, { monophthong: true });
  const sobDrunkLine = measureVowelSobriety(drunkLine, line0Base.sr);
  assert.equal(sobDrunkMono.status, "DRUNK_HONK_SUSPECT", `Expected drunk monophthong to fail sobriety: ${JSON.stringify(sobDrunkMono)}`);
  assert.equal(sobDrunkLine.status, "DRUNK_HONK_SUSPECT", `Expected drunk sentence to fail sobriety: ${JSON.stringify(sobDrunkLine)}`);
});

test("Anti-Goodhart & Sober Consonant-Assist + >3.3 kHz Upper Tract: expands true axes cleanly while rejecting white-noise cheating", () => {
  const base = evaluateFlight8Corpus((line) =>
    synthHaruko(line, { preset: "haruko", vowelRichness: 0.0, seed: 2026 })
  );
  const loudNoise = evaluateFlight8Corpus((line) =>
    synthHaruko(line, { preset: "haruko", vowelRichness: 0.0, silkAirDb: -2.0, seed: 2026 })
  );
  const soberAssist = evaluateFlight8Corpus((line) =>
    synthHaruko(line, { preset: "haruko", vowelRichness: 1.0, seed: 2026 })
  );

  assert.equal(base.pooledTractSvd90, 4, `Expected v1.2 baseline tractSvd90=4, got ${base.pooledTractSvd90}`);
  assert.ok(loudNoise.pooledTractSvd90 <= 4, `Anti-Goodhart failed: random white noise inflated tractSvd90 to ${loudNoise.pooledTractSvd90}`);

  // Clean, sober expansion to 5 vocal-tract axes via >3.3 kHz F6/F7 + 22ms V-to-C closing locus, with 8/8 lines SOBER_CRISP!
  assert.ok(soberAssist.pooledTractSvd90 >= 5, `Expected sober Haruko v1.3.1 tractSvd90 >= 5, got ${soberAssist.pooledTractSvd90}`);
  assert.ok(
    soberAssist.pooledTractTop2SharePct < base.pooledTractTop2SharePct - 3.5,
    `Expected meaningful reduction in top-2 concentration (${base.pooledTractTop2SharePct}% -> ${soberAssist.pooledTractTop2SharePct}%)`
  );
  assert.equal(soberAssist.sobrietyPassCount, 8, `Expected all 8 Flight lines to pass SOBER_CRISP, got ${soberAssist.sobrietyPassCount}/8`);

  const sample = synthHaruko(FLIGHT_8_LINES[0], { preset: "haruko", seed: 2026 });
  assert.equal(evaluateMimi01(sample.samples, sample.sr).rules.SOLO.status, "PASS");
  assert.equal(measureCrossBandLink1D(sample.samples, sample.sr).status, "COHERENT");
});
