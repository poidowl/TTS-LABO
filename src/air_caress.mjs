/**
 * src/air_caress.mjs — Zero-FFT 1D "Air-Caress vs Electric-Slap" Physical Meter ("空気を撫でる度")
 *
 * TTS-LABO Carbon Branch First-Principles Tool:
 *   "声をいじる前に、見たいものを測る道具をつくる（依存ゼロ・純JS）"
 *
 * Why speakers & additive oscillators fatigue the ear:
 *   An electrically driven speaker cone (or additive phase-locked oscillator bank) moves by one-way
 *   command without negotiating with air back-pressure or wet tissue inertia, producing sharp 2nd/3rd
 *   derivative needles (d²p/dt², d³p/dt³), cochlear high-band click crests, and -90 dB vacuum pauses.
 *   Biological vocal organs evolved to handle air gently without tearing wet mucosa ("空気を撫でる").
 *
 * Metrics returned (100% 1D time-domain, Zero-FFT, zero external dependencies):
 *   - jerkToVelRatio     : P99.5(|d³p/dt³|) / RMS(dp/dt)  (lower = smoother mucosal turnaround)
 *   - accelToVelRatio    : RMS(d²p/dt²) / RMS(dp/dt)      (lower = rounder waveform curvature)
 *   - cochlearClickCrest : P85 crest factor in 1.8–5.5 kHz 1D difference band (lower = less buzzer click)
 *   - pauseFloorRelDb    : Interior quiet-frame floor relative to P95 speech RMS (~ -48 dB = living breath; < -75 dB = dead digital vacuum)
 *   - caressScorePct     : 0..100 composite diagnostic reference (calibrated on BioRef vs buzzer/step controls)
 *
 * Known Tool Characteristics & Blind Spots (Lab Rule #4):
 *   - Derivative ratios scale with sample rate; input is resampled to a fixed 48 kHz reference clock first.
 *   - Strong close-mic voiceless plosives (/p, t, k/) naturally raise P99.5 jerk slightly; compare on matched text.
 *   - Numbers only narrow down candidates; final verdict belongs to P's ear.
 */

import { resampleTo } from "./wav.mjs";

const REF_SR = 48000;

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function quantile(arr, q) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  const pos = clamp(q, 0, 1) * (s.length - 1);
  const i0 = pos | 0;
  const f = pos - i0;
  return i0 + 1 < s.length ? s[i0] * (1 - f) + s[i0 + 1] * f : s[i0];
}

function isolatedEdge(x, sr, rms) {
  // A step or one-sample impulse concentrates the change in one or two
  // samples. A fricative spreads comparable changes across the flanks.
  const flank = Math.max(4, Math.round(sr * 0.0005));
  const floor = Math.max(1e-3, rms);
  for (let i = 1; i < x.length; i++) {
    const jump = Math.abs(x[i] - x[i - 1]);
    if (jump < floor) continue;
    const start = Math.max(1, i - flank), end = Math.min(x.length - 1, i + flank);
    let energy = 0;
    for (let j = start; j <= end; j++) {
      if (Math.abs(j - i) > 1) energy += (x[j] - x[j - 1]) ** 2;
    }
    if (jump ** 2 > 2 * energy) return true;
  }
  return false;
}

