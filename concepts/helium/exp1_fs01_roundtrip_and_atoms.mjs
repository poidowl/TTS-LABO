#!/usr/bin/env node
/**
 * Helium Experiment 1: FS01 (52 B/10 ms) roundtrip audit on controlled 48 kHz synthetic probes.
 *
 * Tests 4 concrete hypotheses from reading concepts/live/fs01_d_metric.mjs and concepts/live/maxi.py:
 *   H1a: Greedy peak subtraction without minimum peak separation wastes atom slots on
 *        duplicate/near-duplicate frequencies (< 40 Hz apart) ("ghost atoms").
 *   H1b: Residual band energy calibration mismatch (decodeFs01 vs encodeFs01) on band-limited noise.
 *   H1c: Effective dimension D(t) fluctuates across residual RNG seeds (108..119) on the exact same
 *        score — especially in steady low-flux vowel centers where true variance is small.
 *   H1d: Atom frequency ceiling (b <= 400 at 48 kHz / 2048 FFT = 9375 Hz) drops upper harmonic energy.
 *
 * Zero private data: all probes are deterministic mathematical waveforms.
 */

import {
  encodeFs01,
  decodeFs01,
  computeEffectiveDimensionTrajectory,
  compareOriginalAndFs01Roundtrip,
} from "../live/fs01_d_metric.mjs";
import { evaluateMimi01 } from "../../src/mimi_audit.mjs";
import { measureCrossBandLink1D } from "../../src/cross_band_link.mjs";

const SR = 48000;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296.0;
  };
}

function makeFormantVowel(durationSec, f0Start, f0End = f0Start, formants = [[700, 90], [1200, 110], [2600, 140]]) {
  const n = Math.floor(SR * durationSec);
  const y = new Float64Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const u = i / Math.max(1, n - 1);
    const f0 = f0Start + (f0End - f0Start) * u;
    phase += (2 * Math.PI * f0) / SR;
    let s = 0;
    const maxH = Math.min(48, Math.floor(11500 / f0));
    for (let h = 1; h <= maxH; h++) {
      const f = h * f0;
      let env = 1.0 / Math.pow(h, 0.85);
      let formGain = 0.08;
      for (const [fc, bw] of formants) {
        const d = (f - fc) / bw;
        formGain += 1.0 / (1.0 + d * d);
      }
      s += env * formGain * Math.sin(h * phase);
    }
    const win = Math.min(1, i / (0.015 * SR), (n - 1 - i) / (0.015 * SR));
    y[i] = s * win;
  }
  const peak = y.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  for (let i = 0; i < n; i++) y[i] *= 0.25 / Math.max(peak, 1e-9);
  return y;
}

function makeFricativeNoise(durationSec, fLo = 4000, fHi = 8000, seed = 42) {
  const n = Math.floor(SR * durationSec);
  const rng = mulberry32(seed);
  const raw = new Float64Array(n);
  for (let i = 0; i < n; i++) raw[i] = (rng() * 2 - 1) * 0.5;
  // Simple DFT-free 2-pole resonator cascade via bandpass approximation (add random-phase cosines)
  const y = new Float64Array(n);
  const nBins = 80;
  for (let k = 0; k < nBins; k++) {
    const f = fLo + ((fHi - fLo) * k) / (nBins - 1);
    const ph = rng() * 2 * Math.PI;
    const a = 1 / Math.sqrt(nBins);
    const w = (2 * Math.PI * f) / SR;
    for (let i = 0; i < n; i++) y[i] += a * Math.cos(w * i + ph);
  }
  const peak = y.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  for (let i = 0; i < n; i++) {
    const win = Math.min(1, i / (0.015 * SR), (n - 1 - i) / (0.015 * SR));
    y[i] *= (0.20 / Math.max(peak, 1e-9)) * win;
  }
  return y;
}

function makeTransitionProbe() {
  const v1 = makeFormantVowel(0.32, 220, 235, [[750, 90], [1250, 110], [2600, 140]]);
  const gap = new Float64Array(Math.floor(SR * 0.04));
  const fric = makeFricativeNoise(0.16, 3800, 8200, 7);
  const v2 = makeFormantVowel(0.36, 250, 200, [[320, 70], [2300, 120], [3200, 160]]);
  const out = new Float64Array(v1.length + gap.length + fric.length + v2.length);
  let off = 0;
  for (const seg of [v1, gap, fric, v2]) {
    out.set(seg, off);
    off += seg.length;
  }
  return out;
}

function rms(x, a = 0, b = x.length) {
  let s = 0;
  const n = Math.max(1, b - a);
  for (let i = a; i < b; i++) s += x[i] * x[i];
  return Math.sqrt(s / n);
}

