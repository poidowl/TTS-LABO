# Project Cinderella — ガラスの靴仮説 (`concepts/cinderella/`)

**「人間が声を聞いたとき、何が変わると違う声に聞こえ、何を変えても同じ声に聞こえるのか。」**  
**What transforms a voice into a different auditory object, and what transformations leave the perceived voice invariant?**

`core` ブランチ上で、ブラックボックス重み 0 Byte・録音素材 0 Byte の純粋な数理モデルと自己反証実験により「ガラスの靴（耳の不変条件・客体分離境界・愛嬌吐息と汚濁ノイズの境界）」を特定する長期研究拠点です。成功した物差しだけでなく、**「どの物理量・どの初期定式化では人間の耳を説明できなかったか（棄却・破綻した仮説 全12件）」** を一切消さずに研究資産として蓄積します。

## 現在地（Round 3 / Glassbox v0.3 + M6/GALLERIA バッチ選別器 + `core` 9軸統合完了）

| 段階 | 状態 | 実装・記録先 | 到達内容 |
| :--- | :---: | :--- | :--- |
| **第1段階：過去実験の発掘** | 完了 | [`FINDINGS.md`](./FINDINGS.md) §1 | 全ブランチから聴感と物理指標が乖離した 4象限（かわんねー／構造盲点／過研磨紙筒／愛嬌ある破綻）を体系化 |
| **第2段階：数理モデル探索** | 第3周完了 | [`HYPOTHESES.md`](./HYPOTHESES.md) | 8軸複合モデル（蝸牛圧縮実効次元・5帯域非同期ターン・周期非周期境界ロック・AR(2)予測誤差回収・2D STRF格子・因果前方時間マスキング・同一頭遡及スプライス結合・**2 kHz 基底膜非対称 H1 声門開放変調ロック**）を定式化。敗北した初期仮説 **12件** を完全保存 |
| **第3段階：積極的反証実験** | 第3周完了 | [`experiments/run_stage1_to_3.mjs`](./experiments/run_stage1_to_3.mjs) | 単一指標破壊音声＋前方マスキング影対照＋82 ms 同一頭スプライス対照＋**「愛嬌シルク吐息 vs 62 Hz ガラガラ粗さ vs 100 Hz 火の粉 vs 非同期ヒス幕」同一マクロ包絡 4対照**＋**全帯域 1D 躍度 $f^3$ 紙筒パラドックス証明**を 100% 再現 |
| **第4段階：機械の耳（Glassbox）** | v0.3 稼働 | [`ear/glassbox_ear.mjs`](./ear/glassbox_ear.mjs) | 任意の WAV / `.koe` 単体・ペアを「気づかれそう／気づかれなさそう／客体分離リスク／根拠不足（愛嬌候補含む）」の 4区分へ分解 |
| **第5段階：Astra・分散実験還元** | 第3便納品 | [`ear/batch_triage.mjs`](./ear/batch_triage.mjs), [`HANDOFF_ASTRA.md`](./HANDOFF_ASTRA.md) | M6＋GALLERIA・Astra 自動改良ループ向け 4区分バッチ選別 CLI/API（デモ 8ペアで不要試聴枠 75% 事前枝刈り・愛嬌候補と語彙反転のみ ABX 送出）を稼働 |

## クイックスタート（録音不要・依存パッケージゼロ）

```bash
# Cinderella 第0〜第5段階＋Round 3 愛嬌対汚濁変調分離・1D躍度パラドックス全再現スイート
/usr/local/bin/node concepts/cinderella/experiments/run_stage1_to_3.mjs

# M6 + GALLERIA / Astra ループ向け 4区分バッチ選別デモ / ディレクトリ一括検査
/usr/local/bin/node concepts/cinderella/ear/batch_triage.mjs --demo
/usr/local/bin/node concepts/cinderella/ear/batch_triage.mjs --ref-dir dirA --cand-dir dirB

# Core × Cinderella 9軸反Goodhart単体テストスイート
/usr/local/bin/node --test test/core_blindspots.test.mjs
```

## ディレクトリ構成と3つの鉄則

- [`HYPOTHESES.md`](./HYPOTHESES.md) — 数学的仮説の一覧、明示的な**撤回条件**、および棄却された仮説 **12件** の墓標
- [`FINDINGS.md`](./FINDINGS.md) — 過去実験 4象限カタログ、レイリー・スペックル罠、ポーズ内盲点、**愛嬌ハスキー vs 汚濁ガラガラ音の数理境界と 1D 躍度 $f^3$ パラドックス**の実測値
- [`HANDOFF_ASTRA.md`](./HANDOFF_ASTRA.md) — Astra 自動改良ループと M6＋GALLERIA 分散比較が今すぐ使える `glassbox_ear.mjs` & `batch_triage.mjs` プロトコル
- [`experiments/run_stage1_to_3.mjs`](./experiments/run_stage1_to_3.mjs) — 手続き合成のみを用いた自己完結型反証コード
- [`ear/glassbox_ear.mjs`](./ear/glassbox_ear.mjs), [`ear/batch_triage.mjs`](./ear/batch_triage.mjs), [`ear/fs01_mini.mjs`](./ear/fs01_mini.mjs) — 外部依存ゼロの聴覚検査器 v0.3 & 分散バッチ選別器

**鉄則**: (1) 失敗した仮説は消さずに残す。(2) 音源バイナリ（`*.wav`, `*.mp4`, `*.koe`）・個人情報・非公開の固有名は一切コミットしない。(3) 途中成果でも随時コミット（自動 push）して並走可能にする。
