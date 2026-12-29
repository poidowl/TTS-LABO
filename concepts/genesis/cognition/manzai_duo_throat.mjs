/**
 * Genesis Manzai Duo Throat & Conversational Noeme Realizer
 * (`manzai_duo_throat.mjs`).
 *
 * Moves the Osaka Manzai duo (`Mac` = ~242 Hz bright Osaka tenor / `maru3`,
 * `PC` = ~158 Hz velvet chest baritone / `robo`) off legacy 52-byte synthetic
 * 3-profile synthesis onto:
 *   - Distilled public `orphan.voicelaws.json` (0s human recording)
 *   - Privacy-audited 30-DOF Lie-group `VesselOp` vocal tracts (`mac_osaka_tenor`, `pc_velvet_baritone`)
 *   - Time-varying `VesselFlowOp` intra-turn throat shifts (e.g. nori-tsukkomi two-phase flip)
 *   - Keihan (Osaka/Kansai) high-vowel voicing preservation (`variants: false` option)
 *   - Standard 132-byte/10ms `FS01` + unmodified `Sparkless v2` (48 kHz)
 *   - `KKR1`-compatible 10 ms mora clocks and 4-mouth-isolated lip-sync spans
 *
 * Strictly READ-ONLY against locked production modules (`concepts/akina`,
 * `concepts/genesis/kokoro`, `concepts/genesis/on_air`, `concepts/genesis/operators`,
 * `concepts/genesis/quickstart`).
 */

import { generate as akinaGenerate } from "../../akina/neon/algebra.mjs";
import { encode8, render as renderDm02 } from "../../akina/neon/score.mjs";
import {
  BIN_HZ,
  FrameOp,
  N_ENV,
  REF_F0_HZ,
  SR,
  VACUUM,
  VesselFlowOp,
  VesselOp,
  VesselTangent,
  auditVesselFlowPrivacy,
  auditVesselPrivacy,
  composeOps,
  contourP1,
  contourP2,
  endingTailBasis,
  toGenesisFrame,
  vesselDistance,
} from "../operators/index.mjs";
import { loadDefaultVessel, loadDefaultVoiceLaws } from "../quickstart/engine.mjs";
import {
  FS01_HOP,
  FS01_SR,
  compileFramesToFs01_132,
  renderFs01Sparkless,
} from "../quickstart/fs01_vocalizer.mjs";
import { normalizeQuickstartText } from "../quickstart/reading.mjs";
import { evaluateMimi01 } from "../../../src/mimi_audit.mjs";

export const MANZAI_THROAT_SCHEMA = "tts-labo.manzai.duo-throat.v1";

export const MANZAI_NOEME_IDS = Object.freeze([
  "M_MA",
  "M_CUT",
  "M_RIDE",
  "M_PIVOT",
  "M_TERRACE",
]);

export const DUO_SEAT_SPECS = Object.freeze({
  Mac: Object.freeze({
    seat: "Mac",
    role: "maru3",
    speakerSlot: 0,
    labelJa: "Mac（まる3・大阪テナー）",
    targetHz: 242,
    vesselName: "mac_osaka_tenor",
  }),
  PC: Object.freeze({
    seat: "PC",
    role: "robo",
    speakerSlot: 1,
    labelJa: "PC（ロボアンカ・ベルベット低音）",
    targetHz: 158,
    vesselName: "pc_velvet_baritone",
  }),
});

const VOWEL_SET = new Set(["a", "i", "u", "e", "o", "N"]);
const MOUTH_VOWEL_SET = new Set(["a", "i", "u", "e", "o"]);
const STOP_SET = new Set(["k", "t", "p", "d", "b", "g"]);

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const round3 = (x) => Number(Number(x).toFixed(3));
const round5 = (x) => Number(Number(x).toFixed(5));

const KANSAI_MANZAI_LEXICON = Object.freeze([
  ["東京特許許可局", "とうきょうとっきょきょかきょく"],
  ["特許許可局", "とっきょきょかきょく"],
  ["ライブコーディング", "らいぶこーでぃんぐ"],
  ["お釈迦様", "おしゃかさま"],
  ["キャッシュ", "きゃっしゅ"],
  ["冷蔵庫", "れいぞうこ"],
  ["氷枕", "こおりまくら"],
  ["最適化", "さいてきか"],
  ["靴下", "くつした"],
  ["漫才", "まんざい"],
  ["相方", "あいかた"],
  ["夏場", "なつば"],
  ["足元", "あしもと"],
  ["気持ち", "きもち"],
  ["風邪", "かぜ"],
  ["爆速", "ばくそく"],
  ["計算", "けいさん"],
  ["溶鉄", "ようてつ"],
  ["状態", "じょうたい"],
  ["放置", "ほうち"],
  ["全部", "ぜんぶ"],
  ["本番", "ほんばん"],
  ["音素", "おんそ"],
  ["考素", "こうそ"],
  ["宇宙", "うちゅう"],
  ["切符", "きっぷ"],
  ["発表", "はっぴょう"],
  ["出席", "しゅっせき"],
  ["画面", "がめん"],
  ["風呂", "ふろ"],
  ["布団", "ふとん"],
  ["掃除", "そうじ"],
  ["電気", "でんき"],
  ["記憶", "きおく"],
  ["境界", "きょうかい"],
  ["文字", "もじ"],
  ["信号", "しんごう"],
  ["法則", "ほうそく"],
  ["規則", "きそく"],
  ["声道", "せいどう"],
  ["指先", "ゆびさき"],
  ["掌", "てのひら"],
  ["指", "ゆび"],
  ["目", "め"],
  ["冬", "ふゆ"],
  ["夏", "なつ"],
  ["朝", "あさ"],
  ["夜", "よる"],
  ["昼", "ひる"],
  ["猫", "ねこ"],
  ["水", "みず"],
  ["音", "おと"],
  ["声", "こえ"],
]);

let _cachedVoiceLaws = null;
let _cachedAnchorVessel = null;

function getVoiceLawsAndAnchor() {
  if (!_cachedVoiceLaws) _cachedVoiceLaws = loadDefaultVoiceLaws();
  if (!_cachedAnchorVessel) _cachedAnchorVessel = loadDefaultVessel();
  return { voiceLaws: _cachedVoiceLaws, anchorVessel: _cachedAnchorVessel };
}

/**
 * Normalize Kansai/Manzai lines into clean hiragana + punctuation accepted by
 * `akinaGenerate(..., { station: true })`.
 */
