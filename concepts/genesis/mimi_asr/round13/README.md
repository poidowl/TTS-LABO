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
