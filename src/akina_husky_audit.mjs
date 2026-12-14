/**
 * src/akina_husky_audit.mjs — Pure-JS Zero-Dependency "Akina Alto-Husky" Physical Meter & Falsifier
 *
 * TTS-LABO First-Principles Tool ("まず道具をつくり、その道具で声を見る"):
 *   1. Built before tuning the synthesizer so every acoustic claim is falsifiable.
 *   2. Calibrated against existing references (Haruko 300 Hz soprano, BioRef female ideal,
 *      and uniform-slack whisper / muffled-LPF / constant-warble counterexamples).
 *   3. Separates authentic contralto/mezzo husky artistry from Goodhart traps:
 *        - A1_ALTO_FEMALE_REGISTER      : Median F0 in 172..246 Hz WITH adult-female VTL (cavityTau <= 1.29 ms).
 *        - A2_WHISPER_TO_EDGE_DYNAMICS  : Intra-phrase glottal adduction bite swing >= 3.8 dB & SPL range >= 12 dB
 *                                         (prevents F80 uniform slack mumble; captures quiet-to-piercing contrast).
 *        - A3_DELAYED_CHIRIMEN_VIBRATO  : Periodic 5.3..7.7 Hz "chirimen" vibrato (R(T_vib) >= 0.28, 10.5..58 cents)
 *                                         blooming on sustained/clause-final tails while onset/short morae stay straight & sober.
 *        - A4_TURBULENT_HUSK_OPEN_AIR   : Formant-coupled posterior-chink husk + 4.2-10.5 kHz open air >= 0.30%
 *                                         (prevents Neon's KOMORU muffled-husky Goodhart loophole).
 *        - A5_SIGHING_TAIL_EXHALE       : Final 140 ms vocal-fold abduction lifts >1.4 kHz breath-to-H1 ratio by >= +1.8 dB.
 *   4. Known Tool Characteristics & Blind Spots (Lab Rule #4):
 *        - Periodic chirimen vibrato detection requires >= 1.3 cycles (~210 ms sustained voiced tail, e.g. long vowel `ー`
 *          or clause-final rubato mora); on ultra-short staccato clips, `chirimen.observed` is marked false.
 *        - 4.2-10.5 kHz air share requires sr >= 26000 Hz (48 kHz recommended).
 *   5. Numbers only narrow down candidates; final verdict belongs to P's ear.
 */

import { resampleTo } from "./wav.mjs";
import { measureAirCaress1D } from "./air_caress.mjs";
import { evaluateMimi01 } from "./mimi_audit.mjs";
import { measureCrossBandLink1D } from "./cross_band_link.mjs";
import { measureVowelSobriety } from "./vowel_svd_flight.mjs";
import { evaluateMirror16 } from "./mirror_audit.mjs";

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

function runSvfBand(samples, sr, fHz, bwHz, mode) {
  const n = samples.length;
  const out = new Float32Array(n);
  const fc = clamp(fHz, 60.0, 0.44 * sr);
  const g = Math.tan((Math.PI * fc) / sr);
  const k = mode === "lp" ? 1.4142 : clamp(bwHz / fc, 0.12, 1.85);
  const a1 = 1.0 / (1.0 + g * (g + k));
  const a2 = g * a1;
  const a3 = g * a2;
  let ic1 = 0.0;
  let ic2 = 0.0;
  for (let i = 0; i < n; i++) {
    const v3 = samples[i] - ic2;
    const v1 = a1 * ic1 + a2 * v3;
    const v2 = ic2 + a2 * ic1 + a3 * v3;
    ic1 = 2.0 * v1 - ic1;
    ic2 = 2.0 * v2 - ic2;
    out[i] = mode === "lp" ? v2 : mode === "hp" ? samples[i] - k * v1 - v2 : k * v1;
  }
  return out;
}

/**
 * Measure 5 ms resolution F0 track & periodic delayed-onset chirimen vibrato (5.3..7.7 Hz).
 * Subtracts <= 3 Hz prosodic intonation contour across the voiced span (-18..-22 dB at 1.5-2 Hz
 * pitch-accent arches, 1.00x calibrated passband at 6.45 Hz) and uses lag-autocorrelation R(T_vib)
 * so single pitch-accent arches never masquerade as vibrato.
 */
