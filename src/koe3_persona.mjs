/**
 * src/koe3_persona.mjs — Reference Codec, Lightweight Renderer & Orthogonal Layer-Swap Engine for KOE-P (`.koe3` v1.1)
 *
 * Carbon Researcher Independent Design (incorporating Additional Order):
 *   Alongside the Mean Macro Spectral Envelope (`meanMacroEnv64`), independently describes & swaps:
 *     1. Frequency-direction intensity differentials (`freqGrad64` dV/df & `freqRelief64` peak-valley contrast + 6P/2Z peaks)
 *     2. Harmonic series spectral tilt (`harmTilt`: piecewise low/high harmonic-comb slope [dB/oct] & H1-H2 [dB])
 *     3. Band-wise periodic-to-aperiodic ratio (`bandParDb16`: 16-band harmonic-peak vs inter-harmonic-valley ratio [dB])
 *     4. Fundamental-referenced relative harmonic phase (`gciRelPhase24`: wrap(phi_h - h * phi_1) & circular coherence)
 *     5. Attack & decay temporal characteristics (`attackProfile` 0..64ms & `decayProfile` 80..0ms curves + `EVNT` landmarks)
 *   PLUS:
 *     6. Vowel & Intra-Vowel Progression Conditioned Differentials (`VPHS`: 6 vowels {a,i,u,e,o,N} x 5 progression phases tau in [0,1])!
 *
 * Zero neural weights (0 KB), zero external dependencies, pure JavaScript ES Module.
 */

import { fftRadix2 } from "../concepts/koe-script/src/koe_codec.mjs";

export const KOE3_MAGIC = "KOE3";
export const KOE3_VERSION = 0x0110; // v1.1
export const N_ERB64 = 64;
export const N_PAR16 = 16;
export const N_HARM24 = 24;
export const N_PROG5 = 5;
export const N_ATK_BINS = 8;
export const ATK_SPAN_MS = 64.0;
export const REL_SPAN_MS = 80.0;
export const TILT_PIVOT_HZ = 2000.0;
export const VOWEL_LABELS = Object.freeze(["a", "i", "u", "e", "o", "N"]);

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function wrapPi(rad) {
  let r = (rad + Math.PI) % (2.0 * Math.PI);
  if (r < 0) r += 2.0 * Math.PI;
  return r - Math.PI;
}

function hzToErb(hz) {
  return 21.4 * Math.log10(1.0 + 0.00437 * Math.max(0.0, hz));
}

function erbToHz(erb) {
  return (Math.pow(10.0, erb / 21.4) - 1.0) / 0.00437;
}

export function buildErbGrid64(sr) {
  const fLo = 50.0;
  const fHi = Math.min(15000.0, 0.465 * sr);
  const eLo = hzToErb(fLo);
  const eHi = hzToErb(fHi);
  const centers = new Float64Array(N_ERB64);
  for (let b = 0; b < N_ERB64; b++) {
    centers[b] = erbToHz(eLo + ((eHi - eLo) * b) / (N_ERB64 - 1));
  }
  return centers;
}

function quantile(arr, q) {
  if (!arr.length) return 0.0;
  const s = Float64Array.from(arr).sort();
  const pos = clamp(q, 0.0, 1.0) * (s.length - 1);
  const i0 = pos | 0;
  const frac = pos - i0;
  return i0 + 1 < s.length ? s[i0] * (1.0 - frac) + s[i0 + 1] * frac : s[i0];
}

function interpArrayAtHz(erbCenters, vals, hz) {
  if (hz <= erbCenters[0]) return vals[0];
  const last = erbCenters.length - 1;
  if (hz >= erbCenters[last]) return vals[last];
  let lo = 0, hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (erbCenters[mid] <= hz) lo = mid;
    else hi = mid;
  }
  const u = (hz - erbCenters[lo]) / Math.max(1e-6, erbCenters[hi] - erbCenters[lo]);
  return vals[lo] * (1.0 - u) + vals[hi] * u;
}

function interpProfile8(prof, u01) {
  const pos = clamp(u01, 0.0, 1.0) * (N_ATK_BINS - 1);
  const i0 = Math.min(N_ATK_BINS - 2, pos | 0);
  const f = pos - i0;
  return prof[i0] * (1.0 - f) + prof[i0 + 1] * f;
}

/**
 * Evaluates piecewise harmonic-series tilt L_harm(f) in dB around TILT_PIVOT_HZ = 2000 Hz.
 */
export function evalHarmonicTiltAtHz(fHz, baseAtPivotDb, slopeLowDbOct, slopeHiDbOct) {
  const oct = Math.log2(Math.max(50.0, fHz) / TILT_PIVOT_HZ);
  return baseAtPivotDb + (oct <= 0.0 ? slopeLowDbOct * oct : slopeHiDbOct * oct);
}

/**
 * Separates a tilt-free vocal-tract spectrum V[0..63] into:
 *   - macroEnv64: smooth 9-band Gaussian macro vocal-tract envelope
 *   - freqRelief64: local peak-to-valley contrast D_f[b] = V[b] - macroEnv64[b]
 *   - freqGrad64: 1st frequency-axis intensity difference dV[b] = V[b] - V[b-1] (dV[0] = 0)
 * Exact identities:
 *   V[b] === macroEnv64[b] + freqRelief64[b] === V[0] + sum_{j=1..b} freqGrad64[j]
 */
export function decomposeFrequencyIntensityDiff64(tractV64) {
  const macroEnv64 = new Float64Array(N_ERB64);
  const freqRelief64 = new Float64Array(N_ERB64);
  const freqGrad64 = new Float64Array(N_ERB64);
  const sigma = 2.6;
  for (let b = 0; b < N_ERB64; b++) {
    let ws = 0.0, vs = 0.0;
    for (let k = Math.max(0, b - 6); k <= Math.min(N_ERB64 - 1, b + 6); k++) {
      const d = (k - b) / sigma;
      const w = Math.exp(-0.5 * d * d);
      vs += w * tractV64[k];
      ws += w;
    }
    macroEnv64[b] = vs / ws;
    freqRelief64[b] = tractV64[b] - macroEnv64[b];
    freqGrad64[b] = b === 0 ? 0.0 : tractV64[b] - tractV64[b - 1];
  }
  return { macroEnv64, freqRelief64, freqGrad64 };
}

function fitPolesAndZerosFromRelief(erbCenters, tractV64, sr) {
  const maxHz = 0.45 * sr;
  const poleBands = [
    [220, 960, 520, 4.5],
    [820, 2850, 1550, 6.5],
    [2150, 3650, 2850, 8.0],
    [3250, Math.min(maxHz, 4550), 3650, 9.0],
    [4300, Math.min(maxHz, 6200), 4950, 9.5],
    [5800, Math.min(maxHz, 9600), 7200, 10.0],
  ];
  const poles = [];
  for (const [loHz, hiHz, defHz, defQ] of poleBands) {
    if (loHz >= maxHz - 80) {
      poles.push({ fHz: Math.min(maxHz, defHz), gDb: 0.0, q: defQ });
      continue;
    }
    let bestB = -1, bestVal = -1e9;
    for (let b = 1; b + 1 < N_ERB64; b++) {
      const f = erbCenters[b];
      if (f < loHz || f > hiHz) continue;
      if (tractV64[b] >= tractV64[b - 1] - 0.3 && tractV64[b] >= tractV64[b + 1] - 0.3 && tractV64[b] > bestVal) {
        bestVal = tractV64[b];
        bestB = b;
      }
    }
    if (bestB < 0) {
      for (let b = 1; b + 1 < N_ERB64; b++) {
        if (erbCenters[b] >= loHz && erbCenters[b] <= hiHz && tractV64[b] > bestVal) {
          bestVal = tractV64[b];
          bestB = b;
        }
      }
    }
    if (bestB <= 0 || bestB >= N_ERB64 - 1) {
      poles.push({ fHz: defHz, gDb: 0.0, q: defQ });
      continue;
    }
    const yL = tractV64[bestB - 1], yC = tractV64[bestB], yR = tractV64[bestB + 1];
    const denom = yL - 2.0 * yC + yR;
    const shift = Math.abs(denom) > 1e-4 ? clamp(0.5 * (yL - yR) / denom, -0.5, 0.5) : 0.0;
    const stepHz = 0.5 * (erbCenters[bestB + 1] - erbCenters[bestB - 1]);
    const fPeak = clamp(erbCenters[bestB] + shift * stepHz, loHz, hiHz);
    const curv = Math.max(0.15, 0.5 * (2.0 * yC - yL - yR));
    const bwEst = clamp((stepHz * 2.2) / Math.sqrt(curv), 70.0, 950.0);
    poles.push({ fHz: fPeak, gDb: clamp(yC, -15.0, 32.0), q: clamp(fPeak / bwEst, 1.2, 22.0) });
  }

  const zeroBands = [
    [720, 2350, 1250, 6.0],
    [3750, Math.min(maxHz, 5750), 4650, 8.5],
  ];
  const zeros = [];
  for (const [loHz, hiHz, defHz, defQ] of zeroBands) {
    if (loHz >= maxHz - 80) {
      zeros.push({ fHz: Math.min(maxHz, defHz), depthDb: 0.0, q: defQ });
      continue;
    }
    let minB = -1, minVal = 1e9;
    for (let b = 1; b + 1 < N_ERB64; b++) {
      if (erbCenters[b] >= loHz && erbCenters[b] <= hiHz && tractV64[b] < minVal) {
        minVal = tractV64[b];
        minB = b;
      }
    }
    zeros.push({
      fHz: minB > 0 ? erbCenters[minB] : Math.min(maxHz, defHz),
      depthDb: minB > 0 ? clamp(-minVal, 0.0, 24.0) : 0.0,
      q: defQ,
    });
  }
  return { poles, zeros };
}

