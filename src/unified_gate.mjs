/**
 * src/unified_gate.mjs — TTS-LABO 統一品質ゲート (Single Source of Truth on `core`)
 *
 * 複数のモノサシ（MIMI 0.1 / Vowel Sobriety / Link 01 / Two-Layer Air-Caress + Silk Lock /
 * 差分の鏡 31軸 / Yata F79-F93 / 10-Axis 生理プロファイル / Cinderella Glassbox Ear）を統合する。
 *
 * 原則:
 *   - どれか1つでも基準未満なら容赦なく REJECT（都合の良い指標だけで PASS にしない）。
 *   - 全帯域 1D 3階差分（`|H_d3(f)| ∝ f^3`）が 48 kHz 開声門シルク気流を不当に罰して紙筒飢餓音を優遇する
 *     `H_CARESS_RAW` パラドックスを解消するため、`AIR_CARESS_1D` は「全帯域 >= 65%」または
 *     「3.2 kHz 以下粘膜平滑 (`mucosalSub3kAcc <= 0.45`) かつ非対称 H1 声門開放ロック (`f0HalfCorr >= 0.45`) かつ粗さ非混入」
 *     の二層生体条件で判定する。
 *   - `includeCinderellaCheck: true`（または `evaluateCinderellaGate`）では第9関門 `CINDERELLA_GLASSBOX` を有効化し、
 *     紙筒気流飢餓 (`paper_tube_aperiodic_starvation`) や耳に気づかれる破綻を厳格に REJECT する。
 *   - `expectedText` 指定時（または `includeBlindAsrCheck: true` / `evaluateFullEarGate`）では第10関門 `BLIND_PHONEME_ASR`
 *     (`H23-v1` 1D波形ブラインド蝸牛CMN音素ASR＋促音「っ」閉鎖比検査) を強制し、母音崩壊（モゴモゴ中立シュワーやF2脱落）や
 *     波形上で促音が消えた音声が音響テクスチャ指標だけで通過する抜け道を完全に塞ぐ。
 */

import { evaluateMimi01 } from "./mimi_audit.mjs";
import { measureVowelSobriety, measureFlightVowelSvd } from "./vowel_svd_flight.mjs";
import { measureCrossBandLink1D } from "./cross_band_link.mjs";
import { measureAirCaress1D } from "./air_caress.mjs";
import { evaluateMirror16 } from "./mirror_audit.mjs";
import { evaluateYataEarFalsifiers } from "./yata_ear_bridge.mjs";
import { evaluateBlindPhoneticAsr } from "./blind_phoneme_asr.mjs";
import {
  decimate48kTo24kAir,
  auditOnAir24kSurvival,
  auditOctaveYodelAndBoxChimera,
  auditSpectralApparition1D,
} from "./core_blindspots.mjs";
import { inspectSingle } from "../concepts/cinderella/ear/glassbox_ear.mjs";

export const UNIFIED_GATE_DEFAULTS = Object.freeze({
  minCaressPct: 65,
  minAxes10Pct: 50,
  maxCoreVeto: 0,
  maxDiagDefects: 2,
  maxYataFired: 0,
  requireMimiPass: true,
  requireSobrietyPass: true,
  requireLinkCoherent: true,
  allowGlottalSilkCaressRescue: true,
  rejectPaperTubeInCaress: false,
  includeCinderellaCheck: false,
  includeBlindAsrCheck: false,
  onAir24k: false,
  expectedText: null,
});

function deriveCinderellaTier(gb) {
  const noticedKinds = [...new Set(gb.likely_noticed.map((x) => x.kind))];
  const riskKinds = [...new Set(gb.stream_segregation_risk.map((x) => x.kind))];
  const evidenceKinds = [...new Set(gb.insufficient_evidence.map((x) => x.kind))];
  let tier = "PASS_CLEAN_FUSED";
  if (noticedKinds.length > 0 && riskKinds.length > 0) tier = "WARN_DUAL_DEFECT";
  else if (riskKinds.includes("paper_tube_aperiodic_starvation")) tier = "WARN_PAPER_TUBE_STARVED";
  else if (riskKinds.includes("double_pulse_2f0_flutter_veil")) tier = "WARN_DOUBLE_PULSE_2F0_FLUTTER";
  else if (riskKinds.length > 0) tier = "WARN_STREAM_SEGREGATION_RISK";
  else if (noticedKinds.includes("syllabic_modulation_slur_collapse")) tier = "WARN_SYLLABIC_SLUR_COLLAPSE";
  else if (noticedKinds.length > 0) tier = "WARN_VOICED_WARBLE_OR_CUT";
  else if (evidenceKinds.includes("kawaii_silk_husky_candidate")) tier = "PASS_KAWAII_SILK_FUSED";
  return { tier, noticedKinds, riskKinds, evidenceKinds };
}

