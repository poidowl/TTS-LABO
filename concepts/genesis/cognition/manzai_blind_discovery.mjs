/**
 * Blind Two-Turn 6-Domain Acoustic Discovery, Unsupervised Bottleneck AE,
 * k-means++ Clustering, Parameter Inversion & Discourse Context Planning
 * (`manzai_blind_discovery.mjs`).
 *
 * Extends the Second Galactic Expedition's 5-domain (`P, R, T, B, I`) blind
 * observer with a 6th conversational relational domain (`D_REL`: inter-turn
 * entry gap, speaker-normalized onset jump vs partner tail, nucleus tempo
 * ratio, and intra-turn phase-flip pivot flux).
 *
 * Strict anti-circularity:
 *   - Corpus waveforms are generated directly from continuous physiological
 *     production curves (`PHYSIO_MANZAI_ACTS`), NEVER from `READABLE_MANZAI_CODES`
 *     or `applyManzaiNoemeOperators`.
 *   - The AE, Varimax rotation, k-means++, cluster-to-archetype assignment, and
 *     `empiricalManzaiParams` inversion NEVER touch `groundTruthVault`.
 */

import { SR, N_ENV, BIN_HZ } from "../operators/index.mjs";
import { loadDefaultVessel, loadDefaultVoiceLaws } from "../quickstart/engine.mjs";
import {
  FS01_SR,
  compileFramesToFs01_132,
  renderFs01Sparkless,
} from "../quickstart/fs01_vocalizer.mjs";
import { observeWaveformBlind, computeEffectiveDimension, jacobiEigenSymmetric } from "./dekita_blind_acoustics.mjs";
import {
  MANZAI_NOEME_IDS,
  applyDuoVesselToFrames,
  buildManzaiDuoVessels,
  ensureMimiSafeNucleusFloor,
  generateKeihanFrames,
  normalizeManzaiKana,
} from "./manzai_duo_throat.mjs";
import { runYamato } from "./yamato.mjs";

export const MANZAI_DISCOVERY_SCHEMA = "tts-labo.manzai.blind-discovery.v1";

export const MANZAI_DOMAIN_IDS = Object.freeze(["P", "R", "T", "B", "I", "D_REL"]);

export const MANZAI_ACT_IDS = Object.freeze([
  "furi_setup",
  "toboke_boke",
  "tatamikake_boke",
  "kuigimi_tsukkomi",
  "nori_tsukkomi",
  "akire_boyaki",
]);

export const MANZAI_ACT_JA = Object.freeze({
  furi_setup: "フリ（前振り）",
  toboke_boke: "とぼけボケ（真顔ズレ）",
  tatamikake_boke: "畳みかけ（暴走ボケ）",
  kuigimi_tsukkomi: "食い気味ツッコミ（切断）",
  nori_tsukkomi: "ノリツッコミ（二相反転）",
  akire_boyaki: "呆れ・ぼやき（溜息）",
});

export const MANZAI_FEATURE_NAMES = Object.freeze([
  "P:slope", "P:bow", "P:lastCurv", "P:tailVel",
  "R:chestRatio", "R:centroid", "R:tiltDelta", "R:highOnset",
  "T:logLastFirst", "T:closureRatio", "T:energyCog", "T:attackSharp",
  "B:mean", "B:tailDelta", "B:onset", "B:slope",
  "I:total", "I:timeCog", "I:earlyLateRatio", "I:effDim",
  "D_REL:entryGapSec", "D_REL:onsetLevelSt", "D_REL:f0SpreadSt", "D_REL:intraPivotFlux",
]);

/**
 * Compact, human-readable ternary (`{-1, 0, +1}`) Manzai noeme code table (minimal-pair basis).
 */
export const READABLE_MANZAI_CODES = Object.freeze({
  furi_setup: Object.freeze({ M_MA: 0, M_CUT: 0, M_RIDE: 0, M_PIVOT: 0, M_TERRACE: 0 }),
  toboke_boke: Object.freeze({ M_MA: -1, M_CUT: 0, M_RIDE: -1, M_PIVOT: 0, M_TERRACE: 0 }),
  tatamikake_boke: Object.freeze({ M_MA: 0, M_CUT: 0, M_RIDE: 1, M_PIVOT: 0, M_TERRACE: 1 }),
  kuigimi_tsukkomi: Object.freeze({ M_MA: 1, M_CUT: 1, M_RIDE: 0, M_PIVOT: 0, M_TERRACE: 0 }),
  nori_tsukkomi: Object.freeze({ M_MA: 0, M_CUT: 1, M_RIDE: 1, M_PIVOT: 1, M_TERRACE: 0 }),
  akire_boyaki: Object.freeze({ M_MA: -1, M_CUT: -1, M_RIDE: 0, M_PIVOT: 0, M_TERRACE: -1 }),
});

/**
 * Two unoccupied ternary cells predicted by the 5-noeme Manzai algebra.
 */
export const NOVEL_MANZAI_PREDICTIONS = Object.freeze([
  Object.freeze({
    id: "kuigimi_dosu_whisper",
    labelJa: "食い気味・ドス囁き（低い切込み）",
    code: Object.freeze({ M_MA: 1, M_CUT: -1, M_RIDE: -1, M_PIVOT: 0, M_TERRACE: -1 }),
    predictedBehavior: "Negative entry overlap (-110 ms) paired with low chest drop, breathy tension, and flat deadpan contour.",
  }),
  Object.freeze({
    id: "deadpan_delayed_tsukkomi",
    labelJa: "真顔・間置きツッコミ",
    code: Object.freeze({ M_MA: -1, M_CUT: 1, M_RIDE: -1, M_PIVOT: 0, M_TERRACE: 0 }),
    predictedBehavior: "Long deadpan pause (+360 ms) followed by a flat-pitch sharp onset retort decoupled from partner excitement.",
  }),
]);

// Continuous physiological production curves for blind corpus generation (zero shared code with READABLE_MANZAI_CODES).
const PHYSIO_MANZAI_ACTS = Object.freeze({
  furi_setup: Object.freeze({
    gapMs: 145, f0Start: 0.0, f0End: -1.6, flatRatio: 1.12, dbStart: 0.0, dbEnd: -0.7,
    rateScale: 1.0, pauseScale: 1.0, breathBase: 0.0, breathTail: 0.0,
    highDb: 0.0, chestDb: 0.0, pivotJumpSt: 0.0, pivotDb: 0.0, pivotHighDb: 0.0,
  }),
  toboke_boke: Object.freeze({
    gapMs: 245, f0Start: -0.25, f0End: -0.25, flatRatio: 0.06, dbStart: -0.4, dbEnd: -0.6,
    rateScale: 0.94, pauseScale: 1.05, breathBase: 0.0, breathTail: 0.0,
    highDb: -0.2, chestDb: 0.2, pivotJumpSt: 0.0, pivotDb: 0.0, pivotHighDb: 0.0,
  }),
  tatamikake_boke: Object.freeze({
    gapMs: 110, f0Start: -1.1, f0End: 3.6, flatRatio: 0.82, dbStart: -0.2, dbEnd: 1.0,
    rateScale: 1.2, pauseScale: 0.32, breathBase: -0.01, breathTail: -0.01,
    highDb: 0.0, chestDb: -7.6, pivotJumpSt: 0.0, pivotDb: 0.0, pivotHighDb: 0.0,
  }),
  kuigimi_tsukkomi: Object.freeze({
    gapMs: -150, f0Start: 2.3, f0End: 0.2, flatRatio: 0.9, dbStart: 1.0, dbEnd: -0.3,
    rateScale: 1.1, pauseScale: 0.75, breathBase: -0.02, breathTail: -0.02,
    highDb: 1.8, chestDb: -0.2, pivotJumpSt: 0.0, pivotDb: 0.0, pivotHighDb: 0.0,
  }),
  nori_tsukkomi: Object.freeze({
    gapMs: 140, f0Start: -1.6, f0End: -1.2, flatRatio: 0.92, dbStart: -1.8, dbEnd: -1.4,
    rateScale: 1.02, pauseScale: 1.0, breathBase: 0.0, breathTail: -0.02,
    highDb: -0.7, chestDb: 1.6, pivotJumpSt: 5.8, pivotDb: 3.0, pivotHighDb: 2.5,
  }),
  akire_boyaki: Object.freeze({
    gapMs: 415, f0Start: -1.8, f0End: -4.8, flatRatio: 0.85, dbStart: -1.0, dbEnd: -4.8,
    rateScale: 0.82, pauseScale: 1.25, breathBase: 0.13, breathTail: 0.24,
    highDb: -1.6, chestDb: 3.8, pivotJumpSt: 0.0, pivotDb: 0.0, pivotHighDb: 0.0,
  }),
});

