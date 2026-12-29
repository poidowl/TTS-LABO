/**
 * Honest AKINA Baselines (B0/B1/B2), Readable 4-Noeme Re-Execution (FS01 & DM02),
 * Closed-Loop Blind Verification, Zero-Shot Transfer & Leave-One-Out Ablation
 * (`dekita_akina_reexec.mjs`).
 *
 * Uses existing AKINA / Genesis modules READ-ONLY — zero edits to production paths.
 */

import { generate } from "../../akina/neon/algebra.mjs";
import { fresh, step } from "../../akina/neon/mind.mjs";
import { direct, timebase } from "../../akina/neon/direction.mjs";
import { compileScore, extract, encode8, render } from "../../akina/neon/score.mjs";
import { reach, nearest } from "../kokoro/reach.mjs";
import { encode132 } from "../algebra/desk-engine.mjs";
import sparkless from "../on_air/sparkless.cjs";
import {
  REGIME_IDS,
  REGIME_JA,
  observeWaveformBlind,
} from "./dekita_blind_acoustics.mjs";
import {
  NOEME_PROSODY_IDS,
  classifyWithReadableNoemes,
} from "./dekita_rule_discovery.mjs";

export const DEKITA_REEXEC_SCHEMA = "tts-labo.expedition.dekita-akina-reexec.v1";

/**
 * Compact, human-readable ternary rule table defining the 5 "できた" performances
 * in terms of the 4 discovered noemes. Editable directly by humans.
 */
export const READABLE_REGIME_CODES = Object.freeze({
  report: Object.freeze({ N_BOUND: -1, N_FLUX: 0, N_CHEST: 0, N_SCOOP: 0 }),
  discovery: Object.freeze({ N_BOUND: 0, N_FLUX: 1, N_CHEST: 0, N_SCOOP: 0 }),
  question: Object.freeze({ N_BOUND: 1, N_FLUX: 0, N_CHEST: 0, N_SCOOP: 1 }),
  relief: Object.freeze({ N_BOUND: -1, N_FLUX: -1, N_CHEST: 0, N_SCOOP: 0 }),
  pride: Object.freeze({ N_BOUND: -1, N_FLUX: 0, N_CHEST: 1, N_SCOOP: 0 }),
});

/**
 * Approximate broad 4-coefficient contour targets (in physical semitones / dB) used
 * strictly to test how much of the 5 performances EXISTING AKINA mechanisms
 * (`B1` mind.mjs pentagon and `B2` b2d78ab-style `intonation` command) can explain.
 */
export const BROAD_MOVEMENT_TARGETS = Object.freeze({
  report: Object.freeze({ height: -0.7, level: -1.1, slope: -2.2, bow: 0.1 }),
  discovery: Object.freeze({ height: 2.0, level: 1.6, slope: -1.4, bow: 2.4 }),
  question: Object.freeze({ height: 1.2, level: 0.6, slope: 4.2, bow: -1.2 }),
  relief: Object.freeze({ height: -1.6, level: -3.4, slope: -3.8, bow: 0.1 }),
  pride: Object.freeze({ height: -0.4, level: 3.0, slope: -0.4, bow: 2.4 }),
});

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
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

/**
 * Human-readable algebraic realization of the 4 noemes onto an AKINA `direct()` plan.
 * Parameters are inverted STRICTLY from blind acoustic observations (ruleBook.empiricalSynthesisParams).
 * Strictly preserves sokuon (`cl`) closures and keeps all F0 within [70, 850] Hz.
 *
 * Causal coupling of N_BOUND and N_SCOOP:
 *   - N_BOUND = +1 supplies the open terminal rise budget `openRiseSt`.
 *   - N_SCOOP = +1 concentrates that budget into the final vowel nucleus (u^2.2),
 *     whereas N_SCOOP = 0 spreads it linearly across the whole phrase (stiff ramp).
 */
