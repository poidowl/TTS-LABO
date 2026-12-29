/**
 * Genesis Manzai Duo End-to-End Study, D0..D3 Honest Baselines,
 * Multi-Turn 48 kHz Skits, Hayakuchi Speed Sweep, Surgical 5-Noeme Ablation,
 * and Zero-RLE FS01 Audition Bundle (`manzai_expedition.mjs`).
 */

import { loadDefaultVoiceLaws } from "../quickstart/engine.mjs";
import { observeWaveformBlind } from "./dekita_blind_acoustics.mjs";
import {
  DUO_SEAT_SPECS,
  MANZAI_NOEME_IDS,
  buildManzaiDuoVessels,
  compareFs01VsDm02OnSeat,
  generateKeihanFrames,
  normalizeManzaiKana,
  renderManzaiExchange48k,
  synthesizeManzaiTurn,
} from "./manzai_duo_throat.mjs";
import {
  MANZAI_ACT_IDS,
  MANZAI_ACT_JA,
  NOVEL_MANZAI_PREDICTIONS,
  READABLE_MANZAI_CODES,
  auditManzaiWithYamatoPostHoc,
  classifyLegacyKeywordAct,
  classifyManzaiWithBlindModel,
  discoverManzaiNoemes,
  generateBlindManzaiCorpus,
  inferManzaiNoemesFromDiscourse,
  observeManzaiTurnPairBlind,
} from "./manzai_blind_discovery.mjs";

export const MANZAI_EXPEDITION_SCHEMA = "tts-labo.manzai.duo-genesis.v1";

/**
 * Three complete 4-turn Osaka Manzai exchanges mixing `PC` (158 Hz baritone)
 * and `Mac` (242 Hz Osaka tenor) across furi, toboke, tatamikake, kuigimi,
 * nori-tsukkomi, and akire-boyaki.
 */
export const MANZAI_SKITS = Object.freeze([
  Object.freeze({
    id: "skit_fridge_socks",
    titleJa: "冷蔵庫の靴下",
    subtitleJa: "食い気味ツッコミ × 畳みかけ × 呆れ溜息",
    turns: Object.freeze([
      Object.freeze({
        seat: "Mac",
        actId: "furi_setup",
        text: "ちょっときいてや、れいぞうこのなかみてん。",
        noemeCode: READABLE_MANZAI_CODES.furi_setup,
      }),
      Object.freeze({
        seat: "PC",
        actId: "toboke_boke",
        text: "あしもとがひえるから、あえてはいっとる。",
        noemeCode: READABLE_MANZAI_CODES.toboke_boke,
      }),
      Object.freeze({
        seat: "Mac",
        actId: "kuigimi_tsukkomi",
        text: "だれがそんなもん、さむいままはくねん！",
        noemeCode: READABLE_MANZAI_CODES.kuigimi_tsukkomi,
      }),
      Object.freeze({
        seat: "PC",
        actId: "akire_boyaki",
        text: "はぁ、またふりだしか、しんどいなぁ。",
        noemeCode: READABLE_MANZAI_CODES.akire_boyaki,
      }),
    ]),
  }),
  Object.freeze({
    id: "skit_buddha_finger",
    titleJa: "お釈迦様の指と考素",
    subtitleJa: "畳みかけ暴走 × ノリツッコミ二相反転（VesselFlowOp）",
    turns: Object.freeze([
      Object.freeze({
        seat: "PC",
        actId: "furi_setup",
        text: "お釈迦様の指に、しるしかいてきたで。",
        noemeCode: READABLE_MANZAI_CODES.furi_setup,
      }),
      Object.freeze({
        seat: "Mac",
        actId: "tatamikake_boke",
        text: "ほんで、おんそも、こうそも、うちゅうも、ぜんぶきゃっしゅや！",
        noemeCode: READABLE_MANZAI_CODES.tatamikake_boke,
      }),
      Object.freeze({
        seat: "PC",
        actId: "nori_tsukkomi",
        text: "なるほど、そっちのほうがはやそうやな、なんでやねん！",
        noemeCode: READABLE_MANZAI_CODES.nori_tsukkomi,
        pivotClauseIdx: 2,
      }),
      Object.freeze({
        seat: "Mac",
        actId: "akire_boyaki",
        text: "やれやれ、だれかかわってくれへんかな。",
        noemeCode: READABLE_MANZAI_CODES.akire_boyaki,
      }),
    ]),
  }),
  Object.freeze({
    id: "skit_patent_cache",
    titleJa: "特許許可局の爆速最適化",
    subtitleJa: "促音閉鎖保持 × キーワード無し掛け合い",
    turns: Object.freeze([
      Object.freeze({
        seat: "PC",
        actId: "furi_setup",
        text: "さっきのきろく、よみなおしてん。",
        noemeCode: READABLE_MANZAI_CODES.furi_setup,
      }),
      Object.freeze({
        seat: "Mac",
        actId: "toboke_boke",
        text: "おんそを、まどからながしとるだけや。",
        noemeCode: READABLE_MANZAI_CODES.toboke_boke,
      }),
      Object.freeze({
        seat: "PC",
        actId: "kuigimi_tsukkomi",
        text: "それじゃ、ぜんぶまざってしまうやろ！",
        noemeCode: READABLE_MANZAI_CODES.kuigimi_tsukkomi,
      }),
      Object.freeze({
        seat: "Mac",
        actId: "nori_tsukkomi",
        text: "うん、たしかにきっぷもきれいになるな、あぶないわ！",
        noemeCode: READABLE_MANZAI_CODES.nori_tsukkomi,
        pivotClauseIdx: 2,
      }),
    ]),
  }),
]);