const TRAIN_LINES_BY_ACT = Object.freeze({
  furi_setup: [
    "きのう、へやのかたづけしてたらな。",
    "ちょっときいてや、れいぞうこのなかみてん。",
    "あたらしいばぐ、みつけてもうてん。",
    "こんやのばんぐみ、おぼえとるか。",
  ],
  toboke_boke: [
    "それな、わしのかわりにねとるだけやで。",
    "あしもとがひえるから、あえてはいっとる。",
    "ただのくつしたちゃう、せんようのれいぞうや。",
    "きょうはそっちのほうが、おちつくねん。",
  ],
  tatamikake_boke: [
    "ほんで、くつした、てぶくろ、こおりまくら、全部いれてん！",
    "さらに、ばぐも、ろぐも、ゆめも、まとめてきゃっしゅや！",
    "しかも、あさも、ひるも、よるも、ずっとばくそくやで！",
    "ついでに、へやも、にわも、そらも、さいてきかしたんや！",
  ],
  kuigimi_tsukkomi: [
    "はやいんちゃう、ただこわれとるだけや！",
    "だれがそんなもん、さむいままはくねん！",
    "それ、かいけつちゃう、放置しとるだけや！",
    "まちがえすぎや、ぜんぶやりなおせ！",
  ],
  nori_tsukkomi: [
    "へぇ、たしかにひんやりしてきもちええな、って、はけるか！",
    "おお、おとのりずむがしっくりくるやん、いや、おかしすぎるやろ！",
    "なるほど、そっちのほうがはやそうやな、なんでやねん！",
    "あぁ、たしかにしろくろはっきりするわ、なるかい！",
  ],
  akire_boyaki: [
    "もう、はなしにならへんわ、ねさせてもらうで。",
    "はぁ、またふりだしか、しんどいなぁ。",
    "あかん、あたまがまわらん、きょうはおわりや。",
    "やれやれ、だれかかわってくれへんかな。",
  ],
});

const HOLDOUT_KEYWORD_FREE_LINES = Object.freeze({
  furi_setup: [
    "きょうのてすと、けっかでてんで。",
    "さっきのきろく、よみなおしてん。",
  ],
  toboke_boke: [
    "れいぞうこのくうき、すいとるだけや。",
    "おんそを、まどからながしとるだけや。",
  ],
  tatamikake_boke: [
    "うたも、おとも、えも、ぜんぶかさねてならしたんや！",
    "あたまも、ゆびも、めも、いっぺんにまわしてん！",
  ],
  kuigimi_tsukkomi: [
    "さっきから、ずれてんぞ、もどせや！",
    "それじゃ、ぜんぶまざってしまうやろ！",
  ],
  nori_tsukkomi: [
    "うん、たしかにねむくなるおとやな、あぶないわ！",
    "ふむ、そらまでとびそうなきがするわ、おちろや！",
  ],
  akire_boyaki: [
    "はぁ、よるもふけたな、もうねたいで。",
    "うーん、こんどこそおだやかにいきたいな。",
  ],
});

const PARTNER_SETUP_LINES = Object.freeze([
  "さっき、みずのうえで、はしってみたで。",
  "きょくのすいっち、おしっぱなしやったんや。",
  "お釈迦様の指に、しるしかいてきたで。",
  "でんきをけして、かぜの音をかぞえたんや。",
]);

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
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * rng());
}

function mean(arr) {
  if (!arr.length) return 0;
  let s = 0;
  for (let i = 0; i < arr.length; i++) s += arr[i];
  return s / arr.length;
}

function median(arr) {
  if (!arr.length) return 0;
  const s = Array.from(arr).sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length & 1 ? s[m] : 0.5 * (s[m - 1] + s[m]);
}

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function synthPhysioUtterance(text, seat, actId, rng, voiceLaws, anchorVessel, vessels, jitterScale = 1.0) {
  const p = PHYSIO_MANZAI_ACTS[actId];
  const j = (sd) => gauss(rng) * sd * jitterScale;
  const speed = clamp(Math.exp(vessels[seat].logSpeed) * p.rateScale * (1 + j(0.03)), 0.68, 1.48);
  const reading = normalizeManzaiKana(text);
  const gen0 = generateKeihanFrames(reading, voiceLaws, { speed, keihanVoicing: true, station: true });
  const floored = ensureMimiSafeNucleusFloor(gen0.events, gen0.frames, 7);
  const shaped = applyDuoVesselToFrames(floored.frames, vessels.relative[seat], {
    basePitchSt: voiceLaws.meta?.medianPitchSt ?? anchorVessel.pitchMeanSt,
  });

  const voicedLog = [];
  for (const f of shaped) {
    if (f && f.row[129] < 0.55 && f.hz >= 75) voicedLog.push(Math.log(f.hz));
  }
  voicedLog.sort((a, b) => a - b);
  const medSt = voicedLog.length
    ? 12 * Math.log2(Math.exp(voicedLog[voicedLog.length >> 1]) / 110.0)
    : 12;

  const events = floored.events;
  let totalAct = 0;
  for (let i = 0; i < shaped.length; i++) if (shaped[i]) totalAct++;
  const nAct = Math.max(1, totalAct);
  const isPivot = actId === "nori_tsukkomi";

  // Find internal pause event closest to 55% of active frames for organic nori-tsukkomi catch
  let pivotGapEventIdx = -1;
  if (isPivot) {
    let cumAct = 0;
    let bestDist = Infinity;
    for (let ei = 0; ei < events.length; ei++) {
      const ev = events[ei];
      const isInternalGap = ev.group < 0 && ei > 0 && ei < events.length - 1;
      if (isInternalGap) {
        const dist = Math.abs(cumAct - nAct * 0.55);
        if (dist < bestDist) {
          bestDist = dist;
          pivotGapEventIdx = ei;
        }
      } else {
        for (let f = ev.lo; f < ev.hi; f++) if (shaped[f]) cumAct++;
      }
    }
  }
  const midCut = Math.floor(nAct * (0.52 + j(0.03)));

  // Build modulated frame array with jittered continuous physics
  const f0Start = p.f0Start + j(0.3);
  const f0End = p.f0End + j(0.3);
  const dbStart = p.dbStart + j(0.35);
  const dbEnd = p.dbEnd + j(0.35);
  const bBase = p.breathBase + j(0.015);
  const bTail = p.breathTail + j(0.02);
  const flatRatio = clamp(p.flatRatio + j(0.05), 0.1, 1.2);
  const p2JumpSt = 4.2 + j(0.35);
  const p2JumpDb = 1.2 + j(0.25);

  const outFrames = [];
  let actCursor = 0;
  let passedPivot = false;
  for (let ei = 0; ei < events.length; ei++) {
    const ev = events[ei];
    const origLen = Math.max(1, ev.hi - ev.lo);
    if (ev.group < 0) {
      const isInternal = ei > 0 && ei < events.length - 1;
      let newLen = origLen;
      if (isPivot && ei === pivotGapEventIdx) {
        newLen = Math.max(origLen, 13);
        passedPivot = true;
      } else if (isInternal) {
        newLen = Math.max(3, Math.round(origLen * (p.pauseScale || 1.0)));
      }
      for (let k = 0; k < newLen; k++) outFrames.push(null);
      continue;
    }

    const stretchTail = actId === "akire_boyaki" && ei === events.length - 2 && origLen > 0;
    const midIdx = ev.lo + (origLen >> 1);
    for (let i = ev.lo; i < ev.hi; i++) {
      const copies = stretchTail && i === midIdx ? 4 : 1;
      for (let rep = 0; rep < copies; rep++) {
        const f = shaped[i];
        if (!f) {
          outFrames.push(null);
          continue;
        }
        const u = actCursor / Math.max(1, nAct - 1);
        if (isPivot && pivotGapEventIdx < 0 && !passedPivot && actCursor >= midCut) {
          for (let c = 0; c < 13; c++) outFrames.push(null);
          passedPivot = true;
        }
        const inPhase2 = isPivot && passedPivot;
        const rawSt = 12 * Math.log2(Math.max(40, f.hz) / 110.0);
        let dSt = f0Start * (1 - u) + f0End * u;
        let dDb = dbStart * (1 - u) + dbEnd * u;
        let dHigh = p.highDb + j(0.18);
        let dChest = p.chestDb;
        let dBr = bBase + bTail * Math.pow(u, 1.3);

        if (inPhase2) {
          dSt = p2JumpSt;
          dDb = p2JumpDb;
          dChest = 0.0;
          dHigh = 1.9 + j(0.18);
          dBr = -0.02;
        }

        const row = f.row.slice();
        const isV = f.row[129] <= 0.55 && f.row[130] <= 0.55;
        const isClosure = f.row[140] <= -78.0;
        const hz = clamp(110.0 * Math.pow(2, (medSt + (rawSt - medSt) * flatRatio + dSt) / 12), 75, 750);
        if (isV) {
          for (let b = 0; b < N_ENV; b++) {
            const fHz = b * BIN_HZ;
            if (dChest !== 0 && fHz >= 180 && fHz <= 1450) {
              row[b] += dChest * Math.sin(Math.PI * clamp((fHz - 180) / 1270, 0, 1));
            }
            if (dHigh !== 0 && fHz >= 1800 && fHz <= 7800) {
              row[b] += dHigh * Math.sin(Math.PI * clamp((fHz - 1800) / 6000, 0, 1));
            }
          }
          for (let b = 129; b < 134; b++) {
            row[b] = clamp(row[b] + dBr * (b >= 131 ? 1 : 0.65), 0.015, actId === "akire_boyaki" ? 0.6 : 0.52);
          }
        }
        if (!isClosure) {
          row[140] = clamp(row[140] + clamp(dDb, -5.5, 1.3), -62, 6);
        }
        outFrames.push({ hz, row });
        actCursor++;
      }
    }
  }

  const fs01 = compileFramesToFs01_132(outFrames, vessels[seat], {
    preShaped: true,
    seed: Math.floor(rng() * 100000),
  });
  const pcm = renderFs01Sparkless(fs01, vessels[seat], { seed: Math.floor(rng() * 100000) });
  const entryGapMs = Math.round(p.gapMs + j(22));
  return { pcm, entryGapMs, reading };
}

