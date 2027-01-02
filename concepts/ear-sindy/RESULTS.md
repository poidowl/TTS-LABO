# Ear-SINDy 結果

計測日: 2027-01-02  
数値はすべてこの実行で測った。未計測のものは「未計測」と書く。  
事前登録は `PREREG.md`。held-out は事前登録のあと一度だけ回した。held-out を見て λ や復号は動かしていない。

## 1. 何をしたか

候補ライブラリ 10028 本を Jidou の 24-ERB / 10 ms フロントエンドから作り、多項ロジスティック L1 で 163 本まで削った。復号は持続時間付き Viterbi。単語辞書も N-gram もない。

学習データ（音声はコミットしていない）:

- 新規かな 36 文 + carbon-eval DEV 12 文
- 話者: Haruko, Sayo, Tsuya-Neon, Tsuya-Fresh, ARIS nukumi, ARIS maru3, Jidou 生理合成 140/180/210 Hz
- 使っていないもの: 封印 held-out の 16 文と 5 話者（Koharu, ARIS robo, VocalTrax, physio 92 Hz / 265 Hz）

JSUT basic5000 は実行時に取得した。再配布しない。学習には使っていない。かな参照は pykakasi のひらがな変換で、金の音素ラベルではない。JSUT 自身に公式 ASR 分割は無いので、公開レシピでよく使う BASIC5000_4501–5000 を test とした。

モデルサイズ: シリアライズ 112536 B。0 B ではない。

クラス均衡サンプリングは DEV かな CER が 96.79% に悪化したので捨てた。この 96.79% は均衡ありの別 fit の DEV 値で、最終モデルではない。

## 2. 封印 held-out（n=80）

かな CER / 音素 PER はマイクロ平均。括弧内は発話単位ブートストラップ 95% CI（2000 回）。

| 系 | n | かな CER | PER |
| :--- | ---: | ---: | ---: |
| Ear-SINDy | 80 | 107.03% [103.56, 110.63] | 69.25% [67.21, 71.34] |
| Jidou v1.3 再計測 | 80 | 131.65% [124.81, 138.80] | 70.81% [66.17, 75.36] |
| 対応差（Ear-SINDy − Jidou） | 80 | −24.27 [−30.64, −18.00] | −1.16 [−5.16, 2.83] |

Jidou v1.3 の held-out 131.65% / 70.81% は既報と一致した。v1.4 既報 132.86% / 71.37% はこの実行では再計測していない。

話者別マイクロかな CER / PER（Ear-SINDy）:

| 話者 | n | かな CER | PER |
| :--- | ---: | ---: | ---: |
| koharu | 16 | 107.14% | 67.39% |
| aris-robo | 16 | 106.04% | 65.84% |
| vocaltrax | 16 | 98.35% | 82.30% |
| physio-m92 | 16 | 110.99% | 65.22% |
| physio-f265 | 16 | 112.64% | 65.53% |

同じ話者の Jidou v1.3 かな CER は koharu 141.76 / aris-robo 102.20 / vocaltrax 136.26 / physio-m92 126.37 / physio-f265 151.65。aris-robo だけは Jidou の方が CER が低い。

## 3. DEV（事前登録時、n=24）

| 系 | n | かな CER | PER |
| :--- | ---: | ---: | ---: |
| Ear-SINDy | 24 | 93.81% [90.52, 96.76] | 66.30% [64.66, 67.78] |
| Jidou v1.3 | 24 | 99.08% [89.79, 109.13] | 67.53% [58.49, 76.81] |

## 4. JSUT test（学習していない実声、n=500）

| 系 | n | かな CER | PER |
| :--- | ---: | ---: | ---: |
| Ear-SINDy | 500 | 91.75% [91.27, 92.19] | 71.07% [70.68, 71.47] |
| Jidou v1.3 | 500 | 97.85% [96.90, 98.78] | 65.19% [64.60, 65.77] |

実声ではかな CER は Ear-SINDy の方が低いが、PER は Jidou の方が低い。CER だけを見て「認識できた」とは言えない。

## 5. 予測は当たったか

- held-out かな CER 点予測 126%（帯 118–136%）→ 実測 107.03%。**帯の外。予測は外れた。** 実測の方が良い。
- held-out PER 点予測 71%（帯 66–76%）→ 実測 69.25%。帯の中。
- 「仮説は母音列のまま CER が 100% を超える」→ 当たった。held-out 仮説はほぼ あ/い/う/お。
- 「locus や破裂 tilt は主規則にならない」→ 当たった。

棄却条件:

- held-out CER 131.65% 以上 → 107.03% なので、この条では棄却しない
- held-out PER 70.81% 以上 → 69.25% なので、この条では棄却しない
- 対応 CER 差の CI が 0 を含む → CI は [−30.64, −18.00] で 0 を含まない

したがって、事前登録した棄却条件では「held-out かな CER で Jidou v1.3 より悪い」は棄却されなかった。ただし PER の対応差 CI は 0 を含む。かな CER の改善は、仮説が短い母音列になって挿入が減った効果が大きく、子音が取れた効果ではない。

## 6. うまくいったこと / 失敗したこと

うまくいったこと:

- 10028 本の読める候補から、データだけで 163 本まで減った。
- held-out かな CER は Jidou v1.3 より 24.27 ポイント低い。
- 生存規則の多くが bootstrap で安定（≥0.5 が 159/163）。

失敗したこと:

- かな CER は DEV でも held-out でも 90% 超。使える認識器ではない。
- 生存規則の主音素は `sil` / `a` / `i` / `o` だけ。`u` `e` と全ての子音は、どの規則の最大 |重み| にもならなかった。
- /s/ の高域上昇、破裂の burst、F2 locus は上位に残らなかった。残ったのは相対レベル（無音）と 940–1712 Hz 付近の ERB 比・レベル（母音）である。
- JSUT では PER が Jidou より悪い。

## 7. 生存規則が示すこと

データが残したのは、乳児が最初に持つような粗い区別に近い。

- 鳴っているか: 相対レベルの窓平均
- /o/ 寄りか: 940–1481 Hz の隣接・近傍 ERB 比
- /a/ 寄りか: 1481 Hz 対 1712 Hz
- /i/ 寄りか: 1098 Hz 帯のレベルと 1481 対 2610 Hz 比

これは「母音の粗いスペクトル位置」と「無音」であり、調音位置の locus 方程式ではない。ライブラリには 2.5–4 kHz 帯や上昇量も入っていたが、非均衡のフレーム多数決では母音と無音が勝った。クラス均衡を入れると子音規則は増えたが、DEV CER は悪化した。

詳細な規則一覧は `RULES.md`。

## 8. 再現

```bash
node tools/carbon-eval/train_ear_sindy.mjs --out /tmp/ear-sindy-model.json --keep 800 --lambda 0.11 --steps 48 --n-boot 12
node tools/carbon-eval/run_ear_sindy_eval.mjs --model concepts/ear-sindy/measurements/model.json --split dev --out /tmp/ear-sindy-dev.json
node tools/carbon-eval/run_ear_sindy_eval.mjs --model concepts/ear-sindy/measurements/model.json --split heldout --out /tmp/ear-sindy-heldout.json
node tools/repo_guard.mjs
npm test
```

要約 JSON: `measurements/prereg_dev.json`, `measurements/heldout.json`, `measurements/jsut_test.json`