function trackPitchAndGciCycles(samples, sr) {
  const n = samples.length;
  const hop = Math.max(1, Math.round(0.005 * sr));
  const win = Math.max(64, Math.round(0.025 * sr));
  const minLag = Math.max(8, Math.floor(sr / 540.0));
  const maxLag = Math.min(win >> 1, Math.ceil(sr / 72.0));

  const lp = new Float32Array(n);
  const aLp = 1.0 - Math.exp((-2.0 * Math.PI * 1100.0) / sr);
  let y1 = 0.0, y2 = 0.0, globalPeak = 1e-9;
  for (let i = 0; i < n; i++) {
    y1 += aLp * (samples[i] - y1);
    y2 += aLp * (y1 - y2);
    lp[i] = y2;
    const a = Math.abs(samples[i]);
    if (a > globalPeak) globalPeak = a;
  }

  const rawF0 = [];
  const rawVoiced = [];
  const activeRmsThr = globalPeak * 0.014;
  for (let s0 = 0; s0 < n; s0 += hop) {
    const end = Math.min(n, s0 + win);
    const len = end - s0;
    if (len < maxLag * 2) { rawF0.push(0); rawVoiced.push(0); continue; }
    let sq = 0.0, zc = 0;
    for (let k = 0; k < len; k++) {
      const v = samples[s0 + k];
      sq += v * v;
      if (k > 0 && (v >= 0) !== (samples[s0 + k - 1] >= 0)) zc++;
    }
    if (Math.sqrt(sq / len) < activeRmsThr || zc / len > 0.34) {
      rawF0.push(0); rawVoiced.push(0); continue;
    }
    const cLen = Math.min(len - maxLag, Math.round(0.014 * sr));
    let bestR = 0.0, bestLag = 0;
    for (let lag = minLag; lag <= maxLag; lag += 2) {
      let dot = 0.0, a2 = 0.0, b2 = 0.0;
      for (let k = 0; k < cLen; k += 2) {
        const u = lp[s0 + k], v = lp[s0 + lag + k];
        dot += u * v; a2 += u * u; b2 += v * v;
      }
      const r = a2 > 1e-12 && b2 > 1e-12 ? dot / Math.sqrt(a2 * b2) : 0.0;
      if (r > bestR) { bestR = r; bestLag = lag; }
    }
    if (bestLag > minLag) {
      for (const cand of [bestLag - 1, bestLag + 1]) {
        if (cand < minLag || cand > maxLag) continue;
        let dot = 0.0, a2 = 0.0, b2 = 0.0;
        for (let k = 0; k < cLen; k++) {
          const u = lp[s0 + k], v = lp[s0 + cand + k];
          dot += u * v; a2 += u * u; b2 += v * v;
        }
        const r = a2 > 1e-12 && b2 > 1e-12 ? dot / Math.sqrt(a2 * b2) : 0.0;
        if (r > bestR) { bestR = r; bestLag = cand; }
      }
      const halfLag = bestLag >> 1;
      if (halfLag >= minLag) {
        let dot = 0.0, a2 = 0.0, b2 = 0.0;
        for (let k = 0; k < cLen; k++) {
          const u = lp[s0 + k], v = lp[s0 + halfLag + k];
          dot += u * v; a2 += u * u; b2 += v * v;
        }
        const rHalf = a2 > 1e-12 && b2 > 1e-12 ? dot / Math.sqrt(a2 * b2) : 0.0;
        if (rHalf >= bestR * 0.91) { bestR = rHalf; bestLag = halfLag; }
      }
    }
    if (bestR >= 0.62 && bestLag > 0) {
      rawF0.push(sr / bestLag);
      rawVoiced.push(clamp((bestR - 0.5) / 0.45, 0.25, 1.0));
    } else {
      rawF0.push(0);
      rawVoiced.push(0);
    }
  }

  const smF0 = rawF0.slice();
  for (let i = 1; i + 1 < rawF0.length; i++) {
    if (rawF0[i] > 0 && rawF0[i - 1] > 0 && rawF0[i + 1] > 0) {
      smF0[i] = [rawF0[i - 1], rawF0[i], rawF0[i + 1]].sort((a, b) => a - b)[1];
    }
  }

  const anchors = [];
  let cursor = Math.round(0.0025 * sr);
  while (cursor < n) {
    const fIdx = Math.min(smF0.length - 1, Math.floor(cursor / hop));
    const f0 = smF0[fIdx], pv = rawVoiced[fIdx];
    if (f0 >= 72.0 && pv > 0.2) {
      const T0 = Math.round(sr / f0);
      const searchRad = Math.max(2, Math.round(0.36 * T0));
      const lo = Math.max(1, cursor - searchRad), hi = Math.min(n - 2, cursor + searchRad);
      let bestIdx = cursor, minDeriv = Infinity;
      for (let i = lo; i <= hi; i++) {
        const d = lp[i] - lp[i - 1];
        if (d < minDeriv) { minDeriv = d; bestIdx = i; }
      }
      if (anchors.length && bestIdx <= anchors[anchors.length - 1].sampleIdx + Math.max(4, Math.round(0.45 * T0))) {
        bestIdx = cursor;
      }
      const prevIdx = anchors.length ? anchors[anchors.length - 1].sampleIdx : Math.max(0, bestIdx - T0);
      const dtSamples = Math.max(8, bestIdx - prevIdx);
      const instF0 = anchors.length && anchors[anchors.length - 1].voiced > 0.2 && Math.abs(sr / dtSamples - f0) / f0 < 0.28
        ? sr / dtSamples
        : f0;
      anchors.push({ sampleIdx: bestIdx, tSec: bestIdx / sr, dtSec: dtSamples / sr, f0Hz: instF0, voiced: pv });
      cursor = bestIdx + T0;
    } else {
      const prevIdx = anchors.length ? anchors[anchors.length - 1].sampleIdx : Math.max(0, cursor - hop);
      anchors.push({ sampleIdx: cursor, tSec: cursor / sr, dtSec: Math.max(8, cursor - prevIdx) / sr, f0Hz: 0.0, voiced: 0.0 });
      cursor += hop;
    }
  }
  return anchors;
}

function buildSpeakerVowelPentagon(cycles) {
  const steady = cycles.filter((c) => c.voiced > 0.7 && c.rmsDb > -42.0);
  const f1Med = steady.length ? quantile(steady.map((c) => c.poles[0].fHz), 0.5) : 500.0;
  const f2Med = steady.length ? quantile(steady.map((c) => c.poles[1].fHz), 0.5) : 1600.0;
  const f3Med = steady.length ? quantile(steady.map((c) => c.poles[2].fHz), 0.5) : 2850.0;
  const s1 = clamp(f1Med / 500.0, 0.72, 1.45);
  const s2 = clamp(f2Med / 1600.0, 0.72, 1.45);
  const s3 = clamp(f3Med / 2850.0, 0.75, 1.38);

  const seeds = [
    { label: "a", f1: 740 * s1, f2: 1320 * s2, f3: 2850 * s3 },
    { label: "i", f1: 310 * s1, f2: 2450 * s2, f3: 3200 * s3 },
    { label: "u", f1: 350 * s1, f2: 1420 * s2, f3: 2720 * s3 },
    { label: "e", f1: 510 * s1, f2: 2050 * s2, f3: 2920 * s3 },
    { label: "o", f1: 480 * s1, f2: 960  * s2, f3: 2780 * s3 },
    { label: "N", f1: 330 * s1, f2: 1520 * s2, f3: 2620 * s3 },
  ];
  const centers = seeds.map((s) => ({ ...s, weight: 1.0 }));
  if (steady.length < 8) return centers;

  for (let iter = 0; iter < 5; iter++) {
    const sums = seeds.map((s) => ({ f1: s.f1 * 2.0, f2: s.f2 * 2.0, f3: s.f3 * 2.0, w: 2.0 }));
    for (const c of steady) {
      const f1 = c.poles[0].fHz, f2 = c.poles[1].fHz, f3 = c.poles[2].fHz;
      let bestK = 0, bestD = Infinity;
      for (let k = 0; k < 6; k++) {
        const d1 = (f1 - centers[k].f1) / 180.0;
        const d2 = (f2 - centers[k].f2) / 420.0;
        const d3 = (f3 - centers[k].f3) / 550.0;
        const dist = d1 * d1 + d2 * d2 + 0.35 * d3 * d3;
        if (dist < bestD) { bestD = dist; bestK = k; }
      }
      sums[bestK].f1 += f1;
      sums[bestK].f2 += f2;
      sums[bestK].f3 += f3;
      sums[bestK].w += 1.0;
    }
    for (let k = 0; k < 6; k++) {
      const inv = 1.0 / sums[k].w;
      centers[k].f1 = sums[k].f1 * inv;
      centers[k].f2 = sums[k].f2 * inv;
      centers[k].f3 = sums[k].f3 * inv;
      centers[k].weight = sums[k].w - 2.0;
    }
  }
  return centers;
}

function evalVowelBarycentricSimplex(poles, pentagon) {
  const f1 = poles[0].fHz, f2 = poles[1].fHz, f3 = poles[2].fHz;
  const w = new Float64Array(6);
  let wSum = 0.0;
  for (let k = 0; k < 6; k++) {
    const d1 = (f1 - pentagon[k].f1) / 160.0;
    const d2 = (f2 - pentagon[k].f2) / 380.0;
    const d3 = (f3 - pentagon[k].f3) / 520.0;
    const wk = Math.exp(-0.9 * (d1 * d1 + d2 * d2 + 0.25 * d3 * d3));
    w[k] = wk;
    wSum += wk;
  }
  const out = new Float64Array(6);
  for (let k = 0; k < 6; k++) out[k] = wSum > 1e-9 ? w[k] / wSum : 1.0 / 6.0;
  return out;
}

/**
 * Assigns intra-vowel progression tau in [0, 1] and voiced-span onsetElapsedMs / offsetRemainMs to every cycle.
 */
function assignVowelProgressionAndSpanTimers(cycles) {
  let i = 0;
  while (i < cycles.length) {
    if (cycles[i].voiced <= 0.25) {
      cycles[i].vowelProg01 = 0.5;
      cycles[i].onsetElapsedMs = 999.0;
      cycles[i].offsetRemainMs = 999.0;
      cycles[i].domVowel = -1;
      i++;
      continue;
    }
    let spanEnd = i;
    while (spanEnd + 1 < cycles.length && cycles[spanEnd + 1].voiced > 0.25) spanEnd++;

    const tSpan0 = cycles[i].tSec;
    const tSpan1 = cycles[spanEnd].tSec;
    // Smooth dominant vowel index across the voiced span (3-cycle majority filter)
    const rawDom = [];
    for (let k = i; k <= spanEnd; k++) {
      let bestV = 0;
      for (let v = 1; v < 6; v++) if (cycles[k].vowelSimplex6[v] > cycles[k].vowelSimplex6[bestV]) bestV = v;
      rawDom.push(bestV);
      cycles[k].onsetElapsedMs = Math.max(0.0, (cycles[k].tSec - tSpan0) * 1000.0);
      cycles[k].offsetRemainMs = Math.max(0.0, (tSpan1 - cycles[k].tSec) * 1000.0);
    }
    for (let m = 1; m + 1 < rawDom.length; m++) {
      if (rawDom[m - 1] === rawDom[m + 1]) rawDom[m] = rawDom[m - 1];
    }
    for (let m = 0; m < rawDom.length; m++) cycles[i + m].domVowel = rawDom[m];

    // Sub-segment contiguous same-dominant-vowel nuclei to assign intra-vowel progression tau in [0, 1]!
    let vStart = i;
    while (vStart <= spanEnd) {
      let vEnd = vStart;
      while (vEnd + 1 <= spanEnd && cycles[vEnd + 1].domVowel === cycles[vStart].domVowel) vEnd++;
      const t0 = cycles[vStart].tSec;
      const dur = Math.max(0.008, cycles[vEnd].tSec - t0);
      for (let k = vStart; k <= vEnd; k++) {
        cycles[k].vowelProg01 = vEnd === vStart ? 0.5 : clamp((cycles[k].tSec - t0) / dur, 0.0, 1.0);
      }
      vStart = vEnd + 1;
    }
    i = spanEnd + 1;
  }
}

/**
 * Builds the `VPHS` (6 Vowels x 5 Progression Phases) Conditioned Differential Tensor away from global speaker means!
 */