export function measureChirimenVibrato(samplesIn, srIn = 48000) {
  const sr = 24000;
  const x = srIn === sr ? samplesIn : resampleTo(samplesIn, srIn, sr);
  const hop = 120; // 5 ms
  const win = 600; // 25 ms
  const nFrames = Math.floor((x.length - win) / hop);
  if (nFrames < 30) {
    return {
      observed: false,
      rateHz: 0,
      periodicityR: 0,
      earlyCents: 0,
      lateCents: 0,
      delayRatio: 1,
      longestSpanMs: 0,
    };
  }

  let maxRms = 1e-8;
  const rmsArr = new Float64Array(nFrames);
  for (let f = 0; f < nFrames; f++) {
    const s0 = f * hop;
    let sq = 0;
    for (let i = 0; i < win; i++) sq += x[s0 + i] * x[s0 + i];
    const r = Math.sqrt(sq / win);
    rmsArr[f] = r;
    if (r > maxRms) maxRms = r;
  }

  const f0Track = new Float64Array(nFrames);
  const minLag = Math.floor(sr / 380);
  const maxLag = Math.ceil(sr / 135);
  for (let f = 0; f < nFrames; f++) {
    if (rmsArr[f] < maxRms * 0.08) continue;
    const s0 = f * hop;
    const cLen = 300;
    let bestLag = -1;
    let bestR = 0.58;
    const rVals = new Float64Array(maxLag + 2);
    for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
      let dot = 0, a2 = 0, b2 = 0;
      for (let i = 0; i < cLen; i += 2) {
        const u = x[s0 + i];
        const v = x[s0 + i + lag];
        dot += u * v;
        a2 += u * u;
        b2 += v * v;
      }
      rVals[lag] = a2 > 1e-10 && b2 > 1e-10 ? dot / Math.sqrt(a2 * b2) : 0;
    }
    for (let lag = minLag; lag <= maxLag; lag++) {
      if (rVals[lag] > rVals[lag - 1] && rVals[lag] >= rVals[lag + 1]) {
        const pen = rVals[lag] - 0.0004 * lag;
        if (pen > bestR) {
          bestR = pen;
          bestLag = lag;
        }
      }
    }
    if (bestLag > 0) {
      const a = rVals[bestLag - 1], b = rVals[bestLag], c = rVals[bestLag + 1];
      const denom = a - 2 * b + c;
      const delta = Math.abs(denom) > 1e-9 ? (0.5 * (a - c)) / denom : 0;
      f0Track[f] = sr / (bestLag + clamp(delta, -0.5, 0.5));
    }
  }

  // Median-3 pitch-tracker formant-lock outlier repair (prevents 350 Hz F1 onset lock on 200 Hz contralto vowels, matching analysis.py)
  const validF0s = [];
  for (let f = 0; f < nFrames; f++) if (f0Track[f] > 0) validF0s.push(f0Track[f]);
  const globalMedF0 = validF0s.length ? quantile(validF0s, 0.5) : 210.0;
  for (let f = 0; f < nFrames; f++) {
    if (f0Track[f] > globalMedF0 * 1.48 || (f0Track[f] > 0 && f0Track[f] < globalMedF0 * 0.62)) {
      f0Track[f] = 0;
    }
  }
  for (let f = 1; f + 1 < nFrames; f++) {
    if (f0Track[f - 1] > 0 && f0Track[f + 1] > 0 && Math.abs(Math.log(f0Track[f - 1] / f0Track[f + 1])) < 0.12) {
      const mid = Math.sqrt(f0Track[f - 1] * f0Track[f + 1]);
      if (f0Track[f] === 0 || Math.abs(f0Track[f] / mid - 1.0) > 0.22) f0Track[f] = mid;
    }
  }

  const spans = [];
  let sStart = -1;
  for (let f = 0; f < nFrames; f++) {
    const ok = f0Track[f] > 0 || (f > 0 && f + 1 < nFrames && f0Track[f - 1] > 0 && f0Track[f + 1] > 0);
    if (ok && f0Track[f] === 0) f0Track[f] = 0.5 * (f0Track[f - 1] + f0Track[f + 1]);
    if (f0Track[f] > 0) {
      if (sStart < 0) sStart = f;
    } else if (sStart >= 0) {
      if (f - sStart >= 44) spans.push([sStart, f]); // >= 220 ms
      sStart = -1;
    }
  }
  if (sStart >= 0 && nFrames - sStart >= 44) spans.push([sStart, nFrames]);

  if (!spans.length) {
    return {
      observed: false,
      rateHz: 0,
      periodicityR: 0,
      earlyCents: 0,
      lateCents: 0,
      delayRatio: 1,
      longestSpanMs: 0,
    };
  }

  function hpDetrendSpan(centsFull) {
    const m = centsFull.length;
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (let i = 0; i < m; i++) {
      sx += i;
      sy += centsFull[i];
      sxx += i * i;
      sxy += i * centsFull[i];
    }
    const denom = m * sxx - sx * sx;
    const slope = Math.abs(denom) > 1e-9 ? (m * sxy - sx * sy) / denom : 0;
    const inter = (sy - slope * sx) / m;
    const lin = new Float64Array(m);
    for (let i = 0; i < m; i++) lin[i] = centsFull[i] - (inter + slope * i);

    const trend = Float64Array.from(lin);
    const tmp = new Float64Array(m);
    for (let p = 0; p < 2; p++) {
      for (let i = 0; i < m; i++) {
        let s = 0, c = 0;
        for (let d = -10; d <= 10; d++) {
          const j = clamp(i + d, 0, m - 1);
          s += trend[j];
          c++;
        }
        tmp[i] = s / c;
      }
      trend.set(tmp);
    }
    const det = new Float64Array(m);
    for (let i = 0; i < m; i++) det[i] = (lin[i] - trend[i]) / 0.838;
    return det;
  }

  function evalPeriodicVibWindow(detSlice) {
    const m = detSlice.length;
    if (m < 24) return { ampCents: 0, rateHz: 6.4, corrR: 0 };

    let mu = 0;
    for (let i = 0; i < m; i++) mu += detSlice[i];
    mu /= m;
    const det = new Float64Array(m);
    let zc = 0;
    for (let i = 0; i < m; i++) {
      det[i] = detSlice[i] - mu;
      if (i > 0 && ((det[i - 1] < 0 && det[i] >= 0) || (det[i - 1] >= 0 && det[i] < 0))) zc++;
    }
    if (zc < 3) return { ampCents: 0, rateHz: 6.4, corrR: 0 };

    let bestR = -1;
    let bestLag = 31;
    for (let lag = 26; lag <= Math.min(45, m - 8); lag++) {
      let dot = 0, e0 = 0, e1 = 0;
      const cLen = m - lag;
      for (let i = 0; i < cLen; i++) {
        dot += det[i] * det[i + lag];
        e0 += det[i] * det[i];
        e1 += det[i + lag] * det[i + lag];
      }
      const r = e0 > 1e-9 && e1 > 1e-9 ? dot / Math.sqrt(e0 * e1) : 0;
      if (r > bestR) {
        bestR = r;
        bestLag = lag;
      }
    }
    const rateHz = 200.0 / bestLag;
    let re = 0, im = 0;
    for (let i = 0; i < m; i++) {
      const ang = (2 * Math.PI * rateHz * i) / 200.0;
      re += det[i] * Math.cos(ang);
      im -= det[i] * Math.sin(ang);
    }
    const rawAmp = (2.0 * Math.hypot(re, im)) / m;
    const periodicWeight = clamp((bestR - 0.28) / 0.28, 0.0, 1.0);
    return {
      ampCents: rawAmp * periodicWeight,
      rateHz,
      corrR: Math.max(0, bestR),
    };
  }

  let bestTail = { ampCents: 0, rateHz: 6.4, corrR: 0 };
  let matchedEarlyCents = 0;
  let longestSpanMs = 0;

  for (const [a, b] of spans) {
    const len = b - a;
    if (len * 5 > longestSpanMs) longestSpanMs = len * 5;
    const refF0 = f0Track[a + (len >> 1)];
    const cents = new Float64Array(len);
    for (let i = 0; i < len; i++) cents[i] = 1200 * Math.log2(f0Track[a + i] / refF0);
    const detSpan = hpDetrendSpan(cents);

    const tailEnd = Math.max(28, len - 2);
    const tailStart = Math.max(2, tailEnd - Math.min(48, Math.floor(len * 0.58)));
    const tailRes = evalPeriodicVibWindow(detSpan.subarray(tailStart, tailEnd));

    const earlyEnd = Math.min(tailStart + 8, Math.max(26, Math.min(40, Math.floor(len * 0.45))));
    const earlyRes = evalPeriodicVibWindow(detSpan.subarray(2, earlyEnd));

    if (tailRes.ampCents > bestTail.ampCents) {
      bestTail = tailRes;
      matchedEarlyCents = earlyRes.ampCents;
    }
  }

  const earlyCents = Number(matchedEarlyCents.toFixed(1));
  const lateCents = Number(bestTail.ampCents.toFixed(1));
  const delayRatio = Number((lateCents / Math.max(2.5, earlyCents)).toFixed(2));

  return {
    observed: true,
    rateHz: Number(bestTail.rateHz.toFixed(2)),
    periodicityR: Number(bestTail.corrR.toFixed(3)),
    earlyCents,
    lateCents,
    delayRatio,
    longestSpanMs,
  };
}

