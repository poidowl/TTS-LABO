/**
 * Blind 48 kHz Acoustic Corpus, 5-Domain Observer & Effective-Dimension / Coupling Math
 * (`dekita_blind_acoustics.mjs`).
 *
 * Non-circular design:
 *   - Ground-truth "できた" 5-regime audio is synthesized from physiological glottal /
 *     subglottal-pressure / vocal-tract-tension / breath-opening / duration-elasticity
 *     envelopes applied directly onto base phone targets — NEVER from AKINA's mind.mjs
 *     drives() or direction.mjs contour().
 *   - Ground-truth labels live in a separate sealed vault. The blind observer accepts
 *     ONLY raw mono Float32Array/Float64Array PCM waveforms (rejects strings/labels).
 *   - Measures Pitch (P), Resonance (R), Timing (T), Breath (B), and AR(1) Information
 *     Innovation (I), plus exact Participation Ratio d_PR, Shannon Effective Rank d_H,
 *     independent-null coupling contraction κ_couple, and the 5×5 RV coefficient matrix.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { generate } from "../../akina/neon/algebra.mjs";
import { encode132 } from "../algebra/desk-engine.mjs";
import sparkless from "../on_air/sparkless.cjs";

export const DEKITA_ACOUSTICS_SCHEMA = "tts-labo.expedition.dekita-blind-acoustics.v1";
export const SR = 48000;
export const WIN = 512;
export const HOP = 480;

export const REGIME_IDS = Object.freeze([
  "report",
  "discovery",
  "question",
  "relief",
  "pride",
]);

export const REGIME_JA = Object.freeze({
  report: "報告",
  discovery: "発見",
  question: "疑問",
  relief: "安堵",
  pride: "自慢",
});

export const DOMAIN_IDS = Object.freeze(["P", "R", "T", "B", "I"]);

const FEATURE_NAMES = Object.freeze([
  // Pitch (P)
  "pSlope",
  "pBow",
  "pLastCurv",
  "pTailVel",
  // Resonance (R)
  "rChestRatio",
  "rCentroid",
  "rTiltDelta",
  "rHighOnset",
  // Timing (T)
  "tLogLastFirst",
  "tClosureRatio",
  "tEnergyCog",
  "tAttackSharp",
  // Breathiness (B)
  "bMean",
  "bTailDelta",
  "bOnset",
  "bSlope",
  // Information / Innovation (I)
  "iTotal",
  "iTimeCog",
  "iEarlyLateRatio",
  "iEffDim",
]);

export const BLIND_FEATURE_NAMES = FEATURE_NAMES;

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ORPHAN_PATH = path.resolve(THIS_DIR, "../quickstart/presets/orphan.voicelaws.json");

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rng) {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function median(arr) {
  if (!arr.length) return 0;
  const s = Array.from(arr).sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : 0.5 * (s[mid - 1] + s[mid]);
}

function mean(arr) {
  if (!arr.length) return 0;
  let s = 0;
  for (let i = 0; i < arr.length; i++) s += arr[i];
  return s / arr.length;
}

/**
 * Load the public orphan voice laws preset (never touches private voice corpora).
 */
export function loadOrphanVoiceModel(presetPath = DEFAULT_ORPHAN_PATH) {
  return JSON.parse(fs.readFileSync(presetPath, "utf8"));
}

/**
 * Build two distinct target voices derived cleanly from the base model for zero-shot transfer:
 *   - mezzo_mc: ~235 Hz shifted voice with station-compatible moraNotes generator
 *   - baritone_warm: ~145 Hz lower voice (exercises FS01 full range vs DM02 215 Hz clamp!)
 */
export function buildSecondaryVoiceModels(baseModel) {
  const cloneWithShift = (stShift, tiltLowDb, tiltHighDb) => {
    const m = structuredClone(baseModel);
    m.P.base = [m.P.base[0] + stShift, m.P.base[1]];
    for (const mode of Object.values(m.P.modes)) {
      mode.knots = mode.knots.map(([st, db]) => [st + stShift, db]);
    }
    for (const target of Object.values(m.A.targets)) {
      for (const row of target) {
        for (let k = 0; k < 129; k++) {
          const frac = k / 128;
          row[k] += tiltLowDb * (1 - frac) + tiltHighDb * frac;
        }
      }
    }
    return m;
  };

  const orphan = structuredClone(baseModel);
  const mezzoMc = cloneWithShift(-5.2, 1.2, -0.8);
  const baritoneWarm = cloneWithShift(-13.5, 3.0, -3.5);

  const defaultUnit = Object.freeze({
    height: 2.2,
    level: 3.0,
    logLength: Math.log(1.22),
    slope: 4.0,
    bow: 1.4,
    phraseMs: 620,
    longMs: 500,
    shortMs: 140,
  });

  return {
    orphan: { id: "orphan", label: "Orphan (public ~320 Hz)", model: orphan, unit: defaultUnit, expectedHz: 325 },
    mezzo_mc: {
      id: "mezzo_mc",
      label: "Mezzo MC (~240 Hz, mora-plan aware)",
      model: mezzoMc,
      unit: { ...defaultUnit, slope: 3.6, bow: 1.2 },
      expectedHz: 240,
    },
    baritone_warm: {
      id: "baritone_warm",
      label: "Baritone Warm (~150 Hz, DM02-bound test)",
      model: baritoneWarm,
      unit: { ...defaultUnit, height: 1.8, slope: 3.2, bow: 1.1 },
      expectedHz: 150,
    },
  };
}

/**
 * Physiological production parameters for the 5 "できた" performances.
 * Deliberately expressed in continuous glottal / articulatory physics — NOT AKINA drives().
 */