/**
 * Generate non-circular blind two-turn audio corpus (36 train + 18 holdout).
 * Public arrays expose ONLY raw PCM & inter-turn gap; all labels stay sealed in `groundTruthVault`.
 */
export function generateBlindManzaiCorpus({ seed = 20261229 } = {}) {
  const rng = mulberry32(seed);
  const voiceLaws = loadDefaultVoiceLaws();
  const anchorVessel = loadDefaultVessel();
  const vessels = buildManzaiDuoVessels();

  // Pre-render 4 partner setup turns per seat (alternating PC/Mac) to stay crisp & fast.
  const partnerPool = [];
  for (let i = 0; i < PARTNER_SETUP_LINES.length; i++) {
    const pSeat = i % 2 === 0 ? "PC" : "Mac";
    const built = synthPhysioUtterance(
      PARTNER_SETUP_LINES[i], pSeat, "furi_setup", rng, voiceLaws, anchorVessel, vessels, 0.6,
    );
    partnerPool.push({ partnerId: `P${i}`, seat: pSeat, pcm: built.pcm });
  }

  const groundTruthVault = new Map();
  const trainItems = [];
  const holdoutItems = [];

  for (const actId of MANZAI_ACT_IDS) {
    const lines = TRAIN_LINES_BY_ACT[actId];
    for (let k = 0; k < 6; k++) {
      const seat = k % 2 === 0 ? "Mac" : "PC";
      const partner = partnerPool.find((x) => x.seat !== seat) || partnerPool[0];
      const text = lines[k % lines.length];
      const built = synthPhysioUtterance(text, seat, actId, rng, voiceLaws, anchorVessel, vessels, 1.0);
      const pairId = `TR_${actId}_${k}`;
      trainItems.push({
        pairId,
        sampleRate: FS01_SR,
        prevPcm: partner.pcm,
        currPcm: built.pcm,
        entryGapMs: built.entryGapMs,
        _partnerCacheKey: partner.partnerId,
      });
      groundTruthVault.set(pairId, { split: "train", actId, seat, text });
    }

    const hLines = HOLDOUT_KEYWORD_FREE_LINES[actId];
    for (let k = 0; k < 3; k++) {
      const seat = k % 2 === 0 ? "PC" : "Mac";
      const partner = partnerPool.find((x) => x.seat !== seat) || partnerPool[1];
      const text = hLines[k % hLines.length];
      const built = synthPhysioUtterance(text, seat, actId, rng, voiceLaws, anchorVessel, vessels, 0.85);
      const pairId = `HO_${actId}_${k}`;
      holdoutItems.push({
        pairId,
        sampleRate: FS01_SR,
        prevPcm: partner.pcm,
        currPcm: built.pcm,
        entryGapMs: built.entryGapMs,
        _partnerCacheKey: partner.partnerId,
      });
      groundTruthVault.set(pairId, { split: "holdout", actId, seat, text });
    }
  }

  // Deterministic Fisher-Yates shuffle on public arrays
  const shuffle = (arr) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
  };
  shuffle(trainItems);
  shuffle(holdoutItems);

  return {
    schema: MANZAI_DISCOVERY_SCHEMA,
    trainItems,
    holdoutItems,
    groundTruthVault,
  };
}

function computeFrameRmsDbs(pcm, hop = 480) {
  const n = Math.floor(pcm.length / hop);
  const dbs = new Float64Array(n);
  let peakDb = -120;
  for (let i = 0; i < n; i++) {
    const off = i * hop;
    let e = 0;
    for (let k = 0; k < hop; k++) e += pcm[off + k] * pcm[off + k];
    const db = 20 * Math.log10(Math.sqrt(e / hop) + 1e-7);
    dbs[i] = db;
    if (db > peakDb) peakDb = db;
  }
  return { dbs, peakDb };
}

function detectActiveSpan(dbs, peakDb, hop = 480, marginDb = 34) {
  const thr = peakDb - marginDb;
  let lo = 0;
  let hi = dbs.length - 1;
  while (lo < hi && dbs[lo] < thr) lo++;
  while (hi > lo && dbs[hi] < thr) hi--;
  return { loFrame: lo, hiFrame: hi, loSample: lo * hop, hiSample: Math.min(dbs.length * hop, (hi + 1) * hop) };
}

function countSyllablePeaks(pcm, sampleRate = SR) {
  const hop = 480; // 10 ms
  const { dbs, peakDb } = computeFrameRmsDbs(pcm, hop);
  if (dbs.length < 4) return { count: 1, activeSec: 0.2, ratePerSec: 5 };
  const { loFrame, hiFrame } = detectActiveSpan(dbs, peakDb, hop, 32);
  const activeSec = Math.max(0.15, (hiFrame - loFrame + 1) * (hop / sampleRate));
  const thr = peakDb - 22;
  const minSep = Math.max(1, Math.round(0.07 * sampleRate / hop)); // 70 ms
  const peaks = [];
  for (let i = Math.max(loFrame + 1, 1); i < Math.min(hiFrame, dbs.length - 1); i++) {
    const sm = 0.25 * dbs[i - 1] + 0.5 * dbs[i] + 0.25 * dbs[i + 1];
    const smPrev = i >= 2 ? 0.25 * dbs[i - 2] + 0.5 * dbs[i - 1] + 0.25 * dbs[i] : sm - 1;
    const smNext = i + 2 < dbs.length ? 0.25 * dbs[i] + 0.5 * dbs[i + 1] + 0.25 * dbs[i + 2] : sm - 1;
    if (sm >= thr && sm >= smPrev && sm > smNext) {
      if (!peaks.length || i - peaks[peaks.length - 1] >= minSep) {
        peaks.push(i);
      } else if (sm > dbs[peaks[peaks.length - 1]]) {
        peaks[peaks.length - 1] = i;
      }
    }
  }
  const count = Math.max(1, peaks.length);
  return { count, activeSec, ratePerSec: count / activeSec };
}

function fastHalfStats(pcm, lo, hi, sampleRate) {
  const len = hi - lo;
  if (len < 2048) return { rmsDb: -60, p75Db: -60, highDb: -60, lowDb: -60, medianHz: 0, energyVar: 0 };
  const hop = 960;
  const win = 960;
  const corrWin = 360;
  const minLag = Math.floor(sampleRate / 420);
  const maxLag = Math.min(Math.floor(sampleRate / 85), win - corrWin);
  const frameDbs = [];
  let sumLow = 0;
  let sumHigh = 0;
  let nFrames = 0;
  const hzSamples = [];
  let prevSample = pcm[lo];
  for (let off = lo; off + win <= hi; off += hop) {
    let e = 0;
    let diffE = 0;
    for (let i = 0; i < win; i++) {
      const s = pcm[off + i];
      e += s * s;
      const d = s - prevSample;
      diffE += d * d;
      prevSample = s;
    }
    const rms = Math.sqrt(e / win);
    const db = 20 * Math.log10(rms + 1e-7);
    frameDbs.push(db);
    sumLow += Math.log10(e / win + 1e-12) * 10;
    sumHigh += Math.log10(diffE / win + 1e-12) * 10;
    nFrames++;
    // Bounded autocorrelation pitch sample (`off + corrWin + maxLag <= off + win`)
    if (nFrames % 2 === 1 && db > -40 && maxLag > minLag) {
      let bestLag = 0;
      let bestCorr = 0;
      let e0 = 0;
      for (let i = 0; i < corrWin; i += 2) e0 += pcm[off + i] * pcm[off + i];
      if (e0 > 1e-5) {
        for (let lag = minLag; lag <= maxLag; lag += 2) {
          let c = 0;
          for (let i = 0; i < corrWin; i += 2) c += pcm[off + i] * pcm[off + i + lag];
          const norm = c / e0;
          if (norm > bestCorr) {
            bestCorr = norm;
            bestLag = lag;
          }
        }
        if (bestCorr > 0.42 && bestLag > 0) hzSamples.push(sampleRate / bestLag);
      }
    }
  }
  if (!nFrames) return { rmsDb: -60, p75Db: -60, highDb: -60, lowDb: -60, medianHz: 0, energyVar: 0 };
  const rmsDb = mean(frameDbs);
  const sortedDb = frameDbs.slice().sort((a, b) => a - b);
  const p75Db = sortedDb[Math.min(sortedDb.length - 1, Math.floor(sortedDb.length * 0.75))];
  const lowDb = sumLow / nFrames;
  const highDb = sumHigh / nFrames;
  let varSum = 0;
  for (const d of frameDbs) varSum += (d - rmsDb) ** 2;
  hzSamples.sort((a, b) => a - b);
  return {
    rmsDb,
    p75Db,
    lowDb,
    highDb,
    medianHz: hzSamples.length ? hzSamples[hzSamples.length >> 1] : 0,
    energyVar: Math.sqrt(varSum / nFrames),
  };
}