function buildVowelPhaseDifferentialTensor(cycles, globalMeans) {
  const cells = Array.from({ length: 6 }, () =>
    Array.from({ length: N_PROG5 }, () => ({
      count: 0.0,
      dMacroEnv64: new Float64Array(N_ERB64),
      dFreqRelief64: new Float64Array(N_ERB64),
      dSlopeLow: 0.0,
      dSlopeHi: 0.0,
      dH1H2: 0.0,
      dBandPar16: new Float64Array(N_PAR16),
      dRelPhaseCos24: new Float64Array(N_HARM24),
      dRelPhaseSin24: new Float64Array(N_HARM24),
      dRelPhase24: new Float64Array(N_HARM24),
      dFormants3: new Float64Array(3),
    }))
  );

  for (const c of cycles) {
    if (c.voiced <= 0.45 || c.f0Hz <= 70) continue;
    const pBin = Math.min(N_PROG5 - 1, Math.floor(clamp(c.vowelProg01, 0.0, 0.9999) * N_PROG5));
    for (let v = 0; v < 6; v++) {
      const w = c.vowelSimplex6[v];
      if (w < 0.08) continue;
      const cell = cells[v][pBin];
      cell.count += w;
      for (let b = 0; b < N_ERB64; b++) {
        cell.dMacroEnv64[b] += w * (c.macroEnv64[b] - globalMeans.meanMacroEnv64[b]);
        cell.dFreqRelief64[b] += w * (c.freqRelief64[b] - globalMeans.meanFreqRelief64[b]);
      }
      cell.dSlopeLow += w * (c.harmTiltSlopeLow - globalMeans.slopeLowMed);
      cell.dSlopeHi  += w * (c.harmTiltSlopeHi - globalMeans.slopeHiMed);
      cell.dH1H2     += w * (c.h1H2Db - globalMeans.h1H2MedDb);
      for (let m = 0; m < N_PAR16; m++) {
        cell.dBandPar16[m] += w * (c.bandParDb16[m] - globalMeans.meanBandPar16[m]);
      }
      for (let h = 0; h < N_HARM24; h++) {
        const dPh = wrapPi(c.gciRelPhase24[h] - globalMeans.relPhase24[h]);
        cell.dRelPhaseCos24[h] += w * Math.cos(dPh);
        cell.dRelPhaseSin24[h] += w * Math.sin(dPh);
      }
      for (let p = 0; p < 3; p++) {
        cell.dFormants3[p] += w * (c.poles[p].fHz - globalMeans.vowelPentagon[v][p === 0 ? "f1" : p === 1 ? "f2" : "f3"]);
      }
    }
  }

  // Normalize with shrinkage prior toward 0 when sample weight is sparse
  for (let v = 0; v < 6; v++) {
    for (let p = 0; p < N_PROG5; p++) {
      const cell = cells[v][p];
      const denom = cell.count + 1.5; // Empirical Bayes shrinkage keeps unobserved vowel-phase cells neutral (0 differential)
      for (let b = 0; b < N_ERB64; b++) {
        cell.dMacroEnv64[b] /= denom;
        cell.dFreqRelief64[b] /= denom;
      }
      cell.dSlopeLow /= denom;
      cell.dSlopeHi /= denom;
      cell.dH1H2 /= denom;
      for (let m = 0; m < N_PAR16; m++) cell.dBandPar16[m] /= denom;
      for (let h = 0; h < N_HARM24; h++) {
        cell.dRelPhase24[h] = h === 0 || cell.count < 0.25 ? 0.0 : Math.atan2(cell.dRelPhaseSin24[h], cell.dRelPhaseCos24[h] + 1.5);
      }
      for (let k = 0; k < 3; k++) cell.dFormants3[k] /= denom;
    }
  }
  return cells;
}

/**
 * Evaluates a speaker's `(vowel simplex u, progression tau)` conditioned differential smoothly across the 5 progression bins.
 */
export function evalConditionedVowelPhaseDiff(vphsCells, vowelSimplex6, tau01) {
  const pos = clamp(tau01, 0.0, 1.0) * (N_PROG5 - 1);
  const p0 = Math.min(N_PROG5 - 2, pos | 0);
  const p1 = p0 + 1;
  const f = pos - p0;

  const dMacroEnv64 = new Float64Array(N_ERB64);
  const dFreqRelief64 = new Float64Array(N_ERB64);
  const dBandPar16 = new Float64Array(N_PAR16);
  const dRelPhase24 = new Float64Array(N_HARM24);
  const dFormants3 = new Float64Array(3);
  let dSlopeLow = 0.0, dSlopeHi = 0.0, dH1H2 = 0.0;
  const phCos = new Float64Array(N_HARM24);
  const phSin = new Float64Array(N_HARM24);

  for (let v = 0; v < 6; v++) {
    const uv = vowelSimplex6[v];
    if (uv < 1e-4) continue;
    const c0 = vphsCells[v][p0], c1 = vphsCells[v][p1];
    for (let b = 0; b < N_ERB64; b++) {
      dMacroEnv64[b] += uv * (c0.dMacroEnv64[b] * (1.0 - f) + c1.dMacroEnv64[b] * f);
      dFreqRelief64[b] += uv * (c0.dFreqRelief64[b] * (1.0 - f) + c1.dFreqRelief64[b] * f);
    }
    dSlopeLow += uv * (c0.dSlopeLow * (1.0 - f) + c1.dSlopeLow * f);
    dSlopeHi  += uv * (c0.dSlopeHi * (1.0 - f) + c1.dSlopeHi * f);
    dH1H2     += uv * (c0.dH1H2 * (1.0 - f) + c1.dH1H2 * f);
    for (let m = 0; m < N_PAR16; m++) {
      dBandPar16[m] += uv * (c0.dBandPar16[m] * (1.0 - f) + c1.dBandPar16[m] * f);
    }
    for (let h = 0; h < N_HARM24; h++) {
      const ph = wrapPi(c0.dRelPhase24[h] + f * wrapPi(c1.dRelPhase24[h] - c0.dRelPhase24[h]));
      phCos[h] += uv * Math.cos(ph);
      phSin[h] += uv * Math.sin(ph);
    }
    for (let k = 0; k < 3; k++) {
      dFormants3[k] += uv * (c0.dFormants3[k] * (1.0 - f) + c1.dFormants3[k] * f);
    }
  }
  for (let h = 1; h < N_HARM24; h++) dRelPhase24[h] = Math.atan2(phSin[h], phCos[h]);

  return { dMacroEnv64, dFreqRelief64, dSlopeLow, dSlopeHi, dH1H2, dBandPar16, dRelPhase24, dFormants3 };
}

function buildAttackAndDecayProfiles(cycles) {
  const atkGain = new Float64Array(N_ATK_BINS);
  const atkSlopeHi = new Float64Array(N_ATK_BINS);
  const atkH1H2 = new Float64Array(N_ATK_BINS);
  const atkCnt = new Float64Array(N_ATK_BINS);

  const relGain = new Float64Array(N_ATK_BINS);
  const relH1H2 = new Float64Array(N_ATK_BINS);
  const relPar = new Float64Array(N_ATK_BINS);
  const relCnt = new Float64Array(N_ATK_BINS);

  // Reference interior steady averages
  const interior = cycles.filter((c) => c.voiced > 0.5 && c.onsetElapsedMs >= ATK_SPAN_MS && c.offsetRemainMs >= REL_SPAN_MS);
  if (interior.length < 4) {
    return {
      attack: { gainDb: atkGain, slopeHiDbOct: atkSlopeHi, h1H2Db: atkH1H2 },
      decay: { gainDb: relGain, h1H2Db: relH1H2, parDb: relPar },
    };
  }
  const refRms = quantile(interior.map((c) => c.rmsDb), 0.5);
  const refShi = quantile(interior.map((c) => c.harmTiltSlopeHi), 0.5);
  const refH12 = quantile(interior.map((c) => c.h1H2Db), 0.5);
  const refPar = quantile(interior.map((c) => c.bandParDb16[8]), 0.5);

  for (const c of cycles) {
    if (c.voiced <= 0.35) continue;
    if (c.onsetElapsedMs < ATK_SPAN_MS) {
      const b = Math.min(N_ATK_BINS - 1, Math.floor((c.onsetElapsedMs / ATK_SPAN_MS) * N_ATK_BINS));
      atkGain[b] += clamp(c.rmsDb - refRms, -24.0, 12.0);
      atkSlopeHi[b] += clamp(c.harmTiltSlopeHi - refShi, -18.0, 18.0);
      atkH1H2[b] += clamp(c.h1H2Db - refH12, -15.0, 18.0);
      atkCnt[b] += 1.0;
    }
    if (c.offsetRemainMs < REL_SPAN_MS) {
      const u = 1.0 - c.offsetRemainMs / REL_SPAN_MS;
      const b = Math.min(N_ATK_BINS - 1, Math.floor(u * N_ATK_BINS));
      relGain[b] += clamp(c.rmsDb - refRms, -28.0, 8.0);
      relH1H2[b] += clamp(c.h1H2Db - refH12, -15.0, 20.0);
      relPar[b] += clamp(c.bandParDb16[8] - refPar, -24.0, 16.0);
      relCnt[b] += 1.0;
    }
  }
  for (let b = 0; b < N_ATK_BINS; b++) {
    atkGain[b] = atkCnt[b] > 0 ? atkGain[b] / (atkCnt[b] + 1.0) : 0.0;
    atkSlopeHi[b] = atkCnt[b] > 0 ? atkSlopeHi[b] / (atkCnt[b] + 1.0) : 0.0;
    atkH1H2[b] = atkCnt[b] > 0 ? atkH1H2[b] / (atkCnt[b] + 1.0) : 0.0;
    relGain[b] = relCnt[b] > 0 ? relGain[b] / (relCnt[b] + 1.0) : 0.0;
    relH1H2[b] = relCnt[b] > 0 ? relH1H2[b] / (relCnt[b] + 1.0) : 0.0;
    relPar[b] = relCnt[b] > 0 ? relPar[b] / (relCnt[b] + 1.0) : 0.0;
  }
  return {
    attack: { gainDb: atkGain, slopeHiDbOct: atkSlopeHi, h1H2Db: atkH1H2 },
    decay: { gainDb: relGain, h1H2Db: relH1H2, parDb: relPar },
  };
}

/**
 * Extracts a full Orthogonal 6-Layer + Vowel-Progression Conditioned KOE3 v1.1 Object from mono PCM samples.
 */
