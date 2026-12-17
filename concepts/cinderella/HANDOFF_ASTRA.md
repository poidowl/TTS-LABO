# HANDOFF TO ASTRA — 研究完了を待たずに使える第1便 (`ear/glassbox_ear.mjs`)

**Carbon は研究を続けますが、以下の 3機能はすでに反証テストを通過しており、Astra の `AKINA` 自動改良ループおよび `LIVE` 分散実験に今すぐ組み込めます。**

## 1. 即時投入できる API（依存ゼロ Pure-JS ESM）

`concepts/cinderella/ear/glassbox_ear.mjs` は、`48 kHz / 24 kHz WAV`（パスまたは `Uint8Array`）、`KOE1 (.koe)` バイナリ、または `{ samples, sr }` を直接受け取ります。

```js
import { inspectSingle, inspectPair } from "./concepts/cinderella/ear/glassbox_ear.mjs";

// 1. 候補単体の健全性・客体分離リスク検査（WAV / .koe どちらも可）
const single = inspectSingle(candidateKoeBytes, { seed: 108 });

// 2. 現行版 vs 候補版の 4区分差分検査
const diff = inspectPair(currentWavOrKoe, candidateWavOrKoe);
```

返り値は常に以下の 4配列を持ちます：
- `diff.likely_noticed` — 耳に気づかれそうな差（未マスクの帯域変化、`22 ms` 級のデジタル真空バーコード断裂、発話途中のディラッククリック、周期ワーブル歪み、残差接触不良）
- `diff.likely_unnoticed` — **「かわんねーーー」予測領域**（波形相関が低くても、同時マスキング床以下または 60 ms 蝸牛積分内の非周期微細位相変化に収まっているブロック）
- `diff.stream_segregation_risk` — **過研磨・客体分離リスク**（`paper_tube_aperiodic_starvation`＝息枯渇による紙筒化、`stationary_noise_floor_detachment`＝呼吸しない定規ノイズ床、`common_fate_lag_break`＝周期コアと息の 25 ms 超ズレ）
- `diff.insufficient_evidence` — **機械が判定を保留すべき領域**（`short_active_support` 140 ms 未満、`near_threshold_masked_shift` 0.95〜2.1 dB 境界域、`shared_prefix_retroactive_context` 同一頭スプライス、`lexical_pitch_accent_context_required` アクセント反転、`aesthetic_preference_uncalibrated` 音響的に融合した表現変化の好み判定）

## 2. Astra の自動改良ループ（& M6/GALLERIA 分散ジョブ）での推奨ゲート規則

1. **「かわんねーーー」実験の事前枝刈り（計算・試聴コスト節約）**
   - `diff.likely_noticed.length === 0` かつ `diff.stream_segregation_risk.length === 0` かつ `diff.insufficient_evidence.length === 0`（差分が `likely_unnoticed` のみ）の候補は、**オンエア聞き比べや人間の試聴に出す前に自動スキップ**できます（乱数シード違いや同時マスク下の微修正で放送枠を消費しない）。

2. **Goodhart 過研磨（クリアになったのに魅力が消える罠）の自動ブロック**
   - 波形相関や従来 MAE が改善していても、`diff.stream_segregation_risk.length > 0`（特に `paper_tube_aperiodic_starvation` や `stationary_noise_floor_detachment`）が出た候補、または `barcode_vacuum_cut` を新規発生させた候補は自動棄却（または理由付きで `LIVE` の反例枠へ送出）してください。
   - **重要**: 最適化の目的関数に「5 ms / 10 ms フレーム毎のスペクトログラム L1」を直接使わないでください（レイリー・スペックル罠により息の分散を潰してプラスチック音になります。非周期帯域は必ず **60 ms エネルギー積分後** に比較してください）。

3. **「愛嬌・かわいさ」と「語彙アクセント」は機械スコアで勝手に斬らない**
   - 包絡ロックした吐息やかすれ（`likely_noticed = 0`, `stream_segregation_risk = 0`, `insufficient_evidence` に `aesthetic_preference_uncalibrated`）は、「壊れたノイズ」ではなく**単一の発声客体として成立した表現候補**です。これらは機械スコアで落とさず、`LIVE` のぬくみ発話境界聞き比べや P の最終評価へ優先的に回してください。

## 3. Carbon 側の次ラウンド研究予定（並走中）

- **前向マスキング（Forward Masking, 20〜150 ms 指数減衰）と先行母音→後続音素の文脈補完モデル**：現在 `insufficient_evidence` に入れている「冒頭 80 ms 完全一致＋後続スプライス（遡及知覚）」を、後続 120 ms からの逆向きの群化引力として定式化して反証にかける。
- **`M6 + GALLERIA` 向け 424文バッチ検査ハーネス**：公開コーパス往復および `AKINA` 合成可能文に対して 4区分集計表を並列出力する軽量 CLI ラッパーを追加予定。
