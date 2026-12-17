#!/usr/bin/env node
/**
 * neon/glassbox/hari_audit.mjs — 『玻璃 (HARI)』リポジトリ全成果・統一品質ゲート監査ハーネス
 *
 * TTS-LABO の Single Source of Truth (`evaluateUnifiedGate`: 8大関所) と
 * Flight 8文コーパス (`FLIGHT_8_LINES`) を使い、人間の耳なし・閉ループで
 * 玻璃の弱点（MIMI / Vowel Sobriety / CrossBand Link / AirCaress / Mirror31 / YATA F79-F93 / 10軸生理）を
 * 容赦なく炙り出す。
 */
import { synthKawaiiDistill, KAWAII_DISTILL_PRESETS } from "./kawaii_distill_core.mjs";
import { evaluateUnifiedGate, formatUnifiedGateReport } from "../../src/unified_gate.mjs";

export const HARI_AUDIT_LINES = Object.freeze([
  { id: "otsukare", text: "きょ'うも いちにち'、おつかれさま。" },
  { id: "ohayo", text: "おはよ'う、きょうも いい て'んきだね。" },
  { id: "linedance", text: "らいんだ'んすで、あか'るく うたお'う！" },
  { id: "haru", text: "は'るの かぜ'が そ'よそよ ふ'いて、さく'らが ゆ'れている。" },
]);

export function runHariAudit(presets = Object.keys(KAWAII_DISTILL_PRESETS), lines = HARI_AUDIT_LINES) {
  let totalPass = 0;
  let totalRuns = 0;
  const summary = [];

  for (const preset of presets) {
    console.log(`\n==================== HARI AUDIT: ${preset} ====================`);
    for (const line of lines) {
      totalRuns++;
      const { samples, sr } = synthKawaiiDistill(line.text, { preset });
      const res = evaluateUnifiedGate(samples, sr);
      if (res.passed) totalPass++;
      console.log(formatUnifiedGateReport(res, `${preset}/${line.id}`));
      summary.push({ preset, id: line.id, passed: res.passed, passedCount: res.passedCount, failedIds: res.failedIds, res });
    }
  }
  console.log(`\n>>> HARI OVERALL: ${totalPass}/${totalRuns} PASS_ALL_GATES (8/8) <<<`);
  return { totalPass, totalRuns, summary };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runHariAudit();
}