function auditAtoms(fs01Buf, dupHz = 40.0) {
  const dv = new DataView(fs01Buf.buffer, fs01Buf.byteOffset, fs01Buf.byteLength);
  const nRows = dv.getUint32(12, true);
  let activeRows = 0;
  let dupRows = 0;
  let totalDupSlots = 0;
  let totalActiveSlots = 0;
  let maxAtomFreq = 0;
  let maxEnergyRow = 0;
  for (let r = 0; r < nRows; r++) {
    const off = 16 + r * 52;
    const freqs = [];
    let rowEnergy = 0;
    for (let k = 0; k < 10; k++) {
      const f = dv.getUint16(off + k * 4, true) * 0.25;
      const m = fs01Buf[off + k * 4 + 2];
      if (m > 0) {
        freqs.push(f);
        totalActiveSlots++;
        rowEnergy += Math.pow(10, (m - 210) / 20);
        if (f > maxAtomFreq) maxAtomFreq = f;
      }
    }
    if (freqs.length === 0) continue;
    activeRows++;
    if (rowEnergy > maxEnergyRow) maxEnergyRow = rowEnergy;
    freqs.sort((a, b) => a - b);
    let dups = 0;
    for (let i = 1; i < freqs.length; i++) {
      if (freqs[i] - freqs[i - 1] < dupHz) dups++;
    }
    if (dups > 0) {
      dupRows++;
      totalDupSlots += dups;
    }
  }
  return {
    nRows,
    activeRows,
    dupRows,
    dupRowFraction: Number((dupRows / Math.max(1, activeRows)).toFixed(4)),
    totalDupSlots,
    totalActiveSlots,
    dupSlotFraction: Number((totalDupSlots / Math.max(1, totalActiveSlots)).toFixed(4)),
    maxAtomFreqHz: Number(maxAtomFreq.toFixed(2)),
  };
}

function measureSeedSpread(score, orig) {
  const seeds = [];
  for (let s = 108; s <= 119; s++) seeds.push(s);
  const runs = seeds.map((seed) => {
    const y = decodeFs01(score, { seed });
    const cmp = compareOriginalAndFs01Roundtrip(orig, y);
    return { seed, cmp };
  });
  const flips = runs.filter(
    (r) => r.cmp.counterexampleTriggered !== runs[0].cmp.counterexampleTriggered
  ).length;

  // Per-point spread of D(t) across 12 seeds
  const pts0 = runs[0].cmp.dOrigPoints;
  const centerStds = [];
  const boundaryStds = [];
  for (let i = 0; i < pts0.length; i++) {
    const p0 = pts0[i];
    if (p0.missing || !p0.independent) continue;
    const vals = runs.map((r) => r.cmp.dRtPoints[i]?.d).filter((v) => typeof v === "number");
    if (vals.length < seeds.length) continue;
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const std = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length);
    if (p0.region === "vowel_center") centerStds.push(std);
    if (p0.region === "consonant_boundary") boundaryStds.push(std);
  }
  const avg = (a) => (a.length ? Number((a.reduce((s, v) => s + v, 0) / a.length).toFixed(5)) : null);
  return {
    nSeeds: seeds.length,
    baselineCounterexample: runs[0].cmp.counterexampleTriggered,
    flipsVsSeed108: flips,
    boundaryMeanAbsDeltaD_seed108: runs[0].cmp.boundaryMeanAbsDeltaD,
    centerMeanAbsDeltaD_seed108: runs[0].cmp.centerMeanAbsDeltaD,
    meanSeedStd_vowelCenter: avg(centerStds),
    meanSeedStd_consonantBoundary: avg(boundaryStds),
    nCenterIndependent: centerStds.length,
    nBoundaryIndependent: boundaryStds.length,
  };
}

function summarizeProbe(name, x) {
  const score = encodeFs01(x);
  const y = decodeFs01(score, { seed: 108 });
  const a = rms(x, Math.floor(0.05 * SR), x.length - Math.floor(0.05 * SR));
  const b = rms(y, Math.floor(0.05 * SR), y.length - Math.floor(0.05 * SR));
  const gainDb = 20 * Math.log10(Math.max(b, 1e-12) / Math.max(a, 1e-12));
  const atomStats = auditAtoms(score, 40.0);
  const seedStats = measureSeedSpread(score, x);
  const mimiOrig = evaluateMimi01(x, SR);
  const mimiRt = evaluateMimi01(y, SR);
  const linkOrig = measureCrossBandLink1D(x, SR);
  const linkRt = measureCrossBandLink1D(y, SR);
  return {
    probe: name,
    bytes: score.byteLength,
    rmsGainErrorDb: Number(gainDb.toFixed(3)),
    atoms: atomStats,
    dMetricSeedSpread: seedStats,
    mimi: {
      origCount: mimiOrig.spikeCount ?? mimiOrig.spikes?.length ?? null,
      rtCount: mimiRt.spikeCount ?? mimiRt.spikes?.length ?? null,
    },
    crossBandLink: {
      origDiffCosine: Number((linkOrig.diffCosine ?? NaN).toFixed(4)),
      rtDiffCosine: Number((linkRt.diffCosine ?? NaN).toFixed(4)),
    },
  };
}

const results = {
  experiment: "Helium Exp 1 — FS01 (52 B) roundtrip, ghost atoms, residual calibration & D(t) seed sensitivity",
  probes: [
    summarizeProbe("steady_vowel_220Hz", makeFormantVowel(0.8, 220, 220)),
    summarizeProbe("glide_vowel_200_320Hz", makeFormantVowel(0.8, 200, 320)),
    summarizeProbe("fricative_4_8kHz", makeFricativeNoise(0.8, 4000, 8000, 42)),
    summarizeProbe("vowel_fric_vowel_transition", makeTransitionProbe()),
  ],
};

console.log(JSON.stringify(results, null, 2));
