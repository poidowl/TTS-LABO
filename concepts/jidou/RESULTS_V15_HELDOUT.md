# MIMI-Jidou v1.5 封印 held-out 計測

計測日: 2027-01-02  
対象: Carbon `e5cbdc5e` の `src/mimi_jidou.mjs` を **ロジック無改変** で `concepts/jidou/v15/mimi_jidou.mjs` に vendor（SHA-256 `149b466a9761ae1ab3587188b1302e96e3a897b31694e6417784600f227fcaa1`）。  
ハーネス: `grok` `f5d5d63e` の封印 held-out（PR #73）。`src/mimi_jidou.mjs`（v1.3）と `core` / `main` / `Carbon` は変更していない。  
数値はすべてこの環境で再計測した。未計測のものは「未計測」と書く。封印 held-out は調整に使っていない。

## 1. 事前確認

封印 lock を全件再検証した。

| 対象 | 結果 |
| :--- | :--- |
| `heldout_ja.json` SHA-256 | `3b4ea2fe44a5550a05daa6a8de7ade79c09100e20cded8b92fd314a8a8c9e957`（lock 一致） |
| `heldout_speakers.json` SHA-256 | `44ac2fc0d4a200c2cdb5bdc3a3404c41fe3f30f83a01317c0177cef04ccc3a06`（lock 一致） |
| その場生成 16 文 × 5 話者の 16-bit PCM ハッシュ | **80 / 80 一致** |

同じハーネスで基準を再計測し、事前の数字を再現した。

| 版 | held-out n | かな CER | PER |
| :--- | ---: | ---: | ---: |
| v1.3（`grok` 現行 `src/mimi_jidou.mjs`） | 80 | 131.65% [124.81, 138.80] | 70.81% [66.17, 75.36] |
| v1.4（Carbon `b9dbd52e` を `--jidou-module` で読込） | 80 | **132.86%** [125.91, 139.98] | **71.37%** [66.73, 75.84] |

v1.4 の held-out かな CER 132.86%、PER 71.37%、DEV aris 80.73%、DEV haruko 113.76% は事前報告と一致した。v1.4 対 v1.3 の発話単位勝敗も **8W / 55T / 17L** で一致した。対応ありブートストラップ ΔCER は +1.21 pt、この実行の 95% CI は [-0.11, 2.47]（事前報告の [-0.11, +2.50] とは上限が 0.03 pt 違う。点推定と勝敗は一致）。

v1.3 / v1.4 / v1.5 の held-out ブートストラップはハーネス既定どおり seed `20270103`、2000 回。DEV は seed `20270102`。対応あり差分のブートストラップは seed `20270104`（CER）/ `20270105`（PER）。

## 2. v1.5 を 1 回ずつ走らせた held-out

既定モードは `evaluateMimiJidou(samples, sr, { closedLoop: true })`。  
`strict12B` は同じ波形に `{ closedLoop: true, strict12B: true }` を渡した。

| 条件 | n | かな CER | PER | 閉ループ MAE |
| :--- | ---: | ---: | ---: | ---: |
| v1.3 既定 | 80 | 131.65% [124.81, 138.80] | 70.81% [66.17, 75.36] | 4.907 dB |
| v1.4 既定 | 80 | 132.86% [125.91, 139.98] | 71.37% [66.73, 75.84] | 4.907 dB |
| **v1.5 既定** | 80 | **128.57% [122.04, 135.46]** | **66.40% [61.84, 70.96]** | **4.518 dB** |
| v1.5 `strict12B: true` | 80 | 135.38% [128.96, 141.68] | 70.43% [66.18, 74.81] | 4.518 dB |

マイクロ平均の分子/分母: v1.5 既定 CER 1170/910、PER 1069/1610。`strict12B` CER 1232/910、PER 1134/1610。

### 対応あり比較（held-out、発話単位）

差は候補 − 基準。負が改善。勝敗は発話ごとの率で、候補が低ければ勝ち。

