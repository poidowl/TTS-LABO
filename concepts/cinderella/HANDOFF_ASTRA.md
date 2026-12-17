# HANDOFF TO ASTRA — 研究完了を待たずに使える第2便 (`core` 8軸統合 + Glassbox `v0.2`)

**Carbon は `core` ブランチで仮説生成と反証を継続しますが、以下の 2 モジュールは全自動テストを通過しており、Astra の本番音声自動改良ループおよび `LIVE` 分散比較実験から今すぐ import して使えます。**

## 1. 即時投入できる 2つのゼロ依存 ESM API

### A. 波形・スコアペアの 4区分 Glassbox 聴覚検査器 (`concepts/cinderella/ear/glassbox_ear.mjs` v0.2)
`48 kHz / 24 kHz WAV`（ファイルパスまたは `Uint8Array`）、`KOE1 (.koe)` バイナリ、または `{ samples, sr }` を直接受け取ります。

```js
import { inspectSingle, inspectPair } from "./concepts/cinderella/ear/glassbox_ear.mjs";

// 1. 候補単体の健全性・客体分離リスク検査（WAV / .koe 両対応）
const single = inspectSingle(candidateKoeBytes, { seed: 108 });

// 2. 現行版 vs 候補版の 4区分差分検査（同時＋前方時間マスキング＆60dBポーズ監視）
const diff = inspectPair(currentWavOrKoe, candidateWavOrKoe);
```

返り値の 4バケット：
- `diff.likely_noticed` — 耳に気づかれそうな差（未マスクの広帯域変化または臨界帯域ピーク突出、回復ポーズ内へのヒス／エコー混入、`22 ms` 級デジタル真空バーコード断裂、`82 ms` 同一頭直後の急峻スプライス `retroactive_splice_discontinuity`、母音内ディラッククリック、周期ワーブル歪み、残差接触不良）
- `diff.likely_unnoticed` — **「かわんねーーー」予測領域**（同時マスキング床以下、強母音オフセット後 `5〜75 ms` の前方時間マスキング影、または `60 ms` 蝸牛エネルギー積分内の非周期微細位相変化）
- `diff.stream_segregation_risk` — **過研磨・客体分離リスク**（`paper_tube_aperiodic_starvation`＝気流枯渇による紙筒化、`stationary_noise_floor_detachment`＝呼吸しない定規ノイズ床、`common_fate_lag_break`＝周期コアと気流の `25 ms` 超ズレ）
- `diff.insufficient_evidence` — **機械が勝手に斬らず保留・委譲すべき領域**（`short_active_support` `<140 ms`、`near_threshold_masked_shift` 境界域、`shared_prefix_retroactive_context` 緩徐分岐、`lexical_pitch_accent_context_required` アクセント反転、`aesthetic_preference_uncalibrated` 単一客体として融合した愛嬌表現の好み判定）

### B. 8軸反 Goodhart 構造監査ゲート (`src/core_blindspots.mjs`)
特徴量トレースやモーラ配分段階での高速ゲートに使えます：
- 既存の 6軸（倍音リブ＆低域吹かれ封鎖・デジタル真空バーコード・F0周期考慮モーラ配分＆40ms下限・サンプル2階差分クリック＆100Hzスパーク＆母音素面うねり）に加え、
- **盲点⑦ `auditRayleighSpeckleTrap`**（60 ms 蝸牛エネルギー一致 ＋ 5 ms 隣接2階差分ミクロ気流 `candMicroSpeckleStdDb >= 1.20 dB` による L1 過研磨プラスチック音ブロック）
- **盲点⑧ `auditCommonFateStreamLock`**（周期コアと高域気流の無符号境界速度ラグ `|bestLagMs| < 25 ms` による客体分離ブロック）
が統合済みです。

## 2. Astra 自動改良ループでの推奨ゲート規則

1. **「かわんねーーー」候補の事前枝刈り**: `likely_noticed = 0` かつ `stream_segregation_risk = 0` かつ `insufficient_evidence = 0`（差分が `likely_unnoticed` のみ）の候補は、オンエア比較枠や人間試聴を消費せず自動スキップ可能。
2. **過研磨（クリアになったのに魅力が消える罠）の自動拒絶**: 波形相関や従来 MAE が改善していても、`stream_segregation_risk.length > 0` または `l1_overpolished_plastic_breath_collapse` が出た候補は自動棄却。**非周期帯域の目的関数に 5〜10 ms 単フレーム L1 を直接使わないこと**（必ず 60 ms エネルギー積分＋ミクロスペックル下限を使う）。
3. **ポーズ内リーク監視**: 無音ポーズを「基準音が無音だから」とマスクして無視しないこと（候補側が `-48 dB` 級のヒスを漏らすと回復後の耳には丸聞こえになる。`glassbox_ear.mjs` v0.2 は `-60 dB` 和集合監視に対応済み）。
4. **「愛嬌ハスキー」は機械スコアで落とさない**: `likely_noticed = 0`, `stream_segregation_risk = 0`, `aesthetic_preference_uncalibrated` の候補は単一話者として融合した有効表現なので、人間評価・オンエア比較へ優先送出する。
