# 別の作者が書いた会話を二人に読ませる

24本の[自作の会話](../DIALOGUE.md)は開発に使った。一方、これまで英語の響きを比較してきた CMU ARCTIC は本の朗読文が中心。ここでは外部の用件会話で、個々の音の途中で[響きを変える](CONTOUR.md)ことによる認識の差を調べる。同じ二人が演じたまま、音の中央を基準にした50音の表と7時点で測った59音の表を比べる。会話文や声の好みを自動採点する試験ではない。

## 台本の決め方

- Google の [Schema-Guided Dialogue Dataset](https://github.com/google-research-datasets/dstc8-schema-guided-dialogue/tree/e852981ae34990f4358979625854259302feaa78/test) の test から、001、004、007、010、013、016、019、022 の8ファイル。各128件を dialogue_id の UTF-8 の SHA-256 昇順に並べ、各ファイルから先頭5件、合計40件。冒頭4行のまま計160台詞。利用者役は台本ごとに June、Max の順に交代。台詞の途中で区切らず、会話を丸ごと1回で聞かせる。
- 入力確認時に時刻や住所などの記号を調べた。5 pm、&、番号の #、空白を伴う /、A16 のような文字と番号の読みを両条件に追加した。選んだ文から使う記号を決めたため、綴り処理の未知文評価には使えない。音を聞いて選別したり、固有名詞に手で読みを当てたりしない。
- 抜き出した台本 service.json の SHA-256 は `f7503cce390196c213b52b1480d3098fea947b2087f0fa788a1cc52e83206cd7`。原文と音声はリポジトリやプレイヤーに収録しない。
- 原資料の利用条件は [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)。引用文献は Abhinav Rastogi, Xiaoxue Zang, Srinivas Sunkara, Raghav Gupta and Pranav Khaitan, [Towards Scalable Multi-Domain Conversational Agents: The Schema-Guided Dialogue Dataset](https://arxiv.org/abs/1909.05855), AAAI 2020.

## 合成と評価

[朗読の試験](CONTRAST.md)と同じ辞書・綴り表・2台の認識器。英語の標準の時間配分を使い、実測の時計と破裂位置は使わない。発声前に両条件の表を固定する。発声後に台本、声、全音素と各音の開始・終了、サンプル数を突き合わせる。2条件の全音声を固定してから認識し、台本は認識器に渡さない。両台の書き起こしを保存したあとで採点する。

主指標は台本にある記号と数字を読み上げ形にした語列に対する単語誤り率。認識した数字は数字列のまま。副指標では認識結果の数字も同じ規則で展開する。両方で反復、固有名詞、略称の誤りをそのまま数える。推定区間は4行をひとまとまりにして両条件の対を保ち、40本を1万回復元抽出する。母集団全体への保証はできない。いずれも合成音を機械が読み戻した結果である。

## 再現

変数 D、W、V は[時間変化の試験](CONTOUR.md)と同じ。SGD は上の版を展開したフォルダ。

```sh
t=concepts/genesis/english/tour
python3 "$t/service.py" select "$D" --source "$SGD/test"
python3 "$t/service.py" render "$D"
python3 "$t/service.py" listen "$D" --method w --model "$W"
python3 "$t/service.py" listen "$D" --method v --model "$V"
python3 "$t/service.py" score "$D"
```