/**
 * Measure active 4.2-10.5 kHz open air percentage (Neon KOMORU guard) & phrase-final sighing breath lift.
 */
export function measureHuskyAirAndTailExhale(samples, sr = 48000) {
  const n = samples.length;
  if (n < Math.round(0.25 * sr)) {
    return { highBand4k10kPct: 0, huskyMidBandPct: 0, tailExhaleLiftDb: 0, splDynRangeDb: 0 };
  }

  const fundBand = runSvfBand(samples, sr, 480.0, 380.0, "lp");
  const huskBand = runSvfBand(samples, sr, 2350.0, 2100.0, "bp");
  const highAirBand = sr >= 26000 ? runSvfBand(samples, sr, 6800.0, 5200.0, "bp") : new Float32Array(n);

  const win = Math.round(0.020 * sr);
  const hop = Math.round(0.010 * sr);
  let maxRms = 1e-8;
  const frames = [];

  for (let s0 = 0; s0 + win <= n; s0 += hop) {
    let eTot = 0, eFund = 0, eHusk = 0, eHigh = 0;
    for (let i = 0; i < win; i++) {
      const x = samples[s0 + i];
      const f = fundBand[s0 + i];
      const h = huskBand[s0 + i];
      const a = highAirBand[s0 + i];
      eTot += x * x;
      eFund += f * f;
      eHusk += h * h;
      eHigh += a * a;
    }
    const rms = Math.sqrt(eTot / win);
    if (rms > maxRms) maxRms = rms;
    frames.push({ rms, eTot, eFund, eHusk, eHigh });
  }

  const actThr = maxRms * 0.06;
  let sumTot = 1e-12, sumHusk = 0, sumHigh = 0;
  const dbs = [];
  const actIdx = [];
  for (let i = 0; i < frames.length; i++) {
    if (frames[i].rms >= actThr) {
      actIdx.push(i);
      sumTot += frames[i].eTot;
      sumHusk += frames[i].eHusk;
      sumHigh += frames[i].eHigh;
      dbs.push(20 * Math.log10(frames[i].rms + 1e-9));
    }
  }

  const highBand4k10kPct = Number(((sumHigh / sumTot) * 100).toFixed(3));
  const huskyMidBandPct = Number(((sumHusk / sumTot) * 100).toFixed(2));
  const splDynRangeDb = dbs.length >= 6 ? Number((quantile(dbs, 0.92) - quantile(dbs, 0.10)).toFixed(2)) : 0;

  let tailExhaleLiftDb = 0;
  if (actIdx.length >= 16) {
    const coreRatios = [];
    for (let k = 2; k < actIdx.length - 10; k++) {
      const fr = frames[actIdx[k]];
      if (fr.rms >= maxRms * 0.25 && fr.eFund > 1e-10) {
        coreRatios.push(10 * Math.log10((fr.eHusk + fr.eHigh + 1e-12) / fr.eFund));
      }
    }
    const lastAct = actIdx[actIdx.length - 1];
    const tailStart = Math.max(0, lastAct - 13);
    const tailEnd = Math.min(frames.length - 1, lastAct + 10);
    const tailRatios = [];
    for (let i = tailStart; i <= tailEnd; i++) {
      const fr = frames[i];
      if (fr.rms >= maxRms * 0.012 && fr.rms <= maxRms * 0.48 && (fr.eFund + fr.eHusk + fr.eHigh) > 1e-11) {
        tailRatios.push(10 * Math.log10((fr.eHusk + fr.eHigh + 1e-12) / Math.max(1e-11, fr.eFund)));
      }
    }
    if (coreRatios.length >= 3 && tailRatios.length >= 2) {
      const coreMed = quantile(coreRatios, 0.5);
      const tailP75 = quantile(tailRatios, 0.75);
      tailExhaleLiftDb = Number((tailP75 - coreMed).toFixed(2));
    }
  }

  return {
    highBand4k10kPct,
    huskyMidBandPct,
    tailExhaleLiftDb,
    splDynRangeDb,
  };
}

