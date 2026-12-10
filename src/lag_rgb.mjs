/**
 * src/lag_rgb.mjs — Zero-FFT 1D Speech Waveform 3-Tier Log-Lag RGB Analyzer
 *
 * Maps a 1D pressure waveform x(t) onto a 2D (time t × lag τ) RGB tensor across
 * three continuous physical tiers without any Fourier Transform (FFT/STFT):
 *
 *   - Tier 1 (0.25 .. 2.2 ms | ~4,000 .. 450 Hz equiv): Vocal-Tract Cavity Skeleton
 *       O(1) 1D running-mean differences strip slow F0 self-overlap to expose
 *       intra-cycle vocal-tract resonances (F1, F2, F3 -> throat length / VTL).
 *   - Tier 2 (2.2 .. 16.0 ms | ~450 .. 62 Hz equiv): Glottal Pitch & Closure Core
 *       Sub-sample waveform & unilateral closure-snap correlation tracks F0 melody
 *       and separates modal glottal snap from breathy falsetto or symmetric buzz.
 *   - Tier 3 (16.0 .. 780 ms): Cross-Mora Rhythm & Vowel Recurrence Memory
 *       Anti-aliased log-bin sub-sampling captures cross-syllable vowel echoes
 *       and detects unnatural robotic copy-paste rigidity vs human drift.
 *
 * RGB Channel Semantics (+ Pair Energy Luminance):
 *   - R (Red)   : Time-reversal glottal closure asymmetry (dSkew + polarity snap) × Energy
 *   - G (Green) : Phase-lag waveform / cavity agreement r(t, τ) × Energy
 *   - B (Blue)  : Unvoiced turbulence, plosive release surge (Δ²x) & breath leak × Energy
 *   - Black     : True acoustic silence / stop-consonant vocal-tract seal (0, 0, 0)
 */

import { resampleTo } from "./wav.mjs";

export const WORK_SR = 48000;

function evalCorr1D(sig, c0, K, lagExact, minValidIdx) {
  const base0 = c0 - K;
  const base1 = c0 - lagExact - K;
  if (base0 < 2 || base1 < minValidIdx - K || base1 + K + 2 >= sig.length) return 0;
  let m0 = 0, m1 = 0, cnt = 0;
  for (let k = 0; k < K; k += 2) {
    m0 += sig[base0 + k];
    const p = base1 + k;
    const p0 = p | 0;
    const f = p - p0;
    m1 += sig[p0] * (1 - f) + sig[p0 + 1] * f;
    cnt++;
  }
  m0 /= cnt;
  m1 /= cnt;
  let dot = 0, v0 = 0, v1 = 0;
  for (let k = 0; k < K; k += 2) {
    const a = sig[base0 + k] - m0;
    const p = base1 + k;
    const p0 = p | 0;
    const f = p - p0;
    const b = (sig[p0] * (1 - f) + sig[p0 + 1] * f) - m1;
    dot += a * b;
    v0 += a * a;
    v1 += b * b;
  }
  if (v0 < 1e-12 || v1 < 1e-12) return 0;
  return Math.max(0, dot / (Math.sqrt(v0 * v1) + 1e-12));
}

function median(arr) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  const mid = s.length >> 1;
  return (s.length & 1) ? s[mid] : 0.5 * (s[mid - 1] + s[mid]);
}

function percentile(arr, q) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  const pos = Math.max(0, Math.min(s.length - 1, q * (s.length - 1)));
  const i0 = Math.floor(pos), f = pos - i0;
  return i0 + 1 < s.length ? s[i0] * (1 - f) + s[i0 + 1] * f : s[i0];
}

/**
 * Analyze a mono audio waveform and compute the 3-tier Log/Linear RGB lag map + quantitative summary.
 */
