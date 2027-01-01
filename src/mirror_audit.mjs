/**
 * src/mirror_audit.mjs — Zero-FFT 16-Axis Differential Mirror ("差分の鏡") & Discrimination Auditor
 *
 * Unifies:
 *   1. 1D Time-Domain 10-Axis Physiology Filter (filter1d.mjs, calibrated on PD/CC0 Japanese readings)
 *   2. 3-Tier Log-Lag (0.25..760 ms) RGB Skeleton Tensor (lag_rgb.mjs)
 *   3. 16 Zero-FFT Core + Tier Falsifier Mirrors incorporating yata #5 physical invariants:
 *        - Pause-isolated 5ms sub-frame final-mora decay (L2 vs L1+0.3s+L2 invariant!)
 *        - Voiced-span signed intra-syllable common-cause coupling (sibilant-immune!)
 *        - Interior-voiced Tier-1 cavity seam staircase ratio (peak / median step velocity)
 *        - Broadband-cushioned C->V burst handoff shock (>9 dB vowel-to-obstruent cushion credit)
 *        - Voiced dynamic spread (voicedRmsStdDb) guard against false AGC flags on expressive speech
 *   4. Ideal-Shelf vs Candidate-Shelf Discrimination Matrix & GitHub Issue Markdown Generator.
 *
 * Zero external dependencies. Browser & Node.js ES Module.
 */

import { evaluate10Axes } from "./filter1d.mjs";
import { analyzeLagRgb } from "./lag_rgb.mjs";
import { resampleTo } from "./wav.mjs";

const SHELF_CLIFF_DB = 16.5;

export const DEFAULT_PROTOCOL = Object.freeze({
  L1: "こんにちは、きょうもかわいくしゃべるよ。",
  L2: "さしすせそ、たちつてと、ぱぴぷぺぽ。",
  pauseSec: 0.3,
});

function clamp01(x) {
  if (!Number.isFinite(x)) return 0;
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function round3(x) {
  return Math.round(clamp01(x) * 1000) / 1000;
}

function quantile(arr, q) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const i0 = pos | 0;
  const f = pos - i0;
  return i0 + 1 < s.length ? s[i0] * (1 - f) + s[i0 + 1] * f : s[i0];
}

function pearson(xs, ys) {
  const n = Math.min(xs.length, ys.length);
  if (n < 4) return 0;
  let mx = 0, my = 0;
  for (let i = 0; i < n; i++) {
    mx += xs[i];
    my += ys[i];
  }
  mx /= n;
  my /= n;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) {
    const a = xs[i] - mx;
    const b = ys[i] - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  return dx > 1e-12 && dy > 1e-12 ? num / Math.sqrt(dx * dy) : 0;
}

/**
 * Extract pure 1D time-domain boundary, coupling, seam, and tail invariants (zero FFT!).
 */