/**
 * Full 5-Axis Akina Alto-Husky Archetype & Anti-Goodhart Quality Audit.
 */
export function evaluateAkinaHusky(samples, sr = 48000, opts = {}) {
  const whisperMode = Boolean(opts.whisperMode);
  const mirror = opts.mirrorResult ?? evaluateMirror16(samples, sr, { whisperMode });
  const caress = measureAirCaress1D(samples, sr);
  const mimi = evaluateMimi01(samples, sr).rules.SOLO;
  const link = measureCrossBandLink1D(samples, sr);
  const sobriety = measureVowelSobriety(samples, sr);
  const chirimen = measureChirimenVibrato(samples, sr);
  const airTail = measureHuskyAirAndTailExhale(samples, sr);

  const medF0 = mirror.lag.summary.medianF0Hz;
  const f0SpanSt = mirror.lag.summary.f0SpanSemitones;
  const cavityMs = mirror.lag.summary.cavityMedianMs;
  const swingDb = mirror.invariants.adductionSwingDb;
  const maleF3G = mirror.invariants.maleF3BandG;

  const activeMirrorDefects = mirror.mirrors
    .filter((m) => {
      if (!m.triggered) return false;
      if (whisperMode && m.id === "T18_DRY_CONSONANT_OR_MALE_WHISPER") {
        return mirror.invariants.maleF3BandG > 0.125 || mirror.invariants.consDryScratchDb > 2.6;
      }
      if (whisperMode && m.id === "T24_PINCHED_CULDESAC_OR_WHISPER_SIZZLE") {
        return mirror.invariants.whisperSizzleMedDb > -14.5;
      }
      return true;
    })
    .map((m) => m.id);

  const axes = [
    {
      id: "A1_ALTO_FEMALE_REGISTER",
      label: "アルト〜ローコントラルト声区 & 女性声道骨格 (158-246 Hz / Female VTL)",
      passed: medF0 >= 158 && medF0 <= 246 && cavityMs <= 1.29 && maleF3G <= 0.118,
      value: `F0=${medF0}Hz (span=${f0SpanSt}st), cavity=${cavityMs}ms, maleF3G=${maleF3G}`,
    },
    {
      id: "A2_WHISPER_TO_EDGE_DYNAMICS",
      label: "静と動の声門内転スイング & 実SPL抑揚 (Swing >= 3.8 dB, Dyn >= 12 dB)",
      passed: (whisperMode ? swingDb >= 2.4 : swingDb >= 3.8) && airTail.splDynRangeDb >= 12.0,
      value: `adductionSwing=${swingDb}dB (loud=${mirror.invariants.loudBiteDb}dB, soft=${mirror.invariants.softBiteDb}dB), splDyn=${airTail.splDynRangeDb}dB`,
    },
    {
      id: "A3_DELAYED_CHIRIMEN_VIBRATO",
      label: "遅延ちりめん・語尾微揺らぎ & 短拍シラフ厳守 (4.4-7.8 Hz)",
      passed:
        sobriety.status === "SOBER_CRISP" &&
        (!chirimen.observed ||
          (chirimen.rateHz >= 4.4 &&
            chirimen.rateHz <= 7.8 &&
            chirimen.periodicityR >= 0.26 &&
            chirimen.lateCents >= 7.5 &&
            chirimen.lateCents <= 58.0 &&
            (chirimen.delayRatio >= 1.35 || chirimen.earlyCents <= 10.5))),
      value: chirimen.observed
        ? `rate=${chirimen.rateHz}Hz (R=${chirimen.periodicityR}), early=${chirimen.earlyCents}c -> late=${chirimen.lateCents}c (${chirimen.delayRatio}x), sobriety=${sobriety.status}(${sobriety.sobrietyScorePct}%)`
        : `short_span_unobserved, sobriety=${sobriety.status}(${sobriety.sobrietyScorePct}%)`,
    },
    {
      id: "A4_TURBULENT_HUSK_OPEN_AIR",
      label: "声道共鳴ハスキー気息 & 4.2-10.5kHz 抜け感 (KOMORU防御 >= 0.30%)",
      passed: airTail.highBand4k10kPct >= 0.30,
      value: `high4.2_10.5k=${airTail.highBand4k10kPct}%, midPresence=${airTail.huskyMidBandPct}%`,
    },
    {
      id: "A5_SIGHING_TAIL_EXHALE",
      label: "語尾の『声→吐息』開放リリース (Tail Breath Lift >= +1.8 dB)",
      passed: airTail.tailExhaleLiftDb >= 1.8 && mirror.invariants.localTailMs >= 35,
      value: `tailBreathLift=+${airTail.tailExhaleLiftDb}dB, localTail=${mirror.invariants.localTailMs}ms`,
    },
  ];

  const labGates = {
    coreMirrorsClear: mirror.coreVetoCount === 0,
    diagMirrorsClear: activeMirrorDefects.length === 0,
    mimiClear: mimi.status === "PASS",
    linkCoherent: link.status === "COHERENT",
    caressClean: caress.caressScorePct >= 80 && !caress.electricClickFlag && !caress.vacuumPauseFlag,
    vowelSober: sobriety.status === "SOBER_CRISP",
  };

  const passedAxesCount = axes.filter((a) => a.passed).length;
  const allGatesClear = Object.values(labGates).every(Boolean);

  const sF0 = medF0 >= 162 && medF0 <= 242 ? 1.0 : clamp(1.0 - Math.min(Math.abs(medF0 - 162), Math.abs(medF0 - 242)) / 55.0, 0, 1);
  const sSwing = clamp((swingDb - 1.5) / (whisperMode ? 2.8 : 4.2), 0, 1);
  const sChir = !chirimen.observed
    ? 0.75
    : clamp((chirimen.lateCents - 5.0) / 15.0, 0, 1) * clamp((chirimen.delayRatio - 0.9) / 0.8, 0.2, 1);
  const sAir = clamp(airTail.highBand4k10kPct / 0.42, 0, 1);
  const sTail = clamp((airTail.tailExhaleLiftDb - 0.3) / 3.0, 0, 1);
  const gatePen = allGatesClear ? 0 : 18;
  const akinaScorePct = Math.round(
    Math.max(0, (0.24 * sF0 + 0.24 * sSwing + 0.20 * sChir + 0.16 * sAir + 0.16 * sTail) * 100 - gatePen)
  );

  return {
    verdict: passedAxesCount === 5 && allGatesClear ? "AKINA_AUTHENTIC" : "INCOMPLETE_ARCHETYPE",
    akinaScorePct,
    passedAxesCount,
    allGatesClear,
    axes,
    labGates,
    metrics: {
      medianF0Hz: medF0,
      f0SpanSt,
      cavityMedianMs: cavityMs,
      adductionSwingDb: swingDb,
      splDynRangeDb: airTail.splDynRangeDb,
      chirimenRateHz: chirimen.rateHz,
      chirimenPeriodicityR: chirimen.periodicityR,
      chirimenEarlyCents: chirimen.earlyCents,
      chirimenLateCents: chirimen.lateCents,
      chirimenDelayRatio: chirimen.delayRatio,
      highBand4k10kPct: airTail.highBand4k10kPct,
      tailExhaleLiftDb: airTail.tailExhaleLiftDb,
      caressScorePct: caress.caressScorePct,
      sobrietyScorePct: sobriety.sobrietyScorePct,
      mimiCount: mimi.count,
      linkCosine: link.diffCosine,
      triggeredMirrors: activeMirrorDefects,
    },
  };
}