| 比較 | Δ かな CER | CER 95% CI | CER W/T/L | Δ PER | PER 95% CI | PER W/T/L |
| :--- | ---: | :--- | :--- | ---: | :--- | :--- |
| v1.5 既定 − v1.4 | **-4.29** | **[-7.12, -1.22]** | **36 / 28 / 16** | **-4.97** | **[-6.83, -3.26]** | **42 / 30 / 8** |
| v1.5 既定 − v1.3 | **-3.08** | **[-6.09, 0.00]** | **34 / 22 / 24** | **-4.41** | **[-6.30, -2.67]** | **42 / 24 / 14** |
| v1.5 strict12B − v1.4 | +2.53 | [-2.22, 7.37] | 26 / 20 / 34 | -0.93 | [-3.49, 1.44] | 32 / 19 / 29 |
| v1.5 strict12B − v1.3 | +3.74 | [-0.89, 8.45] | 23 / 21 / 36 | -0.37 | [-3.08, 2.15] | 30 / 16 / 34 |
| v1.5 strict12B − v1.5 既定 | +6.81 | [2.81, 10.81] | 16 / 24 / 40 | +4.04 | [2.11, 5.88] | 16 / 22 / 42 |

v1.5 既定は v1.4 に対して held-out CER / PER とも対応あり CI が 0 を含まない。v1.3 に対する CER の CI 上限は 0.00 で、PER の CI は 0 を含まない。`strict12B` は既定より held-out CER が 6.81 pt 悪く、その CI は 0 を含まない。

### 話者別 held-out（n=16）

| 話者 | v1.4 CER | v1.5 既定 CER | v1.5 strict12B CER | v1.4 PER | v1.5 既定 PER | v1.5 strict12B PER |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| koharu | 141.21% [130.11, 155.87] | 146.15% [131.69, 162.43] | 148.35% [133.52, 164.32] | 82.92% [77.14, 89.07] | 76.40% [69.88, 82.71] | 79.19% [72.16, 86.03] |
| aris-robo | 101.10% [88.95, 114.21] | 97.80% [84.80, 111.43] | 107.14% [98.83, 114.67] | 49.07% [42.43, 55.52] | 47.83% [40.56, 54.44] | 52.80% [50.17, 55.52] |
| vocaltrax | 137.36% [128.32, 146.45] | 128.57% [122.16, 135.54] | 135.71% [129.07, 142.86] | 96.58% [92.46, 100.65] | 92.86% [88.67, 96.78] | 98.76% [94.66, 103.07] |
| physio-m92 | 129.12% [116.92, 141.28] | 127.47% [113.11, 141.57] | 144.51% [129.70, 159.67] | 59.32% [52.65, 65.64] | 56.52% [49.04, 63.90] | 64.29% [58.66, 69.70] |
| physio-f265 | 155.49% [142.19, 168.94] | 142.86% [131.09, 154.55] | 141.21% [127.13, 154.91] | 68.94% [65.23, 72.73] | 58.39% [54.68, 63.03] | 57.14% [53.42, 61.52] |

v1.5 既定の held-out CER は koharu だけ v1.4 より上がった（141.21% → 146.15%）。他 4 話者は下がった。

## 3. DEV（ハーネス、aris-nukumi / haruko）

ハーネスの DEV 合成は `grok` の `synthHaruko` / `speakKanaViaAstraAris`。Carbon 本体の合成器とはファイルが一致しない（`src/engines/haruko.mjs` が異なる）。

| 条件 | 話者 | n | かな CER | PER |
| :--- | :--- | ---: | ---: | ---: |
| v1.4 | carbon-aris-nukumi | 12 | 80.73% [69.84, 93.43] | 44.66% [38.77, 51.38] |
| v1.4 | carbon-haruko | 12 | 113.76% [103.27, 127.57] | 86.58% [81.00, 92.97] |
| v1.5 既定 | carbon-aris-nukumi | 12 | 80.73% [70.08, 93.30] | 44.93% [39.39, 51.03] |
| v1.5 既定 | carbon-haruko | 12 | 111.47% [97.93, 128.50] | 69.32% [65.91, 74.02] |
| v1.5 strict12B | carbon-aris-nukumi | 12 | 94.95% [86.22, 103.19] | 54.52% [48.78, 60.05] |
| v1.5 strict12B | carbon-haruko | 12 | 113.76% [102.07, 128.92] | 72.05% [67.65, 77.97] |

