#!/usr/bin/env node
/**
 * Helium Experiment 3: Ablation of D(t) seed sensitivity in fs01_d_metric.mjs.
 *
 * Isolates WHY the `consonant_boundary` vs `vowel_center` comparison flips across RNG seeds
 * (108..119) on the exact same FS01 score:
 *   - Condition A (full): standard decodeFs01(score, { seed, residualScale: 1.0 })
 *   - Condition B (no_residual): decodeFs01(score, { seed, residualScale: 0.0 })
 *   - Condition C (half_residual): decodeFs01(score, { seed, residualScale: 0.5 })
 *   - Condition D (slots3_full): keep only 3 atoms + full residual
 *   - Condition E (slots3_no_residual): keep only 3 atoms + zero residual
 *
 * Also checks how `vowel_center` vs `consonant_boundary` variance tr(G) differs!
 * Because D = (tr G)^2 / ||G||_F^2 is scale-invariant, small isotropic random noise from
 * per-frame FFT bin phase randomization dramatically alters eigenvalues whenever true tr(G) is small.
 */

import {
  encodeFs01,
  decodeFs01,
  computeEffectiveDimensionTrajectory,
  compareOriginalAndFs01Roundtrip,
} from "../live/fs01_d_metric.mjs";

const SR = 48000;

function makeSpeechLike() {
  const n = Math.floor(SR * 1.2);
  const y = new Float64Array(n);
  let phase = 0;
  // Two vowel plateaus separated by a rapid formant glide + short unvoiced burst
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const f0 = 220 + 25 * Math.sin(2 * Math.PI * 1.1 * t);
    phase += (2 * Math.PI * f0) / SR;
    const isBurst = t >= 0.52 && t < 0.62;
    const isGap = t >= 0.48 && t < 0.52;
    if (isGap) {
      y[i] = 0;
      continue;
    }
    const g = Math.max(0, Math.min(1, (t - 0.62) / 0.12));
    const f1 = t < 0.5 ? 740 : 340 + 400 * (1 - g);
    const f2 = t < 0.5 ? 1200 : 2250 - 900 * (1 - g);
    let s = 0;
    for (let h = 1; h <= 30; h++) {
      const f = h * f0;
      const e = 1 / Math.pow(h, 0.85);
      const fg = 0.08 + 1 / (1 + ((f - f1) / 90) ** 2) + 0.9 / (1 + ((f - f2) / 120) ** 2);
      s += e * fg * Math.sin(h * phase);
    }
    if (isBurst) {
      // Deterministic pseudo-noise burst in 4-7 kHz
      let b = 0;
      for (let k = 0; k < 20; k++) {
        b += Math.sin(2 * Math.PI * (4000 + k * 150) * t + k * 1.73);
      }
      s = 0.18 * b;
    }
    const fade = Math.min(1, t / 0.02, (1.2 - t) / 0.02);
    y[i] = s * fade;
  }
  const peak = y.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  for (let i = 0; i < n; i++) y[i] *= 0.25 / Math.max(peak, 1e-9);
  return y;
}

function dropAtoms(score, keep) {
  const view = score.slice();
  for (let i = 16; i < view.length; i += 52) {
    view.fill(0, i + 4 * keep, i + 40);
  }
  return view;
}

const orig = makeSpeechLike();
const scoreFull = encodeFs01(orig);
const score3 = dropAtoms(scoreFull, 3);
const seeds = Array.from({ length: 12 }, (_, i) => 108 + i);

function runCondition(name, score, residualScale) {
  const cmps = seeds.map((seed) => {
    const rt = decodeFs01(score, { seed, residualScale });
    return compareOriginalAndFs01Roundtrip(orig, rt);
  });
  const flips = cmps.filter((c) => c.counterexampleTriggered !== cmps[0].counterexampleTriggered).length;
  const mean = (a) => (a.length ? Number((a.reduce((s, v) => s + v, 0) / a.length).toFixed(5)) : null);
  const bVals = cmps.map((c) => c.boundaryMeanAbsDeltaD);
  const cVals = cmps.map((c) => c.centerMeanAbsDeltaD);
  const span = (a) => Number((Math.max(...a) - Math.min(...a)).toFixed(5));
  return {
    condition: name,
    residualScale,
    boundaryMean_acrossSeeds: mean(bVals),
    boundaryRange_acrossSeeds: span(bVals),
    centerMean_acrossSeeds: mean(cVals),
    centerRange_acrossSeeds: span(cVals),
    counterexampleSeed108: cmps[0].counterexampleTriggered,
    counterexampleTrueCount: cmps.filter((c) => c.counterexampleTriggered).length,
    flipsVsSeed108: flips,
  };
}

// Compute actual variance trace stats on orig for vowel_center vs consonant_boundary
const dOrig = computeEffectiveDimensionTrajectory(orig);
const dCenters = dOrig.points.filter((p) => !p.missing && p.independent && p.region === "vowel_center").map((p) => p.d);
const dBounds = dOrig.points.filter((p) => !p.missing && p.independent && p.region === "consonant_boundary").map((p) => p.d);
const avg = (a) => (a.length ? Number((a.reduce((s, v) => s + v, 0) / a.length).toFixed(4)) : null);

console.log(
  JSON.stringify(
    {
      experiment: "Helium Exp 3 — Ablation of D(t) seed sensitivity (residual noise vs atom slots)",
      origDStats: {
        vowelCenterMeanD: avg(dCenters),
        vowelCenterCount: dCenters.length,
        consonantBoundaryMeanD: avg(dBounds),
        consonantBoundaryCount: dBounds.length,
      },
      conditions: [
        runCondition("slots10_full_residual", scoreFull, 1.0),
        runCondition("slots10_half_residual", scoreFull, 0.5),
        runCondition("slots10_zero_residual", scoreFull, 0.0),
        runCondition("slots3_full_residual", score3, 1.0),
        runCondition("slots3_zero_residual", score3, 0.0),
      ],
    },
    null,
    2
  )
);