export function evaluateUnifiedGate(samples, sampleRate, opts = {}) {
  const cfg = { ...UNIFIED_GATE_DEFAULTS, ...opts };

  const onAirRep = cfg.onAir24k ? auditOnAir24kSurvival(samples, sampleRate) : null;
  const airStream = cfg.onAir24k ? decimate48kTo24kAir(samples, sampleRate) : null;
  const evalSamples = airStream ? airStream.samples24k : samples;
  const evalSr = airStream ? airStream.sr24k : sampleRate;
  const yodelChimeraRep = cfg.onAir24k
    ? auditOctaveYodelAndBoxChimera(evalSamples, evalSr)
    : null;
  const apparitionRep = cfg.onAir24k
    ? auditSpectralApparition1D(evalSamples, evalSr)
    : null;

  const mimi = evaluateMimi01(evalSamples, evalSr);
  const sobriety = measureVowelSobriety(evalSamples, evalSr);
  const link = measureCrossBandLink1D(evalSamples, evalSr);
  const caress = measureAirCaress1D(evalSamples, evalSr);
  const mirror = evaluateMirror16(evalSamples, evalSr);
  const yata = evaluateYataEarFalsifiers(evalSamples, evalSr, { mirrorResult: mirror });
  const flight = measureFlightVowelSvd(evalSamples, evalSr);
  const cinderella = inspectSingle({ samples: evalSamples, sr: evalSr });
  const cTier = deriveCinderellaTier(cinderella);
  const mod = cinderella.models.modulationModel;

  const mimiPass = !cfg.requireMimiPass || mimi.rules.SOLO.status === "PASS";
  const sobrietyPass = !cfg.requireSobrietyPass || sobriety.status === "SOBER_CRISP";
  const linkPass = !cfg.requireLinkCoherent || link.status === "COHERENT";

  const silkRescuePass =
    cfg.allowGlottalSilkCaressRescue &&
    mod.mucosalSub3kAccRatio <= 0.45 &&
    mod.f0HalfCorr >= 0.45 &&
    mod.fastlRoughness < 0.048 &&
    cTier.noticedKinds.length === 0 &&
    cTier.riskKinds.length === 0;
  const rawCaressPass =
    !caress.electricClickFlag &&
    caress.caressScorePct >= cfg.minCaressPct &&
    (!cfg.rejectPaperTubeInCaress || !cinderella.models.dModel.paperTubeStarved);
  const caressPass = rawCaressPass || (mimiPass && silkRescuePass);

  const mirrorCorePass = mirror.coreVetoCount <= cfg.maxCoreVeto;
  const mirrorDiagPass = mirror.diagDefectCount <= cfg.maxDiagDefects;
  const yataItems = yata.axes || yata.falsifiers || yata.results || [];
  const yataFiredList = yataItems
    .filter((x) => x.triggered || x.fired || x.status === "FAIL")
    .map((x) => x.id || x.axisId || x.code);
  const yataPass = yataFiredList.length <= cfg.maxYataFired;
  const axes10Pass = mirror.total10Pct >= cfg.minAxes10Pct;

  const trigMirrors = mirror.mirrors.filter((m) => m.triggered).map((m) => m.id);

  const checks = [
    {
      id: "MIMI_01",
      pass: mimiPass,
      value: `${mimi.rules.SOLO.status} (events=${mimi.rules.SOLO.count}, max=+${mimi.rules.SOLO.maxViolationDb}dB)`,
      threshold: "SOLO=PASS (0 events)",
    },
    {
      id: "VOWEL_SOBRIETY",
      pass: sobrietyPass,
      value: `${sobriety.status} (${sobriety.sobrietyScorePct}%, drift=${sobriety.plateauDriftDb}dB, comb=${sobriety.pharyngealCombDb}dB)`,
      threshold: "SOBER_CRISP (flags=[])",
    },
    {
      id: "CROSS_BAND_LINK_01",
      pass: linkPass,
      value: `${link.status} (diffCos=${link.diffCosine.toFixed(3)}, mad=${link.balanceMadDb}dB)`,
      threshold: "COHERENT",
    },
    {
      id: "AIR_CARESS_1D",
      pass: caressPass,
      value: `${caress.caressScorePct}% (mucAcc=${mod.mucosalSub3kAccRatio}, H1Lock=${mod.f0HalfCorr}, silkRescue=${silkRescuePass}, click=${caress.electricClickFlag})`,
      threshold: `>= ${cfg.minCaressPct}% or Mucosal+H1SilkLock & no click`,
    },
    {
      id: "MIRROR_31_CORE",
      pass: mirrorCorePass,
      value: `coreVeto=${mirror.coreVetoCount}`,
      threshold: `<= ${cfg.maxCoreVeto}`,
    },
    {
      id: "MIRROR_31_DIAG",
      pass: mirrorDiagPass,
      value: `diagDefect=${mirror.diagDefectCount} [${trigMirrors.join(", ") || "none"}]`,
      threshold: `<= ${cfg.maxDiagDefects}`,
    },
    {
      id: "YATA_EAR_F79_F93",
      pass: yataPass,
      value: `fired=${yataFiredList.length}/${yataItems.length} [${yataFiredList.join(", ") || "none"}]`,
      threshold: `<= ${cfg.maxYataFired}`,
    },
    {
      id: "AXES_10_PHYSIOLOGY",
      pass: axes10Pass,
      value: `${mirror.total10Pct}%`,
      threshold: `>= ${cfg.minAxes10Pct}%`,
    },
  ];

  if (cfg.includeCinderellaCheck) {
    const cinderellaPass = cTier.noticedKinds.length === 0 && cTier.riskKinds.length === 0;
    checks.push({
      id: "CINDERELLA_GLASSBOX",
      pass: cinderellaPass,
      value: `${cTier.tier} (D=${cinderella.models.dModel.medianD}, H1Lock=${mod.f0HalfCorr}, warble=${cinderella.models.surpriseModel.meanWarble})`,
      threshold: "0 noticed defects & 0 stream segregation risks",
    });
  }

  const runBlindAsr =
    cfg.includeBlindAsrCheck ||
    (typeof cfg.expectedText === "string" && cfg.expectedText.trim().length > 0);
  const blindAsr = runBlindAsr
    ? evaluateBlindPhoneticAsr(evalSamples, evalSr, cfg.expectedText || "")
    : null;
  if (blindAsr) {
    checks.push({
      id: "BLIND_PHONEME_ASR",
      pass: blindAsr.pass,
      value: `${blindAsr.pass ? "PASS" : "REJECT"} (acc=${blindAsr.accuracyPct}%, CER=${blindAsr.cerPct}%, Q=${blindAsr.decodedSokuonCount}/${blindAsr.expectedSokuonCount}, span=${blindAsr.cochlearVowelSpanDb}dB)`,
      threshold: "Blind 1D-Waveform Cochlear-CMN Phoneme ASR pass & sokuon match",
    });
  }

  if (onAirRep) {
    checks.push({
      id: "ONAIR_24K_SURVIVAL",
      pass: onAirRep.pass,
      value: `${onAirRep.pass ? "PASS" : "REJECT"} (sib=${onAirRep.sibilantFrames48k}, collapsed=${onAirRep.collapsedAlveolarFrames}, maxLoss=${onAirRep.maxSibilantAirLossDb}dB, mimi24=${onAirRep.mimi24kStatus})`,
      threshold: "24 kHz halfband air sibilant survival & 0 decimation clicks",
    });
  }
  if (yodelChimeraRep) {
    checks.push({
      id: "MANIFOLD_YODEL_CHIM",
      pass: yodelChimeraRep.pass,
      value: `${yodelChimeraRep.pass ? "PASS" : "REJECT"} (yodel=${yodelChimeraRep.octaveYodelCount}, maxJump=${yodelChimeraRep.maxContiguousVoicedJumpSt}st, chimeraRun=${yodelChimeraRep.maxChimeraRun})`,
      threshold: "0 contiguous-voiced octave-fold yodels & 0 two-tongue chimera vowels",
    });
  }
  if (apparitionRep) {
    checks.push({
      id: "SPECTRAL_APPARITION",
      pass: apparitionRep.pass,
      value: `${apparitionRep.pass ? "PASS" : "REJECT"} (chirp=${apparitionRep.chirpAbsMed}rad/cv=${apparitionRep.chirpFrozenCv}, kurt=${apparitionRep.glotKurtMed}, midCoh=${apparitionRep.midCohMed}, f0Curv=${apparitionRep.pitchCurveRatio}${apparitionRep.reasons.length ? `, reasons=[${apparitionRep.reasons.join(",")}]` : ""})`,
      threshold: "0 Schroeder phase ghosts, 0 mid-formant mist apparitions & 0 theremin pitch monorails",
    });
  }

  const failedChecks = checks.filter((c) => !c.pass);
  const passed = failedChecks.length === 0;

  return {
    verdict: passed ? "PASS_ALL_GATES" : "REJECT",
    passed,
    passedCount: checks.length - failedChecks.length,
    totalChecks: checks.length,
    failedIds: failedChecks.map((c) => c.id),
    checks,
    observations: {
      flightTractSvd90: flight.tractSvd90,
      durationSec: Number((evalSamples.length / evalSr).toFixed(2)),
      sampleRate: evalSr,
      ...(cfg.onAir24k
        ? {
            masterSampleRate: sampleRate,
            onAir24k: onAirRep,
            yodelChimera: yodelChimeraRep,
            spectralApparition: apparitionRep,
          }
        : {}),
      cinderella: {
        tier: cTier.tier,
        medianD: cinderella.models.dModel.medianD,
        f0HalfCorr: mod.f0HalfCorr,
        mucosalSub3kAccRatio: mod.mucosalSub3kAccRatio,
        airCoreGapDb: cinderella.models.fateModel.airCoreGapDb,
        meanWarble: cinderella.models.surpriseModel.meanWarble,
        paperTubeStarved: cinderella.models.dModel.paperTubeStarved,
        kawaiiSilkFused: mod.kawaiiSilkFused,
        noticedKinds: cTier.noticedKinds,
        riskKinds: cTier.riskKinds,
      },
      ...(blindAsr
        ? {
            blindAsr: {
              pass: blindAsr.pass,
              accuracyPct: blindAsr.accuracyPct,
              cerPct: blindAsr.cerPct,
              expectedSokuonCount: blindAsr.expectedSokuonCount,
              decodedSokuonCount: blindAsr.decodedSokuonCount,
              cochlearVowelSpanDb: blindAsr.cochlearVowelSpanDb,
              reasons: blindAsr.reasons,
            },
          }
        : {}),
    },
    raw: {
      mimi,
      sobriety,
      link,
      caress,
      mirror,
      yata,
      flight,
      cinderella,
      ...(blindAsr ? { blindAsr } : {}),
      ...(onAirRep ? { onAir24k: onAirRep } : {}),
      ...(yodelChimeraRep ? { yodelChimera: yodelChimeraRep } : {}),
      ...(apparitionRep ? { spectralApparition: apparitionRep } : {}),
    },
  };
}