export function extractWavToKoe3(samples, sr) {
  const erbCenters = buildErbGrid64(sr);
  const anchors = trackPitchAndGciCycles(samples, sr);
  const fftN = 2048;
  const re = new Float64Array(fftN);
  const im = new Float64Array(fftN);

  const erbBins = [];
  for (let b = 0; b < N_ERB64; b++) {
    const fc = erbCenters[b];
    const bw = Math.max(38.0, 24.7 * (4.37e-3 * fc + 1.0));
    const k0 = Math.max(1, Math.floor(((fc - 0.55 * bw) * fftN) / sr));
    const k1 = Math.min(fftN >> 1, Math.ceil(((fc + 0.55 * bw) * fftN) / sr));
    erbBins.push([k0, Math.max(k0, k1)]);
  }

  const cycles = [];
  let prevCycleAmp = 0.0;

  for (let idx = 0; idx < anchors.length; idx++) {
    const anc = anchors[idx];
    const T0 = anc.f0Hz > 0 ? sr / anc.f0Hz : 0.010 * sr;
    const halfW = Math.min(fftN >> 1, Math.max(Math.round(0.008 * sr), Math.round(1.25 * T0)));
    re.fill(0.0);
    im.fill(0.0);

    let winPower = 0.0, normW = 0.0;
    for (let m = -halfW; m < halfW; m++) {
      const sIdx = anc.sampleIdx + m;
      const hw = 0.5 + 0.5 * Math.cos((Math.PI * m) / halfW);
      const v = sIdx >= 0 && sIdx < samples.length ? samples[sIdx] : 0.0;
      const dst = m >= 0 ? m : fftN + m;
      re[dst] = v * hw;
      winPower += v * v * hw;
      normW += hw;
    }
    const rmsLin = Math.sqrt(winPower / Math.max(1e-9, normW));
    const rmsDb = 20.0 * Math.log10(Math.max(1e-5, rmsLin));
    const subharmAlt = anc.voiced > 0.2 && prevCycleAmp > 1e-5
      ? clamp(Math.abs(rmsLin - prevCycleAmp) / (rmsLin + prevCycleAmp), 0.0, 1.0)
      : 0.0;
    if (anc.voiced > 0.2) prevCycleAmp = rmsLin;

    fftRadix2(re, im, false);
    const scale2 = 4.0 / Math.max(1.0, normW * normW);

    const erbEnv64 = new Float64Array(N_ERB64);
    for (let b = 0; b < N_ERB64; b++) {
      const [k0, k1] = erbBins[b];
      let pSum = 0.0;
      for (let k = k0; k <= k1; k++) pSum += (re[k] * re[k] + im[k] * im[k]) * scale2;
      erbEnv64[b] = clamp(10.0 * Math.log10(Math.max(1e-11, pSum / (k1 - k0 + 1))), -100.0, 27.5);
    }

    const gciRelPhase24 = new Float64Array(N_HARM24);
    const groupDelaySlope24 = new Float64Array(N_HARM24);
    const bandParDb16 = new Float64Array(N_PAR16).fill(anc.voiced > 0.2 ? 14.0 : -18.0);
    let h1H2Db = 6.0;
    let harmTiltBaseDb = rmsDb - 8.0;
    let harmTiltSlopeLow = -7.5;
    let harmTiltSlopeHi = -12.0;

    if (anc.voiced > 0.2 && anc.f0Hz >= 72.0) {
      const readBinComplex = (fHz) => {
        const kf = (fHz * fftN) / sr;
        const k0 = Math.floor(kf);
        if (k0 < 1 || k0 + 1 >= (fftN >> 1)) return { pow: 1e-12, db: -110.0, ph: 0.0 };
        const frac = kf - k0;
        const r = re[k0] * (1.0 - frac) + re[k0 + 1] * frac;
        const ii = im[k0] * (1.0 - frac) + im[k0 + 1] * frac;
        const pow = Math.max(1e-12, (r * r + ii * ii) * scale2);
        return { pow, db: 10.0 * Math.log10(pow), ph: Math.atan2(ii, r) };
      };

      const maxH = Math.min(64, Math.floor((0.46 * sr) / anc.f0Hz));
      const hDb = new Float64Array(maxH + 1);
      const hPow = new Float64Array(maxH + 1);
      const vPow = new Float64Array(maxH + 1);

      const c1 = readBinComplex(anc.f0Hz);
      const c2 = readBinComplex(2.0 * anc.f0Hz);
      h1H2Db = clamp(c1.db - c2.db, -20.0, 35.0);
      const phi1 = c1.ph;

      for (let h = 1; h <= maxH; h++) {
        const ch = readBinComplex(h * anc.f0Hz);
        hDb[h] = ch.db;
        hPow[h] = ch.pow;
        const cv = readBinComplex((h + 0.5) * anc.f0Hz);
        vPow[h] = cv.pow;
        if (h <= N_HARM24) {
          const rel = h === 1 ? 0.0 : wrapPi(ch.ph - h * phi1);
          gciRelPhase24[h - 1] = rel;
          groupDelaySlope24[h - 1] = h === 1 ? 0.0 : wrapPi(rel - gciRelPhase24[h - 2]);
        }
      }

      // Layer 2: Harmonic Series Piecewise Spectral Tilt (strictly regressed on harmonic peaks h*F0!)
      let pivSum = 0.0, pivW = 0.0;
      for (let h = 1; h <= maxH; h++) {
        const oct = Math.log2((h * anc.f0Hz) / TILT_PIVOT_HZ);
        const w = Math.exp(-2.0 * oct * oct);
        pivSum += w * hDb[h];
        pivW += w;
      }
      harmTiltBaseDb = pivW > 1e-6 ? pivSum / pivW : rmsDb - 8.0;

      let numLo = 0.0, denLo = 0.0, numHi = 0.0, denHi = 0.0;
      for (let h = 1; h <= maxH; h++) {
        const fh = h * anc.f0Hz;
        const oct = Math.log2(fh / TILT_PIVOT_HZ);
        const dy = hDb[h] - harmTiltBaseDb;
        if (oct <= 0.0) { numLo += oct * dy; denLo += oct * oct; }
        else { numHi += oct * dy; denHi += oct * oct; }
      }
      if (denLo > 0.05) harmTiltSlopeLow = clamp(numLo / denLo, -28.0, 14.0);
      if (denHi > 0.05) harmTiltSlopeHi  = clamp(numHi / denHi, -34.0, 10.0);

      // Layer 3: 16-Band Periodic-to-Aperiodic Ratio (PAR in dB: harmonic peak power vs inter-harmonic valley power!)
      for (let m = 0; m < N_PAR16; m++) {
        const fLoB = erbCenters[m * 4];
        const fHiB = erbCenters[Math.min(N_ERB64 - 1, m * 4 + 3)];
        let pSum = 0.0, aSum = 0.0, cnt = 0;
        for (let h = 1; h <= maxH; h++) {
          const fh = h * anc.f0Hz;
          if (fh >= fLoB - 0.5 * anc.f0Hz && fh <= fHiB + 0.5 * anc.f0Hz) {
            pSum += hPow[h];
            aSum += vPow[h];
            cnt++;
          }
        }
        if (cnt > 0) {
          // Correct for Hann mainlobe leakage floor (~32 dB ceiling)
          const rawRatioDb = 10.0 * Math.log10(Math.max(1e-12, pSum - 0.5 * aSum) / Math.max(1e-12, aSum));
          bandParDb16[m] = clamp(rawRatioDb, -22.0, 38.0);
        } else {
          bandParDb16[m] = m > 0 ? bandParDb16[m - 1] - 1.5 : 18.0;
        }
      }
    } else {
      // Unvoiced spectrum tilt baseline + pure aperiodic PAR (-22 dB => rho_per < 0.006)
      harmTiltBaseDb = interpArrayAtHz(erbCenters, erbEnv64, Math.min(TILT_PIVOT_HZ, 0.42 * sr));
      harmTiltSlopeLow = -4.0;
      harmTiltSlopeHi = -4.0;
      bandParDb16.fill(-22.0);
    }

    // Subtract Layer 2 (Harmonic Series Tilt) -> pure Vocal-Tract Shape V[0..63]
    const tractV64 = new Float64Array(N_ERB64);
    for (let b = 0; b < N_ERB64; b++) {
      tractV64[b] = erbEnv64[b] - evalHarmonicTiltAtHz(erbCenters[b], harmTiltBaseDb, harmTiltSlopeLow, harmTiltSlopeHi);
    }
    // Layer 0 + Layer 1: Smooth Macro Envelope + Frequency-Direction Intensity Differentials (freqRelief64 & freqGrad64)
    const { macroEnv64, freqRelief64, freqGrad64 } = decomposeFrequencyIntensityDiff64(tractV64);
    const { poles, zeros } = fitPolesAndZerosFromRelief(erbCenters, tractV64, sr);

    cycles.push({
      tSec: anc.tSec,
      dtSec: anc.dtSec,
      f0Hz: anc.f0Hz,
      voiced: anc.voiced,
      rmsDb,
      h1H2Db,
      harmTiltBaseDb,
      harmTiltSlopeLow,
      harmTiltSlopeHi,
      erbEnv64,
      macroEnv64,
      freqRelief64,
      freqGrad64,
      bandParDb16,
      poles,
      zeros,
      gciRelPhase24,
      groupDelaySlope24,
      phaseCoherence24: new Float64Array(N_HARM24).fill(anc.voiced > 0.2 ? 0.88 : 0.0),
      subharmAlt,
      f0PhraseSt: 0.0,
      f0SyllMicroSt: 0.0,
      lungIntegral01: 0.0,
      vowelSimplex6: new Float64Array(6).fill(1 / 6),
      vowelProg01: 0.5,
      onsetElapsedMs: 999.0,
      offsetRemainMs: 999.0,
      domVowel: -1,
    });
  }

  // Circular coherence across +/-2 cycles & phrase/micro pitch split
  const voicedF0s = cycles.filter((c) => c.voiced > 0.4 && c.f0Hz > 70).map((c) => c.f0Hz);
  const f0Med = voicedF0s.length ? quantile(voicedF0s, 0.5) : 240.0;
  for (let i = 0; i < cycles.length; i++) {
    const c = cycles[i];
    if (c.voiced > 0.2) {
      for (let h = 0; h < N_HARM24; h++) {
        let cs = 0.0, sn = 0.0, nC = 0;
        for (let d = -2; d <= 2; d++) {
          const j = i + d;
          if (j >= 0 && j < cycles.length && cycles[j].voiced > 0.2) {
            cs += Math.cos(cycles[j].gciRelPhase24[h]);
            sn += Math.sin(cycles[j].gciRelPhase24[h]);
            nC++;
          }
        }
        c.phaseCoherence24[h] = nC >= 2 ? Math.hypot(cs, sn) / nC : 0.88;
      }
    }
    if (c.f0Hz > 70) {
      const stNow = 12.0 * Math.log2(c.f0Hz / f0Med);
      let stSum = 0.0, wSum = 0.0;
      for (let j = Math.max(0, i - 25); j <= Math.min(cycles.length - 1, i + 25); j++) {
        if (cycles[j].f0Hz > 70 && Math.abs(cycles[j].tSec - c.tSec) <= 0.14) {
          stSum += 12.0 * Math.log2(cycles[j].f0Hz / f0Med);
          wSum += 1.0;
        }
      }
      c.f0PhraseSt = wSum > 0 ? stSum / wSum : stNow;
      c.f0SyllMicroSt = stNow - c.f0PhraseSt;
    }
  }

  // Vowel Pentagon + Barycentric Simplex + Intra-Vowel Progression tau in [0, 1]
  const vowelPentagon = buildSpeakerVowelPentagon(cycles);
  for (const c of cycles) {
    if (c.voiced > 0.2) c.vowelSimplex6 = evalVowelBarycentricSimplex(c.poles, vowelPentagon);
  }
  assignVowelProgressionAndSpanTimers(cycles);

  // Events (EVNT)
  const peakRmsDb = cycles.length ? Math.max(...cycles.map((c) => c.rmsDb)) : -12.0;
  const events = [];
  for (let i = 1; i + 1 < cycles.length; i++) {
    const prev = cycles[i - 1], cur = cycles[i];
    if (prev.voiced <= 0.2 && cur.voiced > 0.5 && cur.rmsDb > peakRmsDb - 32.0) {
      let jEnd = i;
      while (jEnd + 1 < cycles.length && jEnd < i + 12 && cycles[jEnd + 1].rmsDb > cycles[jEnd].rmsDb) jEnd++;
      events.push({
        kind: 1, subClass: 0,
        tStartSec: prev.tSec, tPeakSec: cycles[jEnd].tSec, tEndSec: cycles[Math.min(cycles.length - 1, jEnd + 2)].tSec,
        riseMs: Math.max(4.0, (cycles[jEnd].tSec - prev.tSec) * 1000.0),
        decayMs: 0.0,
        hfLagMs: clamp(cur.h1H2Db * 0.6, 0.0, 28.0),
        votMs: prev.rmsDb > peakRmsDb - 36.0 ? Math.max(0.0, (cur.tSec - prev.tSec) * 1000.0) : 0.0,
        centroidHz: cur.poles[1].fHz,
        prominenceDb: cur.rmsDb - prev.rmsDb,
      });
    }
    if (cur.voiced > 0.4 && cycles[i + 1].voiced <= 0.2 && cur.rmsDb > peakRmsDb - 34.0) {
      let jStart = i;
      while (jStart > 0 && i - jStart < 14 && cycles[jStart - 1].rmsDb >= cycles[jStart].rmsDb) jStart--;
      events.push({
        kind: 3, subClass: 0,
        tStartSec: cycles[jStart].tSec, tPeakSec: cur.tSec, tEndSec: cycles[i + 1].tSec,
        riseMs: 0.0,
        decayMs: Math.max(8.0, (cycles[i + 1].tSec - cycles[jStart].tSec) * 1000.0),
        hfLagMs: 0.0, votMs: 0.0,
        centroidHz: cur.poles[0].fHz,
        prominenceDb: cur.h1H2Db - cycles[jStart].h1H2Db,
      });
    }
  }

  // Global Speaker Means (PATL)
  const vCycles = cycles.filter((c) => c.voiced > 0.45 && c.f0Hz > 70 && c.rmsDb > peakRmsDb - 28.0);
  const meanMacroEnv64 = new Float64Array(N_ERB64);
  const meanFreqRelief64 = new Float64Array(N_ERB64);
  const meanBandPar16 = new Float64Array(N_PAR16);
  const relPhase24 = new Float64Array(N_HARM24);
  const coherence24 = new Float64Array(N_HARM24).fill(0.88);

  if (vCycles.length > 0) {
    for (const c of vCycles) {
      for (let b = 0; b < N_ERB64; b++) {
        meanMacroEnv64[b] += c.macroEnv64[b];
        meanFreqRelief64[b] += c.freqRelief64[b];
      }
      for (let m = 0; m < N_PAR16; m++) meanBandPar16[m] += c.bandParDb16[m];
    }
    const invN = 1.0 / vCycles.length;
    for (let b = 0; b < N_ERB64; b++) { meanMacroEnv64[b] *= invN; meanFreqRelief64[b] *= invN; }
    for (let m = 0; m < N_PAR16; m++) meanBandPar16[m] *= invN;
    for (let h = 0; h < N_HARM24; h++) {
      let cs = 0.0, sn = 0.0, cohS = 0.0;
      for (const c of vCycles) {
        cs += Math.cos(c.gciRelPhase24[h]);
        sn += Math.sin(c.gciRelPhase24[h]);
        cohS += c.phaseCoherence24[h];
      }
      relPhase24[h] = h === 0 ? 0.0 : Math.atan2(sn, cs);
      coherence24[h] = cohS * invN;
    }
  }

  const slopeLowMed = vCycles.length ? quantile(vCycles.map((c) => c.harmTiltSlopeLow), 0.5) : -7.5;
  const slopeHiMed  = vCycles.length ? quantile(vCycles.map((c) => c.harmTiltSlopeHi), 0.5) : -12.0;
  const h1H2MedDb   = vCycles.length ? quantile(vCycles.map((c) => c.h1H2Db), 0.5) : 6.0;
  const f0IqrSt = vCycles.length >= 4
    ? 12.0 * Math.log2(Math.max(80, quantile(vCycles.map((c) => c.f0Hz), 0.75)) / Math.max(80, quantile(vCycles.map((c) => c.f0Hz), 0.25)))
    : 3.0;

  const attackDecayProfiles = buildAttackAndDecayProfiles(cycles);
  const vphs = buildVowelPhaseDifferentialTensor(cycles, {
    meanMacroEnv64,
    meanFreqRelief64,
    slopeLowMed,
    slopeHiMed,
    h1H2MedDb,
    meanBandPar16,
    relPhase24,
    vowelPentagon,
  });

  const atlas = {
    f0Stats: {
      f0MedHz: f0Med,
      f0IqrSt: Math.max(0.8, f0IqrSt),
      f0P10Hz: vCycles.length ? quantile(vCycles.map((c) => c.f0Hz), 0.10) : f0Med * 0.88,
      f0P90Hz: vCycles.length ? quantile(vCycles.map((c) => c.f0Hz), 0.90) : f0Med * 1.18,
      microFlutterRmsSt: vCycles.length
        ? Math.sqrt(vCycles.reduce((a, c) => a + c.f0SyllMicroSt * c.f0SyllMicroSt, 0) / vCycles.length)
        : 0.15,
    },
    meanMacroEnv64,
    meanFreqRelief64,
    harmonicTilt: {
      slopeLowMed,
      slopeHiMed,
      h1H2MedDb,
    },
    meanBandPar16,
    phasePortrait: {
      relPhase24,
      coherence24,
    },
    attackDecayProfiles,
    vowelPentagon,
  };

  return {
    magic: KOE3_MAGIC,
    version: KOE3_VERSION,
    sampleRate: sr,
    totalSamples: samples.length,
    erbCenters,
    atlas,
    vphs,
    cycles,
    events,
  };
}