DEV 全体（n=24）: v1.5 既定 CER 96.10% [85.90, 107.92]、PER 57.12% [50.81, 63.43]。v1.5 既定 − v1.4 の DEV ΔCER は -1.15 pt [-6.36, 3.90]（10W / 6T / 8L）。

v1.5 既定の DEV 仮説例:

- haruko `s01` `あおいえを、みながらあるく。` → `あおうおえいうおんにるあくらあるっく`（Carbon 報告の開顎 `/a/` 蘇生と同じ文字列）
- aris `s04` `さんぽとあんない、りんごをどうぞ。` → `さうんぽとあいうあいっきうんおあおあろあうあ`

## 4. Carbon 自身の v1.5 評価スクリプト

Carbon `e5cbdc5e` に専用の held-out スクリプトは無い。本体の 12 文スクリプトは次。

```bash
# detached worktree of e5cbdc5e。Carbon ブランチ自体は変更していない
node tools/carbon-eval/run_asr_cer.mjs --engines aris,haruko --backend jidou --out /tmp/carbon-v15-jidou.json
```

このスクリプトは `evaluateMimiJidou` をオプション無し（既定 = Pass-1 自由デコード）で呼ぶ。`strict12B` は渡していない。

| 系統 | n | かなマイクロ CER | 閉ループ MAE | 主張値 | 再現 |
| :--- | ---: | ---: | ---: | ---: | :--- |
| carbon-aris | 12 | **80.73%** | 4.680 dB | Pass-1 80.73% | **一致** |
| carbon-haruko | 12 | **111.47%** | 4.821 dB | Pass-1 111.47% | **一致** |

Carbon 側の haruko `s01` 仮説も `あおうおえいうおんにるあくらあるっく`。閉ループ MAE 4.680 / 4.821 dB は Carbon README の v1.5 表と一致した。

この実行では Carbon スクリプトの Pass-2 CER（主張 aris 116.06%）は測っていない。**未計測**。

## 5. held-out 文・話者の漏洩 grep

対象: vendor した `concepts/jidou/v15/mimi_jidou.mjs`、および Carbon `e5cbdc5e` の `concepts/jidou/studio.html` / `test/mimi_jidou.test.mjs` / `concepts/jidou/README.md`。

検索した文字列:

- held-out 16 文の `id` / `text` / `kana`（例: `h01_morning_light`, `あさのひかりがまどをてらす。`）
- held-out 話者 id（`koharu`, `aris-robo`, `vocaltrax`, `physio-m92`, `physio-f265`）
- `heldout` / `held-out` / `held_out`

結果:

- **認識器本体・studio・単体テストに held-out 文も held-out 話者 id も無い。**
- Carbon README は DEV の `carbon-aris` / `carbon-haruko` と、リポジトリに無い実録音名 `yasukiyo` / `husky` に触れる。これらは封印 held-out セットではない。
- 認識器は DEV 12 文の本文も持たない。ベンチ柱は内部の生理合成（`さっき` など）だけを使う。

名前参照が無いことは、閾値が held-out を見ていないことの証明にはならない。held-out を初めてこの版に通したのはこの計測である。

## 6. 再現

```bash
# lock 全件
node --test test/jidou_heldout_guard.test.mjs

# v1.4 再現（Carbon コミットから読む。作業ツリーの Carbon は触らない）
git show b9dbd52e:src/mimi_jidou.mjs > /tmp/mimi_jidou_v14.mjs
node tools/carbon-eval/run_jidou_split_eval.mjs --jidou-module /tmp/mimi_jidou_v14.mjs --out /tmp/jidou-v14.json

# v1.5 既定 / strict12B
node tools/carbon-eval/run_jidou_split_eval.mjs \
  --jidou-module concepts/jidou/v15/mimi_jidou.mjs --out /tmp/jidou-v15.json
node tools/carbon-eval/run_jidou_split_eval.mjs \
  --jidou-module concepts/jidou/v15/mimi_jidou.mjs --strict-12b --out /tmp/jidou-v15-strict12b.json

node tools/carbon-eval/compare_jidou_splits.mjs \
  --base /tmp/jidou-v14.json --cand /tmp/jidou-v15.json --split heldout --out /tmp/pair.json
```

要約 JSON: `concepts/jidou/measurements/v15_heldout.json`