// Six unseen keyword-free Osaka Manzai lines (zero legacy trigger phrases like なんでやねん / そうそう / しゃあない)
const KEYWORD_FREE_EVAL_SUITE = Object.freeze([
  { expectedActId: "furi_setup", seat: "Mac", seatRole: "boke", turnIndex: 0, totalTurns: 4, text: "さっきのきろく、よみなおしてん。" },
  { expectedActId: "toboke_boke", seat: "PC", seatRole: "boke", turnIndex: 1, totalTurns: 4, text: "おんそを、まどからながしとるだけや。" },
  { expectedActId: "tatamikake_boke", seat: "Mac", seatRole: "boke", turnIndex: 2, totalTurns: 4, text: "あたまも、ゆびも、めも、いっぺんにまわしてん！" },
  { expectedActId: "kuigimi_tsukkomi", seat: "PC", seatRole: "tsukkomi", turnIndex: 1, totalTurns: 4, text: "それじゃ、ぜんぶまざってしまうやろ！" },
  { expectedActId: "nori_tsukkomi", seat: "Mac", seatRole: "tsukkomi", turnIndex: 2, totalTurns: 4, text: "ふむ、そらまでとびそうなきがするわ、おちろや！" },
  { expectedActId: "akire_boyaki", seat: "PC", seatRole: "tsukkomi", turnIndex: 3, totalTurns: 4, text: "はぁ、よるもふけたな、もうねたいで。" },
]);

const CANONICAL_ABLATION_LINES = Object.freeze({
  furi_setup: { seat: "Mac", text: "ちょっときいてや、れいぞうこのなかみてん。" },
  toboke_boke: { seat: "PC", text: "あしもとがひえるから、あえてはいっとる。" },
  tatamikake_boke: { seat: "Mac", text: "ほんで、くつした、てぶくろ、こおりまくら、全部いれてん！" },
  kuigimi_tsukkomi: { seat: "PC", text: "だれがそんなもん、さむいままはくねん！" },
  nori_tsukkomi: { seat: "Mac", text: "へぇ、たしかにひんやりしてきもちええな、って、はけるか！" },
  akire_boyaki: { seat: "PC", text: "はぁ、またふりだしか、しんどいなぁ。" },
});

const HAYAKUCHI_LINE = "きっぷとはっぴょうとしゅっせき、とうきょうとっきょきょかきょく！";
const HAYAKUCHI_SPEEDS = Object.freeze([1.0, 1.15, 1.35, 1.55]);
const KEIHAN_PROBE_LINE = "きっぷとうそつけ、ちがうがな、ふつうやで。";

const round3 = (x) => Number(Number(x).toFixed(3));
const round4 = (x) => Number(Number(x).toFixed(4));

/**
 * Lossless byte-exact zero-run-length Base64 encoder for FS01 132B packets.
 * Encoding: 0x00 followed by uint8 run length (1..255); nonzero bytes unchanged.
 */
export function encodeFs01ZeroRleBase64(u8) {
  const bytes = u8 instanceof Uint8Array ? u8 : new Uint8Array(u8);
  const out = [];
  for (let i = 0; i < bytes.length;) {
    if (bytes[i] === 0) {
      let run = 0;
      while (i + run < bytes.length && bytes[i + run] === 0 && run < 255) run++;
      out.push(0, run);
      i += run;
    } else {
      out.push(bytes[i]);
      i++;
    }
  }
  return Buffer.from(out).toString("base64");
}

/**
 * Lossless decoder matching `encodeFs01ZeroRleBase64`.
 */
export function decodeFs01ZeroRleBase64(b64) {
  const raw = Buffer.from(String(b64), "base64");
  const out = [];
  for (let i = 0; i < raw.length;) {
    if (raw[i] === 0) {
      const count = raw[i + 1];
      if (count === undefined || count === 0) {
        throw new Error("Invalid zero-RLE stream in FS01 payload");
      }
      for (let k = 0; k < count; k++) out.push(0);
      i += 2;
    } else {
      out.push(raw[i]);
      i++;
    }
  }
  return Uint8Array.from(out);
}

