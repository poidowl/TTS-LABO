#!/usr/bin/env node
/**
 * concepts/cinderella/ear/glassbox_ear.mjs — Project Cinderella Stage 4 Glassbox Auditory Inspector
 *
 * Zero-dependency Pure-JS inspector for 48 kHz / 24 kHz WAV files, raw mono Float arrays, or KOE1 `.koe` scores.
 * Decomposes single voices or `(reference, candidate)` voice pairs into four glass-box diagnostic buckets:
 *   1. `likely_noticed`          (耳に気づかれそうな差)
 *   2. `likely_unnoticed`        (気づかれなさそうな差 — ガラスの靴の不変領域 / Auditory Nullspace)
 *   3. `stream_segregation_risk` (声が別の音響客体へ分離しそうな箇所 — Bregman 分離 / 紙筒崩壊 / 定規ノイズ床)
 *   4. `insufficient_evidence`   (判定する根拠が足りない箇所 — 短窓・ピッチ語彙曖昧・境界閾値付近・嗜好極性未較正)
 *
 * Preserves falsified v0 metrics (`dLinearV0`, `cvNaiveLagFalsePositivesV0`) in `diagnostics` for reproducible
 * verification of retired hypotheses documented in `HYPOTHESES.md` and `FINDINGS.md`.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { renderKoeCarbon } from "../../../src/engines/carbon_koe.mjs";
import { decodeWav, resampleTo } from "../../../src/wav.mjs";

const __filename = fileURLToPath(import.meta.url);
export const WORK_SR = 48000;

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

export function fftRadix2(re, im, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const ang = (sign * 2.0 * Math.PI) / len;
    const wRe = Math.cos(ang);
    const wIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cRe = 1.0, cIm = 0.0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j], uIm = im[i + j];
        const vRe = re[i + j + half] * cRe - im[i + j + half] * cIm;
        const vIm = re[i + j + half] * cIm + im[i + j + half] * cRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nRe = cRe * wRe - cIm * wIm;
        cIm = cRe * wIm + cIm * wRe;
        cRe = nRe;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

function median(arr) {
  if (!arr.length) return 0.0;
  const s = Float64Array.from(arr).sort();
  const m = s.length >> 1;
  return (s.length & 1) === 1 ? s[m] : 0.5 * (s[m - 1] + s[m]);
}

function pearsonCorr(a, b) {
  const n = Math.min(a.length, b.length);
  if (n < 3) return 0.0;
  let ma = 0.0, mb = 0.0;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let num = 0.0, da = 0.0, db = 0.0;
  for (let i = 0; i < n; i++) {
    const xa = a[i] - ma, xb = b[i] - mb;
    num += xa * xb;
    da += xa * xa;
    db += xb * xb;
  }
  return da > 1e-18 && db > 1e-18 ? num / Math.sqrt(da * db) : 0.0;
}

export function loadTo48kMono(input, { seed = 108 } = {}) {
  if (input && typeof input === "object" && input.samples) {
    const srIn = input.sr || WORK_SR;
    const raw = srIn === WORK_SR ? input.samples : resampleTo(Float32Array.from(input.samples), srIn, WORK_SR);
    return Float64Array.from(raw);
  }
  const bytes = typeof input === "string" ? fs.readFileSync(path.resolve(input)) : Buffer.from(input);
  if (bytes.length < 16) throw new Error("Input buffer too short");
  const magic = bytes.subarray(0, 4).toString("ascii");
  if (magic === "RIFF") {
    const dec = decodeWav(bytes);
    const s48 = dec.sampleRate === WORK_SR ? dec.samples : resampleTo(Float32Array.from(dec.samples), dec.sampleRate, WORK_SR);
    return Float64Array.from(s48);
  }
  if (magic === "KOE1") {
    const rendered = renderKoeCarbon(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), { seed });
    const s48 = rendered.sr === WORK_SR ? rendered.pcm : resampleTo(Float32Array.from(rendered.pcm), rendered.sr, WORK_SR);
    return Float64Array.from(s48);
  }
  throw new Error(`Unsupported audio/score header: ${magic} (expected RIFF WAV or KOE1 .koe)`);
}

export function analyzeAuditoryFrontend(samples48k, sr = WORK_SR) {
  const winLen = Math.round(0.020 * sr);
  const hopLen = Math.round(0.005 * sr);
  let fftN = 1;
  while (fftN < winLen) fftN <<= 1;

  const hann = Float64Array.from({ length: winLen }, (_, i) => 0.5 - 0.5 * Math.cos((2.0 * Math.PI * i) / winLen));
  const N_BANDS = 24;
  const edges = Float64Array.from({ length: N_BANDS + 1 }, (_, i) =>
    80.0 + 229.0 * (Math.pow(1.0 + 11920.0 / 229.0, i / N_BANDS) - 1.0)
  );
  const binHz = sr / fftN;
  const bandBins = Array.from({ length: N_BANDS }, (_, b) => {
    const lo = edges[b], hi = edges[b + 1];
    const list = [];
    for (let k = 1; k <= fftN >> 1; k++) {
      const f = k * binHz;
      if (f >= lo && f < hi) list.push(k);
    }
    if (!list.length) list.push(clamp(Math.round((0.5 * (lo + hi)) / binHz), 1, fftN >> 1));
    return list;
  });

  const nFrames = Math.max(0, Math.floor((samples48k.length - winLen) / hopLen) + 1);
  const rawPower = new Array(nFrames);
  const rawDb = new Array(nFrames);
  const maskedDb = new Array(nFrames);
  const frameEnergy = new Float64Array(nFrames);
  const ribCrest = new Float64Array(nFrames);
  const f0TrackHz = new Float64Array(nFrames);
  // High-band (> 4 kHz) aperiodic residual energy vs total periodic energy directly from FFT bins
  const hiResidualDb = new Float64Array(nFrames);

  const re = new Float64Array(fftN);
  const im = new Float64Array(fftN);
  let maxEnergy = 0.0;

  for (let f = 0; f < nFrames; f++) {
    const off = f * hopLen;
    re.fill(0); im.fill(0);
    for (let i = 0; i < winLen; i++) re[i] = samples48k[off + i] * hann[i];
    fftRadix2(re, im, false);

    const minLag = Math.round(sr / 450);
    const maxLag = Math.round(sr / 100);
    let bestLag = 0, bestR = 0.0, e0 = 0.0;
    for (let i = 0; i < winLen; i += 2) e0 += samples48k[off + i] * samples48k[off + i];
    if (e0 > 1e-8) {
      for (let lag = minLag; lag <= maxLag; lag += 2) {
        let r = 0.0;
        for (let i = 0; i + lag < winLen; i += 2) r += samples48k[off + i] * samples48k[off + i + lag];
        const normR = r / e0;
        if (normR > bestR) { bestR = normR; bestLag = lag; }
      }
    }
    f0TrackHz[f] = bestR > 0.32 && bestLag > 0 ? sr / bestLag : 0.0;

    let midPeak = 0.0, midSum = 0.0, midCnt = 0;
    const kLo = Math.max(2, Math.round(260 / binHz));
    const kHi = Math.min(fftN >> 1, Math.round(3400 / binHz));
    for (let k = kLo; k <= kHi; k++) {
      const p = re[k] * re[k] + im[k] * im[k];
      if (p > midPeak) midPeak = p;
      midSum += p;
      midCnt++;
    }
    ribCrest[f] = midSum > 1e-18 ? (midPeak * midCnt) / midSum : 1.0;

    const pVec = new Float64Array(N_BANDS);
    let tot = 0.0;
    for (let b = 0; b < N_BANDS; b++) {
      let p = 0.0;
      for (const k of bandBins[b]) p += re[k] * re[k] + im[k] * im[k];
      p /= bandBins[b].length;
      pVec[b] = p;
      tot += p;
    }
    rawPower[f] = pVec;
    frameEnergy[f] = tot;
    if (tot > maxEnergy) maxEnergy = tot;
  }

  const refFloor = Math.max(maxEnergy * 1e-8, 1e-16);
  for (let f = 0; f < nFrames; f++) {
    const pVec = rawPower[f];
    const rDb = new Float64Array(N_BANDS);
    for (let b = 0; b < N_BANDS; b++) rDb[b] = 10.0 * Math.log10((pVec[b] + refFloor) / refFloor);
    rawDb[f] = rDb;

    let hiAcc = 0.0;
    for (let b = 17; b < 24; b++) hiAcc += rDb[b] / 7.0;
    hiResidualDb[f] = hiAcc;

    const mDb = new Float64Array(N_BANDS);
    for (let b = 0; b < N_BANDS; b++) {
      let maskThresh = 0.0;
      for (let m = 0; m < N_BANDS; m++) {
        if (m === b) continue;
        const dist = b - m;
        // Simultaneous masking across ERB bands (upward spread + F0/F1 downward masking onto sub-180 Hz bands 0..2)
        const slope = dist > 0 ? 10.5 : b <= 2 && m <= 7 ? 11.5 : 22.0;
        const offset = b <= 2 && m <= 7 ? 3.0 : 6.0;
        const spread = rDb[m] - offset - slope * Math.abs(dist);
        if (spread > maskThresh) maskThresh = spread;
      }
      mDb[b] = Math.max(rDb[b], maskThresh);
    }
    maskedDb[f] = mDb;
  }

  return {
    sr,
    hopMs: 5,
    edges,
    nFrames,
    rawPower,
    rawDb,
    maskedDb,
    frameEnergy,
    ribCrest,
    f0TrackHz,
    hiResidualDb,
    maxEnergy,
  };
}

export function computeFiveModels(fe) {
  const { nFrames, rawDb, maskedDb, frameEnergy, ribCrest, f0TrackHz, maxEnergy } = fe;
  const N_BANDS = 24;
  const activeFloor = maxEnergy * 1e-3;
  const activeFrames = frameEnergy.filter((e) => e >= activeFloor).length;

  // Model 1 (H1-v1): Cochlear Compressive (dB-domain) Masked Effective Dimension D_aud(t)
  // Also records falsified `dLinearV0` (linear-amplitude covariance, crushed by F1 dominance) for FINDINGS.md!
  const SPAN = 17;
  const dPoints = [];
  const dLinearV0Vals = [];
  let nextIndep = 0;

  for (let s = 0; s + SPAN <= nFrames; s += 4) {
    const center = s + 8;
    const timeMs = center * 5 + 10;
    const indep = s >= nextIndep;
    if (indep) nextIndep = s + SPAN;
    if (median(frameEnergy.subarray(s, s + SPAN)) < activeFloor) {
      dPoints.push({ frame: center, timeMs, d: null, independent: indep });
      continue;
    }

    // H1-v1: Compressive cochlear dB shape (frame-mean-subtracted masked dB across 24 ERB bands)
    const matDb = new Array(SPAN);
    const meanDb = new Float64Array(N_BANDS);
    // H1-v0 (falsified reference): Linear amplitude 10^(dB/20)
    const matLin = new Array(SPAN);
    const meanLin = new Float64Array(N_BANDS);

    for (let t = 0; t < SPAN; t++) {
      const row = maskedDb[s + t];
      let fMean = 0.0;
      for (let b = 0; b < N_BANDS; b++) fMean += row[b] / N_BANDS;
      const vDb = new Float64Array(N_BANDS);
      const vLin = new Float64Array(N_BANDS);
      let linNorm = 0.0;
      for (let b = 0; b < N_BANDS; b++) {
        vDb[b] = row[b] - fMean;
        meanDb[b] += vDb[b] / SPAN;
        const a = Math.pow(10.0, row[b] / 20.0);
        vLin[b] = a;
        linNorm += a * a;
      }
      const invL = linNorm > 1e-20 ? 1.0 / Math.sqrt(linNorm) : 0.0;
      for (let b = 0; b < N_BANDS; b++) {
        vLin[b] *= invL;
        meanLin[b] += vLin[b] / SPAN;
      }
      matDb[t] = vDb;
      matLin[t] = vLin;
    }

    const partRatio = (mat, mean) => {
      let tr = 0.0, fr2 = 0.0;
      for (let i = 0; i < SPAN; i++) {
        for (let j = 0; j < SPAN; j++) {
          let dot = 0.0;
          for (let b = 0; b < N_BANDS; b++) dot += (mat[i][b] - mean[b]) * (mat[j][b] - mean[b]);
          if (i === j) tr += dot;
          fr2 += dot * dot;
        }
      }
      return tr > 1e-12 && fr2 > 1e-24 ? (tr * tr) / fr2 : 1.0;
    };

    const dCochlear = partRatio(matDb, meanDb);
    const dLin = partRatio(matLin, meanLin);
    dLinearV0Vals.push(dLin);
    dPoints.push({ frame: center, timeMs, d: Number(dCochlear.toFixed(4)), independent: indep });
  }

  const validD = dPoints.filter((p) => p.d !== null).map((p) => p.d);
  const medianD = validD.length ? median(validD) : null;
  const medianDLinearV0 = dLinearV0Vals.length ? median(dLinearV0Vals) : null;

  // Model 2 (H2-v1): 5-Band Quick-Turn Relay & Digital Barcode Vacuum Cut Detector
  // Distinguishes instant <25 ms V-notch digital cuts (>18 dB sharp drop & instant rebound across all 5 bands,
  // including high-band air!) from natural 45-80 ms oral stop closures (`っ`).
  const n10 = nFrames >> 1;
  const macroGroups = [[1, 5], [5, 10], [10, 15], [15, 19], [19, 24]];
  const tracks = Array.from({ length: 5 }, () => new Float64Array(n10));
  const act10 = new Uint8Array(n10);
  for (let t = 0; t < n10; t++) {
    act10[t] = 0.5 * (frameEnergy[2 * t] + frameEnergy[2 * t + 1]) >= maxEnergy * 5e-4 ? 1 : 0;
    for (let g = 0; g < 5; g++) {
      const [lo, hi] = macroGroups[g];
      let s = 0.0;
      for (let b = lo; b < hi; b++) s += 0.5 * (maskedDb[2 * t][b] + maskedDb[2 * t + 1][b]);
      tracks[g][t] = s / (hi - lo);
    }
  }
  const turns = Array.from({ length: 5 }, () => new Uint8Array(n10));
  for (let g = 0; g < 5; g++) {
    for (let t = 2; t < n10 - 2; t++) {
      if (!act10[t]) continue;
      const d1 = tracks[g][t] - tracks[g][t - 2];
      const d2 = tracks[g][t + 2] - tracks[g][t];
      if (d1 * d2 < 0 && Math.abs(d1) >= 1.6 && Math.abs(d2) >= 1.6) turns[g][t] = 1;
    }
  }
  let turnCenters = 0, sync45 = 0, relayed = 0;
  const barcodeSpansMs = [];
  for (let t = 2; t < n10 - 2; t++) {
    // Sharp <30ms digital vacuum notch: both t-3 (-30ms) and t+3 (+30ms) are active in >=4 bands, while t plunges >14 dB in all 5 bands (including high-band air floor)!
    let sharpNotchBands = 0;
    // Digital barcode vacuum: mid-utterance plunge to digital near-zero (< 5e-6 of maxEnergy) flanked within 30ms by active speech
    const midEnergy = Math.min(frameEnergy[2 * t], frameEnergy[2 * t + 1]);
    const leftActive = t >= 3 && Math.max(frameEnergy[2 * (t - 2)], frameEnergy[2 * (t - 3)]) > maxEnergy * 0.02;
    const rightActive = t + 3 < n10 && Math.max(frameEnergy[2 * (t + 2)], frameEnergy[2 * (t + 3)]) > maxEnergy * 0.02;
    for (let g = 0; g < 5; g++) {
      const leftDrop = (t >= 3 ? Math.max(tracks[g][t - 2], tracks[g][t - 3]) : tracks[g][t - 2]) - tracks[g][t];
      const rightRise = (t + 3 < n10 ? Math.max(tracks[g][t + 2], tracks[g][t + 3]) : tracks[g][t + 2]) - tracks[g][t];
      if (leftDrop > 18.0 && rightRise > 18.0) sharpNotchBands++;
    }
    if (sharpNotchBands === 5 || (midEnergy < maxEnergy * 5e-6 && leftActive && rightActive)) {
      // Merge adjacent 10 ms detections into one span
      const sMs = t * 10 - 10, eMs = t * 10 + 15;
      const last = barcodeSpansMs[barcodeSpansMs.length - 1];
      if (last && sMs <= last[1]) last[1] = eMs;
      else barcodeSpansMs.push([sMs, eMs]);
    }

    let sim = 0;
    for (let g = 0; g < 5; g++) sim += turns[g][t];
    if (sim === 0) continue;
    turnCenters++;
    if (sim >= 4) sync45++;
    else {
      let p = false;
      for (let dt = -3; dt <= 3; dt++) {
        if (dt === 0 || t + dt < 2 || t + dt >= n10 - 2) continue;
        for (let g = 0; g < 5; g++) if (!turns[g][t] && turns[g][t + dt]) p = true;
      }
      if (p) relayed++;
    }
  }

  // Model 3 (H3-v1): Periodic-Aperiodic Coupling & Common-Fate Stream Segregation
  const coreDb = new Float64Array(nFrames);
  const airDb = new Float64Array(nFrames);
  const voicedAir = [];
  const voicedCore = [];
  for (let f = 0; f < nFrames; f++) {
    let c = 0.0, a = 0.0;
    for (let b = 2; b < 15; b++) c += rawDb[f][b] / 13.0;
    for (let b = 17; b < 24; b++) a += rawDb[f][b] / 7.0; // >4.1 kHz aperiodic air (FS01 atoms stop at 3.75 kHz!)
    coreDb[f] = c;
    airDb[f] = a;
    if (frameEnergy[f] >= maxEnergy * 1e-3 && f0TrackHz[f] > 80) {
      voicedCore.push(c);
      voicedAir.push(a);
    }
  }
  const airSample = voicedAir.length >= 8 ? voicedAir : Array.from(airDb);
  const coreSample = voicedCore.length >= 8 ? voicedCore : Array.from(coreDb);
  const airMean = airSample.reduce((s, v) => s + v, 0) / Math.max(1, airSample.length);
  const airStdDb = Math.sqrt(airSample.reduce((s, v) => s + (v - airMean) ** 2, 0) / Math.max(1, airSample.length));
  const airCoreGapDb = median(coreSample) - median(airSample);

  // Smooth envelopes over 25ms (5 frames) and take 20ms step difference so Rayleigh noise doesn't mask macro envelope lag
  const sm = (arr) => Float64Array.from({ length: arr.length }, (_, i) => {
    let s = 0, c = 0;
    for (let d = -2; d <= 2; d++) if (i + d >= 0 && i + d < arr.length) { s += arr[i + d]; c++; }
    return s / c;
  });
  const sCore = sm(coreDb);
  const sAir = sm(airDb);
  const dCore = Float64Array.from({ length: Math.max(0, nFrames - 4) }, (_, i) => Math.abs(sCore[i + 4] - sCore[i]));
  const dAir = Float64Array.from({ length: Math.max(0, nFrames - 4) }, (_, i) => Math.abs(sAir[i + 4] - sAir[i]));
  const zeroLagEnvCorr = pearsonCorr(sCore, sAir);
  const zeroLagVelCorr = pearsonCorr(dCore, dAir);

  let bestLagFrames = 0, bestLagCorr = -2.0;
  const maxLag = Math.min(18, Math.floor(dCore.length / 4));
  for (let lag = -maxLag; lag <= maxLag; lag++) {
    const cs = [], as = [];
    for (let f = maxLag; f < dCore.length - maxLag; f++) {
      cs.push(dCore[f]);
      as.push(dAir[f + lag]);
    }
    const r = pearsonCorr(cs, as);
    if (r > bestLagCorr) { bestLagCorr = r; bestLagFrames = lag; }
  }
  const bestLagMs = bestLagFrames * 5;
  const lagProminence = bestLagCorr - zeroLagVelCorr;

  // Record H3-v0 naive unvoiced-CV short-window false-positive count for FINDINGS.md
  let cvNaiveLagFpV0 = 0;
  for (let f = 0; f + 48 <= nFrames; f += 16) {
    if (median(frameEnergy.subarray(f, f + 48)) < activeFloor) continue;
    let lBest = 0, rBest = -2.0;
    for (let lag = -14; lag <= 14; lag += 2) {
      const cs = [], as = [];
      for (let i = 14; i < 34; i++) { cs.push(coreDb[f + i]); as.push(airDb[f + i + lag]); }
      const r = pearsonCorr(cs, as);
      if (r > rBest) { rBest = r; lBest = lag * 5; }
    }
    if (Math.abs(lBest) >= 25) cvNaiveLagFpV0++;
  }

  // Model 4: Predictive Coding AR(2) Surprise & Resolution vs Dirac Glitch / Periodic Warble
  const u = new Float64Array(nFrames);
  const hiJump = new Float64Array(nFrames);
  for (let f = 2; f < nFrames; f++) {
    let s2 = 0.0, h2 = 0.0;
    for (let b = 0; b < N_BANDS; b++) {
      const err = maskedDb[f][b] - (2.0 * maskedDb[f - 1][b] - maskedDb[f - 2][b]);
      s2 += err * err;
      if (b >= 14) h2 += err * err;
    }
    u[f] = Math.sqrt(s2 / N_BANDS);
    hiJump[f] = Math.sqrt(h2 / 10.0);
  }
  const activeU = [];
  for (let f = 2; f < nFrames; f++) if (frameEnergy[f] >= maxEnergy * 5e-4) activeU.push(u[f]);
  const medU = Math.max(0.35, median(activeU));

  const glitchSpansMs = [];
  let resolvedEvents = 0;
  for (let f = 3; f < nFrames - 6; f++) {
    if (u[f] <= u[f - 1] || u[f] <= u[f + 1] || u[f] < 2.25 * medU) continue;
    const iso = u[f] / Math.max(0.2, 0.5 * (u[f - 2] + u[f + 2]));
    // Distinguish mid-stream digital Dirac click (active energy before AND after) from natural voiceless plosive VOT burst after closure
    const inActiveStream = frameEnergy[f - 2] > maxEnergy * 0.025; // Preceded by active voiced energy (not post-closure VOT burst)
    if (inActiveStream && hiJump[f] > 4.6 * medU && iso > 3.1) {
      glitchSpansMs.push([f * 5 - 5, f * 5 + 15]);
    } else if (0.5 * (u[f + 1] + u[f + 2]) < 0.92 * u[f] && (u[f + 3] + u[f + 4] + u[f + 5]) / 3.0 < 0.78 * u[f]) {
      resolvedEvents++;
    }
  }

  const lowCent = new Float64Array(nFrames);
  for (let f = 0; f < nFrames; f++) {
    let num = 0.0, den = 1e-12;
    for (let b = 2; b < 13; b++) {
      const w = Math.pow(10.0, maskedDb[f][b] / 10.0);
      num += b * w; den += w;
    }
    lowCent[f] = num / den;
  }
  let wobAcc = 0.0, wobCnt = 0;
  for (let f = 3; f < nFrames - 3; f++) {
    if (frameEnergy[f] > maxEnergy * 0.08 && ribCrest[f] > 5.0) {
      const cD2 = Math.abs(lowCent[f + 2] - 2.0 * lowCent[f] + lowCent[f - 2]);
      const eD2 = Math.abs(coreDb[f + 2] - 2.0 * coreDb[f] + coreDb[f - 2]) * 0.14;
      wobAcc += cD2 + eD2;
      wobCnt++;
    }
  }
  const meanWarble = wobCnt > 0 ? wobAcc / wobCnt : 0.0;

  // Model 5: 2D STRF Mexican-Hat Hermann-Grid Contrast
  const activeDog = [];
  const valleyShimmer = [];
  for (let f = 5; f < nFrames - 5; f++) {
    if (frameEnergy[f] < activeFloor) continue;
    for (let b = 2; b < N_BANDS - 2; b++) {
      const c = (maskedDb[f - 1][b] + 2.0 * maskedDb[f][b] + maskedDb[f + 1][b]) / 4.0;
      let sur = 0.0, cnt = 0;
      for (let df = -5; df <= 5; df += 2) {
        for (let db = -2; db <= 2; db++) {
          if (Math.abs(df) <= 1 && db === 0) continue;
          sur += maskedDb[f + df][b + db]; cnt++;
        }
      }
      const dog = c - sur / cnt;
      activeDog.push(Math.abs(dog));
      if (dog < -1.5) valleyShimmer.push(-dog);
    }
  }
  const strfContrastDb = activeDog.length ? activeDog.reduce((s, v) => s + v, 0) / activeDog.length : 0;
  const intersectionShimmerDb = valleyShimmer.length ? median(valleyShimmer) : 0;

  const paperTubeStarved = airCoreGapDb > 36.0 || (medianD !== null && medianD < 1.55);

  return {
    activeDurationMs: activeFrames * 5,
    dModel: {
      medianD: medianD !== null ? Number(medianD.toFixed(4)) : null,
      paperTubeStarved,
      dPoints,
    },
    turnModel: {
      turnCenters,
      sync45,
      relayed,
      barcodeSpansMs,
      syncRatio: turnCenters > 0 ? Number(((sync45 + barcodeSpansMs.length * 2) / (turnCenters + barcodeSpansMs.length * 2)).toFixed(4)) : 0,
    },
    fateModel: {
      zeroLagEnvCorr: Number(zeroLagEnvCorr.toFixed(4)),
      zeroLagVelCorr: Number(zeroLagVelCorr.toFixed(4)),
      bestLagMs,
      bestLagCorr: Number(bestLagCorr.toFixed(4)),
      lagProminence: Number(lagProminence.toFixed(4)),
      airStdDb: Number(airStdDb.toFixed(4)),
      airCoreGapDb: Number(airCoreGapDb.toFixed(3)),
    },
    surpriseModel: {
      medSurpriseDb: Number(medU.toFixed(4)),
      resolvedEvents,
      glitchSpansMs,
      meanWarble: Number(meanWarble.toFixed(4)),
    },
    gridModel: {
      strfContrastDb: Number(strfContrastDb.toFixed(4)),
      intersectionShimmerDb: Number(intersectionShimmerDb.toFixed(4)),
    },
    diagnostics: {
      falsified_H1_v0_linearAmpMedianD: medianDLinearV0 !== null ? Number(medianDLinearV0.toFixed(4)) : null,
      falsified_H3_v0_cvNaiveLagWindows: cvNaiveLagFpV0,
    },
    f0TrackHz,
  };
}

/**
 * Inspect a single voice (`WAV` / `.koe` / samples) for intrinsic artifacts, stream segregation, and evidence limits.
 */
