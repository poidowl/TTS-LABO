# 同じ綴りの読み分けをどう測るか

*Did you read my note?* と *I read it yesterday.* は、聞き手がどちらを riːd と読んでも、どちらを rɛd と読んでも、綴りは read。文字起こしの単語誤り率では区別できない。発声前の選択を、人手の注釈と直接比べる。

## 評価前に固定する条件

- [Wikipedia Homograph Data](https://github.com/google-research-datasets/WikipediaHomographData/tree/8f008f021e88f8b71118a27ae655f1f3121162bc) の `data/train` と `data/eval` を使う。Kyle Gorman, Gleb Mazovetskiy, Vitaly Nikolaev, [Improving homograph disambiguation with machine learning](https://aclanthology.org/L18-1215/), LREC 2018。Wikipedia の英文に、文脈に適した読みを人が付けている。注釈者の語義の区分に合うかを調べる。録音や会話の印象を測るものではない。
- 変更前の `readingOptions` が2通りを出す15語すべて。bass, close, lead, live, lives, minute, object, permit, present, project, read, record, tear, use, wind。他の147語には一般化できない。
- 開発は train 1,377件。これを見て、助動詞と単数主語、受動態、複数主語、近くの名詞、素材や魚種などの手がかりを手で改訂した。例文自体は規則に入れない。eval は選択規則を固定してから一度採点する。採点前にファイルの完全性と154件の対象バイト位置を確認。文中のどの語を評価するかは既知で、検出課題ではない。
- 旧版 `043bf48`、今回の文脈改訂前 `92af03c`、改訂版、訓練側で各語に最も多い読みを返す方法を比較。三つのリーダーは同じ [CMUdict](CONTRAST.md) を使う。対象の前後から英字と区切り記号を残し、非対応文字や数字は空白にする。正解の WORDID は発音処理に渡さない。発音を二つの候補に対応付ける。例えば `object` の名詞にある弱母音の違いは許し、強勢の場所を区別する。発音できなかったものを黙って除かず、対応付けがなければ止める。
- 全件での正解数を主指標にする。特定の読みへの偏りを見るため出現した語・読みの組ごとの再現率を単純平均した値も出す。差の95%区間は例単位の対を保った1万回の復元抽出。出典記事や見出し語が独立という保証はない。train 側の最多読みは同数なら先頭の候補を使う。
- 本文、辞書本体、話者別の資材は Git に入れない。判定の表は実験用に手元で保持する。

## 再現

D に cmudict.dict を置き、D/homographs に上記リポジトリを指定の版で展開する。OLD と PRIOR は上記2版の最上位ディレクトリ。動作には Python 3.11 以降と Node.js が必要。

```sh
t=concepts/genesis/english/tour
python3 "$t/homographs.py" "$D" train --old "$OLD" --prior "$PRIOR" --out "$D/train-result.json"
python3 "$t/homographs.py" "$D" eval --old "$OLD" --prior "$PRIOR" --out "$D/eval-result.json"
```