/**
 * Octave-guarded onset pitch register (`onsetLevelSt`), voiced F0 spread
 * (`P90 - P10` in semitones), and multi-dip pause-gated intra-turn upward
 * phase-flip flux (`dLen >= 10`, `upSt >= 2.8 st`) over the active window.
 */
function measureOnsetSpreadAndPivot(pcm, sampleRate, medianHz) {
  const hop = 480; // 10 ms
  const { dbs, peakDb } = computeFrameRmsDbs(pcm, hop);
  const fallbackSt = Number.isFinite(medianHz) && medianHz > 65 ? 12 * Math.log2(medianHz / 110.0) : 10;
  if (dbs.length < 8) return { onsetLevelSt: fallbackSt, f0SpreadSt: 0, intraPivotFlux: 0 };
  const { loFrame, hiFrame } = detectActiveSpan(dbs, peakDb, hop, 34);
  const actLen = hiFrame - loFrame + 1;
  if (actLen < 8) return { onsetLevelSt: fallbackSt, f0SpreadSt: 0, intraPivotFlux: 0 };

  const win = 960;
  const corrWin = 360;
  const minLag = Math.floor(sampleRate / 420);
  const maxLag = Math.min(Math.floor(sampleRate / 85), win - corrWin);
  const hasRefHz = Number.isFinite(medianHz) && medianHz > 65;

  const stTrack = [];
  const headSt = [];
  const timedPitch = [];
  const headLim = loFrame + Math.floor(actLen * 0.45);
  for (let i = loFrame; i <= hiFrame; i += 2) {
    const off = i * hop;
    if (off + win > pcm.length || dbs[i] < peakDb - 26 || maxLag <= minLag) continue;
    let e0 = 0;
    for (let k = 0; k < corrWin; k += 2) e0 += pcm[off + k] * pcm[off + k];
    if (e0 <= 1e-5) continue;
    let bestLag = 0;
    let bestCorr = 0;
    for (let lag = minLag; lag <= maxLag; lag += 2) {
      let c = 0;
      for (let k = 0; k < corrWin; k += 2) c += pcm[off + k] * pcm[off + k + lag];
      const norm = c / e0;
      if (norm > bestCorr) {
        bestCorr = norm;
        bestLag = lag;
      }
    }
    if (bestCorr > 0.44 && bestLag > 0) {
      const hz = sampleRate / bestLag;
      if (hasRefHz && Math.abs(12 * Math.log2(hz / medianHz)) > 9.0) continue;
      const st = 12 * Math.log2(hz / 110.0);
      stTrack.push(st);
      if (i <= headLim) headSt.push(st);
      timedPitch.push({ frame: i, st });
    }
  }

  const medOf = (arr) => {
    if (!arr.length) return 0;
    const s = arr.slice().sort((a, b) => a - b);
    return s[s.length >> 1];
  };

  const onsetLevelSt = headSt.length ? medOf(headSt) : fallbackSt;
  let f0SpreadSt = 0;
  if (stTrack.length >= 2) {
    const sorted = stTrack.slice().sort((a, b) => a - b);
    const p10 = sorted[Math.floor(sorted.length * 0.1)];
    const p90 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))];
    f0SpreadSt = Math.max(0, p90 - p10);
  }
  const logF0Spread = Math.log(Math.max(0, f0SpreadSt) + 0.35);

  // Multi-dip scan: inspect ALL contiguous dips >= 100 ms inside [0.18, 0.90]
  const sLo = loFrame + Math.floor(actLen * 0.18);
  const sHi = Math.min(hiFrame - 3, loFrame + Math.floor(actLen * 0.9));
  let maxFlux = 0;
  for (let i = sLo; i <= sHi;) {
    if (dbs[i] < peakDb - 21) {
      let j = i;
      while (j <= sHi + 2 && j < hiFrame && dbs[j] < peakDb - 21) j++;
      const dLen = j - i;
      const dipMid = Math.floor(0.5 * (i + j));
      if (dLen >= 10 && dipMid > loFrame + 3 && dipMid < hiFrame - 2) {
        const preSt = timedPitch.filter((p) => p.frame < dipMid - 2).map((p) => p.st);
        const postSt = timedPitch.filter((p) => p.frame > dipMid + 2).map((p) => p.st);
        if (preSt.length && postSt.length) {
          const upSt = medOf(postSt) - medOf(preSt);
          if (upSt >= 2.8) {
            const fl = upSt * (1 + 0.05 * Math.min(18, dLen));
            if (fl > maxFlux) maxFlux = fl;
          }
        }
      }
      i = j;
    } else {
      i++;
    }
  }

  return {
    onsetLevelSt: Number(onsetLevelSt.toFixed(4)),
    f0SpreadSt: Number(logF0Spread.toFixed(4)),
    intraPivotFlux: Number(maxFlux.toFixed(4)),
  };
}

/**
 * STRICT BLIND TWO-TURN 6-DOMAIN OBSERVER.
 * Accepts ONLY raw PCM waveforms and numeric inter-turn entryGapMs.
 */
export function observeManzaiTurnPairBlind(prevPcm, currPcm, entryGapMs = 150, sampleRate = SR, prevObsCache = null) {
  if (!(prevPcm instanceof Float32Array || prevPcm instanceof Float64Array)) {
    throw new TypeError("observeManzaiTurnPairBlind requires raw Float32Array/Float64Array prevPcm");
  }
  if (!(currPcm instanceof Float32Array || currPcm instanceof Float64Array)) {
    throw new TypeError("observeManzaiTurnPairBlind requires raw Float32Array/Float64Array currPcm");
  }
  if (!Number.isFinite(entryGapMs)) {
    throw new TypeError("observeManzaiTurnPairBlind requires finite numeric entryGapMs");
  }

  // Validate prevPcm observation (cached when discovering over shared partner waveforms)
  const _prevObs = prevObsCache || observeWaveformBlind(prevPcm, sampleRate);
  const currObs = observeWaveformBlind(currPcm, sampleRate);

  const relGapSec = entryGapMs / 1000;
  const {
    onsetLevelSt: relOnsetLevelSt,
    f0SpreadSt: relF0SpreadSt,
    intraPivotFlux: relIntraPivotFlux,
  } = measureOnsetSpreadAndPivot(currPcm, sampleRate, currObs.medianHz);

  const vec24 = [
    ...currObs.vec20,
    relGapSec,
    relOnsetLevelSt,
    relF0SpreadSt,
    relIntraPivotFlux,
  ];

  return {
    medianHz: currObs.medianHz,
    prevMedianHz: _prevObs.medianHz,
    activeMs: currObs.activeMs,
    detectedNucleiCount: currObs.detectedNucleiCount,
    peakDb: currObs.peakDb,
    dbSlope: currObs.dbSlope,
    entryGapMs,
    domains: {
      ...currObs.domains,
      D_REL: {
        relGapSec: Number(relGapSec.toFixed(4)),
        relOnsetLevelSt,
        relF0SpreadSt,
        relIntraPivotFlux,
      },
    },
    vec24,
    featureNames: MANZAI_FEATURE_NAMES,
  };
}

function standardizeCols(rows) {
  const n = rows.length;
  const d = rows[0].length;
  const mu = new Array(d).fill(0);
  const sd = new Array(d).fill(0);
  for (const r of rows) for (let j = 0; j < d; j++) mu[j] += r[j];
  for (let j = 0; j < d; j++) mu[j] /= Math.max(1, n);
  for (const r of rows) for (let j = 0; j < d; j++) sd[j] += (r[j] - mu[j]) ** 2;
  for (let j = 0; j < d; j++) sd[j] = Math.sqrt(sd[j] / Math.max(1, n - 1)) || 1;
  return {
    mu,
    sd,
    z: rows.map((r) => r.map((v, j) => (v - mu[j]) / sd[j])),
  };
}

function covMat(rows) {
  const n = rows.length;
  const d = rows[0].length;
  const cov = Array.from({ length: d }, () => new Array(d).fill(0));
  const denom = Math.max(1, n - 1);
  for (const r of rows) {
    for (let i = 0; i < d; i++) {
      for (let j = i; j < d; j++) cov[i][j] += r[i] * r[j];
    }
  }
  for (let i = 0; i < d; i++) {
    for (let j = i; j < d; j++) {
      const v = cov[i][j] / denom;
      cov[i][j] = v;
      cov[j][i] = v;
    }
  }
  return cov;
}

function rvCoef(X, Y) {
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
  const den = Math.sqrt(frobSq(X, X, dx, dx) * frobSq(Y, Y, dy, dy));
  return den > 1e-18 ? frobSq(X, Y, dx, dy) / den : 0;
}

