# MIMI 第九戦　録音ごとの響きのずれ

[第八戦](../round08/README.md) の R8 が比較基準。単語帳とニューラル推論を引き続き使わない。次に試すのは声の響く位置の違いを録音単位で補正する方法。補正の基準を測る録音は学習用のみとする。

## 後続の評価用録音を先に確保

第九戦の初見比較には [事前に確保した CV10](../round05/splits.json) を使う。以後も新しい方式を同じ録音に合わせ続けないよう、別の区分から [3組を追加で固定](reserves.json) した。元の Common Voice 22.0 日本語の dev を独立評価に使う。旧 cvdev は公式 test 由来で、今回の dev とは重複しない。

| 予約名 | 本数 | 参照音素 |
|---|---:|---:|
| reserveA | 224 | 7,964 |
| reserveB | 224 | 7,421 |
| reserveC | 224 | 8,007 |

元の dev の投稿者 ID 880件と同じ版の train・test の ID の重複は0件。投票と文字種・長さの条件を満たす録音を持つ ID は790件。前の組に使った ID を繰り返さず1件につき1本だけ使う。ID は本人の同一性を保証しない。過去の学習・評価録音と、正規化した文、標準読み、元の MP3 または復号した PCM の一致を除く。train と test の全登録文も除外。抽出順は [第四戦](../round04/CV22.md) の固定順。近似した台詞までは除けない。

### 再作成

[Common Voice 22.0 日本語の固定版](https://huggingface.co/datasets/fsicoli/common_voice_22_0/tree/ae911de250fe9375d08e2daa2105b671d659d446) は CC0。再作成する場合のみ下の手順で dev ファイルを取得する。旧作業ディレクトリと依存は [第八戦](../round08/README.md) のものを使用。データと個々の推定結果を Git に入れず、識別や個人の追跡には使わない。

    umask 077
    export T9="$PWD"
    export PYTHONPATH="$T9:$T8:$T8/../round07:$T8/../round06:$T8/../round05:$T8/../round04:$T8/../round03:$T8/../round03/cv22:$PYTHONPATH"
    export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
    BASE='https://huggingface.co/datasets/fsicoli/common_voice_22_0/resolve/ae911de250fe9375d08e2daa2105b671d659d446'
    mkdir -p "$OUT/dev9-set"
    curl -fLsS "$BASE/transcript/ja/dev.tsv" -o "$OUT/dev9-set/cvdev.tsv"
    curl -fLsS "$BASE/audio/ja/dev/ja_dev_0.tar" -o "$OUT/dev9-set/cv_dev.tar"
    python3 "$T9/reserve9.py" "$R3" "$CV" "$OUT/panels" "$OUT/extra6" "$OUT/dev9-set" "$OUT/reserve9"
    cmp "$T9/reserves.json" "$OUT/reserve9/summary.json"