export function extractZeroFftInvariants(samplesIn, srIn = 48000, lagAnalysis = null) {
  const sr = 24000;
  const x = resampleTo(samplesIn, srIn, sr);
  const n = x.length;
  if (n < 480) {
    return {
      peak: 0,
      clipRatio: 0,
      maxJump: 0,
      localTailMs: 0,
      cutTailRms: 0,
      flatPeakRatio: 0,
      activeZcr: 0,
      tailTruncatedAtEof: 0,
      voicedRatio: 0,
      voicedSpanCoupling: 0,
      voicedRmsStdDb: 3.5,
      cavitySeamPeakMs: 0,
      cavitySeamMedMs: 0,
      cavitySeamRatio: 1,
      cvShockP75Db: 0,
      cvRoughCount: 0,
      interiorPauseCount: 0,
      deadPauseCount: 0,
      pauseFloorRelDb: -40,
      hotspotTimeMs: 0,
      softBiteDb: -9.5,
      loudBiteDb: -0.8,
      adductionSwingDb: 8.7,
      h2ToH1Db: -2.1,
      midHollowDb: 0.0,
      hfShelfObservable: false,
      hfShelfCliffDb: 0.0,
      hfShelfRiseDb: null,
      hfShelfPresenceDb: -90.0,
      hfShelfLagR: 0.0,
    };
  }

  let rawPeak = 0;
  let clipCount = 0;
  let flatPeaks = 0;
  let maxNativeJump = 0;
  for (let i = 0; i < samplesIn.length; i++) {
    const a = Math.abs(samplesIn[i]);
    if (a > rawPeak) {
      rawPeak = a;
      flatPeaks = 0;
    }
    if (a > 0 && a === rawPeak && samplesIn[i] === samplesIn[i - 1]) flatPeaks++;
    if (a >= 0.995) clipCount++;
    if (i > 0) {
      const d = Math.abs(samplesIn[i] - samplesIn[i - 1]);
      if (d > maxNativeJump) maxNativeJump = d;
    }
  }
  let peak = 1e-8;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(x[i]);
    if (a > peak) peak = a;
  }
  const norm = new Float32Array(n);
  for (let i = 0; i < n; i++) norm[i] = x[i] / peak;

  // 10ms frames (25ms window) + 5ms sub-blocks (10ms window)
  const win = Math.round(sr * 0.025);
  const hop = Math.round(sr * 0.010);
  const frames = [];
  let maxRms = 0;
  for (let s0 = 0; s0 + win <= n; s0 += hop) {
    let sq = 0;
    let d1Sq = 0;
    let d2Sq = 0;
    let zc = 0;
    for (let k = 0; k < win; k++) {
      const v = norm[s0 + k];
      sq += v * v;
      if (k > 0) {
        const d1 = v - norm[s0 + k - 1];
        d1Sq += d1 * d1;
        if ((v >= 0 && norm[s0 + k - 1] < 0) || (v < 0 && norm[s0 + k - 1] >= 0)) zc++;
      }
      if (k > 1) {
        const d2 = v - 2 * norm[s0 + k - 1] + norm[s0 + k - 2];
        d2Sq += d2 * d2;
      }
    }
    const rms = Math.sqrt(sq / win);
    if (rms > maxRms) maxRms = rms;
    const rmsDb = 20 * Math.log10(Math.max(rms, 1e-5));
    const hfProxy = sq > 1e-10 ? d1Sq / (4 * sq) : 0; // Zero-FFT normalized derivative energy (Parsons brightness proxy!)
    const accelDb = 10 * Math.log10(d2Sq / Math.max(1, win - 2) + 1e-12);
    const zcr = zc / win;

    // Fast 1D normalized lag correlation for pitch & voicing (75..500 Hz -> lag 48..320 @ 24kHz)
    let bestR = 0;
    let bestLag = 0;
    if (rms >= 0.018 && s0 + win <= n) {
      const cLen = Math.min(180, win >> 1);
      for (let lag = 48; lag <= 280; lag += 4) {
        if (s0 + lag + cLen > n) break;
        let dot = 0, a2 = 0, b2 = 0;
        for (let m = 0; m < cLen; m += 2) {
          const u = norm[s0 + m];
          const v = norm[s0 + lag + m];
          dot += u * v;
          a2 += u * u;
          b2 += v * v;
        }
        const r = a2 > 1e-10 && b2 > 1e-10 ? dot / Math.sqrt(a2 * b2) : 0;
        if (r > bestR) {
          bestR = r;
          bestLag = lag;
        }
      }
      if (bestLag >= 96) {
        const hLag = bestLag >> 1;
        let dot = 0, a2 = 0, b2 = 0;
        const cLen = Math.min(180, win >> 1);
        for (let m = 0; m < cLen; m += 2) {
          const u = norm[s0 + m];
          const v = norm[s0 + hLag + m];
          dot += u * v;
          a2 += u * u;
          b2 += v * v;
        }
        const rH = a2 > 1e-10 && b2 > 1e-10 ? dot / Math.sqrt(a2 * b2) : 0;
        if (rH >= bestR * 0.9) {
          bestR = rH;
          bestLag = hLag;
        }
      }
    }
    const voiced = bestR >= 0.66 && zcr < 0.28 && bestLag > 0;
    frames.push({
      tSec: (s0 + win * 0.5) / sr,
      rms,
      rmsDb,
      hfProxy,
      accelDb,
      zcr,
      voiced,
      f0: voiced ? sr / bestLag : 0,
    });
  }

  const activeThr = Math.max(0.03, maxRms * 0.12);
  const activeIdx = [];
  for (let i = 0; i < frames.length; i++) {
    if (frames[i].rms >= activeThr) activeIdx.push(i);
  }

  // 1. Pause-isolated 5ms sub-frame final-mora decay (C5)
  let tailTruncatedAtEof = 0;
  let localTailMs = 40;
  if (activeIdx.length >= 3) {
    const eofLen = Math.min(n, Math.round(sr * 0.015));
    let eofSq = 0;
    for (let i = n - eofLen; i < n; i++) eofSq += norm[i] * norm[i];
    if (Math.sqrt(eofSq / eofLen) >= activeThr) tailTruncatedAtEof = 1;

    const lastAct = activeIdx[activeIdx.length - 1];
    let segStart = lastAct;
    while (segStart > activeIdx[0] && frames[segStart - 1].rms >= activeThr) segStart--;
    let segMax = 0;
    for (let i = segStart; i <= lastAct; i++) if (frames[i].rms > segMax) segMax = frames[i].rms;

    const subWin = Math.round(sr * 0.010);
    const subHop = Math.round(sr * 0.005);
    const sStart = Math.max(0, segStart * hop);
    const sLim = Math.min(n, Math.round(frames[lastAct].tSec * sr) + win + Math.round(sr * 0.14));
    const subRms = [];
    const subT = [];
    for (let s0 = sStart; s0 + subWin <= sLim; s0 += subHop) {
      let sq = 0;
      for (let k = 0; k < subWin; k++) sq += norm[s0 + k] * norm[s0 + k];
      subRms.push(Math.sqrt(sq / subWin));
      subT.push((s0 + subWin * 0.5) / sr);
    }
    if (subRms.length >= 2 && segMax > 1e-6) {
      let bAnchor = 0;
      for (let b = 0; b < subRms.length; b++) {
        if (subT[b] <= frames[lastAct].tSec + 0.006 && subRms[b] >= segMax * 0.12) bAnchor = b;
      }
      const floor = Math.min(activeThr, Math.max(0.006, segMax * 0.12));
      let bEnd = bAnchor;
      let runMin = subRms[bAnchor];
      for (let b = bAnchor + 1; b < subRms.length; b++) {
        if (subRms[b] < floor) break;
        if (subRms[b] > runMin * 1.45 && subRms[b] > floor * 1.8) break;
        if (subRms[b] < runMin) runMin = subRms[b];
        bEnd = b;
      }
      let bHigh = 0;
      for (let b = bEnd; b >= 0; b--) {
        if (subRms[b] >= segMax * 0.65) {
          bHigh = b;
          break;
        }
      }
      localTailMs = Number((Math.max(0, subT[bEnd] - subT[bHigh]) * 1000).toFixed(1));
    }
  }

  // Keep the historical C5 timing. Separately measure the energy in the
  // final 5 ms before a sustained drop to the T10 floor. A zero crossing
  // can hide a hard cut from the peak jump measurement.
  const block = Math.round(sr * 0.005);
  let stop = n, preEnergy = 0;
  const floor = 10 ** (-72 / 20);
  while (stop > 0 && Math.abs(norm[stop - 1]) <= floor) stop--;
  if (n - stop >= block && stop >= block) {
    for (let k = stop - block; k < stop; k++) preEnergy += norm[k] ** 2;
  }

  // 2. Voiced ratio, voiced RMS spread, and voiced-span signed intra-syllable coupling (C3, C4, T9)
  const actFrames = activeIdx.map((i) => frames[i]);
  const vFrames = actFrames.filter((f) => f.voiced);
  const voicedRatio = actFrames.length ? vFrames.length / actFrames.length : 0;

  let voicedRmsStdDb = 3.5;
  if (vFrames.length >= 8) {
    let mu = 0;
    for (const f of vFrames) mu += f.rmsDb;
    mu /= vFrames.length;
    let vr = 0;
    for (const f of vFrames) vr += (f.rmsDb - mu) * (f.rmsDb - mu);
    voicedRmsStdDb = Math.sqrt(vr / vFrames.length);
  }

  const gCoup = Math.max(
    Math.abs(pearson(actFrames.map((f) => f.rms), actFrames.map((f) => f.hfProxy))),
    vFrames.length >= 4 ? Math.abs(pearson(vFrames.map((f) => f.rms), vFrames.map((f) => f.f0))) : 0,
    vFrames.length >= 4 ? Math.abs(pearson(vFrames.map((f) => f.rms), vFrames.map((f) => f.hfProxy))) : 0
  );
  let spanCoup = 0;
  if (vFrames.length >= 12) {
    const spans = [];
    let cur = [];
    for (const f of vFrames) {
      if (cur.length && f.tSec - cur[cur.length - 1].tSec > 0.025) {
        if (cur.length >= 6) spans.push(cur);
        cur = [];
      }
      cur.push(f);
    }
    if (cur.length >= 6) spans.push(cur);
    if (spans.length >= 2) {
      let wSum = 0, sF0 = 0, sHf = 0;
      for (const sp of spans) {
        const rs = sp.map((f) => f.rms);
        let mu = 0;
        for (const r of rs) mu += r;
        mu /= rs.length;
        let vr = 0;
        for (const r of rs) vr += (r - mu) * (r - mu);
        if (Math.sqrt(vr / rs.length) / Math.max(mu, 1e-6) < 0.05) continue;
        sF0 += sp.length * pearson(rs, sp.map((f) => f.f0));
        sHf += sp.length * pearson(rs, sp.map((f) => f.hfProxy));
        wSum += sp.length;
      }
      if (wSum >= 12) spanCoup = Math.max(Math.abs(sF0 / wSum), Math.abs(sHf / wSum));
    }
  }
  const voicedSpanCoupling = Number(Math.max(gCoup, spanCoup).toFixed(3));

  // 3. Cushioned C->V handoff shock (T8, Zero-FFT 2nd-difference acceleration + >9 dB broadband cushion credit)
  const handoffShocks = [];
  let hotspotTimeMs = 0;
  let worstHotspotVal = 0;
  for (let i = 2; i + 2 < frames.length; i++) {
    if (!(!frames[i - 1].voiced && frames[i].voiced && frames[i + 1].voiced)) continue;
    if (frames[i].rms < activeThr * 0.5) continue;
    let maxObstrAcc = -120;
    let maxObstrRmsDb = -120;
    let hasObstr = false;
    for (let k = Math.max(0, i - 4); k < i; k++) {
      if (!frames[k].voiced && frames[k].rms >= 0.006) {
        hasObstr = true;
        if (frames[k].accelDb > maxObstrAcc) maxObstrAcc = frames[k].accelDb;
        if (frames[k].rmsDb > maxObstrRmsDb) maxObstrRmsDb = frames[k].rmsDb;
      }
    }
    if (!hasObstr) continue;
    let vAcc = 0, vRmsDb = 0, vN = 0;
    for (let k = i + 1; k <= Math.min(frames.length - 1, i + 6); k++) {
      if (frames[k].voiced && frames[k].rms >= activeThr * 0.6) {
        vAcc += frames[k].accelDb;
        vRmsDb += frames[k].rmsDb;
        vN++;
      }
    }
    if (vN < 2) continue;
    const cushionDb = Math.max(0, vRmsDb / vN - maxObstrRmsDb - 9);
    const shockDb = Math.max(0, maxObstrAcc - vAcc / vN - cushionDb);
    handoffShocks.push(shockDb);
    if (shockDb > worstHotspotVal) {
      worstHotspotVal = shockDb;
      hotspotTimeMs = Math.round(frames[i].tSec * 1000);
    }
  }
  const cvShockP75Db = Number(quantile(handoffShocks, 0.75).toFixed(2));
  const cvRoughCount = handoffShocks.filter((v) => v >= 7.5).length;

  // 4. Tier-1 (0.30..1.95 ms) interior-voiced cavity seam staircase ratio (T7)
  let cavitySeamPeakMs = 0;
  let cavitySeamMedMs = 0;
  let cavitySeamRatio = 1;
  if (lagAnalysis && lagAnalysis.nT >= 8) {
    const { nT, nLog, tMs, logTauMs, logRgb } = lagAnalysis;
    const colTau = new Float64Array(nT);
    const colValid = new Uint8Array(nT);
    for (let ti = 0; ti < nT; ti++) {
      const fIdx = Math.min(frames.length - 1, Math.max(0, Math.round((tMs[ti] / 1000) / 0.01)));
      if (!frames[fIdx]?.voiced || frames[fIdx].rms < activeThr) continue;
      let wLog = 0, wS = 0;
      for (let ri = 1; ri + 1 < nLog; ri++) {
        const tau = logTauMs[ri];
        if (tau < 0.30) continue;
        if (tau > 1.95) break;
        const gVal = logRgb[(ri * nT + ti) * 3 + 1];
        if (gVal > 14) {
          wLog += Math.log(tau) * gVal;
          wS += gVal;
        }
      }
      if (wS > 0) {
        colTau[ti] = Math.exp(wLog / wS);
        colValid[ti] = 1;
      }
    }
    const steps = [];
    for (let ti = 2; ti + 1 < nT; ti++) {
      if (colValid[ti - 2] && colValid[ti - 1] && colValid[ti] && colValid[ti + 1]) {
        const stp = Math.abs(colTau[ti] - colTau[ti - 1]);
        steps.push(stp);
        if (stp * 24 > worstHotspotVal) {
          worstHotspotVal = stp * 24;
          hotspotTimeMs = Math.round(tMs[ti]);
        }
      }
    }
    if (steps.length >= 6) {
      cavitySeamMedMs = Number(quantile(steps, 0.5).toFixed(4));
      cavitySeamPeakMs = Number(quantile(steps, 0.95).toFixed(4));
      cavitySeamRatio = Number((cavitySeamPeakMs / Math.max(0.018, cavitySeamMedMs)).toFixed(2));
    }
  }

  // 5. Interior pause respiratory life vs dead digital zero vacuum (T10)
  let interiorPauseCount = 0;
  let deadPauseCount = 0;
  let pauseFloorRelDb = -42;
  if (activeIdx.length >= 6) {
    // Scan the original PCM between active frames. A whole-pause RMS
    // hides a dropout under neighboring breath. A quiet microphone can
    // also fall below -72 dB without losing any samples.
    const start = Math.round(frames[activeIdx[0]].tSec * srIn);
    const end = Math.round(frames[activeIdx.at(-1)].tSec * srIn);
    const width = Math.max(1, Math.round(0.14 * srIn));
    const quiet = width * (activeThr * 0.45 * rawPeak) ** 2;
    let sq = 0, minSq = Infinity, zeros = 0, inPause = false;
    for (let k = start; k < end; k++) {
      sq += samplesIn[k] ** 2;
      if (k >= start + width) sq -= samplesIn[k - width] ** 2;
      zeros = samplesIn[k] === 0 ? zeros + 1 : 0;
      if (k + 1 < start + width) continue;
      if (zeros === width) deadPauseCount++;
      if (sq < quiet) {
        if (!inPause) interiorPauseCount++;
        minSq = Math.min(minSq, sq);
      }
      inPause = sq < quiet;
    }
    if (interiorPauseCount) {
      const rms = Math.sqrt(Math.max(0, minSq) / width) / rawPeak;
      pauseFloorRelDb = Number((20 * Math.log10(rms + 1e-7)).toFixed(1));
    }
  }

  // 6. Zero-FFT 1D 3-Band Energy Tilt & High-Band Periodicity Lock (T11 Android Metallic Comb Detector)
  // Pure time-domain Zavalishin SVF split on 24kHz norm[]: Low (<1200Hz), Mid (1200-2500Hz), High (2500-5000Hz)
  let midToLowDb = -12.5;
  let highToLowDb = -14.5;
  let highPeriodicityR = 0.46;
  if (vFrames.length >= 3) {
    const lowArr = new Float32Array(n);
    const midArr = new Float32Array(n);
    const highArr = new Float32Array(n);
    const runSvf = (dst, fHz, bwHz, mode) => {
      const g = Math.tan((Math.PI * fHz) / sr);
      const k = mode === "lp" ? 1.4142 : Math.max(0.1, bwHz / fHz);
      const a1 = 1.0 / (1.0 + g * (g + k));
      const a2 = g * a1;
      const a3 = g * a2;
      let ic1 = 0.0, ic2 = 0.0;
      for (let i = 0; i < n; i++) {
        const v3 = norm[i] - ic2;
        const v1 = a1 * ic1 + a2 * v3;
        const v2 = ic2 + a2 * ic1 + a3 * v3;
        ic1 = 2.0 * v1 - ic1;
        ic2 = 2.0 * v2 - ic2;
        dst[i] = mode === "lp" ? v2 : k * v1;
      }
    };
    runSvf(lowArr, 1150.0, 900.0, "lp");
    runSvf(midArr, 1800.0, 1300.0, "bp");
    runSvf(highArr, 3650.0, 2300.0, "bp");

    const m2l = [], h2l = [], hRs = [];
    for (const vf of vFrames) {
      if (vf.f0 < 110 || vf.f0 > 520) continue;
      const s0 = Math.max(0, Math.min(n - win, Math.round(vf.tSec * sr - win * 0.5)));
      const L0 = Math.max(24, Math.min(240, Math.round(sr / vf.f0)));
      let eL = 0, eM = 0, eH = 0;
      for (let k = 0; k < win; k++) {
        const l = lowArr[s0 + k], m = midArr[s0 + k], h = highArr[s0 + k];
        eL += l * l;
        eM += m * m;
        eH += h * h;
      }
      if (eL > 1e-9) {
        m2l.push(10 * Math.log10((eM + 1e-12) / eL));
        h2l.push(10 * Math.log10((eH + 1e-12) / eL));
      }
      const cLen = win - L0;
      if (cLen > 48) {
        let dot = 0, a2 = 0, b2 = 0;
        for (let k = 0; k < cLen; k++) {
          const u = highArr[s0 + k], v = highArr[s0 + L0 + k];
          dot += u * v;
          a2 += u * u;
          b2 += v * v;
        }
        if (a2 > 1e-11 && b2 > 1e-11) hRs.push(dot / Math.sqrt(a2 * b2));
      }
    }
    const med = (arr, fb) => {
      if (!arr.length) return fb;
      const st = [...arr].sort((a, b) => a - b);
      return st[st.length >> 1];
    };
    midToLowDb = Number(med(m2l, -12.5).toFixed(2));
    highToLowDb = Number(med(h2l, -14.5).toFixed(2));
    highPeriodicityR = Number(med(hRs, 0.46).toFixed(3));
  }

  // 7. Zero-FFT 1D Intra-Phrase Dynamic Glottal Adduction Swing (T12 Slack Whisper Mumble Detector)
  // Compares 1.1-3.3 kHz vocal bite/presence relative to <650 Hz H1 foundation between loudest 30%
  // accented vowel cores and softest 30% tail/unaccented voiced frames.
  let softBiteDb = -9.5;
  let loudBiteDb = -0.8;
  let adductionSwingDb = 8.7;
  if (vFrames.length >= 6) {
    const fundArr = new Float32Array(n);
    const biteArr = new Float32Array(n);
    const runSvf2 = (dst, fHz, bwHz, mode) => {
      const g = Math.tan((Math.PI * fHz) / sr);
      const k = mode === "lp" ? 1.4142 : Math.max(0.1, bwHz / fHz);
      const a1 = 1.0 / (1.0 + g * (g + k));
      const a2 = g * a1;
      const a3 = g * a2;
      let ic1 = 0.0, ic2 = 0.0;
      for (let i = 0; i < n; i++) {
        const v3 = norm[i] - ic2;
        const v1 = a1 * ic1 + a2 * v3;
        const v2 = ic2 + a2 * ic1 + a3 * v3;
        ic1 = 2.0 * v1 - ic1;
        ic2 = 2.0 * v2 - ic2;
        dst[i] = mode === "lp" ? v2 : k * v1;
      }
    };
    runSvf2(fundArr, 650.0, 500.0, "lp");
    runSvf2(biteArr, 2200.0, 2200.0, "bp");

    const vBites = [];
    for (const vf of vFrames) {
      if (vf.rms < 0.045) continue;
      const s0 = Math.max(0, Math.min(n - win, Math.round(vf.tSec * sr - win * 0.5)));
      let eF = 0, eB = 0;
      for (let k = 0; k < win; k++) {
        const fv = fundArr[s0 + k], bv = biteArr[s0 + k];
        eF += fv * fv;
        eB += bv * bv;
      }
      if (eF > 1e-10) {
        vBites.push({
          rms: vf.rms,
          biteDb: 10 * Math.log10((eB + 1e-12) / eF),
        });
      }
    }
    if (vBites.length >= 6) {
      vBites.sort((a, b) => a.rms - b.rms);
      const kQ = Math.max(1, Math.floor(vBites.length * 0.30));
      let sSoft = 0, sLoud = 0;
      for (let i = 0; i < kQ; i++) {
        sSoft += vBites[i].biteDb;
        sLoud += vBites[vBites.length - 1 - i].biteDb;
      }
      softBiteDb = Number((sSoft / kQ).toFixed(2));
      loudBiteDb = Number((sLoud / kQ).toFixed(2));
      adductionSwingDb = Number((loudBiteDb - softBiteDb).toFixed(2));
    }
  }

  // 8. Zero-FFT 1D H2-vs-H1 Bottle Resonance & Mid-Pharynx Hollow Detector (T13 Male Falsetto Disguise)
  // Measures whether 2*F0 (~540-960 Hz) overpowers the H1 fundamental (<440 Hz) like a strained male falsetto bottle resonance.
  let h2ToH1Db = -2.1;
  let midHollowDb = 0.0;
  if (vFrames.length >= 5) {
    const h1Arr = new Float32Array(n);
    const h2Arr = new Float32Array(n);
    const brArr = new Float32Array(n);
    const pkArr = new Float32Array(n);
    const runSvf3 = (dst, fHz, bwHz, mode) => {
      const g = Math.tan((Math.PI * fHz) / sr);
      const k = mode === "lp" ? 1.4142 : Math.max(0.1, bwHz / fHz);
      const a1 = 1.0 / (1.0 + g * (g + k));
      const a2 = g * a1;
      const a3 = g * a2;
      let ic1 = 0.0, ic2 = 0.0;
      for (let i = 0; i < n; i++) {
        const v3 = norm[i] - ic2;
        const v1 = a1 * ic1 + a2 * v3;
        const v2 = ic2 + a2 * ic1 + a3 * v3;
        ic1 = 2.0 * v1 - ic1;
        ic2 = 2.0 * v2 - ic2;
        dst[i] = mode === "lp" ? v2 : k * v1;
      }
    };
    runSvf3(h1Arr, 430.0, 340.0, "lp");
    runSvf3(h2Arr, 730.0, 360.0, "bp");
    runSvf3(brArr, 1550.0, 800.0, "bp");
    runSvf3(pkArr, 2850.0, 850.0, "bp");

    const h2h1List = [];
    const holList = [];
    for (const vf of vFrames) {
      if (vf.rms < 0.05 || vf.f0 < 245) continue;
      const s0 = Math.max(0, Math.min(n - win, Math.round(vf.tSec * sr - win * 0.5)));
      let e1 = 0, e2 = 0, eBr = 0, ePk = 0;
      for (let k = 0; k < win; k++) {
        e1 += h1Arr[s0 + k] * h1Arr[s0 + k];
        e2 += h2Arr[s0 + k] * h2Arr[s0 + k];
        eBr += brArr[s0 + k] * brArr[s0 + k];
        ePk += pkArr[s0 + k] * pkArr[s0 + k];
      }
      if (e1 > 1e-10) {
        const r21 = 10 * Math.log10((e2 + 1e-12) / e1);
        const rBr = 10 * Math.log10((eBr + 1e-12) / e1);
        const rPk = 10 * Math.log10((ePk + 1e-12) / e1);
        h2h1List.push(r21);
        holList.push(Math.max(0, 0.5 * (r21 + rPk) - rBr));
      }
    }
    if (h2h1List.length >= 4) {
      h2h1List.sort((a, b) => a - b);
      holList.sort((a, b) => a - b);
      h2ToH1Db = Number(h2h1List[h2h1List.length >> 1].toFixed(2));
      midHollowDb = Number(holList[Math.floor(holList.length * 0.75)].toFixed(2));
    }
  }

  // 8b. Zero-FFT 1D Unvoiced Consonant Dry-Scratch vs Moist Oral-Body Ratio (T18 Dry Consonant Detector)
  //Evaluated at native sample rate (srIn, e.g. 48 kHz) so 5.5-13 kHz uncoupled sandpaper hiss is never masked by 24 kHz resampling.
  let consDryScratchDb = -3.5;
  if (frames.length >= 8 && samplesIn.length >= 960) {
    const srC = srIn >= 22050 ? srIn : sr;
    const srcC = srIn >= 22050 ? samplesIn : norm;
    const nC = srcC.length;
    const winC = Math.round(srC * 0.020);
    const cMidArr = new Float32Array(nC);
    const cHiArr = new Float32Array(nC);
    const runConsBp = (dst, fHz, bwHz) => {
      const fClamped = Math.min(0.43 * srC, fHz);
      const g = Math.tan((Math.PI * fClamped) / srC);
      const k = Math.max(0.12, Math.min(1.85, bwHz / fClamped));
      const a1 = 1.0 / (1.0 + g * (g + k));
      const a2 = g * a1;
      const a3 = g * a2;
      let ic1 = 0.0, ic2 = 0.0;
      for (let i = 0; i < nC; i++) {
        const v3 = srcC[i] - ic2;
        const v1 = a1 * ic1 + a2 * v3;
        const v2 = ic2 + a2 * ic1 + a3 * v3;
        ic1 = 2.0 * v1 - ic1;
        ic2 = 2.0 * v2 - ic2;
        dst[i] = k * v1;
      }
    };
    runConsBp(cMidArr, 2850.0, 2300.0);
    runConsBp(cHiArr, srC >= 36000 ? 8400.0 : 7400.0, srC >= 36000 ? 5600.0 : 4000.0);
    const uvRatios = [];
    for (const fr of frames) {
      if (!fr.voiced && fr.zcr >= 0.16 && fr.rms >= maxRms * 0.032) {
        const s0 = Math.max(0, Math.min(nC - winC, Math.round(fr.tSec * srC - winC * 0.5)));
        let eM = 0, eH = 0;
        for (let k = 0; k < winC; k++) {
          eM += cMidArr[s0 + k] * cMidArr[s0 + k];
          eH += cHiArr[s0 + k] * cHiArr[s0 + k];
        }
        if (eM > 1e-13) uvRatios.push(10 * Math.log10((eH + 1e-14) / eM));
      }
    }
    if (uvRatios.length >= 2) {
      uvRatios.sort((a, b) => a - b);
      consDryScratchDb = Number(uvRatios[Math.floor(uvRatios.length * 0.75)].toFixed(2));
    }
  }

  // 9. Zero-FFT 1D Adult-Male F3 Band Lock (tau = 0.40..0.51 ms => ~1960..2500 Hz)
  let maleF3BandG = 0.05;
  if (lagAnalysis && lagAnalysis.nT >= 4) {
    const { nT, nLog, logTauMs, logRgb } = lagAnalysis;
    const activeCols = [];
    for (let ti = 0; ti < nT; ti++) {
      let sCol = 0;
      for (let ri = 0; ri < nLog; ri++) sCol += logRgb[(ri * nT + ti) * 3 + 1];
      if (sCol / Math.max(1, nLog) > 6) activeCols.push(ti);
    }
    if (activeCols.length >= 4) {
      let sumG = 0, cntG = 0;
      for (let ri = 0; ri < nLog; ri++) {
        const tau = logTauMs[ri];
        if (tau >= 0.40 && tau <= 0.51) {
          for (const ti of activeCols) {
            sumG += logRgb[(ri * nT + ti) * 3 + 1] / 255.0;
            cntG++;
          }
        }
      }
      if (cntG > 0) maleF3BandG = Number((sumG / cntG).toFixed(3));
    }
  }

  // 10. Zero-FFT 1D Fixed Waveguide Comb Prominence (~0.69ms) & Macro Pitch-Shelf Recurrence Lock (T20 Anti-Robot Detector)
  let comb07Prominence = 0.0;
  let macroShelfG = 0.20;
  if (lagAnalysis && lagAnalysis.nT >= 4) {
    const { nT, nLog, logTauMs, logRgb } = lagAnalysis;
    const meanLagBand = (t0, t1) => {
      let s = 0, c = 0;
      for (let ri = 0; ri < nLog; ri++) {
        const tau = logTauMs[ri];
        if (tau >= t0 && tau <= t1) {
          for (let ti = 0; ti < nT; ti++) {
            s += logRgb[(ri * nT + ti) * 3 + 1] / 255.0;
            c++;
          }
        }
      }
      return c > 0 ? s / c : 0.0;
    };
    const gComb = meanLagBand(0.64, 0.75);
    const gFlank = 0.5 * (meanLagBand(0.48, 0.56) + meanLagBand(0.88, 1.02));
    comb07Prominence = Number((gComb - gFlank).toFixed(3));
    macroShelfG = Number(meanLagBand(34.0, 160.0).toFixed(3));
  }

  // 11. Zero-FFT 1D Subharmonic Period-Doubling / Octave-Crack Detector (T22: catches F0/2 ~190Hz alternating-cycle diplophonia on ~380Hz female vowels!)
  let subharmonicCrackCount = 0;
  if (frames.length >= 8) {
    for (const fr of frames) {
      if (fr.rms < maxRms * 0.20 || fr.zcr > 0.24) continue;
      const s0 = Math.max(0, Math.min(n - win, Math.round(fr.tSec * sr - win * 0.5)));
      // Compare best correlation in female modal F0 band (315..450 Hz -> lag 53..76 @ 24kHz) vs half-frequency octave crack (158..225 Hz -> lag 106..152 @ 24kHz)
      let bestHalfR = 0, bestModalR = 0, bestModalLag = 64;
      const cLen = 160;
      for (let L = 53; L <= 78; L++) {
        let dot = 0, a2 = 0, b2 = 0;
        for (let k = 0; k < cLen; k += 2) {
          const u = norm[s0 + k], v = norm[s0 + L + k];
          dot += u * v; a2 += u * u; b2 += v * v;
        }
        const r = (a2 > 1e-10 && b2 > 1e-10) ? dot / Math.sqrt(a2 * b2) : 0;
        if (r > bestModalR) { bestModalR = r; bestModalLag = L; }
      }
      if (bestModalR >= 0.58 && bestModalLag > 53 && bestModalLag < 78) {
        const L2 = bestModalLag * 2;
        if (s0 + L2 + cLen <= n) {
          let dot = 0, a2 = 0, b2 = 0;
          for (let k = 0; k < cLen; k += 2) {
            const u = norm[s0 + k], v = norm[s0 + L2 + k];
            dot += u * v; a2 += u * u; b2 += v * v;
          }
          bestHalfR = (a2 > 1e-10 && b2 > 1e-10) ? dot / Math.sqrt(a2 * b2) : 0;
          // True octave period-doubling: 2*L0 correlates significantly higher than 1*L0 while odd-cycle correlation dips!
          if (bestHalfR >= 0.76 && bestHalfR - bestModalR >= 0.036) {
            subharmonicCrackCount++;
          }
        }
      }
    }
  }

  // 12. Zero-FFT 1D Cochlear ERB (1.8-5.5 kHz) Phase-Locked Impulse-Train Buzzer Crest Detector (T23)
  let cochlearBuzzCrestMed = 2.5;
  let cochlearBuzzCrestP90 = 3.2;
  if (samplesIn.length >= 960) {
    const srNative = Math.max(8000, srIn);
    const aHpB = Math.exp((-2.0 * Math.PI * 1800.0) / srNative);
    const aLpB = 1.0 - Math.exp((-2.0 * Math.PI * 5500.0) / srNative);
    const hbSig = new Float32Array(samplesIn.length);
    let pxB = 0.0, hpYB = 0.0, lpYB = 0.0;
    for (let i = 0; i < samplesIn.length; i++) {
      const x = samplesIn[i];
      hpYB = aHpB * (hpYB + x - pxB);
      pxB = x;
      lpYB += aLpB * (hpYB - lpYB);
      hbSig[i] = lpYB;
    }
    const wB = Math.max(160, Math.round(0.020 * srNative));
    const hB = Math.max(80, Math.round(0.010 * srNative));
    let maxRmsB = 0.0;
    for (let i = 0; i + wB <= samplesIn.length; i += hB) {
      let s2 = 0.0;
      for (let k = 0; k < wB; k++) s2 += samplesIn[i + k] * samplesIn[i + k];
      const r = Math.sqrt(s2 / wB);
      if (r > maxRmsB) maxRmsB = r;
    }
    const hbCrests = [];
    for (let i = 0; i + wB <= samplesIn.length; i += hB) {
      let s2 = 0.0, hs2 = 0.0, hpk = 0.0, zc = 0;
      for (let k = 0; k < wB - 1; k++) {
        const v = samplesIn[i + k];
        s2 += v * v;
        const hv = Math.abs(hbSig[i + k]);
        hs2 += hv * hv;
        if (hv > hpk) hpk = hv;
        if ((v >= 0) !== (samplesIn[i + k + 1] >= 0)) zc++;
      }
      const r = Math.sqrt(s2 / wB);
      if (r < maxRmsB * 0.25 || zc / wB > 0.22) continue;
      hbCrests.push(hpk / Math.max(1e-9, Math.sqrt(hs2 / wB)));
    }
    if (hbCrests.length >= 4) {
      hbCrests.sort((a, b) => a - b);
      cochlearBuzzCrestMed = Number(hbCrests[hbCrests.length >> 1].toFixed(3));
      cochlearBuzzCrestP90 = Number(hbCrests[Math.min(hbCrests.length - 1, Math.floor(hbCrests.length * 0.9))].toFixed(3));
    }
  }

  // 13. Zero-FFT 1D Cul-de-Sac Pinched-Nose Twang & Whisper High-Band Metallic Sizzle Detector (T24)
  let oralToMurMedDb = 1.2;
  let twangToOralMedDb = -16.0;
  let twangToOralP75Db = -14.0;
  let whisperSizzleMedDb = -20.0;
  let whisperSizzleP75Db = -18.0;
  if (samplesIn.length >= 960) {
    const srNative = Math.max(8000, srIn);
    const nNat = samplesIn.length;
    const runBpNat = (fHz, bwHz) => {
      const out = new Float32Array(nNat);
      if (fHz >= 0.46 * srNative) return out;
      const g = Math.tan((Math.PI * fHz) / srNative);
      const k = Math.max(0.08, bwHz / fHz);
      const a1 = 1.0 / (1.0 + g * (g + k));
      const a2 = g * a1;
      const a3 = g * a2;
      let ic1 = 0.0, ic2 = 0.0;
      for (let i = 0; i < nNat; i++) {
        const v3 = samplesIn[i] - ic2;
        const v1 = a1 * ic1 + a2 * v3;
        const v2 = ic2 + a2 * ic1 + a3 * v3;
        ic1 = 2.0 * v1 - ic1;
        ic2 = 2.0 * v2 - ic2;
        out[i] = k * v1;
      }
      return out;
    };
    const bMurmur = runBpNat(350.0, 220.0);
    const bOpenF1 = runBpNat(820.0, 480.0);
    const bOralF2 = runBpNat(1600.0, 900.0);
    const bTwang  = runBpNat(Math.min(4150.0, 0.42 * srNative), 1600.0);
    const bWarmW  = runBpNat(1250.0, 1400.0);
    const hasHiSizzle = srNative >= 24000;
    const bSizz1  = hasHiSizzle ? runBpNat(5600.0, 2400.0) : null;
    const bSizz2  = srNative >= 28000 ? runBpNat(8800.0, 3800.0) : null;

    const wP = Math.max(160, Math.round(0.020 * srNative));
    const hP = Math.max(80, Math.round(0.010 * srNative));
    let maxRmsP = 1e-9;
    const frList = [];
    for (let s0 = 0; s0 + wP <= nNat; s0 += hP) {
      let sq = 0.0;
      for (let k = 0; k < wP; k++) sq += samplesIn[s0 + k] * samplesIn[s0 + k];
      const r = Math.sqrt(sq / wP);
      if (r > maxRmsP) maxRmsP = r;
      frList.push({ s0, r });
    }
    const f1ToMurArr = [];
    const twToOralArr = [];
    const sizzArr = [];
    for (const fr of frList) {
      if (fr.r < maxRmsP * 0.16) continue;
      let eM = 1e-12, eF1 = 1e-12, eF2 = 1e-12, eTw = 1e-12, eWw = 1e-12, eSz = 1e-12, zc = 0;
      for (let i = fr.s0; i < fr.s0 + wP; i++) {
        eM += bMurmur[i] * bMurmur[i];
        eF1 += bOpenF1[i] * bOpenF1[i];
        eF2 += bOralF2[i] * bOralF2[i];
        eTw += bTwang[i] * bTwang[i];
        eWw += bWarmW[i] * bWarmW[i];
        if (bSizz1) eSz += bSizz1[i] * bSizz1[i];
        if (bSizz2) eSz += bSizz2[i] * bSizz2[i];
        if (i + 1 < fr.s0 + wP && (samplesIn[i] >= 0) !== (samplesIn[i + 1] >= 0)) zc++;
      }
      const eOral = eF1 + 0.5 * eF2;
      if (fr.r >= maxRmsP * 0.22 && zc / wP <= 0.22) {
        f1ToMurArr.push(10.0 * Math.log10(eOral / eM));
        twToOralArr.push(10.0 * Math.log10(eTw / eOral));
      }
      if (hasHiSizzle) sizzArr.push(10.0 * Math.log10(eSz / eWw));
    }
    if (f1ToMurArr.length >= 4) {
      oralToMurMedDb = Number(quantile(f1ToMurArr, 0.5).toFixed(2));
      twangToOralMedDb = Number(quantile(twToOralArr, 0.5).toFixed(2));
      twangToOralP75Db = Number(quantile(twToOralArr, 0.75).toFixed(2));
    }
    if (sizzArr.length >= 4) {
      whisperSizzleMedDb = Number(quantile(sizzArr, 0.5).toFixed(2));
      whisperSizzleP75Db = Number(quantile(sizzArr, 0.75).toFixed(2));
    }
  }

  // 14. Zero-FFT 1D Parseval-Normalized Bandpass Hiss Shelf Detector (T26: catches trapped 5.5-8.5 kHz hiss cliff above 8.5 kHz)
  let hfShelfObservable = false;
  let hfShelfCliffDb = 0.0;
  let hfShelfRiseDb = null;
  let hfShelfPresenceDb = -90.0;
  let hfShelfLagR = 0.0;
  if (srIn >= 24000 && samplesIn.length >= Math.round(srIn * 0.6)) {
    const srNat = srIn;
    const nNat = samplesIn.length;
    const runBp2WithParseval = (fHz, bwHz) => {
      const g = Math.tan((Math.PI * fHz) / srNat);
      const k = Math.max(0.08, bwHz / fHz);
      const a1 = 1.0 / (1.0 + g * (g + k));
      const a2 = g * a1;
      const a3 = g * a2;
      // Exact digital white-noise power gain (Parseval theorem on 256-sample impulse response)
      let ic1 = 0, ic2 = 0, ic3 = 0, ic4 = 0, impE = 0;
      for (let i = 0; i < 256; i++) {
        const x0 = i === 0 ? 1.0 : 0.0;
        const v3a = x0 - ic2, v1a = a1 * ic1 + a2 * v3a, v2a = ic2 + a2 * ic1 + a3 * v3a;
        ic1 = 2.0 * v1a - ic1; ic2 = 2.0 * v2a - ic2;
        const y1 = k * v1a;
        const v3b = y1 - ic4, v1b = a1 * ic3 + a2 * v3b, v2b = ic4 + a2 * ic3 + a3 * v3b;
        ic3 = 2.0 * v1b - ic3; ic4 = 2.0 * v2b - ic4;
        const y2 = k * v1b;
        impE += y2 * y2;
      }
      const out = new Float32Array(nNat);
      ic1 = 0; ic2 = 0; ic3 = 0; ic4 = 0;
      for (let i = 0; i < nNat; i++) {
        const v3a = samplesIn[i] - ic2, v1a = a1 * ic1 + a2 * v3a, v2a = ic2 + a2 * ic1 + a3 * v3a;
        ic1 = 2.0 * v1a - ic1; ic2 = 2.0 * v2a - ic2;
        const y1 = k * v1a;
        const v3b = y1 - ic4, v1b = a1 * ic3 + a2 * v3b, v2b = ic4 + a2 * ic3 + a3 * v3b;
        ic3 = 2.0 * v1b - ic3; ic4 = 2.0 * v2b - ic4;
        out[i] = k * v1b;
      }
      return { out, impE: Math.max(1e-12, impE) };
    };
    const fAir = srNat >= 28000 ? 10000.0 : 9800.0;
    const bwAir = srNat >= 28000 ? 2200.0 : 1800.0;
    // Compare both flanks. A low-pass recording alone has an upper
    // cliff too. Use the same bandwidth and digital gain correction below.
    const { out: bLow, impE: impL } = runBp2WithParseval(3600, 2200);
    const { out: bShelf, impE: impS } = runBp2WithParseval(6800.0, 2200.0);
    const { out: bAir, impE: impA } = runBp2WithParseval(fAir, bwAir);
    const wH = Math.max(160, Math.round(0.020 * srNat));
    const hH = Math.max(80, Math.round(0.010 * srNat));
    const lag2ms = Math.round(0.002 * srNat);
    let maxRH = 1e-9;
    const frH = [];
    for (let s0 = 0; s0 + wH <= nNat; s0 += hH) {
      let sq = 0.0;
      for (let k = 0; k < wH; k++) sq += samplesIn[s0 + k] * samplesIn[s0 + k];
      const r = Math.sqrt(sq / wH);
      if (r > maxRH) maxRH = r;
      frH.push({ s0, r });
    }
    let sumFullH = 1e-18, sumShelfH = 1e-18, sumAirH = 1e-18, actH = 0;
    const shelfLagArr = [], shelfRise = [];
    for (const fr of frH) {
      if (fr.r < maxRH * 0.16) continue;
      actH++;
      let eF = 0, eS = 0, eA = 0, eL = 0;
      for (let i = fr.s0; i < fr.s0 + wH; i++) {
        eF += samplesIn[i] * samplesIn[i];
        eL += bLow[i] * bLow[i];
        eS += bShelf[i] * bShelf[i];
        eA += bAir[i] * bAir[i];
      }
      shelfRise.push(10 * Math.log10((eS / impS + 1e-18) / (eL / impL + 1e-18)));
      sumFullH += eF;
      sumShelfH += eS;
      sumAirH += eA;
      if (eS > 1e-14 && wH - lag2ms > 32) {
        let dot = 0, a2 = 0, b2 = 0;
        for (let i = 0; i < wH - lag2ms; i++) {
          const u = bShelf[fr.s0 + i], v = bShelf[fr.s0 + i + lag2ms];
          dot += u * v; a2 += u * u; b2 += v * v;
        }
        shelfLagArr.push(a2 > 1e-18 && b2 > 1e-18 ? Math.abs(dot) / Math.sqrt(a2 * b2) : 0);
      }
    }
    if (actH >= 8) {
      // Positive lower quartile means the shelf persists through at
      // least three quarters of speech, rather than a brief fricative.
      hfShelfRiseDb = Number(quantile(shelfRise, 0.25).toFixed(2));
      hfShelfCliffDb = Number((10.0 * Math.log10((sumShelfH / impS + 1e-18) / (sumAirH / impA + 1e-18))).toFixed(2));
      hfShelfPresenceDb = Number((10.0 * Math.log10((sumShelfH + 1e-18) / sumFullH)).toFixed(2));
      hfShelfLagR = Number((shelfLagArr.length ? quantile(shelfLagArr, 0.5) : 0).toFixed(3));
      hfShelfObservable = shelfLagArr.length >= 8 && hfShelfPresenceDb >= -48.5 &&
        (hfShelfCliffDb < SHELF_CLIFF_DB || hfShelfRiseDb > 0);
    }
  }

  return {
    peak: rawPeak,
    cochlearBuzzCrestMed,
    cochlearBuzzCrestP90,
    oralToMurMedDb,
    twangToOralMedDb,
    twangToOralP75Db,
    whisperSizzleMedDb,
    whisperSizzleP75Db,
    hfShelfObservable,
    hfShelfCliffDb,
    hfShelfRiseDb,
    hfShelfPresenceDb,
    hfShelfLagR,
    consDryScratchDb,
    maleF3BandG,
    comb07Prominence,
    macroShelfG,
    subharmonicCrackCount,
    midToLowDb,
    highToLowDb,
    highPeriodicityR,
    softBiteDb,
    loudBiteDb,
    adductionSwingDb,
    h2ToH1Db,
    midHollowDb,
    clipRatio: Number((clipCount / Math.max(1, samplesIn.length)).toFixed(5)),
    maxJump: Number(maxNativeJump.toFixed(4)),
    localTailMs,
    cutTailRms: Math.sqrt(preEnergy / block),
    activeZcr: quantile(actFrames.map(f => f.zcr), 0.5),
    flatPeakRatio: flatPeaks / samplesIn.length,
    tailTruncatedAtEof,
    voicedRatio: Number(voicedRatio.toFixed(3)),
    voicedSpanCoupling,
    voicedRmsStdDb: Number(voicedRmsStdDb.toFixed(2)),
    cavitySeamPeakMs,
    cavitySeamMedMs,
    cavitySeamRatio,
    cvShockP75Db,
    cvRoughCount,
    interiorPauseCount,
    deadPauseCount,
    pauseFloorRelDb,
    hotspotTimeMs,
  };
}

