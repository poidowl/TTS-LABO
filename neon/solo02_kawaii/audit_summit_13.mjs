/**
 * neon/solo02_kawaii/audit_summit_13.mjs
 *
 * Reproducible 13-sentence Unified Gate audit for Astra-Crystal Summit presets
 * directly on top of solo02.wasm (0 KB neural weights).
 *
 * Usage:
 *   node neon/solo02_kawaii/audit_summit_13.mjs [preset]
 *   (default preset: astra_summit_v2)
 */
import { synthSolo02 } from "../../src/engines/solo02.mjs";
import { evaluateUnifiedGate } from "../../src/unified_gate.mjs";
import { renderKoe1Crystal48k, CRYSTAL_PRESETS } from "./crystal_koe1_renderer.mjs";

const SENTENCES = [
  ["00", "あしたの、ちゃいろい、そら。"],
  ["01", "おまちください。"],
  ["02", "あかいりんごを、たべよう。"],
  ["03", "まだかな、もういいよ。"],
  ["04", "うみのむこうに、ふねがみえる。"],
  ["05", "まあるい、おつきさま。"],
  ["06", "あおいえのぐで、かこう。"],
  ["07", "きょうも、えがおで、いこう。"],
  ["08", "おはよう、いいあさだね。"],
  ["09", "つぎのおだいは、こちらです。"],
  ["10", "ここからは、わたしが、ごあんないします。"],
  ["11", "それでは、またあした、あいましょう。"],
  ["L2", "ねえねえ、きょおの、はいしん、たのしみだね。"],
];

const preset = process.argv[2] || "astra_summit_v2";
if (!CRYSTAL_PRESETS[preset]) {
  console.error(`Unknown preset "${preset}". Available: ${Object.keys(CRYSTAL_PRESETS).join(", ")}`);
  process.exit(1);
}

let totalPass = 0, p8 = 0, p7 = 0, yata0 = 0;
const failHist = {};

console.log(`=== Astra-Crystal Summit 13-Sentence Audit (${preset}) ===`);
for (const [id, text] of SENTENCES) {
  const base = synthSolo02(text);
  const { samples, sr } = renderKoe1Crystal48k(base.koe, preset);
  const g = evaluateUnifiedGate(samples, sr);
  totalPass += g.passedCount;
  if (g.passedCount === g.totalChecks) p8++;
  if (g.passedCount >= 7) p7++;
  if (g.raw.yata.triggeredCount === 0) yata0++;
  for (const f of g.failedIds) failHist[f] = (failHist[f] || 0) + 1;
  console.log(
    `  ${id} | ${g.passedCount}/${g.totalChecks} | Air=${Math.round(g.raw.caress.caressScorePct)}%(clk=${g.raw.caress.electricClickFlag}) | CBL=${g.raw.link.diffCosine.toFixed(3)} | YATA=${g.raw.yata.triggeredCount}/15 | fails=${g.failedIds.join(",") || "NONE"}`,
  );
}
console.log(
  `SUMMARY (${preset}): total=${totalPass}/${SENTENCES.length * 8} | 8/8=${p8}/13 | >=7/8=${p7}/13 | YATA0=${yata0}/13 | fails=${JSON.stringify(failHist)}`,
);
