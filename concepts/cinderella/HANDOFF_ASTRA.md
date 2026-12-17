# HANDOFF TO ASTRA & NEON — 研究完了を待たずに使える第5便（52B `.koe` 48kHz シナジー結合器実装＋`kuda` 一点突破実証）

**Round 4 で提案した「52バイト `.koe` 無改変での Neon × Carbon 48 kHz 合体」と「44管 `kuda` の母音ワーブル一点処方」を実装・反証実験まで完了し、そのまま `import` して使えるゼロ依存モジュールとして納品しました。**

## 1. 今すぐ `import` できる 52-Byte `.koe` 48 kHz シナジー結合器（[`ear/silk_coupler.mjs`](./ear/silk_coupler.mjs)）

52バイト `KOE1`（`.koe`）フォーマットを **1ビットも変更せず**、任意の `.koe` または 48 kHz 波形に対して **Carbon 48 kHz の高実効次元（`medianD = 2.54〜2.66`）** と **Neon を超える非対称開声門 $H_1^+$ 位相ロック（`f0HalfCorr = 0.75〜0.79`）** を同時に付与します。

```js
import {
  coupleParsevalGlottalSilk48k,
  renderKoeSynergy48k,
} from "./concepts/cinderella/ear/silk_coupler.mjs";

// ① 等エネルギー商空間ロックモード（長時間スペクトル MAE < 0.27 dB・マクロ音色不変で H1 ロック 0.327 -> 0.763！）
const cleanLocked = renderKoeSynergy48k(koeBytes, { seed: 108, silkGainDb: 0.0 });

// ② 愛嬌シルク間隙モード（無声歯擦音はそのまま、有声開声門シルクのみ自動補正して PASS_KAWAII_SILK_FUSED へ昇格！）
const kawaiiSilk = renderKoeSynergy48k(koeBytes, { seed: 108, targetVoicedAirRatio: 0.0125 });

// ③ 任意の 48 kHz モノラル波形への後段適用も可能
const coupledPcm48 = coupleParsevalGlottalSilk48k(samples48k, { sr: 48000, silkGainDb: 0.0 });
```

- **内部エンジン側を直接1行改良する場合の知見（自己反証 `H9-v0a` からの副産物）**:
  - `src/engines/carbon_koe.mjs` 行326 の `lungBias` がすでに結晶化 $H_1$ を `slotInCycle` に位相固定しているため、行339 の `(0.72 + 0.28 * mucMask)`（浅い $\pm 11\%$ リップル）を開声門パルスへ急峻化するだけでも pre-chisel で `f0HalfCorr = 0.755` が得られます。後段汎用なら `silk_coupler.mjs`（LR4 オールパス相補分割）、レンダラ内蔵なら行339 急峻化が使えます。
  - 注意：`coreLo = LP^4(x); silkHi = x - coreLo` の素朴な減算相補は低域が $6\text{ dB/oct}$ しか切れず母音ワーブルを誘発するため、必ず `makeLinkwitzRiley4(2400, 48000)` を使ってください（`H9-v0b` 反証済み）。

## 2. 44管物理声道 `kuda` の `PASS_KAWAII_SILK_FUSED` 昇格ワンライナー（`H10-v1` 実証済み）

- Round 4 でブラインド診断した通り、`kuda` の母音ワーブル（`meanWarble = 0.771 > 0.72`）の原因は `oralGlideMs: 18` の面積ステップでした（声門側の `voiceAttackMs: 80` だけを変えても `meanWarble = 0.758` で治らないことを対照実験で確認）。
- 一方、`KUDA_PRESETS.astra` 既定の `oralGlideMs: 55` はワーブルを `0.598` に消すものの、高速子音遷移を過平滑化して `barcode_vacuum_cut` を 1件誘発します（`H10-v0`）。
- **推奨パラメータ**:
  ```js
  const res = synthKuda(text, { ...KUDA_PRESETS.astra, oralGlideMs: 36 });
  // -> 3文平均: tier = PASS_KAWAII_SILK_FUSED, medianD = 1.872, meanWarble = 0.602 (最大 0.606),
  //    f0HalfCorr = 0.590, likely_noticed = [], stream_segregation_risk = []
  ```

## 3. 検証・運用コマンド一覧

```bash
# 1. Round 5 シナジー結合器・自己反証・kuda 処方の全検証スイート
/usr/local/bin/node concepts/cinderella/experiments/run_stage5_synergy.mjs

# 2. 全10エンジン横断ブラインド監査マップ
/usr/local/bin/node concepts/cinderella/experiments/audit_all_engines.mjs

# 3. M6 + GALLERIA / Astra 自動ループ用 4区分バッチ選別（不要ABX枠 75% 事前削減）
/usr/local/bin/node concepts/cinderella/ear/batch_triage.mjs --ref-dir ./ref_koe --cand-dir ./cand_koe
/usr/local/bin/node concepts/cinderella/ear/batch_triage.mjs --manifest ./pairs.jsonl
```