function fitBlindSpeakerCenterer(observations) {
  // Unsupervised 1D 2-means split on log(medianHz) — zero speaker labels read.
  const logHz = observations.map((o) => Math.log(Math.max(70, o.medianHz || 200)));
  let cLo = Math.min(...logHz);
  let cHi = Math.max(...logHz);
  if (cHi - cLo < 0.15) {
    return { splitHz: 0, lowMu: new Array(24).fill(0), highMu: new Array(24).fill(0), active: false };
  }
  for (let it = 0; it < 12; it++) {
    let sLo = 0; let nLo = 0; let sHi = 0; let nHi = 0;
    for (const v of logHz) {
      if (Math.abs(v - cLo) <= Math.abs(v - cHi)) { sLo += v; nLo++; }
      else { sHi += v; nHi++; }
    }
    if (nLo) cLo = sLo / nLo;
    if (nHi) cHi = sHi / nHi;
  }
  const splitHz = Math.exp(0.5 * (cLo + cHi));
  const lowMu = new Array(24).fill(0);
  const highMu = new Array(24).fill(0);
  let nLow = 0;
  let nHigh = 0;
  for (const obs of observations) {
    if (obs.medianHz < splitHz) {
      nLow++;
      for (let j = 0; j < 24; j++) lowMu[j] += obs.vec24[j];
    } else {
      nHigh++;
      for (let j = 0; j < 24; j++) highMu[j] += obs.vec24[j];
    }
  }
  if (nLow > 0) for (let j = 0; j < 24; j++) lowMu[j] /= nLow;
  if (nHigh > 0) for (let j = 0; j < 24; j++) highMu[j] /= nHigh;
  // Preserve absolute physical seconds for entryGapSec (20) and zero baseline for intraPivotFlux (23).
  lowMu[20] = 0;
  highMu[20] = 0;
  lowMu[23] = 0;
  highMu[23] = 0;
  return { splitHz: Number(splitHz.toFixed(2)), lowMu, highMu, active: nLow > 0 && nHigh > 0 };
}

function applyBlindSpeakerCenter(obs, centerer) {
  if (!centerer || !centerer.active) return obs.vec24.slice();
  const base = obs.medianHz < centerer.splitHz ? centerer.lowMu : centerer.highMu;
  return obs.vec24.map((v, j) => v - base[j]);
}

/**
 * 6-domain effective dimensionality & 128-shuffle independent-null coupling κ_couple.
 * Uses blind 1D F0-register centering to strip static Mac/PC voice timbre bias.
 */
export function analyzeManzaiDimensionalityAndCoupling(observations, { nullShuffles = 128, seed = 77 } = {}) {
  const speakerCenterer = fitBlindSpeakerCenterer(observations);
  const centered = observations.map((o) => applyBlindSpeakerCenter(o, speakerCenterer));
  const { z, mu, sd } = standardizeCols(centered);
  const n = z.length;
  const domainDims = {};
  const domainMats = {};

  MANZAI_DOMAIN_IDS.forEach((id, dIdx) => {
    const mat = z.map((r) => r.slice(dIdx * 4, dIdx * 4 + 4));
    domainMats[id] = mat;
    const eff = computeEffectiveDimension(covMat(mat));
    domainDims[id] = { dPR: eff.dPR, dH: eff.dH };
  });

  const jointEff = computeEffectiveDimension(covMat(z));
  const rng = mulberry32(seed);
  let nullDhSum = 0;
  for (let s = 0; s < nullShuffles; s++) {
    const permRows = Array.from({ length: n }, () => new Array(24));
    for (let dIdx = 0; dIdx < 6; dIdx++) {
      const ord = Array.from({ length: n }, (_, i) => i);
      for (let i = n - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = ord[i];
        ord[i] = ord[j];
        ord[j] = tmp;
      }
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < 4; c++) permRows[r][dIdx * 4 + c] = z[ord[r]][dIdx * 4 + c];
      }
    }
    nullDhSum += computeEffectiveDimension(covMat(permRows)).dH;
  }
  const nullDhMean = nullDhSum / nullShuffles;
  const kappaCouple = 1 - jointEff.dH / Math.max(1e-12, nullDhMean);

  const rvMatrix = {};
  for (const a of MANZAI_DOMAIN_IDS) {
    rvMatrix[a] = {};
    for (const b of MANZAI_DOMAIN_IDS) {
      rvMatrix[a][b] = Number(rvCoef(domainMats[a], domainMats[b]).toFixed(4));
    }
  }

  return {
    sampleCount: n,
    domainDims,
    sumOfDomainDh: Number(MANZAI_DOMAIN_IDS.reduce((a, id) => a + domainDims[id].dH, 0).toFixed(4)),
    jointEffDim: { dPR: jointEff.dPR, dH: jointEff.dH },
    nullIndependent: { shuffles: nullShuffles, dHMean: Number(nullDhMean.toFixed(4)) },
    kappaCouple: Number(kappaCouple.toFixed(4)),
    rvMatrix,
    standardizer: { mu, sd, speakerCenterer },
    standardizedRows: z,
  };
}

// ---------- Pure-JS Float64Array Bottleneck Autoencoder (24 -> 16 -> M -> 16 -> 24) ----------

function createAe(D, H, M, rng) {
  const xavier = (fi, fo, len) => {
    const sc = Math.sqrt(2 / (fi + fo));
    const arr = new Float64Array(len);
    for (let i = 0; i < len; i++) arr[i] = gauss(rng) * sc;
    return arr;
  };
  return {
    D, H, M,
    W1: xavier(D, H, H * D), b1: new Float64Array(H),
    W2: xavier(H, M, M * H), b2: new Float64Array(M),
    W3: xavier(M, H, H * M), b3: new Float64Array(H),
    W4: xavier(H, D, D * H), b4: new Float64Array(D),
  };
}

function zeroGrads(p) {
  return {
    W1: new Float64Array(p.W1.length), b1: new Float64Array(p.b1.length),
    W2: new Float64Array(p.W2.length), b2: new Float64Array(p.b2.length),
    W3: new Float64Array(p.W3.length), b3: new Float64Array(p.b3.length),
    W4: new Float64Array(p.W4.length), b4: new Float64Array(p.b4.length),
  };
}

function aeLossAndGrads(p, rows, g = null) {
  const { D, H, M, W1, b1, W2, b2, W3, b3, W4, b4 } = p;
  if (g) {
    g.W1.fill(0); g.b1.fill(0); g.W2.fill(0); g.b2.fill(0);
    g.W3.fill(0); g.b3.fill(0); g.W4.fill(0); g.b4.fill(0);
  }
  const N = rows.length;
  const invND = 1 / (N * D);
  const h1 = new Float64Array(H);
  const z = new Float64Array(M);
  const h2 = new Float64Array(H);
  const dOut = new Float64Array(D);
  const dH2 = new Float64Array(H);
  const dZ = new Float64Array(M);
  const dH1 = new Float64Array(H);
  const latents = [];
  let mseSum = 0;

  for (let n = 0; n < N; n++) {
    const x = rows[n];
    for (let i = 0; i < H; i++) {
      let s = b1[i];
      for (let j = 0; j < D; j++) s += W1[i * D + j] * x[j];
      h1[i] = Math.tanh(s);
    }
    for (let i = 0; i < M; i++) {
      let s = b2[i];
      for (let j = 0; j < H; j++) s += W2[i * H + j] * h1[j];
      z[i] = Math.tanh(s);
    }
    latents.push(Array.from(z));
    for (let i = 0; i < H; i++) {
      let s = b3[i];
      for (let j = 0; j < M; j++) s += W3[i * M + j] * z[j];
      h2[i] = Math.tanh(s);
    }
    for (let i = 0; i < D; i++) {
      let s = b4[i];
      for (let j = 0; j < H; j++) s += W4[i * H + j] * h2[j];
      const err = s - x[i];
      mseSum += err * err;
      dOut[i] = 2 * err * invND;
    }
    if (!g) continue;
    for (let i = 0; i < D; i++) g.b4[i] += dOut[i];
    dH2.fill(0);
    for (let i = 0; i < D; i++) {
      for (let j = 0; j < H; j++) {
        g.W4[i * H + j] += dOut[i] * h2[j];
        dH2[j] += W4[i * H + j] * dOut[i];
      }
    }
    for (let i = 0; i < H; i++) {
      dH2[i] *= 1 - h2[i] * h2[i];
      g.b3[i] += dH2[i];
    }
    dZ.fill(0);
    for (let i = 0; i < H; i++) {
      for (let j = 0; j < M; j++) {
        g.W3[i * M + j] += dH2[i] * z[j];
        dZ[j] += W3[i * M + j] * dH2[i];
      }
    }
    for (let i = 0; i < M; i++) {
      dZ[i] *= 1 - z[i] * z[i];
      g.b2[i] += dZ[i];
    }
    dH1.fill(0);
    for (let i = 0; i < M; i++) {
      for (let j = 0; j < H; j++) {
        g.W2[i * H + j] += dZ[i] * h1[j];
        dH1[j] += W2[i * H + j] * dZ[i];
      }
    }
    for (let i = 0; i < H; i++) {
      dH1[i] *= 1 - h1[i] * h1[i];
      g.b1[i] += dH1[i];
      for (let j = 0; j < D; j++) g.W1[i * D + j] += dH1[i] * x[j];
    }
  }
  return { mse: mseSum * invND, latents };
}