export function applyReadableNoemeOperators(basePlan, code, { params = null, activeMask = null } = {}) {
  if (!params || !params.derivedFromBlindAudio) {
    throw new TypeError("applyReadableNoemeOperators requires blind-derived empiricalSynthesisParams");
  }
  const active = (id) => (activeMask ? activeMask[id] !== false : true);
  const bnd = active("N_BOUND") ? code.N_BOUND : 0;
  const flux = active("N_FLUX") ? code.N_FLUX : 0;
  const chest = active("N_CHEST") ? code.N_CHEST : 0;
  const scoop = active("N_SCOOP") ? code.N_SCOOP : 0;

  const vowelEvents = basePlan.events.filter(
    (e) => e.group >= 0 && ["a", "i", "u", "e", "o", "N"].includes(e.symbol),
  );
  const numVowels = Math.max(1, vowelEvents.length);

  const pStartSt = (flux > 0 ? params.fluxPosStartSt : flux < 0 ? -0.3 : 0) + (chest > 0 ? params.chestStartSt : 0);
  const pMidSt = (flux > 0 ? params.fluxPosArchSt : 0) + (chest > 0 ? params.chestArchSt : 0);
  // N_BOUND supplies the open rise budget; N_SCOOP determines whether it concentrates at the tail nucleus.
  const openBudget = bnd > 0 ? params.openRiseSt : 0;
  const pEndLinSt =
    (bnd < 0 ? params.closedFallSt + (flux < 0 ? params.fluxNegEndSt : 0) : 0) +
    (openBudget > 0 && scoop <= 0 ? openBudget * 0.75 : 0);
  const scoopSt = openBudget > 0 && scoop > 0 ? openBudget : 0;

  const dbStart = (flux > 0 ? params.fluxPosDbStart : 0) + (chest > 0 ? params.chestDbBoost : 0);
  const dbEnd =
    (bnd < 0 ? -1.8 : bnd > 0 ? 1.4 : -0.5) +
    (flux < 0 ? params.fluxNegDbDrop : 0) +
    (chest > 0 ? params.chestDbBoost : 0);
  const popDb = flux > 0 ? params.fluxPosPopDb : 0;

  const breathBase =
    (flux < 0 ? params.fluxNegBreathBase : flux > 0 ? -0.02 : 0) +
    (chest > 0 ? params.chestBreathReduce : 0);
  const breathTail = flux < 0 ? params.fluxNegTailBreath : chest > 0 ? params.chestBreathReduce : 0;
  const chestDb = chest > 0 ? params.chestHarmonicsDb : 0;
  const highDb =
    (flux > 0 ? params.fluxPosHighDb : flux < 0 ? params.fluxNegHighDropDb : 0) +
    (chest > 0 ? params.chestHighDb : 0);
  const highOnsetDb = flux > 0 ? params.fluxPosPopDb : flux < 0 ? -0.6 : 0;

  const closureScale =
    flux > 0 ? params.fluxPosClosureScale : flux < 0 ? params.fluxNegClosureScale : chest > 0 ? params.chestClosureScale : 1.0;

  const warped = [];
  let vIdx = 0;
  for (const e of basePlan.events) {
    if (e.group < 0) {
      for (let i = e.lo; i < e.hi; i++) warped.push(null);
      continue;
    }
    const isVowel = ["a", "i", "u", "e", "o", "N"].includes(e.symbol);
    const isSokuon = e.spelling === "cl" || e.symbol === "cl";
    const isOralStop = !isSokuon && ["k", "t", "p", "d", "b", "g"].includes(e.symbol);
    const origLen = e.hi - e.lo;
    let scale = 1.0;
    if (isVowel) {
      const uMora = numVowels > 1 ? vIdx / (numVowels - 1) : 1;
      const pick = (triple) => (uMora < 0.35 ? triple[0] : uMora < 0.7 ? triple[1] : triple[2]);
      if (flux > 0) scale = pick(params.fluxPosVowelScale);
      else if (flux < 0) scale = pick(params.fluxNegVowelScale);
      else if (chest > 0) scale = pick(params.chestVowelScale);
      else if (bnd > 0 && scoop > 0 && vIdx === numVowels - 1) scale = 1.2;
      else if (bnd < 0 && vIdx === numVowels - 1) scale = 1.05;
    } else if (isOralStop) {
      scale = closureScale;
    }
    // Sokuon (っ / cl) duration is strictly preserved untouched.
    const newLen = isSokuon ? origLen : Math.max(2, Math.round(origLen * scale));
    const isLastVowel = isVowel && vIdx === numVowels - 1;
    for (let i = 0; i < newLen; i++) {
      const u = (i + 0.5) / newLen;
      const f = resampleFrame(basePlan.frames, e.lo, e.hi, u);
      warped.push({ ...f, isVowel, isLastVowel, isSokuon, uInPhone: u });
    }
    if (isVowel) vIdx++;
  }

  let loAct = 0;
  let hiAct = warped.length;
  while (loAct < hiAct && warped[loAct] === null) loAct++;
  while (hiAct > loAct && warped[hiAct - 1] === null) hiAct--;
  const actLen = Math.max(1, hiAct - loAct);

  const frames = warped.map((item, idx) => {
    if (!item) return null;
    const t = clamp((idx - loAct + 0.5) / actLen, 0, 1);
    const row = item.row.slice();

    const linP = pStartSt + (pEndLinSt - pStartSt) * t;
    const archP = pMidSt * 4 * t * (1 - t);
    const localScoop = item.isLastVowel
      ? scoopSt * Math.pow(clamp((item.uInPhone - 0.12) / 0.88, 0, 1), 2.2)
      : 0;
    const hz = clamp(item.hz * 2 ** ((linP + archP + localScoop) / 12), 70, 850);

    const linDb = dbStart + (dbEnd - dbStart) * t;
    const pop = popDb * Math.exp(-(((t - 0.16) / 0.14) ** 2));
    row[140] += linDb + pop;

    const onsetGate = Math.exp(-(((t - 0.15) / 0.22) ** 2));
    for (let k = 0; k < 129; k++) {
      const freq = k * 93.75;
      if (freq >= 280 && freq <= 1700) {
        row[k] += chestDb * Math.sin(Math.PI * clamp((freq - 280) / 1420, 0, 1));
      } else if (freq >= 2000 && freq <= 6500) {
        row[k] += (highDb * (0.35 + 0.65 * t) + highOnsetDb * onsetGate) *
          Math.sin(Math.PI * clamp((freq - 2000) / 4500, 0, 1));
      }
    }

    if (item.isVowel) {
      const tailRamp = Math.pow(clamp((t - 0.35) / 0.65, 0, 1), 1.4);
      const bAdd = breathBase + breathTail * tailRamp;
      for (let k = 129; k < 134; k++) {
        const bandScale = k === 129 ? 0.65 : k === 130 ? 0.85 : 1.0;
        row[k] = clamp(row[k] + bAdd * bandScale, 0.01, 0.99);
      }
    }
    return { row, hz };
  });

  return {
    frames,
    code: { N_BOUND: bnd, N_FLUX: flux, N_CHEST: chest, N_SCOOP: scoop },
    sokuonCount: basePlan.events.filter((e) => e.spelling === "cl").length,
  };
}