/**
 * Reconstructs total 64-band log power E_tot[0..63] from the factored layers of one cycle:
 *   E_tot[b] = macroEnv64[b] + freqRelief64[b] + L_harm(f_b; harmTiltBaseDb, harmTiltSlopeLow, harmTiltSlopeHi)
 */
export function composeCycleTotalEnvelope64(erbCenters, c, out = new Float64Array(N_ERB64)) {
  for (let b = 0; b < N_ERB64; b++) {
    out[b] = c.macroEnv64[b] + c.freqRelief64[b] + evalHarmonicTiltAtHz(erbCenters[b], c.harmTiltBaseDb, c.harmTiltSlopeLow, c.harmTiltSlopeHi);
  }
  return out;
}

/**
 * Lightweight Pitch-Synchronous Orthogonal Multi-Layer Renderer: KOE3 -> Float32Array PCM.
 * Strictly partitions total power P_tot(f) into Periodic Harmonics (rho_m * P_tot) and Aperiodic Noise ((1 - rho_m) * P_tot)!
 */
export function renderKoe3ToWav(koe3, opts = {}) {
  const sr = opts.sampleRate ?? koe3.sampleRate;
  const totalSamples = Math.max(1, Math.round((koe3.totalSamples / koe3.sampleRate) * sr));
  const out = new Float32Array(totalSamples);
  const erbCenters = koe3.erbCenters || buildErbGrid64(sr);

  const fftN = 1024;
  const nRe = new Float64Array(fftN);
  const nIm = new Float64Array(fftN);
  let rng = 0x2026c0e3 >>> 0;
  const nextUniformPhase = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return -Math.PI + (2.0 * Math.PI * rng) / 4294967296.0;
  };

  let runningPhi1 = 0.0;
  const driftPhase = new Float64Array(64);
  const envBuf = new Float64Array(N_ERB64);
  const parCenters = new Float64Array(N_PAR16);
  for (let m = 0; m < N_PAR16; m++) parCenters[m] = 0.5 * (erbCenters[m * 4] + erbCenters[Math.min(N_ERB64 - 1, m * 4 + 3)]);

  for (let idx = 0; idx < koe3.cycles.length; idx++) {
    const c = koe3.cycles[idx];
    const centerIdx = Math.round(c.tSec * sr);
    composeCycleTotalEnvelope64(erbCenters, c, envBuf);

    if (c.voiced > 0.25 && c.f0Hz >= 70.0) {
      const T0 = sr / c.f0Hz;
      const halfW = Math.max(16, Math.round(T0)); // 2-period Hann COLA kernel
      runningPhi1 = wrapPi(runningPhi1 + 2.0 * Math.PI * c.f0Hz * c.dtSec);

      const maxH = Math.min(56, Math.floor((0.465 * sr) / c.f0Hz));
      const hAmps = new Float64Array(maxH + 1);
      const hRelPhases = new Float64Array(maxH + 1);
      const altScale = 1.0 + ((idx & 1) === 0 ? 0.35 : -0.35) * clamp(c.subharmAlt, 0.0, 0.45);

      let totalHarmaperPow = 0.0;
      let periodicShareWeighted = 0.0;

      for (let h = 1; h <= maxH; h++) {
        const fh = h * c.f0Hz;
        let totDb = interpArrayAtHz(erbCenters, envBuf, fh);
        if (h === 1) {
          const db2 = interpArrayAtHz(erbCenters, envBuf, Math.min(0.46 * sr, 2.0 * c.f0Hz));
          totDb = 0.5 * totDb + 0.5 * (db2 + c.h1H2Db);
        }
        const totPow = Math.pow(10.0, totDb / 10.0);
        const parDb = interpArrayAtHz(parCenters, c.bandParDb16, fh);
        const rhoPer = 1.0 / (1.0 + Math.pow(10.0, -parDb / 10.0)); // Exact periodic power fraction in (0, 1)!
        const perPow = rhoPer * totPow;
        hAmps[h] = Math.sqrt(2.0 * perPow) * altScale;
        totalHarmaperPow += totPow;
        periodicShareWeighted += perPow;

        const relPsi = h <= N_HARM24 ? c.gciRelPhase24[h - 1] : c.gciRelPhase24[N_HARM24 - 1];
        const coh = h <= N_HARM24 ? c.phaseCoherence24[h - 1] : 0.45;
        driftPhase[h] = wrapPi(0.75 * driftPhase[h] + 0.25 * nextUniformPhase());
        hRelPhases[h] = relPsi + Math.sqrt(Math.max(0.0, 1.0 - coh * coh)) * driftPhase[h];
      }

      const targetRms = Math.pow(10.0, c.rmsDb / 20.0);
      const gainFix = clamp(targetRms / Math.sqrt(Math.max(1e-12, totalHarmaperPow)), 0.15, 6.5);
      const w0 = (2.0 * Math.PI * c.f0Hz) / sr;

      for (let m = -halfW; m < halfW; m++) {
        const dst = centerIdx + m;
        if (dst < 0 || dst >= totalSamples) continue;
        const hw = 0.5 + 0.5 * Math.cos((Math.PI * m) / halfW);
        let s = 0.0;
        const baseTh = w0 * m;
        for (let h = 1; h <= maxH; h++) {
          s += hAmps[h] * Math.cos(h * baseTh + hRelPhases[h]);
        }
        out[dst] += s * gainFix * hw;
      }

      // Aperiodic component on voiced cycle: exact (1 - rho_m) * P_tot(f) spectral-shaped noise!
      const aperShare = 1.0 - periodicShareWeighted / Math.max(1e-12, totalHarmaperPow);
      if (aperShare > 0.002) {
        nRe.fill(0.0);
        nIm.fill(0.0);
        const maxK = Math.floor(0.465 * fftN);
        for (let k = 2; k < maxK; k++) {
          const fk = (k * sr) / fftN;
          const totPow = Math.pow(10.0, interpArrayAtHz(erbCenters, envBuf, fk) / 10.0);
          const parDb = interpArrayAtHz(parCenters, c.bandParDb16, fk);
          const rhoPer = 1.0 / (1.0 + Math.pow(10.0, -parDb / 10.0));
          const mag = Math.sqrt(Math.max(0.0, (1.0 - rhoPer) * totPow));
          const ph = nextUniformPhase();
          nRe[k] = mag * Math.cos(ph);
          nIm[k] = mag * Math.sin(ph);
          nRe[fftN - k] = nRe[k];
          nIm[fftN - k] = -nIm[k];
        }
        fftRadix2(nRe, nIm, true);
        let tdSq = 0.0;
        const nhW = Math.min(fftN >> 1, halfW);
        for (let m = -nhW; m < nhW; m++) {
          const v = nRe[m >= 0 ? m : fftN + m];
          tdSq += v * v;
        }
        const wantAperRms = targetRms * Math.sqrt(clamp(aperShare, 0.0, 1.0));
        const gN = tdSq > 1e-12 ? clamp(wantAperRms / Math.sqrt(tdSq / (2 * nhW)), 0.0, 6.0) : 0.0;
        for (let m = -nhW; m < nhW; m++) {
          const dst = centerIdx + m;
          if (dst < 0 || dst >= totalSamples) continue;
          const hw = 0.5 + 0.5 * Math.cos((Math.PI * m) / nhW);
          out[dst] += nRe[m >= 0 ? m : fftN + m] * gN * hw;
        }
      }
    } else {
      // Pure unvoiced cycle
      const hopSamples = Math.max(16, Math.round(c.dtSec * sr));
      const halfW = Math.min(fftN >> 1, hopSamples);
      nRe.fill(0.0);
      nIm.fill(0.0);
      const maxK = Math.floor(0.465 * fftN);
      for (let k = 2; k < maxK; k++) {
        const fk = (k * sr) / fftN;
        const mag = Math.pow(10.0, interpArrayAtHz(erbCenters, envBuf, fk) / 20.0);
        const ph = nextUniformPhase();
        nRe[k] = mag * Math.cos(ph);
        nIm[k] = mag * Math.sin(ph);
        nRe[fftN - k] = nRe[k];
        nIm[fftN - k] = -nIm[k];
      }
      fftRadix2(nRe, nIm, true);
      const targetRms = Math.pow(10.0, c.rmsDb / 20.0);
      let tdSq = 0.0;
      for (let m = -halfW; m < halfW; m++) {
        const v = nRe[m >= 0 ? m : fftN + m];
        tdSq += v * v;
      }
      const g = tdSq > 1e-12 ? clamp(targetRms / Math.sqrt(tdSq / (2 * halfW)), 0.0, 8.0) : 0.0;
      for (let m = -halfW; m < halfW; m++) {
        const dst = centerIdx + m;
        if (dst < 0 || dst >= totalSamples) continue;
        const hw = 0.5 + 0.5 * Math.cos((Math.PI * m) / halfW);
        out[dst] += nRe[m >= 0 ? m : fftN + m] * g * hw;
      }
    }
  }

  return out;
}