export function analyzeLagRgb(samplesIn, srIn = 48000, opts = {}) {
  const minTauMs = opts.minTauMs ?? 0.25;
  const maxTauMs = opts.maxTauMs ?? 760.0;
  const nLog = opts.nLog ?? 172;
  const nLin = opts.nLin ?? 152;
  const maxColumns = opts.maxColumns ?? 180;
  const trimSilence = opts.trimSilence ?? false;
  const includeStft = opts.includeStft ?? false;

  const raw48 = resampleTo(samplesIn, srIn, WORK_SR);
  if (raw48.length < 480) {
    throw new Error("Audio clip too short for lag analysis (< 10 ms)");
  }

  let startIdx = 0;
  let endIdx = raw48.length;
  let globalPeak = 1e-6;
  for (let i = 0; i < raw48.length; i++) {
    const a = Math.abs(raw48[i]);
    if (a > globalPeak) globalPeak = a;
  }

  if (trimSilence) {
    const thr = globalPeak * 0.015;
    let first = 0, last = raw48.length - 1;
    while (first < last && Math.abs(raw48[first]) < thr) first++;
    while (last > first && Math.abs(raw48[last]) < thr) last--;
    startIdx = Math.max(0, first - Math.round(0.025 * WORK_SR));
    endIdx = Math.min(raw48.length, last + Math.round(0.045 * WORK_SR));
  }

  const nActive = Math.max(480, endIdx - startIdx);
  let pk = 1e-6;
  for (let i = startIdx; i < endIdx; i++) {
    if (Math.abs(raw48[i]) > pk) pk = Math.abs(raw48[i]);
  }
  const buf = new Float32Array(endIdx);
  for (let i = 0; i < endIdx; i++) buf[i] = raw48[i] / pk;

  const durMs = (nActive / WORK_SR) * 1000;
  const stepMs = opts.stepMs ?? Math.max(5, Math.min(25, Math.round(durMs / maxColumns)));
  const stepSamples = Math.max(96, Math.round((stepMs / 1000) * WORK_SR));

  const tMs = [];
  for (let off = 0; off + 64 < nActive; off += stepSamples) {
    tMs.push(Number(((off / WORK_SR) * 1000).toFixed(1)));
  }
  const nT = tMs.length;

  const logTauMs = [];
  for (let i = 0; i < nLog; i++) {
    logTauMs.push(Number((minTauMs * Math.pow(maxTauMs / minTauMs, i / Math.max(1, nLog - 1))).toFixed(3)));
  }
  const linStep = maxTauMs / nLin;
  const linTauMs = [];
  for (let i = 1; i <= nLin; i++) {
    linTauMs.push(Number((i * linStep).toFixed(2)));
  }

  // O(1) 1D prefix-sum local mean subtraction for Tier-1 vocal-tract cavity skeleton (zero FFT!)
  function highpass1D(src, rSmooth, rCut) {
    const n = src.length;
    const ps1 = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) ps1[i + 1] = ps1[i] + src[i];
    const b1 = (ps, i, r) => {
      const a = Math.max(0, i - r), b = Math.min(n, i + r + 1);
      return (ps[b] - ps[a]) / (b - a);
    };
    // Pass 1
    const p1 = new Float32Array(n);
    for (let i = 0; i < n; i++) p1[i] = b1(ps1, i, rSmooth) - b1(ps1, i, rCut);
    // Pass 2 (-28dB fundamental rejection so T0/2 anti-phase never cancels male F1 at ~1.6ms!)
    const ps2 = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) ps2[i + 1] = ps2[i] + p1[i];
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = p1[i] - b1(ps2, i, rCut);
    return out;
  }
  const yHi = highpass1D(buf, 2, 16);  // ~1.1 .. 4.2 kHz F2/F3 vocal-tract length band
  const yMid = highpass1D(buf, 5, 34); // ~480 .. 1350 Hz F1 pharyngeal/oral band

  // Dominant glottal closure derivative polarity (24kHz-equivalent 2-sample difference)
  let posCube = 0, negCube = 0;
  for (let i = Math.max(4, startIdx); i < endIdx; i += 2) {
    const dx = buf[i] - buf[i - 2];
    if (dx > 0) posCube += dx * dx * dx;
    else negCube += (-dx) * (-dx) * (-dx);
  }
  const snapSign = negCube >= posCube ? -1 : 1;
  const snapBuf = new Float32Array(buf.length);
  for (let i = 2; i < buf.length; i++) {
    const s = (buf[i] - buf[i - 2]) * snapSign;
    snapBuf[i] = s > 0 ? s : 0;
  }

  // 1ms-grid 1D acoustic descriptors: Energy e(u), Time-Arrow Asymmetry asym(u), Turbulence turb(u)
  const stride = 48; // 1.0 ms @ 48 kHz
  const nGrid = Math.max(1, Math.floor(buf.length / stride));
  const eArr = new Float32Array(nGrid);
  const rawAsym = new Float32Array(nGrid);
  const turbArr = new Float32Array(nGrid);
  const rMaxArr = new Float32Array(nGrid);
  const bestPitchLagMs = new Float32Array(nGrid);
  const KP = 336; // 7.0 ms pitch correlation window (covers down to ~100 Hz adult male voices)

  for (let g = 0; g < nGrid; g++) {
    const c = g * stride;
    const wE = 120; // ±2.5ms
    let s2 = 0, cntE = 0;
    for (let i = Math.max(2, c - wE); i < Math.min(buf.length, c + wE); i++) {
      s2 += buf[i] * buf[i];
      cntE++;
    }
    const rms = Math.sqrt(s2 / Math.max(1, cntE));
    const db = 20 * Math.log10(rms + 1e-6);
    const eNorm = rms < 0.0056 ? 0 : Math.max(0, Math.min(1, (db + 45) / 41.5));
    eArr[g] = eNorm;

    let rMax = 0, bestLagS = 0;
    if (rms >= 0.0056 && c >= KP + 540) {
      for (let lag = 108; lag <= 528; lag += 8) {
        const r = evalCorr1D(buf, c, KP, lag, KP + 4);
        if (r > rMax) {
          rMax = r;
          bestLagS = lag;
        }
      }
      // Sub-octave guard: prefer true fundamental T0 if T0/2 was only a formant harmonic
      if (bestLagS >= 216) {
        const halfLag = bestLagS >> 1;
        const rHalf = evalCorr1D(buf, c, KP, halfLag, KP + 4);
        if (rHalf >= rMax * 0.92) {
          bestLagS = halfLag;
          rMax = rHalf;
        }
      }
    }
    rMaxArr[g] = rMax;
    bestPitchLagMs[g] = bestLagS > 0 ? (bestLagS / WORK_SR) * 1000 : 0;

    // Glottal closure time-reversal asymmetry (dSkew + derivative peak-polarity ratio)
    const wA = 288;
    let dx2 = 0, dx3 = 0, maxPos = 0, maxNeg = 0, cntA = 0;
    for (let i = Math.max(4, c - wA); i < Math.min(buf.length, c + wA); i += 2) {
      const dx = buf[i] - buf[i - 2];
      dx2 += dx * dx;
      dx3 += dx * dx * dx;
      if (dx > maxPos) maxPos = dx;
      if (-dx > maxNeg) maxNeg = -dx;
      cntA++;
    }
    const sDx = Math.sqrt(dx2 / Math.max(1, cntA) + 1e-12);
    const skew3 = rms < 0.006 ? 0 : Math.abs(dx3 / Math.max(1, cntA)) / (sDx * sDx * sDx + 1e-12);
    const pkRatio = Math.abs(maxPos - maxNeg) / (maxPos + maxNeg + 1e-9);
    const voiceGate = Math.max(0, Math.min(1, (rMax - 0.48) / 0.36));
    const combAsym = 0.62 * Math.max(0, Math.min(1, (skew3 - 0.08) / 0.52)) +
                     0.38 * Math.max(0, Math.min(1, (pkRatio - 0.10) / 0.34));
    rawAsym[g] = Math.max(0, Math.min(1, combAsym * 1.22)) * voiceGate;

    // High-curvature turbulence & posterior-chink breathiness surge
    const wT = 108;
    let tDx2 = 0, tD2x2 = 0, cntT = 0;
    for (let i = Math.max(4, c - wT); i < Math.min(buf.length, c + wT); i += 2) {
      const dx = buf[i] - buf[i - 2];
      const d2x = buf[i] - 2 * buf[i - 2] + buf[i - 4];
      tDx2 += dx * dx;
      tD2x2 += d2x * d2x;
      cntT++;
    }
    const curv = Math.sqrt(tD2x2 / Math.max(1, cntT) + 1e-12) / Math.sqrt(tDx2 / Math.max(1, cntT) + 1e-12);
    const curvNorm = Math.max(0, Math.min(1, (curv - 1.06) / 0.56));
    const aper = Math.max(0, Math.min(1, (0.90 - rMax) / 0.50));
    const breathShimmer = 0.34 * Math.max(0, Math.min(1, (curv - 1.16) / 0.45)) * voiceGate;
    const eCons = eNorm > 0 ? Math.pow(eNorm, 0.55) : 0;
    turbArr[g] = Math.max(0, Math.min(1, (curvNorm * aper * 1.50 + breathShimmer) * eCons));
  }

  const asymArr = new Float32Array(nGrid);
  for (let g = 0; g < nGrid; g++) {
    let s = 0, w = 0;
    for (let d = -7; d <= 7; d++) {
      const j = g + d;
      if (j >= 0 && j < nGrid) {
        const wt = 1 - Math.abs(d) / 8;
        s += rawAsym[j] * wt;
        w += wt;
      }
    }
    asymArr[g] = w > 0 ? s / w : 0;
  }

  const minValidIdx = Math.max(KP + 8, startIdx > 480 ? 8 : KP + 8);

  function bandPresence(subSig, c0, KCav) {
    let eSub = 0, eBroad = 0;
    for (let k = 0; k < KCav; k += 2) {
      const s = subSig[c0 - KCav + k];
      const b = buf[c0 - KCav + k];
      eSub += s * s;
      eBroad += b * b;
    }
    if (eBroad < 1e-11) return 0;
    return Math.min(1.0, Math.pow(Math.sqrt(eSub / eBroad) * 3.4, 0.75));
  }

  function evalUnifiedLag(c0, tauMs) {
    const lag = (tauMs / 1000) * WORK_SR;
    if (c0 - lag < minValidIdx) return [0, 0];
    if (tauMs < 2.65) {
      const KCav = 144; // 3.0ms
      const wHi = Math.max(0, Math.min(1, (1.05 - tauMs) / 0.45));
      const rHi = wHi > 0.01 ? evalCorr1D(yHi, c0, KCav, lag, minValidIdx) * bandPresence(yHi, c0, KCav) : 0;
      const rMid = wHi < 0.99 ? evalCorr1D(yMid, c0, KCav, lag, minValidIdx) * bandPresence(yMid, c0, KCav) : 0;
      const rCav = Math.min(1, (wHi * rHi + (1 - wHi) * rMid) * 1.38);
      if (tauMs <= 1.95) return [rCav, rCav];
      const wRaw = (tauMs - 1.95) / 0.70;
      const rFull = evalCorr1D(buf, c0, KP, lag, minValidIdx);
      const rS = evalCorr1D(snapBuf, c0, KP, lag, minValidIdx);
      return [(1 - wRaw) * rCav + wRaw * rFull, (1 - wRaw) * rCav + wRaw * rS];
    }
    const KW = tauMs < 18 ? KP : 220;
    const rW = evalCorr1D(buf, c0, KW, lag, minValidIdx);
    const rS = evalCorr1D(snapBuf, c0, KW, lag, minValidIdx);
    return [rW, rS];
  }

  function buildGrid(tauList, isLog) {
    const nR = tauList.length;
    const rgb = new Uint8Array(nR * nT * 3);
    const lag = new Uint8Array(nR * nT);

    for (let ti = 0; ti < nT; ti++) {
      const c0 = startIdx + Math.round((tMs[ti] / 1000) * WORK_SR);
      const g0 = Math.min(nGrid - 1, Math.max(0, Math.round(c0 / stride)));
      const e0 = eArr[g0], a0 = asymArr[g0], tb0 = turbArr[g0];

      for (let ri = 0; ri < nR; ri++) {
        const tauCenter = tauList[ri];
        const c1Center = c0 - (tauCenter / 1000) * WORK_SR;
        const pixIdx = ri * nT + ti;
        if (c1Center < minValidIdx || e0 <= 0) continue;

        let rWave = 0, rSnap = 0;
        if (!isLog) {
          [rWave, rSnap] = evalUnifiedLag(c0, tauCenter);
        } else {
          const tauLo = ri > 0 ? Math.sqrt(tauList[ri - 1] * tauCenter) : tauCenter * 0.96;
          const tauHi = ri + 1 < nR ? Math.sqrt(tauCenter * tauList[ri + 1]) : tauCenter * 1.04;
          const spanMs = tauHi - tauLo;
          if (spanMs <= 1.2) {
            [rWave, rSnap] = evalUnifiedLag(c0, tauCenter);
          } else {
            const nSub = Math.min(16, Math.max(2, Math.ceil(spanMs / 0.95)));
            let maxRW = 0, sumRW = 0, maxRS = 0, sumRS = 0;
            for (let s = 0; s < nSub; s++) {
              const subTau = tauLo + ((s + 0.5) / nSub) * spanMs;
              const [rw, rs] = evalUnifiedLag(c0, subTau);
              if (rw > maxRW) maxRW = rw;
              sumRW += rw;
              if (rs > maxRS) maxRS = rs;
              sumRS += rs;
            }
            rWave = 0.88 * maxRW + 0.12 * (sumRW / nSub);
            rSnap = 0.88 * maxRS + 0.12 * (sumRS / nSub);
          }
        }

        const g1 = Math.min(nGrid - 1, Math.max(0, Math.round(c1Center / stride)));
        const e1 = eArr[g1], a1 = asymArr[g1], tb1 = turbArr[g1];
        const ePair = Math.sqrt(e0 * e1);

        const valG = Math.max(0, Math.min(1, Math.pow(ePair, 0.84) * Math.pow(rWave, 0.84)));
        const asymPair = Math.sqrt(a0 * a1);
        const snapTerm = 0.22 + 0.78 * Math.pow(Math.max(rWave, rSnap), 0.78);
        const valR = Math.max(0, Math.min(1, Math.pow(ePair, 0.82) * Math.pow(asymPair, 0.68) * snapTerm * 1.48));
        const valB = Math.max(0, Math.min(1, 0.60 * tb0 + 0.26 * tb1 + 0.54 * Math.sqrt(tb0 * tb1)));

        rgb[pixIdx * 3] = Math.round(valR * 255);
        rgb[pixIdx * 3 + 1] = Math.round(valG * 255);
        rgb[pixIdx * 3 + 2] = Math.round(valB * 255);
        lag[pixIdx] = Math.round(rWave * 255);
      }
    }
    return { rgb, lag };
  }

  const logGrid = buildGrid(logTauMs, true);
  const linGrid = opts.skipLinear ? null : buildGrid(linTauMs, false);

  let stft = null, fHz = null, nF = 0;
  if (includeStft) {
    nF = 56;
    const nWin = 1024;
    fHz = [];
    for (let fi = 1; fi <= nF; fi++) fHz.push(Math.round((fi * 2 * WORK_SR) / nWin));
    const stftRaw = new Float32Array(nF * nT);
    let maxDb = -100;
    for (let ti = 0; ti < nT; ti++) {
      const c0 = startIdx + Math.round((tMs[ti] / 1000) * WORK_SR);
      for (let fi = 1; fi <= nF; fi++) {
        let re = 0, im = 0;
        const w0 = (2 * Math.PI * (fi * 2)) / nWin;
        for (let n = 0; n < nWin; n += 4) {
          const idx = c0 - (nWin >> 1) + n;
          if (idx < 0 || idx >= buf.length) continue;
          const h = 0.5 * (1 - Math.cos((2 * Math.PI * n) / nWin));
          const s = buf[idx] * h;
          re += s * Math.cos(w0 * n);
          im -= s * Math.sin(w0 * n);
        }
        const magDb = 10 * Math.log10(re * re + im * im + 1e-9);
        stftRaw[(fi - 1) * nT + ti] = magDb;
        if (magDb > maxDb) maxDb = magDb;
      }
    }
    stft = new Uint8Array(nF * nT);
    for (let i = 0; i < stftRaw.length; i++) {
      stft[i] = Math.round(Math.max(0, Math.min(1, (stftRaw[i] - (maxDb - 46)) / 46)) * 255);
    }
  }

  const analysis = {
    durationMs: Number(durMs.toFixed(1)),
    workSampleRate: WORK_SR,
    stepMs,
    minTauMs,
    maxTauMs,
    tMs,
    logTauMs,
    linTauMs,
    fHz,
    nT,
    nLog,
    nLin: linGrid ? nLin : 0,
    nF,
    logRgb: logGrid.rgb,
    logLag: logGrid.lag,
    linRgb: linGrid ? linGrid.rgb : null,
    linLag: linGrid ? linGrid.lag : null,
    stft
  };

  analysis.summary = summarizeLagRgb(analysis, { eArr, asymArr, turbArr, rMaxArr, bestPitchLagMs, startIdx, stride });
  return analysis;
}