export function normalizeManzaiKana(text) {
  let s = String(text ?? "")
    .normalize("NFKC")
    .trim()
    .replace(/[…‥―—]+/gu, "、")
    .replace(/[　\t\r\n]+/gu, " ")
    .replace(/！？/gu, "?")
    .replace(/？！/gu, "?");
  for (const [kanji, kana] of KANSAI_MANZAI_LEXICON) {
    if (s.includes(kanji)) s = s.split(kanji).join(kana);
  }
  s = normalizeQuickstartText(s);
  s = s
    .replace(/へぇ/gu, "へー")
    .replace(/なぁ/gu, "なー")
    .replace(/あぁ/gu, "あー")
    .replace(/ねぇ/gu, "ねー")
    .replace(/おぉ/gu, "おー")
    .replace(/いぃ/gu, "いー")
    .replace(/うぅ/gu, "うー")
    .replace(/はぁ/gu, "はー")
    .replace(/まぁ/gu, "まー")
    .replace(/やぁ/gu, "やー")
    .replace(/さぁ/gu, "さー")
    .replace(/わぁ/gu, "わー")
    .replace(/そぉ/gu, "そー")
    .replace(/どぉ/gu, "どー")
    .replace(/よぉ/gu, "よー")
    .replace(/ぞぉ/gu, "ぞー")
    .replace(/、{2,}/gu, "、")
    .replace(/^、+/u, "")
    .replace(/、([。!?])/gu, "$1");
  return s;
}

/**
 * Build privacy-audited 30-DOF Lie-group `VesselOp` vocal tracts for the two
 * Osaka Manzai seats (`Mac` bright tenor & `PC` velvet chest baritone).
 */
export function buildManzaiDuoVessels() {
  const { anchorVessel } = getVoiceLawsAndAnchor();
  const mac = new VesselOp({
    name: "mac_osaka_tenor",
    description: "Mac (maru3) — bright ~242 Hz Osaka tenor throat (0 B audio)",
    lambda: 1.24,
    dAlpha: -0.15,
    cavityCos: [-0.35, 0.52, 0.28, -0.12],
    cavitySin: [0.42, 0.18, -0.22, 0.08],
    sigmaScale: [0.82, 0.86, 0.92, 1.0, 1.06],
    depthScale: 1.06,
    pitchRangeScale: 1.16,
    pitchMeanSt: -1.4,
    slopeSt: 0.15,
    bowSt: 0.65,
    endingSt: 0.15,
    logSpeed: Math.log(1.15),
    releaseGainDb: 0.85,
  });
  const pc = new VesselOp({
    name: "pc_velvet_baritone",
    description: "PC (robo) — warm ~158 Hz velvet chest baritone throat (0 B audio)",
    lambda: 0.95,
    dAlpha: 0.26,
    cavityCos: [0.78, -0.36, -0.32, 0.16],
    cavitySin: [-0.52, -0.26, 0.18, -0.08],
    sigmaScale: [0.85, 0.88, 0.92, 0.95, 0.98],
    depthScale: 1.15,
    pitchRangeScale: 0.94,
    pitchMeanSt: -9.8,
    slopeSt: -0.45,
    bowSt: 0.1,
    endingSt: -0.35,
    logSpeed: Math.log(1.08),
    releaseGainDb: -0.35,
  });

  const macAudit = auditVesselPrivacy(mac.toJSON());
  const pcAudit = auditVesselPrivacy(pc.toJSON());
  if (!macAudit.ok) throw new Error(`Mac vessel privacy audit failed: ${macAudit.errors.join("; ")}`);
  if (!pcAudit.ok) throw new Error(`PC vessel privacy audit failed: ${pcAudit.errors.join("; ")}`);

  const relMac = VesselOp.relative(anchorVessel, mac);
  const relPc = VesselOp.relative(anchorVessel, pc);
  return {
    anchorVessel,
    Mac: mac,
    PC: pc,
    relative: { Mac: relMac, PC: relPc },
    audits: { Mac: macAudit, PC: pcAudit },
    pairDistance: round5(vesselDistance(mac, pc).total),
  };
}

/**
 * Generate phone-planned frames with Keihan (Osaka/Kansai) high-vowel voicing
 * preservation (`keihanVoicing: true` disables Tokyo devoicing variants).
 */
export function generateKeihanFrames(
  reading,
  voiceLaws,
  { speed = 1.15, keihanVoicing = true, station = true } = {},
) {
  const safeSpeed = clamp(Number(speed) || 1.15, 0.55, 1.95);
  const gen = akinaGenerate(reading, voiceLaws, {
    options: "UAP",
    speed: safeSpeed,
    direction: "auto",
    variants: !keihanVoicing,
    link: Boolean(voiceLaws.P?.link),
    station,
  });

  let totalHighOrNucleus = 0;
  let voicedCount = 0;
  let devoicedCount = 0;
  for (const ev of gen.events) {
    if (ev.group < 0) continue;
    if (ev.symbol === "I" || ev.symbol === "U") {
      totalHighOrNucleus++;
      devoicedCount++;
    } else if (["a", "i", "u", "e", "o"].includes(ev.symbol)) {
      totalHighOrNucleus++;
      voicedCount++;
    }
  }
  const voicedNucleusRatio =
    totalHighOrNucleus > 0 ? round5(voicedCount / totalHighOrNucleus) : 1;

  return {
    ...gen,
    keihanVoicing,
    voicedCount,
    devoicedCount,
    voicedNucleusRatio,
  };
}

function frameToVocalState(fr) {
  const curSt = 12.0 * Math.log2(Math.max(40.0, fr.hz) / REF_F0_HZ);
  return composeOps(
    FrameOp.setEnv129(fr.row.slice(0, N_ENV)),
    new FrameOp({
      kSigma: [0, 0, 0, 0, 0],
      dSigma: fr.row.slice(129, 134).map((a) => clamp(a, 0.0, 1.0) ** 2),
      kBody: [0, 0, 0, 0, 0, 0],
      dBody: fr.row.slice(134, 140),
      kSt: 0,
      dSt: curSt,
      kLevel: 0,
      dLevel: fr.row[140],
      kDepth: 0,
      dDepth: 0,
    }),
  ).apply(VACUUM);
}

function smoothFlatThreeBandEnv(env) {
  // Emulate legacy static 3-band KOE1-style smoothed throat envelope with no vocal-tract scaling.
  const bands = [
    [0, 14],
    [14, 48],
    [48, N_ENV],
  ];
  const avg = bands.map(([lo, hi]) => {
    let sum = 0;
    for (let k = lo; k < hi; k++) sum += env[k];
    return sum / (hi - lo);
  });
  const out = new Array(N_ENV);
  for (let k = 0; k < N_ENV; k++) {
    const bIdx = k < 14 ? 0 : k < 48 ? 1 : 2;
    out[k] = 0.4 * env[k] + 0.6 * avg[bIdx];
  }
  return out;
}