export function inspectSingle(input, opts = {}) {
  const s48 = loadTo48kMono(input, opts);
  const fe = analyzeAuditoryFrontend(s48, WORK_SR);
  const m = computeFiveModels(fe);

  const likelyNoticed = [];
  const streamSegregationRisk = [];
  const insufficientEvidence = [];

  for (const [s, e] of m.turnModel.barcodeSpansMs) {
    likelyNoticed.push({ startMs: s, endMs: e, kind: "barcode_vacuum_cut", detail: "All 5 macro-bands plunged >18 dB in <25 ms V-notch" });
  }
  for (const [s, e] of m.surpriseModel.glitchSpansMs) {
    likelyNoticed.push({ startMs: s, endMs: e, kind: "unresolved_dirac_glitch", detail: "Isolated high-band AR(2) prediction spike" });
  }
  if (m.surpriseModel.meanWarble > 0.72) {
    likelyNoticed.push({ startMs: 0, endMs: fe.nFrames * 5, kind: "periodic_warble_distortion", detail: `Sustained voiced warble=${m.surpriseModel.meanWarble}` });
  }

  if (m.dModel.paperTubeStarved) {
    streamSegregationRisk.push({
      startMs: 0,
      endMs: fe.nFrames * 5,
      kind: "paper_tube_aperiodic_starvation",
      detail: `High-band air starved (airCoreGapDb=${m.fateModel.airCoreGapDb} dB, medianD=${m.dModel.medianD})`,
    });
  }
  if (m.fateModel.airStdDb < 1.55 && !m.dModel.paperTubeStarved) {
    streamSegregationRisk.push({
      startMs: 0,
      endMs: fe.nFrames * 5,
      kind: "stationary_noise_floor_detachment",
      detail: `High-band air lacks breathing modulation (std=${m.fateModel.airStdDb} dB)`,
    });
  }
  if (Math.abs(m.fateModel.bestLagMs) >= 25 && m.fateModel.lagProminence >= 0.10) {
    streamSegregationRisk.push({
      startMs: 0,
      endMs: fe.nFrames * 5,
      kind: "periodic_aperiodic_desync",
      detail: `Global periodic-aperiodic lag=${m.fateModel.bestLagMs} ms (prominence=${m.fateModel.lagProminence})`,
    });
  }

  if (m.activeDurationMs < 140 || m.dModel.medianD === null) {
    insufficientEvidence.push({
      startMs: 0,
      endMs: fe.nFrames * 5,
      kind: "short_active_support",
      detail: `Active voiced support (${m.activeDurationMs} ms) < 140 ms required for stable D_aud covariance`,
    });
  }
  if (likelyNoticed.length === 0 && streamSegregationRisk.length === 0 && m.surpriseModel.resolvedEvents > 0) {
    insufficientEvidence.push({
      startMs: 0,
      endMs: fe.nFrames * 5,
      kind: "aesthetic_preference_uncalibrated",
      detail: "Acoustically fused single vocal object with expressive prosody; charm preference requires human ABX",
    });
  }

  return {
    mode: "single",
    durationMs: Math.round((s48.length * 1000) / WORK_SR),
    models: {
      dModel: { medianD: m.dModel.medianD, paperTubeStarved: m.dModel.paperTubeStarved },
      turnModel: m.turnModel,
      fateModel: m.fateModel,
      surpriseModel: m.surpriseModel,
      gridModel: m.gridModel,
    },
    diagnostics: m.diagnostics,
    likely_noticed: likelyNoticed,
    likely_unnoticed: [],
    stream_segregation_risk: streamSegregationRisk,
    insufficient_evidence: insufficientEvidence,
  };
}

