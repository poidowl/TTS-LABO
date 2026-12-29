# 第十三戦　録音の端で「あ」が繰り返される

## 採点で休止を抜いたせいか

[日本語 FLEURS の既出317本](../fleurs/README.md) で、いずれかの方式が a を20個以上続けた78本を再実行した。先に固定した音素列と、今回の区間列から休止を外した列の全要素が一致することを照合した。20は事後診断の目印で、認識や書き換えの条件には使わない。

| 方式 | 該当録音 | 採点列の該当箇所 | 区間内に休止が一つもない箇所 | 休止を挟まず20個以上続く箇所 | 休止を含めずに数えた最長連続数 |
|---|---:|---:|---:|---:|---:|
| R10 | 15 | 21 | 14 | 20 | 42 |
| R11 | 78 | 142 | 119 | 142 | 47 |
| R12 | 69 | 127 | 105 | 127 | 48 |

R12 の連続区間には合計3,879個の a と、23個の休止があった。a の長さの中央値は60ミリ秒。休止で切り離しても全69本に20個以上の直結した区間がある。127か所のうち62か所が先頭、64か所が末尾、1か所が内部。全ての録音に端の例があることと、全ての連続区間が端にあることは異なる。[集計](gaps.csv) の frames は10ミリ秒単位。連続区間の音素数を誤挿入数とはみなせない。背景音の発生源や歌唱・長音の有無も、この集計だけでは決まらない。

R10、R11、R12 は [音声の判定と背景処理](../round08/foreground8.py)、[区間候補](../round10/listen10.py)、[長さの費用](../round06/rhythm.py)、[最終探索](../round10/lattice10.cpp) を共用する。非休止の長さは3〜45フレーム。休止は1〜45フレームで繰り返せる。音素履歴の末尾が a 六つのとき、次の a への費用は R10 の約0.383から R11 と R12 の約0.459へ上がった。これは音響、持続時間、境界を加える前の一項。

    export T13="$T12/../round13"
    export FE="$T12/../fleurs"
    export PYTHONPATH="$T13:$FE:$T12:$PYTHONPATH"
    cd "$R3/acc4"
    python3 "$T13/test_timeline13.py"
    python3 "$T13/timeline13.py" "$OUT" "$OUT/fleurs-test/wavs" "$OUT/fleurs-pred" "$OUT/timeline"
    python3 "$T13/gaps13.py" "$OUT/fleurs-pred" "$OUT/timeline" "$OUT/gaps.csv"
    cmp "$T13/gaps.csv" "$OUT/gaps.csv"

## 次の録音を先に分ける

既に結果を見た test は以後の原因調査と開発に限る。別の [Google FLEURS 日本語 dev](https://huggingface.co/datasets/google/fleurs/tree/70bb2e84b976b7e960aa89f1c648e09c59f894dd/data/ja_jp) を今回初めて使う。出典は Conneau ら [FLEURS](https://arxiv.org/abs/2205.12446)、[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。16 kHz のまま PCM16 に丸め、範囲外は端の値に制限。音量正規化や両端の切り詰めはしない。元の録音、読み、個人の識別子、音響測定値は再配布しない。

[予約結果](reserve.json) は133本、14,692音素。元の266本中4本は扱えない読み、129本は同一文か既出との重複。分離単位は文であり未知話者の保証はない。既出の test の本文・採用済みの読み・PCM、従来の学習・評価資料とも照合する。文字から作った参照であり、人が音を聞いて付けたラベルとは異なる。

    src=https://huggingface.co/datasets/google/fleurs/resolve/70bb2e84b976b7e960aa89f1c648e09c59f894dd/data/ja_jp
    curl -fLsS "$src/dev.tsv" -o "$OUT/fleurs-source/dev.tsv"
    curl -fLsS "$src/audio/dev.tar.gz" -o "$OUT/fleurs-source/dev.tar.gz"
    python3 "$T13/reserve13.py" "$OUT/fleurs-source" "$OUT/fleurs-test" "$OUT/fleurs-dev" "$R3" "$OUT" "$OUT/extra6" "$CV"

## R13 を試す前に固定する条件

認識する録音だけで判断する。R8 の発話全体の判定で通過したものに限る。再検査で拾った短い音声、棄却した非発話は変えない。音素、正解、録音番号、文中の位置、連続回数を切替条件にはしない。学習済みの表、探索、許される区間、話者補正の選び方は R12 と同じ。入力が変われば選ばれる周波数補正や休止位置は変わり得る。オフラインで録音全体を使う。

- [背景の判定](bed13.py) は R7 と同じスペクトルで行う。静かな下位15%のフレームの平均パワーを帯域ごとに求める。連続9ビンで最大となる場所を探し、全体の30%以上を占め、その帯域の時間方向の第15百分位が第85百分位の25%以上、全帯域の第92と第12百分位の差が26 dB未満なら調整を試す。周波数は固定しない。無信号は除く。
- R13 は認識用の特徴を作る前に、帯域ごとの背景パワーを3倍して各時刻の平滑化パワーに対する割合を求める。1から引き、0〜1に収めて0.7乗、最小倍率0.03で時間方向を平滑化する。従来通り背景処理後に音量の変化が乏しければ元の経路へ戻す。元の WAV は保存したまま。比較の fixed は同じ候補で従来の R7 固定処理を試す。ピークの周波数だけを削る処理ではなく、処理する録音を選んだ上で各周波数に別々の重みを付ける。
- 数値は既出 test の診断から選んだ仮説。対象を絞って見た8本の探索や、既出の予約 C の原版・雑音版で切替を調べた結果を含む。これらを独立な確認とは数えない。静かな部屋の持続母音や混ざった話者を識別できる保証はない。
- 主評価は dev13 の全133録音。音素誤り率の差は R13 から R12 と R10 をそれぞれ引く。対応する録音の復元抽出2万回、種122915。両方で95%区間の上端が負、予約 C の原版・10 dB 雑音版で総誤りが R12 以下、3群で空出力数が R12 以下、非発話104本で挿入が R12 以下なら研究用の次候補とする。多重性の補正なし。比較用の fixed は選択に使わない。
- 既出 test は原因調査。原版、雑音版、非発話は R12 の入力と結果を再照合する。全5群を先に予測し、その後に参照を開く。評価中に閾値や方式を替えない。

    cd "$R3/acc4"
    python3 "$T13/test_bed13.py"
    python3 "$T13/run13.py" "$OUT" "$OUT/pred13" dev13 "$OUT/fleurs-dev/wavs"
    python3 "$T13/run13.py" "$OUT" "$OUT/pred13" fleurs "$OUT/fleurs-test/wavs"
    for group in original mixed nonspeech
    do
      python3 "$T13/run13.py" "$OUT" "$OUT/pred13" "$group"
    done
    python3 "$T13/score13.py" "$OUT" "$OUT/pred13" "$OUT/fleurs-test" "$OUT/fleurs-dev" "$OUT/results13"
    python3 "$T13/verify13.py" "$OUT/results13"