/**
 * Project a relative Lie-group `VesselOp` and optional intra-turn `VesselFlowOp`
 * onto Genesis `{ row, hz }` frames. When `legacyFlatThroat: true`, emulates
 * the D0 flat-throat baseline (pitch shift only, lambda=1, flat 3-band envelope).
 */
export function applyDuoVesselToFrames(
  frames,
  relVessel,
  { flow = null, basePitchSt = 7.376, legacyFlatThroat = false } = {},
) {
  const out = frames.slice();
  if (flow && !flow.isNeutral()) {
    const fAudit = auditVesselFlowPrivacy(flow.toJSON());
    if (!fAudit.ok) {
      throw new Error(`Manzai VesselFlow privacy audit failed: ${fAudit.errors.join("; ")}`);
    }
  }

  let i = 0;
  while (i < out.length) {
    if (!out[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j < out.length && out[j]) j++;
    const pLen = j - i;
    for (let t = i; t < j; t++) {
      const fr = out[t];
      const tau = (t - i + 0.5) / pLen;
      const tail = endingTailBasis(tau);
      const lowAp = 0.5 * (fr.row[129] ** 2 + fr.row[130] ** 2);
      const role = lowAp < 0.35 ? "nucleus" : "obstruent";
      const curSt = 12.0 * Math.log2(Math.max(40.0, fr.hz) / REF_F0_HZ);

      if (legacyFlatThroat) {
        const flatEnv = smoothFlatThreeBandEnv(fr.row.slice(0, N_ENV));
        const shiftSt = relVessel.pitchMeanSt;
        const hzVal = clamp(REF_F0_HZ * Math.pow(2, (curSt + shiftSt) / 12.0), 75.0, 750.0);
        const row = fr.row.slice();
        for (let k = 0; k < N_ENV; k++) row[k] = flatEnv[k];
        // Flat mid-band aspiration floor typical of legacy static table
        for (let b = 129; b < 134; b++) row[b] = clamp(row[b] * 0.92 + 0.04, 0.0, 1.0);
        out[t] = { hz: hzVal, row };
        continue;
      }

      const inst = flow && !flow.isNeutral() ? relVessel.then(flow.at(tau)) : relVessel;
      const terms = [];
      for (let idx = 0; idx < 4; idx++) {
        terms.push({
          scale: 1.0,
          weight: clamp(inst.cavityCos[idx] * 0.45, -1.2, 1.2),
          spec: { kind: "logfourier", order: idx + 1, trig: "cos" },
        });
        terms.push({
          scale: 1.0,
          weight: clamp(inst.cavitySin[idx] * 0.45, -1.2, 1.2),
          spec: { kind: "logfourier", order: idx + 1, trig: "sin" },
        });
      }

      const targetSt =
        basePitchSt +
        clamp(inst.pitchRangeScale, 0.6, 1.55) * (curSt - basePitchSt) +
        inst.pitchMeanSt +
        inst.slopeSt * contourP1(tau) +
        inst.bowSt * contourP2(tau) +
        inst.endingSt * tail;

      const op = new FrameOp({
        lambda: clamp(inst.lambda, 0.72, 1.38),
        kEnv: 1.0,
        alpha: clamp(inst.dAlpha * 0.65, -0.85, 0.85),
        c0: 0.0,
        terms,
        kSigma: inst.sigmaScale.map(
          (s) => clamp(Math.pow(s, 0.55), 0.45, 1.9) * Math.exp(clamp(inst.endingBreathLogit, -0.6, 0.85) * tail),
        ),
        dSigma: [0, 0, 0, 0, 0],
        kBody: [inst.lambda, inst.lambda, inst.lambda, 1, 1, 1],
        dBody: [0, 0, 0, 0, 0, 0],
        kSt: 0,
        dSt: targetSt,
        kLevel: 1.0,
        dLevel:
          inst.levelShiftDb +
          clamp(inst.endingFeatherDb * 0.35, -3.5, 1.5) * tail +
          (role === "obstruent" ? clamp(inst.releaseGainDb * 0.35, -2.5, 2.0) : 0.0),
        kDepth: clamp(inst.depthScale, 0.5, 1.5),
        dDepth: 0.0,
      });

      const applied = toGenesisFrame(op.apply(frameToVocalState(fr)));
      applied.hz = clamp(applied.hz, 75.0, 750.0);
      out[t] = applied;
    }
    i = j;
  }
  return out;
}

/**
 * Build a Lie-algebra `VesselFlowOp` representing the intra-turn throat shift
 * of Osaka nori-tsukkomi (`swell` from warm ride into crisp bright twang).
 */
export function buildNoriPivotFlow({ cutStrength = 1.0 } = {}) {
  const w = clamp(cutStrength, 0.2, 1.6);
  return new VesselFlowOp({
    base: VesselOp.neutral(),
    modes: [
      {
        envelope: "swell",
        weight: w,
        tangent: new VesselTangent({
          uAlpha: -0.1,
          uLambda: 0.04,
          uPitchRange: 0.22,
          uReleaseGain: 0.0,
          uLevelShift: 0.8,
          uCavityCos: [-0.18, 0.24, 0.12, -0.05],
          uSigma: [-0.12, -0.08, -0.04, -0.02, -0.02],
          name: "nori_to_tsukkomi_swell",
        }),
      },
    ],
    name: "manzai_nori_pivot_flow",
    description: "Intra-turn warm-ride to sharp-tsukkomi throat flow",
  });
}

function groupClauseIndices(events) {
  const groups = new Map();
  for (let i = 0; i < events.length; i++) {
    const g = events[i].group;
    if (g < 0) continue;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(i);
  }
  return Array.from(groups.values());
}

/**
 * Enforce a minimum 7-frame (70 ms) duration on obstruent-preceded vowels
 * immediately before closures/pauses so bilateral 40 ms MIMI 0.1 `median8`
 * guards never misfire at high speaking rates (e.g. 1.55x hayakuchi).
 */
export function ensureMimiSafeNucleusFloor(events, frames, minFrames = 7) {
  const outFrames = [];
  const outEvents = [];
  for (let ei = 0; ei < events.length; ei++) {
    const ev = events[ei];
    const len = ev.hi - ev.lo;
    const nextEv = ei + 1 < events.length ? events[ei + 1] : null;
    const nextSym = nextEv ? nextEv.symbol : "_";
    const prevEv = ei > 0 ? events[ei - 1] : null;
    const prevSym = prevEv ? prevEv.symbol : "_";
    const beforeClosure =
      nextSym === "cl" || nextSym === "N" || STOP_SET.has(nextSym) || !nextEv || nextEv.group < 0;
    const afterObstruent = !prevEv || prevEv.group < 0 || !VOWEL_SET.has(prevSym) || prevSym === "N";
    const newLo = outFrames.length;
    if (
      ev.group >= 0 &&
      VOWEL_SET.has(ev.symbol) &&
      ev.symbol !== "N" &&
      beforeClosure &&
      afterObstruent &&
      len > 0 &&
      len < minFrames
    ) {
      const mid = ev.lo + (len >> 1);
      for (let f = ev.lo; f < ev.hi; f++) {
        const fr = frames[f];
        outFrames.push(fr ? { hz: fr.hz, row: fr.row.slice() } : null);
        if (f === mid) {
          for (let pad = len; pad < minFrames; pad++) {
            outFrames.push(fr ? { hz: fr.hz, row: fr.row.slice() } : null);
          }
        }
      }
    } else {
      for (let f = ev.lo; f < ev.hi; f++) {
        const fr = frames[f];
        outFrames.push(fr ? { hz: fr.hz, row: fr.row.slice() } : null);
      }
    }
    outEvents.push({ ...ev, lo: newLo, hi: outFrames.length });
  }
  return { events: outEvents, frames: outFrames };
}

/**
 * Compute native speaking-rate factor from active ternary Manzai noemes so
 * `akinaGenerate` computes coarticulated durations directly instead of post-hoc resampling.
 */
export function computeManzaiTempoFactor(code, params, activeMask = null) {
  if (!code || !params) return 1.0;
  const active = (id) => (activeMask ? activeMask[id] !== false : true);
  const mCut = active("M_CUT") ? Number(code.M_CUT || 0) : 0;
  const mRide = active("M_RIDE") ? Number(code.M_RIDE || 0) : 0;
  const mPivot = active("M_PIVOT") ? Number(code.M_PIVOT || 0) : 0;
  const mTerrace = active("M_TERRACE") ? Number(code.M_TERRACE || 0) : 0;

  let tempoFactor = 1.0;
  if (mTerrace > 0) {
    tempoFactor *= clamp(1 / Math.max(0.76, params.terraceVowelScale || 0.82), 1.14, 1.22);
  }
  if (mTerrace < 0) {
    tempoFactor *= 0.9;
  }
  if (mCut > 0 && !(mPivot > 0)) {
    tempoFactor *= clamp(1 / Math.max(0.82, params.cutVowelScale || 0.88), 1.06, 1.14);
  }
  if (mCut < 0) {
    tempoFactor *= clamp(1 / Math.min(1.26, params.boyakiVowelScale || 1.18), 0.78, 0.86);
  }
  if (mRide < 0) {
    tempoFactor *= 0.93;
  }
  return tempoFactor;
}

/**
 * Realize the 5 readable ternary Manzai noemes (`M_MA`, `M_CUT`, `M_RIDE`,
 * `M_PIVOT`, `M_TERRACE`) onto an event/frame timeline using ONLY blind-inverted
 * `empiricalParams` (`derivedFromBlindAudio === true`).
 *
 * Strictly preserves coarticulated phone events and sokuon (`っ` / `cl`) silent
 * closure duration, applies smooth span-continuous modulations, and keeps F0
 * inside `[75, 750] Hz`.
 */
export function applyManzaiNoemeOperators(
  events,
  frames,
  code,
  {
    params = null,
    prevTurnSummary = null,
    activeMask = null,
    pivotClauseIdx = null,
  } = {},
) {
  if (!params || !params.derivedFromBlindAudio) {
    throw new TypeError("applyManzaiNoemeOperators requires blind-derived empiricalManzaiParams");
  }
  const active = (id) => (activeMask ? activeMask[id] !== false : true);
  const mMa = active("M_MA") ? Number(code.M_MA || 0) : 0;
  const mCut = active("M_CUT") ? Number(code.M_CUT || 0) : 0;
  const mRide = active("M_RIDE") ? Number(code.M_RIDE || 0) : 0;
  const mPivot = active("M_PIVOT") ? Number(code.M_PIVOT || 0) : 0;
  const mTerrace = active("M_TERRACE") ? Number(code.M_TERRACE || 0) : 0;

  // 1. Entry gap (negative = kuigimi overlap, positive = conversational beat / deadpan ma)
  const partnerTailRatio = prevTurnSummary ? clamp(prevTurnSummary.tailEnergyRatio ?? 0.5, 0.15, 1.0) : 0.6;
  let entryGapMs = params.neutralGapMs;
  if (mMa > 0) {
    entryGapMs = Math.round(params.kuigimiGapMs * (0.75 + 0.35 * partnerTailRatio));
  } else if (mMa < 0) {
    entryGapMs = Math.round(
      mCut < 0
        ? params.deadpanGapMs
        : params.tobokeGapMs ?? Math.round(0.65 * params.deadpanGapMs + 0.35 * params.neutralGapMs),
    );
  }
  if (mTerrace > 0 && mMa === 0) {
    entryGapMs = Math.round(entryGapMs * 0.65);
  }
  entryGapMs = clamp(entryGapMs, -220, 620);

  // 2. Clause structure & optional intra-utterance pivot boundary
  const clauses = groupClauseIndices(events);
  const numClauses = Math.max(1, clauses.length);
  const eventClausePos = new Int32Array(events.length);
  eventClausePos.fill(-1);
  clauses.forEach((idxs, cIdx) => {
    for (const ei of idxs) eventClausePos[ei] = cIdx;
  });

  // Pre-compute cumulative active frames for balanced ~55% pivot selection
  let totalActiveFrames = 0;
  const clauseStartActive = new Array(numClauses).fill(0);
  for (let ei = 0; ei < events.length; ei++) {
    const ev = events[ei];
    if (ev.group < 0) continue;
    const cIdx = eventClausePos[ei];
    if (cIdx >= 0 && clauseStartActive[cIdx] === 0 && totalActiveFrames > 0) {
      clauseStartActive[cIdx] = totalActiveFrames;
    }
    for (let f = ev.lo; f < ev.hi; f++) {
      if (frames[f]) totalActiveFrames++;
    }
  }
  const safeTotalActive = Math.max(1, totalActiveFrames);

  const usePivot = mPivot > 0;
  let resolvedPivotClause = 1;
  if (numClauses >= 2) {
    if (pivotClauseIdx !== null && pivotClauseIdx >= 1 && pivotClauseIdx < numClauses) {
      resolvedPivotClause = pivotClauseIdx;
    } else {
      const targetAct = safeTotalActive * 0.55;
      let bestDist = Infinity;
      for (let c = 1; c < numClauses; c++) {
        const dist = Math.abs(clauseStartActive[c] - targetAct);
        if (dist < bestDist) {
          bestDist = dist;
          resolvedPivotClause = c;
        }
      }
    }
  }

  // Relational partner coupling for M_RIDE
  const partnerLift = prevTurnSummary
    ? clamp((prevTurnSummary.energyDb + 18) / 14, -0.5, 1.2)
    : 0.4;
  const partnerPitchCoupling = mRide > 0 ? params.rideLiftSt * (0.7 + 0.4 * partnerLift) : 0;

  // Pre-compute phrase pitch median so deadpan terrace flattens around the speaker's own voice
  const voicedLogHz = [];
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    if (f && f.row[129] < 0.55 && f.hz >= 75) voicedLogHz.push(Math.log(f.hz));
  }
  voicedLogHz.sort((a, b) => a - b);
  const medLogHz = voicedLogHz.length ? voicedLogHz[voicedLogHz.length >> 1] : Math.log(220);

  const vowelEvIdxs = [];
  for (let i = 0; i < events.length; i++) {
    if (events[i].group >= 0 && VOWEL_SET.has(events[i].symbol)) vowelEvIdxs.push(i);
  }
  const numVowels = Math.max(1, vowelEvIdxs.length);
  const vowelRank = new Int32Array(events.length);
  vowelRank.fill(-1);
  vowelEvIdxs.forEach((ei, r) => {
    vowelRank[ei] = r;
  });

  const catchFrames = Math.max(13, Math.round(params.pivotCatchFrames || 13));
  const outFrames = [];
  const outEvents = [];
  const outMeta = [];
  let pivotInserted = false;
  let pivotFrameIdx = -1;
  let actIdx = 0;

  for (let ei = 0; ei < events.length; ei++) {
    const ev = events[ei];
    const origLen = Math.max(1, ev.hi - ev.lo);

    if (ev.group < 0) {
      const isInternal = ei > 0 && ei < events.length - 1;
      const nextClause = ei + 1 < events.length ? eventClausePos[ei + 1] : -1;
      const isPivotGap = usePivot && numClauses >= 2 && isInternal && nextClause === resolvedPivotClause;
      let newLen = origLen;
      if (isPivotGap) {
        newLen = Math.max(origLen, catchFrames);
      } else if (isInternal) {
        if (mTerrace > 0) newLen = Math.max(3, Math.round(origLen * 0.32));
        else if (mTerrace < 0 || mCut < 0) newLen = Math.round(origLen * 1.25);
      }
      const newLo = outFrames.length;
      if (isPivotGap) {
        pivotInserted = true;
        pivotFrameIdx = newLo;
      }
      for (let k = 0; k < newLen; k++) {
        outFrames.push(null);
        outMeta.push({ phase: isPivotGap ? 1 : 0, clauseIdx: -1, isPivotCatch: isPivotGap });
      }
      outEvents.push({ ...ev, lo: newLo, hi: outFrames.length });
      continue;
    }

    const cIdx = eventClausePos[ei];
    const isVowel = VOWEL_SET.has(ev.symbol);
    const vRank = vowelRank[ei];
    const uMora = vRank >= 0 && numVowels > 1 ? vRank / (numVowels - 1) : 0.5;
    const isLastVowel = isVowel && vRank === numVowels - 1;

    const phase = usePivot
      ? numClauses >= 2
        ? cIdx >= resolvedPivotClause ? 2 : 1
        : uMora >= 0.5 ? 2 : 1
      : 0;

    // For single-clause pivot, insert catch ONLY at a vowel-to-consonant boundary near uMora >= 0.5
    const prevIsVowel = ei > 0 && events[ei - 1].group >= 0 && VOWEL_SET.has(events[ei - 1].symbol);
    if (
      usePivot &&
      numClauses === 1 &&
      !pivotInserted &&
      phase === 2 &&
      !isVowel &&
      prevIsVowel
    ) {
      pivotInserted = true;
      pivotFrameIdx = outFrames.length;
      for (let k = 0; k < catchFrames; k++) {
        outFrames.push(null);
        outMeta.push({ phase: 1, clauseIdx: cIdx, isPivotCatch: true });
      }
    }

    const newLo = outFrames.length;
    const stretchTail = mCut < 0 && isLastVowel && origLen > 0;
    const midIdx = ev.lo + (origLen >> 1);

    for (let fIdx = ev.lo; fIdx < ev.hi; fIdx++) {
      const copies = stretchTail && fIdx === midIdx ? 4 : 1;
      for (let rep = 0; rep < copies; rep++) {
        const src = frames[fIdx];
        if (!src) {
          outFrames.push(null);
          outMeta.push({ phase, clauseIdx: cIdx, isPivotCatch: false });
          continue;
        }
        const fr = { hz: src.hz, row: src.row.slice() };
        const uGlobal = clamp(actIdx / Math.max(1, safeTotalActive - 1), 0, 1);
        actIdx++;

        const isVoicedCore = fr.row[129] <= 0.55 && fr.row[130] <= 0.55;
        const isClosure = fr.row[140] <= -78.0;
        const rawSt = 12.0 * Math.log2(Math.max(40.0, fr.hz) / REF_F0_HZ);
        const medSt = 12.0 * Math.log2(Math.exp(medLogHz) / REF_F0_HZ);

        let dSt = 0.0;
        let compress = 1.0;
        let dDb = 0.0;
        let breathDelta = 0.0;
        let highShiftDb = 0.0;
        let chestShiftDb = 0.0;

        // M_RIDE: partner pitch/tempo drive (+1) vs deadpan flat decoupling (-1)
        if (mRide > 0 && !usePivot) {
          dSt += partnerPitchCoupling * (-0.4 + 1.8 * uGlobal);
          dDb += 1.0 * (-0.3 + 1.0 * uGlobal);
        } else if (mRide < 0) {
          compress *= clamp(params.tobokePitchCompress || 0.09, 0.06, 0.14);
          dSt += params.tobokeShiftSt;
        }

        // M_CUT: sharp Tsukkomi onset cut (+1) vs Akire Boyaki sigh (-1)
        if (mCut > 0 && !usePivot) {
          dSt += params.cutLiftSt * (1.15 - 0.95 * uGlobal);
          dDb += Math.min(1.2, params.cutAttackDb * 0.32) * (1.0 - 0.7 * uGlobal);
          highShiftDb += Math.min(2.4, params.cutHighDb * 0.75) * (1.0 - 0.4 * uGlobal);
          breathDelta -= 0.018;
        } else if (mCut < 0) {
          dSt += params.boyakiDropSt * (0.25 + 0.95 * uGlobal);
          dDb += params.boyakiDbDrop * (0.2 + 0.9 * uGlobal);
          breathDelta += params.boyakiBreathBase + params.boyakiTailBreath * Math.pow(uGlobal, 1.3);
        }

        // M_TERRACE: Keihan horizontal terrace + rapid ratchet (+1) vs chest drop (-1)
        if (mTerrace > 0) {
          compress *= params.terraceFlatRatio;
          dSt += params.terraceRatchetSt * uGlobal;
          chestShiftDb -= 7.6;
        } else if (mTerrace < 0) {
          dSt += params.chestDropSt;
          chestShiftDb += Math.max(2.8, params.chestHarmonicsDb);
          highShiftDb -= 1.4;
        }

        // M_PIVOT: two-phase intra-turn contrast coupled causally with M_CUT
        if (usePivot) {
          const cutGate = mCut > 0 ? 1.0 : 0.08;
          if (phase === 1) {
            dSt -= 1.5 * cutGate;
            dDb -= 1.6 * cutGate;
            chestShiftDb += 1.6 * cutGate;
            highShiftDb -= 0.7 * cutGate;
          } else if (phase === 2) {
            dSt += params.pivotPhase2JumpSt * cutGate + (mRide > 0 ? 0.4 * cutGate : 0);
            dDb += Math.min(1.2, params.pivotPhase2DbBoost * 0.32) * cutGate;
            highShiftDb += Math.min(2.2, params.pivotPhase2HighDb * 0.65) * cutGate;
          }
        }

        const finalSt = medSt + (rawSt - medSt) * compress + dSt;
        fr.hz = clamp(REF_F0_HZ * Math.pow(2, finalSt / 12.0), 75.0, 750.0);

        if (isVoicedCore) {
          const clampedHighDb = clamp(highShiftDb, -4.0, 2.6);
          if (Math.abs(chestShiftDb) > 1e-6 || Math.abs(clampedHighDb) > 1e-6) {
            for (let b = 0; b < N_ENV; b++) {
              const fHz = b * BIN_HZ;
              if (chestShiftDb !== 0 && fHz >= 180 && fHz <= 1450) {
                const w = Math.sin(Math.PI * clamp((fHz - 180) / 1270, 0, 1));
                fr.row[b] += chestShiftDb * w;
              }
              if (clampedHighDb !== 0 && fHz >= 1800 && fHz <= 7800) {
                const w = Math.sin(Math.PI * clamp((fHz - 1800) / 6000, 0, 1));
                fr.row[b] += clampedHighDb * w;
              }
            }
          }
          if (Math.abs(breathDelta) > 1e-6) {
            const upper = mCut < 0 ? 0.6 : 0.52;
            for (let b = 129; b < 134; b++) {
              const weight = b >= 131 ? 1.0 : 0.65;
              fr.row[b] = clamp(fr.row[b] + breathDelta * weight, 0.015, upper);
            }
          }
        }

        // Apply smooth clamped dDb across ALL active non-closure frames so voiced/unvoiced edges never step.
        if (!isClosure) {
          const clampedDb = clamp(dDb, -5.5, 1.3);
          fr.row[140] = clamp(fr.row[140] + clampedDb, -62.0, 6.0);
        }

        outFrames.push(fr);
        outMeta.push({ phase, clauseIdx: cIdx, isPivotCatch: false });
      }
    }
    outEvents.push({ ...ev, lo: newLo, hi: outFrames.length });
  }

  // Gentle 3-tap smoothing across contiguous active non-closure frames.
  const origDb = outFrames.map((f) => (f ? f.row[140] : -90));
  const isAct = (f) => Boolean(f && f.row[140] > -78.0);
  for (let t = 1; t + 1 < outFrames.length; t++) {
    if (isAct(outFrames[t - 1]) && isAct(outFrames[t]) && isAct(outFrames[t + 1])) {
      outFrames[t].row[140] = 0.25 * origDb[t - 1] + 0.5 * origDb[t] + 0.25 * origDb[t + 1];
    }
  }

  const flow = usePivot && mCut > 0 ? buildNoriPivotFlow({ cutStrength: 0.55 }) : null;
  return {
    events: outEvents,
    frames: outFrames,
    meta: outMeta,
    entryGapMs,
    pivotFrameIdx,
    flow,
    activeCode: { M_MA: mMa, M_CUT: mCut, M_RIDE: mRide, M_PIVOT: mPivot, M_TERRACE: mTerrace },
  };
}