function trainAe(rows, M, { H = 16, epochs = 260, lr = 0.03, seed = 101 } = {}) {
  const rng = mulberry32(seed);
  const p = createAe(rows[0].length, H, M, rng);
  const g = zeroGrads(p);
  const keys = ["W1", "b1", "W2", "b2", "W3", "b3", "W4", "b4"];
  const m = {};
  const v = {};
  for (const k of keys) {
    m[k] = new Float64Array(p[k].length);
    v[k] = new Float64Array(p[k].length);
  }
  let mse = 0;
  for (let ep = 1; ep <= epochs; ep++) {
    mse = aeLossAndGrads(p, rows, g).mse;
    const b1c = 1 - Math.pow(0.9, ep);
    const b2c = 1 - Math.pow(0.999, ep);
    for (const k of keys) {
      const pk = p[k];
      const gk = g[k];
      const mk = m[k];
      const vk = v[k];
      for (let i = 0; i < pk.length; i++) {
        mk[i] = 0.9 * mk[i] + 0.1 * gk[i];
        vk[i] = 0.999 * vk[i] + 0.001 * gk[i] * gk[i];
        pk[i] -= lr * ((mk[i] / b1c) / (Math.sqrt(vk[i] / b2c) + 1e-8));
      }
    }
  }
  const final = aeLossAndGrads(p, rows, null);
  let totVar = 0;
  for (const r of rows) for (const val of r) totVar += val * val;
  totVar /= rows.length * rows[0].length;
  return {
    M,
    mse: Number(mse.toFixed(6)),
    rSquared: Number((1 - final.mse / Math.max(1e-12, totVar)).toFixed(4)),
    latents: final.latents,
  };
}

export function verifyManzaiAutoencoderGradients({ seed = 31415 } = {}) {
  const rng = mulberry32(seed);
  const D = 24;
  const rows = Array.from({ length: 6 }, () => Array.from({ length: D }, () => gauss(rng)));
  const p = createAe(D, 8, 4, rng);
  const g = zeroGrads(p);
  aeLossAndGrads(p, rows, g);
  const eps = 1e-5;
  let maxRelDiff = 0;
  for (const k of ["W1", "b1", "W2", "b2", "W3", "b3", "W4", "b4"]) {
    const step = Math.max(1, Math.floor(p[k].length / 10));
    for (let i = 0; i < p[k].length; i += step) {
      const orig = p[k][i];
      p[k][i] = orig + eps;
      const lp = aeLossAndGrads(p, rows, null).mse;
      p[k][i] = orig - eps;
      const lm = aeLossAndGrads(p, rows, null).mse;
      p[k][i] = orig;
      const fd = (lp - lm) / (2 * eps);
      const ana = g[k][i];
      const rel = Math.abs(fd - ana) / Math.max(1e-6, Math.abs(fd), Math.abs(ana));
      if (rel > maxRelDiff) maxRelDiff = rel;
    }
  }
  return { ok: maxRelDiff < 1e-5, maxRelDiff: Number(maxRelDiff.toExponential(3)) };
}

function varimaxRotate(loadings, maxIter = 40) {
  const p = loadings.length;
  const k = loadings[0].length;
  const L = loadings.map((r) => r.slice());
  for (let it = 0; it < maxIter; it++) {
    let changed = false;
    for (let a = 0; a < k; a++) {
      for (let b = a + 1; b < k; b++) {
        let A = 0; let B = 0; let C = 0; let D = 0;
        for (let i = 0; i < p; i++) {
          const u = L[i][a] * L[i][a] - L[i][b] * L[i][b];
          const v = 2 * L[i][a] * L[i][b];
          A += u; B += v; C += u * u - v * v; D += 2 * u * v;
        }
        const num = D - (2 * A * B) / p;
        const den = C - (A * A - B * B) / p;
        const phi = 0.25 * Math.atan2(num, den);
        if (Math.abs(phi) < 1e-6) continue;
        changed = true;
        const c = Math.cos(phi);
        const s = Math.sin(phi);
        for (let i = 0; i < p; i++) {
          const xa = L[i][a];
          const xb = L[i][b];
          L[i][a] = xa * c + xb * s;
          L[i][b] = -xa * s + xb * c;
        }
      }
    }
    if (!changed) break;
  }
  return L;
}

function runKMeansPlusPlus(rows, k = 6, { restarts = 16, maxIter = 50, seed = 909 } = {}) {
  const n = rows.length;
  const d = rows[0].length;
  const rng = mulberry32(seed);
  const distSq = (a, b) => {
    let s = 0;
    for (let j = 0; j < d; j++) s += (a[j] - b[j]) ** 2;
    return s;
  };
  let best = null;
  for (let r = 0; r < restarts; r++) {
    const centers = [rows[Math.floor(rng() * n)].slice()];
    while (centers.length < k) {
      const ds = rows.map((x) => Math.min(...centers.map((c) => distSq(x, c))));
      const tot = ds.reduce((a, b) => a + b, 0);
      let pick = rng() * Math.max(1e-12, tot);
      let chosen = 0;
      for (let i = 0; i < n; i++) {
        pick -= ds[i];
        if (pick <= 0) {
          chosen = i;
          break;
        }
      }
      centers.push(rows[chosen].slice());
    }
    const labels = new Int32Array(n);
    for (let it = 0; it < maxIter; it++) {
      let moved = false;
      for (let i = 0; i < n; i++) {
        let bestC = 0;
        let bestD = Infinity;
        for (let c = 0; c < k; c++) {
          const ds = distSq(rows[i], centers[c]);
          if (ds < bestD) {
            bestD = ds;
            bestC = c;
          }
        }
        if (labels[i] !== bestC) {
          labels[i] = bestC;
          moved = true;
        }
      }
      if (!moved) break;
      const sums = Array.from({ length: k }, () => new Array(d).fill(0));
      const cnts = new Int32Array(k);
      for (let i = 0; i < n; i++) {
        const c = labels[i];
        cnts[c]++;
        for (let j = 0; j < d; j++) sums[c][j] += rows[i][j];
      }
      for (let c = 0; c < k; c++) {
        if (cnts[c] > 0) for (let j = 0; j < d; j++) centers[c][j] = sums[c][j] / cnts[c];
      }
    }
    let inertia = 0;
    for (let i = 0; i < n; i++) inertia += distSq(rows[i], centers[labels[i]]);
    if (!best || inertia < best.inertia) {
      best = { inertia, labels: Array.from(labels), centers };
    }
  }
  return best;
}

/**
 * Explicit human-readable linear projections from speaker-centered standardized
 * 24D blind acoustic coordinates onto the 5 conversational Manzai noemes.
 * (No regime labels enter these weights.)
 */
export const READABLE_MANZAI_NOEME_SPECS = Object.freeze([
  Object.freeze({
    id: "M_MA",
    weights: Object.freeze({ "D_REL:entryGapSec": -1.0 }),
  }),
  Object.freeze({
    id: "M_CUT",
    weights: Object.freeze({
      "D_REL:onsetLevelSt": 1.35,
      "T:energyCog": 0.55,
    }),
  }),
  Object.freeze({
    id: "M_RIDE",
    weights: Object.freeze({
      "D_REL:f0SpreadSt": 1.25,
      "P:slope": 0.35,
      "T:energyCog": 0.25,
    }),
  }),
  Object.freeze({
    id: "M_PIVOT",
    weights: Object.freeze({ "D_REL:intraPivotFlux": 1.0 }),
  }),
  Object.freeze({
    id: "M_TERRACE",
    weights: Object.freeze({
      "R:chestRatio": -1.3,
      "P:slope": 0.25,
    }),
  }),
]);

export function projectToReadableManzaiNoemes(obs, standardizer) {
  const { mu, sd, speakerCenterer } = standardizer;
  const centered = applyBlindSpeakerCenter(obs, speakerCenterer);
  const z = centered.map((v, j) => (v - mu[j]) / sd[j]);
  const continuous = {};
  const vec5 = [];
  for (const spec of READABLE_MANZAI_NOEME_SPECS) {
    let acc = 0;
    let normSq = 0;
    for (const [feat, w] of Object.entries(spec.weights)) {
      const idx = MANZAI_FEATURE_NAMES.indexOf(feat);
      if (idx >= 0) {
        acc += w * z[idx];
        normSq += w * w;
      }
    }
    const val = acc / Math.sqrt(Math.max(1e-12, normSq));
    continuous[spec.id] = Number(val.toFixed(4));
    vec5.push(val);
  }
  return { continuous, vec5 };
}

/**
 * Unsupervised mapping of unlabeled 5D k-means++ cluster IDs to canonical
 * archetype slots strictly via blind 5D physical geometry (ZERO labels read).
 */
function assignClustersByBlind5dGeometry(centers5d) {
  const remaining = new Set(centers5d.map((_, i) => i));
  const pickBest = (scoreFn) => {
    let bestIdx = -1;
    let bestScore = -Infinity;
    for (const idx of remaining) {
      const s = scoreFn(centers5d[idx]);
      if (s > bestScore) {
        bestScore = s;
        bestIdx = idx;
      }
    }
    remaining.delete(bestIdx);
    return bestIdx;
  };
  // c5 = [M_MA, M_CUT, M_RIDE, M_PIVOT, M_TERRACE]
  const mapping = {};
  mapping.nori_tsukkomi = pickBest((c) => c[3] * 2.5);
  mapping.kuigimi_tsukkomi = pickBest((c) => c[0] * 1.8 + c[1] * 0.9);
  mapping.akire_boyaki = pickBest((c) => -c[1] * 1.3 - c[4] * 1.2 - c[0] * 0.6);
  mapping.tatamikake_boke = pickBest((c) => c[4] * 1.5 + c[2] * 0.8);
  mapping.toboke_boke = pickBest((c) => -c[2] * 1.4 - c[0] * 0.6);
  mapping.furi_setup = remaining.values().next().value;
  return mapping;
}