const PHYSIO_REGIMES = Object.freeze({
  report: Object.freeze({
    // Stable subglottal pressure, natural declarative declination, closed neutral tail.
    pStartSt: 0.4,
    pMidBumpSt: 0.1,
    pEndSt: -1.8,
    tailScoopSt: -0.2,
    moraDurScale: [1.0, 1.0, 1.05],
    closureScale: 1.0,
    dbStart: 0.0,
    dbEnd: -2.2,
    onsetPopDb: 0.2,
    breathBase: 0.0,
    breathTailAdd: 0.02,
    chestBoostDb: 0.0,
    highBoostDb: 0.0,
    highOnsetBurstDb: 0.0,
  }),
  discovery: Object.freeze({
    // Sharp glottal catch & pop: front-loaded energy/innovation, compact closure, bright onset.
    pStartSt: 2.4,
    pMidBumpSt: 2.6,
    pEndSt: 0.4,
    tailScoopSt: 0.2,
    moraDurScale: [0.84, 0.90, 0.96],
    closureScale: 0.72,
    dbStart: 3.2,
    dbEnd: -1.0,
    onsetPopDb: 3.6,
    breathBase: -0.02,
    breathTailAdd: 0.0,
    chestBoostDb: 0.4,
    highBoostDb: 2.8,
    highOnsetBurstDb: 3.8,
  }),
  question: Object.freeze({
    // Preserves declarative stem, then cricothyroid positive-curvature scoop in final nucleus.
    pStartSt: 0.0,
    pMidBumpSt: -0.3,
    pEndSt: 0.2,
    tailScoopSt: 5.8,
    moraDurScale: [0.96, 0.98, 1.24],
    closureScale: 0.95,
    dbStart: -0.4,
    dbEnd: 1.6,
    onsetPopDb: 0.0,
    breathBase: 0.0,
    breathTailAdd: 0.0,
    chestBoostDb: 0.0,
    highBoostDb: 1.0,
    highOnsetBurstDb: 0.0,
  }),
  relief: Object.freeze({
    // Tension release: elongated final mora, decaying pressure, glottal chink breath tail.
    pStartSt: -0.3,
    pMidBumpSt: -0.2,
    pEndSt: -3.2,
    tailScoopSt: -1.2,
    moraDurScale: [0.92, 1.06, 1.56],
    closureScale: 0.86,
    dbStart: 0.8,
    dbEnd: -7.5,
    onsetPopDb: 0.0,
    breathBase: 0.06,
    breathTailAdd: 0.44,
    chestBoostDb: 0.0,
    highBoostDb: -2.4,
    highOnsetBurstDb: -0.8,
  }),
  pride: Object.freeze({
    // Thoracic anti-gravity support: lower/arched F0 with tight glottal closure, high dB (L > H),
    // enriched 0.35-1.6 kHz chest harmonics, and deliberate consonant hold.
    pStartSt: -1.6,
    pMidBumpSt: 2.5,
    pEndSt: -1.8,
    tailScoopSt: -0.3,
    moraDurScale: [1.14, 1.06, 1.20],
    closureScale: 1.38,
    dbStart: 3.4,
    dbEnd: 2.6,
    onsetPopDb: 0.5,
    breathBase: -0.05,
    breathTailAdd: -0.04,
    chestBoostDb: 5.2,
    highBoostDb: -1.4,
    highOnsetBurstDb: 0.6,
  }),
});

export function getPhysioRegimeSpecs() {
  return PHYSIO_REGIMES;
}

function resampleFrame(frames, a, b, u) {
  const span = b - a;
  const x = clamp(u * span - 0.5, 0, Math.max(0, span - 1));
  const i = Math.floor(x);
  const frac = x - i;
  const p = frames[a + i];
  if (frac === 0 || a + i + 1 >= b) return { hz: p.hz, row: p.row.slice() };
  const q = frames[a + i + 1];
  const row = new Array(141);
  for (let k = 0; k < 141; k++) row[k] = p.row[k] + (q.row[k] - p.row[k]) * frac;
  return { hz: Math.exp(Math.log(p.hz) * (1 - frac) + Math.log(q.hz) * frac), row };
}