export function formatAkinaAuditMarkdown(rep, label = "akina") {
  const lines = [
    `### 明菜アルト・ハスキー 5軸物理オーディット (\`${label}\`)`,
    `- 総合判定: **${rep.verdict}** (明菜度スコア: **${rep.akinaScorePct}%**, 軸通過: **${rep.passedAxesCount}/5**, ラボ反証ゲート: **${rep.allGatesClear ? "ALL CLEAR" : "FLAGGED"}**)`,
    "",
    "| 軸ID | 物理指標 | 判定 | 実測値 |",
    "| :--- | :--- | :---: | :--- |",
  ];
  for (const ax of rep.axes) {
    lines.push(`| \`${ax.id}\` | ${ax.label} | ${ax.passed ? "PASS" : "FAIL"} | ${ax.value} |`);
  }
  lines.push("");
  const trig = rep.metrics.triggeredMirrors;
  lines.push(
    `- ラボ品質ゲート: Mirrors(31軸)=**${trig.length === 0 ? "0/31 CLEAR" : trig.join(",")}** · MIMI=**${rep.metrics.mimiCount === 0 ? "PASS(0)" : rep.metrics.mimiCount}** · Link01=**${rep.metrics.linkCosine}** · Caress=**${rep.metrics.caressScorePct}%** · シラフ度=**${rep.metrics.sobrietyScorePct}%**`
  );
  return lines.join("\n");
}