/**
 * Run full Zero-FFT 16-Axis Differential Mirror + 10-Axis Physiology + 3-Tier Log-Lag RGB analysis.
 */
export function evaluateMirror16(samples, sampleRate, opts = {}) {
  const axes10 = evaluate10Axes(samples, sampleRate);
  const lag = opts.lagAnalysis ?? analyzeLagRgb(samples, sampleRate, {
    minTauMs: 0.25,
    maxTauMs: opts.maxTauMs ?? 760,
    nLog: opts.nLog ?? 144,
    nLin: opts.nLin ?? 96,
    maxColumns: opts.maxColumns ?? 150,
  });
  const inv = extractZeroFftInvariants(samples, sampleRate, lag);
  const m = axes10.microVal;
  const l = axes10.ledgerVal;
  const s = lag.summary;

  const hissShelf = inv.hfShelfObservable && inv.hfShelfRiseDb > 0 && inv.hfShelfLagR < 0.45;
  const mirrors = [
    // === Core-6 Veto Mirrors ===
    {
      id: "C1_HARSH_BURST_SURGE",
      tier: "core",
      label: "過激破裂・高周波刃 (Harsh Surge)",
      score: round3(clamp01((l.burstSurgeDb - 8.5) / 8.0)),
      triggered: l.burstSurgeDb > 13.5 && s.turbulenceRatio > 0.22,
      evidence: `burstSurge=${l.burstSurgeDb}dB, turb=${s.turbulenceRatio}`,
    },
    {
      id: "C2_RIGID_ZERO_DRIFT",
      tier: "core",
      label: "結晶周期・完全ロボ硬直 (Zero Drift)",
      score: round3(clamp01((0.08 - m.cycleDrift) / 0.06) * clamp01((s.macroRecurrenceP90 - 0.78) / 0.16)),
      triggered: m.cycleDrift < 0.045 && s.macroRecurrenceP90 > 0.88 &&
        // A perfectly repeated cycle can lead lag tracking to jump octaves.
        (s.f0SpanSemitones < 1.0 || (m.cycleDrift === 0 && s.voicedFrames > 0)),
      evidence: `cycleDrift=${m.cycleDrift}, macroP90=${s.macroRecurrenceP90}, f0Span=${s.f0SpanSemitones}st`,
    },
    {
      id: "C3_APERIODIC_FLOOD",
      tier: "core",
      label: "無周期ノイズ氾濫 (Aperiodic Flood)",
      score: round3(clamp01((0.32 - inv.voicedRatio) / 0.22)),
      triggered: inv.voicedRatio < 0.16,
      evidence: `voicedRatio=${inv.voicedRatio}`,
    },
    {
      id: "C4_VOICED_SPAN_DECOUPLING",
      tier: "core",
      label: "共通原因剥離・有声チャンク非連動 (Uncoupled)",
      score: round3(1 - inv.voicedSpanCoupling),
      triggered: s.voicedFrames >= 8 && inv.voicedSpanCoupling < 0.20,
      evidence: `voicedSpanCoupling=${inv.voicedSpanCoupling}`,
    },
    {
      id: "C5_LOCAL_ABRUPT_TAIL",
      tier: "core",
      label: "語尾ブツ切り・局所5ms余韻不足 (Abrupt Tail)",
      observed: inv.tailTruncatedAtEof === 0,
      score: inv.tailTruncatedAtEof ? 0 : round3(1 - Math.min(1, inv.localTailMs / 70)),
      triggered: inv.tailTruncatedAtEof === 0 && s.voicedFrames >= 4 && inv.localTailMs < 18,
      evidence: inv.tailTruncatedAtEof
        ? `unobservable(EOF-active)`
        : `localTail=${inv.localTailMs}ms`,
    },
    {
      id: "C6_CLIP_OR_JUMP_GLITCH",
      tier: "core",
      label: "波形クリップ・不連続段差 (Glitch)",
      score: round3(Math.min(1, inv.clipRatio * 45 + Math.max(0, inv.maxJump - 0.5))),
      triggered: inv.clipRatio > 0.005 || inv.maxJump > 0.85,
      evidence: `clipRatio=${inv.clipRatio}, maxJump=${inv.maxJump}`,
    },

    // === Tier-1 (0.25..2.2ms): Vocal-Tract Cavity Skeleton ===
    {
      id: "T1_CAVITY_TUBE_FLATNESS",
      tier: "tier1_cavity",
      label: "声道管の減衰不自然・土管共鳴 (Tube Flatness)",
      score: round3(
        m.cavityDecayDb < 2.2
          ? clamp01((2.4 - m.cavityDecayDb) / 1.4)
          : clamp01((m.cavityDecayDb - 8.2) / 4.5)
      ),
      triggered: s.voicedFrames >= 8 && (m.cavityDecayDb < 1.65 || m.cavityDecayDb > 10.6),
      evidence: `cavityDecay=${m.cavityDecayDb}dB (human P15..P85: 2.4..7.3dB)`,
    },
    {
      id: "T2_LONG_TRACT_SKELETON",
      tier: "tier1_cavity",
      label: "長声道骨格ミスマッチ・裏声偽装 (Long VTL @ High F0)",
      score: round3(
        s.medianF0Hz >= 200 ? clamp01((s.cavityMedianMs - 1.12) / 0.36) : 0
      ),
      triggered: s.voicedFrames >= 8 && s.medianF0Hz >= 210 && s.cavityMedianMs > 1.30,
      evidence: `cavityTau=${s.cavityMedianMs}ms (~${s.cavityEquivHz}Hz) @ F0=${s.medianF0Hz}Hz`,
    },
    {
      id: "T3_PRESSED_CURVATURE_STRAIN",
      tier: "tier1_cavity",
      label: "過緊張粘膜曲率・力み (Pressed Strain)",
      score: round3(
        Math.max(clamp01((m.curvRatio - 1.28) / 0.48), clamp01((m.ripplesPerMs - 10.8) / 4.2))
      ),
      triggered: s.voicedFrames >= 8 && (m.curvRatio > 1.54 || m.ripplesPerMs > 13.0),
      evidence: `curvRatio=${m.curvRatio}, ripples=${m.ripplesPerMs}/ms`,
    },

    // === Tier-2 (2.2..16.0ms): Glottal Cycle & Closure Asymmetry ===
    {
      id: "T4_SYMMETRIC_GLOTTAL_BUZZ",
      tier: "tier2_glottal",
      label: "声門閉鎖非対称不足・対称ブザー波 (Symmetric Buzz)",
      score: round3(
        Math.max(clamp01((0.14 - m.dSkew) / 0.11), clamp01((0.30 - s.glottalCoreAsym) / 0.18))
      ),
      triggered: s.voicedFrames >= 8 && (m.dSkew < 0.075 || s.glottalCoreAsym < 0.21),
      evidence: `dSkew=${m.dSkew}, glottalCoreR=${s.glottalCoreAsym}`,
    },
    {
      id: "T5_HYSTERESIS_LOOP_COLLAPSE",
      tier: "tier2_glottal",
      label: "粘弾性ヒステリシス消失・単線駆動 (Zero Hysteresis)",
      score: round3(clamp01((0.35 - Math.abs(l.lagHystDb)) / 0.30)),
      triggered: s.voicedFrames >= 16 && s.f0SpanSemitones >= 1.5 && Math.abs(l.lagHystDb) < 0.14,
      evidence: `|lagHyst|=${Math.abs(l.lagHystDb).toFixed(2)}dB (signed=${l.lagHystDb}dB)`,
    },
    {
      id: "T6_UNMODULATED_CHINK_LEAK",
      tier: "tier2_glottal",
      label: "有声周期内の無変調息漏れ (Unmodulated Chink)",
      score: round3(clamp01((s.voicedBreathLeak - 0.32) / 0.26)),
      triggered: s.voicedFrames >= 8 && s.voicedBreathLeak > 0.47,
      evidence: `voicedBreathLeak=${s.voicedBreathLeak}`,
    },

    // === Tier-3 (16.0..760ms): Cross-Mora Transition & Respiratory Flow ===
    {
      id: "T7_CAVITY_SEAM_STAIRCASE",
      tier: "tier3_flow",
      label: "音素境界の階段状声道ジャンプ (Seam Staircase)",
      score: round3(clamp01((inv.cavitySeamRatio - 3.0) / 2.2)),
      triggered: s.voicedFrames >= 14 && inv.cavitySeamPeakMs >= 0.22 && inv.cavitySeamRatio >= 5.1,
      evidence: `seamPeak=${inv.cavitySeamPeakMs}ms, med=${inv.cavitySeamMedMs}ms, ratio=${inv.cavitySeamRatio}x`,
    },
    {
      id: "T8_UNCUSHIONED_CV_HANDOFF",
      tier: "tier3_flow",
      label: "無クッション子音→母音衝突 (Rough C->V Handoff)",
      score: round3(clamp01((inv.cvShockP75Db - 4.5) / 8.5)),
      triggered: inv.cvRoughCount >= 2 && inv.cvShockP75Db >= 10.6,
      evidence: `cvShockP75=${inv.cvShockP75Db}dB (rough=${inv.cvRoughCount})`,
    },
    {
      id: "T9_POST_AGC_LEVEL_WALL",
      tier: "tier3_flow",
      label: "後段AGC音圧平坦化・肺減衰消失 (Post-AGC Wall)",
      score: round3(
        clamp01((3.25 - inv.voicedRmsStdDb) / 1.1) *
          Math.max(clamp01((0.5 - l.effortSlope) / 0.7), clamp01((0.55 - Math.abs(l.lungDropDb)) / 0.5))
      ),
      triggered:
        s.voicedFrames >= 18 &&
        inv.voicedRmsStdDb <= 2.85 &&
        (l.effortSlope <= 0.12 || Math.abs(l.lungDropDb) < 0.32),
      evidence: `voicedRmsStd=${inv.voicedRmsStdDb}dB, slope=${l.effortSlope}dB/st, lungDrop=${l.lungDropDb}dB`,
    },
    {
      id: "T10_DEAD_DIGITAL_PAUSE",
      tier: "tier3_flow",
      label: "句読点間の完全デジタル真空無音 (Dead Pause)",
      score: inv.interiorPauseCount >= 1 ? round3(clamp01((-56 - inv.pauseFloorRelDb) / 22)) : 0,
      triggered: inv.interiorPauseCount >= 1 && inv.deadPauseCount >= 1 && inv.pauseFloorRelDb <= -72,
      evidence: inv.interiorPauseCount
        ? `pauseFloor=${inv.pauseFloorRelDb}dB (dead=${inv.deadPauseCount}/${inv.interiorPauseCount})`
        : "no_interior_pause",
    },
    {
      id: "T11_ANDROID_HIGH_BAND_LOCK",
      tier: "tier1_cavity",
      label: "高域金属倍音ロック・帯域逆転 (Android Metallic Lock)",
      score: round3(
        Math.max(
          clamp01((inv.highToLowDb + 8.5) / 10.0),
          clamp01((inv.midToLowDb + 6.0) / 8.0),
          inv.highToLowDb > -11.5 ? clamp01((inv.highPeriodicityR - 0.56) / 0.22) : 0
        )
      ),
      triggered:
        s.voicedFrames >= 8 &&
        (inv.highToLowDb > -5.5 ||
          inv.midToLowDb > -4.5 ||
          (inv.highToLowDb > -9.2 && inv.highPeriodicityR > 0.64)),
      evidence: `mid/low=${inv.midToLowDb}dB, high/low=${inv.highToLowDb}dB, highLockR=${inv.highPeriodicityR}`,
    },
    {
      id: "T12_SLACK_GLOTTAL_MUMBLE",
      tier: "tier2_glottal",
      label: "動的声門内転不足・常時ささやき元気不足 (Slack Mumble)",
      observed: !opts.whisperMode,
      score: opts.whisperMode
        ? 0
        : round3(
            Math.max(
              clamp01((5.2 - inv.adductionSwingDb) / 3.8),
              s.medianF0Hz >= 290 ? clamp01((-2.4 - inv.loudBiteDb) / 3.5) : 0
            )
          ),
      triggered:
        !opts.whisperMode &&
        s.voicedFrames >= 12 &&
        (inv.adductionSwingDb < 3.4 ||
          (s.medianF0Hz >= 290 && inv.loudBiteDb < -3.05 && inv.adductionSwingDb < 4.8)),
      evidence: opts.whisperMode
        ? `whisper_exempt (swing=${inv.adductionSwingDb}dB)`
        : `loudBite=${inv.loudBiteDb}dB, softBite=${inv.softBiteDb}dB, swing=${inv.adductionSwingDb}dB`,
    },
    {
      id: "T13_FALSETTO_H2_BOTTLE_HOLLOW",
      tier: "tier2_glottal",
      label: "H1土台欠損・H2裏声ボトル共鳴と中域空洞 (Male Falsetto Bottle)",
      score: round3(
        s.medianF0Hz >= 285
          ? Math.max(
              clamp01((inv.h2ToH1Db - 1.2) / 4.5),
              inv.h2ToH1Db > 0.5 ? clamp01((inv.midHollowDb - 3.5) / 5.5) : 0
            )
          : 0
      ),
      triggered:
        s.voicedFrames >= 10 &&
        s.medianF0Hz >= 285 &&
        (inv.h2ToH1Db > 2.65 || (inv.h2ToH1Db > 1.45 && inv.midHollowDb > 4.8)),
      evidence: `H2/H1=${inv.h2ToH1Db}dB, midHollow=${inv.midHollowDb}dB @ F0=${s.medianF0Hz}Hz`,
    },
    {
      id: "T14_ANDROGYNOUS_CHEST_NO_SILK",
      tier: "tier1_cavity",
      label: "後部間隙クッション欠如・中低域少年倍音過多と3.6kHz艶欠落 (Androgynous Boy Tone)",
      observed: !opts.whisperMode,
      score:
        opts.whisperMode || s.medianF0Hz < 285
          ? 0
          : round3(
              Math.max(
                clamp01((m.dSkew - 0.62) / 0.22),
                m.dSkew > 0.64 ? clamp01((0.82 - m.curvRatio) / 0.26) : 0,
                m.dSkew > 0.64 ? clamp01((6.3 - m.ripplesPerMs) / 1.8) : 0
              )
            ),
      triggered:
        !opts.whisperMode &&
        s.voicedFrames >= 10 &&
        s.medianF0Hz >= 285 &&
        m.dSkew > 0.68 &&
        (m.curvRatio < 0.76 || m.ripplesPerMs < 5.9),
      evidence: opts.whisperMode
        ? `whisper_exempt`
        : `dSkew=${m.dSkew} (female<=0.62), curv=${m.curvRatio}, ripples=${m.ripplesPerMs}/ms, decay=${m.cavityDecayDb}dB`,
    },
    {
      id: "T15_MALE_F3_SKELETON_LOW_RIPPLE",
      tier: "tier1_cavity",
      label: "男性F3声道残留(2.2kHz瘤)と48kHz気息リップル不足・女1:男8骨格 (Male F3 & Low Ripple)",
      observed: !opts.whisperMode,
      score:
        opts.whisperMode || s.medianF0Hz < 295
          ? 0
          : round3(
              Math.max(
                clamp01((6.2 - m.ripplesPerMs) / 1.6),
                clamp01((0.82 - m.curvRatio) / 0.24),
                clamp01((inv.maleF3BandG - 0.088) / 0.075)
              )
            ),
      triggered:
        !opts.whisperMode &&
        s.voicedFrames >= 10 &&
        s.medianF0Hz >= 295 &&
        ((m.ripplesPerMs < 5.95 && m.curvRatio < 0.77) ||
          (inv.maleF3BandG > 0.118 && m.ripplesPerMs < 6.25)),
      evidence: opts.whisperMode
        ? `whisper_exempt`
        : `maleF3G=${inv.maleF3BandG} (female<=0.08), ripples=${m.ripplesPerMs}/ms (female>=6.5), curv=${m.curvRatio}`,
    },
    {
      id: "T16_MUFFLED_F2_SLURRED_DICTION",
      tier: "tier1_cavity",
      label: "F2口腔明瞭度埋没・非アクセント母音こもり滑舌崩壊 (Muffled F2 & Slurred Diction)",
      observed: !opts.whisperMode,
      score:
        opts.whisperMode || s.medianF0Hz < 285
          ? 0
          : round3(
              Math.max(
                clamp01((-3.2 - inv.loudBiteDb) / 3.2),
                clamp01((-10.8 - inv.softBiteDb) / 2.6)
              )
            ),
      triggered:
        !opts.whisperMode &&
        s.voicedFrames >= 10 &&
        s.medianF0Hz >= 285 &&
        (inv.loudBiteDb < -4.35 || inv.softBiteDb < -11.65),
      evidence: opts.whisperMode
        ? `whisper_exempt`
        : `loudBite=${inv.loudBiteDb}dB (clear>=-4.35dB), softBite=${inv.softBiteDb}dB (clear>=-11.65dB); limits calibrated on ideal-shelf samples`,
    },
    {
      id: "T17_BELTED_EFFORT_HOARSE_DRIFT",
      tier: "tier2_glottal",
      label: "高音力み怒鳴り勾配・周期ジッタ嗄声ざらつき (Belted Effort & Hoarse Drift)",
      observed: !opts.whisperMode,
      score:
        opts.whisperMode || s.medianF0Hz < 285
          ? 0
          : round3(
              Math.max(
                clamp01((l.effortSlope - 0.72) / 0.85),
                clamp01((m.cycleDrift - 0.28) / 0.14)
              )
            ),
      triggered:
        !opts.whisperMode &&
        s.voicedFrames >= 12 &&
        s.medianF0Hz >= 285 &&
        (l.effortSlope > 1.18 || m.cycleDrift > 0.365),
      evidence: opts.whisperMode
        ? `whisper_exempt`
        : `effortSlope=${l.effortSlope}dB/st, cycleDrift=${m.cycleDrift}; limits calibrated on ideal-shelf samples`,
    },
    {
      id: "T18_DRY_CONSONANT_OR_MALE_WHISPER",
      tier: "tier1_cavity",
      label: "無声子音カスカス高域紙擦れ・ささやき男性声道転落 (Dry Consonant Scratch / Male Whisper)",
      observed: true,
      score: opts.whisperMode
        ? round3(
            Math.max(
              clamp01((inv.maleF3BandG - 0.095) / 0.075),
              s.medianF0Hz > 0 ? clamp01((292.0 - s.medianF0Hz) / 30.0) : 0
            )
          )
        : round3(clamp01((inv.consDryScratchDb - 0.8) / 3.2)),
      triggered: opts.whisperMode
        ? inv.maleF3BandG > 0.125 || (s.voicedFrames >= 6 && s.medianF0Hz > 0 && s.medianF0Hz < 285.0)
        : inv.consDryScratchDb > 2.6,
      evidence: opts.whisperMode
        ? `whisper_maleF3G=${inv.maleF3BandG} (female<=0.10), medF0=${s.medianF0Hz}Hz (female>=290Hz)`
        : `consDryScratchP75=${inv.consDryScratchDb}dB (moist<+2.6dB)`,
    },
    {
      id: "T19_PHARYNGEAL_NOISE_RASP",
      tier: "tier2_glottal",
      label: "喉奥カスカス気息嗄声・ノイズ偽装リップル (Pharyngeal Noise Rasp / Goodhart Ripple)",
      observed: !opts.whisperMode,
      score:
        opts.whisperMode || s.voicedFrames < 10
          ? 0
          : round3(clamp01((0.76 - inv.highPeriodicityR) / 0.28)),
      triggered:
        !opts.whisperMode &&
        s.voicedFrames >= 10 &&
        s.medianF0Hz >= 275.0 &&
        inv.highPeriodicityR < 0.68,
      evidence: opts.whisperMode
        ? `whisper_exempt (highLockR=${inv.highPeriodicityR})`
        : `highPeriodicityR=${inv.highPeriodicityR} (crystal_harmonic>=0.68, noise_rasp<0.68), high/low=${inv.highToLowDb}dB, ripples=${m.ripplesPerMs}/ms`,
    },
    {
      id: "T20_ROBOTIC_COMB_OR_PITCH_SHELF",
      tier: "tier3_flow",
      label: "固定パイプ遅延コム共鳴・MIDI階段ピッチ硬直ロボ感 (Robotic Pipe Comb & Pitch-Shelf Lock)",
      observed: !opts.whisperMode,
      score:
        opts.whisperMode || s.voicedFrames < 10
          ? 0
          : round3(
              Math.max(
                clamp01((inv.comb07Prominence - 0.042) / 0.065),
                m.cycleDrift < 0.165 ? clamp01((inv.macroShelfG - 0.285) / 0.10) : 0
              )
            ),
      triggered:
        !opts.whisperMode &&
        s.voicedFrames >= 10 &&
        (inv.comb07Prominence > 0.065 || (inv.macroShelfG > 0.325 && m.cycleDrift < 0.165)),
      evidence: opts.whisperMode
        ? `whisper_exempt`
        : `comb07Prom=${inv.comb07Prominence} (organic<=0.065), macroShelfG=${inv.macroShelfG} (organic<=0.32), cycleDrift=${m.cycleDrift}; limits calibrated on ideal-shelf samples`,
    },
    {
      id: "T21_MID_CHEST_BULK_AND_CLONE_DRIFT",
      tier: "tier2_glottal",
      label: "中低域H3-H5少年倍音肥大(中性声化)と半ロボ周期クローン硬直 (Androgynous Mid-Bulk & Semi-Robot Clone)",
      observed: !opts.whisperMode,
      score:
        opts.whisperMode || s.voicedFrames < 10 || s.medianF0Hz < 292.0
          ? 0
          : round3(
              Math.max(
                clamp01((inv.midToLowDb + 9.4) / 2.2),
                clamp01((0.175 - m.cycleDrift) / 0.065)
              )
            ),
      triggered:
        !opts.whisperMode &&
        s.voicedFrames >= 10 &&
        s.medianF0Hz >= 292.0 &&
        (inv.midToLowDb > -8.35 || (m.cycleDrift < 0.148 && inv.midToLowDb > -9.4)),
      evidence: opts.whisperMode
        ? `whisper_exempt`
        : `mid/low=${inv.midToLowDb}dB (feminine_waist<=-8.8dB), cycleDrift=${m.cycleDrift} (human>=0.16; limits calibrated on ideal-shelf samples)`,
    },
    {
      id: "T22_SUBHARMONIC_CRACK_OR_DARK_VALLEY",
      tier: "tier2_glottal",
      label: "交互周期サブハーモニック声割れ・非アクセント母音くすみ段差 (Octave Period-Doubling & Muffled Non-Accent Valley)",
      observed: !opts.whisperMode,
      score:
        opts.whisperMode || s.voicedFrames < 10
          ? 0
          : round3(
              Math.max(
                clamp01(inv.subharmonicCrackCount / 3.0),
                s.medianF0Hz >= 292.0 ? clamp01((-9.6 - inv.softBiteDb) / 2.2) : 0
              )
            ),
      triggered:
        !opts.whisperMode &&
        s.voicedFrames >= 10 &&
        (inv.subharmonicCrackCount >= 2 || (s.medianF0Hz >= 292.0 && inv.softBiteDb < -10.15)),
      evidence: opts.whisperMode
        ? `whisper_exempt`
        : `subharmCracks=${inv.subharmonicCrackCount} (clean<=1), softBite=${inv.softBiteDb}dB (radiant>=-10.15dB)`,
    },
    {
      id: "T23_COCHLEAR_PHASE_LOCK_BUZZER",
      tier: "tier2_glottal",
      label: "蝸牛高域(1.8-5.5kHz)位相同期インパルス・ブザー病 (Cochlear Phase-Locked Glottal Click-Train Buzzer)",
      observed: !opts.whisperMode,
      score:
        opts.whisperMode || s.voicedFrames < 10
          ? 0
          : round3(
              Math.max(
                clamp01((inv.cochlearBuzzCrestP90 - 3.65) / 0.65),
                clamp01((inv.cochlearBuzzCrestMed - 2.85) / 0.45)
              )
            ),
      triggered:
        !opts.whisperMode &&
        s.voicedFrames >= 10 &&
        inv.cochlearBuzzCrestP90 >= 3.98 &&
        inv.cochlearBuzzCrestMed >= 3.00,
      evidence: opts.whisperMode
        ? `whisper_exempt (hbCrestP90=${inv.cochlearBuzzCrestP90})`
        : `hbCrestMed=${inv.cochlearBuzzCrestMed} (dispersed<3.00), hbCrestP90=${inv.cochlearBuzzCrestP90} (dispersed<3.98, buzzer>=4.05)`,
    },
    {
      id: "T24_PINCHED_CULDESAC_OR_WHISPER_SIZZLE",
      tier: "tier1_cavity",
      label: "鼻つまみ袋小路閉塞ツワング・ささやき高域シャリつき (Pinched-Nose Cul-de-Sac Twang / Whisper High-Band Sizzle)",
      observed: true,
      score: opts.whisperMode
        ? round3(
            Math.max(
              clamp01((inv.whisperSizzleMedDb + 18.8) / 4.8),
              clamp01((inv.whisperSizzleP75Db + 16.5) / 5.2)
            )
          )
        : s.voicedFrames < 10
        ? 0
        : round3(
            Math.max(
              clamp01((inv.twangToOralP75Db + 10.2) / 6.0),
              clamp01((-0.2 - inv.oralToMurMedDb) / 3.2) * clamp01((inv.twangToOralMedDb + 13.5) / 5.5)
            )
          ),
      triggered: opts.whisperMode
        ? inv.whisperSizzleMedDb > -16.8 || inv.whisperSizzleP75Db > -14.2
        : s.voicedFrames >= 10 &&
          (inv.twangToOralP75Db > -7.2 || (inv.oralToMurMedDb < -1.35 && inv.twangToOralMedDb > -10.8)),
      evidence: opts.whisperMode
        ? `whisperSizzleMed=${inv.whisperSizzleMedDb}dB (silky<=-16.8dB), sizzleP75=${inv.whisperSizzleP75Db}dB (silky<=-14.2dB)`
        : `oral/murmur=${inv.oralToMurMedDb}dB (open>=-1.35dB), twang/oralMed=${inv.twangToOralMedDb}dB, twang/oralP75=${inv.twangToOralP75Db}dB (open<=-7.2dB)`,
    },
    {
      id: "T25_HYPERNASAL_F1_COLLAPSE_AND_TWANG",
      tier: "tier1_cavity",
      label: "ハナツマミF1閉塞陥没・並列全極漏れ鼻咽頭ツワング過多 (Hypernasal F1 Collapse & Cul-de-Sac Twang)",
      observed: !opts.whisperMode,
      score:
        opts.whisperMode || s.voicedFrames < 10
          ? 0
          : round3(
              Math.max(
                clamp01((inv.twangToOralMedDb + 14.2) / 4.2),
                clamp01((0.4 - inv.oralToMurMedDb) / 2.2),
                clamp01((inv.twangToOralP75Db + 10.2) / 3.5)
              )
            ),
      triggered:
        !opts.whisperMode &&
        s.voicedFrames >= 10 &&
        (inv.twangToOralMedDb > -12.8 ||
          (inv.oralToMurMedDb < 0.0 && inv.twangToOralP75Db > -9.5)),
      evidence: opts.whisperMode
        ? `whisper_exempt (oral/murmur=${inv.oralToMurMedDb}dB, twangMed=${inv.twangToOralMedDb}dB)`
        : `oral/murmur=${inv.oralToMurMedDb}dB (open_mouth>=+0.2dB, pinched<0dB), twang/oralMed=${inv.twangToOralMedDb}dB (open<=-12.8dB, pinched>-11.5dB), twang/oralP75=${inv.twangToOralP75Db}dB`,
    },
    {
      id: "T26_BANDPASS_HISS_SHELF",
      tier: "tier1_cavity",
      label: "高域バンドパス帯域閉じ込めシャリつき・8.5kHz絶壁カットオフ (Bandpass-Trapped High-Band Hiss Shelf)",
      observed: inv.hfShelfObservable,
      score: hissShelf ? round3(clamp01((inv.hfShelfCliffDb - 11.5) / 10.0)) : 0,
      triggered: hissShelf && inv.hfShelfCliffDb >= SHELF_CLIFF_DB,
      evidence: inv.hfShelfRiseDb == null
        ? `unobservable (requires >=24kHz, >=600ms and >=8 active frames, got ${sampleRate}Hz and ${samples.length} samples)`
        : (inv.hfShelfObservable ? "" : "unobservable (weak shelf or upper cutoff alone) ") +
          `cliff=${inv.hfShelfCliffDb}dB, riseP25(6.8k/3.6k)=${inv.hfShelfRiseDb}dB, shelfRel=${inv.hfShelfPresenceDb}dB, lagR=${inv.hfShelfLagR}`,
    },
  ];

  const coreTriggered = mirrors.filter((x) => x.tier === "core" && x.triggered);
  const diagTriggered = mirrors.filter((x) => x.tier !== "core" && x.triggered);

  return {
    verdict: coreTriggered.length === 0 ? "SURVIVED_CANDIDATE" : "REJECTED_CORE",
    coreVetoCount: coreTriggered.length,
    diagDefectCount: diagTriggered.length,
    total10Pct: axes10.total10Pct,
    axes10,
    lag,
    invariants: inv,
    mirrors,
  };
}