function synthesizePhysioUtterance(text, model, regimeId, rng, jitterScale = 1.0) {
  const cfg = PHYSIO_REGIMES[regimeId];
  const j = () => gauss(rng) * jitterScale;
  const pStart = cfg.pStartSt + j() * 0.25;
  const pMid = cfg.pMidBumpSt + j() * 0.22;
  const pEnd = cfg.pEndSt + j() * 0.25;
  const scoop = cfg.tailScoopSt + j() * 0.30;
  const dbStart = cfg.dbStart + j() * 0.35;
  const dbEnd = cfg.dbEnd + j() * 0.35;
  const onsetPop = cfg.onsetPopDb + j() * 0.25;
  const breathBase = cfg.breathBase + j() * 0.015;
  const breathTail = cfg.breathTailAdd + j() * 0.025;
  const chestBoost = cfg.chestBoostDb + j() * 0.35;
  const highBoost = cfg.highBoostDb + j() * 0.30;
  const highOnset = cfg.highOnsetBurstDb + j() * 0.30;
  const closureScale = clamp(cfg.closureScale + j() * 0.04, 0.55, 1.75);

  const base = generate(text, model, { options: "UAP", direction: "pooled" });
  const vowelEvents = base.events.filter((e) => e.group >= 0 && ["a", "i", "u", "e", "o", "N"].includes(e.symbol));
  const numVowels = Math.max(1, vowelEvents.length);

  const warped = [];
  let vIdx = 0;
  for (const e of base.events) {
    if (e.group < 0) {
      for (let i = e.lo; i < e.hi; i++) warped.push(null);
      continue;
    }
    const isVowel = ["a", "i", "u", "e", "o", "N"].includes(e.symbol);
    const isStop = ["k", "t", "p", "d", "b", "g", "cl"].includes(e.symbol);
    const origLen = e.hi - e.lo;
    let scale = 1.0;
    if (isVowel) {
      const uMora = numVowels > 1 ? vIdx / (numVowels - 1) : 1;
      const mScale = uMora < 0.33
        ? cfg.moraDurScale[0]
        : uMora < 0.67
          ? cfg.moraDurScale[1]
          : cfg.moraDurScale[2];
      scale = clamp(mScale + j() * 0.035, 0.65, 1.9);
    } else if (isStop) {
      scale = closureScale;
    }
    const newLen = Math.max(2, Math.round(origLen * scale));
    const isLastVowel = isVowel && vIdx === numVowels - 1;
    const isFirstVowel = isVowel && vIdx === 0;
    for (let i = 0; i < newLen; i++) {
      const u = (i + 0.5) / newLen;
      const f = resampleFrame(base.frames, e.lo, e.hi, u);
      warped.push({
        ...f,
        isVowel,
        isLastVowel,
        isFirstVowel,
        uInPhone: u,
      });
    }
    if (isVowel) vIdx++;
  }

  // Locate active speech span [loAct, hiAct)
  let loAct = 0;
  let hiAct = warped.length;
  while (loAct < hiAct && warped[loAct] === null) loAct++;
  while (hiAct > loAct && warped[hiAct - 1] === null) hiAct--;
  const actLen = Math.max(1, hiAct - loAct);

  const outFrames = warped.map((item, idx) => {
    if (!item) return null;
    const t = clamp((idx - loAct + 0.5) / actLen, 0, 1);
    const row = item.row.slice();

    // Smooth physiological pitch trajectory + localized positive-curvature scoop in final nucleus.
    const linP = pStart + (pEnd - pStart) * t;
    const archP = pMid * 4 * t * (1 - t);
    const scoopP = item.isLastVowel
      ? scoop * Math.pow(clamp((item.uInPhone - 0.12) / 0.88, 0, 1), 2.2)
      : 0;
    // Slight declination smoothing outside vowels; preserve positive Hz within [70, 850].
    const deltaSt = linP + archP + scoopP;
    const hz = clamp(item.hz * 2 ** (deltaSt / 12), 72, 845);

    // Subglottal pressure contour + front-loaded discovery catch-and-pop.
    const linDb = dbStart + (dbEnd - dbStart) * t;
    const popDb = onsetPop * Math.exp(-(((t - 0.16) / 0.14) ** 2));
    row[140] += linDb + popDb;

    // Spectral shaping: chest harmonics (~0.35-1.6 kHz, bins 4..17) vs upper (~2.2-5.5 kHz, bins 23..59).
    const onsetGate = Math.exp(-(((t - 0.15) / 0.22) ** 2));
    for (let k = 0; k < 129; k++) {
      const freq = k * 93.75;
      if (freq >= 280 && freq <= 1700) {
        const w = Math.sin(Math.PI * clamp((freq - 280) / 1420, 0, 1));
        row[k] += chestBoost * w;
      } else if (freq >= 2000 && freq <= 6500) {
        const w = Math.sin(Math.PI * clamp((freq - 2000) / 4500, 0, 1));
        row[k] += (highBoost * (0.35 + 0.65 * t) + highOnset * onsetGate) * w;
      }
    }

    // Glottal chink / breath opening on vowels, increasing toward phrase tail for relief.
    if (item.isVowel) {
      const tailRamp = Math.pow(clamp((t - 0.35) / 0.65, 0, 1), 1.4);
      const bAdd = breathBase + breathTail * tailRamp;
      for (let k = 129; k < 134; k++) {
        // Low bands open gently first; higher bands follow smoothly.
        const bandScale = k === 129 ? 0.65 : k === 130 ? 0.85 : 1.0;
        row[k] = clamp(row[k] + bAdd * bandScale, 0.01, 0.99);
      }
    }

    return { row, hz };
  });

  const fs01 = encode132(outFrames);
  const pcm = sparkless(fs01, { glottalDepth: 0, plosiveGuard: false, residualScale: 1 });
  return pcm;
}

/**
 * Generate the blind 48 kHz "できた" corpus (40 discovery + 20 holdout clips).
 * Each element of blindClips / holdoutClips contains ONLY { clipId, sampleRate, pcm }.
 */
export function buildDekitaBlindCorpus({
  voiceModel = null,
  trainPerRegime = 8,
  holdoutPerRegime = 4,
  seed = 20261229,
  text = "できた",
} = {}) {
  const model = voiceModel ?? loadOrphanVoiceModel();
  const rng = mulberry32(seed);

  const makeSplit = (countPerRegime, prefix) => {
    const items = [];
    let idx = 0;
    for (const regimeId of REGIME_IDS) {
      for (let k = 0; k < countPerRegime; k++) {
        const clipId = `${prefix}_${String(idx++).padStart(3, "0")}`;
        const pcm = synthesizePhysioUtterance(text, model, regimeId, rng, 1.0);
        items.push({ clipId, regimeId, pcm });
      }
    }
    // Fisher-Yates shuffle so clip order carries zero label leakage.
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = items[i];
      items[i] = items[j];
      items[j] = tmp;
    }
    const blind = items.map((it) => Object.freeze({ clipId: it.clipId, sampleRate: SR, pcm: it.pcm }));
    const labels = Object.fromEntries(items.map((it) => [it.clipId, it.regimeId]));
    return { blind, labels };
  };

  const train = makeSplit(trainPerRegime, "tr");
  const holdout = makeSplit(holdoutPerRegime, "ho");

  return {
    schema: DEKITA_ACOUSTICS_SCHEMA,
    sampleRate: SR,
    blindClips: train.blind,
    holdoutBlindClips: holdout.blind,
    groundTruthVault: Object.freeze({
      trainLabels: Object.freeze(train.labels),
      holdoutLabels: Object.freeze(holdout.labels),
      note: "Sealed vault: NEVER passed to observeWaveformBlind, autoencoder, or rule discovery.",
    }),
  };
}