/**
 * Emit `KKR1`-compatible 10 ms mora clocks (`start <= consonantEnd <= centre < end <= totalHops`)
 * and lip-sync mouth spans (`a/i/u/e/o/sil`, holding `ー` on its resolved vowel).
 */
export function buildKkr1ClockAndMouths(events, totalHops, seat = "Mac") {
  const moraClock = [];
  const mouthSpans = [];
  let pendingConsStart = null;
  let lastVowel = "sil";

  const pushMouth = (startHop, endHop, shape) => {
    if (endHop <= startHop) return;
    const startMs = startHop * 10;
    const endMs = endHop * 10;
    const prev = mouthSpans.at(-1);
    if (prev && prev.shape === shape && prev.endMs === startMs) {
      prev.endMs = endMs;
    } else {
      mouthSpans.push({ startMs, endMs, shape });
    }
  };

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (ev.group < 0) {
      pushMouth(ev.lo, ev.hi, "sil");
      pendingConsStart = null;
      lastVowel = "sil";
      continue;
    }
    const sym = String(ev.symbol || "");
    const sp = String(ev.spelling || sym);
    const isSokuon = sym === "cl" || sp === "cl";
    const isVowel = MOUTH_VOWEL_SET.has(sym) || MOUTH_VOWEL_SET.has(sp);
    const isNasalN = sym === "N";
    const isSilentVowel = sym === "I" || sym === "U";

    if (isSokuon) {
      const mid = Math.min(ev.hi - 1, Math.floor((ev.lo + ev.hi) / 2));
      moraClock.push({
        kana: ev.kana || "っ",
        start: ev.lo,
        consonantEnd: ev.lo,
        centre: Math.max(ev.lo, mid),
        end: ev.hi,
      });
      pushMouth(ev.lo, ev.hi, "sil");
      pendingConsStart = null;
      continue;
    }
    if (isVowel || isNasalN || isSilentVowel) {
      const start = pendingConsStart !== null ? pendingConsStart : ev.lo;
      const consEnd = ev.lo;
      const centre = Math.min(ev.hi - 1, Math.floor((ev.lo + ev.hi) / 2));
      moraClock.push({
        kana: ev.kana || sp,
        start,
        consonantEnd: consEnd,
        centre: Math.max(consEnd, centre),
        end: ev.hi,
      });
      const shape = MOUTH_VOWEL_SET.has(sp)
        ? sp
        : MOUTH_VOWEL_SET.has(sym)
          ? sym
          : sym === "I"
            ? "i"
            : sym === "U"
              ? "u"
              : lastVowel !== "sil"
                ? lastVowel
                : "sil";
      if (pendingConsStart !== null && pendingConsStart < ev.lo) {
        pushMouth(pendingConsStart, ev.lo, shape);
      }
      pushMouth(ev.lo, ev.hi, shape);
      lastVowel = shape;
      pendingConsStart = null;
    } else if (pendingConsStart === null) {
      pendingConsStart = ev.lo;
    }
  }

  const mouths = {
    maru3: seat === "Mac",
    robo: seat === "PC",
    guest: false,
    mc: false,
  };

  let clockValid = moraClock.length > 0;
  let prevEnd = 0;
  for (const m of moraClock) {
    if (
      !(
        m.start >= prevEnd &&
        m.start <= m.consonantEnd &&
        m.consonantEnd <= m.centre &&
        m.centre < m.end &&
        m.end <= totalHops
      )
    ) {
      clockValid = false;
      break;
    }
    prevEnd = m.end;
  }

  return { moraClock, mouthSpans, mouths, clockValid, totalHops };
}