/**
 * Compute physical 3-tier lag-profile delta between Ideal Reference A and Candidate B.
 */
export function computeLagDiff(lagA, lagB) {
  const nLog = Math.min(lagA.nLog, lagB.nLog);
  const taus = lagA.logTauMs.slice(0, nLog);
  const profA = { r: new Float32Array(nLog), g: new Float32Array(nLog), b: new Float32Array(nLog) };
  const profB = { r: new Float32Array(nLog), g: new Float32Array(nLog), b: new Float32Array(nLog) };

  const avgProfile = (lag, dst) => {
    const activeCols = [];
    for (let ti = 0; ti < lag.nT; ti++) {
      let colSum = 0;
      for (let ri = 0; ri < nLog; ri++) colSum += lag.logRgb[(ri * lag.nT + ti) * 3 + 1];
      if (colSum / nLog > 6) activeCols.push(ti);
    }
    const cols = activeCols.length ? activeCols : Array.from({ length: lag.nT }, (_, i) => i);
    for (let ri = 0; ri < nLog; ri++) {
      let sr = 0, sg = 0, sb = 0;
      for (const ti of cols) {
        const off = (ri * lag.nT + ti) * 3;
        sr += lag.logRgb[off];
        sg += lag.logRgb[off + 1];
        sb += lag.logRgb[off + 2];
      }
      const d = Math.max(1, cols.length) * 255;
      dst.r[ri] = sr / d;
      dst.g[ri] = sg / d;
      dst.b[ri] = sb / d;
    }
  };
  avgProfile(lagA, profA);
  avgProfile(lagB, profB);

  const deltaG = new Float32Array(nLog);
  const deltaR = new Float32Array(nLog);
  const deltaB = new Float32Array(nLog);
  const tierL1 = { cavity: 0, n1: 0, glottal: 0, n2: 0, flow: 0, n3: 0 };

  for (let ri = 0; ri < nLog; ri++) {
    deltaR[ri] = profB.r[ri] - profA.r[ri];
    deltaG[ri] = profB.g[ri] - profA.g[ri];
    deltaB[ri] = profB.b[ri] - profA.b[ri];
    const err = (Math.abs(deltaR[ri]) + Math.abs(deltaG[ri]) + Math.abs(deltaB[ri])) / 3;
    const tau = taus[ri];
    if (tau <= 2.2) { tierL1.cavity += err; tierL1.n1++; }
    else if (tau <= 16.0) { tierL1.glottal += err; tierL1.n2++; }
    else { tierL1.flow += err; tierL1.n3++; }
  }

  return {
    taus,
    profA,
    profB,
    deltaR,
    deltaG,
    deltaB,
    tierErrorPct: {
      tier1Cavity: Number(((tierL1.cavity / Math.max(1, tierL1.n1)) * 100).toFixed(1)),
      tier2Glottal: Number(((tierL1.glottal / Math.max(1, tierL1.n2)) * 100).toFixed(1)),
      tier3Flow: Number(((tierL1.flow / Math.max(1, tierL1.n3)) * 100).toFixed(1)),
    },
    skeletonDelta: {
      cavityMsDelta: Number((lagB.summary.cavityMedianMs - lagA.summary.cavityMedianMs).toFixed(3)),
      f0HzDelta: Number((lagB.summary.medianF0Hz - lagA.summary.medianF0Hz).toFixed(1)),
      coreAsymDelta: Number((lagB.summary.glottalCoreAsym - lagA.summary.glottalCoreAsym).toFixed(3)),
      lungDropDeltaDb: Number((lagB.summary.lungDropDb - lagA.summary.lungDropDb).toFixed(2)),
    },
  };
}