// ---------- Pure-JS Radix-2 FFT (size 512, Hann window) ----------
const HANN = new Float64Array(WIN);
for (let i = 0; i < WIN; i++) HANN[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (WIN - 1)));

function fft512MagSq(buf, offset) {
  const re = new Float64Array(WIN);
  const im = new Float64Array(WIN);
  for (let i = 0; i < WIN; i++) {
    const s = offset + i < buf.length ? buf[offset + i] : 0;
    re[i] = s * HANN[i];
  }
  // Bit-reversal permutation
  for (let i = 1, j = 0; i < WIN; i++) {
    let bit = WIN >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
      const ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }
  for (let len = 2; len <= WIN; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wLenRe = Math.cos(ang);
    const wLenIm = Math.sin(ang);
    for (let i = 0; i < WIN; i += len) {
      let wRe = 1;
      let wIm = 0;
      const half = len >> 1;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextWRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextWRe;
      }
    }
  }
  const bins = (WIN >> 1) + 1;
  const pow = new Float64Array(bins);
  for (let k = 0; k < bins; k++) pow[k] = re[k] * re[k] + im[k] * im[k];
  return pow;
}

// 16 ERB-spaced filters matching concepts/akina/neon/metrics.py frequency range (70..10800 Hz).
const NUM_ERB = 16;
const ERB_CENTRES = (() => {
  const lo = 21.4 * Math.log10(1 + 0.00437 * 70);
  const hi = 21.4 * Math.log10(1 + 0.00437 * 10800);
  return Array.from({ length: NUM_ERB }, (_, i) => {
    const e = lo + ((hi - lo) * i) / (NUM_ERB - 1);
    return (10 ** (e / 21.4) - 1) / 0.00437;
  });
})();
const ERB_BOUNDS = ERB_CENTRES.map((c) => {
  const width = Math.max(SR / WIN, 0.22 * c);
  const lo = Math.max(1, Math.floor(((c - width / 2) * WIN) / SR));
  const hi = Math.min(WIN >> 1, Math.ceil(((c + width / 2) * WIN) / SR));
  return [lo, Math.max(lo, hi)];
});

function estimatePitchYin(buf, offset, sr) {
  const PITCH_WIN = 1024;
  const n = Math.min(PITCH_WIN, buf.length - offset);
  if (n < 320) return { hz: 0, aperiodicity: 1 };
  const minLag = Math.floor(sr / 850);
  const maxLag = Math.min(Math.floor(sr / 75), Math.floor(n * 0.63));
  const cmndf = new Float64Array(maxLag + 1);
  cmndf[0] = 1;
  let running = 0;
  const winW = n - maxLag - 1;
  if (winW < 96) return { hz: 0, aperiodicity: 1 };

  for (let lag = 1; lag <= maxLag; lag++) {
    let sum = 0;
    for (let i = 0; i < winW; i += 2) {
      const d = buf[offset + i] - buf[offset + i + lag];
      sum += d * d;
    }
    running += sum;
    cmndf[lag] = running > 1e-12 ? (sum * lag) / running : 1;
  }

  let bestLag = -1;
  const thresh = 0.24;
  for (let lag = minLag; lag <= maxLag; lag++) {
    if (cmndf[lag] < thresh) {
      while (lag + 1 <= maxLag && cmndf[lag + 1] < cmndf[lag]) lag++;
      bestLag = lag;
      break;
    }
  }
  if (bestLag < 0) {
    let minV = Infinity;
    for (let lag = minLag; lag <= maxLag; lag++) {
      if (cmndf[lag] < minV) {
        minV = cmndf[lag];
        bestLag = lag;
      }
    }
  }
  if (bestLag <= 0 || cmndf[bestLag] > 0.68) {
    return { hz: 0, aperiodicity: clamp(cmndf[bestLag] || 1, 0, 1) };
  }
  // Parabolic interpolation around bestLag
  const s0 = bestLag > 1 ? cmndf[bestLag - 1] : cmndf[bestLag];
  const s1 = cmndf[bestLag];
  const s2 = bestLag < maxLag ? cmndf[bestLag + 1] : cmndf[bestLag];
  const denom = 2 * (s0 - 2 * s1 + s2);
  const shift = Math.abs(denom) > 1e-9 ? clamp((s0 - s2) / denom, -0.5, 0.5) : 0;
  const lagRefined = bestLag + shift;
  return { hz: sr / lagRefined, aperiodicity: clamp(s1, 0, 1) };
}

function harmonicBreathIndex(magSq, hz, sr) {
  if (!(hz >= 70 && hz <= 850)) return 1.0;
  const bins = magSq.length;
  const df = sr / WIN;
  let totalPow = 0;
  let harmPow = 0;
  const maxBin = Math.min(bins - 1, Math.floor(6500 / df));
  const minBin = Math.max(1, Math.floor(600 / df));
  for (let b = minBin; b <= maxBin; b++) {
    const p = magSq[b];
    totalPow += p;
    const hRatio = (b * df) / hz;
    const dist = Math.abs(hRatio - Math.round(hRatio));
    if (dist * hz < df * 1.15) harmPow += p;
  }
  if (totalPow <= 1e-12) return 1.0;
  return clamp(1 - harmPow / totalPow, 0, 1);
}