function maxAbsDiff(a, b) {
  if (a.length !== b.length) return Infinity;
  let mx = 0;
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i] - b[i]);
    if (d > mx) mx = d;
  }
  return mx;
}

function evaluateCanonicalCondition({
  label,
  partnerPcmBySeat,
  partnerObsBySeat,
  ruleBook,
  legacyFlatThroat = false,
  useNoemes = true,
  activeMask = null,
}) {
  const results = [];
  let hits = 0;
  const renderedPcms = {};
  for (const actId of MANZAI_ACT_IDS) {
    const spec = CANONICAL_ABLATION_LINES[actId];
    const partnerSeat = spec.seat === "Mac" ? "PC" : "Mac";
    const t = synthesizeManzaiTurn({
      seat: spec.seat,
      text: spec.text,
      noemeCode: useNoemes ? READABLE_MANZAI_CODES[actId] : null,
      empiricalParams: ruleBook.empiricalParams,
      prevTurnSummary: { seat: partnerSeat, energyDb: -16, tailEnergyRatio: 0.72 },
      activeMask,
      legacyFlatThroat,
      pivotClauseIdx: actId === "nori_tsukkomi" ? 2 : null,
      seed: 400 + MANZAI_ACT_IDS.indexOf(actId) * 19,
    });
    const obs = observeManzaiTurnPairBlind(
      partnerPcmBySeat[partnerSeat],
      t.pcm,
      t.entryGapMs,
      48000,
      partnerObsBySeat[partnerSeat],
    );
    const pred = classifyManzaiWithBlindModel(obs, ruleBook);
    const ok = pred.predictedAct === actId;
    if (ok) hits++;
    renderedPcms[actId] = t.pcm;
    results.push({
      actId,
      seat: spec.seat,
      entryGapMs: t.entryGapMs,
      medianHz: t.summary.medianHz,
      predictedAct: pred.predictedAct,
      ok,
      pivotFlux: obs.domains.D_REL.relIntraPivotFlux,
      breathTail: Number(obs.domains.B.bTailDelta.toFixed(4)),
      pSlope: Number(obs.domains.P.pSlope.toFixed(3)),
    });
  }
  return {
    label,
    hits,
    total: MANZAI_ACT_IDS.length,
    accuracy: round4(hits / MANZAI_ACT_IDS.length),
    rows: results,
    renderedPcms,
  };
}

/**
 * Run the full Genesis Manzai Duo research study.
 */
