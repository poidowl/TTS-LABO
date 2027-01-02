#!/usr/bin/env node
/**
 * Write concepts/jidou/THRESHOLD_INVENTORY.md from current src/mimi_jidou.mjs line numbers.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SRC = path.join(ROOT, "src/mimi_jidou.mjs");
const OUT = path.join(ROOT, "concepts/jidou/THRESHOLD_INVENTORY.md");
const lines = fs.readFileSync(SRC, "utf8").split(/\r?\n/);

const CITED = [
  { re: /21\.4|0\.00437/, source: "Glasberg & Moore ERB-rate formula", kind: "cited" },
  { re: /fantPharynxExp|fantOralExp/, source: "Fant 1966 two-axis tract scaling (as cited in JIDOU_PHYSICS)", kind: "cited" },
  { re: /820\.0 \+ 1850\.0 \* place/, source: "Fujimura 1962 place-dependent nasal zero; 820+1850*place is the in-code linear map", kind: "cited-derived" },
  { re: /215\.0 \* lPhar/, source: "Rothenberg 1968 voice-bar low-pass (code uses 215 Hz)", kind: "cited" },
  { re: /Klatt/, source: "Klatt & Klatt 1990 aspiration / tracheal coupling", kind: "cited" },
  { re: /Stevens/, source: "Stevens 1971/1998 constriction / Reynolds nozzle", kind: "cited" },
];

function classify(lineNo, text) {
  for (const c of CITED) {
    if (c.re.test(text)) return c;
  }
  if (/^\s*[a-zA-Z]+:\s*\{ kind:/.test(text) || /JIDOU_CANON_PHONES/.test(text)) {
    return { source: "canonical phone targets; no per-value citation in file", kind: "hand-set-canonical" };
  }
  if (/durMu|durMin|durMax|omega/.test(text) && lineNo < 580) {
    return { source: "semi-Markov duration / articulator omega; tuned in-repo, no external fit set recorded", kind: "tuned-unspecified" };
  }
  if (/sigmoid\(|>= |<= |< |> /.test(text) && /\d/.test(text)) {
    return { source: "decision threshold; git history shows growth across v1.0-v1.3, tuned on 6-pillar synth + 12-sentence carbon-eval / local recordings", kind: "tuned" };
  }
  return { source: "implementation constant (DSP, clamp, or cost weight)", kind: "implementation" };
}

const rows = [];
const NUM_RE = /(?<![A-Za-z0-9_$.])(-?\d+(?:\.\d+)?)(?![A-Za-z0-9_])/g;
lines.forEach((line, idx) => {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("*")) return;
  NUM_RE.lastIndex = 0;
  const vals = [];
  let m;
  while ((m = NUM_RE.exec(line))) {
    if (m[1] === "0" || m[1] === "1" || m[1] === "2") continue;
    vals.push(m[1]);
  }
  if (!vals.length) return;
  const cls = classify(idx + 1, trimmed);
  rows.push({ line: idx + 1, values: vals.join(", "), kind: cls.kind, source: cls.source, text: trimmed.replace(/\|/g, "\\|").slice(0, 140) });
});

const reviewHits = [
  ["nasalRatio 0.55", /nasalRatio\[t\] - 0\.55/],
  ["localDip 2.5 dB", /localDipDb\[t\] - 2\.5/],
  ["pSub 0.025", /pSub - 0\.025/],
  ["+65 / +220 / +175 Hz bandwidth adds", /65\.0 \* effLip|220\.0 \* tapPulse|175\.0 \* glottalAbduct/],
  ["voice-bar 0.028", /0\.028 \* constr/],
  ["ERB bin 21 nasal scan", /b <= 21/],
  ["pause 130 ms / 13 frames", /pauseFrames = Math.max\(2, Math.round\(13 \* hopScale\)\)|qEnd - qStart >= pauseFrames/],
  ["sil min 11 frames (~110 ms)", /dur < scaleDur\(11\)/],
];

const hitLines = reviewHits.map(([label, re]) => {
  const found = [];
  lines.forEach((ln, i) => { if (re.test(ln)) found.push(i + 1); });
  return `| ${label} | ${found.join(", ") || "not found"} |`;
});

const tuned = rows.filter((r) => r.kind === "tuned" || r.kind === "tuned-unspecified" || r.kind === "hand-set-canonical");
const cited = rows.filter((r) => r.kind.startsWith("cited"));

const md = [];
md.push("# MIMI-Jidou 手置き数値定数インベントリ");
md.push("");
md.push("対象: `src/mimi_jidou.mjs`。行番号は本ファイル生成時点のソースに対応する。");
md.push("0/1/2 とコメント行は除外。完全な数値リテラル一覧は `node tools/carbon-eval/inventory_jidou_thresholds.mjs` で再生成できる。");
md.push("");
md.push("## 判定基準");
md.push("");
md.push("- **cited**: ファイル内または標準式として出典が追える");
md.push("- **cited-derived**: 出典はあるが、実装の線形写像・係数はコード側の選択");
md.push("- **hand-set-canonical**: 音素ターゲット。外部コーパスでの再推定記録なし");
md.push("- **tuned**: 判定閾値。v1.0–v1.3 で増加。調整セットは 6 本柱の合成音声、carbon-eval 12 文、および README が触れる実録音（リポジトリ非同梱）");
md.push("- **implementation**: FFT・クランプ・コスト重みなど");
md.push("");
md.push("封印 held-out (`tools/carbon-eval/heldout_ja.json`) は本インベントリ作成後も調整に使っていない。");
md.push("");
md.push("## レビューで指摘された閾値");
md.push("");
md.push("| 指摘 | file:line |");
md.push("| :--- | :--- |");
md.push(...hitLines);
md.push("");
md.push(`## 出典が追える定数 (${cited.length} 行)`);
md.push("");
md.push("| line | values | kind | source | text |");
md.push("| ---: | :--- | :--- | :--- | :--- |");
for (const r of cited) md.push(`| ${r.line} | ${r.values} | ${r.kind} | ${r.source} | \`${r.text}\` |`);
md.push("");
md.push(`## 手置き・調整された判定定数 (${tuned.length} 行)`);
md.push("");
md.push("| line | values | kind | tuned-on / source | text |");
md.push("| ---: | :--- | :--- | :--- | :--- |");
for (const r of tuned) md.push(`| ${r.line} | ${r.values} | ${r.kind} | ${r.source} | \`${r.text}\` |`);
md.push("");
md.push(`## 実装定数を含む全数値行: ${rows.length}`);
md.push("");
md.push("実装定数の全行は長いので、判定に効く行だけ上表に出した。再計測時は inventory スクリプトの JSON を使う。");
md.push("");

fs.writeFileSync(OUT, md.join("\n"));
console.log(`wrote ${OUT} cited=${cited.length} tuned=${tuned.length} all=${rows.length}`);
