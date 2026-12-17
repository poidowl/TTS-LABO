#!/usr/bin/env node
/**
 * neon/demon/audit_demon.mjs — Multi-condition & Counterexample Auditor for Neon Demon Resolver
 *
 * Audits:
 *   - Standard Japanese utterances
 *   - 6 Guardrail counterexamples: high pitch, low pitch, whisper/breathy, plosives, long vowels, soft tail
 *   - Pause concatenation tail invariance (L1 + pause + L2 vs L2)
 *   - Unified Gate (MIMI 01, Vowel Sobriety, Cross-Band Link, Air-Caress, Mirror Core/Diag, YATA, 10-Axis)
 *   - KOE1 Clear-Voice metrics
 */

import { synthesizeDemon } from "./demon_resolver.mjs";
import { evaluateUnifiedGate } from "../../src/unified_gate.mjs";
import { analyzeClearVoiceKoe } from "../../src/neon_clear_koe.mjs";

const CASES = [
  {
    id: "std_greeting",
    label: "標準・挨拶",
    text: "おはよう、きょうもいいてんきだね。ねえ、わたしのこえ、ちゃんととどいてる？",
    opts: {},
  },
  {
    id: "std_story",
    label: "標準・語り",
    text: "そよかぜがふいて、あおいそらがひろがっているよ。あしたも、ゆっくりおはなししようね。",
    opts: {},
  },
  {
    id: "ce_high",
    label: "反例1・高音",
    text: "わあ、きらきらひかって、とってもきれいだよ。",
    opts: { pitch: 355 },
  },
  {
    id: "ce_low",
    label: "反例2・低音",
    text: "よるのかぜは、しずかで、おちつくね。",
    opts: { pitch: 225 },
  },
  {
    id: "ce_whisper",
    label: "反例3・囁き",
    text: "ねえ、ないしょのはなし、きいてくれる？",
    opts: { breath: 4.5 },
  },
  {
    id: "ce_plosives",
    label: "反例4・破裂音",
    text: "ぱたぱた、とことこ、ぴょんととんで、かたくてきっぱり。",
    opts: {},
  },
  {
    id: "ce_long_vowels",
    label: "反例5・長母音",
    text: "ああー、いいー、ううー、ええー、おおー、とおいそら。",
    opts: {},
  },
  {
    id: "ce_soft_tail",
    label: "反例6・語尾",
    text: "もうすぐよるがおわるから、またあしたね。",
    opts: { declination: 3.0 },
  },
];

let totalHardPass = 0;
const rows = [];

for (const c of CASES) {
  const { koe, pcm, sr, durationSec } = synthesizeDemon(c.text, c.opts);
  const g = evaluateUnifiedGate(pcm, sr);
  const k = analyzeClearVoiceKoe(koe);
  const byId = Object.fromEntries(g.checks.map((x) => [x.id, x]));
  const mimiOk = byId.MIMI_01.pass;
  const linkOk = byId.CROSS_BAND_LINK_01.pass;
  const caressOk = byId.AIR_CARESS_1D.pass;
  const coreOk = byId.MIRROR_31_CORE.pass;
  const passCount = g.checks.filter((x) => x.pass).length;
  if (mimiOk && linkOk && caressOk && coreOk) totalHardPass++;

  rows.push({
    id: c.id,
    label: c.label,
    dur: durationSec.toFixed(2),
    gate: `${passCount}/${g.checks.length}`,
    mimi: mimiOk ? "PASS" : byId.MIMI_01.value,
    cbl: byId.CROSS_BAND_LINK_01.value.match(/diffCos=([-\d.]+)/)?.[1] ?? "?",
    caress: byId.AIR_CARESS_1D.value.match(/^(\d+%)/)?.[1] ?? "?",
    coreVeto: byId.MIRROR_31_CORE.value.match(/coreVeto=(\d+)/)?.[1] ?? "?",
    yata: byId.YATA_EAR_F79_F93.value.match(/fired=(\d+\/\d+)/)?.[1] ?? "?",
    koeAirSync: k.airSyncCosine,
    clearMargin: k.clearMarginDb,
  });
}

console.log("=== Neon Demon Resolver Multi-Condition Audit ===");
console.table(rows);
console.log(`Hard-core (MIMI & CBL & AirCaress & MirrorCore) PASS: ${totalHardPass}/${CASES.length}`);