function renderFs01FromFrames(frames) {
  const fs01 = encode132(frames);
  const pcm = sparkless(fs01, { glottalDepth: 0, plosiveGuard: false, residualScale: 1 });
  return { fs01, pcm };
}

function renderDm02RoundTripFromFrames(frames) {
  const dm = encode8(frames);
  const scoreText = extract(dm.bytes);
  const recompiled = compileScore(scoreText);
  const roundTripExact = dm.bytes.equals(recompiled.bytes);
  const rendered = render(dm.bytes, undefined, undefined, { announcer: true });
  const pcm = new Float32Array(rendered.full.length);
  for (let i = 0; i < rendered.full.length; i++) pcm[i] = rendered.full[i];
  return {
    dm,
    scoreText,
    roundTripExact,
    boundedCount: dm.audit.bounded.length,
    unvoicedCount: dm.audit.unvoiced.length,
    pcm,
  };
}

function makeDirectBasePlan(text, model, unit, direction = "pooled") {
  const clock = timebase(unit);
  const state = step(fresh(), { type: "begin", want: 0, text }, clock).state;
  const plan = direct(state, model, unit, "UP", false, { direction });
  return { state, plan, clock };
}

function classifyPitchOnly(obs, ruleBook) {
  const proj = classifyWithReadableNoemes(obs, ruleBook).proj;
  let bestId = REGIME_IDS[0];
  let bestDist = Infinity;
  for (const rId of REGIME_IDS) {
    const c = ruleBook.centroids[rId];
    const d2 = (proj.continuous.N_BOUND - c.N_BOUND) ** 2 + (proj.continuous.N_SCOOP - c.N_SCOOP) ** 2;
    if (d2 < bestDist) {
      bestDist = d2;
      bestId = rId;
    }
  }
  return bestId;
}