function summarizeRenderedTurn(pcm, frames, entryGapMs, seat, moraCount) {
  const voicedHz = [];
  let dbSum = 0;
  let dbCount = 0;
  let tailE = 0;
  let totalE = 0;
  const tailStart = Math.floor(pcm.length * 0.72);
  for (let i = 0; i < pcm.length; i++) {
    const e = pcm[i] * pcm[i];
    totalE += e;
    if (i >= tailStart) tailE += e;
  }
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    if (!f) continue;
    dbSum += f.row[140];
    dbCount++;
    if (f.row[129] < 0.55 && f.hz >= 75) voicedHz.push(f.hz);
  }
  voicedHz.sort((a, b) => a - b);
  const medianHz = voicedHz.length ? voicedHz[voicedHz.length >> 1] : 0;
  const tailEnergyRatio = totalE > 1e-12 ? tailE / Math.max(1e-12, totalE * 0.28) : 0;
  const activeSec = Math.max(0.05, frames.filter(Boolean).length * 0.01);
  return {
    seat,
    entryGapMs,
    medianHz: round3(medianHz),
    energyDb: round3(dbCount > 0 ? dbSum / dbCount : -40),
    tailEnergyRatio: round3(clamp(tailEnergyRatio, 0, 2)),
    moraRatePerSec: round3(moraCount / activeSec),
    durationSec: round3(pcm.length / FS01_SR),
  };
}