// ---------- Pure-JS Double-Precision Jacobi Symmetric Eigensolver ----------
export function jacobiEigenSymmetric(matrix, maxIter = 120, tol = 1e-13) {
  const n = matrix.length;
  const A = matrix.map((row) => Float64Array.from(row));
  const V = Array.from({ length: n }, (_, i) => {
    const r = new Float64Array(n);
    r[i] = 1;
    return r;
  });

  for (let iter = 0; iter < maxIter * n * n; iter++) {
    let p = 0;
    let q = 1;
    let maxOff = 0;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const val = Math.abs(A[i][j]);
        if (val > maxOff) {
          maxOff = val;
          p = i;
          q = j;
        }
      }
    }
    if (maxOff <= tol) break;
    const app = A[p][p];
    const aqq = A[q][q];
    const apq = A[p][q];
    const phi = 0.5 * Math.atan2(2 * apq, aqq - app);
    const c = Math.cos(phi);
    const s = Math.sin(phi);
    for (let i = 0; i < n; i++) {
      if (i !== p && i !== q) {
        const aip = A[i][p];
        const aiq = A[i][q];
        A[i][p] = c * aip - s * aiq;
        A[p][i] = A[i][p];
        A[i][q] = s * aip + c * aiq;
        A[q][i] = A[i][q];
      }
    }
    A[p][p] = c * c * app - 2 * s * c * apq + s * s * aqq;
    A[q][q] = s * s * app + 2 * s * c * apq + c * c * aqq;
    A[p][q] = 0;
    A[q][p] = 0;
    for (let i = 0; i < n; i++) {
      const vip = V[i][p];
      const viq = V[i][q];
      V[i][p] = c * vip - s * viq;
      V[i][q] = s * vip + c * viq;
    }
  }

  const pairs = Array.from({ length: n }, (_, i) => ({
    val: Math.max(0, A[i][i]),
    vec: Array.from({ length: n }, (_, r) => V[r][i]),
  })).sort((a, b) => b.val - a.val);

  // Measure max off-diagonal orthogonality residual
  let residual = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      let dot = 0;
      for (let r = 0; r < n; r++) dot += pairs[i].vec[r] * pairs[j].vec[r];
      residual = Math.max(residual, Math.abs(dot));
    }
  }

  return {
    eigenvalues: pairs.map((p) => p.val),
    eigenvectors: pairs.map((p) => p.vec),
    residual,
  };
}

/**
 * Exact Participation Ratio d_PR and Shannon Effective Rank d_H from a symmetric PSD matrix.
 */
export function computeEffectiveDimension(covMatrix) {
  const { eigenvalues, eigenvectors, residual } = jacobiEigenSymmetric(covMatrix);
  const sum = eigenvalues.reduce((a, b) => a + b, 0);
  if (sum <= 1e-18) {
    return { dPR: 0, dH: 0, eigenvalues, weights: eigenvalues.map(() => 0), eigenvectors, residual };
  }
  const weights = eigenvalues.map((v) => v / sum);
  let sumSq = 0;
  let ent = 0;
  for (const w of weights) {
    sumSq += w * w;
    if (w > 1e-15) ent -= w * Math.log(w);
  }
  return {
    dPR: Number((1 / Math.max(1e-18, sumSq)).toFixed(6)),
    dH: Number(Math.exp(ent).toFixed(6)),
    eigenvalues,
    weights,
    eigenvectors,
    residual,
  };
}

function covarianceFromRows(rows) {
  const n = rows.length;
  const d = rows[0].length;
  const mu = new Float64Array(d);
  for (const r of rows) for (let j = 0; j < d; j++) mu[j] += r[j];
  for (let j = 0; j < d; j++) mu[j] /= Math.max(1, n);
  const cov = Array.from({ length: d }, () => new Float64Array(d));
  const denom = Math.max(1, n - 1);
  for (const r of rows) {
    for (let i = 0; i < d; i++) {
      const di = r[i] - mu[i];
      for (let j = i; j < d; j++) cov[i][j] += di * (r[j] - mu[j]);
    }
  }
  for (let i = 0; i < d; i++) {
    for (let j = i; j < d; j++) {
      const v = cov[i][j] / denom;
      cov[i][j] = v;
      cov[j][i] = v;
    }
  }
  return cov.map((row) => Array.from(row));
}

function standardizeColumns(rows) {
  const n = rows.length;
  const d = rows[0].length;
  const mu = new Float64Array(d);
  const sd = new Float64Array(d);
  for (const r of rows) for (let j = 0; j < d; j++) mu[j] += r[j];
  for (let j = 0; j < d; j++) mu[j] /= n;
  for (const r of rows) for (let j = 0; j < d; j++) sd[j] += (r[j] - mu[j]) ** 2;
  for (let j = 0; j < d; j++) sd[j] = Math.sqrt(sd[j] / Math.max(1, n - 1)) || 1;
  return {
    mu: Array.from(mu),
    sd: Array.from(sd),
    z: rows.map((r) => r.map((v, j) => (v - mu[j]) / sd[j])),
  };
}

function linearSlope(xs, ys) {
  const n = xs.length;
  if (n < 2) return 0;
  const mx = mean(xs);
  const my = mean(ys);
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    num += dx * (ys[i] - my);
    den += dx * dx;
  }
  return den > 1e-12 ? num / den : 0;
}

/**
 * STRICT BLIND OBSERVER:
 * Accepts ONLY raw mono PCM samples (Float32Array / Float64Array).
 * Throws TypeError if passed a string, label, or metadata object.
 */
