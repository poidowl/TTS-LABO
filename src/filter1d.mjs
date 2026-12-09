/**
 * src/filter1d.mjs — Zero-FFT 1D Waveform 10-Axis Filter & Sweet-Spot Match Profiler
 *
 * Evaluates raw 1D speech waveforms strictly in the time domain (zero STFT/FFT):
 *   Group 1 (Micro-Geometry 5 Axes):
 *     - dSkew         : Time-reversal 1st-difference skewness |E[dx^3]| / sigma_dx^3
 *     - cavityDecayDb : Intra-cycle post-peak (28%) vs closed quiet-phase (u=0.70..0.98) RMS decay (dB)
 *     - ripplesPerMs  : Local waveform extrema density per millisecond (/ms)
 *     - cycleDrift    : Phase-shift-aligned adjacent-cycle L2 homotopy deformation ||c_{k+1} - c_k||_2
 *     - curvRatio     : Mucosal curvature ratio sigma_{d2x} / sigma_{dx}
 *   Group 2 (Conservation Ledger & Hysteresis 5 Axes):
 *     - burstSurgeDb  : 2.5ms-cell release acceleration surge RMS(d2x) over steady vowel (dB)
 *     - effortSlope   : 1D autocorrelation pitch-to-effort co-movement slope (dB/semitone)
 *     - lagHystDb     : Non-conservative closed-loop work integral -oint Effort d(Pitch) / int |dPitch| (dB)
 *     - lungDropDb    : Finite-lung phrase drawdown from head (35%) to tail (30%) (dB)
 *     - exhaleTailMs  : Phrase-end living exhalation release duration from -6dB to -23dB (ms)
 *
 * Calibrated strictly on tuning PD/CC0 real Japanese human readings (tu_ja_hyakunin,
 * tu_ja_gongitsune, tu_ja_akairosoku, tu_ja_megane; zero held-out touch).
 * Zero external dependencies. Browser & Node.js ES Module.
 */