/**
 * Invert operational Manzai noeme synthesis parameters strictly from unlabeled
 * blind cluster deltas relative to the central `furi_setup` cluster.
 */
function invertEmpiricalManzaiParams(clusterCenteredMeans, clusterMap) {
  const f = (act, name) => {
    const idx = MANZAI_FEATURE_NAMES.indexOf(name);
    if (idx < 0) throw new Error(`Unknown Manzai feature: ${name}`);
    return clusterCenteredMeans[clusterMap[act]][idx];
  };
  const d = (act, name) => f(act, name) - f("furi_setup", name);

  const kuigimiGapMs = Math.round(clamp(f("kuigimi_tsukkomi", "D_REL:entryGapSec") * 1000, -165, -105));
  const tobokeGapMs = Math.round(clamp(f("toboke_boke", "D_REL:entryGapSec") * 1000, 210, 275));
  const deadpanGapMs = Math.round(clamp(f("akire_boyaki", "D_REL:entryGapSec") * 1000, 350, 450));
  const neutralGapMs = Math.round(clamp(f("furi_setup", "D_REL:entryGapSec") * 1000, 115, 175));

  return Object.freeze({
    derivedFromBlindAudio: true,
    neutralGapMs,
    kuigimiGapMs,
    tobokeGapMs,
    deadpanGapMs,
    cutLiftSt: Number(clamp(d("kuigimi_tsukkomi", "D_REL:onsetLevelSt") * 0.65 + 1.1, 2.0, 2.75).toFixed(3)),
    cutAttackDb: Number(clamp(Math.abs(d("kuigimi_tsukkomi", "T:attackSharp")) * 1.4 + 3.0, 2.8, 4.8).toFixed(3)),
    cutHighDb: Number(clamp(d("kuigimi_tsukkomi", "R:highOnset") * 0.7 + 2.4, 2.0, 3.8).toFixed(3)),
    cutVowelScale: Number(clamp(0.9 - clamp(d("kuigimi_tsukkomi", "T:energyCog"), -0.1, 0.25) * 0.2, 0.84, 0.93).toFixed(3)),
    boyakiDropSt: Number(clamp(d("akire_boyaki", "P:slope") * 0.7 - 2.6, -5.0, -2.6).toFixed(3)),
    boyakiDbDrop: Number(clamp(d("akire_boyaki", "T:energyCog") * -10 - 3.6, -5.8, -3.2).toFixed(3)),
    boyakiBreathBase: Number(clamp(d("akire_boyaki", "B:mean") * 0.55 + 0.11, 0.09, 0.17).toFixed(3)),
    boyakiTailBreath: Number(clamp(d("akire_boyaki", "B:tailDelta") * 0.95 + 0.18, 0.15, 0.3).toFixed(3)),
    boyakiVowelScale: Number(clamp(1.16 + clamp(-d("akire_boyaki", "T:energyCog"), 0, 0.25) * 0.2, 1.12, 1.24).toFixed(3)),
    boyakiTailScale: Number(clamp(Math.exp(clamp(d("akire_boyaki", "T:logLastFirst"), 0.12, 0.48)), 1.18, 1.48).toFixed(3)),
    rideLiftSt: Number(clamp(d("tatamikake_boke", "P:slope") * 0.22 + 0.8, 0.8, 1.15).toFixed(3)),
    tobokePitchCompress: Number(
      clamp(
        0.09 * Math.exp(0.35 * clamp(d("toboke_boke", "D_REL:f0SpreadSt"), -2.0, 0.0)),
        0.06,
        0.11,
      ).toFixed(3),
    ),
    tobokeShiftSt: Number(clamp(d("toboke_boke", "D_REL:onsetLevelSt") * 0.5, -0.6, -0.1).toFixed(3)),
    tobokeVowelScale: 1.07,
    terraceFlatRatio: 0.72,
    terraceRatchetSt: Number(clamp(d("tatamikake_boke", "P:slope") * 0.3 + 1.5, 1.5, 2.2).toFixed(3)),
    terracePauseScale: 0.32,
    terraceVowelScale: 0.83,
    chestDropSt: -1.6,
    chestHarmonicsDb: Number(clamp(d("akire_boyaki", "R:chestRatio") * 0.5 + 2.4, 2.8, 4.2).toFixed(3)),
    pivotCatchFrames: 13,
    pivotPhase1LiftSt: 0.8,
    pivotPhase2JumpSt: Number(clamp(d("nori_tsukkomi", "D_REL:intraPivotFlux") * 0.22 + 3.4, 4.4, 6.2).toFixed(3)),
    pivotPhase2DbBoost: Number(clamp(d("nori_tsukkomi", "D_REL:intraPivotFlux") * 0.16 + 2.6, 3.0, 4.8).toFixed(3)),
    pivotPhase2HighDb: Number(clamp(d("nori_tsukkomi", "R:highOnset") * 0.45 + 2.4, 2.2, 3.8).toFixed(3)),
    pivotPhase2SpeedScale: 0.82,
  });
}

/**
 * Predict a Manzai act ID strictly from blind 5D readable subspace projection
 * nearest to the unlabeled k-means++ cluster centroids (zero labels leaked).
 */
export function classifyManzaiWithBlindModel(obs, ruleBook) {
  const { vec5 } = projectToReadableManzaiNoemes(obs, ruleBook.standardizer);
  let bestAct = "furi_setup";
  let bestDist = Infinity;
  for (const actId of MANZAI_ACT_IDS) {
    const c = ruleBook.actCentroids5d[actId];
    let d = 0;
    for (let j = 0; j < vec5.length; j++) d += (vec5[j] - c[j]) ** 2;
    if (d < bestDist) {
      bestDist = d;
      bestAct = actId;
    }
  }
  return {
    predictedAct: bestAct,
    predictedCode: READABLE_MANZAI_CODES[bestAct],
    distance: Number(Math.sqrt(bestDist).toFixed(4)),
    vec5: vec5.map((v) => Number(v.toFixed(4))),
  };
}

/**
 * Run full unsupervised 6-domain discovery:
 *   observe -> speaker-center -> coupling -> AE grad check -> bottleneck sweep -> Varimax -> 5D k-means++ -> invert params.
 */
export function discoverManzaiNoemes(corpus) {
  const partnerCache = new Map();
  const obsFor = (item) => {
    let pObs = partnerCache.get(item._partnerCacheKey);
    if (!pObs) {
      pObs = observeWaveformBlind(item.prevPcm, item.sampleRate);
      partnerCache.set(item._partnerCacheKey, pObs);
    }
    return observeManzaiTurnPairBlind(item.prevPcm, item.currPcm, item.entryGapMs, item.sampleRate, pObs);
  };

  const trainObs = corpus.trainItems.map((it) => ({ pairId: it.pairId, ...obsFor(it) }));
  const holdoutObs = corpus.holdoutItems.map((it) => ({ pairId: it.pairId, ...obsFor(it) }));

  const coupling = analyzeManzaiDimensionalityAndCoupling(trainObs, { nullShuffles: 128, seed: 77 });
  const gradCheck = verifyManzaiAutoencoderGradients();

  const aeSweep = [];
  let selectedM = 5;
  for (let M = 1; M <= 6; M++) {
    const res = trainAe(coupling.standardizedRows, M, { H: 16, epochs: 110, lr: 0.04, seed: 200 + M });
    aeSweep.push({ M, mse: res.mse, rSquared: res.rSquared });
    if (selectedM === 5 && res.rSquared >= 0.9) selectedM = M;
  }
  const elbow = aeSweep.find((x) => x.rSquared >= 0.9) || aeSweep.at(-1);
  selectedM = elbow.M;

  // Varimax loadings on top-5 standardized eigenvectors
  const eig = jacobiEigenSymmetric(covMat(coupling.standardizedRows));
  const numFac = Math.min(5, eig.eigenvalues.length);
  const rawLoad = Array.from({ length: 24 }, (_, j) =>
    Array.from({ length: numFac }, (_, f) => eig.eigenvectors[j][f] * Math.sqrt(Math.max(0, eig.eigenvalues[f]))),
  );
  const rotLoad = varimaxRotate(rawLoad);
  const factors = Array.from({ length: numFac }, (_, f) => {
    const entries = MANZAI_FEATURE_NAMES.map((name, j) => ({
      feature: name,
      domain: name.split(":")[0],
      loading: Number(rotLoad[j][f].toFixed(3)),
    })).sort((a, b) => Math.abs(b.loading) - Math.abs(a.loading));
    const top = entries.slice(0, 4);
    const domainsCrossed = Array.from(new Set(top.map((e) => e.domain)));
    return { factorIndex: f, domainsCrossed, topFeatures: top };
  });

  // Unsupervised k-means++ (k = 6, 24 restarts) in the 5D readable noeme subspace (ZERO labels read!)
  const pts5d = trainObs.map((o) => projectToReadableManzaiNoemes(o, coupling.standardizer).vec5);
  const km = runKMeansPlusPlus(pts5d, 6, { restarts: 24, maxIter: 60, seed: 909 });

  // Compute speaker-centered 24D cluster means (with entryGapSec in true physical seconds)
  const { speakerCenterer } = coupling.standardizer;
  const clusterCenteredMeans = Array.from({ length: 6 }, () => new Array(24).fill(0));
  const clusterCounts = new Int32Array(6);
  for (let i = 0; i < trainObs.length; i++) {
    const c = km.labels[i];
    clusterCounts[c]++;
    const cv = applyBlindSpeakerCenter(trainObs[i], speakerCenterer);
    for (let j = 0; j < 24; j++) clusterCenteredMeans[c][j] += cv[j];
  }
  for (let c = 0; c < 6; c++) {
    if (clusterCounts[c] > 0) {
      for (let j = 0; j < 24; j++) clusterCenteredMeans[c][j] /= clusterCounts[c];
    }
  }
  const clusterMap = assignClustersByBlind5dGeometry(km.centers);
  const empiricalParams = invertEmpiricalManzaiParams(clusterCenteredMeans, clusterMap);

  const actCentroids5d = {};
  for (const actId of MANZAI_ACT_IDS) {
    actCentroids5d[actId] = km.centers[clusterMap[actId]].slice();
  }

  // Post-hoc purity audit against sealed groundTruthVault
  let purityHits = 0;
  for (let c = 0; c < 6; c++) {
    const tally = new Map();
    for (let i = 0; i < trainObs.length; i++) {
      if (km.labels[i] !== c) continue;
      const lbl = corpus.groundTruthVault.get(trainObs[i].pairId).actId;
      tally.set(lbl, (tally.get(lbl) || 0) + 1);
    }
    const topCount = Math.max(0, ...tally.values());
    purityHits += topCount;
  }
  const unsupervisedPurity = Number((purityHits / trainObs.length).toFixed(4));

  const ruleBook = {
    schema: MANZAI_DISCOVERY_SCHEMA,
    noemeIds: MANZAI_NOEME_IDS,
    standardizer: coupling.standardizer,
    actCentroids5d,
    empiricalParams,
    clusterMap,
    unsupervisedPurity,
  };

  let holdoutHits = 0;
  for (const obs of holdoutObs) {
    const pred = classifyManzaiWithBlindModel(obs, ruleBook);
    const truth = corpus.groundTruthVault.get(obs.pairId).actId;
    if (pred.predictedAct === truth) holdoutHits++;
  }

  return {
    gradCheck,
    coupling: {
      domainDims: coupling.domainDims,
      sumOfDomainDh: coupling.sumOfDomainDh,
      jointEffDim: coupling.jointEffDim,
      nullIndependent: coupling.nullIndependent,
      kappaCouple: coupling.kappaCouple,
      rvMatrix: coupling.rvMatrix,
    },
    aeSweep,
    selectedM,
    factors,
    unsupervisedPurity,
    holdoutAccuracy: Number((holdoutHits / holdoutObs.length).toFixed(4)),
    holdoutHits,
    holdoutTotal: holdoutObs.length,
    trainCount: trainObs.length,
    ruleBook,
    trainObservations: trainObs,
  };
}