export function runManzaiDuoGenesisStudy({ seed = 20261229 } = {}) {
  const voiceLaws = loadDefaultVoiceLaws();
  const vessels = buildManzaiDuoVessels();

  // --- Section 1: Throat Upgrade (Mac 242 Hz / PC 158 Hz VesselOp + FS01 vs DM02 + Keihan voicing) ---
  const macProbe = synthesizeManzaiTurn({
    seat: "Mac",
    text: "ちょっときいてや、れいぞうこのなかみてん。",
    keihanVoicing: true,
    seed: 108,
  });
  const pcProbe = synthesizeManzaiTurn({
    seat: "PC",
    text: "なんでって、れいぞうこのほうが、くつしたもすずしいやろ。",
    keihanVoicing: true,
    seed: 108,
  });
  const macFlat = synthesizeManzaiTurn({
    seat: "Mac",
    text: "ちょっときいてや、れいぞうこのなかみてん。",
    legacyFlatThroat: true,
    seed: 108,
  });
  const pcFlat = synthesizeManzaiTurn({
    seat: "PC",
    text: "なんでって、れいぞうこのほうが、くつしたもすずしいやろ。",
    legacyFlatThroat: true,
    seed: 108,
  });

  const macBlind = observeWaveformBlind(macProbe.pcm);
  const pcBlind = observeWaveformBlind(pcProbe.pcm);
  const macFlatBlind = observeWaveformBlind(macFlat.pcm);
  const pcFlatBlind = observeWaveformBlind(pcFlat.pcm);

  const fs01VsDm02Pc = compareFs01VsDm02OnSeat("PC", "なんでって、れいぞうこのほうが、くつしたもすずしいやろ。");
  const keihanOn = generateKeihanFrames(normalizeManzaiKana(KEIHAN_PROBE_LINE), voiceLaws, {
    speed: 1.15,
    keihanVoicing: true,
  });
  const keihanOff = generateKeihanFrames(normalizeManzaiKana(KEIHAN_PROBE_LINE), voiceLaws, {
    speed: 1.15,
    keihanVoicing: false,
  });

  const throatAudit = {
    vessels: {
      Mac: {
        role: DUO_SEAT_SPECS.Mac.role,
        privacyOk: vessels.audits.Mac.ok,
        bytes: vessels.audits.Mac.byteLength,
        dofCount: vessels.audits.Mac.dofCount,
        medianHz: macBlind.medianHz,
        spectralCentroidLog2: round3(macBlind.domains.R.rCentroid),
        chestRatioDb: round3(macBlind.domains.R.rChestRatio),
        mimiSolo: macProbe.mimiSolo,
        flatCentroidLog2: round3(macFlatBlind.domains.R.rCentroid),
        flatChestRatioDb: round3(macFlatBlind.domains.R.rChestRatio),
      },
      PC: {
        role: DUO_SEAT_SPECS.PC.role,
        privacyOk: vessels.audits.PC.ok,
        bytes: vessels.audits.PC.byteLength,
        dofCount: vessels.audits.PC.dofCount,
        medianHz: pcBlind.medianHz,
        spectralCentroidLog2: round3(pcBlind.domains.R.rCentroid),
        chestRatioDb: round3(pcBlind.domains.R.rChestRatio),
        mimiSolo: pcProbe.mimiSolo,
        flatCentroidLog2: round3(pcFlatBlind.domains.R.rCentroid),
        flatChestRatioDb: round3(pcFlatBlind.domains.R.rChestRatio),
      },
      pairLieDistance: vessels.pairDistance,
      genesisTimbreSeparationDb: round3(Math.abs(pcBlind.domains.R.rChestRatio - macBlind.domains.R.rChestRatio)),
      flatTimbreSeparationDb: round3(Math.abs(pcFlatBlind.domains.R.rChestRatio - macFlatBlind.domains.R.rChestRatio)),
    },
    fs01VsDm02Pc,
    keihanVoicingCheck: {
      line: KEIHAN_PROBE_LINE,
      keihanOn: { voicedNucleusRatio: keihanOn.voicedNucleusRatio, devoicedCount: keihanOn.devoicedCount },
      tokyoVariantsOn: { voicedNucleusRatio: keihanOff.voicedNucleusRatio, devoicedCount: keihanOff.devoicedCount },
    },
  };

  // --- Section 2: Blind 6-Domain Corpus & Unsupervised Discovery ---
  const corpus = generateBlindManzaiCorpus({ seed });
  const discovery = discoverManzaiNoemes(corpus);

  // Build neutral partner waveforms for closed-loop D0..D3 and ablation scoring
  const partnerMac = synthesizeManzaiTurn({ seat: "Mac", text: "さっき、みずのうえで、はしってみたで。", seed: 301 });
  const partnerPc = synthesizeManzaiTurn({ seat: "PC", text: "きょくのすいっち、おしっぱなしやったんや。", seed: 302 });
  const partnerPcmBySeat = { Mac: partnerMac.pcm, PC: partnerPc.pcm };
  const partnerObsBySeat = {
    Mac: observeWaveformBlind(partnerMac.pcm),
    PC: observeWaveformBlind(partnerPc.pcm),
  };

  // --- Section 3: Honest Baselines D0..D3 & Keyword-Free Unseen Comparison ---
  const d0 = evaluateCanonicalCondition({
    label: "D0_LEGACY_FLAT_THROAT",
    partnerPcmBySeat,
    partnerObsBySeat,
    ruleBook: discovery.ruleBook,
    legacyFlatThroat: true,
    useNoemes: false,
  });
  const d1 = evaluateCanonicalCondition({
    label: "D1_GENESIS_THROAT_ONLY",
    partnerPcmBySeat,
    partnerObsBySeat,
    ruleBook: discovery.ruleBook,
    legacyFlatThroat: false,
    useNoemes: false,
  });
  const d3 = evaluateCanonicalCondition({
    label: "D3_GENESIS_MANZAI_NOEMES",
    partnerPcmBySeat,
    partnerObsBySeat,
    ruleBook: discovery.ruleBook,
    legacyFlatThroat: false,
    useNoemes: true,
  });

  // D2 vs D3 on unseen keyword-free Osaka Manzai lines (NEVER passing expectedActId to inferManzaiNoemesFromDiscourse)
  let d2KeywordHits = 0;
  let d3DiscourseHits = 0;
  let d3UnseenAcousticHits = 0;
  const keywordFreeRows = KEYWORD_FREE_EVAL_SUITE.map((item, idx) => {
    const kana = normalizeManzaiKana(item.text);
    const legacyPred = classifyLegacyKeywordAct(kana, item.seat);
    const d3Plan = inferManzaiNoemesFromDiscourse({
      seatRole: item.seatRole,
      turnIndex: item.turnIndex,
      totalTurns: item.totalTurns,
      textKana: kana,
    });
    if (legacyPred === item.expectedActId) d2KeywordHits++;
    if (d3Plan.actId === item.expectedActId) d3DiscourseHits++;

    // Closed-loop check: synthesize the discourse-inferred unseen line & classify blindly
    const partnerSeat = item.seat === "Mac" ? "PC" : "Mac";
    const syn = synthesizeManzaiTurn({
      seat: item.seat,
      text: item.text,
      noemeCode: d3Plan.code,
      empiricalParams: discovery.ruleBook.empiricalParams,
      prevTurnSummary: { seat: partnerSeat, energyDb: -16, tailEnergyRatio: 0.72 },
      pivotClauseIdx: d3Plan.actId === "nori_tsukkomi" ? 2 : null,
      seed: 610 + idx * 13,
    });
    const obs = observeManzaiTurnPairBlind(
      partnerPcmBySeat[partnerSeat],
      syn.pcm,
      syn.entryGapMs,
      48000,
      partnerObsBySeat[partnerSeat],
    );
    const blindPred = classifyManzaiWithBlindModel(obs, discovery.ruleBook).predictedAct;
    const acousticOk = blindPred === item.expectedActId;
    if (acousticOk) d3UnseenAcousticHits++;

    return {
      actId: item.expectedActId,
      seat: item.seat,
      text: item.text,
      d2LegacyKeywordPred: legacyPred,
      d2Ok: legacyPred === item.expectedActId,
      d3DiscoursePred: d3Plan.actId,
      d3Ok: d3Plan.actId === item.expectedActId,
      d3BlindAcousticPred: blindPred,
      d3AcousticOk: acousticOk,
    };
  });

  const baselines = {
    D0_LEGACY_FLAT_THROAT: { hits: d0.hits, total: d0.total, accuracy: d0.accuracy, rows: d0.rows },
    D1_GENESIS_THROAT_ONLY: { hits: d1.hits, total: d1.total, accuracy: d1.accuracy, rows: d1.rows },
    D2_KEYWORD_HEURISTIC_UNSEEN: {
      hits: d2KeywordHits,
      total: KEYWORD_FREE_EVAL_SUITE.length,
      accuracy: round4(d2KeywordHits / KEYWORD_FREE_EVAL_SUITE.length),
      rows: keywordFreeRows,
    },
    D3_GENESIS_MANZAI_NOEMES: {
      hits: d3.hits,
      total: d3.total,
      accuracy: d3.accuracy,
      unseenKeywordFreeHits: d3DiscourseHits,
      unseenKeywordFreeTotal: KEYWORD_FREE_EVAL_SUITE.length,
      unseenAcousticHits: d3UnseenAcousticHits,
      rows: d3.rows,
    },
  };

  // --- Section 4: Multi-Turn 48 kHz Skits & 1.00x..1.55x Hayakuchi Sweep ---
  const renderedSkits = MANZAI_SKITS.map((skit, idx) => {
    const exchange = renderManzaiExchange48k(skit.turns, {
      empiricalParams: discovery.ruleBook.empiricalParams,
      seedBase: 500 + idx * 101,
    });
    const legacyExchange =
      idx === 0
        ? renderManzaiExchange48k(skit.turns, {
            empiricalParams: discovery.ruleBook.empiricalParams,
            legacyFlatThroat: true,
            fixedGapMs: 150,
            seedBase: 500,
          })
        : null;
    return {
      id: skit.id,
      titleJa: skit.titleJa,
      subtitleJa: skit.subtitleJa,
      durationSec: exchange.durationSec,
      overlapCount: exchange.overlapCount,
      dualActiveOverlapMs: exchange.dualActiveOverlapMs,
      mimiSoloTotal: exchange.mimiSoloTotal,
      allClocksValid: exchange.turns.every((t) => t.clockValid),
      turns: exchange.turns,
      legacyTurns: legacyExchange ? legacyExchange.turns : null,
      legacyDurationSec: legacyExchange ? legacyExchange.durationSec : null,
    };
  });

  const hayakuchiSweep = [];
  for (const spd of HAYAKUCHI_SPEEDS) {
    for (const seat of ["PC", "Mac"]) {
      const t = synthesizeManzaiTurn({
        seat,
        text: HAYAKUCHI_LINE,
        speed: spd,
        keihanVoicing: true,
        seed: 700,
      });
      let peak = 0;
      let allFinite = true;
      for (let i = 0; i < t.pcm.length; i++) {
        const v = t.pcm[i];
        if (!Number.isFinite(v)) allFinite = false;
        const a = Math.abs(v);
        if (a > peak) peak = a;
      }
      const sokuonCount = t.kkr1.moraClock.filter((m) => m.kana === "っ" || m.kana === "ッ").length;
      const obs = observeWaveformBlind(t.pcm);
      hayakuchiSweep.push({
        speed: spd,
        seat,
        durationSec: t.durationSec,
        medianHz: obs.medianHz,
        sokuonCount,
        mimiSolo: t.mimiSolo,
        peak: round4(peak),
        allFinite,
        clockValid: t.kkr1.clockValid,
      });
    }
  }

  // --- Section 5: Surgical Leave-One-Out 5-Noeme Ablation ---
  const ablations = [];
  for (const id of MANZAI_NOEME_IDS) {
    const mask = Object.fromEntries(MANZAI_NOEME_IDS.map((k) => [k, k !== id]));
    const ab = evaluateCanonicalCondition({
      label: `-${id}`,
      partnerPcmBySeat,
      partnerObsBySeat,
      ruleBook: discovery.ruleBook,
      activeMask: mask,
    });
    let maxPcmDelta = 0;
    let maxGapDeltaMs = 0;
    for (let idx = 0; idx < MANZAI_ACT_IDS.length; idx++) {
      const actId = MANZAI_ACT_IDS[idx];
      const d = maxAbsDiff(d3.renderedPcms[actId], ab.renderedPcms[actId]);
      if (d > maxPcmDelta) maxPcmDelta = d;
      const g = Math.abs(d3.rows[idx].entryGapMs - ab.rows[idx].entryGapMs);
      if (g > maxGapDeltaMs) maxGapDeltaMs = g;
    }
    ablations.push({
      label: `-${id}`,
      droppedNoeme: id,
      hits: ab.hits,
      total: ab.total,
      accuracy: ab.accuracy,
      deltaHits: ab.hits - d3.hits,
      maxPcmDelta: Number.isFinite(maxPcmDelta) ? round4(maxPcmDelta) : "len_changed",
      maxGapDeltaMs,
      rows: ab.rows,
    });
  }

  const dropAll = evaluateCanonicalCondition({
    label: "DROP_ALL",
    partnerPcmBySeat,
    partnerObsBySeat,
    ruleBook: discovery.ruleBook,
    activeMask: Object.fromEntries(MANZAI_NOEME_IDS.map((k) => [k, false])),
  });
  const restoredAll = evaluateCanonicalCondition({
    label: "RESTORED_ALL",
    partnerPcmBySeat,
    partnerObsBySeat,
    ruleBook: discovery.ruleBook,
    activeMask: Object.fromEntries(MANZAI_NOEME_IDS.map((k) => [k, true])),
  });
  let restoredMaxDiff = 0;
  for (const actId of MANZAI_ACT_IDS) {
    restoredMaxDiff = Math.max(restoredMaxDiff, maxAbsDiff(d3.renderedPcms[actId], restoredAll.renderedPcms[actId]));
  }

  // Novel predicted combinations check
  const novelPredictions = NOVEL_MANZAI_PREDICTIONS.map((pred) => {
    const t = synthesizeManzaiTurn({
      seat: "PC",
      text: "それな、いまのばぐ、もうなおしといたで。",
      noemeCode: pred.code,
      empiricalParams: discovery.ruleBook.empiricalParams,
      prevTurnSummary: { seat: "Mac", energyDb: -15, tailEnergyRatio: 0.7 },
      seed: 888,
    });
    return {
      ...pred,
      entryGapMs: t.entryGapMs,
      medianHz: t.summary.medianHz,
      durationSec: t.durationSec,
      mimiSolo: t.mimiSolo,
    };
  });

  const yamatoAudit = auditManzaiWithYamatoPostHoc();

  return {
    schema: MANZAI_EXPEDITION_SCHEMA,
    throatAudit,
    discovery: {
      gradCheck: discovery.gradCheck,
      coupling: discovery.coupling,
      aeSweep: discovery.aeSweep,
      selectedM: discovery.selectedM,
      factors: discovery.factors,
      unsupervisedPurity: discovery.unsupervisedPurity,
      holdoutAccuracy: discovery.holdoutAccuracy,
      holdoutHits: discovery.holdoutHits,
      holdoutTotal: discovery.holdoutTotal,
      trainCount: discovery.trainCount,
      empiricalParams: discovery.ruleBook.empiricalParams,
    },
    baselines,
    skits: renderedSkits,
    hayakuchiSweep,
    ablations: {
      full: { hits: d3.hits, total: d3.total, accuracy: d3.accuracy },
      leaveOneOut: ablations,
      dropAll: { hits: dropAll.hits, total: dropAll.total, accuracy: dropAll.accuracy },
      restoredAll: {
        hits: restoredAll.hits,
        total: restoredAll.total,
        accuracy: restoredAll.accuracy,
        maxAbsPcmDiff: restoredMaxDiff,
      },
    },
    novelPredictions,
    yamatoAudit,
  };
}