export const PD_REF = {
  "microWindows": {
    "dSkew": {
      "p15": 0.101,
      "p50": 0.414,
      "p85": 0.713
    },
    "cavityDecayDb": {
      "p15": 2.427,
      "p50": 4.991,
      "p85": 7.338
    },
    "ripplesPerMs": {
      "p15": 4.714,
      "p50": 7.754,
      "p85": 10.951
    },
    "cycleDrift": {
      "p15": 0.11,
      "p50": 0.187,
      "p85": 0.362
    },
    "curvRatio": {
      "p15": 0.697,
      "p50": 1.052,
      "p85": 1.315
    }
  },
  "ledgerWindows": {
    "burstSurgeDb": {
      "p15": -0.192,
      "p50": 4.238,
      "p85": 8.245
    },
    "effortSlope": {
      "p15": 0.501,
      "p50": 0.602,
      "p85": 1.104
    },
    "lagHystDb": {
      "p15": 0.704,
      "p50": 3.226,
      "p85": 4.946
    },
    "lungDropDb": {
      "p15": 0.395,
      "p50": 3.426,
      "p85": 7.906
    },
    "exhaleTailMs": {
      "p15": 12.875,
      "p50": 31.25,
      "p85": 47.375
    }
  },
  "humanWave": [
    -0.677,
    -0.692,
    -0.671,
    -0.633,
    -0.696,
    -0.759,
    -0.825,
    -0.829,
    -0.79,
    -0.81,
    -0.907,
    -0.966,
    -1,
    -0.926,
    -0.851,
    -0.775,
    -0.663,
    -0.531,
    -0.411,
    -0.207,
    -0.131,
    0.017,
    0.123,
    0.189,
    0.175,
    0.156,
    0.099,
    0.135,
    0.219,
    0.272,
    0.404,
    0.346,
    0.354,
    0.376,
    0.323,
    0.273,
    0.195,
    0.09,
    0.097,
    0.097,
    0.171,
    0.302,
    0.353,
    0.472,
    0.547,
    0.526,
    0.569,
    0.572,
    0.637,
    0.673,
    0.743,
    0.744,
    0.753,
    0.687,
    0.716,
    0.63,
    0.591,
    0.459,
    0.432,
    0.307,
    0.298,
    0.243,
    0.305,
    0.305,
    0.289,
    0.26,
    0.182,
    0.161,
    0.153,
    0.193,
    0.223,
    0.247,
    0.26,
    0.295,
    0.3,
    0.29,
    0.266,
    0.179,
    0.135,
    0.025,
    -0.052,
    -0.097,
    -0.113,
    -0.14,
    -0.115,
    -0.18,
    -0.204,
    -0.305,
    -0.383,
    -0.502,
    -0.627,
    -0.731,
    -0.806,
    -0.802,
    -0.817,
    -0.793
  ],
  "humanLoop": [
    {
      "st": 1.2,
      "db": -3.38
    },
    {
      "st": 0.37,
      "db": 0.84
    },
    {
      "st": 0.12,
      "db": 3.31
    },
    {
      "st": 0.24,
      "db": 2.89
    },
    {
      "st": 0.16,
      "db": 1.87
    },
    {
      "st": 0.08,
      "db": 1.33
    },
    {
      "st": 0.16,
      "db": 1.43
    },
    {
      "st": 0.28,
      "db": 1.73
    },
    {
      "st": 0.28,
      "db": 1.94
    },
    {
      "st": 0.2,
      "db": 2.15
    },
    {
      "st": 0.16,
      "db": 2.42
    },
    {
      "st": 0.2,
      "db": 2.61
    },
    {
      "st": 0.28,
      "db": 2.54
    },
    {
      "st": 0.32,
      "db": 2.2
    },
    {
      "st": 0.28,
      "db": 1.85
    },
    {
      "st": 0.24,
      "db": 1.65
    },
    {
      "st": 0.24,
      "db": 1.21
    },
    {
      "st": 0.12,
      "db": 0.27
    },
    {
      "st": -0.04,
      "db": -0.61
    },
    {
      "st": 0,
      "db": -0.8
    },
    {
      "st": 0.16,
      "db": -0.36
    },
    {
      "st": 0.28,
      "db": 0.15
    },
    {
      "st": 0.32,
      "db": 0.42
    },
    {
      "st": 0.32,
      "db": 0.45
    },
    {
      "st": 0.28,
      "db": 0.41
    },
    {
      "st": 0.2,
      "db": 0.52
    },
    {
      "st": 0.16,
      "db": 0.55
    },
    {
      "st": 0.2,
      "db": 0.36
    },
    {
      "st": 0.28,
      "db": -0.1
    },
    {
      "st": 0.12,
      "db": -0.6
    },
    {
      "st": -0.15,
      "db": -0.52
    },
    {
      "st": -0.12,
      "db": -0.2
    },
    {
      "st": -0.04,
      "db": -0.11
    },
    {
      "st": -0.12,
      "db": -0.09
    },
    {
      "st": -0.16,
      "db": -0.07
    },
    {
      "st": -0.04,
      "db": 0.06
    },
    {
      "st": 0.2,
      "db": 0.2
    },
    {
      "st": 0.28,
      "db": 0.07
    },
    {
      "st": 0.16,
      "db": -0.19
    },
    {
      "st": 0.04,
      "db": -0.4
    },
    {
      "st": -0.04,
      "db": -0.56
    },
    {
      "st": -0.12,
      "db": -0.69
    },
    {
      "st": -0.16,
      "db": -1.02
    },
    {
      "st": -0.2,
      "db": -1.64
    },
    {
      "st": -0.43,
      "db": -2.66
    },
    {
      "st": -0.73,
      "db": -4.52
    },
    {
      "st": -0.88,
      "db": -8.06
    },
    {
      "st": -0.99,
      "db": -11.97
    }
  ]
};