function spansOverlap(a, list) {
  return list.some((b) => Math.max(a[0], b[0]) <= Math.min(a[1], b[1]));
}

/**
 * Inspect a `(reference, candidate)` pair and partition DIFFERENCES into the 4 Cinderella Glassbox buckets.
 */
export function inspectPair(refInput, candInput, opts = {}) {
  const ref48 = loadTo48kMono(refInput, opts);
  const cand48 = loadTo48kMono(candInput, opts);
  const n = Math.min(ref48.length, cand48.length);
  const a = ref48.subarray(0, n);
  const b = cand48.subarray(0, n);

  const waveCorr = pearsonCorr(a, b);
  const feA = analyzeAuditoryFrontend(a, WORK_SR);
  const feB = analyzeAuditoryFrontend(b, WORK_SR);
  const mA = computeFiveModels(feA);
  const mB = computeFiveModels(feB);

  const likelyNoticed = [];
  const likelyUnnoticed = [];
  const streamSegregationRisk = [];
  const insufficientEvidence = [];

  // Differential structural anomalies introduced in candidate `b` that were NOT in reference `a`
  for (const sp of mB.turnModel.barcodeSpansMs) {
    if (!spansOverlap(sp, mA.turnModel.barcodeSpansMs)) {
      likelyNoticed.push({ startMs: sp[0], endMs: sp[1], kind: "barcode_vacuum_cut", detail: "Candidate introduced <25 ms all-band digital vacuum cut" });
    }
  }
  for (const sp of mB.surpriseModel.glitchSpansMs) {
    if (!spansOverlap(sp, mA.surpriseModel.glitchSpansMs)) {
      likelyNoticed.push({ startMs: sp[0], endMs: sp[1], kind: "unresolved_dirac_glitch", detail: "Candidate introduced isolated AR(2) glitch spike" });
    }
  }
  if (mB.surpriseModel.meanWarble > mA.surpriseModel.meanWarble + 0.35 && mB.surpriseModel.meanWarble > 0.72) {
    likelyNoticed.push({
      startMs: 0,
      endMs: feB.nFrames * 5,
      kind: "periodic_warble_distortion",
      detail: `Voiced warble jumped ${mA.surpriseModel.meanWarble} -> ${mB.surpriseModel.meanWarble}`,
    });
  }
  if (mB.dModel.paperTubeStarved && !mA.dModel.paperTubeStarved) {
    streamSegregationRisk.push({
      startMs: 0,
      endMs: feB.nFrames * 5,
      kind: "paper_tube_aperiodic_starvation",
      detail: `Candidate lost high-band breath (airCoreGapDb ${mA.fateModel.airCoreGapDb} -> ${mB.fateModel.airCoreGapDb} dB)`,
    });
  }
  if (mB.fateModel.airStdDb < 1.55 && mA.fateModel.airStdDb >= 2.2) {
    streamSegregationRisk.push({
      startMs: 0,
      endMs: feB.nFrames * 5,
      kind: "stationary_noise_floor_detachment",
      detail: `Candidate froze high-band air modulation (${mA.fateModel.airStdDb} -> ${mB.fateModel.airStdDb} dB)`,
    });
  }

  const nf = Math.min(feA.nFrames, feB.nFrames);
  const BLOCK = 12; // 60 ms blocks
  let rawGlobalMaeDb = 0.0;
  let maskedGlobalMaeDb = 0.0;

  const bandPowA = new Float64Array(24);
  const bandPowB = new Float64Array(24);
  for (let f = 0; f < nf; f++) {
    for (let k = 0; k < 24; k++) {
      rawGlobalMaeDb += Math.abs(feA.rawDb[f][k] - feB.rawDb[f][k]) / (nf * 24);
      maskedGlobalMaeDb += Math.abs(feA.maskedDb[f][k] - feB.maskedDb[f][k]) / (nf * 24);
      bandPowA[k] += feA.rawPower[f][k] / Math.max(1, nf);
      bandPowB[k] += feB.rawPower[f][k] / Math.max(1, nf);
    }
  }
  const pFloor = Math.max(feA.maxEnergy * 1e-8, 1e-16);
  let longTermSpectrumMaeDb = 0.0;
  for (let k = 0; k < 24; k++) {
    const dbA = 10.0 * Math.log10((bandPowA[k] + pFloor) / pFloor);
    const dbB = 10.0 * Math.log10((bandPowB[k] + pFloor) / pFloor);
    longTermSpectrumMaeDb += Math.abs(dbA - dbB) / 24.0;
  }

  let sharedPrefixSamples = 0;
  while (sharedPrefixSamples < n && Math.abs(a[sharedPrefixSamples] - b[sharedPrefixSamples]) < 1e-5) {
    sharedPrefixSamples++;
  }
  const sharedPrefixMs = Number(((sharedPrefixSamples * 1000) / WORK_SR).toFixed(2));

  const f0DiffSemitones = [];
  for (let f = 0; f < nf; f++) {
    if (feA.f0TrackHz[f] > 80 && feB.f0TrackHz[f] > 80) {
      f0DiffSemitones.push(Math.abs(12.0 * Math.log2(feB.f0TrackHz[f] / feA.f0TrackHz[f])));
    }
  }
  const p75F0ShiftSt = f0DiffSemitones.length
    ? Float64Array.from(f0DiffSemitones).sort()[Math.floor(f0DiffSemitones.length * 0.75)]
    : 0.0;

  const lagDeltaMs = Math.abs(mB.fateModel.bestLagMs - mA.fateModel.bestLagMs);

  for (let f0 = 0; f0 + BLOCK <= nf; f0 += BLOCK) {
    const startMs = f0 * 5;
    const endMs = (f0 + BLOCK) * 5;
    if (median(feA.frameEnergy.subarray(f0, f0 + BLOCK)) < feA.maxEnergy * 5e-4) continue;

    let maxRawDiff = 0.0;
    let meanMaskedDiff = 0.0;
    const s0 = f0 * Math.round(0.005 * WORK_SR);
    const s1 = Math.min(n, (f0 + BLOCK) * Math.round(0.005 * WORK_SR));
    const blockWaveCorr = pearsonCorr(a.subarray(s0, s1), b.subarray(s0, s1));

    for (let k = 0; k < 24; k++) {
      let linMaskA = 0.0, linMaskB = 0.0;
      for (let f = f0; f < f0 + BLOCK; f++) {
        const rd = Math.abs(feA.rawDb[f][k] - feB.rawDb[f][k]);
        if (rd > maxRawDiff) maxRawDiff = rd;
        linMaskA += Math.pow(10.0, feA.maskedDb[f][k] / 10.0) / BLOCK;
        linMaskB += Math.pow(10.0, feB.maskedDb[f][k] / 10.0) / BLOCK;
      }
      const blkDbA = 10.0 * Math.log10(Math.max(1e-16, linMaskA));
      const blkDbB = 10.0 * Math.log10(Math.max(1e-16, linMaskB));
      meanMaskedDiff += Math.abs(blkDbA - blkDbB) / 24.0;
    }

    if (meanMaskedDiff >= 2.10) {
      likelyNoticed.push({
        startMs,
        endMs,
        kind: "unmasked_spectral_shift",
        detail: `Mean ERB-masked delta=${meanMaskedDiff.toFixed(2)} dB (raw max=${maxRawDiff.toFixed(2)} dB)`,
      });
    } else if (meanMaskedDiff >= 0.95 && meanMaskedDiff < 2.10) {
      insufficientEvidence.push({
        startMs,
        endMs,
        kind: "near_threshold_masked_shift",
        detail: `Borderline masked delta=${meanMaskedDiff.toFixed(2)} dB; order/context effects dominate single-listener reports`,
      });
    } else if ((maxRawDiff >= 3.0 || blockWaveCorr < 0.90) && lagDeltaMs <= 10) {
      likelyUnnoticed.push({
        startMs,
        endMs,
        kind: maxRawDiff >= 3.0 ? "simultaneous_masked_nullspace" : "aperiodic_fine_phase_invariance",
        detail: `Raw max delta=${maxRawDiff.toFixed(2)} dB, waveCorr=${blockWaveCorr.toFixed(3)}, but masked delta=${meanMaskedDiff.toFixed(2)} dB`,
      });
    }
  }

  if (lagDeltaMs >= 25) {
    streamSegregationRisk.push({
      startMs: 0,
      endMs: nf * 5,
      kind: "common_fate_lag_break",
      detail: `Periodic-aperiodic lag shifted by ${lagDeltaMs} ms (${mA.fateModel.bestLagMs} -> ${mB.fateModel.bestLagMs} ms)`,
    });
    likelyNoticed.push({
      startMs: 0,
      endMs: nf * 5,
      kind: "intermittent_residual_contact",
      detail: `Auditory grouping broken despite rawGlobalMae=${rawGlobalMaeDb.toFixed(2)} dB`,
    });
  }

  if (p75F0ShiftSt >= 1.8 && maskedGlobalMaeDb < 2.10) {
    likelyNoticed.push({
      startMs: 0,
      endMs: nf * 5,
      kind: "prosodic_f0_contour_shift",
      detail: `F0 contour shifted (p75=${p75F0ShiftSt.toFixed(2)} st) under near-constant envelope`,
    });
    insufficientEvidence.push({
      startMs: 0,
      endMs: nf * 5,
      kind: "lexical_pitch_accent_context_required",
      detail: "Pitch-accent shift can flip perceived word identity (lexical prosody ambiguity); acoustic envelope alone cannot judge naturalness without text",
    });
  }

  if (sharedPrefixMs >= 60.0 && sharedPrefixMs < nf * 5 * 0.9) {
    insufficientEvidence.push({
      startMs: 0,
      endMs: Math.round(sharedPrefixMs),
      kind: "shared_prefix_retroactive_context",
      detail: `First ${sharedPrefixMs} ms is bit-identical; perceived difference on prefix depends retroactively on post-splice continuation`,
    });
  }

  if (mB.activeDurationMs < 140) {
    insufficientEvidence.push({
      startMs: 0,
      endMs: nf * 5,
      kind: "short_utterance_window",
      detail: "Utterance shorter than 140 ms covariance support",
    });
  }

  return {
    mode: "pair",
    summary: {
      waveCorr: Number(waveCorr.toFixed(4)),
      longTermSpectrumMaeDb: Number(longTermSpectrumMaeDb.toFixed(4)),
      rawGlobalMaeDb: Number(rawGlobalMaeDb.toFixed(4)),
      maskedGlobalMaeDb: Number(maskedGlobalMaeDb.toFixed(4)),
      commonFateLagDeltaMs: lagDeltaMs,
      p75F0ShiftSt: Number(p75F0ShiftSt.toFixed(3)),
      sharedPrefixMs,
      refMedianD: mA.dModel.medianD,
      candMedianD: mB.dModel.medianD,
    },
    likely_noticed: likelyNoticed,
    likely_unnoticed: likelyUnnoticed,
    stream_segregation_risk: streamSegregationRisk,
    insufficient_evidence: insufficientEvidence,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] !== "--help") {
    console.log(JSON.stringify(inspectSingle(args[0]), null, 2));
  } else if (args.length >= 2) {
    console.log(JSON.stringify(inspectPair(args[0], args[1]), null, 2));
  } else {
    console.error("Usage:\n  node concepts/cinderella/ear/glassbox_ear.mjs <voice.wav|voice.koe>\n  node concepts/cinderella/ear/glassbox_ear.mjs <ref.wav|ref.koe> <cand.wav|cand.koe>");
    process.exit(1);
  }
}
