# TTS-LABO & Genesis 館内案内板（Live Facility Map）

更新日: 2027-01-02

`main` は正面パンフレット。実験コードは各棟のブランチに置く。棚卸しは [BRANCH-INVENTORY.md](concepts/astra/BRANCH-INVENTORY.md)。

## 1. 稼働中の本館4棟＋別館1棟

| 棟 | 役割 | 正本ブランチ / 場所 | 現在の到達点 | 次の1手 |
| :--- | :--- | :--- | :--- | :--- |
| **A棟：発声（口）** | 12 B 話者中立篩・3連 ODE | [`Neon`](https://github.com/poidowl/TTS-LABO/tree/Neon) `48dc2b0` の `neon/dm/` | コードの `DM_RANK` は `DM06`。再開ゲート名は `DM10 → DM06`。先頭は Crystal-H1 `DM12` と hiss 修正のあと、日本語 `langs` 受け皿の合流。コア密度の実測は 11.02 / 100行。`Neon-dm-restart` `bc3b728` は祖先 | `ja` 受け皿は [`neon/dm/langs/`](https://github.com/poidowl/TTS-LABO/tree/Neon/neon/dm/langs)。他言語は未移植 |
| **B棟：知覚（耳）** | 純DSP音素認識・整列・8関門 | [`mimi`](https://github.com/poidowl/TTS-LABO/tree/mimi) `212d1d7` ＋ [`src/unified_gate.mjs`](src/unified_gate.mjs) | MIMI R22、1.40 MB。JSUT held-out PER 13.30%。FLEURS 319本 34.64%、うち FEMALE 21.81%。整列 0.46 ms は R22 README に見当たらない | 発声棟の聴取ゲートへつなぐ作業は未着手 |
| **C棟：文献図書館** | 論文の耳と反証フック | [`docs/paper-ears-kansai-pitch`](https://github.com/poidowl/TTS-LABO/tree/docs/paper-ears-kansai-pitch) `4a8a266` | [`concepts/astra/PAPER-EARS.md`](https://github.com/poidowl/TTS-LABO/blob/docs/paper-ears-kansai-pitch/concepts/astra/PAPER-EARS.md)。リンク付き文献行 692、ラボフック 635 | 新しい違和感を反証フックへ足す |
| **D棟：展示・放送** | ブラウザ試聴と配信掲示 | GitHub Pages / [`LIVE_MACHINE`](https://github.com/poidowl/TTS-LABO/tree/LIVE_MACHINE) `9f79e63` | Summit Bake 02 / Line Dance / WTW 02。本番コードは [`LIVE`](https://github.com/poidowl/TTS-LABO/tree/LIVE) `d28269f` | `LIVE_MACHINE` は保護したまま |
| **別館：出荷工場** | 軽量配布エンジン | [`poidowl/genesis`](https://github.com/poidowl/genesis) `main` `ae57c5b` | slim コミット `16d86f7` は `main` の祖先。純減 6027 行。現行 `npm test` は 28/28 | TTS-LABO 側の関門を通してから一方向に昇格 |

## 2. ブランチ衛生カウンタ

- 実測: TTS-LABO **102** 本 ＋ genesis **13** 本 ＝ **115** 本
- 指示書の現役上限 6 本への整理は未実施。枝の削除・改名はしていない
- アーカイブタグ `archive/2027-01/*`: **0**（[台帳](concepts/astra/ARCHIVE-LEDGER-2027-01.md) のみ。未実行）
- 形式の見分け: KOE1 52 B / DM10 12 B / FS01 132 B / MIMI22 1.40 MB は [RESEARCH.md](concepts/astra/RESEARCH.md)