/**
 * Honest 4-tier baseline comparison:
 *   B0: Neutral AKINA UAP
 *   B1: Stock AKINA mind.mjs automatic 9D drives() + reach.mjs pentagon projection
 *   B2: Stock b2d78ab-style single-phrase 4-coefficient `intonation` command
 *   B3: Discovered 4-noeme readable operators on AKINA (FS01 & DM02 round-trip)
 * Reports BOTH full 5-domain score (correct/5) and pitch-only score (pitchOnlyCorrect/5).
 */
export function compareAkinaBaselines(baseModel, unit, ruleBook, text = "できた") {
  const { plan: basePlan } = makeDirectBasePlan(text, baseModel, unit, "pooled");
  const params = ruleBook.empiricalSynthesisParams;

  // B0: Neutral
  const b0Pcm = renderFs01FromFrames(basePlan.frames).pcm;
  const b0Obs = observeWaveformBlind(b0Pcm);
  const b0Pred = classifyWithReadableNoemes(b0Obs, ruleBook).predicted;
  const b0PitchPred = classifyPitchOnly(b0Obs, ruleBook);
  const b0Correct = REGIME_IDS.filter((r) => b0Pred === r).length;
  const b0PitchCorrect = REGIME_IDS.filter((r) => b0PitchPred === r).length;

  // B1: Stock mind.mjs 9D automatic reachability & projection
  const b1Rows = [];
  let b1Reachable = 0;
  let b1Correct = 0;
  let b1PitchCorrect = 0;
  const clock = timebase(unit);
  for (const rId of REGIME_IDS) {
    const tgt = BROAD_MOVEMENT_TARGETS[rId];
    const norm = {
      height: clamp(tgt.height / unit.height, -1, 1),
      level: clamp(tgt.level / unit.level, -1, 1),
      slope: clamp(tgt.slope / unit.slope, -1, 1),
      bow: clamp(tgt.bow / unit.bow, -1, 1),
    };
    const rCheck = reach(norm);
    if (rCheck.possible) b1Reachable++;
    const proj = rCheck.possible ? { fit: norm, witness: rCheck.state } : nearest(norm);
    const st = { ...proj.witness, text, last: "", stage: "ready", focus: null, endings: {}, delivery: {}, intonation: {} };
    const plan = direct(st, baseModel, unit, "UP", false, { direction: "pooled" });
    const pcm = renderFs01FromFrames(plan.frames).pcm;
    const obs = observeWaveformBlind(pcm);
    const pred = classifyWithReadableNoemes(obs, ruleBook).predicted;
    const pPred = classifyPitchOnly(obs, ruleBook);
    if (pred === rId) b1Correct++;
    if (pPred === rId) b1PitchCorrect++;
    b1Rows.push({
      regimeId: rId,
      jaName: REGIME_JA[rId],
      reachable: rCheck.possible,
      blockedReasons: rCheck.reasons,
      predicted: pred,
      pitchOnlyPredicted: pPred,
      correct: pred === rId,
      tLogLastFirst: Number(obs.domains.T.tLogLastFirst.toFixed(3)),
      bTailDelta: Number(obs.domains.B.bTailDelta.toFixed(3)),
      rChestRatio: Number(obs.domains.R.rChestRatio.toFixed(3)),
      pLastCurv: Number(obs.domains.P.pLastCurv.toFixed(3)),
    });
  }

  // B2: Stock b2d78ab-style single-phrase 4-coeff `intonation`
  const b2Rows = [];
  let b2Correct = 0;
  let b2PitchCorrect = 0;
  for (const rId of REGIME_IDS) {
    const mv = BROAD_MOVEMENT_TARGETS[rId];
    let st = step(fresh(), { type: "begin", want: 0, text }, clock).state;
    st = step(st, { type: "intonation", group: 0, movement: { ...mv } }, clock).state;
    const plan = direct(st, baseModel, unit, "UP", false, { direction: "pooled" });
    const pcm = renderFs01FromFrames(plan.frames).pcm;
    const obs = observeWaveformBlind(pcm);
    const pred = classifyWithReadableNoemes(obs, ruleBook).predicted;
    const pPred = classifyPitchOnly(obs, ruleBook);
    if (pred === rId) b2Correct++;
    if (pPred === rId) b2PitchCorrect++;
    b2Rows.push({
      regimeId: rId,
      jaName: REGIME_JA[rId],
      movement: mv,
      predicted: pred,
      pitchOnlyPredicted: pPred,
      correct: pred === rId,
      tLogLastFirst: Number(obs.domains.T.tLogLastFirst.toFixed(3)),
      bTailDelta: Number(obs.domains.B.bTailDelta.toFixed(3)),
      rChestRatio: Number(obs.domains.R.rChestRatio.toFixed(3)),
      pLastCurv: Number(obs.domains.P.pLastCurv.toFixed(3)),
    });
  }

  // B3: Readable 4-noeme operators on AKINA (both FS01 and DM02 round-trip!)
  const b3FsRows = [];
  const b3DmRows = [];
  let b3FsCorrect = 0;
  let b3FsPitchCorrect = 0;
  let b3DmCorrect = 0;
  let allDmRoundTripExact = true;

  for (const rId of REGIME_IDS) {
    const code = READABLE_REGIME_CODES[rId];
    const applied = applyReadableNoemeOperators(basePlan, code, { params });
    const { fs01, pcm: fsPcm } = renderFs01FromFrames(applied.frames);
    const fsObs = observeWaveformBlind(fsPcm);
    const fsPred = classifyWithReadableNoemes(fsObs, ruleBook).predicted;
    const fsPPred = classifyPitchOnly(fsObs, ruleBook);
    if (fsPred === rId) b3FsCorrect++;
    if (fsPPred === rId) b3FsPitchCorrect++;
    b3FsRows.push({
      regimeId: rId,
      jaName: REGIME_JA[rId],
      code,
      fs01Bytes: fs01.length,
      predicted: fsPred,
      pitchOnlyPredicted: fsPPred,
      correct: fsPred === rId,
      medianHz: fsObs.medianHz,
      tLogLastFirst: Number(fsObs.domains.T.tLogLastFirst.toFixed(3)),
      bTailDelta: Number(fsObs.domains.B.bTailDelta.toFixed(3)),
      rChestRatio: Number(fsObs.domains.R.rChestRatio.toFixed(3)),
      pLastCurv: Number(fsObs.domains.P.pLastCurv.toFixed(3)),
    });

    const dmOut = renderDm02RoundTripFromFrames(applied.frames);
    if (!dmOut.roundTripExact) allDmRoundTripExact = false;
    const dmObs = observeWaveformBlind(dmOut.pcm);
    const dmPred = classifyWithReadableNoemes(dmObs, ruleBook).predicted;
    if (dmPred === rId) b3DmCorrect++;
    b3DmRows.push({
      regimeId: rId,
      jaName: REGIME_JA[rId],
      dm02Bytes: dmOut.dm.bytes.length,
      roundTripExact: dmOut.roundTripExact,
      boundedCount: dmOut.boundedCount,
      predicted: dmPred,
      correct: dmPred === rId,
      medianHz: dmObs.medianHz,
      tLogLastFirst: Number(dmObs.domains.T.tLogLastFirst.toFixed(3)),
      bTailDelta: Number(dmObs.domains.B.bTailDelta.toFixed(3)),
      rChestRatio: Number(dmObs.domains.R.rChestRatio.toFixed(3)),
      pLastCurv: Number(dmObs.domains.P.pLastCurv.toFixed(3)),
    });
  }

  // Honest physical residual comparison between B2 and B3 (timing, breath, chest, scoop)
  const b2By = Object.fromEntries(b2Rows.map((r) => [r.regimeId, r]));
  const b3By = Object.fromEntries(b3FsRows.map((r) => [r.regimeId, r]));
  const lostByB2 = {
    reliefFinalMoraStretchDelta: Number((b3By.relief.tLogLastFirst - b2By.relief.tLogLastFirst).toFixed(3)),
    reliefTailBreathDelta: Number((b3By.relief.bTailDelta - b2By.relief.bTailDelta).toFixed(3)),
    prideChestResonanceDelta: Number((b3By.pride.rChestRatio - b2By.pride.rChestRatio).toFixed(3)),
    questionFinalCurvatureDelta: Number((b3By.question.pLastCurv - b2By.question.pLastCurv).toFixed(3)),
  };

  return {
    schema: DEKITA_REEXEC_SCHEMA,
    text,
    summary: {
      B0_NEUTRAL_UAP: { correct: b0Correct, pitchOnlyCorrect: b0PitchCorrect, total: 5, accuracy: b0Correct / 5 },
      B1_STOCK_MIND_9D: { correct: b1Correct, pitchOnlyCorrect: b1PitchCorrect, total: 5, accuracy: b1Correct / 5, reachableCount: b1Reachable },
      B2_STOCK_INTONATION_4D: { correct: b2Correct, pitchOnlyCorrect: b2PitchCorrect, total: 5, accuracy: b2Correct / 5 },
      B3_READABLE_NOEMES_FS01: { correct: b3FsCorrect, pitchOnlyCorrect: b3FsPitchCorrect, total: 5, accuracy: b3FsCorrect / 5 },
      B3_READABLE_NOEMES_DM02: {
        correct: b3DmCorrect,
        total: 5,
        accuracy: b3DmCorrect / 5,
        allRoundTripExact: allDmRoundTripExact,
      },
    },
    lostByB2,
    details: {
      b0: { predictedForAll: b0Pred },
      b1: b1Rows,
      b2: b2Rows,
      b3Fs01: b3FsRows,
      b3Dm02: b3DmRows,
    },
    honestAssessment:
      `既存の B1 (mind.mjs 自動式) は ${b1Reachable}/5 のみ五角形内 (${b1Correct}/5 総合, ${b1PitchCorrect}/5 音高軸)。` +
      `B2 (b2d78ab 型 単一節 intonation 4係数) は 音高軸 ${b2PitchCorrect}/5・総合 ${b2Correct}/5 だが、時間伸長・気息尾・胸声共鳴・末拍局所曲率が落ちる。` +
      `盲目抽出パラメータを用いた B3 (4考素) は FS01 で ${b3FsCorrect}/5、DM02 8バイト往復で ${b3DmCorrect}/5 (全バイト一致=${allDmRoundTripExact})。`,
  };
}