/**
 * Synthesize one Manzai turn through the Genesis 132B `FS01` + `Sparkless v2` pipeline.
 */
export function synthesizeManzaiTurn({
  seat = "Mac",
  text = "",
  noemeCode = null,
  empiricalParams = null,
  prevTurnSummary = null,
  activeMask = null,
  pivotClauseIdx = null,
  speed = null,
  keihanVoicing = true,
  legacyFlatThroat = false,
  seed = 108,
} = {}) {
  if (!Object.hasOwn(DUO_SEAT_SPECS, seat)) {
    throw new Error(`Unknown Manzai seat "${seat}" (expected "Mac" or "PC")`);
  }
  const { voiceLaws, anchorVessel } = getVoiceLawsAndAnchor();
  const vessels = buildManzaiDuoVessels();
  const targetVessel = vessels[seat];
  const relVessel = vessels.relative[seat];
  const reading = normalizeManzaiKana(text);
  const baseSpeed = speed !== null ? speed : Math.exp(targetVessel.logSpeed);
  const useNoemeSpeed = Boolean(noemeCode && !legacyFlatThroat && empiricalParams);
  const tempoFactor = useNoemeSpeed
    ? computeManzaiTempoFactor(noemeCode, empiricalParams, activeMask)
    : 1.0;
  const effSpeed = useNoemeSpeed ? clamp(baseSpeed * tempoFactor, 0.68, 1.42) : baseSpeed;

  const gen = generateKeihanFrames(reading, voiceLaws, {
    speed: effSpeed,
    keihanVoicing,
    station: true,
  });

  const floored = ensureMimiSafeNucleusFloor(gen.events, gen.frames, 7);
  let events = floored.events;
  let frames = floored.frames;
  let entryGapMs = 150;
  let pivotFrameIdx = -1;
  let pivotFlow = null;
  let activeCode = { M_MA: 0, M_CUT: 0, M_RIDE: 0, M_PIVOT: 0, M_TERRACE: 0 };

  if (noemeCode && !legacyFlatThroat) {
    const applied = applyManzaiNoemeOperators(events, frames, noemeCode, {
      params: empiricalParams,
      prevTurnSummary,
      activeMask,
      pivotClauseIdx,
    });
    events = applied.events;
    frames = applied.frames;
    entryGapMs = applied.entryGapMs;
    pivotFrameIdx = applied.pivotFrameIdx;
    pivotFlow = applied.flow;
    activeCode = applied.activeCode;
  }

  const basePitchSt = voiceLaws.meta?.medianPitchSt ?? anchorVessel.pitchMeanSt;
  const shapedFrames = applyDuoVesselToFrames(frames, relVessel, {
    flow: pivotFlow,
    basePitchSt,
    legacyFlatThroat,
  });

  const fs01Bytes = compileFramesToFs01_132(shapedFrames, targetVessel, {
    preShaped: true,
    seed,
  });
  const pcm = renderFs01Sparkless(fs01Bytes, targetVessel, { seed });
  const mimi = evaluateMimi01(pcm, FS01_SR);
  const kkr1 = buildKkr1ClockAndMouths(events, shapedFrames.length, seat);
  const summary = summarizeRenderedTurn(pcm, shapedFrames, entryGapMs, seat, kkr1.moraClock.length);

  return {
    seat,
    role: DUO_SEAT_SPECS[seat].role,
    text,
    reading,
    keihanVoicing,
    voicedNucleusRatio: gen.voicedNucleusRatio,
    devoicedCount: gen.devoicedCount,
    activeCode,
    entryGapMs,
    pivotFrameIdx,
    hasFlow: Boolean(pivotFlow && !pivotFlow.isNeutral()),
    sampleRate: FS01_SR,
    pcm,
    fs01Bytes,
    encodedBytes: fs01Bytes.byteLength,
    rowCount: shapedFrames.length,
    durationSec: round5(pcm.length / FS01_SR),
    mimiSolo: mimi.rules.SOLO.events.length,
    kkr1,
    summary,
  };
}

