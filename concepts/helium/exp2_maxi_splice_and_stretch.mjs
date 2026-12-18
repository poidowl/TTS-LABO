#!/usr/bin/env node
/**
 * Helium Experiment 2: Phase discontinuity & nearest-neighbor resampling in maxi.py-style FS01 stitching.
 *
 * Genesis 01 (concepts/live/maxi.py) splices raw FS01 frames from different utterances and time-stretches
 * moras using nearest-neighbor frame repetition/dropping:
 *     rows[np.floor((np.arange(b-a)+.5)*len(rows)/(b-a)).astype(int)]
 * Every atom stores a raw wrapped phase anchored to frame center t=0.
 *
 * This experiment compares 3 stitching strategies on a controlled 48 kHz harmonic vowel sequence
 * (splice between two identical-spectrum vowels with offset F0/phase, stretched by 1.35x):
 *   A) Naive raw-phase splice + nearest-neighbor frame repetition (mirrors maxi.py)
 *   B) Phase-propagated splice (continuous phase accumulation phi_k = phi_{k-1} + 2*pi*f*hop)
 *   C) Phase-propagated + linear magnitude crossfade (2 frames = 20 ms) across the splice
 *
 * Measured with independent TTS-LABO metrics: MIMI 0.1, AirCaress jerk/vel, boundary waveform jump,
 * and inter-frame high-frequency transient energy ratio.
 */

import { measureAirCaress1D } from "../../src/air_caress.mjs";
import { evaluateMimi01 } from "../../src/mimi_audit.mjs";

const SR = 48000;
const HOP = 480; // 10 ms
const WIN = 960; // 20 ms

const HANN = Float64Array.from({ length: WIN }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WIN));