/**
 * Orthogonal Layer-by-Layer Swap & Persona Transplant Operator (`swapKoe3Layers` / `transplantKoe3Persona`).
 *
 * Each physical layer can be swapped INDEPENDENTLY (`0.0` = keep Target B, `1.0` = swap Donor A):
 *   - `meanEnvelope`      : Mean macro vocal-tract envelope (`meanMacroEnv64`)
 *   - `freqIntensityDiff` : Frequency-direction intensity diffs / peak-valley relief (`freqRelief64` & `freqGrad64`)
 *   - `harmonicTilt`      : Harmonic series spectral tilt (`harmTiltSlopeLow`, `harmTiltSlopeHi`, `h1H2Db`)
 *   - `bandPeriodicRatio` : 16-band periodic-to-aperiodic ratio (`bandParDb16`)
 *   - `relativePhase`     : Fundamental-referenced relative harmonic phase (`gciRelPhase24` & `phaseCoherence24`)
 *   - `attackDecay`       : Temporal onset attack (0..64ms) & offset decay (80..0ms) curves
 *   - `vowelPentagon`     : Horizontal frequency-axis warp between 5-vowel+N pentagons (optional)
 *   - `pitch`             : F0 median, IQR & micro-flutter retargeting with GCI period relocking (optional)
 *   - `conditioned`       : If true (default), includes `(vowel v, progression tau in [0,1])` conditioned differentials from `VPHS`!
 */
export function swapKoe3Layers(targetB, donorA, opts = {}) {
  const atB = targetB.atlas;
  const atA = donorA.atlas;
  const useCond = opts.conditioned !== false && Boolean(donorA.vphs && targetB.vphs);

  const wMean  = clamp(opts.meanEnvelope ?? 0.0, 0.0, 1.0);
  const wDiff  = clamp(opts.freqIntensityDiff ?? 0.0, 0.0, 1.0);
  const wTilt  = clamp(opts.harmonicTilt ?? 0.0, 0.0, 1.0);
  const wPar   = clamp(opts.bandPeriodicRatio ?? 0.0, 0.0, 1.0);
  const wPhase = clamp(opts.relativePhase ?? 0.0, 0.0, 1.0);
  const wAtk   = clamp(opts.attackDecay ?? 0.0, 0.0, 1.0);
  const wVowel = clamp(opts.vowelPentagon ?? 0.0, 0.0, 1.0);
  const wPitch = clamp(opts.pitch ?? 0.0, 0.0, 1.0);

  const erbCenters = targetB.erbCenters || buildErbGrid64(targetB.sampleRate);
  const f0MedB = Math.max(80.0, atB.f0Stats.f0MedHz);
  const f0MedA = Math.max(80.0, atA.f0Stats.f0MedHz);
  const iqrRatio = clamp(atA.f0Stats.f0IqrSt / Math.max(0.8, atB.f0Stats.f0IqrSt), 0.45, 2.2);
  const flutterRatio = clamp(atA.f0Stats.microFlutterRmsSt / Math.max(0.05, atB.f0Stats.microFlutterRmsSt), 0.4, 2.4);

  const mappedCycles = targetB.cycles.map((c) => {
    const macroEnv64 = Float64Array.from(c.macroEnv64);
    const freqRelief64 = Float64Array.from(c.freqRelief64);
    const bandParDb16 = Float64Array.from(c.bandParDb16);
    const gciRelPhase24 = Float64Array.from(c.gciRelPhase24);
    const phaseCoherence24 = Float64Array.from(c.phaseCoherence24);
    const poles = c.poles.map((p) => ({ ...p }));
    const zeros = c.zeros.map((z) => ({ ...z }));

    let f0New = c.f0Hz;
    let rmsDbNew = c.rmsDb;
    let slopeLowNew = c.harmTiltSlopeLow;
    let slopeHiNew = c.harmTiltSlopeHi;
    let h1H2New = c.h1H2Db;

    if (c.voiced > 0.25 && c.f0Hz > 70.0) {
      const condA = useCond ? evalConditionedVowelPhaseDiff(donorA.vphs, c.vowelSimplex6, c.vowelProg01) : null;
      const condB = useCond ? evalConditionedVowelPhaseDiff(targetB.vphs, c.vowelSimplex6, c.vowelProg01) : null;

      // 0. Mean Macro Spectral Envelope (+ vowel-phase conditioned macro motion if enabled)
      if (wMean > 0.0) {
        for (let b = 0; b < N_ERB64; b++) {
          const dGlobal = atA.meanMacroEnv64[b] - atB.meanMacroEnv64[b];
          const dCond = useCond ? condA.dMacroEnv64[b] - condB.dMacroEnv64[b] : 0.0;
          macroEnv64[b] += wMean * (dGlobal + dCond);
        }
      }

      // Optional horizontal Vowel-Pentagon Frequency Warp (keeps Japanese vowel identity invariant!)
      if (wVowel > 0.0) {
        let dF1 = 0.0, dF2 = 0.0, dF3 = 0.0;
        for (let v = 0; v < 6; v++) {
          const uv = c.vowelSimplex6[v];
          dF1 += uv * (atA.vowelPentagon[v].f1 - atB.vowelPentagon[v].f1);
          dF2 += uv * (atA.vowelPentagon[v].f2 - atB.vowelPentagon[v].f2);
          dF3 += uv * (atA.vowelPentagon[v].f3 - atB.vowelPentagon[v].f3);
        }
        if (useCond) {
          dF1 += condA.dFormants3[0] - condB.dFormants3[0];
          dF2 += condA.dFormants3[1] - condB.dFormants3[1];
          dF3 += condA.dFormants3[2] - condB.dFormants3[2];
        }
        const oldF2 = poles[1].fHz;
        poles[0].fHz = clamp(poles[0].fHz + wVowel * dF1, 200.0, 1080.0);
        poles[1].fHz = clamp(poles[1].fHz + wVowel * dF2, 700.0, 3250.0);
        poles[2].fHz = clamp(poles[2].fHz + wVowel * dF3, 2000.0, 4100.0);
        const warpRatio = clamp(poles[1].fHz / Math.max(400.0, oldF2), 0.75, 1.35);
        const srcRelief = Float64Array.from(freqRelief64);
        for (let b = 0; b < N_ERB64; b++) {
          if (erbCenters[b] <= 2600.0) {
            freqRelief64[b] = interpArrayAtHz(erbCenters, srcRelief, erbCenters[b] / warpRatio);
          }
        }
      }

      // 1. Frequency-Direction Intensity Differentials (Peak-Valley Relief & dV/df)
      if (wDiff > 0.0) {
        for (let b = 0; b < N_ERB64; b++) {
          const dGlobal = atA.meanFreqRelief64[b] - atB.meanFreqRelief64[b];
          const dCond = useCond ? condA.dFreqRelief64[b] - condB.dFreqRelief64[b] : 0.0;
          freqRelief64[b] += wDiff * (dGlobal + dCond);
        }
      }

      // 2. Harmonic Series Spectral Tilt (Low/High piecewise slope & H1-H2)
      if (wTilt > 0.0) {
        slopeLowNew += wTilt * ((atA.harmonicTilt.slopeLowMed - atB.harmonicTilt.slopeLowMed) + (useCond ? condA.dSlopeLow - condB.dSlopeLow : 0.0));
        slopeHiNew  += wTilt * ((atA.harmonicTilt.slopeHiMed - atB.harmonicTilt.slopeHiMed)   + (useCond ? condA.dSlopeHi - condB.dSlopeHi : 0.0));
        h1H2New     += wTilt * ((atA.harmonicTilt.h1H2MedDb - atB.harmonicTilt.h1H2MedDb)     + (useCond ? condA.dH1H2 - condB.dH1H2 : 0.0));
      }

      // 3. Band-Wise Periodic-to-Aperiodic Ratio (16-Band PAR in dB — preserves total energy E_tot!)
      if (wPar > 0.0) {
        for (let m = 0; m < N_PAR16; m++) {
          const dGlobal = atA.meanBandPar16[m] - atB.meanBandPar16[m];
          const dCond = useCond ? condA.dBandPar16[m] - condB.dBandPar16[m] : 0.0;
          bandParDb16[m] = clamp(bandParDb16[m] + wPar * (dGlobal + dCond), -22.0, 38.0);
        }
      }

      // 4. Fundamental-Referenced Relative Harmonic Phase (psi_h = phi_h - h*phi_1)
      if (wPhase > 0.0) {
        for (let h = 0; h < N_HARM24; h++) {
          const targetPsiA = wrapPi(atA.phasePortrait.relPhase24[h] + (useCond ? condA.dRelPhase24[h] : 0.0));
          const targetPsiB = wrapPi(atB.phasePortrait.relPhase24[h] + (useCond ? condB.dRelPhase24[h] : 0.0));
          const deltaPsi = wrapPi(targetPsiA - targetPsiB);
          gciRelPhase24[h] = h === 0 ? 0.0 : wrapPi(gciRelPhase24[h] + wPhase * deltaPsi);
          phaseCoherence24[h] = clamp(
            phaseCoherence24[h] + wPhase * (atA.phasePortrait.coherence24[h] - atB.phasePortrait.coherence24[h]),
            0.0,
            1.0
          );
        }
      }

      // 5. Attack & Decay Temporal Characteristics (De-apply B's boundary curve, apply A's boundary curve!)
      if (wAtk > 0.0) {
        if (c.onsetElapsedMs < ATK_SPAN_MS) {
          const uOn = c.onsetElapsedMs / ATK_SPAN_MS;
          const dG = interpProfile8(atA.attackDecayProfiles.attack.gainDb, uOn) - interpProfile8(atB.attackDecayProfiles.attack.gainDb, uOn);
          const dS = interpProfile8(atA.attackDecayProfiles.attack.slopeHiDbOct, uOn) - interpProfile8(atB.attackDecayProfiles.attack.slopeHiDbOct, uOn);
          const dH = interpProfile8(atA.attackDecayProfiles.attack.h1H2Db, uOn) - interpProfile8(atB.attackDecayProfiles.attack.h1H2Db, uOn);
          rmsDbNew = clamp(rmsDbNew + wAtk * dG, -95.0, 6.0);
          slopeHiNew += wAtk * dS;
          h1H2New += wAtk * dH;
        }
        if (c.offsetRemainMs < REL_SPAN_MS) {
          const uOff = 1.0 - c.offsetRemainMs / REL_SPAN_MS;
          const dG = interpProfile8(atA.attackDecayProfiles.decay.gainDb, uOff) - interpProfile8(atB.attackDecayProfiles.decay.gainDb, uOff);
          const dH = interpProfile8(atA.attackDecayProfiles.decay.h1H2Db, uOff) - interpProfile8(atB.attackDecayProfiles.decay.h1H2Db, uOff);
          const dP = interpProfile8(atA.attackDecayProfiles.decay.parDb, uOff) - interpProfile8(atB.attackDecayProfiles.decay.parDb, uOff);
          rmsDbNew = clamp(rmsDbNew + wAtk * dG, -95.0, 6.0);
          h1H2New += wAtk * dH;
          for (let m = 4; m < N_PAR16; m++) bandParDb16[m] = clamp(bandParDb16[m] + wAtk * dP, -22.0, 38.0);
        }
      }

      // Pitch baseline & modulation transplant
      if (wPitch > 0.0) {
        const phraseScaled = c.f0PhraseSt * ((1.0 - wPitch) + wPitch * iqrRatio);
        const microScaled = c.f0SyllMicroSt * ((1.0 - wPitch) + wPitch * flutterRatio);
        const baseMed = f0MedB * Math.pow(f0MedA / f0MedB, wPitch);
        f0New = clamp(baseMed * Math.pow(2.0, (phraseScaled + microScaled) / 12.0), 72.0, 560.0);
      }
    }

    // Recompute frequency-axis 1st difference freqGrad64 consistently with updated macro + relief!
    const freqGrad64 = new Float64Array(N_ERB64);
    for (let b = 1; b < N_ERB64; b++) {
      freqGrad64[b] = (macroEnv64[b] + freqRelief64[b]) - (macroEnv64[b - 1] + freqRelief64[b - 1]);
    }
    const erbEnv64 = composeCycleTotalEnvelope64(erbCenters, {
      macroEnv64,
      freqRelief64,
      harmTiltBaseDb: c.harmTiltBaseDb,
      harmTiltSlopeLow: slopeLowNew,
      harmTiltSlopeHi: slopeHiNew,
    });

    return {
      ...c,
      f0Hz: f0New,
      rmsDb: rmsDbNew,
      h1H2Db: h1H2New,
      harmTiltSlopeLow: slopeLowNew,
      harmTiltSlopeHi: slopeHiNew,
      macroEnv64,
      freqRelief64,
      freqGrad64,
      erbEnv64,
      bandParDb16,
      gciRelPhase24,
      phaseCoherence24,
      poles,
      zeros,
    };
  });

  // If pitch remained unchanged (wPitch === 0), preserve exact GCI cycle timestamps 1:1 for pure single-layer comparison!
  let finalCycles = mappedCycles;
  if (wPitch > 0.001 && mappedCycles.length > 0) {
    finalCycles = [];
    let tCursor = mappedCycles[0].tSec;
    const tEnd = mappedCycles[mappedCycles.length - 1].tSec;
    let ptr = 0;
    while (tCursor <= tEnd + 1e-6) {
      while (ptr + 1 < mappedCycles.length && mappedCycles[ptr + 1].tSec <= tCursor) ptr++;
      const cur = mappedCycles[ptr];
      const dt = cur.voiced > 0.25 && cur.f0Hz >= 70.0 ? 1.0 / cur.f0Hz : cur.dtSec;
      finalCycles.push({ ...cur, tSec: tCursor, dtSec: dt });
      tCursor += Math.max(0.0018, dt);
    }
  }

  return {
    ...targetB,
    cycles: finalCycles,
  };
}