/**
 * Extract quantitative 3-tier diagnostics directly from the 1D lag-RGB analysis.
 */
export function summarizeLagRgb(analysis, internals) {
  const { nT, nLog, tMs, logTauMs, logRgb, logLag } = analysis;
  const { eArr, asymArr, turbArr, rMaxArr, bestPitchLagMs, startIdx, stride } = internals;

  const f0List = [];
  const coreRatios = [];
  const leakRatios = [];
  const activeEnergies = [];
  let turbCols = 0;
  let silentClosures = 0;
  let inSpeech = false;
  let prevSilent = false;

  for (let ti = 0; ti < nT; ti++) {
    const c0 = startIdx + Math.round((tMs[ti] / 1000) * WORK_SR);
    const g0 = Math.min(eArr.length - 1, Math.max(0, Math.round(c0 / stride)));
    const e = eArr[g0];
    if (e > 0.08) {
      inSpeech = true;
      activeEnergies.push(e);
      prevSilent = false;
    } else if (inSpeech && !prevSilent) {
      silentClosures++;
      prevSilent = true;
    }

    if (turbArr[g0] > 0.35 && rMaxArr[g0] < 0.72) turbCols++;
    if (rMaxArr[g0] >= 0.68 && bestPitchLagMs[g0] >= 2.0 && bestPitchLagMs[g0] <= 12.5 && e > 0.15) {
      f0List.push(1000 / bestPitchLagMs[g0]);
      coreRatios.push(asymArr[g0]);
      leakRatios.push(turbArr[g0]);
    }
  }

  // Tier 1 (0.30 .. 1.95 ms) voiced vocal-tract cavity skeleton log-centroid across local resonance peaks
  const cavPeakTaus = [];
  for (let ti = 0; ti < nT; ti++) {
    const c0 = startIdx + Math.round((tMs[ti] / 1000) * WORK_SR);
    const g0 = Math.min(eArr.length - 1, Math.max(0, Math.round(c0 / stride)));
    if (rMaxArr[g0] < 0.68 || eArr[g0] < 0.20) continue;
    let wLogSum = 0, wSum = 0;
    for (let ri = 2; ri + 1 < nLog; ri++) {
      const tau = logTauMs[ri];
      if (tau < 0.30) continue;
      if (tau > 1.95) break;
      const gPrev = logRgb[((ri - 1) * nT + ti) * 3 + 1];
      const gCur = logRgb[(ri * nT + ti) * 3 + 1];
      const gNext = logRgb[((ri + 1) * nT + ti) * 3 + 1];
      if (gCur >= gPrev && gCur >= gNext && gCur > 18) {
        wLogSum += Math.log(tau) * gCur;
        wSum += gCur;
      }
    }
    if (wSum > 0) cavPeakTaus.push(Math.exp(wLogSum / wSum));
  }

  // Tier 3 (110 .. 720 ms) cross-mora recurrence & robotic copy-rigidity index
  const macroPeaks = [];
  for (let ti = 0; ti < nT; ti++) {
    let colMax = 0;
    for (let ri = 0; ri < nLog; ri++) {
      const tau = logTauMs[ri];
      if (tau < 110 || tau > 720) continue;
      const lVal = logLag[ri * nT + ti] / 255;
      if (lVal > colMax) colMax = lVal;
    }
    if (colMax > 0.05) macroPeaks.push(colMax);
  }

  // Lung drawdown (head 35% vs tail 30% of active speech frames)
  let lungDropDb = 0;
  if (activeEnergies.length >= 6) {
    const nHead = Math.max(2, Math.floor(activeEnergies.length * 0.35));
    const nTail = Math.max(2, Math.floor(activeEnergies.length * 0.30));
    const eHead = median(activeEnergies.slice(0, nHead));
    const eTail = median(activeEnergies.slice(activeEnergies.length - nTail));
    lungDropDb = Number(((eHead - eTail) * 41.5).toFixed(2));
  }

  const medF0 = median(f0List);
  const p10F0 = percentile(f0List, 0.10);
  const p90F0 = percentile(f0List, 0.90);
  const f0SpanSt = (p10F0 > 20 && p90F0 > p10F0) ? 12 * Math.log2(p90F0 / p10F0) : 0;
  const cavMedMs = median(cavPeakTaus);
  const macroP90 = percentile(macroPeaks, 0.90);
  const glottalCore = median(coreRatios);
  const breathLeak = median(leakRatios);

  const flags = [];
  if (macroPeaks.length >= 5 && macroP90 > 0.86 && f0SpanSt < 1.2) {
    flags.push("MACRO_COPY_RIGIDITY (長ラグ母音浮島が結晶状に一致：平坦・単調ロボ声の疑い)");
  }
  if (f0List.length >= 4 && glottalCore < 0.24) {
    flags.push("LOW_GLOTTAL_ASYMMETRY (R芯不足：裏声ファルセットまたは対称合成波の疑い)");
  }
  if (activeEnergies.length >= 10 && Math.abs(lungDropDb) < 0.35) {
    flags.push("FLAT_ENERGY_WALL (肺圧減衰なし：後段AGC張り付きまたは音圧の壁)");
  }

  return {
    voicedFrames: f0List.length,
    medianF0Hz: Number(medF0.toFixed(1)),
    medianT0Ms: medF0 > 0 ? Number((1000 / medF0).toFixed(2)) : 0,
    f0SpanSemitones: Number(f0SpanSt.toFixed(2)),
    cavityMedianMs: Number(cavMedMs.toFixed(3)),
    cavityEquivHz: cavMedMs > 0 ? Math.round(1000 / cavMedMs) : 0,
    glottalCoreAsym: Number(glottalCore.toFixed(3)),
    voicedBreathLeak: Number(breathLeak.toFixed(3)),
    turbulenceRatio: Number((turbCols / Math.max(1, nT)).toFixed(3)),
    closureGaps: Math.max(0, silentClosures - 1),
    macroRecurrenceP90: Number(macroP90.toFixed(3)),
    lungDropDb,
    flags
  };
}