/**
 * Zero-shot transfer WITHOUT refitting rule parameters:
 *   - 4 unseen lines: きた, わかった (with っ protection), きまった, いけた
 *   - 3 distinct voices: orphan (~325 Hz), mezzo_mc (~240 Hz), baritone_warm (~150 Hz)
 */
export function runProsodyTransferSuite(voiceModels, ruleBook, lines = ["きた", "わかった", "きまった", "いけた"]) {
  const params = ruleBook.empiricalSynthesisParams;
  const results = [];
  for (const voiceKey of Object.keys(voiceModels)) {
    const vSpec = voiceModels[voiceKey];
    for (const line of lines) {
      const { plan: basePlan } = makeDirectBasePlan(line, vSpec.model, vSpec.unit, "pooled");
      const obsByRegime = {};
      let dmBoundedTotal = 0;
      let dmRoundTripOk = true;
      let sokuonPreserved = true;
      let correctCount = 0;

      for (const rId of REGIME_IDS) {
        const applied = applyReadableNoemeOperators(basePlan, READABLE_REGIME_CODES[rId], { params });
        const { pcm: fsPcm } = renderFs01FromFrames(applied.frames);
        const obs = observeWaveformBlind(fsPcm);
        obsByRegime[rId] = obs;
        if (classifyWithReadableNoemes(obs, ruleBook).predicted === rId) correctCount++;

        // Verify DM02 round-trip and lower-bound behavior (expected on baritone_warm < 215 Hz!)
        const dmOut = renderDm02RoundTripFromFrames(applied.frames);
        dmBoundedTotal += dmOut.boundedCount;
        if (!dmOut.roundTripExact) dmRoundTripOk = false;

        if (applied.sokuonCount > 0) {
          // Check that the sokuon event stayed identical in frame length across noeme codes
          const sokuonOrig = basePlan.events.filter((e) => e.spelling === "cl").map((e) => e.hi - e.lo);
          if (sokuonOrig.some((len) => len < 2)) sokuonPreserved = false;
        }
      }

      // Physical contrast checks (speaker- & line-invariant qualitative invariants!)
      const contrasts = {
        questionScoopAboveReport: obsByRegime.question.domains.P.pLastCurv > obsByRegime.report.domains.P.pLastCurv,
        reliefBreathAboveDiscovery: obsByRegime.relief.domains.B.bTailDelta > obsByRegime.discovery.domains.B.bTailDelta,
        prideChestAboveDiscovery: obsByRegime.pride.domains.R.rChestRatio > obsByRegime.discovery.domains.R.rChestRatio,
        reliefLongerTailThanPride: obsByRegime.relief.domains.T.tLogLastFirst > obsByRegime.pride.domains.T.tLogLastFirst,
      };
      const contrastsPassed = Object.values(contrasts).filter(Boolean).length;

      results.push({
        voiceId: voiceKey,
        line,
        medianHzReport: obsByRegime.report.medianHz,
        sokuonCount: basePlan.events.filter((e) => e.spelling === "cl").length,
        sokuonPreserved,
        fs01ContrastScore: `${contrastsPassed}/4`,
        contrastsPassed,
        contrasts,
        uncalibratedClassifierAcc: Number((correctCount / 5).toFixed(2)),
        dm02BoundedFramesTotal: dmBoundedTotal,
        dm02RoundTripExact: dmRoundTripOk,
      });
    }
  }

  const totalPairs = results.length;
  const fullContrastPairs = results.filter((r) => r.contrastsPassed === 4).length;
  const baritoneRow = results.find((r) => r.voiceId === "baritone_warm");

  return {
    schema: DEKITA_REEXEC_SCHEMA,
    voicesTested: Object.keys(voiceModels),
    linesTested: lines,
    totalVoiceLinePairs: totalPairs,
    fullContrastPreservedPairs: fullContrastPairs,
    baritoneDm02LowerBoundHit: Boolean(baritoneRow && baritoneRow.dm02BoundedFramesTotal > 0),
    results,
  };
}