export function downsample24k(src, srIn) {
  if (srIn === 24000) return Float32Array.from(src);
  const ratio = srIn / 24000;
  const nOut = Math.floor(src.length / ratio);
  const out = new Float32Array(nOut);
  const fc = 0.45 / ratio, taps = 12;
  for (let i = 0; i < nOut; i++) {
    const center = i * ratio, cInt = Math.floor(center);
    let s = 0, wS = 0;
    for (let k = -taps; k <= taps; k++) {
      const idx = cInt + k;
      if (idx < 0 || idx >= src.length) continue;
      const d = idx - center;
      const sinc = Math.abs(d) < 1e-9 ? 1 : Math.sin(2 * Math.PI * fc * d) / (2 * Math.PI * fc * d);
      const w = sinc * 0.5 * (1 + Math.cos((Math.PI * d) / (taps + 1)));
      s += src[idx] * w; wS += w;
    }
    out[i] = wS > 0 ? s / wS : 0;
  }
  return out;
}

function pct(arr, q) {
  const s = arr.filter(v => v !== null && Number.isFinite(v)).sort((a, b) => a - b);
  if (!s.length) return 0;
  const pos = (s.length - 1) * q, b = Math.floor(pos), r = pos - b;
  return s[b + 1] !== undefined ? s[b] + r * (s[b + 1] - s[b]) : s[b];
}

export function fwhmMatch(val, w) {
  const half = Math.max(1e-6, val >= w.p50 ? (w.p85 - w.p50) : (w.p50 - w.p15));
  const z = (val - w.p50) / half;
  return Math.exp(-Math.LN2 * z * z);
}

