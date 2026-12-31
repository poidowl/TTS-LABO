/**
 * src/unified_gate.mjs — TTS-LABO 統一品質ゲート (Single Source of Truth)
 *
 * 複数のモノサシ（MIMI 0.1 / Vowel Sobriety / Link 01 / Air-Caress 1D /
 * 差分の鏡 31軸 / Yata F79-F93 / 10-Axis 生理プロファイル）を1本の AND ゲートに統合する。
 *
 * 原則:
 *   - どれか1つでも基準未満なら容赦なく REJECT（都合の良い指標だけで PASS にしない）。
 *   - どの指標がなぜ落ちたかを人間・CI・ローカルLLMの全員に一目で分かる形で返す。
 *   - Flight 28-Band SVD も観測値として併記する。
 */

import { evaluateMimi01 } from "./mimi_audit.mjs";
import { measureVowelSobriety, measureFlightVowelSvd } from "./vowel_svd_flight.mjs";
import { measureCrossBandLink1D } from "./cross_band_link.mjs";
import { measureAirCaress1D } from "./air_caress.mjs";
import { evaluateMirror16 } from "./mirror_audit.mjs";
import { evaluateYataEarFalsifiers } from "./yata_ear_bridge.mjs";

export const UNIFIED_GATE_DEFAULTS = Object.freeze({
  minCaressPct: 65,
  minAxes10Pct: 50,
  maxCoreVeto: 0,
  maxDiagDefects: 2,
  maxYataFired: 0,
  requireMimiPass: true,
  requireSobrietyPass: true,
  requireLinkCoherent: true,
});

export function evaluateUnifiedGate(samples, sampleRate, opts = {}) {
  const cfg = { ...UNIFIED_GATE_DEFAULTS, ...opts };

  const mimi = evaluateMimi01(samples, sampleRate);
  const sobriety = measureVowelSobriety(samples, sampleRate);
  const link = measureCrossBandLink1D(samples, sampleRate);
  const caress = measureAirCaress1D(samples, sampleRate);
  const mirror = evaluateMirror16(samples, sampleRate);
  const yata = evaluateYataEarFalsifiers(samples, sampleRate, { mirrorResult: mirror });
  const flight = measureFlightVowelSvd(samples, sampleRate);

  const mimiPass = !cfg.requireMimiPass || mimi.rules.SOLO.status === "PASS";
  const sobrietyPass = !cfg.requireSobrietyPass || sobriety.status === "SOBER_CRISP";
  const linkPass = !cfg.requireLinkCoherent || link.status === "COHERENT";
  const caressPass = caress.caressScorePct >= cfg.minCaressPct && !caress.electricClickFlag;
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
      value: `${caress.caressScorePct}% (jerk/vel=${caress.jerkToVelRatio}, click=${caress.electricClickFlag})`,
      threshold: `>= ${cfg.minCaressPct}% & no click`,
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
      durationSec: Number((samples.length / sampleRate).toFixed(2)),
      sampleRate,
    },
    raw: { mimi, sobriety, link, caress, mirror, yata, flight },
  };
}

export function formatUnifiedGateReport(res, label = "audio") {
  const lines = [
    `[Unified Gate] ${label} -> ${res.verdict} (${res.passedCount}/${res.totalChecks} passed) | dur=${res.observations.durationSec}s @ ${res.observations.sampleRate}Hz | FlightSVD=${res.observations.flightTractSvd90}`,
  ];
  for (const c of res.checks) {
    const mark = c.pass ? "PASS" : "FAIL";
    lines.push(`  [${mark}] ${c.id.padEnd(19)} : ${c.value}  (req: ${c.threshold})`);
  }
  return lines.join("\n");
}