/**
 * Full Persona Transplant convenience wrapper enabling all orthogonal layers + vowel-phase conditioning.
 */
export function transplantKoe3Persona(targetB, donorA, dials = {}) {
  return swapKoe3Layers(targetB, donorA, {
    meanEnvelope: dials.meanEnvelope ?? 0.5,
    freqIntensityDiff: dials.freqIntensityDiff ?? 1.0,
    harmonicTilt: dials.harmonicTilt ?? 1.0,
    bandPeriodicRatio: dials.bandPeriodicRatio ?? 1.0,
    relativePhase: dials.relativePhase ?? 1.0,
    attackDecay: dials.attackDecay ?? 1.0,
    vowelPentagon: dials.vowelPentagon ?? 1.0,
    pitch: dials.pitch ?? 1.0,
    conditioned: dials.conditioned !== false,
  });
}

/**
 * Binary Serializer & Deserializer (`KOE3` v1.1: Header + `PATL` + `VPHS` + `GCYC` + `EVNT`).
 */
export function encodeKoe3Binary(koe3) {
  const nCyc = koe3.cycles.length;
  const nEvt = koe3.events.length;
  const patlBytes = 4 * (8 + 6 * 3 + 2 * N_ERB64 + N_PAR16 + 2 * N_HARM24 + 6 * N_ATK_BINS);
  const vphsCellBytes = 176; // 64 (dMacro i8) + 64 (dRelief i8) + 16 (dPar i8) + 24 (dPhase i8) + 8 (slopes/dF)
  const vphsBytes = 6 * N_PROG5 * vphsCellBytes;
  const gcycRecBytes = 256;
  const evntRecBytes = 40;
  const totalBytes = 32 + (8 + patlBytes) + (8 + vphsBytes) + (8 + nCyc * gcycRecBytes) + (8 + nEvt * evntRecBytes);

  const buf = new ArrayBuffer(totalBytes);
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  let off = 0;

  const writeTag = (tag) => {
    for (let i = 0; i < 4; i++) u8[off + i] = tag.charCodeAt(i);
    off += 4;
  };

  writeTag(KOE3_MAGIC);
  dv.setUint16(off, KOE3_VERSION, true); off += 2;
  dv.setUint16(off, 0x003f, true); off += 2;
  dv.setUint32(off, koe3.sampleRate >>> 0, true); off += 4;
  dv.setUint32(off, koe3.totalSamples >>> 0, true); off += 4;
  dv.setUint32(off, nCyc >>> 0, true); off += 4;
  dv.setUint32(off, nEvt >>> 0, true); off += 4;
  dv.setUint16(off, N_ERB64, true); off += 2;
  dv.setUint16(off, N_HARM24, true); off += 2;
  dv.setUint16(off, N_PAR16, true); off += 2;
  dv.setUint16(off, N_PROG5, true); off += 2;

  // Chunk 1: PATL
  writeTag("PATL");
  dv.setUint32(off, patlBytes, true); off += 4;
  const p0 = off;
  const at = koe3.atlas;
  const wrF = (v) => { dv.setFloat32(off, v, true); off += 4; };
  wrF(at.f0Stats.f0MedHz); wrF(at.f0Stats.f0IqrSt); wrF(at.f0Stats.f0P10Hz); wrF(at.f0Stats.f0P90Hz); wrF(at.f0Stats.microFlutterRmsSt);
  wrF(at.harmonicTilt.slopeLowMed); wrF(at.harmonicTilt.slopeHiMed); wrF(at.harmonicTilt.h1H2MedDb);
  for (let v = 0; v < 6; v++) { wrF(at.vowelPentagon[v].f1); wrF(at.vowelPentagon[v].f2); wrF(at.vowelPentagon[v].f3); }
  for (let b = 0; b < N_ERB64; b++) wrF(at.meanMacroEnv64[b]);
  for (let b = 0; b < N_ERB64; b++) wrF(at.meanFreqRelief64[b]);
  for (let m = 0; m < N_PAR16; m++) wrF(at.meanBandPar16[m]);
  for (let h = 0; h < N_HARM24; h++) wrF(at.phasePortrait.relPhase24[h]);
  for (let h = 0; h < N_HARM24; h++) wrF(at.phasePortrait.coherence24[h]);
  for (let k = 0; k < N_ATK_BINS; k++) {
    wrF(at.attackDecayProfiles.attack.gainDb[k]);
    wrF(at.attackDecayProfiles.attack.slopeHiDbOct[k]);
    wrF(at.attackDecayProfiles.attack.h1H2Db[k]);
    wrF(at.attackDecayProfiles.decay.gainDb[k]);
    wrF(at.attackDecayProfiles.decay.h1H2Db[k]);
    wrF(at.attackDecayProfiles.decay.parDb[k]);
  }
  if (off !== p0 + patlBytes) throw new Error("PATL layout mismatch");

  // Chunk 2: VPHS (30 cells x 176 B)
  writeTag("VPHS");
  dv.setUint32(off, vphsBytes, true); off += 4;
  for (let v = 0; v < 6; v++) {
    for (let p = 0; p < N_PROG5; p++) {
      const c0 = off;
      const cell = koe3.vphs[v][p];
      for (let b = 0; b < N_ERB64; b++) dv.setInt8(off++, Math.round(clamp(cell.dMacroEnv64[b] * 4.0, -127, 127)));
      for (let b = 0; b < N_ERB64; b++) dv.setInt8(off++, Math.round(clamp(cell.dFreqRelief64[b] * 4.0, -127, 127)));
      for (let m = 0; m < N_PAR16; m++) dv.setInt8(off++, Math.round(clamp(cell.dBandPar16[m] * 4.0, -127, 127)));
      for (let h = 0; h < N_HARM24; h++) dv.setInt8(off++, Math.round((wrapPi(cell.dRelPhase24[h]) / Math.PI) * 127));
      dv.setInt16(off, Math.round(clamp(cell.dSlopeLow * 100, -32767, 32767)), true); off += 2;
      dv.setInt16(off, Math.round(clamp(cell.dSlopeHi * 100, -32767, 32767)), true); off += 2;
      dv.setInt16(off, Math.round(clamp(cell.dH1H2 * 100, -32767, 32767)), true); off += 2;
      dv.setInt16(off, Math.round(clamp(cell.dFormants3[1], -32767, 32767)), true); off += 2;
      off = c0 + vphsCellBytes;
    }
  }

  // Chunk 3: GCYC (256 B / cycle)
  writeTag("GCYC");
  dv.setUint32(off, nCyc * gcycRecBytes, true); off += 4;
  for (let i = 0; i < nCyc; i++) {
    const r0 = off;
    const c = koe3.cycles[i];
    dv.setFloat32(off, c.tSec, true); off += 4;
    dv.setFloat32(off, c.dtSec, true); off += 4;
    dv.setFloat32(off, c.f0Hz, true); off += 4;
    u8[off++] = Math.round(clamp(c.voiced, 0, 1) * 255);
    u8[off++] = Math.round(clamp(c.subharmAlt, 0, 1) * 255);
    u8[off++] = Math.round(clamp(c.vowelProg01, 0, 1) * 255);
    u8[off++] = (c.domVowel + 1) & 255;
    dv.setInt16(off, Math.round(c.rmsDb * 100), true); off += 2;
    dv.setInt16(off, Math.round(c.h1H2Db * 100), true); off += 2;
    dv.setInt16(off, Math.round(c.harmTiltBaseDb * 100), true); off += 2;
    dv.setInt16(off, Math.round(c.harmTiltSlopeLow * 100), true); off += 2;
    dv.setInt16(off, Math.round(c.harmTiltSlopeHi * 100), true); off += 2;
    dv.setUint16(off, Math.round(clamp(c.onsetElapsedMs, 0, 6553)), true); off += 2;
    dv.setUint16(off, Math.round(clamp(c.offsetRemainMs, 0, 6553)), true); off += 2;
    dv.setInt16(off, Math.round(clamp(c.f0PhraseSt * 100, -32767, 32767)), true); off += 2;
    dv.setInt16(off, Math.round(clamp(c.f0SyllMicroSt * 100, -32767, 32767)), true); off += 2;

    for (let b = 0; b < N_ERB64; b++) dv.setInt8(off++, Math.round(clamp(c.macroEnv64[b] * 2.0, -127, 127)));
    for (let b = 0; b < N_ERB64; b++) dv.setInt8(off++, Math.round(clamp(c.freqRelief64[b] * 4.0, -127, 127)));
    for (let m = 0; m < N_PAR16; m++) dv.setInt8(off++, Math.round(clamp(c.bandParDb16[m] * 3.0, -127, 127)));
    for (let h = 0; h < N_HARM24; h++) dv.setInt8(off++, Math.round((wrapPi(c.gciRelPhase24[h]) / Math.PI) * 127));
    for (let h = 0; h < N_HARM24; h++) u8[off++] = Math.round(clamp(c.phaseCoherence24[h], 0, 1) * 255);
    for (let p = 0; p < 6; p++) { dv.setUint16(off, Math.round(clamp(c.poles[p].fHz, 0, 65535)), true); off += 2; }
    for (let v = 0; v < 6; v++) u8[off++] = Math.round(clamp(c.vowelSimplex6[v], 0, 1) * 255);
    off = r0 + gcycRecBytes;
  }

  // Chunk 4: EVNT
  writeTag("EVNT");
  dv.setUint32(off, nEvt * evntRecBytes, true); off += 4;
  for (let i = 0; i < nEvt; i++) {
    const r0 = off;
    const e = koe3.events[i];
    u8[off++] = e.kind & 255; u8[off++] = e.subClass & 255; dv.setUint16(off, 0, true); off += 2;
    dv.setFloat32(off, e.tStartSec, true); dv.setFloat32(off + 4, e.tPeakSec, true); dv.setFloat32(off + 8, e.tEndSec, true);
    dv.setFloat32(off + 12, e.riseMs, true); dv.setFloat32(off + 16, e.decayMs, true); dv.setFloat32(off + 20, e.hfLagMs, true);
    dv.setFloat32(off + 24, e.votMs, true); dv.setFloat32(off + 28, e.centroidHz, true); dv.setFloat32(off + 32, e.prominenceDb, true);
    off = r0 + evntRecBytes;
  }

  return new Uint8Array(buf);
}