export function observeWaveformBlind(pcm, sampleRate = SR) {
  if (!(pcm instanceof Float32Array || pcm instanceof Float64Array)) {
    throw new TypeError("observeWaveformBlind accepts ONLY Float32Array/Float64Array raw PCM");
  }
  if (sampleRate !== SR) {
    throw new RangeError(`Expected sampleRate ${SR}, got ${sampleRate}`);
  }
  if (pcm.length < WIN * 2) {
    throw new RangeError("PCM buffer too short for blind acoustic observation");
  }

  const numFrames = Math.max(1, Math.floor((pcm.length - WIN) / HOP) + 1);
  const rmsDb = new Float64Array(numFrames);
  const f0Hz = new Float64Array(numFrames);
  const breathRaw = new Float64Array(numFrames);
  const aperRaw = new Float64Array(numFrames);
  const centroidArr = new Float64Array(numFrames);
  const chestArr = new Float64Array(numFrames);
  const highArr = new Float64Array(numFrames);
  const erbFrames = [];

  let peakDb = -120;
  for (let t = 0; t < numFrames; t++) {
    const off = t * HOP;
    let e = 0;
    const end = Math.min(WIN, pcm.length - off);
    for (let i = 0; i < end; i++) e += pcm[off + i] * pcm[off + i];
    const db = 20 * Math.log10(Math.sqrt(e / Math.max(1, end)) + 1e-7);
    rmsDb[t] = db;
    if (db > peakDb) peakDb = db;

    const magSq = fft512MagSq(pcm, off);
    const erb = new Array(NUM_ERB);
    let eSum = 0;
    let wFreq = 0;
    let wPow = 0;
    for (let b = 0; b < NUM_ERB; b++) {
      const [lo, hi] = ERB_BOUNDS[b];
      let p = 0;
      for (let k = lo; k <= hi; k++) p += magSq[k];
      p /= hi - lo + 1;
      const ldb = 10 * Math.log10(p + 1e-12);
      erb[b] = ldb;
      eSum += ldb;
      const linP = p;
      wFreq += ERB_CENTRES[b] * linP;
      wPow += linP;
    }
    const eMean = eSum / NUM_ERB;
    for (let b = 0; b < NUM_ERB; b++) erb[b] -= eMean;
    erbFrames.push(erb);
    centroidArr[t] = wPow > 1e-14 ? wFreq / wPow : 1000;

    // Chest region (~0.35-1.6 kHz, ERB indices 4..8) vs upper (~2.2-5.5 kHz, ERB indices 10..13)
    chestArr[t] = mean(erb.slice(4, 9));
    highArr[t] = mean(erb.slice(10, 14));

    const pitch = estimatePitchYin(pcm, off, sampleRate);
    f0Hz[t] = pitch.hz;
    aperRaw[t] = pitch.aperiodicity;
    breathRaw[t] = pitch.hz > 0
      ? 0.55 * pitch.aperiodicity + 0.45 * harmonicBreathIndex(magSq, pitch.hz, sampleRate)
      : 1.0;
  }

  // Detect active utterance span purely from energy floor relative to peak.
  const activeThresh = peakDb - 36;
  let loAct = 0;
  let hiAct = numFrames - 1;
  while (loAct < hiAct && rmsDb[loAct] < activeThresh) loAct++;
  while (hiAct > loAct && rmsDb[hiAct] < activeThresh) hiAct--;
  const actLen = Math.max(1, hiAct - loAct + 1);

  // Voiced nucleus segmentation (blindly detects vowel pulses and consonant closures).
  const voicedMask = new Uint8Array(numFrames);
  const nucThresh = peakDb - 26;
  for (let t = loAct; t <= hiAct; t++) {
    if (f0Hz[t] >= 70 && f0Hz[t] <= 850 && rmsDb[t] > nucThresh && aperRaw[t] < 0.55) {
      voicedMask[t] = 1;
    }
  }
  const nuclei = [];
  for (let t = loAct; t <= hiAct;) {
    if (!voicedMask[t]) {
      t++;
      continue;
    }
    const start = t;
    while (t <= hiAct && voicedMask[t]) t++;
    if (t - start >= 3) nuclei.push({ lo: start, hi: t, dur: t - start });
  }
  if (nuclei.length === 0) {
    // Fallback if whispered/extreme voice: take energy core
    nuclei.push({ lo: loAct, hi: hiAct + 1, dur: actLen });
  }

  // Closures between detected voiced nuclei
  let closureFrames = 0;
  for (let i = 1; i < nuclei.length; i++) closureFrames += Math.max(0, nuclei[i].lo - nuclei[i - 1].hi);
  const voicedTotalFrames = nuclei.reduce((a, n) => a + n.dur, 0);

  // 1. Pitch (P) — relative semitones from median voiced F0 (speaker-invariant!)
  const voicedTs = [];
  const voicedHzs = [];
  for (let t = loAct; t <= hiAct; t++) {
    if (voicedMask[t] && f0Hz[t] >= 70) {
      voicedTs.push((t - loAct) / Math.max(1, actLen - 1));
      voicedHzs.push(f0Hz[t]);
    }
  }
  const medHz = voicedHzs.length ? median(voicedHzs) : 220;
  const voicedSt = voicedHzs.map((hz) => 12 * Math.log2(hz / medHz));
  const pSlope = linearSlope(voicedTs, voicedSt);
  const earlySt = mean(voicedSt.filter((_, i) => voicedTs[i] <= 0.30));
  const midSt = mean(voicedSt.filter((_, i) => voicedTs[i] >= 0.33 && voicedTs[i] <= 0.67));
  const lateSt = mean(voicedSt.filter((_, i) => voicedTs[i] >= 0.70));
  const pBow = midSt - 0.5 * (earlySt + lateSt);

  // Final detected nucleus local curvature & tail velocity (isolates localized question scoop!)
  const lastNuc = nuclei[nuclei.length - 1];
  const lnSt = [];
  const lnU = [];
  for (let t = lastNuc.lo; t < lastNuc.hi; t++) {
    if (f0Hz[t] >= 70) {
      lnU.push((t - lastNuc.lo) / Math.max(1, lastNuc.dur - 1));
      lnSt.push(12 * Math.log2(f0Hz[t] / medHz));
    }
  }
  let pLastCurv = 0;
  let pTailVel = 0;
  if (lnSt.length >= 4) {
    const kThird = Math.max(1, Math.floor(lnSt.length / 3));
    const a0 = mean(lnSt.slice(0, kThird));
    const am = mean(lnSt.slice(kThird, Math.max(kThird + 1, lnSt.length - kThird)));
    const a1 = mean(lnSt.slice(lnSt.length - kThird));
    pLastCurv = a1 - 2 * am + a0;
    pTailVel = a1 - a0;
  }

  // 2. Resonance (R) — overall-level-invariant spectral balance
  const vChest = [];
  const vHigh = [];
  const vCent = [];
  const vEarlyTilt = [];
  const vLateTilt = [];
  const vHighOnset = [];
  for (let t = loAct; t <= hiAct; t++) {
    if (!voicedMask[t]) continue;
    const u = (t - loAct) / Math.max(1, actLen - 1);
    const tilt = chestArr[t] - highArr[t];
    vChest.push(tilt);
    vHigh.push(highArr[t]);
    vCent.push(Math.log2(Math.max(80, centroidArr[t]) / 1000));
    if (u <= 0.35) vEarlyTilt.push(tilt);
    if (u >= 0.65) vLateTilt.push(tilt);
    if (u <= 0.42) vHighOnset.push(highArr[t]);
  }
  const rChestRatio = mean(vChest);
  const rCentroid = mean(vCent);
  const rTiltDelta = mean(vLateTilt) - mean(vEarlyTilt);
  const rHighOnset = mean(vHighOnset) - mean(vHigh);

  // 3. Timing (T) — duration elasticity, closure hold, energy time-COG, attack sharpness
  const firstNuc = nuclei[0];
  const tLogLastFirst = Math.log(Math.max(1, lastNuc.dur) / Math.max(1, firstNuc.dur));
  const tClosureRatio = closureFrames / Math.max(1, voicedTotalFrames);
  let eMass = 0;
  let eMom = 0;
  let dbSlopePtsT = [];
  let dbSlopePtsY = [];
  let eEarly = 0;
  let eLate = 0;
  for (let t = loAct; t <= hiAct; t++) {
    const u = (t - loAct) / Math.max(1, actLen - 1);
    const linE = Math.max(0, 10 ** ((rmsDb[t] - peakDb) / 10));
    eMass += linE;
    eMom += linE * u;
    if (u < 0.40) eEarly += linE;
    else if (u > 0.55) eLate += linE;
    if (voicedMask[t]) {
      dbSlopePtsT.push(u);
      dbSlopePtsY.push(rmsDb[t]);
    }
  }
  const tEnergyCog = eMass > 1e-12 ? eMom / eMass : 0.5;
  const tAttackSharp = Math.log((eEarly + 1e-6) / (eLate + 1e-6));

  // 4. Breathiness (B) — periodic-vs-residual ratio & tail breathiness shift
  const bTs = [];
  const bVals = [];
  const bEarly = [];
  const bLate = [];
  for (let t = loAct; t <= hiAct; t++) {
    if (!voicedMask[t]) continue;
    const u = (t - loAct) / Math.max(1, actLen - 1);
    bTs.push(u);
    bVals.push(breathRaw[t]);
    if (u <= 0.40) bEarly.push(breathRaw[t]);
    if (u >= 0.65) bLate.push(breathRaw[t]);
  }
  const bMean = mean(bVals);
  const bTailDelta = mean(bLate) - mean(bEarly);
  const bOnset = mean(bEarly);
  const bSlope = linearSlope(bTs, bVals);

  // 5. Information / Innovation Rate (I) — AR(1) 1-step surprise over frame state z(t)
  const traj = [];
  for (let t = loAct; t <= hiAct; t++) {
    traj.push([
      f0Hz[t] >= 70 ? 12 * Math.log2(f0Hz[t] / medHz) / 4 : 0,
      clamp((rmsDb[t] - peakDb) / 15, -3, 0),
      chestArr[t] / 8,
      highArr[t] / 8,
      breathRaw[t] * 2,
      Math.log2(Math.max(80, centroidArr[t]) / 1000),
    ]);
  }
  const innov = [];
  if (traj.length >= 4) {
    const dimZ = traj[0].length;
    const dz = [];
    for (let t = 1; t < traj.length; t++) {
      let sq = 0;
      for (let j = 0; j < dimZ; j++) {
        // AR(1) dampened prediction residual proxy: ||z(t) - 0.85 * z(t-1)||^2
        const diff = traj[t][j] - 0.85 * traj[t - 1][j];
        sq += diff * diff;
      }
      innov.push(sq);
      dz.push(traj[t]);
    }
    const iSum = innov.reduce((a, b) => a + b, 0);
    let iMom = 0;
    let iEarly = 0;
    let iLate = 0;
    for (let k = 0; k < innov.length; k++) {
      const u = k / Math.max(1, innov.length - 1);
      iMom += innov[k] * u;
      if (u <= 0.45) iEarly += innov[k];
      else iLate += innov[k];
    }
    const iEff = computeEffectiveDimension(covarianceFromRows(dz));
    const vec20 = [
      pSlope, pBow, pLastCurv, pTailVel,
      rChestRatio, rCentroid, rTiltDelta, rHighOnset,
      tLogLastFirst, tClosureRatio, tEnergyCog, tAttackSharp,
      bMean, bTailDelta, bOnset, bSlope,
      iSum / innov.length, iSum > 1e-12 ? iMom / iSum : 0.5, Math.log((iEarly + 1e-6) / (iLate + 1e-6)), iEff.dH,
    ];
    return {
      activeMs: actLen * 10,
      medianHz: Number(medHz.toFixed(2)),
      detectedNucleiCount: nuclei.length,
      peakDb: Number(peakDb.toFixed(2)),
      dbSlope: Number(linearSlope(dbSlopePtsT, dbSlopePtsY).toFixed(4)),
      domains: {
        P: { pSlope, pBow, pLastCurv, pTailVel },
        R: { rChestRatio, rCentroid, rTiltDelta, rHighOnset },
        T: { tLogLastFirst, tClosureRatio, tEnergyCog, tAttackSharp },
        B: { bMean, bTailDelta, bOnset, bSlope },
        I: {
          iTotal: iSum / innov.length,
          iTimeCog: iSum > 1e-12 ? iMom / iSum : 0.5,
          iEarlyLateRatio: Math.log((iEarly + 1e-6) / (iLate + 1e-6)),
          iEffDim: iEff.dH,
        },
      },
      withinUtteranceEffDim: iEff,
      vec20,
      featureNames: FEATURE_NAMES,
    };
  }

  throw new Error("Insufficient active trajectory frames for AR(1) innovation analysis");
}