/**
 * Build a compact JSON-serializable audition bundle carrying lossless zero-RLE
 * Base64 `FS01` 132B binary packets for browser playback through unmodified `sparklessV2()`.
 */
export function buildManzaiAuditionBundle(report) {
  const vessels = buildManzaiDuoVessels();
  const compactSkits = report.skits.map((skit) => ({
    id: skit.id,
    titleJa: skit.titleJa,
    subtitleJa: skit.subtitleJa,
    durationSec: skit.durationSec,
    overlapCount: skit.overlapCount,
    dualActiveOverlapMs: skit.dualActiveOverlapMs,
    turns: skit.turns.map((t) => ({
      turnIndex: t.turnIndex,
      seat: t.seat,
      role: t.role,
      actId: t.actId,
      actJa: MANZAI_ACT_JA[t.actId] || t.actId,
      text: t.text,
      reading: t.reading,
      entryGapMs: t.entryGapMs,
      startMs: t.startMs,
      endMs: t.endMs,
      activeCode: t.activeCode,
      medianHz: t.medianHz,
      encodedBytes: t.encodedBytes,
      hasFlow: t.hasFlow,
      mouthSpans: t.mouthSpans,
      fs01Z64: encodeFs01ZeroRleBase64(t.fs01Bytes),
    })),
    legacyTurns: skit.legacyTurns
      ? skit.legacyTurns.map((t) => ({
          turnIndex: t.turnIndex,
          seat: t.seat,
          role: t.role,
          actId: t.actId,
          text: t.text,
          entryGapMs: t.entryGapMs,
          startMs: t.startMs,
          endMs: t.endMs,
          medianHz: t.medianHz,
          mouthSpans: t.mouthSpans,
          fs01Z64: encodeFs01ZeroRleBase64(t.fs01Bytes),
        }))
      : null,
    legacyDurationSec: skit.legacyDurationSec,
  }));

  // Neutral mixer seed packets for Mac & PC across two short lines
  const mixerSeeds = {};
  const seedLines = [
    { id: "line_fridge", labelJa: "それな、れいぞうこのなかみてん。", text: "それな、れいぞうこのなかみてん。" },
    { id: "line_nori", labelJa: "なるほど、そっちのほうがええな、なんでやねん！", text: "なるほど、そっちのほうがええな、なんでやねん！" },
  ];
  for (const seat of ["Mac", "PC"]) {
    mixerSeeds[seat] = {};
    for (const ln of seedLines) {
      const base = synthesizeManzaiTurn({ seat, text: ln.text, seed: 108 });
      mixerSeeds[seat][ln.id] = {
        labelJa: ln.labelJa,
        text: ln.text,
        medianHz: base.summary.medianHz,
        encodedBytes: base.encodedBytes,
        fs01Z64: encodeFs01ZeroRleBase64(base.fs01Bytes),
      };
    }
  }

  return {
    schema: report.schema,
    vessels: {
      Mac: { ...report.throatAudit.vessels.Mac, json: vessels.Mac.toJSON() },
      PC: { ...report.throatAudit.vessels.PC, json: vessels.PC.toJSON() },
      pairLieDistance: report.throatAudit.vessels.pairLieDistance,
      genesisTimbreSeparationDb: report.throatAudit.vessels.genesisTimbreSeparationDb,
      flatTimbreSeparationDb: report.throatAudit.vessels.flatTimbreSeparationDb,
    },
    fs01VsDm02Pc: report.throatAudit.fs01VsDm02Pc,
    keihanVoicingCheck: report.throatAudit.keihanVoicingCheck,
    discovery: {
      gradCheck: report.discovery.gradCheck,
      coupling: report.discovery.coupling,
      selectedM: report.discovery.selectedM,
      unsupervisedPurity: report.discovery.unsupervisedPurity,
      holdoutHits: report.discovery.holdoutHits,
      holdoutTotal: report.discovery.holdoutTotal,
      empiricalParams: report.discovery.empiricalParams,
    },
    baselines: {
      D0: report.baselines.D0_LEGACY_FLAT_THROAT,
      D1: report.baselines.D1_GENESIS_THROAT_ONLY,
      D2: report.baselines.D2_KEYWORD_HEURISTIC_UNSEEN,
      D3: report.baselines.D3_GENESIS_MANZAI_NOEMES,
    },
    ablations: report.ablations,
    hayakuchiSweep: report.hayakuchiSweep,
    novelPredictions: report.novelPredictions,
    yamatoAudit: report.yamatoAudit,
    readableCodes: READABLE_MANZAI_CODES,
    actJa: MANZAI_ACT_JA,
    skits: compactSkits,
    mixerSeeds,
  };
}

