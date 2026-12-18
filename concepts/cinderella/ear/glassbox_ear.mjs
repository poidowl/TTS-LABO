#!/usr/bin/env node
/**
 * concepts/cinderella/ear/glassbox_ear.mjs — Project Cinderella Stage 4 Glassbox Auditory Inspector (v0.8 on `core`)
 *
 * Zero-dependency Pure-JS inspector for 48 kHz / 24 kHz WAV files, raw mono Float arrays, or KOE1 `.koe` scores.
 * Decomposes single voices or `(reference, candidate)` voice pairs into four glass-box diagnostic buckets:
 *   1. `likely_noticed`          (耳に気づかれそうな差)
 *   2. `likely_unnoticed`        (気づかれなさそうな差 — ガラスの靴の不変領域 / Auditory Nullspace)
 *   3. `stream_segregation_risk` (声が別の音響客体へ分離しそうな箇所 — Bregman 分離 / 紙筒崩壊 / 定規床 / 非同期ヒス / 2*F0倍波偽ロック)
 *   4. `insufficient_evidence`   (判定する根拠が足りない箇所 — 短窓・ピッチ語彙曖昧・声道対ピッチ分離・境界閾値・棒読み単調・愛嬌シルク嗜好極性)
 *
 * v0.8 Additions (Round 8 "Colloquial Phonology & Anti-Pudding Autonomy" on `core`):
 *   - Stevens Acoustic Landmark & Anti-"Smooth-Pudding" Intelligibility Model (`H19-v1` vs falsified `H19-v0a/b`):
 *     catches over-smoothed low-warble TTS candidates whose consonant-vowel spectral-tilt landmarks melt into
 *     unintelligible pudding (`consonant_landmark_pudding_collapse`), while remaining invariant to stationary hiss
 *     (which fools naive ZCR `H19-v0a`).
 *   - Plus v0.7 Ohm's-Law Phase Blindspot Solver (`H15-v1`) & Tilt-Invariant Speaker Identity Quotient (`H14-v1`),
 *     and v0.6 Boersma `NCCF` (`85..640 Hz`), Licklider `H1 === 0` Virtual-Pitch Lock (`H8-v2`),
 *     `2.5-10.5 Hz` Syllabic Modulation (`H12-v1`), and `0.00 dB MAE` Time-Reversal Catcher (`H11-v1`).
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { renderKoeCarbon } from "../../../src/engines/carbon_koe.mjs";
import { decodeWav, resampleTo } from "../../../src/wav.mjs";
import { fftRadix2 } from "./fs01_mini.mjs";

export { fftRadix2 };

const __filename = fileURLToPath(import.meta.url);
export const WORK_SR = 48000;

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function median(arr) {
  if (!arr.length) return 0.0;
  const s = Float64Array.from(arr).sort();
  const m = s.length >> 1;
  return (s.length & 1) === 1 ? s[m] : 0.5 * (s[m - 1] + s[m]);
}

function quantile(arr, q) {
  if (!arr.length) return 0.0;
  const s = Float64Array.from(arr).sort();
  const pos = clamp(q, 0.0, 1.0) * (s.length - 1);
  const i0 = pos | 0;
  const fr = pos - i0;
  return i0 + 1 < s.length ? s[i0] * (1.0 - fr) + s[i0 + 1] * fr : s[i0];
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

function hzToErbRate(fHz) {
  return 21.4 * Math.log10(1.0 + 0.00437 * Math.max(0.0, fHz));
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

/**
 * Compute 24-band quasi-ERB spectrogram (80 Hz .. 12 kHz, 20 ms Hann, 5 ms hop),
 * simultaneous ERB masking + post-peak temporal forward masking (5..75 ms cochlear recovery),
 * Boersma Window-Normalized Cross-Correlation (`NCCF`, `85..640 Hz`) pitch track F0(t), and harmonic rib crest.
 */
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
  const rawAutocorrV1F0Hz = new Float64Array(nFrames);

  const psEven = new Float64Array(samples48k.length + 2);
  for (let i = 0; i < samples48k.length; i += 2) {
    const sq = samples48k[i] * samples48k[i];
    psEven[i + 1] = psEven[i] + sq;
    psEven[i + 2] = psEven[i + 1];
  }
  const minLag = Math.round(sr / 640) & ~1;
  const maxLag = Math.round(sr / 85) & ~1;
  const minLagV1 = Math.round(sr / 450);
  const maxLagV1 = Math.round(sr / 100);

  const re = new Float64Array(fftN);
  const im = new Float64Array(fftN);
  let maxEnergy = 0.0;

  for (let f = 0; f < nFrames; f++) {
    const off = f * hopLen;
    re.fill(0); im.fill(0);
    for (let i = 0; i < winLen; i++) re[i] = samples48k[off + i] * hann[i];
    fftRadix2(re, im, false);

    const e0 = psEven[off + winLen] - psEven[off];
    if (e0 > 1e-8) {
      let bestLag = 0, bestScore = 0.0;
      let bestLagV1 = 0, bestRV1 = 0.0;
      for (let lag = minLag; lag <= maxLag; lag += 2) {
        const span = winLen - lag;
        let r = 0.0;
        for (let i = 0; i < span; i += 2) r += samples48k[off + i] * samples48k[off + i + lag];

        if (lag >= minLagV1 && lag <= maxLagV1) {
          const normV1 = r / e0;
          if (normV1 > bestRV1) { bestRV1 = normV1; bestLagV1 = lag; }
        }

        const eA = psEven[off + span] - psEven[off];
        const eB = psEven[off + lag + span] - psEven[off + lag];
        const denom = Math.sqrt(eA * eB);
        if (denom <= 1e-10) continue;
        const nccf = r / denom;
        const score = nccf * (1.0 - 0.04 * (lag / maxLag));
        if (score > bestScore) { bestScore = score; bestLag = lag; }
      }
      f0TrackHz[f] = bestScore > 0.40 && bestLag > 0 ? sr / bestLag : 0.0;
      rawAutocorrV1F0Hz[f] = bestRV1 > 0.32 && bestLagV1 > 0 ? sr / bestLagV1 : 0.0;
    }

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
  }

  for (let f = 0; f < nFrames; f++) {
    const rDb = rawDb[f];
    const mDb = new Float64Array(N_BANDS);
    for (let b = 0; b < N_BANDS; b++) {
      let maskThresh = 0.0;
      for (let m = 0; m < N_BANDS; m++) {
        if (m === b) continue;
        const dist = b - m;
        const slope = dist > 0 ? 10.5 : b <= 2 && m <= 7 ? 11.5 : 22.0;
        const offset = b <= 2 && m <= 7 ? 3.0 : 6.0;
        const spread = rDb[m] - offset - slope * Math.abs(dist);
        if (spread > maskThresh) maskThresh = spread;
      }
      for (let df = 1; df <= 15 && f - df >= 0; df++) {
        const dtMs = df * 5.0;
        const fwd = rawDb[f - df][b] - 11.0 - 0.34 * dtMs;
        if (fwd > maskThresh) maskThresh = fwd;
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
    rawAutocorrV1F0Hz,
    maxEnergy,
  };
}

/**
 * Model 6 (Round 6 / H8-v2): F0-Adaptive + Licklider Virtual-Pitch Residue 2 kHz Basal Envelope Filterbank.
 */
export function computeBasalModulationModel(samples48k, f0TrackHz = [], sr = WORK_SR) {
  const n = samples48k.length;
  if (n < Math.round(0.16 * sr)) {
    return {
      airRatio: 0,
      f0HalfCorr: 0,
      f0CycleCorr: 0,
      subharmonic1F0Share: 0,
      doublePulse2F0Flutter: false,
      usedVirtualPitchResidue: false,
      fastlRoughness: 0,
      hop100Spike: 0,
      rawFullBandAccRatio: 0,
      mucosalSub3kAccRatio: 0,
      kawaiiSilkFused: false,
    };
  }

  const voicedF0 = Array.from(f0TrackHz).filter((f) => f > 80);
  const medF0 = voicedF0.length ? median(voicedF0) : 220.0;
  const f0Near100 = medF0 >= 92.0 && medF0 <= 108.0;

  const hpF0 = clamp(0.55 * medF0, 65.0, 260.0);
  const lpF0 = clamp(1.25 * medF0, 100.0, 680.0);
  const midLoHz = clamp(1.65 * medF0, 200.0, 1150.0);
  const midHiHz = clamp(4.80 * medF0, 600.0, 3200.0);

  const makeLr4Lp = (fcHz) => {
    const fc = clamp(fcHz, 70.0, 0.44 * sr);
    const k = Math.tan((Math.PI * fc) / sr);
    const k2 = k * k, s2k = Math.SQRT2 * k;
    const norm = 1.0 / (1.0 + s2k + k2);
    const b0 = k2 * norm, b1 = 2.0 * b0, b2 = b0;
    const a1 = 2.0 * (k2 - 1.0) * norm, a2 = (1.0 - s2k + k2) * norm;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, y3 = 0, y4 = 0;
    return (x) => {
      const s1 = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      const s2 = b0 * s1 + b1 * y1 + b2 * y2 - a1 * y3 - a2 * y4;
      x2 = x1; x1 = x; y2 = y1; y1 = s1; y4 = y3; y3 = s2;
      return s2;
    };
  };

  const aHpF0 = 1.0 - Math.exp((-2.0 * Math.PI * hpF0) / sr);
  const lpDirectF0 = makeLr4Lp(lpF0);
  const lpResidF0 = makeLr4Lp(lpF0);
  const aMidLo = 1.0 - Math.exp((-2.0 * Math.PI * midLoHz) / sr);
  const aMidHi = 1.0 - Math.exp((-2.0 * Math.PI * midHiHz) / sr);
  const a110 = 1.0 - Math.exp((-2.0 * Math.PI * 110.0) / sr);
  const a3200 = 1.0 - Math.exp((-2.0 * Math.PI * 3200.0) / sr);
  const a3600 = 1.0 - Math.exp((-2.0 * Math.PI * 3600.0) / sr);
  const a680 = 1.0 - Math.exp((-2.0 * Math.PI * 680.0) / sr);

  const DEC = Math.max(1, Math.round(sr / 2000));
  const envSr = sr / DEC;
  const m = Math.floor(n / DEC);
  const h1Half = new Float64Array(m);
  const h1Full = new Float64Array(m);
  const resHalf = new Float64Array(m);
  const hiEnv = new Float64Array(m);
  const fullEnv = new Float64Array(m);

  let dcF0 = 0;
  let mLo = 0, mHi = 0, resDc = 0;
  let l1 = 0, l2 = 0, l3 = 0, l4 = 0, envLp = 0, fullLp = 0;
  let muc1 = 0, muc2 = 0, prevX = 0, prev2X = 0, prevM = 0, prev2M = 0;
  let rawD1Sq = 0, rawD2Sq = 0, mucD1Sq = 0, mucD2Sq = 0;
  let h1Energy = 0, resEnergy = 0;

  for (let i = 0; i < n; i++) {
    const x = samples48k[i];

    dcF0 += aHpF0 * (x - dcF0);
    const lpF0_2 = lpDirectF0(x - dcF0);
    h1Energy += lpF0_2 * lpF0_2;

    mLo += aMidLo * (x - mLo);
    mHi += aMidHi * ((x - mLo) - mHi);
    const rectMid = Math.abs(mHi);
    resDc += aHpF0 * (rectMid - resDc);
    const resLp2 = lpResidF0(rectMid - resDc);
    resEnergy += resLp2 * resLp2;

    muc1 += a3200 * (x - muc1);
    muc2 += a3200 * (muc1 - muc2);
    if (i >= 2) {
      const rd1 = x - prevX, rd2 = x - 2 * prevX + prev2X;
      const md1 = muc2 - prevM, md2 = muc2 - 2 * prevM + prev2M;
      rawD1Sq += rd1 * rd1; rawD2Sq += rd2 * rd2;
      mucD1Sq += md1 * md1; mucD2Sq += md2 * md2;
    }
    prev2X = prevX; prevX = x;
    prev2M = prevM; prevM = muc2;

    l1 += a3600 * (x - l1); const h1 = x - l1;
    l2 += a3600 * (h1 - l2); const h2 = h1 - l2;
    l3 += a3600 * (h2 - l3); const h3 = h2 - l3;
    l4 += a3600 * (h3 - l4); const hi = Math.abs(h3 - l4);
    envLp += a680 * (hi - envLp);
    fullLp += a110 * (Math.abs(x) - fullLp);

    if (i % DEC === DEC - 1) {
      const idx = (i / DEC) | 0;
      if (idx < m) {
        h1Half[idx] = Math.max(0.0, lpF0_2);
        h1Full[idx] = Math.abs(lpF0_2);
        resHalf[idx] = Math.max(0.0, resLp2);
        hiEnv[idx] = envLp;
        fullEnv[idx] = fullLp;
      }
    }
  }

  const useVirtualResidue = resEnergy > 1e-12 && h1Energy < 0.65 * resEnergy;
  const refHalf = useVirtualResidue ? resHalf : h1Half;

  const W = 160;
  let maxFull = 0.0;
  for (let i = 0; i < m; i++) if (fullEnv[i] > maxFull) maxFull = fullEnv[i];

  const cHalfList = [], cCycleList = [], subShareList = [], roughList = [], hop100List = [], airRatioList = [];
  for (let s = 0; s + W <= m; s += 80) {
    let mf = 0.0, mh = 0.0, m1 = 0.0, m2 = 0.0;
    for (let i = 0; i < W; i++) {
      mf += fullEnv[s + i] / W;
      mh += hiEnv[s + i] / W;
      m1 += refHalf[s + i] / W;
      m2 += h1Full[s + i] / W;
    }
    if (mf < maxFull * 0.15 || m1 < maxFull * 0.008 || mh < 1e-7) continue;
    airRatioList.push(mh / mf);

    const fStart = Math.floor(s / 10);
    const fEnd = Math.min(f0TrackHz.length, Math.ceil((s + W) / 10));
    const locF0s = [];
    for (let f = fStart; f < fEnd; f++) if (f0TrackHz[f] > 80) locF0s.push(f0TrackHz[f]);
    const f0Loc = locF0s.length ? median(locF0s) : medF0;

    let bestHalf = -1.0, bestFull = -1.0;
    for (let lag = -6; lag <= 6; lag++) {
      let n1 = 0.0, n2 = 0.0, da = 0.0, db1 = 0.0, db2 = 0.0;
      for (let i = 6; i < W - 6; i++) {
        const a = hiEnv[s + i] - mh;
        const u1 = refHalf[s + i + lag] - m1;
        const u2 = (useVirtualResidue ? refHalf[s + i + lag] : h1Full[s + i + lag]) - (useVirtualResidue ? m1 : m2);
        n1 += a * u1; n2 += a * u2;
        da += a * a; db1 += u1 * u1; db2 += u2 * u2;
      }
      if (da > 1e-16 && db1 > 1e-16) bestHalf = Math.max(bestHalf, n1 / Math.sqrt(da * db1));
      if (da > 1e-16 && db2 > 1e-16) bestFull = Math.max(bestFull, n2 / Math.sqrt(da * db2));
    }

    let re1 = 0.0, im1 = 0.0, re2 = 0.0, im2 = 0.0;
    const nyqMod = 0.46 * envSr;
    for (let i = 0; i < W; i++) {
      const vh = hiEnv[s + i] - mh;
      const a1 = (-2.0 * Math.PI * f0Loc * i) / envSr;
      re1 += vh * Math.cos(a1); im1 += vh * Math.sin(a1);
      if (2.0 * f0Loc <= nyqMod) {
        re2 += vh * Math.cos(2.0 * a1); im2 += vh * Math.sin(2.0 * a1);
      }
    }
    const amp1 = Math.hypot(re1, im1);
    const amp2 = 2.0 * f0Loc <= nyqMod ? Math.hypot(re2, im2) : 0.0;
    const subShare = amp1 / (amp1 + amp2 + 1e-12);
    subShareList.push(subShare);

    const effHalf = subShare < 0.30 ? bestHalf * (subShare / 0.30) : bestHalf;
    cHalfList.push(effHalf);
    cCycleList.push(Math.max(effHalf, bestFull));

    let pRough = 0.0, p100 = 0.0, pNeigh = 0.0;
    const baseHi = mh * mh * W;
    const baseFull = mf * mf * W;
    for (let k = 2; k <= 28; k++) {
      let reH = 0.0, imH = 0.0, reF = 0.0, imF = 0.0;
      for (let i = 0; i < W; i++) {
        const ang = (-2.0 * Math.PI * k * i) / W;
        const cs = Math.cos(ang), sn = Math.sin(ang);
        const vh = hiEnv[s + i] - mh;
        const vf = fullEnv[s + i] - mf;
        reH += vh * cs; imH += vh * sn;
        reF += vf * cs; imF += vf * sn;
      }
      const ph = (reH * reH + imH * imH) / W;
      const pf = (reF * reF + imF * imF) / W;
      if (k >= 3 && k <= 6) pRough += ph / Math.max(1e-12, baseHi) + pf / Math.max(1e-12, baseFull);
      if (k === 8) p100 = ph;
      else if (k >= 5 && k <= 12 && k !== 8) pNeigh += ph / 7.0;
    }
    roughList.push(pRough);
    hop100List.push(p100 / Math.max(1e-12, pNeigh));
  }

  const airRatio = Number(median(airRatioList).toFixed(4));
  const f0HalfCorr = Number(median(cHalfList).toFixed(3));
  const f0CycleCorr = Number(median(cCycleList).toFixed(3));
  const subharmonic1F0Share = Number((subShareList.length ? median(subShareList) : 0.5).toFixed(3));
  const fastlRoughness = Number(median(roughList).toFixed(4));
  const hop100Spike = f0Near100 ? 0.0 : Number(median(hop100List).toFixed(2));
  const rawFullBandAccRatio = Number(Math.sqrt(rawD2Sq / Math.max(1e-16, rawD1Sq)).toFixed(3));
  const mucosalSub3kAccRatio = Number(Math.sqrt(mucD2Sq / Math.max(1e-16, mucD1Sq)).toFixed(3));

  const doublePulse2F0Flutter = airRatio >= 0.012 && subShareList.length > 0 && subharmonic1F0Share < 0.24;

  const kawaiiSilkFused =
    airRatio >= 0.010 &&
    f0HalfCorr >= 0.45 &&
    !doublePulse2F0Flutter &&
    fastlRoughness < 0.048 &&
    hop100Spike < 3.0 &&
    mucosalSub3kAccRatio <= 0.58;

  return {
    airRatio,
    f0HalfCorr,
    f0CycleCorr,
    subharmonic1F0Share,
    doublePulse2F0Flutter,
    usedVirtualPitchResidue: useVirtualResidue,
    fastlRoughness,
    hop100Spike,
    rawFullBandAccRatio,
    mucosalSub3kAccRatio,
    kawaiiSilkFused,
  };
}

/**
 * Model 7 (Round 6 / H12-v1): STI-like 2.5-10.5 Hz Syllabic Modulation Intelligibility & Prosodic Vitality.
 */
export function computeProsodyAndSyllabicModel(samples48k, f0TrackHz = [], sr = WORK_SR) {
  const hop = Math.round(0.010 * sr);
  const nf = Math.floor(samples48k.length / Math.max(1, hop));
  const env = new Float64Array(nf);
  let maxE = 0.0;
  for (let f = 0; f < nf; f++) {
    let s = 0.0;
    const base = f * hop;
    for (let i = 0; i < hop; i++) {
      const v = samples48k[base + i];
      s += v * v;
    }
    env[f] = Math.pow(s / hop + 1e-12, 0.30);
    if (env[f] > maxE) maxE = env[f];
  }
  let a0 = 0, a1 = nf - 1;
  while (a0 < nf && env[a0] < maxE * 0.12) a0++;
  while (a1 > a0 && env[a1] < maxE * 0.12) a1--;
  const act = env.subarray(a0, a1 + 1);
  const M = act.length;
  let syllabicModDepth = 0.0;
  if (M >= 24) {
    let dc = 0.0;
    for (let i = 0; i < M; i++) dc += act[i] / M;
    let modPow = 0.0;
    for (let freq = 2.5; freq <= 10.5; freq += 0.5) {
      let re = 0.0, im = 0.0;
      for (let i = 0; i < M; i++) {
        const ang = -2.0 * Math.PI * freq * (i / 100.0);
        const w = 0.5 - 0.5 * Math.cos((2.0 * Math.PI * i) / (M - 1));
        const v = (act[i] - dc) * w;
        re += v * Math.cos(ang);
        im += v * Math.sin(ang);
      }
      modPow += (re * re + im * im) / (M * M);
    }
    syllabicModDepth = Math.sqrt(modPow) / Math.max(1e-9, dc);
  }

  const vf0 = Array.from(f0TrackHz).filter((f) => f > 80);
  const medianF0Hz = vf0.length ? Number(median(vf0).toFixed(1)) : 0.0;
  const voicedF0SpanSt =
    vf0.length >= 8
      ? Number((12.0 * Math.log2(quantile(vf0, 0.90) / Math.max(50.0, quantile(vf0, 0.10)))).toFixed(3))
      : 0.0;

  return {
    syllabicModDepth: Number(syllabicModDepth.toFixed(4)),
    voicedF0SpanSt,
    medianF0Hz,
    activeEnvelopeMs: M * 10,
  };
}

/**
 * Model 8 (Round 7 / H15-v1 vs Self-Falsified H15-v0a/b):
 * Ohm's-Law Phase Blindspot Solver — Voiced Unresolved-Harmonic Formant Crest Dispersion (`550..2800 Hz`).
 */
export function computeHarmonicPhaseDispersionModel(samples48k, f0TrackHz = [], sr = WORK_SR) {
  const n = samples48k.length;
  const win = Math.round(0.020 * sr);
  const hop = Math.round(0.005 * sr);
  if (n < win) {
    return {
      voicedFormantCrest: 0.0,
      voicedFormantCrestP75: 0.0,
      erbPerF0At1500Hz: 0.0,
      voicedWindowCount: 0,
      falsified_H15_v0b_pitchBlindLowCrestFlag: false,
    };
  }

  const aHp = 1.0 - Math.exp((-2.0 * Math.PI * 550.0) / sr);
  const aLp = 1.0 - Math.exp((-2.0 * Math.PI * 2800.0) / sr);
  const bp = new Float64Array(n);
  let hp1 = 0.0, hp2 = 0.0, lp1 = 0.0, lp2 = 0.0;
  for (let i = 0; i < n; i++) {
    const x = samples48k[i];
    hp1 += aHp * (x - hp1);
    const u1 = x - hp1;
    hp2 += aHp * (u1 - hp2);
    const u2 = u1 - hp2;
    lp1 += aLp * (u2 - lp1);
    lp2 += aLp * (lp1 - lp2);
    bp[i] = lp2;
  }

  const nFrames = Math.min(f0TrackHz.length, Math.floor((n - win) / hop) + 1);
  const winStats = [];
  let maxVoicedRms = 0.0;
  const vf0 = [];
  for (let f = 0; f < nFrames; f += 2) {
    if (f0TrackHz[f] <= 80.0) continue;
    vf0.push(f0TrackHz[f]);
    const off = f * hop;
    let pk = 0.0, sq = 0.0;
    for (let i = 0; i < win; i++) {
      const av = Math.abs(bp[off + i]);
      if (av > pk) pk = av;
      sq += av * av;
    }
    const rms = Math.sqrt(sq / win);
    if (rms > maxVoicedRms) maxVoicedRms = rms;
    winStats.push({ pk, rms });
  }

  const crests = [];
  for (const w of winStats) {
    if (w.rms >= maxVoicedRms * 0.18 && w.rms > 1e-8) {
      crests.push(w.pk / w.rms);
    }
  }
  const medCrest = crests.length ? Number(median(crests).toFixed(4)) : 0.0;
  const p75Crest = crests.length ? Number(quantile(crests, 0.75).toFixed(4)) : 0.0;
  const medF0 = vf0.length ? median(vf0) : 0.0;
  const erb1500 = 24.7 * (4.37 * 1.5 + 1.0);
  const erbPerF0 = medF0 > 50.0 ? Number((erb1500 / medF0).toFixed(3)) : 0.0;

  return {
    voicedFormantCrest: medCrest,
    voicedFormantCrestP75: p75Crest,
    erbPerF0At1500Hz: erbPerF0,
    voicedWindowCount: crests.length,
    falsified_H15_v0b_pitchBlindLowCrestFlag: crests.length >= 4 && medCrest < 2.60,
  };
}

/**
 * Model 9 (Round 7 / H14-v1 vs Falsified H14-v0):
 * Speaker Identity Quotient — Linear-Tilt-Detrended Core Formant `ERB` Shift vs Pitch-Only Same-Tract Clone.
 */
export function computeSpeakerIdentityQuotient(feA, feB, p75F0ShiftSt = 0.0) {
  const N_BANDS = 24;
  const bandCenterErb = Float64Array.from({ length: N_BANDS }, (_, b) =>
    0.5 * (hzToErbRate(feA.edges[b]) + hzToErbRate(feA.edges[b + 1]))
  );
  const erbPerBand = (bandCenterErb[19] - bandCenterErb[2]) / 17.0;

  const meanVoicedProfile = (fe) => {
    const acc = new Float64Array(N_BANDS);
    let cnt = 0;
    for (let f = 0; f < fe.nFrames; f++) {
      if (fe.f0TrackHz[f] > 80.0 && fe.frameEnergy[f] >= fe.maxEnergy * 0.01) {
        for (let b = 0; b < N_BANDS; b++) acc[b] += fe.rawDb[f][b];
        cnt++;
      }
    }
    if (cnt < 4) {
      for (let f = 0; f < fe.nFrames; f++) {
        if (fe.frameEnergy[f] >= fe.maxEnergy * 0.01) {
          for (let b = 0; b < N_BANDS; b++) acc[b] += fe.rawDb[f][b];
          cnt++;
        }
      }
    }
    if (cnt > 0) for (let b = 0; b < N_BANDS; b++) acc[b] /= cnt;
    return { prof: acc, count: cnt };
  };

  const vA = meanVoicedProfile(feA);
  const vB = meanVoicedProfile(feB);
  if (vA.count < 4 || vB.count < 4) {
    return {
      deltaFormantErb: 0.0,
      estVtlRatio: 1.0,
      detrendedFormantCorr: 1.0,
      spectralTiltDeltaDbPerBand: 0.0,
      identityVerdict: "insufficient_voiced_frames",
      falsified_H14_v0_rawCentroidShiftErb: 0.0,
    };
  }

  const rawCentroidErb = (prof) => {
    let mx = -1e9;
    for (let b = 2; b <= 21; b++) if (prof[b] > mx) mx = prof[b];
    let num = 0.0, den = 1e-12;
    for (let b = 2; b <= 21; b++) {
      const w = Math.pow(10.0, (prof[b] - mx) / 10.0);
      num += bandCenterErb[b] * w;
      den += w;
    }
    return num / den;
  };
  const rawCentroidShiftErb = rawCentroidErb(vB.prof) - rawCentroidErb(vA.prof);

  const B_LO = 2, B_HI = 19;
  const K = B_HI - B_LO + 1;
  const detrend = (prof) => {
    let sx = 0.0, sy = 0.0, sxx = 0.0, sxy = 0.0;
    for (let i = 0; i < K; i++) {
      const y = prof[B_LO + i];
      sx += i; sy += y; sxx += i * i; sxy += i * y;
    }
    const denom = K * sxx - sx * sx;
    const slope = denom > 1e-12 ? (K * sxy - sx * sy) / denom : 0.0;
    const intercept = (sy - slope * sx) / K;
    const res = new Float64Array(K);
    for (let i = 0; i < K; i++) res[i] = prof[B_LO + i] - (intercept + slope * i);
    return { res, slope };
  };

  const dA = detrend(vA.prof);
  const dB = detrend(vB.prof);

  const sampleAt = (arr, pos) => {
    const c = clamp(pos, 0.0, arr.length - 1.0);
    const i0 = Math.min(arr.length - 1, Math.floor(c));
    const i1 = Math.min(arr.length - 1, i0 + 1);
    const fr = c - i0;
    return arr[i0] * (1.0 - fr) + arr[i1] * fr;
  };

  let bestShiftBands = 0.0, bestScore = -2.0, bestRawCorr = -2.0;
  for (let st = -32; st <= 32; st++) {
    const shift = st * 0.10;
    const xs = [], ys = [];
    for (let u = 1.5; u <= K - 2.5; u += 0.25) {
      const uB = u + shift;
      if (uB < 0.25 || uB > K - 1.25) continue;
      xs.push(sampleAt(dA.res, u));
      ys.push(sampleAt(dB.res, uB));
    }
    if (xs.length < 16) continue;
    const r = pearsonCorr(xs, ys);
    const score = r - 0.004 * shift * shift;
    if (score > bestScore) {
      bestScore = score;
      bestRawCorr = r;
      bestShiftBands = shift;
    }
  }

  const deltaFormantErb = Number((bestShiftBands * erbPerBand).toFixed(3));
  const estVtlRatio = Number(Math.pow(2.0, -deltaFormantErb / 7.8).toFixed(4));
  const tiltDelta = Number((dB.slope - dA.slope).toFixed(4));

  let identityVerdict = "same_vocal_tract";
  if (Math.abs(deltaFormantErb) >= 0.60) {
    identityVerdict = "distinct_vocal_tract_speaker";
  } else if (p75F0ShiftSt >= 3.2 && Math.abs(deltaFormantErb) < 0.30) {
    identityVerdict = "pitch_only_same_tract_clone";
  }

  return {
    deltaFormantErb,
    estVtlRatio,
    detrendedFormantCorr: Number(bestRawCorr.toFixed(4)),
    spectralTiltDeltaDbPerBand: tiltDelta,
    identityVerdict,
    falsified_H14_v0_rawCentroidShiftErb: Number(rawCentroidShiftErb.toFixed(3)),
  };
}

/**
 * Model 10 (Round 8 / H19-v1 vs Falsified H19-v0a/b):
 * Stevens (2002) Acoustic Landmark & Anti-"Smooth-Pudding" Consonant-Vowel Intelligibility Model.
 *
 *   - Falsifies `H19-v0a` (raw zero-crossing rate / broadband RMS derivative), which jumps +200% on
 *     stationary high-frequency hiss while completely missing blurred consonant-vowel transitions!
 *   - Falsifies `H19-v0b` (optimizing solely for minimum voiced warble + zero MIMI clicks via heavy temporal
 *     smoothing), which lowers `meanWarble` below `0.48` while melting `15 ms` consonant-vowel spectral-tilt
 *     transitions (`cvSpectralFluxDb`) into unintelligible vowel pudding!
 */
export function computeAcousticLandmarkModel(fe, samples48k = null, sr = WORK_SR) {
  const { nFrames, maskedDb, frameEnergy, maxEnergy } = fe;
  if (nFrames < 10) {
    return {
      cvSpectralFluxDb: 0.0,
      landmarkEventCount: 0,
      landmarkEventRateHz: 0.0,
      falsified_H19_v0a_rawZcrHz: 0.0,
    };
  }

  const activeFloor = maxEnergy * 1e-3;
  const tilt = new Float64Array(nFrames);
  const activeMask = new Uint8Array(nFrames);
  let activeFrames = 0;

  for (let f = 0; f < nFrames; f++) {
    if (frameEnergy[f] >= activeFloor) {
      activeMask[f] = 1;
      activeFrames++;
    }
    let lowDb = 0.0;
    let hiDb = 0.0;
    for (let b = 2; b < 12; b++) lowDb += maskedDb[f][b] / 10.0;
    for (let b = 14; b < 24; b++) hiDb += maskedDb[f][b] / 10.0;
    tilt[f] = hiDb - lowDb;
  }

  const flux = new Float64Array(nFrames);
  const activeFlux = [];
  for (let f = 2; f < nFrames - 2; f++) {
    // 15 ms (3-hop) cross-band spectral-tilt pivot velocity: invariant to uniform gain swells & stationary hiss!
    const df = Math.abs(tilt[f + 2] - tilt[f - 1]);
    flux[f] = df;
    if (activeMask[f] || activeMask[f - 1] || activeMask[f + 1]) {
      activeFlux.push(df);
    }
  }

  const cvSpectralFluxDb = activeFlux.length ? Number(quantile(activeFlux, 0.90).toFixed(4)) : 0.0;

  let landmarkEventCount = 0;
  let lastPeakF = -99;
  for (let f = 3; f < nFrames - 3; f++) {
    if (!(activeMask[f] || activeMask[f + 1])) continue;
    if (
      flux[f] >= 3.2 &&
      flux[f] >= flux[f - 1] &&
      flux[f] > flux[f + 1] &&
      f - lastPeakF >= 7
    ) {
      landmarkEventCount++;
      lastPeakF = f;
    }
  }
  const activeSec = Math.max(0.05, (activeFrames * 5.0) / 1000.0);
  const landmarkEventRateHz = Number((landmarkEventCount / activeSec).toFixed(3));

  let zc = 0;
  if (samples48k && samples48k.length > 2) {
    for (let i = 1; i < samples48k.length; i++) {
      if ((samples48k[i - 1] >= 0 && samples48k[i] < 0) || (samples48k[i - 1] < 0 && samples48k[i] >= 0)) {
        zc++;
      }
    }
  }
  const rawZcrHz = samples48k && samples48k.length > 2 ? Number(((zc * sr) / (2.0 * samples48k.length)).toFixed(1)) : 0.0;

  return {
    cvSpectralFluxDb,
    landmarkEventCount,
    landmarkEventRateHz,
    falsified_H19_v0a_rawZcrHz: rawZcrHz,
  };
}

export function computeFiveModels(fe) {
  const { nFrames, rawDb, maskedDb, frameEnergy, ribCrest, f0TrackHz, rawAutocorrV1F0Hz, maxEnergy } = fe;
  const N_BANDS = 24;
  const activeFloor = maxEnergy * 1e-3;
  const activeFrames = frameEnergy.filter((e) => e >= activeFloor).length;

  // Model 1 (H1-v1): Cochlear Compressive (dB-domain) Masked Effective Dimension D_aud(t)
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

    const matDb = new Array(SPAN), meanDb = new Float64Array(N_BANDS);
    const matLin = new Array(SPAN), meanLin = new Float64Array(N_BANDS);

    for (let t = 0; t < SPAN; t++) {
      const row = maskedDb[s + t];
      let fMean = 0.0;
      for (let b = 0; b < N_BANDS; b++) fMean += row[b] / N_BANDS;
      const vDb = new Float64Array(N_BANDS), vLin = new Float64Array(N_BANDS);
      let linNorm = 0.0;
      for (let b = 0; b < N_BANDS; b++) {
        vDb[b] = row[b] - fMean;
        meanDb[b] += vDb[b] / SPAN;
        const a = Math.pow(10.0, row[b] / 20.0);
        vLin[b] = a; linNorm += a * a;
      }
      const invL = linNorm > 1e-20 ? 1.0 / Math.sqrt(linNorm) : 0.0;
      for (let b = 0; b < N_BANDS; b++) { vLin[b] *= invL; meanLin[b] += vLin[b] / SPAN; }
      matDb[t] = vDb; matLin[t] = vLin;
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

    dLinearV0Vals.push(partRatio(matLin, meanLin));
    dPoints.push({ frame: center, timeMs, d: Number(partRatio(matDb, meanDb).toFixed(4)), independent: indep });
  }

  const validD = dPoints.filter((p) => p.d !== null).map((p) => p.d);
  const medianD = validD.length ? median(validD) : null;
  const medianDLinearV0 = dLinearV0Vals.length ? median(dLinearV0Vals) : null;

  // Model 2 (H2-v2): 5-Band Quick-Turn Relay & Plosive-VOT-Aware Digital Barcode Vacuum Cut Detector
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
  let plosiveStopFpV1 = 0;
  const barcodeSpansMs = [];
  for (let t = 2; t < n10 - 2; t++) {
    const midEnergy = Math.min(frameEnergy[2 * t], frameEnergy[2 * t + 1]);
    const leftActive = t >= 3 && Math.max(frameEnergy[2 * (t - 2)], frameEnergy[2 * (t - 3)]) > maxEnergy * 0.02;
    const rightActive = t + 3 < n10 && Math.max(frameEnergy[2 * (t + 2)], frameEnergy[2 * (t + 3)]) > maxEnergy * 0.02;
    let sharpNotchBands = 0;
    for (let g = 0; g < 5; g++) {
      const leftDrop = (t >= 3 ? Math.max(tracks[g][t - 2], tracks[g][t - 3]) : tracks[g][t - 2]) - tracks[g][t];
      const rightRise = (t + 3 < n10 ? Math.max(tracks[g][t + 2], tracks[g][t + 3]) : tracks[g][t + 2]) - tracks[g][t];
      if (leftDrop > 18.0 && rightRise > 18.0) sharpNotchBands++;
    }
    if (sharpNotchBands === 5 || (midEnergy < maxEnergy * 5e-6 && leftActive && rightActive)) {
      let maxReleaseVotTiltDb = -99.0;
      for (let dt = 1; dt <= 3 && t + dt < n10; dt++) {
        let lowR = 0.0, hiR = 0.0;
        for (let b = 5; b < 10; b++) lowR += 0.5 * (rawDb[2 * (t + dt)][b] + rawDb[2 * (t + dt) + 1][b]) / 5.0;
        for (let b = 19; b < 24; b++) hiR += 0.5 * (rawDb[2 * (t + dt)][b] + rawDb[2 * (t + dt) + 1][b]) / 5.0;
        if (hiR - lowR > maxReleaseVotTiltDb) maxReleaseVotTiltDb = hiR - lowR;
      }
      if (maxReleaseVotTiltDb >= -7.5) {
        plosiveStopFpV1++;
      } else {
        const sMs = t * 10 - 10, eMs = t * 10 + 15;
        const last = barcodeSpansMs[barcodeSpansMs.length - 1];
        if (last && sMs <= last[1]) last[1] = eMs;
        else barcodeSpansMs.push([sMs, eMs]);
      }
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

  // Model 3 (H3-v1b): Periodic-Aperiodic Boundary-Speed Common-Fate Lock
  const coreDb = new Float64Array(nFrames);
  const airDb = new Float64Array(nFrames);
  const voicedAir = [], voicedCore = [];
  for (let f = 0; f < nFrames; f++) {
    let c = 0.0, a = 0.0;
    for (let b = 2; b < 15; b++) c += rawDb[f][b] / 13.0;
    for (let b = 17; b < 24; b++) a += rawDb[f][b] / 7.0;
    coreDb[f] = c; airDb[f] = a;
    if (frameEnergy[f] >= maxEnergy * 1e-3 && f0TrackHz[f] > 80) {
      voicedCore.push(c); voicedAir.push(a);
    }
  }
  const airSample = voicedAir.length >= 8 ? voicedAir : Array.from(airDb);
  const coreSample = voicedCore.length >= 8 ? voicedCore : Array.from(coreDb);
  const airMean = airSample.reduce((s, v) => s + v, 0) / Math.max(1, airSample.length);
  const airStdDb = Math.sqrt(airSample.reduce((s, v) => s + (v - airMean) ** 2, 0) / Math.max(1, airSample.length));
  const airCoreGapDb = median(coreSample) - median(airSample);

  const sm = (arr) => Float64Array.from({ length: arr.length }, (_, i) => {
    let s = 0, c = 0;
    for (let d = -2; d <= 2; d++) if (i + d >= 0 && i + d < arr.length) { s += arr[i + d]; c++; }
    return s / c;
  });
  const sCore = sm(coreDb), sAir = sm(airDb);
  const dCore = Float64Array.from({ length: Math.max(0, nFrames - 4) }, (_, i) => Math.abs(sCore[i + 4] - sCore[i]));
  const dAir = Float64Array.from({ length: Math.max(0, nFrames - 4) }, (_, i) => Math.abs(sAir[i + 4] - sAir[i]));
  const zeroLagEnvCorr = pearsonCorr(sCore, sAir);
  const zeroLagVelCorr = pearsonCorr(dCore, dAir);

  let bestLagFrames = 0, bestLagCorr = zeroLagVelCorr;
  const maxLag = Math.min(18, Math.floor(dCore.length / 4));
  for (let lag = -maxLag; lag <= maxLag; lag++) {
    const cs = [], as = [];
    for (let f = maxLag; f < dCore.length - maxLag; f++) {
      cs.push(dCore[f]);
      as.push(dAir[f + lag]);
    }
    const r = pearsonCorr(cs, as);
    if (r > bestLagCorr + 1e-12) { bestLagCorr = r; bestLagFrames = lag; }
  }
  const bestLagMs = bestLagFrames * 5;
  const lagProminence = bestLagCorr - zeroLagVelCorr;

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

  // Model 4: AR(2) Predictive Surprise & Resolution vs Dirac Glitch / Warble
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
    const inActiveStream = frameEnergy[f - 2] > maxEnergy * 0.025;
    if (inActiveStream && hiJump[f] > 5.6 * medU && iso > 3.4) {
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
      wobAcc += cD2 + eD2; wobCnt++;
    }
  }
  const meanWarble = wobCnt > 0 ? wobAcc / wobCnt : 0.0;

  // Model 5: 2D STRF Mexican-Hat Hermann-Grid Contrast
  const activeDog = [], valleyShimmer = [];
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

  const v1Voiced = rawAutocorrV1F0Hz ? Array.from(rawAutocorrV1F0Hz).filter((f) => f > 80) : [];

  return {
    activeDurationMs: activeFrames * 5,
    dModel: { medianD: medianD !== null ? Number(medianD.toFixed(4)) : null, paperTubeStarved, dPoints },
    turnModel: {
      turnCenters, sync45, relayed, barcodeSpansMs,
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
      falsified_H2_v1_plosiveStopFalsePositives: plosiveStopFpV1,
      falsified_H3_v0_cvNaiveLagWindows: cvNaiveLagFpV0,
      falsified_H8_v1a_rawAutocorrF0MedianHz: v1Voiced.length ? Number(median(v1Voiced).toFixed(1)) : 0.0,
    },
    f0TrackHz,
  };
}

export function inspectSingle(input, opts = {}) {
  const s48 = loadTo48kMono(input, opts);
  const fe = analyzeAuditoryFrontend(s48, WORK_SR);
  const m = computeFiveModels(fe);
  const modModel = computeBasalModulationModel(s48, fe.f0TrackHz, WORK_SR);
  const prosodyModel = computeProsodyAndSyllabicModel(s48, fe.f0TrackHz, WORK_SR);
  const phaseModel = computeHarmonicPhaseDispersionModel(s48, fe.f0TrackHz, WORK_SR);
  const landmarkModel = computeAcousticLandmarkModel(fe, s48, WORK_SR);

  const likelyNoticed = [];
  const streamSegregationRisk = [];
  const insufficientEvidence = [];

  for (const [s, e] of m.turnModel.barcodeSpansMs) {
    likelyNoticed.push({ startMs: s, endMs: e, kind: "barcode_vacuum_cut", detail: "All 5 macro-bands plunged into digital vacuum" });
  }
  for (const [s, e] of m.surpriseModel.glitchSpansMs) {
    likelyNoticed.push({ startMs: s, endMs: e, kind: "unresolved_dirac_glitch", detail: "Mid-stream high-band AR(2) prediction spike" });
  }
  if (m.surpriseModel.meanWarble > 0.72) {
    likelyNoticed.push({ startMs: 0, endMs: fe.nFrames * 5, kind: "periodic_warble_distortion", detail: `Sustained voiced warble=${m.surpriseModel.meanWarble}` });
  }
  if (modModel.fastlRoughness >= 0.065) {
    likelyNoticed.push({
      startMs: 0, endMs: fe.nFrames * 5, kind: "fastl_roughness_gargle_distortion",
      detail: `Zwicker-Fastl 37-75Hz roughness modulation=${modModel.fastlRoughness} (>=0.065 gargle/phlegm zone)`,
    });
  }
  if (modModel.hop100Spike >= 4.5) {
    likelyNoticed.push({
      startMs: 0, endMs: fe.nFrames * 5, kind: "frame_hop_100hz_modulation_spark",
      detail: `100Hz frame-boundary envelope spike=${modModel.hop100Spike}x neighbors`,
    });
  }
  if (m.activeDurationMs >= 450 && prosodyModel.activeEnvelopeMs >= 400 && prosodyModel.syllabicModDepth < 0.070) {
    likelyNoticed.push({
      startMs: 0, endMs: fe.nFrames * 5, kind: "syllabic_modulation_slur_collapse",
      detail: `2.5-10.5Hz syllabic modulation depth=${prosodyModel.syllabicModDepth} (<0.070 consonant-vowel slurring collapse)`,
    });
  }
  if (m.dModel.paperTubeStarved) {
    streamSegregationRisk.push({
      startMs: 0, endMs: fe.nFrames * 5, kind: "paper_tube_aperiodic_starvation",
      detail: `High-band air starved (airCoreGapDb=${m.fateModel.airCoreGapDb} dB, medianD=${m.dModel.medianD})`,
    });
  }
  if (m.fateModel.airStdDb < 1.55 && !m.dModel.paperTubeStarved) {
    streamSegregationRisk.push({
      startMs: 0, endMs: fe.nFrames * 5, kind: "stationary_noise_floor_detachment",
      detail: `High-band air lacks breathing modulation (std=${m.fateModel.airStdDb} dB)`,
    });
  }
  if (Math.abs(m.fateModel.bestLagMs) >= 25 && m.fateModel.lagProminence >= 0.10) {
    streamSegregationRisk.push({
      startMs: 0, endMs: fe.nFrames * 5, kind: "periodic_aperiodic_desync",
      detail: `Global periodic-aperiodic lag=${m.fateModel.bestLagMs} ms`,
    });
  }
  if (modModel.doublePulse2F0Flutter) {
    streamSegregationRisk.push({
      startMs: 0, endMs: fe.nFrames * 5, kind: "double_pulse_2f0_flutter_veil",
      detail: `High-band modulation dominated by 2*F0 double-pulse flutter (1*F0 share=${modModel.subharmonic1F0Share} < 0.24)`,
    });
  } else if (modModel.airRatio >= 0.020 && modModel.f0HalfCorr < 0.30) {
    streamSegregationRisk.push({
      startMs: 0, endMs: fe.nFrames * 5, kind: "aperiodic_glottal_unlock_veil",
      detail: `High-band hiss (airRatio=${modModel.airRatio}) lacks asymmetric H1 glottal open-phase lock (f0HalfCorr=${modModel.f0HalfCorr} < 0.30)`,
    });
  }
  if (m.activeDurationMs < 140 || m.dModel.medianD === null) {
    insufficientEvidence.push({
      startMs: 0, endMs: fe.nFrames * 5, kind: "short_active_support",
      detail: `Active voiced support (${m.activeDurationMs} ms) < 140 ms`,
    });
  }
  if (m.activeDurationMs >= 550 && prosodyModel.medianF0Hz > 80 && prosodyModel.voicedF0SpanSt < 0.75) {
    insufficientEvidence.push({
      startMs: 0, endMs: fe.nFrames * 5, kind: "monotone_prosody_flatline",
      detail: `Multi-mora utterance has near-zero pitch movement (F0 P90-P10=${prosodyModel.voicedF0SpanSt} st < 0.75 st); check for robotic monotone vs deliberate chant`,
    });
  }
  if (likelyNoticed.length === 0 && streamSegregationRisk.length === 0 && modModel.kawaiiSilkFused) {
    insufficientEvidence.push({
      startMs: 0, endMs: fe.nFrames * 5, kind: "kawaii_silk_husky_candidate",
      detail: `Glottal-cycle-locked silk breathiness (airRatio=${modModel.airRatio}, f0HalfCorr=${modModel.f0HalfCorr}, 1F0Share=${modModel.subharmonic1F0Share}); route to human/LIVE ABX`,
    });
  }
  if (likelyNoticed.length === 0 && streamSegregationRisk.length === 0 && m.surpriseModel.resolvedEvents > 0) {
    insufficientEvidence.push({
      startMs: 0, endMs: fe.nFrames * 5, kind: "aesthetic_preference_uncalibrated",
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
      modulationModel: modModel,
      prosodyModel,
      phaseModel,
      landmarkModel,
    },
    diagnostics: {
      ...m.diagnostics,
      falsified_H15_v0b_pitchBlindLowCrestFlag: phaseModel.falsified_H15_v0b_pitchBlindLowCrestFlag,
      falsified_H19_v0a_rawZcrHz: landmarkModel.falsified_H19_v0a_rawZcrHz,
    },
    likely_noticed: likelyNoticed,
    likely_unnoticed: [],
    stream_segregation_risk: streamSegregationRisk,
    insufficient_evidence: insufficientEvidence,
  };
}

function spansOverlap(a, list) {
  return list.some((b) => Math.max(a[0], b[0]) <= Math.min(a[1], b[1]));
}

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
  const modA = computeBasalModulationModel(a, feA.f0TrackHz, WORK_SR);
  const modB = computeBasalModulationModel(b, feB.f0TrackHz, WORK_SR);
  const prosA = computeProsodyAndSyllabicModel(a, feA.f0TrackHz, WORK_SR);
  const prosB = computeProsodyAndSyllabicModel(b, feB.f0TrackHz, WORK_SR);
  const phaseA = computeHarmonicPhaseDispersionModel(a, feA.f0TrackHz, WORK_SR);
  const phaseB = computeHarmonicPhaseDispersionModel(b, feB.f0TrackHz, WORK_SR);
  const landA = computeAcousticLandmarkModel(feA, a, WORK_SR);
  const landB = computeAcousticLandmarkModel(feB, b, WORK_SR);

  const likelyNoticed = [];
  const likelyUnnoticed = [];
  const streamSegregationRisk = [];
  const insufficientEvidence = [];

  for (const sp of mB.turnModel.barcodeSpansMs) {
    if (!spansOverlap(sp, mA.turnModel.barcodeSpansMs)) {
      likelyNoticed.push({ startMs: sp[0], endMs: sp[1], kind: "barcode_vacuum_cut", detail: "Candidate introduced all-band digital vacuum cut" });
    }
  }
  for (const sp of mB.surpriseModel.glitchSpansMs) {
    if (!spansOverlap(sp, mA.surpriseModel.glitchSpansMs)) {
      likelyNoticed.push({ startMs: sp[0], endMs: sp[1], kind: "unresolved_dirac_glitch", detail: "Candidate introduced isolated AR(2) glitch spike" });
    }
  }
  if (mB.surpriseModel.meanWarble > mA.surpriseModel.meanWarble + 0.35 && mB.surpriseModel.meanWarble > 0.72) {
    likelyNoticed.push({
      startMs: 0, endMs: feB.nFrames * 5, kind: "periodic_warble_distortion",
      detail: `Voiced warble jumped ${mA.surpriseModel.meanWarble} -> ${mB.surpriseModel.meanWarble}`,
    });
  }
  if (modB.fastlRoughness >= 0.065 && modB.fastlRoughness > modA.fastlRoughness + 0.03) {
    likelyNoticed.push({
      startMs: 0, endMs: feB.nFrames * 5, kind: "fastl_roughness_gargle_distortion",
      detail: `Candidate introduced 37-75Hz gargle roughness (${modA.fastlRoughness} -> ${modB.fastlRoughness})`,
    });
  }
  if (modB.hop100Spike >= 4.5 && modB.hop100Spike > modA.hop100Spike * 2.5) {
    likelyNoticed.push({
      startMs: 0, endMs: feB.nFrames * 5, kind: "frame_hop_100hz_modulation_spark",
      detail: `Candidate introduced 100Hz frame-boundary modulation spike (${modB.hop100Spike}x)`,
    });
  }
  if (prosB.syllabicModDepth < 0.070 && prosA.syllabicModDepth >= 0.085 && mB.activeDurationMs >= 450) {
    likelyNoticed.push({
      startMs: 0, endMs: feB.nFrames * 5, kind: "syllabic_modulation_slur_collapse",
      detail: `Candidate smeared syllabic consonant-vowel modulation (${prosA.syllabicModDepth} -> ${prosB.syllabicModDepth})`,
    });
  }

  // H19-v1 Anti-"Smooth-Pudding" Veto: catches over-smoothed low-warble TTS candidates that melt CV spectral-tilt landmarks!
  const landmarkRetentionRatio =
    landA.cvSpectralFluxDb > 0.1
      ? Number((landB.cvSpectralFluxDb / landA.cvSpectralFluxDb).toFixed(4))
      : 1.0;
  if (
    mA.activeDurationMs >= 400 &&
    landA.cvSpectralFluxDb >= 4.2 &&
    landmarkRetentionRatio < 0.66 &&
    landB.cvSpectralFluxDb < 5.4
  ) {
    likelyNoticed.push({
      startMs: 0,
      endMs: feB.nFrames * 5,
      kind: "consonant_landmark_pudding_collapse",
      detail: `Over-smoothing melted Stevens CV spectral-tilt landmarks (${landA.cvSpectralFluxDb} -> ${landB.cvSpectralFluxDb} dB/15ms, retention=${landmarkRetentionRatio})`,
    });
  }

  if (mB.dModel.paperTubeStarved && !mA.dModel.paperTubeStarved) {
    streamSegregationRisk.push({
      startMs: 0, endMs: feB.nFrames * 5, kind: "paper_tube_aperiodic_starvation",
      detail: `Candidate lost high-band breath (airCoreGapDb ${mA.fateModel.airCoreGapDb} -> ${mB.fateModel.airCoreGapDb} dB)`,
    });
  }
  if (mB.fateModel.airStdDb < 1.55 && mA.fateModel.airStdDb >= 2.2) {
    streamSegregationRisk.push({
      startMs: 0, endMs: feB.nFrames * 5, kind: "stationary_noise_floor_detachment",
      detail: `Candidate froze high-band air modulation (${mA.fateModel.airStdDb} -> ${mB.fateModel.airStdDb} dB)`,
    });
  }
  if (modB.doublePulse2F0Flutter && !modA.doublePulse2F0Flutter) {
    streamSegregationRisk.push({
      startMs: 0, endMs: feB.nFrames * 5, kind: "double_pulse_2f0_flutter_veil",
      detail: `Candidate introduced 2*F0 double-pulse flutter aliasing (1*F0 share=${modB.subharmonic1F0Share})`,
    });
  } else if (modB.airRatio >= 0.020 && modB.f0HalfCorr < 0.30 && modA.f0HalfCorr >= 0.31) {
    streamSegregationRisk.push({
      startMs: 0, endMs: feB.nFrames * 5, kind: "aperiodic_glottal_unlock_veil",
      detail: `Candidate added high-band hiss without asymmetric H1 glottal lock (f0HalfCorr ${modA.f0HalfCorr} -> ${modB.f0HalfCorr})`,
    });
  }

  const nf = Math.min(feA.nFrames, feB.nFrames);
  const BLOCK = 12;
  let rawGlobalMaeDb = 0.0, maskedGlobalMaeDb = 0.0;
  const bandPowA = new Float64Array(24), bandPowB = new Float64Array(24);
  const soneEnvA = new Float64Array(nf), soneEnvB = new Float64Array(nf);
  for (let f = 0; f < nf; f++) {
    soneEnvA[f] = Math.pow(feA.frameEnergy[f] + 1e-12, 0.30);
    soneEnvB[f] = Math.pow(feB.frameEnergy[f] + 1e-12, 0.30);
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
  const macroEnvTimeCorr = nf >= 12 ? pearsonCorr(soneEnvA, soneEnvB) : 1.0;

  if (nf >= 32 && longTermSpectrumMaeDb < 0.65 && macroEnvTimeCorr < 0.20) {
    likelyNoticed.push({
      startMs: 0, endMs: nf * 5, kind: "temporal_envelope_reversal_or_scramble",
      detail: `Long-term spectrum MAE=${longTermSpectrumMaeDb.toFixed(3)} dB but temporal loudness trajectory is reversed/scrambled (corr=${macroEnvTimeCorr.toFixed(3)})`,
    });
    streamSegregationRisk.push({
      startMs: 0, endMs: nf * 5, kind: "temporal_arrow_inversion",
      detail: `Macro temporal envelope correlation=${macroEnvTimeCorr.toFixed(3)} < 0.20 despite matching long-term spectrum`,
    });
  }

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

  const formantCrestDelta = Number((phaseB.voicedFormantCrest - phaseA.voicedFormantCrest).toFixed(4));
  const formantCrestRatio =
    phaseA.voicedFormantCrest > 0.2 && phaseB.voicedFormantCrest > 0.2
      ? Number(
          Math.max(
            phaseA.voicedFormantCrest / phaseB.voicedFormantCrest,
            phaseB.voicedFormantCrest / phaseA.voicedFormantCrest
          ).toFixed(4)
        )
      : 1.0;
  const hasPhaseDispersionBuzz =
    phaseA.voicedWindowCount >= 4 &&
    phaseB.voicedWindowCount >= 4 &&
    p75F0ShiftSt < 0.80 &&
    longTermSpectrumMaeDb < 0.85 &&
    maskedGlobalMaeDb < 1.20 &&
    Math.abs(formantCrestDelta) >= 0.65 &&
    formantCrestRatio >= 1.32;

  if (hasPhaseDispersionBuzz) {
    likelyNoticed.push({
      startMs: 0,
      endMs: nf * 5,
      kind: "harmonic_phase_dispersion_buzz",
      detail: `0dB-MAE Ohm's-law blindspot caught: voiced formant crest shifted ${phaseA.voicedFormantCrest} -> ${phaseB.voicedFormantCrest} (ratio=${formantCrestRatio}x, maskedMAE=${maskedGlobalMaeDb.toFixed(3)} dB)`,
    });
    streamSegregationRisk.push({
      startMs: 0,
      endMs: nf * 5,
      kind: "schroeder_group_delay_dispersion",
      detail: `Intra-period unresolved-harmonic glottal impulse dispersed into hollow buzz (crest ratio=${formantCrestRatio}x)`,
    });
  }

  let sharedPrefixSamples = 0;
  while (sharedPrefixSamples < n && Math.abs(a[sharedPrefixSamples] - b[sharedPrefixSamples]) < 1e-5) {
    sharedPrefixSamples++;
  }
  const sharedPrefixMs = Number(((sharedPrefixSamples * 1000) / WORK_SR).toFixed(2));

  if (sharedPrefixMs >= 60.0 && sharedPrefixMs < nf * 5 * 0.9) {
    const fSplice = clamp(Math.floor(sharedPrefixMs / 5), 4, nf - 5);
    let stepJumpDb = 0.0;
    for (let k = 0; k < 24; k++) {
      const slopeRef = feA.maskedDb[fSplice + 3][k] - feA.maskedDb[fSplice - 2][k];
      const slopeCand = feB.maskedDb[fSplice + 3][k] - feB.maskedDb[fSplice - 2][k];
      stepJumpDb += Math.abs(slopeCand - slopeRef) / 24.0;
    }
    if (stepJumpDb >= 3.2) {
      likelyNoticed.push({
        startMs: Math.max(0, Math.round(sharedPrefixMs) - 20),
        endMs: Math.round(sharedPrefixMs) + 30,
        kind: "retroactive_splice_discontinuity",
        detail: `Identical ${sharedPrefixMs} ms prefix broken by post-splice trajectory step (${stepJumpDb.toFixed(2)} dB/25ms)`,
      });
    } else {
      insufficientEvidence.push({
        startMs: 0,
        endMs: Math.round(sharedPrefixMs),
        kind: "shared_prefix_retroactive_context",
        detail: `First ${sharedPrefixMs} ms is bit-identical with gentle splice (${stepJumpDb.toFixed(2)} dB); prefix perception depends on later phrase context`,
      });
    }
  }

  const identityQuotient = computeSpeakerIdentityQuotient(feA, feB, p75F0ShiftSt);
  if (Math.abs(identityQuotient.deltaFormantErb) >= 0.60) {
    likelyNoticed.push({
      startMs: 0,
      endMs: nf * 5,
      kind: "vocal_tract_identity_shift",
      detail: `Tilt-detrended F1-F4 formant profile shifted by ${identityQuotient.deltaFormantErb} ERB (est VTL ratio=${identityQuotient.estVtlRatio}x)`,
    });
    insufficientEvidence.push({
      startMs: 0,
      endMs: nf * 5,
      kind: "vocal_tract_identity_context_required",
      detail: "Vocal-tract length shifted into a distinct speaker identity; check whether multi-speaker cast change was intended",
    });
  } else if (identityQuotient.identityVerdict === "pitch_only_same_tract_clone") {
    insufficientEvidence.push({
      startMs: 0,
      endMs: nf * 5,
      kind: "pitch_only_same_tract_clone",
      detail: `Pitch shifted ${p75F0ShiftSt.toFixed(2)} st while vocal-tract formants stayed locked (deltaFormantErb=${identityQuotient.deltaFormantErb} ERB); reads as same speaker changing pitch rather than distinct cast member`,
    });
  }

  const globalPeakE = Math.max(feA.maxEnergy, feB.maxEnergy);
  for (let f0 = 0; f0 + BLOCK <= nf; f0 += BLOCK) {
    const startMs = f0 * 5, endMs = (f0 + BLOCK) * 5;
    let peakBlockE = 0.0;
    for (let f = f0; f < f0 + BLOCK; f++) {
      if (feA.frameEnergy[f] > peakBlockE) peakBlockE = feA.frameEnergy[f];
      if (feB.frameEnergy[f] > peakBlockE) peakBlockE = feB.frameEnergy[f];
    }
    if (peakBlockE < globalPeakE * 1e-6) continue;

    let maxRawDiff = 0.0, meanMaskedDiff = 0.0, maxBandMaskedDiff = 0.0;
    const s0 = f0 * Math.round(0.005 * WORK_SR);
    const s1 = Math.min(n, (f0 + BLOCK) * Math.round(0.005 * WORK_SR));
    const blockWaveCorr = pearsonCorr(a.subarray(s0, s1), b.subarray(s0, s1));

    const quietPairLin = 20.0;
    for (let k = 0; k < 24; k++) {
      let linMaskA = 0.0, linMaskB = 0.0;
      for (let f = f0; f < f0 + BLOCK; f++) {
        const rd = Math.abs(feA.rawDb[f][k] - feB.rawDb[f][k]);
        if (rd > maxRawDiff) maxRawDiff = rd;
        linMaskA += Math.pow(10.0, feA.maskedDb[f][k] / 10.0) / BLOCK;
        linMaskB += Math.pow(10.0, feB.maskedDb[f][k] / 10.0) / BLOCK;
      }
      const bDiff = Math.abs(
        10.0 * Math.log10(linMaskA + quietPairLin) - 10.0 * Math.log10(linMaskB + quietPairLin)
      );
      if (bDiff > maxBandMaskedDiff) maxBandMaskedDiff = bDiff;
      meanMaskedDiff += bDiff / 24.0;
    }

    if (meanMaskedDiff >= 2.10 || maxBandMaskedDiff >= 9.0) {
      likelyNoticed.push({
        startMs, endMs, kind: "unmasked_spectral_shift",
        detail: `60ms-integrated masked delta=${meanMaskedDiff.toFixed(2)} dB (bandPeak=${maxBandMaskedDiff.toFixed(2)} dB, raw max=${maxRawDiff.toFixed(2)} dB)`,
      });
    } else if (meanMaskedDiff >= 1.25 || maxBandMaskedDiff >= 7.2) {
      insufficientEvidence.push({
        startMs, endMs, kind: "near_threshold_masked_shift",
        detail: `Borderline masked delta=${meanMaskedDiff.toFixed(2)} dB (bandPeak=${maxBandMaskedDiff.toFixed(2)} dB)`,
      });
    } else if ((maxRawDiff >= 3.0 || blockWaveCorr < 0.90) && lagDeltaMs <= 10 && !hasPhaseDispersionBuzz) {
      likelyUnnoticed.push({
        startMs, endMs,
        kind: maxRawDiff >= 3.0 ? "masked_nullspace_edit" : "aperiodic_fine_phase_invariance",
        detail: `Raw max delta=${maxRawDiff.toFixed(2)} dB, waveCorr=${blockWaveCorr.toFixed(3)}, masked 60ms delta=${meanMaskedDiff.toFixed(2)} dB`,
      });
    }
  }

  if (lagDeltaMs >= 25) {
    streamSegregationRisk.push({
      startMs: 0, endMs: nf * 5, kind: "common_fate_lag_break",
      detail: `Periodic-aperiodic lag shifted by ${lagDeltaMs} ms (${mA.fateModel.bestLagMs} -> ${mB.fateModel.bestLagMs} ms)`,
    });
    likelyNoticed.push({
      startMs: 0, endMs: nf * 5, kind: "intermittent_residual_contact",
      detail: `Auditory grouping broken despite longTermSpectrumMae=${longTermSpectrumMaeDb.toFixed(2)} dB`,
    });
  }

  if (p75F0ShiftSt >= 1.8 && maskedGlobalMaeDb < 2.10) {
    likelyNoticed.push({
      startMs: 0, endMs: nf * 5, kind: "prosodic_f0_contour_shift",
      detail: `F0 contour shifted (p75=${p75F0ShiftSt.toFixed(2)} st)`,
    });
    insufficientEvidence.push({
      startMs: 0, endMs: nf * 5, kind: "lexical_pitch_accent_context_required",
      detail: "Pitch-accent shift can flip perceived word identity; acoustic envelope alone cannot judge naturalness without text",
    });
  }

  const hardDefectKinds = new Set([
    "barcode_vacuum_cut",
    "unresolved_dirac_glitch",
    "periodic_warble_distortion",
    "fastl_roughness_gargle_distortion",
    "frame_hop_100hz_modulation_spark",
    "syllabic_modulation_slur_collapse",
    "consonant_landmark_pudding_collapse",
    "temporal_envelope_reversal_or_scramble",
    "harmonic_phase_dispersion_buzz",
    "retroactive_splice_discontinuity",
    "intermittent_residual_contact",
  ]);
  const hasHardDefect = likelyNoticed.some((x) => hardDefectKinds.has(x.kind));
  if (!hasHardDefect && streamSegregationRisk.length === 0 && modB.kawaiiSilkFused && modB.airRatio > modA.airRatio * 1.35) {
    insufficientEvidence.push({
      startMs: 0,
      endMs: nf * 5,
      kind: "kawaii_silk_husky_candidate",
      detail: `Candidate increased glottal-locked silk breathiness (airRatio ${modA.airRatio} -> ${modB.airRatio}, f0HalfCorr=${modB.f0HalfCorr}); route to human/LIVE ABX`,
    });
  }

  if (mB.activeDurationMs < 140) {
    insufficientEvidence.push({
      startMs: 0, endMs: nf * 5, kind: "short_utterance_window",
      detail: "Utterance shorter than 140 ms covariance support",
    });
  }

  return {
    mode: "pair",
    summary: {
      waveCorr: Number(waveCorr.toFixed(4)),
      macroEnvTimeCorr: Number(macroEnvTimeCorr.toFixed(4)),
      longTermSpectrumMaeDb: Number(longTermSpectrumMaeDb.toFixed(4)),
      rawGlobalMaeDb: Number(rawGlobalMaeDb.toFixed(4)),
      maskedGlobalMaeDb: Number(maskedGlobalMaeDb.toFixed(4)),
      commonFateLagDeltaMs: lagDeltaMs,
      p75F0ShiftSt: Number(p75F0ShiftSt.toFixed(3)),
      sharedPrefixMs,
      refMedianD: mA.dModel.medianD,
      candMedianD: mB.dModel.medianD,
      refVoicedFormantCrest: phaseA.voicedFormantCrest,
      candVoicedFormantCrest: phaseB.voicedFormantCrest,
      formantCrestDelta,
      formantCrestRatio,
      deltaFormantErb: identityQuotient.deltaFormantErb,
      estVtlRatio: identityQuotient.estVtlRatio,
      detrendedFormantCorr: identityQuotient.detrendedFormantCorr,
      identityVerdict: identityQuotient.identityVerdict,
      falsified_H14_v0_rawCentroidShiftErb: identityQuotient.falsified_H14_v0_rawCentroidShiftErb,
      refCvSpectralFluxDb: landA.cvSpectralFluxDb,
      candCvSpectralFluxDb: landB.cvSpectralFluxDb,
      landmarkRetentionRatio,
      candF0CycleCorr: modB.f0CycleCorr,
      candSubharmonic1F0Share: modB.subharmonic1F0Share,
      candFastlRoughness: modB.fastlRoughness,
      candSyllabicModDepth: prosB.syllabicModDepth,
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