/**
 * Audit discriminative power across an Ideal Reference Shelf and a Candidate TTS Shelf,
 * plus verify L2 vs (L1 + pause + L2) concatenation invariance per voice.
 */
export function auditDiscrimination(idealClips, candClips) {
  const sampleMirrorList =
    idealClips[0]?.mirror?.mirrors || candClips[0]?.mirror?.mirrors || [];
  const axisMeta = sampleMirrorList.map((m) => ({ id: m.id, tier: m.tier, label: m.label }));

  const axisRows = axisMeta.map((ax) => {
    let nIdeal = 0, nCand = 0;
    let iFire = 0, cFire = 0, iScoreSum = 0, cScoreSum = 0;
    const byEngine = {};
    for (const c of idealClips) {
      const m = c.mirror.mirrors.find((x) => x.id === ax.id);
      if (m && m.observed !== false) {
        nIdeal++;
        if (m.triggered) iFire++;
        iScoreSum += m.score;
      }
    }
    for (const c of candClips) {
      const eng = c.voice || c.engine || c.label;
      if (!byEngine[eng]) byEngine[eng] = { fire: 0, total: 0 };
      const m = c.mirror.mirrors.find((x) => x.id === ax.id);
      if (m && m.observed !== false) {
        nCand++;
        byEngine[eng].total++;
        if (m.triggered) {
          cFire++;
          byEngine[eng].fire++;
        }
        cScoreSum += m.score;
      }
    }
    const iRate = nIdeal ? iFire / nIdeal : 0;
    const cRate = nCand ? cFire / nCand : 0;
    const gap = cRate - iRate;
    let role = "CLEAR";
    if (!nIdeal || !nCand) role = "UNOBSERVED";
    else if (ax.tier === "core" && iFire > 0) role = "CORE_IDEAL_FP";
    else if (iRate > 0.2) role = "IDEAL_FP";
    else if (iFire === 0 && cFire > 0) role = "TRUE_DISCRIMINATOR";
    else if (cFire > 0 && gap >= 0.15) role = "PARTIAL_DISCRIMINATOR";
    else if (iFire > 0 || cFire > 0) role = "NON_DISCRIMINATING";

    return {
      ...ax,
      idealFires: iFire,
      idealN: nIdeal,
      idealRate: nIdeal ? Number(iRate.toFixed(3)) : null,
      idealMeanScore: nIdeal ? Number((iScoreSum / nIdeal).toFixed(3)) : null,
      candFires: cFire,
      candN: nCand,
      candRate: nCand ? Number(cRate.toFixed(3)) : null,
      candMeanScore: nCand ? Number((cScoreSum / nCand).toFixed(3)) : null,
      discrimGap: nIdeal && nCand ? Number(gap.toFixed(3)) : null,
      role,
      byEngine,
    };
  });

  // Concatenation invariance audit for any voice having L1, L2, and Concat ("L1+L2")
  const voiceGroups = new Map();
  for (const clip of [...idealClips, ...candClips]) {
    const vKey = `${clip.group || "cand"}::${clip.voice || clip.engine || clip.label}`;
    if (!voiceGroups.has(vKey)) voiceGroups.set(vKey, { voice: clip.voice || clip.engine || clip.label, group: clip.group || "candidate", items: {} });
    if (clip.sentenceKey) voiceGroups.get(vKey).items[clip.sentenceKey] = clip;
  }

  const concatRows = [];
  for (const g of voiceGroups.values()) {
    const { L1, L2, CONCAT } = g.items;
    if (!L2 || !CONCAT) continue;
    const tailL2 = L2.mirror.invariants.localTailMs;
    const tailConcat = CONCAT.mirror.invariants.localTailMs;
    const tailDriftMs = Number(Math.abs(tailConcat - tailL2).toFixed(1));
    concatRows.push({
      group: g.group,
      voice: g.voice,
      verdictL1: L1 ? L1.mirror.verdict : "-",
      verdictL2: L2.mirror.verdict,
      verdictConcat: CONCAT.mirror.verdict,
      tailL2Ms: tailL2,
      tailConcatMs: tailConcat,
      tailDriftMs,
      pauseInvariant: tailDriftMs <= 15.0 && L2.mirror.verdict === CONCAT.mirror.verdict,
    });
  }

  const idealCoreFpClips = idealClips.filter((c) => c.mirror.coreVetoCount > 0).length;

  return {
    idealN: idealClips.length,
    candN: candClips.length,
    idealCoreFpClips,
    trueDiscriminators: axisRows.filter((r) => r.role === "TRUE_DISCRIMINATOR").sort((a, b) => b.candRate - a.candRate),
    miscalibratedAxes: axisRows.filter((r) => r.role === "CORE_IDEAL_FP" || r.role === "IDEAL_FP" || r.role === "NON_DISCRIMINATING"),
    axisRows,
    concatRows,
  };
}

