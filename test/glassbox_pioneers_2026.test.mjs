import test from "node:test";
import assert from "node:assert/strict";
import {
  runRecurrentVocalTrax,
  evalWaveguideTransferExact,
  convolveWaveguideFrozenBlocks,
  synthAris22Pole2ZeroDecoder,
  measureGolfInterharmonicGap,
} from "../src/glassbox_pioneers_2026.mjs";

test("Convolutional VocalTrax (Nov 2026, arXiv:2611.17181): exact frequency response matches recurrent 44-cell Kelly-Lochbaum waveguide to < 1e-9", () => {
  // 44-segment female-scaled vowel /a/-like vocal tract area function (cm^2)
  const S = 44;
  const areas = new Float64Array(S);
  for (let i = 0; i < S; i++) {
    const u = i / (S - 1);
    // Pharyngeal constriction (u < 0.35) widening into open oral cavity (u > 0.55)
    areas[i] = 0.65 + 3.8 * Math.pow(Math.max(0, u - 0.25), 1.4) + 0.25 * Math.sin(5.0 * u);
  }

  // 1. Impulse response exactness check (Table 1 of Zang, Mohapatra, Leistikow & Cook 2026: ~6e-10 relative error)
  const L = 2048;
  const impulse = new Float64Array(L);
  impulse[0] = 1.0;

  const tdIr = runRecurrentVocalTrax(impulse, areas, { damping: 0.999, glottisRefl: 0.75, lipRefl: -0.85 });
  const { impulseResponse: fdIr } = evalWaveguideTransferExact(areas, {
    nFft: 8192,
    truncLen: L,
    damping: 0.999,
    glottisRefl: 0.75,
    lipRefl: -0.85,
  });

  let diffSq = 0.0, refSq = 0.0;
  for (let n = 0; n < L; n++) {
    const d = fdIr[n] - tdIr[n];
    diffSq += d * d;
    refSq += tdIr[n] * tdIr[n];
  }
  const relErr = Math.sqrt(diffSq / refSq);
  assert.ok(relErr < 1e-9, `Expected exact waveguide transfer relative L2 error < 1e-9, got ${relErr}`);

  // 2. Stationary multi-block continuous glottal-like excitation check via frozen-block FFT convolution
  const N = 4096;
  const exc = new Float64Array(N);
  for (let n = 0; n < N; n++) exc[n] = Math.sin((2.0 * Math.PI * 280.0 * n) / 44100.0) * Math.exp(-((n % 157) / 40.0));
  const tdOut = runRecurrentVocalTrax(exc, areas);
  const convOut = convolveWaveguideFrozenBlocks(exc, () => areas, { blockHop: 256, truncLen: 4096, irFftN: 8192 });

  let cDiff = 0.0, cRef = 0.0;
  for (let n = 0; n < N; n++) {
    const d = convOut[n] - tdOut[n];
    cDiff += d * d;
    cRef += tdOut[n] * tdOut[n];
  }
  const convRelErr = Math.sqrt(cDiff / cRef);
  assert.ok(convRelErr < 1e-6, `Expected frozen-block OLA convolution error < 1e-6 on fixed geometry, got ${convRelErr}`);
});

test("ARIS Glass-Box 22-Pole / 2-Zero Decoder (Sep 2026, arXiv:2609.29923) & GOLF Inter-Harmonic Gap Meter", () => {
  const sr = 24000;
  const f0 = 250.0;
  const cleanFrames = Array.from({ length: 40 }, () => ({
    f0,
    voiced: 1.0,
    rd: 0.85,
    f1: 580,
    f2: 1380,
    f3: 2860,
    noiseGain: 0.002,
    nasalGate: 0.0,
  }));
  const breathyFrames = Array.from({ length: 40 }, () => ({
    f0,
    voiced: 1.0,
    rd: 1.75,
    f1: 580,
    f2: 1380,
    f3: 2860,
    noiseGain: 0.14,
    nasalGate: 0.85,
    nz1: 980,
    nz2: 1960,
  }));

  const cleanPcm = synthAris22Pole2ZeroDecoder(cleanFrames, { sr });
  const breathyPcm = synthAris22Pole2ZeroDecoder(breathyFrames, { sr });
  assert.equal(cleanPcm.length, 40 * 240);
  assert.ok(cleanPcm.every((x) => Number.isFinite(x)));

  const gapClean = measureGolfInterharmonicGap(cleanPcm, sr, f0, 0.20);
  const gapBreathy = measureGolfInterharmonicGap(breathyPcm, sr, f0, 0.20);

  // Clean periodic speech must have deep inter-harmonic valleys (< -22 dB below harmonic peaks),
  // while breathy aspiration fills the (k - 0.5)*F0 valleys by > 12 dB!
  assert.ok(
    gapClean.low_below_2k.gapMinusHarmonicDb < -22.0,
    `Expected deep clean interharmonic gap < -22 dB, got ${gapClean.low_below_2k.gapMinusHarmonicDb} dB`
  );
  assert.ok(
    gapBreathy.mid_2k_4k.gapMinusHarmonicDb > gapClean.mid_2k_4k.gapMinusHarmonicDb + 12.0,
    `Expected breathy excitation to raise 2-4 kHz interharmonic gap by >12 dB (${gapClean.mid_2k_4k.gapMinusHarmonicDb} -> ${gapBreathy.mid_2k_4k.gapMinusHarmonicDb})`
  );
});
