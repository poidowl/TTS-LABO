# Project Cinderella — ガラスの靴仮説 (`concepts/cinderella/`)

**「人間が声を聞いたとき、何が変わると違う声に聞こえ、何を変えても同じ声に聞こえるのか。」**  
**What transforms a voice into a different auditory object, and what transformations leave the perceived voice invariant?**

「ガラスの靴（耳の不変条件と分離境界）」の形を、ブラックボックス重み 0 Byte・録音素材 0 Byte の純粋な数理モデルと反証実験で特定する長期研究拠点です。成功した物差しだけでなく、**「どの物理量では人間の耳を説明できなかったか（棄却・破綻した仮説）」** をすべて消さずに研究資産として蓄積します。

## 現在地（Phase 1 完了 → Phase 2 拡張中）

| 段階 | 状態 | 実装・記録先 | 到達内容 |
| :--- | :---: | :--- | :--- |
| **第1段階：過去実験の発掘** | 完了 | [`FINDINGS.md`](./FINDINGS.md) §1 | 全ブランチから聴感と物理指標が乖離した 4象限（かわんねー／盲点／過研磨紙筒／愛嬌ある破綻）を体系化 |
| **第2段階：数理モデル探索** | 第1周完了 | [`HYPOTHESES.md`](./HYPOTHESES.md) | 5軸モデル（蝸牛圧縮実効次元・5帯域非同期ターン・周期非周期境界ロック・AR(2)予測誤差回収・2D STRF格子錯視）を定式化。初期失敗 4仮説も保存 |
| **第3段階：積極的反証実験** | 第1周完了 | [`experiments/run_stage1_to_3.mjs`](./experiments/run_stage1_to_3.mjs) | 単一指標（`H1` 単独・`H3` 単独・`H5` 単独・包絡単独）を意図的に壊す敵対的合成音 4種＋未知エンジン（単一ワイヤ減算合成・`KOE1` `.koe`）で交差検証 |
| **第4段階：機械の耳（Glassbox）** | v0.1 稼働 | [`ear/glassbox_ear.mjs`](./ear/glassbox_ear.mjs) | 任意の WAV / `.koe` 単体またはペアから「気づかれそう／気づかれなさそう／客体分離リスク／根拠不足」の 4区分を出力 |
| **第5段階：Astra・本番還元** | 第1便納品 | [`HANDOFF_ASTRA.md`](./HANDOFF_ASTRA.md) | 「かわんねー」候補の事前枝刈り・過研磨（紙筒化）拒絶・根拠不足領域の人間/オンエア委譲プロトコルを即時利用可能化 |

## クイックスタート（録音不要・依存パッケージゼロ）

リポジトリルートから Node.js（v20+）のみで全実験と自己反証スイートが再現できます。

```bash
# 第0〜第4段階の全再現実験と敵対的反証テストを実行
/usr/local/bin/node concepts/cinderella/experiments/run_stage1_to_3.mjs

# 任意の WAV または KOE1 (.koe) 単体の Glassbox 検査
/usr/local/bin/node concepts/cinderella/ear/glassbox_ear.mjs path/to/voice.koe

# 基準音と候補音ペアの 4区分差分検査
/usr/local/bin/node concepts/cinderella/ear/glassbox_ear.mjs ref.wav candidate.wav
```

## ディレクトリ構成と運用原則

- [`HYPOTHESES.md`](./HYPOTHESES.md) — 数学的仮説の一覧、各仮説の明示的な**撤回条件（Falsification Criteria）**、および既に棄却・修正された初期仮説の墓標
- [`FINDINGS.md`](./FINDINGS.md) — 過去実験の発掘カタログ、差分の鏡で露呈した失敗（レイリー・スペックル罠など）、単一指標破壊テストの実測値
- [`HANDOFF_ASTRA.md`](./HANDOFF_ASTRA.md) — Astra および `LIVE` 分散実験が研究完了を待たずに今すぐ使える API と判定ルール
- [`experiments/`](./experiments/) — 手続き合成のみを用いた 100% 再現可能な反証コード（音源ファイル非同梱）
- [`ear/`](./ear/) — `WAV` / `KOE1 (.koe)` 対応 Glassbox 聴覚検査器

**鉄則**: 失敗した仮説は消さずに残す。音源バイナリ（`*.wav`, `*.mp4`, `*.koe`）・個人情報・非公開の固有名は一切コミットしない。