export function formatManzaiDuoSummary(r) {
  const tv = r.throatAudit.vessels;
  const dm = r.throatAudit.fs01VsDm02Pc;
  const kh = r.throatAudit.keihanVoicingCheck;
  const lines = [
    "=== Genesis Manzai Duo Upgrade (132B FS01 x VesselOp x 5 Manzai Noemes) ===",
    `[1] Throat Upgrade (0s human rec, 0 B audio)`,
    `    Mac (maru3): medianHz=${tv.Mac.medianHz} Hz  centroid=${tv.Mac.spectralCentroidLog2}  chest=${tv.Mac.chestRatioDb} dB  mimiSolo=${tv.Mac.mimiSolo}  vessel=${tv.Mac.bytes}B (${tv.Mac.dofCount} DOF, audit=${tv.Mac.privacyOk})`,
    `    PC  (robo) : medianHz=${tv.PC.medianHz} Hz  centroid=${tv.PC.spectralCentroidLog2}  chest=${tv.PC.chestRatioDb} dB  mimiSolo=${tv.PC.mimiSolo}  vessel=${tv.PC.bytes}B (${tv.PC.dofCount} DOF, audit=${tv.PC.privacyOk})`,
    `    Timbre separation (Genesis vs D0 flat): ${tv.genesisTimbreSeparationDb} dB vs ${tv.flatTimbreSeparationDb} dB  (Lie dist=${tv.pairLieDistance})`,
    `    FS01 vs DM02 on PC: req=${dm.requestedMedianHz} Hz | FS01=${dm.fs01.medianHz} Hz (unclamped, 132B/row) | DM02=${dm.dm02.medianHz} Hz (clamped=${dm.dm02.clampedFrames} frames, +${dm.dm02.raisedOctaveOrFloorSt} st)`,
    `    Keihan voicing ratio: ON=${kh.keihanOn.voicedNucleusRatio} (dev=${kh.keihanOn.devoicedCount}) vs Tokyo=${kh.tokyoVariantsOn.voicedNucleusRatio} (dev=${kh.tokyoVariantsOn.devoicedCount})`,
    `[2] Blind 6-Domain Discovery (train=${r.discovery.trainCount}, holdout=${r.discovery.holdoutTotal})`,
    `    AE gradCheck: ok=${r.discovery.gradCheck.ok} (maxRelDiff=${r.discovery.gradCheck.maxRelDiff})  selectedM=${r.discovery.selectedM}`,
    `    Joint d_H=${r.discovery.coupling.jointEffDim.dH} vs null=${r.discovery.coupling.nullIndependent.dHMean}  kappa=${r.discovery.coupling.kappaCouple}  purity=${r.discovery.unsupervisedPurity}  holdout=${r.discovery.holdoutHits}/${r.discovery.holdoutTotal}`,
    `[3] Honest Baselines (D0..D3)`,
    `    D0 Legacy Flat Throat    : ${r.baselines.D0_LEGACY_FLAT_THROAT.hits}/${r.baselines.D0_LEGACY_FLAT_THROAT.total}`,
    `    D1 Genesis Throat Only   : ${r.baselines.D1_GENESIS_THROAT_ONLY.hits}/${r.baselines.D1_GENESIS_THROAT_ONLY.total}`,
    `    D2 Keyword (unseen 0-kw) : ${r.baselines.D2_KEYWORD_HEURISTIC_UNSEEN.hits}/${r.baselines.D2_KEYWORD_HEURISTIC_UNSEEN.total}`,
    `    D3 Genesis+Manzai Noemes : ${r.baselines.D3_GENESIS_MANZAI_NOEMES.hits}/${r.baselines.D3_GENESIS_MANZAI_NOEMES.total}  (discourse unseen=${r.baselines.D3_GENESIS_MANZAI_NOEMES.unseenKeywordFreeHits}/${r.baselines.D3_GENESIS_MANZAI_NOEMES.unseenKeywordFreeTotal}, acoustic=${r.baselines.D3_GENESIS_MANZAI_NOEMES.unseenAcousticHits}/${r.baselines.D3_GENESIS_MANZAI_NOEMES.unseenKeywordFreeTotal})`,
    `[4] Multi-Turn 48 kHz Skits (${r.skits.length})`,
    ...r.skits.map(
      (s) => `    ${s.id.padEnd(20)} dur=${s.durationSec}s  overlaps=${s.overlapCount} (${s.dualActiveOverlapMs} ms)  clocks=${s.allClocksValid}  mimiSolo=${s.mimiSoloTotal}`,
    ),
    `[5] Leave-One-Out 5-Noeme Ablation (full=${r.ablations.full.hits}/${r.ablations.full.total}, DROP_ALL=${r.ablations.dropAll.hits}/${r.ablations.dropAll.total}, RESTORED maxDiff=${r.ablations.restoredAll.maxAbsPcmDiff})`,
    ...r.ablations.leaveOneOut.map(
      (a) => `    ${a.label.padEnd(12)} ${a.hits}/${a.total} (delta=${a.deltaHits})  maxPcmDelta=${a.maxPcmDelta}  maxGapDeltaMs=${a.maxGapDeltaMs}`,
    ),
  ];
  return lines.join("\n");
}