function synthHarmonicFrames(nFrames, f0Hz, phaseOffsetRad = 0, formants = [[720, 90], [1220, 110], [2600, 140]]) {
  const frames = [];
  for (let r = 0; r < nFrames; r++) {
    const tCenter = (r * HOP) / SR;
    const atoms = [];
    for (let h = 1; h <= 10; h++) {
      const f = h * f0Hz;
      let env = 1 / Math.pow(h, 0.85);
      let fg = 0.08;
      for (const [fc, bw] of formants) {
        const d = (f - fc) / bw;
        fg += 1 / (1 + d * d);
      }
      const amp = 0.08 * env * fg;
      const ph = ((2 * Math.PI * f * tCenter + h * phaseOffsetRad) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
      atoms.push({ f, amp, ph });
    }
    frames.push(atoms);
  }
  return frames;
}

function renderFrames(frames) {
  const y = new Float64Array(frames.length * HOP + WIN);
  const norm = new Float64Array(y.length);
  for (let r = 0; r < frames.length; r++) {
    const base = r * HOP;
    const atoms = frames[r];
    for (let i = 0; i < WIN; i++) {
      const t = (i - HOP) / SR;
      let s = 0;
      for (const a of atoms) {
        s += a.amp * Math.cos(2 * Math.PI * a.f * t + a.ph);
      }
      y[base + i] += s * HANN[i];
      norm[base + i] += HANN[i];
    }
  }
  const out = new Float64Array(frames.length * HOP);
  for (let i = 0; i < out.length; i++) {
    out[i] = y[HOP + i] / Math.max(norm[HOP + i], 0.5);
  }
  return out;
}

function nnStretch(src, targetLen) {
  const out = [];
  for (let i = 0; i < targetLen; i++) {
    const idx = Math.floor(((i + 0.5) * src.length) / targetLen);
    out.push(src[idx].map((a) => ({ ...a })));
  }
  return out;
}

function propagatePhase(frames, startPhases = null) {
  const out = frames.map((row) => row.map((a) => ({ ...a })));
  if (out.length === 0) return out;
  const kCount = out[0].length;
  const ph = startPhases ? startPhases.slice() : out[0].map((a) => a.ph);
  for (let r = 0; r < out.length; r++) {
    for (let k = 0; k < kCount; k++) {
      if (r > 0) {
        const fAvg = 0.5 * (out[r - 1][k].f + out[r][k].f);
        ph[k] = (ph[k] + (2 * Math.PI * fAvg * HOP) / SR) % (2 * Math.PI);
      }
      out[r][k].ph = ph[k];
    }
  }
  return out;
}

function crossfadeFrames(a, b, fadeFrames = 2) {
  const out = [];
  for (let r = 0; r < a.length - fadeFrames; r++) out.push(a[r]);
  for (let i = 0; i < fadeFrames; i++) {
    const alpha = (i + 1) / (fadeFrames + 1);
    const ra = a[a.length - fadeFrames + i];
    const rb = b[i];
    out.push(
      ra.map((at, k) => ({
        f: (1 - alpha) * at.f + alpha * rb[k].f,
        amp: (1 - alpha) * at.amp + alpha * rb[k].amp,
        ph: at.ph, // replaced by phase propagation
      }))
    );
  }
  for (let r = fadeFrames; r < b.length; r++) out.push(b[r]);
  return out;
}

function measureMetrics(name, pcm, spliceSample) {
  const mimi = evaluateMimi01(pcm, SR);
  const caress = measureAirCaress1D(pcm, SR);
  // Boundary discontinuity metrics inside ±30 ms around the splice point
  const half = Math.floor(0.03 * SR);
  let maxDiff = 0;
  let hfEnergySplice = 0;
  let rmsSpliceSq = 0;
  let nSplice = 0;
  for (let i = Math.max(1, spliceSample - half); i < Math.min(pcm.length - 1, spliceSample + half); i++) {
    const d1 = Math.abs(pcm[i] - pcm[i - 1]);
    if (d1 > maxDiff) maxDiff = d1;
    const d2 = pcm[i + 1] - 2 * pcm[i] + pcm[i - 1];
    hfEnergySplice += d2 * d2;
    rmsSpliceSq += pcm[i] * pcm[i];
    nSplice++;
  }
  let hfEnergySteady = 0;
  let rmsSteadySq = 0;
  let nSteady = 0;
  const s0 = Math.floor(0.1 * SR);
  const s1 = s0 + 2 * half;
  for (let i = s0; i < s1; i++) {
    const d2 = pcm[i + 1] - 2 * pcm[i] + pcm[i - 1];
    hfEnergySteady += d2 * d2;
    rmsSteadySq += pcm[i] * pcm[i];
    nSteady++;
  }
  const spliceRms = Math.sqrt(rmsSpliceSq / Math.max(1, nSplice));
  const steadyRms = Math.sqrt(rmsSteadySq / Math.max(1, nSteady));
  const spliceRmsDipDb = 20 * Math.log10(Math.max(spliceRms, 1e-12) / Math.max(steadyRms, 1e-12));
  const spliceClickDb = 10 * Math.log10(Math.max(hfEnergySplice, 1e-18) / Math.max(hfEnergySteady, 1e-18));
  return {
    strategy: name,
    durationMs: Math.round((pcm.length * 1000) / SR),
    spliceRmsDipDb: Number(spliceRmsDipDb.toFixed(3)),
    maxSampleJumpAtSplice: Number(maxDiff.toFixed(5)),
    splice2ndDerivBoostDb: Number(spliceClickDb.toFixed(3)),
    mimiTotalHits: mimi.rules ? Object.values(mimi.rules).reduce((s, r) => s + (r.count ?? 0), 0) : null,
    caressJerkToVelRatio: Number((caress.jerkToVelRatio ?? NaN).toFixed(4)),
    caressScorePct: Number((caress.caressScorePct ?? NaN).toFixed(2)),
  };
}

// Build two vowel units with realistic utterance mismatch: 220 Hz (phase 0) -> 228 Hz (phase +2.3 rad)
const unitA = nnStretch(synthHarmonicFrames(26, 220, 0.0), 35); // 1.35x stretch via NN repeat
const unitB = nnStretch(synthHarmonicFrames(26, 228, 2.3), 35);
// Also worst-case near-opposite phase collision (same F0 = 220 Hz, phase offset = pi rad)
const unitB_anti = nnStretch(synthHarmonicFrames(26, 220, Math.PI), 35);

const spliceIdx = unitA.length * HOP;

const report = {
  experiment: "Helium Exp 2 — Raw-phase maxi.py-style splice + NN stretch vs phase-propagated resynthesis",
  setup: {
    unitA_f0Hz: 220,
    unitB_f0Hz: 228,
    unitB_phaseOffsetRad: 2.3,
    antiPhaseCase: "220 Hz -> 220 Hz with phase offset pi rad",
    stretchFactor: "26 -> 35 frames (1.35x) via nearest-neighbor frame repeat",
    spliceSample: spliceIdx,
  },
  results_f0_offset: [
    measureMetrics("A_naive_raw_phase_nn_splice", renderFrames([...unitA, ...unitB]), spliceIdx),
    measureMetrics("B_phase_propagated_nn_splice", renderFrames(propagatePhase([...unitA, ...unitB])), spliceIdx),
    measureMetrics("C_phase_propagated_20ms_xfade", renderFrames(propagatePhase(crossfadeFrames(unitA, unitB, 2))), (unitA.length - 1) * HOP),
  ],
  results_antiphase_collision: [
    measureMetrics("A_naive_raw_phase_antiphase", renderFrames([...unitA, ...unitB_anti]), spliceIdx),
    measureMetrics("B_phase_propagated_antiphase", renderFrames(propagatePhase([...unitA, ...unitB_anti])), spliceIdx),
  ],
};

console.log(JSON.stringify(report, null, 2));