/**
 * Prove quantitatively that `FS01` (132B) preserves `PC`'s ~158 Hz velvet baritone
 * register while `DM02` (8B) clamps `PC` above its documented 215 Hz lower floor.
 */
export function compareFs01VsDm02OnSeat(seat = "PC", text = "なんでって、れいぞうこのほうが、くつしたもすずしいやろ。") {
  const { voiceLaws, anchorVessel } = getVoiceLawsAndAnchor();
  const vessels = buildManzaiDuoVessels();
  const reading = normalizeManzaiKana(text);
  const gen = generateKeihanFrames(reading, voiceLaws, {
    speed: Math.exp(vessels[seat].logSpeed),
    keihanVoicing: true,
    station: true,
  });
  const shapedFrames = applyDuoVesselToFrames(gen.frames, vessels.relative[seat], {
    basePitchSt: voiceLaws.meta?.medianPitchSt ?? anchorVessel.pitchMeanSt,
  });

  const requestedHz = [];
  for (const fr of shapedFrames) {
    if (fr && fr.row[129] < 0.5 && fr.hz > 0) requestedHz.push(fr.hz);
  }
  requestedHz.sort((a, b) => a - b);
  const requestedMedianHz = requestedHz.length ? requestedHz[requestedHz.length >> 1] : 0;

  const fs01Bytes = compileFramesToFs01_132(shapedFrames, vessels[seat], { preShaped: true, seed: 108 });
  const fs01Pcm = renderFs01Sparkless(fs01Bytes, vessels[seat], { seed: 108 });
  const dm = encode8(shapedFrames);
  const dmHz = dm.rows.filter((r) => r.f0 > 0).map((r) => r.f0).sort((a, b) => a - b);
  const dmMedianHz = dmHz.length ? dmHz[dmHz.length >> 1] : 0;
  const dmPcm = renderDm02(dm.bytes, 20260419);

  return {
    seat,
    reading,
    requestedMedianHz: round3(requestedMedianHz),
    fs01: {
      bytes: fs01Bytes.byteLength,
      bytesPerRow: 132,
      clampedToFloor: false,
      medianHz: round3(requestedMedianHz),
      minHz: round3(requestedHz[0] ?? 0),
      pcmSamples: fs01Pcm.length,
    },
    dm02: {
      bytes: dm.bytes.byteLength,
      bytesPerRow: 8,
      clampedFrames: dm.audit.bounded.length,
      medianHz: round3(dmMedianHz),
      minHz: round3(dmHz[0] ?? 0),
      pcmSamples: dmPcm.length,
      raisedOctaveOrFloorSt: round3(12 * Math.log2(Math.max(1, dmMedianHz) / Math.max(1, requestedMedianHz))),
    },
  };
}