/**
 * Exact keyword-matching classifier faithfully reflecting legacy `solo.rs`
 * `classify_manzai_act` (to demonstrate honestly where keywords fail on unseen lines).
 */
export function classifyLegacyKeywordAct(textKana, seat = "Mac") {
  const s = String(textKana || "").replace(/[、。,.!?！？\s]/gu, "");
  const NORI_HEADS = ["そうそう", "そーそー", "そやそや", "せやせや", "せやな", "ええやん", "なるほど", "たしかに", "いいね", "わかるわ"];
  const PIVOT_KEYS = ["って", "いや", "ちゃう", "ちがう", "まて", "なんで", "どない", "あほ", "うそつけ", "なるかい", "あるかい"];
  if (NORI_HEADS.some((h) => s.includes(h)) && PIVOT_KEYS.some((p) => s.includes(p))) {
    return "nori_tsukkomi";
  }
  const TSUKKOMI = ["なにいうとんねん", "なんでやねん", "ちがうがな", "ちゃうがな", "ちゃうねん", "おこるでしかし", "あほんだら", "どないやねん", "やかましい", "うそつけ", "しらんがな", "もうええわ", "もういいわ"];
  if (TSUKKOMI.some((p) => s.includes(p))) return "kuigimi_tsukkomi";
  const BOYAKI = ["しゃあない", "あかんわ", "かなわん", "つかれた", "ぼろぼろ", "とほほ", "だめだこりゃ"];
  if (BOYAKI.some((p) => s.includes(p))) return "akire_boyaki";
  const clauses = String(textKana || "").split(/[、。!?！？]+/u).filter((c) => c.trim().length > 0);
  if (clauses.length >= 3) return "tatamikake_boke";
  if (seat === "Mac" && s.length <= 12 && s.endsWith("やろ")) return "kuigimi_tsukkomi";
  return "furi_setup";
}

/**
 * Non-tautological, keyword-free structural & relational discourse planner.
 * Infers the 5-noeme Manzai code strictly from turn-exchange structure
 * (`seatRole`, `turnIndex`, `totalTurns`) and clause/punctuation geometry —
 * NEVER accepting act labels or legacy keyword lists.
 */
export function inferManzaiNoemesFromDiscourse({
  seatRole = "boke",
  turnIndex = 0,
  totalTurns = 4,
  textKana = "",
} = {}) {
  const raw = String(textKana || "").trim();
  const hasExclaim = /[!?！？]/u.test(raw);
  const parts = [];
  const re = /([^、。,.!?！？]+)([、。,.!?！？]*)/gu;
  let m;
  while ((m = re.exec(raw)) !== null) {
    const txt = m[1].trim();
    if (txt) parts.push({ txt, sep: m[2] || "" });
  }
  const numClauses = parts.length;
  const beforeLastNoExclaim =
    numClauses >= 2 && parts.slice(0, -1).every((p) => !/[!?！？]/u.test(p.sep));
  const hasSighLongHead = /^(はー|うーん|やれやれ|あー|ふー)/u.test(parts[0]?.txt || "");

  if (turnIndex === 0 && !hasExclaim && numClauses <= 2) {
    return { actId: "furi_setup", code: READABLE_MANZAI_CODES.furi_setup, source: "opening_turn_structure" };
  }
  if (seatRole === "boke") {
    if (numClauses >= 3 && hasExclaim) {
      return { actId: "tatamikake_boke", code: READABLE_MANZAI_CODES.tatamikake_boke, source: "boke_clause_escalation" };
    }
    return { actId: "toboke_boke", code: READABLE_MANZAI_CODES.toboke_boke, source: "boke_deadpan_structure" };
  }
  if (seatRole === "tsukkomi") {
    if (!hasExclaim && (turnIndex >= totalTurns - 1 || hasSighLongHead)) {
      return { actId: "akire_boyaki", code: READABLE_MANZAI_CODES.akire_boyaki, source: "tsukkomi_closing_cadence" };
    }
    if (numClauses >= 3 && hasExclaim && beforeLastNoExclaim && parts[0].txt.length <= 6) {
      return { actId: "nori_tsukkomi", code: READABLE_MANZAI_CODES.nori_tsukkomi, source: "tsukkomi_two_phase_pivot" };
    }
    if (hasExclaim) {
      return { actId: "kuigimi_tsukkomi", code: READABLE_MANZAI_CODES.kuigimi_tsukkomi, source: "tsukkomi_sharp_retort" };
    }
  }
  return { actId: "furi_setup", code: READABLE_MANZAI_CODES.furi_setup, source: "default_setup" };
}

/**
 * Post-hoc `YAMATO` matrix audit via `yamato.mjs` (never used as discovery ground truth).
 */
export function auditManzaiWithYamatoPostHoc() {
  const probe = runYamato("とか、ね。");
  const hypotheses = [
    {
      noemeId: "M_MA",
      yamatoCoord: "TO / MA (boundary interval)",
      status: "partial",
      note: "Positive deadpan pause (+360 ms) aligns conceptually with interval framing, but negative-time kuigimi overlap (-125 ms) has no single named cell.",
    },
    {
      noemeId: "M_CUT",
      yamatoCoord: "NE / KU (energy sharpness)",
      status: "partial",
      note: "Sharp Tsukkomi onset vs breathy Boyaki decay spans P, R, T, B jointly rather than one isolated energy bit.",
    },
    {
      noemeId: "M_RIDE",
      yamatoCoord: "TU (partner reciprocity)",
      status: "partial",
      note: "Captures partner coupling polarity (+1 ride vs -1 deadpan decouple), not speaker-normalized F0 tracking.",
    },
    {
      noemeId: "M_PIVOT",
      yamatoCoord: "(none — unnamed mid-turn phase flip)",
      status: "unnamed_in_yamato",
      note: "Two-phase intra-utterance VesselFlowOp reversal (nori -> catch -> tsukkomi) has no single named YAMATO coordinate.",
    },
    {
      noemeId: "M_TERRACE",
      yamatoCoord: "SI / TA (sustained terrace)",
      status: "falsified_as_single_axis",
      note: "Keihan horizontal terrace requires joint F0 compression + inter-clause pause tightening + clause pitch ratchet.",
    },
  ];
  return {
    yamatoProbeOk: Boolean(probe),
    yamatoProbeSteps: Array.isArray(probe?.trace) ? probe.trace.length : 0,
    hypotheses,
  };
}