/**
 * Format the Discrimination & Concatenation Audit directly as a GitHub Issue-ready Japanese Markdown report.
 */
export function formatDiscriminationMarkdown(audit) {
  const lines = [];
  lines.push(`## TTS Lab「差分の鏡」識別力・連結不変性オーディット`);
  lines.push(`- 理想参照棚: **${audit.idealN} 件**（Core-6 誤爆クリップ: **${audit.idealCoreFpClips}/${audit.idealN}**）`);
  lines.push(`- 実験候補棚: **${audit.candN} 件**`);
  lines.push("");

  if (audit.concatRows.length) {
    lines.push(`### 1. 連結不変性テスト（L1 / L2 / L1 + 0.3s + L2）`);
    lines.push(`| 区分 | 声・エンジン | L1 | L2 | 連結 (L1+0.3s+L2) | L2末尾余韻 | 連結末尾余韻 | 無音越え不変性 |`);
    lines.push(`|---|---|---|---|---|---:|---:|---|`);
    for (const r of audit.concatRows) {
      const ok = r.pauseInvariant ? "PASS (一貫)" : `DRIFT (差 ${r.tailDriftMs}ms)`;
      const v1 = r.verdictL1 === "SURVIVED_CANDIDATE" ? "PASS" : r.verdictL1;
      const v2 = r.verdictL2 === "SURVIVED_CANDIDATE" ? "PASS" : "FAIL";
      const vc = r.verdictConcat === "SURVIVED_CANDIDATE" ? "PASS" : "FAIL";
      lines.push(`| ${r.group} | ${r.voice} | ${v1} | ${v2} | ${vc} | ${r.tailL2Ms}ms | ${r.tailConcatMs}ms | ${ok} |`);
    }
    lines.push("");
  }

  lines.push(`### 2. 真の欠陥候補軸（両群の観測分のうち実験候補のみ発火）`);
  lines.push(`| 軸ID | 層 | 診断内容 | 理想棚 | 実験候補棚 | 識別ギャップ |`);
  lines.push(`|---|---|---|---:|---:|---:|`);
  if (!audit.trueDiscriminators.length) {
    lines.push(`| (該当なし) | - | 該当軸なし | - | - | - |`);
  } else {
    for (const r of audit.trueDiscriminators) {
      lines.push(
        `| \`${r.id}\` | ${r.tier} | ${r.label} | ${r.idealFires}/${r.idealN} | **${r.candFires}/${r.candN}** | **+${(r.discrimGap * 100).toFixed(1)}%** |`
      );
    }
  }
  lines.push("");

  lines.push(`### 3. 誤爆・識別不能軸の監視（Goodhart防止ゲート）`);
  lines.push(`| 軸ID | 判定タグ | 理想棚 | 実験候補棚 | 平均スコア (理想 -> 候補) |`);
  lines.push(`|---|---|---:|---:|---|`);
  if (!audit.miscalibratedAxes.length) {
    lines.push(`| (該当なし) | - | - | - | - |`);
  } else {
    for (const r of audit.miscalibratedAxes) {
      lines.push(
        `| \`${r.id}\` | ${r.role} | ${r.idealFires}/${r.idealN} | ${r.candFires}/${r.candN} | ${r.idealMeanScore} -> ${r.candMeanScore} |`
      );
    }
  }
  for (const r of audit.axisRows) {
    if (r.idealN !== audit.idealN || r.candN !== audit.candN) {
      lines.push(`| ${r.id} | N/A（未観測数） | ${audit.idealN - r.idealN} | ${audit.candN - r.candN} | 集計対象外 |`);
    }
  }
  return lines.join("\n");
}