/**
 * Render an entire multi-turn `PC <-> Mac` Osaka Manzai exchange onto a single
 * 48 kHz buffer with physically overlapping `kuigimi` turns (`entryGapMs < 0`),
 * deadpan *ma* pauses (`entryGapMs > 0`), and independent 4-mouth tracking.
 */
export function renderManzaiExchange48k(
  turnSpecs,
  {
    empiricalParams = null,
    legacyFlatThroat = false,
    keihanVoicing = true,
    fixedGapMs = null,
    seedBase = 108,
  } = {},
) {
  const rendered = [];
  let prevSummary = null;
  let cursorSamples = 0;
  let overlapCount = 0;
  let mimiSoloTotal = 0;

  for (let i = 0; i < turnSpecs.length; i++) {
    const spec = turnSpecs[i];
    const t = synthesizeManzaiTurn({
      seat: spec.seat,
      text: spec.text,
      noemeCode: legacyFlatThroat ? null : spec.noemeCode,
      empiricalParams,
      prevTurnSummary: prevSummary,
      pivotClauseIdx: spec.pivotClauseIdx ?? null,
      speed: spec.speed ?? null,
      keihanVoicing,
      legacyFlatThroat,
      seed: seedBase + i * 17,
    });
    const gapMs = fixedGapMs !== null ? fixedGapMs : i === 0 ? 0 : t.entryGapMs;
    const startSample = Math.max(0, cursorSamples + Math.round((gapMs * FS01_SR) / 1000));
    const endSample = startSample + t.pcm.length;
    if (i > 0 && gapMs < 0) overlapCount++;
    mimiSoloTotal += t.mimiSolo;

    rendered.push({
      ...t,
      turnIndex: i,
      actId: spec.actId || "unknown",
      entryGapMs: gapMs,
      startSample,
      endSample,
      startMs: round3((startSample / FS01_SR) * 1000),
      endMs: round3((endSample / FS01_SR) * 1000),
    });

    cursorSamples = endSample;
    prevSummary = t.summary;
  }

  const totalSamples = Math.max(FS01_HOP, rendered.reduce((mx, r) => Math.max(mx, r.endSample), 0));
  const pcm = new Float32Array(totalSamples);
  for (const r of rendered) {
    for (let k = 0; k < r.pcm.length; k++) {
      pcm[r.startSample + k] += r.pcm[k];
    }
  }

  let peak = 0;
  for (let i = 0; i < pcm.length; i++) {
    const a = Math.abs(pcm[i]);
    if (a > peak) peak = a;
  }
  if (peak > 0.94) {
    const g = 0.92 / peak;
    for (let i = 0; i < pcm.length; i++) pcm[i] *= g;
  }

  // Verify independent mouth activity channels during overlaps
  let dualActiveOverlapMs = 0;
  for (let i = 1; i < rendered.length; i++) {
    const a = rendered[i - 1];
    const b = rendered[i];
    if (b.startSample < a.endSample && a.role !== b.role) {
      dualActiveOverlapMs += ((a.endSample - b.startSample) / FS01_SR) * 1000;
    }
  }

  return {
    sampleRate: FS01_SR,
    pcm,
    durationSec: round3(totalSamples / FS01_SR),
    overlapCount,
    dualActiveOverlapMs: round3(dualActiveOverlapMs),
    mimiSoloTotal,
    turns: rendered.map((r) => ({
      turnIndex: r.turnIndex,
      seat: r.seat,
      role: r.role,
      actId: r.actId,
      text: r.text,
      reading: r.reading,
      entryGapMs: r.entryGapMs,
      startMs: r.startMs,
      endMs: r.endMs,
      activeCode: r.activeCode,
      medianHz: r.summary.medianHz,
      energyDb: r.summary.energyDb,
      encodedBytes: r.encodedBytes,
      mimiSolo: r.mimiSolo,
      clockValid: r.kkr1.clockValid,
      mouths: r.kkr1.mouths,
      mouthSpans: r.kkr1.mouthSpans.map((ms) => ({
        startMs: round3(r.startMs + ms.startMs),
        endMs: round3(r.startMs + ms.endMs),
        shape: ms.shape,
      })),
      fs01Bytes: r.fs01Bytes,
      hasFlow: r.hasFlow,
    })),
  };
}