export function decodeKoe3Binary(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const magic = String.fromCharCode(u8[0], u8[1], u8[2], u8[3]);
  if (magic !== KOE3_MAGIC) throw new Error(`Invalid KOE3 magic: ${magic}`);
  const version = dv.getUint16(4, true);
  const sampleRate = dv.getUint32(8, true);
  const totalSamples = dv.getUint32(12, true);
  const nCycles = dv.getUint32(16, true);
  const nEvents = dv.getUint32(20, true);
  const erbCenters = buildErbGrid64(sampleRate);

  let off = 32;
  let atlas = null;
  let vphs = null;
  const cycles = [];
  const events = [];

  while (off + 8 <= u8.byteLength) {
    const tag = String.fromCharCode(u8[off], u8[off + 1], u8[off + 2], u8[off + 3]);
    const chunkLen = dv.getUint32(off + 4, true);
    const bodyStart = off + 8;

    if (tag === "PATL") {
      let p = bodyStart;
      const rdF = () => {
        if (p + 4 > bodyStart + chunkLen) throw new Error("Incomplete PATL, re-extract from source WAV");
        const v = dv.getFloat32(p, true); p += 4; return v; };
      const f0Stats = { f0MedHz: rdF(), f0IqrSt: rdF(), f0P10Hz: rdF(), f0P90Hz: rdF(), microFlutterRmsSt: rdF() };
      const harmonicTilt = { slopeLowMed: rdF(), slopeHiMed: rdF(), h1H2MedDb: rdF() };
      const vowelPentagon = VOWEL_LABELS.map((label) => ({ label, f1: rdF(), f2: rdF(), f3: rdF() }));
      const meanMacroEnv64 = new Float64Array(N_ERB64);
      const meanFreqRelief64 = new Float64Array(N_ERB64);
      const meanBandPar16 = new Float64Array(N_PAR16);
      const relPhase24 = new Float64Array(N_HARM24);
      const coherence24 = new Float64Array(N_HARM24);
      for (let b = 0; b < N_ERB64; b++) meanMacroEnv64[b] = rdF();
      for (let b = 0; b < N_ERB64; b++) meanFreqRelief64[b] = rdF();
      for (let m = 0; m < N_PAR16; m++) meanBandPar16[m] = rdF();
      for (let h = 0; h < N_HARM24; h++) relPhase24[h] = rdF();
      for (let h = 0; h < N_HARM24; h++) coherence24[h] = rdF();
      const attack = { gainDb: new Float64Array(N_ATK_BINS), slopeHiDbOct: new Float64Array(N_ATK_BINS), h1H2Db: new Float64Array(N_ATK_BINS) };
      const decay  = { gainDb: new Float64Array(N_ATK_BINS), h1H2Db: new Float64Array(N_ATK_BINS), parDb: new Float64Array(N_ATK_BINS) };
      for (let k = 0; k < N_ATK_BINS; k++) {
        attack.gainDb[k] = rdF(); attack.slopeHiDbOct[k] = rdF(); attack.h1H2Db[k] = rdF();
        decay.gainDb[k] = rdF(); decay.h1H2Db[k] = rdF(); decay.parDb[k] = rdF();
      }
      atlas = { f0Stats, harmonicTilt, vowelPentagon, meanMacroEnv64, meanFreqRelief64, meanBandPar16, phasePortrait: { relPhase24, coherence24 }, attackDecayProfiles: { attack, decay } };
    } else if (tag === "VPHS") {
      vphs = Array.from({ length: 6 }, (_, v) =>
        Array.from({ length: N_PROG5 }, (__, pr) => {
          let p = bodyStart + (v * N_PROG5 + pr) * 176;
          const dMacroEnv64 = new Float64Array(N_ERB64);
          const dFreqRelief64 = new Float64Array(N_ERB64);
          const dBandPar16 = new Float64Array(N_PAR16);
          const dRelPhase24 = new Float64Array(N_HARM24);
          for (let b = 0; b < N_ERB64; b++) dMacroEnv64[b] = dv.getInt8(p++) / 4.0;
          for (let b = 0; b < N_ERB64; b++) dFreqRelief64[b] = dv.getInt8(p++) / 4.0;
          for (let m = 0; m < N_PAR16; m++) dBandPar16[m] = dv.getInt8(p++) / 4.0;
          for (let h = 0; h < N_HARM24; h++) dRelPhase24[h] = (dv.getInt8(p++) / 127.0) * Math.PI;
          const dSlopeLow = dv.getInt16(p, true) / 100.0; p += 2;
          const dSlopeHi = dv.getInt16(p, true) / 100.0; p += 2;
          const dH1H2 = dv.getInt16(p, true) / 100.0; p += 2;
          const dF2 = dv.getInt16(p, true);
          return { dMacroEnv64, dFreqRelief64, dBandPar16, dRelPhase24, dSlopeLow, dSlopeHi, dH1H2, dFormants3: new Float64Array([0, dF2, 0]) };
        })
      );
    } else if (tag === "GCYC") {
      for (let i = 0; i < nCycles; i++) {
        let p = bodyStart + i * 256;
        const tSec = dv.getFloat32(p, true); p += 4;
        const dtSec = dv.getFloat32(p, true); p += 4;
        const f0Hz = dv.getFloat32(p, true); p += 4;
        const voiced = u8[p++] / 255.0;
        const subharmAlt = u8[p++] / 255.0;
        const vowelProg01 = u8[p++] / 255.0;
        const domVowel = u8[p++] - 1;
        const rmsDb = dv.getInt16(p, true) / 100.0; p += 2;
        const h1H2Db = dv.getInt16(p, true) / 100.0; p += 2;
        const harmTiltBaseDb = dv.getInt16(p, true) / 100.0; p += 2;
        const harmTiltSlopeLow = dv.getInt16(p, true) / 100.0; p += 2;
        const harmTiltSlopeHi = dv.getInt16(p, true) / 100.0; p += 2;
        const onsetElapsedMs = dv.getUint16(p, true); p += 2;
        const offsetRemainMs = dv.getUint16(p, true); p += 2;
        const f0PhraseSt = dv.getInt16(p, true) / 100.0; p += 2;
        const f0SyllMicroSt = dv.getInt16(p, true) / 100.0; p += 2;

        const macroEnv64 = new Float64Array(N_ERB64);
        const freqRelief64 = new Float64Array(N_ERB64);
        const freqGrad64 = new Float64Array(N_ERB64);
        const bandParDb16 = new Float64Array(N_PAR16);
        const gciRelPhase24 = new Float64Array(N_HARM24);
        const phaseCoherence24 = new Float64Array(N_HARM24);
        for (let b = 0; b < N_ERB64; b++) macroEnv64[b] = dv.getInt8(p++) / 2.0;
        for (let b = 0; b < N_ERB64; b++) freqRelief64[b] = dv.getInt8(p++) / 4.0;
        for (let b = 1; b < N_ERB64; b++) freqGrad64[b] = (macroEnv64[b] + freqRelief64[b]) - (macroEnv64[b - 1] + freqRelief64[b - 1]);
        for (let m = 0; m < N_PAR16; m++) bandParDb16[m] = dv.getInt8(p++) / 3.0;
        for (let h = 0; h < N_HARM24; h++) gciRelPhase24[h] = (dv.getInt8(p++) / 127.0) * Math.PI;
        for (let h = 0; h < N_HARM24; h++) phaseCoherence24[h] = u8[p++] / 255.0;
        const poles = [];
        for (let k = 0; k < 6; k++) { poles.push({ fHz: dv.getUint16(p, true), gDb: 4.0, q: 7.0 }); p += 2; }
        const vowelSimplex6 = new Float64Array(6);
        let vs = 0.0;
        for (let v = 0; v < 6; v++) { vowelSimplex6[v] = u8[p++] / 255.0; vs += vowelSimplex6[v]; }
        if (vs > 1e-6) for (let v = 0; v < 6; v++) vowelSimplex6[v] /= vs;

        const cyc = {
          tSec, dtSec, f0Hz, voiced, subharmAlt, vowelProg01, domVowel,
          rmsDb, h1H2Db, harmTiltBaseDb, harmTiltSlopeLow, harmTiltSlopeHi,
          onsetElapsedMs, offsetRemainMs, f0PhraseSt, f0SyllMicroSt,
          macroEnv64, freqRelief64, freqGrad64, bandParDb16, gciRelPhase24, phaseCoherence24,
          poles, zeros: [{ fHz: 1250, depthDb: 0, q: 6 }, { fHz: 4650, depthDb: 0, q: 8 }],
          vowelSimplex6,
        };
        cyc.erbEnv64 = composeCycleTotalEnvelope64(erbCenters, cyc);
        cycles.push(cyc);
      }
    } else if (tag === "EVNT") {
      for (let i = 0; i < nEvents; i++) {
        let p = bodyStart + i * 40;
        events.push({
          kind: u8[p], subClass: u8[p + 1],
          tStartSec: dv.getFloat32(p + 4, true), tPeakSec: dv.getFloat32(p + 8, true), tEndSec: dv.getFloat32(p + 12, true),
          riseMs: dv.getFloat32(p + 16, true), decayMs: dv.getFloat32(p + 20, true), hfLagMs: dv.getFloat32(p + 24, true),
          votMs: dv.getFloat32(p + 28, true), centroidHz: dv.getFloat32(p + 32, true), prominenceDb: dv.getFloat32(p + 36, true),
        });
      }
    }
    off = bodyStart + chunkLen;
  }

  return { magic, version, sampleRate, totalSamples, erbCenters, atlas, vphs, cycles, events };
}