export function evaluateCinderellaGate(samples, sampleRate, opts = {}) {
  return evaluateUnifiedGate(samples, sampleRate, {
    ...opts,
    rejectPaperTubeInCaress: true,
    includeCinderellaCheck: true,
  });
}

export function evaluateFullEarGate(samples, sampleRate, expectedText, opts = {}) {
  return evaluateCinderellaGate(samples, sampleRate, {
    ...opts,
    expectedText: expectedText ?? opts.expectedText ?? "",
    includeBlindAsrCheck: true,
  });
}

export function evaluateBroadcastAirGate(samples, sampleRate, expectedText = null, opts = {}) {
  const hasText = typeof expectedText === "string" && expectedText.trim().length > 0;
  if (hasText) {
    return evaluateFullEarGate(samples, sampleRate, expectedText, { ...opts, onAir24k: true });
  }
  return evaluateUnifiedGate(samples, sampleRate, { ...opts, onAir24k: true });
}

export function formatUnifiedGateReport(res, label = "audio") {
  const cObs = res.observations.cinderella;
  const cSuffix = cObs ? ` | Cinderella=${cObs.tier}(D=${cObs.medianD}, H1=${cObs.f0HalfCorr})` : "";
  const asrObs = res.observations.blindAsr;
  const asrSuffix = asrObs ? ` | BlindASR=${asrObs.accuracyPct}%(Q=${asrObs.decodedSokuonCount}/${asrObs.expectedSokuonCount})` : "";
  const lines = [
    `[Unified Gate] ${label} -> ${res.verdict} (${res.passedCount}/${res.totalChecks} passed) | dur=${res.observations.durationSec}s @ ${res.observations.sampleRate}Hz | FlightSVD=${res.observations.flightTractSvd90}${cSuffix}${asrSuffix}`,
  ];
  for (const c of res.checks) {
    const mark = c.pass ? "PASS" : "FAIL";
    lines.push(`  [${mark}] ${c.id.padEnd(19)} : ${c.value}  (req: ${c.threshold})`);
  }
  return lines.join("\n");
}