function rvCoefficient(X, Y) {
  // RV(X, Y) = Tr(X X^T Y Y^T) / sqrt(Tr((X X^T)^2) Tr((Y Y^T)^2))
  // Equivalent using cross-covariance S_xy = X^T Y:
  // ||S_xy||_F^2 / sqrt(||S_xx||_F^2 * ||S_yy||_F^2)
  const n = X.length;
  const dx = X[0].length;
  const dy = Y[0].length;
  const frobSq = (A, B, da, db) => {
    let sum = 0;
    for (let i = 0; i < da; i++) {
      for (let j = 0; j < db; j++) {
        let s = 0;
        for (let k = 0; k < n; k++) s += A[k][i] * B[k][j];
        sum += s * s;
      }
    }
    return sum;
  };
  const num = frobSq(X, Y, dx, dy);
  const denX = frobSq(X, X, dx, dx);
  const denY = frobSq(Y, Y, dy, dy);
  if (denX <= 1e-18 || denY <= 1e-18) return 0;
  return num / Math.sqrt(denX * denY);
}

/**
 * Compute per-domain effective dimensions (d_PR, d_H), joint effective dimension,
 * column-shuffled independent-null coupling contraction κ_couple, and 5×5 RV matrix.
 */
export function analyzeDimensionalityAndCoupling(observations, { nullShuffles = 128, seed = 4242 } = {}) {
  const rawRows = observations.map((o) => o.vec20);
  const { z, mu, sd } = standardizeColumns(rawRows);

  const sliceDomain = (mat, dIdx) => mat.map((r) => r.slice(dIdx * 4, dIdx * 4 + 4));
  const domainDims = {};
  const domainMats = {};
  DOMAIN_IDS.forEach((id, idx) => {
    const mat = sliceDomain(z, idx);
    domainMats[id] = mat;
    const eff = computeEffectiveDimension(covarianceFromRows(mat));
    domainDims[id] = { dPR: eff.dPR, dH: eff.dH, residual: eff.residual };
  });

  const jointEff = computeEffectiveDimension(covarianceFromRows(z));

  // Independent-null distribution: independently permute each domain's sample order.
  const rng = mulberry32(seed);
  const n = z.length;
  let nullDhSum = 0;
  let nullDprSum = 0;
  for (let s = 0; s < nullShuffles; s++) {
    const permRows = Array.from({ length: n }, () => new Array(20));
    for (let dIdx = 0; dIdx < 5; dIdx++) {
      const order = Array.from({ length: n }, (_, i) => i);
      for (let i = n - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = order[i]; order[i] = order[j]; order[j] = tmp;
      }
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < 4; c++) permRows[r][dIdx * 4 + c] = z[order[r]][dIdx * 4 + c];
      }
    }
    const eff = computeEffectiveDimension(covarianceFromRows(permRows));
    nullDhSum += eff.dH;
    nullDprSum += eff.dPR;
  }
  const nullDhMean = nullDhSum / nullShuffles;
  const nullDprMean = nullDprSum / nullShuffles;
  const kappaCouple = 1 - jointEff.dH / Math.max(1e-12, nullDhMean);

  // 5×5 RV coupling matrix
  const rvMatrix = {};
  for (const a of DOMAIN_IDS) {
    rvMatrix[a] = {};
    for (const b of DOMAIN_IDS) {
      rvMatrix[a][b] = Number(rvCoefficient(domainMats[a], domainMats[b]).toFixed(4));
    }
  }

  return {
    schema: DEKITA_ACOUSTICS_SCHEMA,
    sampleCount: n,
    featureNames: FEATURE_NAMES,
    standardizer: { mu, sd },
    domainDims,
    sumOfDomainDh: Number(DOMAIN_IDS.reduce((acc, id) => acc + domainDims[id].dH, 0).toFixed(4)),
    jointEffDim: {
      dPR: jointEff.dPR,
      dH: jointEff.dH,
      topEigenvalues: jointEff.eigenvalues.slice(0, 8).map((v) => Number(v.toFixed(4))),
      residual: jointEff.residual,
    },
    nullIndependent: {
      shuffles: nullShuffles,
      dHMean: Number(nullDhMean.toFixed(4)),
      dPRMean: Number(nullDprMean.toFixed(4)),
    },
    kappaCouple: Number(kappaCouple.toFixed(4)),
    rvMatrix,
    standardizedRows: z,
  };
}