export function measureAirCaress1D(samplesIn, srIn = 48000) {
  const x = srIn === REF_SR ? samplesIn : resampleTo(samplesIn, srIn, REF_SR);
  const n = x.length;
  if (n < 1200) {
    return {
      sampleRateRef: REF_SR,
      jerkToVelRatio: 0,
      accelToVelRatio: 0,
      cochlearClickCrest: 0,
      pauseFloorRelDb: -90,
      vacuumPauseFlag: false,
      electricClickFlag: false,
      caressScorePct: 0,
    };
  }

  // 25 ms block RMS distribution for active speech & interior pause floor
  const win25 = Math.round(0.025 * REF_SR);
  const blockRms = [];
  for (let s = 0; s + win25 <= n; s += win25) {
    let sq = 0;
    for (let i = 0; i < win25; i++) sq += x[s + i] * x[s + i];
    blockRms.push(Math.sqrt(sq / win25));
  }
  const p95Rms = Math.max(1e-7, quantile(blockRms, 0.95));
  const actThr = p95Rms * 0.08;
  let firstAct = 0, lastAct = blockRms.length - 1;
  while (firstAct < blockRms.length && blockRms[firstAct] < actThr) firstAct++;
  while (lastAct > firstAct && blockRms[lastAct] < actThr) lastAct--;

  const interiorQuiet = [];
  for (let b = firstAct + 1; b < lastAct; b++) {
    if (blockRms[b] < actThr * 0.5) interiorQuiet.push(blockRms[b]);
  }
  const quietMed = interiorQuiet.length ? quantile(interiorQuiet, 0.5) : quantile(blockRms, 0.10);
  const pauseFloorRelDb = Number((20 * Math.log10(Math.max(1e-6, quietMed / p95Rms))).toFixed(2));

  // Normalize to active P95 = 1.0 for scale-invariant 1D kinematics
  const scale = 1.0 / p95Rms;
  let d1Sq = 0, d2Sq = 0, activeSamples = 0;
  const jerkSamples = [];

  // 1D Zero-FFT cochlear click band (~1.9..5.5 kHz) via cascaded 1-pole running differences
  const aLo = 1.0 - Math.exp((-2.0 * Math.PI * 1850.0) / REF_SR);
  const aHi = 1.0 - Math.exp((-2.0 * Math.PI * 5600.0) / REF_SR);
  let lpLo1 = 0, lpLo2 = 0, lpHi1 = 0;
  const crestWin = Math.round(0.012 * REF_SR);
  let hbSq = 0, hbPeak = 0, hbCount = 0;
  const crests = [];

  const sStart = Math.max(3, firstAct * win25);
  const sEnd = Math.min(n, (lastAct + 1) * win25);

  for (let i = sStart; i < sEnd; i++) {
    const v0 = x[i] * scale;
    const vm1 = x[i - 1] * scale;
    const vm2 = x[i - 2] * scale;
    const vm3 = x[i - 3] * scale;

    const d1 = v0 - vm1;
    const d2 = v0 - 2.0 * vm1 + vm2;
    const d3 = v0 - 3.0 * vm1 + 3.0 * vm2 - vm3;

    d1Sq += d1 * d1;
    d2Sq += d2 * d2;
    activeSamples++;
    if ((i & 3) === 0) jerkSamples.push(Math.abs(d3));

    lpLo1 += aLo * (v0 - lpLo1);
    lpLo2 += aLo * (lpLo1 - lpLo2);
    const hp = v0 - lpLo2;
    lpHi1 += aHi * (hp - lpHi1);
    const hb = Math.abs(lpHi1);

    hbSq += hb * hb;
    if (hb > hbPeak) hbPeak = hb;
    hbCount++;
    if (hbCount >= crestWin) {
      const r = Math.sqrt(hbSq / hbCount);
      if (r > 0.04) crests.push(hbPeak / r);
      hbSq = 0;
      hbPeak = 0;
      hbCount = 0;
    }
  }

  const d1Rms = Math.sqrt(d1Sq / Math.max(1, activeSamples)) || 1e-9;
  const d2Rms = Math.sqrt(d2Sq / Math.max(1, activeSamples));
  const accelToVelRatio = Number((d2Rms / d1Rms).toFixed(3));
  const jerkP995 = quantile(jerkSamples, 0.995);
  const jerkToVelRatio = Number((jerkP995 / d1Rms).toFixed(3));
  const cochlearClickCrest = Number((crests.length ? quantile(crests, 0.85) : 2.5).toFixed(3));

  const vacuumPauseFlag = interiorQuiet.length > 0 && pauseFloorRelDb < -72.0;
  const electricClickFlag = isolatedEdge(samplesIn, srIn, p95Rms);

  // Retain the historical score for comparison only. It depends on bandwidth.
  const sJerk = clamp(1.0 - Math.max(0, jerkToVelRatio - 1.05) / 2.8, 0, 1);
  const sCurv = clamp(1.0 - Math.max(0, accelToVelRatio - 0.35) / 1.15, 0, 1);
  const sBuzz = clamp(1.0 - Math.max(0, cochlearClickCrest - 2.65) / 1.65, 0, 1);
  const sPause = interiorQuiet.length === 0
    ? 0.85
    : (pauseFloorRelDb >= -62.0 && pauseFloorRelDb <= -32.0 ? 1.0 : clamp(1.0 - Math.abs(pauseFloorRelDb + 47.0) / 38.0, 0, 1));

  const caressScorePct = Math.round((0.34 * sJerk + 0.24 * sCurv + 0.27 * sBuzz + 0.15 * sPause) * 100);

  return {
    sampleRateRef: REF_SR,
    jerkToVelRatio,
    accelToVelRatio,
    cochlearClickCrest,
    pauseFloorRelDb,
    vacuumPauseFlag,
    electricClickFlag,
    caressScorePct,
  };
}
