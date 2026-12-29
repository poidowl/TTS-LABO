# MIMI の日本語音声認識実験

録音だけから日本語の音素列と読みを推定する。実装、実験手順、匿名化した成績をここに置く。規則表を作るときの診断には既存の [mimi_phones](../mimi_phones/README.md) を使う。配信の動作は変わらない。

**[第四戦の結果](round04/README.md)** · [第四戦の集計](round04/results/hits-totals.csv) · [第三戦の結果](round03/README.md) · [学習と推論の手順](round03/REPLAY.md) · [条件別の集計](round03/results/totals.csv) · [発話別の成績](round03/results/scores.csv)

**[第五戦の結果と検算](round05/README.md)** · **[第六戦の結果と検算](round06/README.md)** · [ベーン境界表の検証](round04/vane/README.md)

| 実験 | 変えたもの | 第三戦の同じ72発話での音素誤り |
|---|---|---:|
| [初戦の実装](https://github.com/poidowl/Genesis/tree/b984fbac326c78f99aab1c5121242cbbdf75af8d/benchmarks/mimi-asr) | 3区間の音響コストで未知の音素列を探索 | 1,705 / 3,672 |
| [第二戦](round02/README.md) | 連続休止と t 分布を採用した条件 | 1,578 / 3,672 |
| [第三戦](round03/README.md) | 話者と見本を増やし、各区間に複数の鳴り方を持たせた | 1,212 / 3,672 |
| [第四戦](round04/README.md) | 延べ3,480本で音響モデルを学習し、直前2音の履歴を加えた | 1,039 / 3,672 |
| [第五戦](round05/README.md) | 境界の前後の組み合わせを採点 | 1,007 / 3,672 |
| [第六戦](round06/README.md) | 二次回帰、発話ごとの速度補正、音素履歴を更新 | 955 / 3,672 |

表は全方式を同じ録音で測り直した結果。認識時の入力に正解文を使わない。学習時には読みや音素の注釈を使う。ニューラル認識器2種は比較専用。漢字かな交じり文の誤りと雑音を重ねた追加実験は第三戦の報告に分けた。

- [train.py](round03/train.py) で研究用データから学習し、[listen.py](round03/listen.py) の `--trace` で各区間の音響・持続時間・遷移のコストを読める。学習済みモデル、録音、台本は含めていない。
- [第二戦の再計算](round02/REPLAY.md) には初戦の作業結果が必要。第三戦は比較に使った時点の [MIMI のソース](round03/mimi_phones/) を固定しており、第二戦の実行を必要としない。
- 結果だけ確かめるにはこのディレクトリで `python3 verify_results.py` を実行する。標準ライブラリだけで集計と保存記録を照合できる。録音からの再認識には別途データが必要。
