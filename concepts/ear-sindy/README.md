# Ear-SINDy / 耳のSINDy

手置きの物理規則を数本足す代わりに、読める聴覚・物理候補を大量に列挙し、データで疎に残す。着想は SINDy（Brunton, Proctor & Kutz 2016）、LASSO、乳児の知覚狭窄。

Jidou の 24-ERB フロントエンドを再利用する。学習重みは 0 B ではない。ガラス箱であることが目的で、ゼロデータではない。

## 手順

```bash
# 学習（DEV / 新規合成文のみ。封印 held-out は読まない）
node tools/carbon-eval/train_ear_sindy.mjs --out /tmp/ear-sindy-model.json --keep 800 --lambda 0.11 --steps 48 --n-boot 12

# DEV
node tools/carbon-eval/run_ear_sindy_eval.mjs --model /tmp/ear-sindy-model.json --split dev --out /tmp/ear-sindy-dev.json

# 事前登録のあと、held-out を一度だけ
node tools/carbon-eval/run_ear_sindy_eval.mjs --model /tmp/ear-sindy-model.json --split heldout --out /tmp/ear-sindy-heldout.json
```

候補ライブラリは 10028 本。各候補は日本語と英語で 1 行にできる。

計測結果は `RESULTS.md`、生存規則は `RULES.md`、事前登録は `PREREG.md`。

held-out（n=80）のかな CER は 107.03% [103.56, 110.63]、PER は 69.25% [67.21, 71.34]。同じ harness の Jidou v1.3 は 131.65% / 70.81%。仮説はほぼ母音列で、子音規則は生き残らなかった。