export function evaluate10Axes(samplesIn, srIn = 44100) {
  const xRaw = downsample24k(samplesIn, srIn);
  const sr = 24000;
  let totE = 0;
  for (let i = 0; i < xRaw.length; i++) totE += xRaw[i] * xRaw[i];
  const gRms = Math.sqrt(totE / Math.max(1, xRaw.length)) || 1e-9;
  const scale = 0.10 / gRms;
  const x = new Float64Array(xRaw.length);
  for (let i = 0; i < xRaw.length; i++) x[i] = xRaw[i] * scale;

  const wSm = Math.max(2, Math.round(sr * 0.0004));
  const sm = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) {
    let s = 0, c = 0;
    for (let k = -wSm; k <= wSm; k++) { const j = i + k; if (j >= 0 && j < x.length) { s += x[j]; c++; } }
    sm[i] = s / c;
  }

  // Group 1: 1-Period Micro-Geometry (5 Axes)
  const minP = Math.round(sr * 0.0023), maxP = Math.round(sr * 0.0080);
  const floorRms = 0.10 * 0.30;
  const rawCycles = [];
  let pos = minP;
  while (pos + maxP * 2 < x.length) {
    const wLoc = Math.round(sr * 0.010);
    let eLoc = 0; for (let k = 0; k < wLoc; k++) eLoc += x[pos + k] * x[pos + k];
    if (Math.sqrt(eLoc / wLoc) < floorRms) { pos += Math.round(sr * 0.005); continue; }
    let bestLag = -1, bestR = -1;
    for (let lag = minP; lag <= maxP; lag++) {
      let num = 0, e1 = 0, e2 = 0;
      for (let m = 0; m < maxP; m += 2) { const a = sm[pos + m], b = sm[pos + lag + m]; num += a * b; e1 += a * a; e2 += b * b; }
      const r = num / (Math.sqrt(e1 * e2) + 1e-12);
      if (r > bestR) { bestR = r; bestLag = lag; }
    }
    if (bestLag >= 2 * minP) {
      const hLag = Math.round(bestLag / 2);
      let num = 0, e1 = 0, e2 = 0;
      for (let m = 0; m < maxP; m += 2) { const a = sm[pos + m], b = sm[pos + hLag + m]; num += a * b; e1 += a * a; e2 += b * b; }
      const rH = num / (Math.sqrt(e1 * e2) + 1e-12);
      if (rH >= bestR * 0.90) { bestLag = hLag; bestR = rH; }
    }
    if (bestR < 0.76 || bestLag < minP) { pos += Math.round(sr * 0.005); continue; }
    let g0 = pos, minSl = 1e9;
    for (let k = pos; k < pos + bestLag; k++) { const sl = sm[k + 1] - sm[k - 1]; if (sl < minSl) { minSl = sl; g0 = k; } }
    const rad = Math.max(2, Math.round(bestLag * 0.12));
    let g1 = g0 + bestLag, minSl1 = 1e9;
    for (let k = g0 + bestLag - rad; k <= Math.min(x.length - 2, g0 + bestLag + rad); k++) {
      const sl = sm[k + 1] - sm[k - 1]; if (sl < minSl1) { minSl1 = sl; g1 = k; }
    }
    const len = g1 - g0;
    if (len >= minP && len <= maxP) { rawCycles.push([g0, g1]); pos = g1; } else pos += bestLag;
  }

  const L = 96;
  let prevShape = null, prevEnd = -1;
  const cycItems = [];
  for (const [t0, t1] of rawCycles) {
    const len = t1 - t0, durMs = (len / sr) * 1000;
    let pkK = 0, pkE = -1;
    for (let k = 0; k < len; k++) {
      const idx = t0 + k;
      const locE = x[idx] * x[idx] + x[Math.min(x.length - 1, idx + 1)] * x[Math.min(x.length - 1, idx + 1)];
      if (locE > pkE) { pkE = locE; pkK = k; }
    }
    let dx2 = 0, dx3 = 0, d2x2 = 0, extrema = 0, eEarly = 0, nEarly = 0, eQuiet = 0, nQuiet = 0;
    const span = Math.max(2, Math.floor(len * 0.28));
    for (let k = 0; k < len; k++) {
      const idx = t0 + k, v = x[idx], vp = x[Math.max(0, idx - 1)], vn = x[Math.min(x.length - 1, idx + 1)];
      const dx = vn - v, d2x = vn - 2 * v + vp;
      dx2 += dx * dx; dx3 += dx * dx * dx; d2x2 += d2x * d2x;
      if ((v - vp) * (vn - v) < 0 && Math.abs(v - vp) > 1e-4) extrema++;
      const rel = (k - pkK + len) % len;
      if (rel < span) { eEarly += v * v; nEarly++; }
      else if (rel >= Math.floor(len * 0.58) && rel < Math.floor(len * 0.58) + span) { eQuiet += v * v; nQuiet++; }
    }
    const rmsDx = Math.sqrt(dx2 / len);
    if (rmsDx <= 1e-6) continue;
    const dSkew = Math.abs((dx3 / len) / Math.pow(rmsDx, 3));
    const curvRatio = Math.sqrt(d2x2 / len) / rmsDx;
    const cavityDecayDb = 20 * Math.log10((Math.sqrt(eEarly / Math.max(1, nEarly)) + 1e-7) / (Math.sqrt(eQuiet / Math.max(1, nQuiet)) + 1e-7));
    const ripplesPerMs = extrema / durMs;

    const start = t0 + pkK - Math.round(len * 0.12);
    const shape = new Float64Array(L);
    let norm2 = 0, peak = 1e-9;
    for (let m = 0; m < L; m++) {
      const p = Math.max(0, Math.min(x.length - 2, start + (m / L) * len));
      const i0 = p | 0, f = p - i0;
      const val = x[i0] * (1 - f) + x[i0 + 1] * f;
      shape[m] = val; norm2 += val * val;
      if (Math.abs(val) > peak) peak = Math.abs(val);
    }
    const unit = shape.map(v => v / (Math.sqrt(norm2) + 1e-12));
    let cycleDrift = null;
    if (prevShape && Math.abs(t0 - prevEnd) <= 2) {
      let minD2 = 1e9;
      for (let sh = -4; sh <= 4; sh++) {
        let d2 = 0;
        for (let m = 0; m < L; m++) { const d = unit[(m + sh + L) % L] - prevShape[m]; d2 += d * d; }
        if (d2 < minD2) minD2 = d2;
      }
      cycleDrift = Math.sqrt(minD2);
    }
    prevShape = unit; prevEnd = t1;
    cycItems.push({ durMs, dSkew, cavityDecayDb, ripplesPerMs, cycleDrift, curvRatio, wave: Array.from(shape, v => Number((v / peak).toFixed(3))) });
  }

  const microAxes = ["dSkew", "cavityDecayDb", "ripplesPerMs", "cycleDrift", "curvRatio"];
  const microVal = {}, microPct = {};
  let prodM = 1;
  for (const ax of microAxes) {
    microVal[ax] = Number(pct(cycItems.map(c => c[ax]), 0.50).toFixed(3));
    microPct[ax] = Math.round(fwhmMatch(microVal[ax], PD_REF.microWindows[ax]) * 100);
    prodM *= Math.max(0.01, microPct[ax] / 100);
  }
  const medDur = pct(cycItems.map(c => c.durMs), 0.50) || 3.5;
  let repWave = PD_REF.humanWave;
  if (cycItems.length) {
    let bestC = cycItems[0], bestD = 1e9;
    for (const c of cycItems) {
      const d = Math.abs(c.durMs - medDur) / medDur + Math.abs(c.cavityDecayDb - microVal.cavityDecayDb) / 3;
      if (d < bestD) { bestD = d; bestC = c; }
    }
    repWave = bestC.wave;
  }

  // Group 2: Conservation Ledger & Hysteresis (5 Axes)
  const cell = Math.round(sr * 0.0025), nC = Math.floor((x.length - 4) / cell);
  const cRms = new Float64Array(nC), cAcc = new Float64Array(nC);
  for (let c = 0; c < nC; c++) {
    const base = c * cell + 1; let e0 = 0, e2 = 0;
    for (let k = 0; k < cell; k++) { const v = x[base + k], d2 = x[base + k + 1] - 2 * v + x[base + k - 1]; e0 += v * v; e2 += d2 * d2; }
    cRms[c] = Math.sqrt(e0 / cell); cAcc[c] = Math.sqrt(e2 / cell);
  }
  const actCells = Array.from(cRms).filter(v => v > 0.015).sort((a, b) => a - b);
  const refC = actCells.length ? actCells[Math.floor(actCells.length * 0.70)] : 0.10;
  const burstSurges = [];
  let cIdx = 8;
  while (cIdx < nC - 16) {
    let preMax = 0; for (let j = cIdx - 8; j < cIdx; j++) if (cRms[j] > preMax) preMax = cRms[j];
    if (preMax > refC * 0.40 && cRms[cIdx] < preMax * 0.35) {
      let end = cIdx;
      while (end < nC - 12 && cRms[end] < preMax * 0.40 && (end - cIdx) <= 76) end++;
      const durMs = (end - cIdx) * 2.5;
      let postVowelRms = 0, postVowelAcc = 0, vCnt = 0;
      for (let j = end + 5; j < Math.min(nC, end + 15); j++) { if (cRms[j] > postVowelRms) postVowelRms = cRms[j]; postVowelAcc += cAcc[j]; vCnt++; }
      postVowelAcc = vCnt ? postVowelAcc / vCnt : 1e-6;
      if (durMs >= 15 && durMs <= 185 && postVowelRms > refC * 0.38) {
        let burstAcc = 0;
        for (let j = Math.max(0, end - 1); j <= Math.min(nC - 1, end + 3); j++) if (cAcc[j] > burstAcc) burstAcc = cAcc[j];
        burstSurges.push(20 * Math.log10((burstAcc + 1e-6) / (postVowelAcc + 1e-6)));
        cIdx = end + 10; continue;
      }
    }
    cIdx++;
  }

  const hop = Math.round(sr * 0.010), win = Math.round(sr * 0.020), maxPL = Math.round(sr * 0.0095);
  const nF = Math.floor((x.length - Math.max(win, maxPL * 2)) / hop);
  const rms = new Float64Array(nF), f0 = new Float64Array(nF), voiced = new Uint8Array(nF);
  for (let f = 0; f < nF; f++) {
    const t0 = f * hop; let e0 = 0; for (let k = 0; k < win; k++) e0 += x[t0 + k] * x[t0 + k];
    rms[f] = Math.sqrt(e0 / win);
    if (rms[f] > 0.016) {
      let bestLag = -1, bestR = -1;
      for (let lag = minP; lag <= maxPL; lag++) {
        let num = 0, a2 = 0, b2 = 0;
        for (let m = 0; m < maxPL; m += 2) { const a = sm[t0 + m], b = sm[t0 + lag + m]; num += a * b; a2 += a * a; b2 += b * b; }
        const r = num / (Math.sqrt(a2 * b2) + 1e-12);
        if (r > bestR) { bestR = r; bestLag = lag; }
      }
      if (bestLag >= 2 * minP) {
        const hLag = Math.round(bestLag / 2); let num = 0, a2 = 0, b2 = 0;
        for (let m = 0; m < maxPL; m += 2) { const a = sm[t0 + m], b = sm[t0 + hLag + m]; num += a * b; a2 += a * a; b2 += b * b; }
        const rH = num / (Math.sqrt(a2 * b2) + 1e-12);
        if (rH >= bestR * 0.88) { bestLag = hLag; bestR = rH; }
      }
      if (bestR >= 0.72 && bestLag > 0) { voiced[f] = 1; f0[f] = sr / bestLag; }
    }
  }
  const dbOf = v => 20 * Math.log10((v + 1e-6) / refC);
  const vIdx = []; for (let i = 1; i < nF - 1; i++) if (voiced[i] && rms[i] > refC * 0.18) vIdx.push(i);
  const medF0 = pct(vIdx.map(i => f0[i]), 0.50) || 220;
  let sX = 0, sY = 0, sXX = 0, sXY = 0, nV = 0;
  for (const i of vIdx) {
    const st = 12 * Math.log2(f0[i] / medF0); if (Math.abs(st) > 9) continue;
    const db = dbOf(rms[i]); sX += st; sY += db; sXX += st * st; sXY += st * db; nV++;
  }
  const effortSlope = nV > 8 ? (nV * sXY - sX * sY) / (nV * sXX - sX * sX + 1e-9) : 0;

  const lagHysts = [];
  let bestLoop = [];
  let run = [];
  const flush = () => {
    if (run.length >= 8) {
      let w = 0, tr = 0;
      for (let k = 0; k < run.length - 1; k++) {
        const dSt = run[k + 1].st - run[k].st;
        if (Math.abs(dSt) <= 3.0) { w += 0.5 * (run[k].db + run[k + 1].db) * dSt; tr += Math.abs(dSt); }
      }
      w += 0.5 * (run[run.length - 1].db + run[0].db) * (run[0].st - run[run.length - 1].st);
      if (tr >= 2.2) {
        lagHysts.push(-w / tr);
        if (run.length > bestLoop.length) bestLoop = run.slice();
      }
    }
    run = [];
  };
  for (let i = 0; i < nF; i++) {
    if (voiced[i] && rms[i] > refC * 0.18) {
      const st = 12 * Math.log2(f0[i] / medF0);
      if (Math.abs(st) <= 9) { run.push({ st, db: dbOf(rms[i]) }); continue; }
    }
    flush();
  }
  flush();

  const smLoop = bestLoop.map((pt, idx, arr) => {
    const p0 = arr[Math.max(0, idx - 1)], p1 = pt, p2 = arr[Math.min(arr.length - 1, idx + 1)];
    return {
      st: Number(((p0.st + 2 * p1.st + p2.st) / 4).toFixed(2)),
      db: Number(((p0.db + 2 * p1.db + p2.db) / 4).toFixed(2)),
    };
  });

  const lungDrops = [], exhaleTails = [];
  let pS = -1, gap = 0; const phrases = [];
  for (let i = 0; i < nF; i++) {
    if (rms[i] > refC * 0.14) { if (pS < 0) pS = i; gap = 0; }
    else if (pS >= 0) { gap++; if (gap > 14) { if ((i - gap) - pS >= 26) phrases.push([pS, i - gap]); pS = -1; gap = 0; } }
  }
  if (pS >= 0 && (nF - 1 - gap) - pS >= 26) phrases.push([pS, nF - 1 - gap]);
  for (const [ps, pe] of phrases) {
    const Lp = pe - ps + 1; let hSum = 0, hN = 0, tSum = 0, tN = 0;
    for (let i = ps; i < ps + Math.max(4, Math.floor(Lp * 0.35)); i++) if (rms[i] > refC * 0.16) { hSum += dbOf(rms[i]); hN++; }
    for (let i = pe - Math.max(4, Math.floor(Lp * 0.30)); i <= pe; i++) if (rms[i] > refC * 0.12) { tSum += dbOf(rms[i]); tN++; }
    if (hN >= 3 && tN >= 3) lungDrops.push((hSum / hN) - (tSum / tN));
    const cEnd = Math.min(nC - 1, (pe + 12) * 4), cSearchStart = Math.max(0, (pe - 10) * 4);
    let lastStrong = cSearchStart; for (let j = cSearchStart; j <= cEnd; j++) if (cRms[j] >= refC * 0.45) lastStrong = j;
    let dropCell = lastStrong; while (dropCell < Math.min(nC - 1, lastStrong + 140) && cRms[dropCell] > refC * 0.07) dropCell++;
    exhaleTails.push((dropCell - lastStrong) * 2.5);
  }

  const ledgerVal = {
    burstSurgeDb: Number((burstSurges.length ? pct(burstSurges, 0.50) : -1.5).toFixed(2)),
    effortSlope: Number(effortSlope.toFixed(3)),
    lagHystDb: Number((lagHysts.length ? pct(lagHysts, 0.50) : 0.2).toFixed(2)),
    lungDropDb: Number((lungDrops.length ? pct(lungDrops, 0.50) : 0.5).toFixed(2)),
    exhaleTailMs: Number((exhaleTails.length ? pct(exhaleTails, 0.50) : 15.0).toFixed(1)),
  };
  const ledgerAxes = ["burstSurgeDb", "effortSlope", "lagHystDb", "lungDropDb", "exhaleTailMs"];
  const ledgerPct = {};
  let prodL = 1;
  for (const ax of ledgerAxes) {
    ledgerPct[ax] = Math.round(fwhmMatch(ledgerVal[ax], PD_REF.ledgerWindows[ax]) * 100);
    prodL *= Math.max(0.01, ledgerPct[ax] / 100);
  }

  const microGroupPct = Math.round(Math.pow(prodM, 0.2) * 100);
  const ledgerGroupPct = Math.round(Math.pow(prodL, 0.2) * 100);
  const total10Pct = Math.round(Math.sqrt(microGroupPct * ledgerGroupPct));

  return {
    total10Pct,
    microGroupPct,
    ledgerGroupPct,
    microVal,
    microPct,
    ledgerVal,
    ledgerPct,
    repWave,
    loop: smLoop,
  };
}

export function formatLabReport(label, rep) {
  const m = rep.microVal, mp = rep.microPct;
  const l = rep.ledgerVal, lp = rep.ledgerPct;
  return [
    `[${label}] 10-Axis Total=${rep.total10Pct}% (Micro=${rep.microGroupPct}% | Ledger=${rep.ledgerGroupPct}%)`,
    `  Micro  : dSkew=${m.dSkew}(${mp.dSkew}%) decay=${m.cavityDecayDb}dB(${mp.cavityDecayDb}%) ripples=${m.ripplesPerMs}/ms(${mp.ripplesPerMs}%) drift=${m.cycleDrift}(${mp.cycleDrift}%) curv=${m.curvRatio}(${mp.curvRatio}%)`,
    `  Ledger : burst=${l.burstSurgeDb}dB(${lp.burstSurgeDb}%) slope=${l.effortSlope}dB/st(${lp.effortSlope}%) hyst=${l.lagHystDb}dB(${lp.lagHystDb}%) lung=${l.lungDropDb}dB(${lp.lungDropDb}%) tail=${l.exhaleTailMs}ms(${lp.exhaleTailMs}%)`,
  ].join("\n");
}
