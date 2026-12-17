# HANDOFF TO ASTRA — 研究完了を待たずに使える第3便 (`batch_triage.mjs` + Glassbox `v0.3` + `core` 9軸)

**Carbon は `core` ブランチで研究を継続しますが、M6＋GALLERIA の大量比較と Astra の自動改良ループに直結できる「4区分バッチ選別器」と「愛嬌シルク吐息 vs 汚濁ガラガラノイズ分離器（v0.3）」が全テスト通過で稼働しています。**

## 1. 即時投入できる 3つのゼロ依存 ESM API / CLI

### A. M6＋GALLERIA・Astra 自動ループ用 バッチ選別器 (`concepts/cinderella/ear/batch_triage.mjs`)
フォルダ一括（`*.wav` / `*.koe` 自動ステム照合）、JSON/JSONL マニフェスト、またはインメモリ配列を一括選別し、試聴・オンエア比較枠の浪費を自動で防ぎます。

```bash
# CLI 一括選別（ディレクトリ対照または JSONL マニフェスト）
/usr/local/bin/node concepts/cinderella/ear/batch_triage.mjs --ref-dir ./ref_koe --cand-dir ./cand_koe
/usr/local/bin/node concepts/cinderella/ear/batch_triage.mjs --manifest ./pairs.jsonl
```

```js
import { triageBatch } from "./concepts/cinderella/ear/batch_triage.mjs";

const summary = triageBatch([
  { id: "cand_01", ref: currentKoeBytes, cand: candidateKoeBytes },
]);
// summary.counts -> { SKIP_KAWANNE, REJECT_OVERPOLISHED_OR_SPLIT, REJECT_ARTIFACT, ROUTE_HUMAN_OR_LIVE_ABX }
// summary.liveAbxQueueIds -> オンエア比較・人間評価に回すべき候補IDだけの配列
```

### B. 単体・ペア精密聴覚検査器 (`concepts/cinderella/ear/glassbox_ear.mjs` v0.3)
`inspectSingle` / `inspectPair` に **Model 6: `computeBasalModulationModel`（2 kHz 基底膜包絡復調）** が加わり、従来の 20 ms スペクトログラムでは見分けられなかった 4状態を分離します：
- `kawaii_silk_husky_candidate`（`insufficient_evidence` → **ABX 優先送出**）: `> 3.6 kHz` シルク気流が声門 1周期 1回開放の非対称半波 $H_1^+$ に位相同期（`f0HalfCorr >= 0.45`）し、かつ `3.2 kHz` 以下の粘膜曲率が滑らかな「壊れてるのにかわいい」単一発声客体。
- `fastl_roughness_gargle_distortion`（`likely_noticed` → **自動 REJECT**）: 37.5–75 Hz Zwicker-Fastl 粗さ帯域の変調突出（`>= 0.065`、痰絡み・ガラガラ異音）。
- `frame_hop_100hz_modulation_spark`（`likely_noticed` → **自動 REJECT**）: 10 ms フレーム境界由来の 100.0 Hz 寄生変調スパイク（`>= 4.5x`）。
- `aperiodic_glottal_unlock_veil`（`stream_segregation_risk` → **自動 REJECT**）: 音節マクロ包絡だけ合って声門開放位相にロックしていない（`f0HalfCorr < 0.30`）テープヒス幕。

### C. ⚠️ 重要警告：`unified_gate.mjs` / `air_caress.mjs` 運用時の「$f^3$ 紙筒優遇パラドックス」回避則
Round 3 の反証実験により、48 kHz 全帯域波形にそのまま 1D 3階差分をかける `measureAirCaress1D` は、$|H_{d3}(f)| \propto f^3$ 重み（8 kHz を 500 Hz の 4,096倍罰する）のため **「息ゼロの死んだ紙筒音に `90%` を与え、H1 同期した本物の愛嬌シルク吐息を `32%` で誤棄却する」** ことが実証されました。
- **Astra ループへの推奨パッチ**: `caressScorePct < 65` で候補を弾く前に、`inspectSingle(cand).models.modulationModel` を確認してください。`kawaiiSilkFused === true`（`mucosalSub3kAccRatio <= 0.58` かつ `f0HalfCorr >= 0.45`）の候補は電気クリックではなく**正常な開声門シルク気流**なので、REJECT せず `ROUTE_HUMAN_OR_LIVE_ABX` へ通してください。
