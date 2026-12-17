# Project Cinderella — ガラスの靴仮説 (`concepts/cinderella/`)

**「人間が声を聞いたとき、何が変わると違う声に聞こえ、何を変えても同じ声に聞こえるのか。」**  
**What transforms a voice into a different auditory object, and what transformations leave the perceived voice invariant?**

`core` ブランチ上で、ブラックボックス重み 0 Byte・録音素材 0 Byte の純粋な数理モデルと自己反証実験により「ガラスの靴（耳の不変条件と客体分離境界）」を特定する長期研究拠点です。成功した物差しだけでなく、**「どの物理量・どの初期定式化では人間の耳を説明できなかったか（棄却・破綻した仮説）」** を一切消さずに研究資産として蓄積します。

## 現在地（Round 2 / Glassbox v0.2 + `core` 8軸統合完了）

| 段階 | 状態 | 実装・記録先 | 到達内容 |
| :--- | :---: | :--- | :--- |
| **第1段階：過去実験の発掘** | 完了 | [`FINDINGS.md`](./FINDINGS.md) §1 | 全ブランチから聴感と物理指標が乖離した 4象限（かわんねー／構造盲点／過研磨紙筒／愛嬌ある破綻）を体系化 |
| **第2段階：数理モデル探索** | 第2周完了 | [`HYPOTHESES.md`](./HYPOTHESES.md) | 7軸複合モデル（蝸牛圧縮実効次元・5帯域非同期ターン・周期非周期境界ロック・AR(2)予測誤差回収・2D STRF格子・因果前方時間マスキング・同一頭遡及スプライス結合）を定式化。敗北した初期仮説 **9件** を完全保存 |
| **第3段階：積極的反証実験** | 第2周完了 | [`experiments/run_stage1_to_3.mjs`](./experiments/run_stage1_to_3.mjs) | 単一指標破壊音声 4種＋前方マスキング影内外対照（`8 ms` vs `115 ms`）＋`82 ms` 完全一致頭からの急峻/緩徐スプライス対照＋未知エンジン（24 kHz WAV / `KOE1` `.koe`）で 100% 再現検証 |
| **第4段階：機械の耳（Glassbox）** | v0.2 稼働 | [`ear/glassbox_ear.mjs`](./ear/glassbox_ear.mjs) | 任意の WAV / `.koe` 単体・ペアを「気づかれそう／気づかれなさそう／客体分離リスク／根拠不足」の 4区分へ分解（無音ポーズ `60 dB` レンジ＆臨界帯域ピーク監視対応） |
| **第5段階：Astra・`core` 還元** | 第2便納品 | [`HANDOFF_ASTRA.md`](./HANDOFF_ASTRA.md), [`../../src/core_blindspots.mjs`](../../src/core_blindspots.mjs) | `core_blindspots.mjs` 8軸反証スイート＆ [`../core/index.html`](../core/index.html) 実聴スタジオと直結し、自動改良ループから即時呼び出し可能 |

## クイックスタート（録音不要・依存パッケージゼロ）

```bash
# Cinderella 第0〜第4段階＋Round 2 前方マスキング・遡及連続性の全再現反証スイート
/usr/local/bin/node concepts/cinderella/experiments/run_stage1_to_3.mjs

# Core × Cinderella 8軸反Goodhart単体テストスイート
/usr/local/bin/node --test test/core_blindspots.test.mjs

# 任意の WAV または KOE1 (.koe) 単体 / ペアの Glassbox 検査
/usr/local/bin/node concepts/cinderella/ear/glassbox_ear.mjs path/to/voice.koe
/usr/local/bin/node concepts/cinderella/ear/glassbox_ear.mjs ref.wav candidate.wav
```

## ディレクトリ構成と3つの鉄則

- [`HYPOTHESES.md`](./HYPOTHESES.md) — 数学的仮説の一覧、明示的な**撤回条件**、および棄却された初期仮説 9件の墓標
- [`FINDINGS.md`](./FINDINGS.md) — 過去実験 4象限カタログ、レイリー・スペックル罠、Round 2 で露呈した無音ポーズ盲点と前方マスキング境界の実測値
- [`HANDOFF_ASTRA.md`](./HANDOFF_ASTRA.md) — Astra 自動改良ループが研究完了を待たずに今すぐ使える API と判定プロトコル
- [`experiments/run_stage1_to_3.mjs`](./experiments/run_stage1_to_3.mjs) — 手続き合成のみを用いた自己完結型反証コード
- [`ear/glassbox_ear.mjs`](./ear/glassbox_ear.mjs), [`ear/fs01_mini.mjs`](./ear/fs01_mini.mjs) — 外部ブランチ依存ゼロの Glassbox 聴覚検査器 v0.2

**鉄則**: (1) 失敗した仮説は消さずに残す。(2) 音源バイナリ（`*.wav`, `*.mp4`, `*.koe`）・個人情報・非公開の固有名は一切コミットしない。(3) 途中成果でも随時コミット（自動 push）して並走可能にする。