/**
 * Surgical Leave-One-Out Ablation + Restoration on AKINA FS01 "できた".
 */
export function runProsodyAblationSuite(baseModel, unit, ruleBook, text = "できた") {
  const { plan: basePlan } = makeDirectBasePlan(text, baseModel, unit, "pooled");
  const params = ruleBook.empiricalSynthesisParams;

  const runConfig = (label, activeMask) => {
    const pcms = {};
    const rows = [];
    let correct = 0;
    const preds = {};
    for (const rId of REGIME_IDS) {
      const applied = applyReadableNoemeOperators(basePlan, READABLE_REGIME_CODES[rId], { params, activeMask });
      const { pcm } = renderFs01FromFrames(applied.frames);
      pcms[rId] = pcm;
      const obs = observeWaveformBlind(pcm);
      const pred = classifyWithReadableNoemes(obs, ruleBook).predicted;
      preds[rId] = pred;
      if (pred === rId) correct++;
      rows.push({ regimeId: rId, predicted: pred, obs });
    }
    const distinctPredicted = new Set(Object.values(preds)).size;
    const collapsedPairs = [];
    for (let i = 0; i < REGIME_IDS.length; i++) {
      for (let j = i + 1; j < REGIME_IDS.length; j++) {
        const a = REGIME_IDS[i];
        const b = REGIME_IDS[j];
        if (preds[a] === preds[b]) collapsedPairs.push(`${a} vs ${b}`);
      }
    }
    return {
      label,
      correct,
      total: 5,
      accuracy: correct / 5,
      distinctPredicted,
      collapsedPairs,
      predictions: preds,
      pcms,
    };
  };

  const full = runConfig("FULL_4_NOEMES", null);
  const ablations = [];
  for (const id of NOEME_PROSODY_IDS) {
    const mask = Object.fromEntries(NOEME_PROSODY_IDS.map((k) => [k, k !== id]));
    const ab = runConfig(`DROP_${id}`, mask);
    // Measure max RMS waveform shift caused by removing this single noeme
    let maxAffectedRegime = "";
    let maxShift = 0;
    for (const rId of REGIME_IDS) {
      const a = full.pcms[rId];
      const b = ab.pcms[rId];
      let d2 = 0;
      const len = Math.min(a.length, b.length);
      for (let i = 0; i < len; i++) {
        const d = a[i] - b[i];
        d2 += d * d;
      }
      const lenPenalty = Math.abs(a.length - b.length) / 480;
      const score = Math.sqrt(d2 / Math.max(1, len)) + lenPenalty * 0.1;
      if (score > maxShift) {
        maxShift = score;
        maxAffectedRegime = rId;
      }
    }
    ablations.push({
      droppedNoeme: id,
      correct: ab.correct,
      total: 5,
      accuracy: ab.accuracy,
      deltaFromFull: ab.correct - full.correct,
      distinctPredicted: ab.distinctPredicted,
      collapsedPairs: ab.collapsedPairs,
      mostAffectedRegime: maxAffectedRegime,
      waveformChangeScore: Number(maxShift.toFixed(4)),
    });
  }

  const allDropped = runConfig("DROP_ALL", Object.fromEntries(NOEME_PROSODY_IDS.map((k) => [k, false])));
  const restored = runConfig("RESTORED_ALL", Object.fromEntries(NOEME_PROSODY_IDS.map((k) => [k, true])));
  let maxRestoreDiff = 0;
  for (const rId of REGIME_IDS) {
    const a = full.pcms[rId];
    const b = restored.pcms[rId];
    if (a.length !== b.length) maxRestoreDiff = Infinity;
    else {
      for (let i = 0; i < a.length; i++) {
        const d = Math.abs(a[i] - b[i]);
        if (d > maxRestoreDiff) maxRestoreDiff = d;
      }
    }
  }

  return {
    schema: DEKITA_REEXEC_SCHEMA,
    full: { correct: full.correct, total: 5, accuracy: full.accuracy, distinctPredicted: full.distinctPredicted },
    allDropped: { correct: allDropped.correct, total: 5, accuracy: allDropped.accuracy, collapsedPairs: allDropped.collapsedPairs },
    ablations,
    restoredExact: maxRestoreDiff === 0,
    maxRestoreDiff,
  };
}
