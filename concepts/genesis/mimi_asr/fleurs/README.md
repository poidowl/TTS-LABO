# 別の録音集で通じるか

[Google FLEURS 日本語](https://huggingface.co/datasets/google/fleurs/tree/70bb2e84b976b7e960aa89f1c648e09c59f894dd/data/ja_jp) の test を外部試験に確保する。Conneau らによる [FLEURS](https://arxiv.org/abs/2205.12446) を使用。データのライセンスは [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。原音を 16 kHz モノラルのまま、浮動小数点から PCM16 に丸める。音声、個別の読み、学習済みの表は再配布しない。

## 認識前に決めたこと

[ファイルの選び方](dataset.py) と [照合用の値](split.json) を先に固定する。母集団は650録音、321文。音を採点する前にファイル名の固定ハッシュ順に並べ、同じ文または同じ標準読みがあれば先頭1本だけ使う。過去の実験、予定した評価、CV train の文を除外し、R11 の追加分を含め、既知の読みとの一致を除く。過去に使用した PCM とも重複を検査する。

1. R4 と同じ日本語の読み生成と無声化の折り畳みを使う。読みを現在の35記号で表せなかった5録音と、重複等の328録音を除いた317本、36,615音素を全体として評価する。表せなかった4文を含む全日本語の認識率ではない。合計約71分25秒。全68,559,360サンプル中、PCM16 の範囲外だった3,836点は端の値に丸めた。正規化や無音の切り詰めは行わない。
2. 文字種を制限した167本と、それ以外の150本でも同じ得点を出す。前者は平仮名、片仮名、常用される範囲の漢字、所定の句読点と長音記号等を含む。後者には数字や英字を含む例がある。ここでの正解は文字から得た標準読みであり、人が実際の音を聞いて付けたラベルではない。
3. 認識に渡すのは WAV だけ。モデルは別の Common Voice 実験で固定してから使う。録音ごとに置換・脱落・挿入を合わせ、対になる誤り数の差を20,000回、録音単位で再標本化する。1文につき1本の抽出であり、話者の同一性や全員が新しい話者であることは確認できない。

## 再現

[R12](../round12/README.md) で追加したデータまでを用意する。参照の作成だけに R4 の辞書と PyAV が必要。FLEURS の test.tsv と audio/test.tar.gz は下記の版を使う。すべての出力は研究用の私用領域で扱う。

    export FE="$T12/../fleurs"
    src=https://huggingface.co/datasets/google/fleurs/resolve/70bb2e84b976b7e960aa89f1c648e09c59f894dd/data/ja_jp
    mkdir -p "$OUT/fleurs-source"
    curl -fLsS "$src/test.tsv" -o "$OUT/fleurs-source/test.tsv"
    curl -fLsS "$src/audio/test.tar.gz" -o "$OUT/fleurs-source/test.tar.gz"
    python3 "$FE/test_dataset.py"
    python3 "$FE/dataset.py" "$OUT/fleurs-source" "$OUT/fleurs-test" "$R3" "$OUT" "$OUT/extra6" "$CV"

## 音以外を渡さずに予測する

R12 の実験と同じ私用の作業ディレクトリを使う。学習と読みの準備が済めば読み辞書は不要。採点前に R10、R11、R12 の全予測を保存する。途中で止まった場合は完了済みの録音の照合値を確認して再開する。並列化する場合は同じ出力先を使い、例えば --shards 2 と --shard 0 または --shard 1 を指定する。末尾の採点は全て揃ってから一度だけ行う。

    cd "$R3/acc4"
    python3 "$FE/test_fleurs.py"
    python3 "$FE/run_fleurs.py" "$OUT" "$OUT/fleurs-test/wavs" "$OUT/fleurs-pred"
    python3 "$FE/score_fleurs.py" "$OUT/fleurs-test/refs.json" "$OUT/fleurs-pred" "$OUT/fleurs-results"
    python3 "$FE/verify_fleurs.py" "$OUT/fleurs-results"

主比較は全録音の R12 と R10。R11 との直接比較、文字種別の比較は補足。PER は音素誤り率。置換・脱落・挿入を合計し、参照音素の総数で割る。空出力は全文脱落。差は新しい方式から基準を引いた値で、負が改善。95%区間は録音ごとに対を保った復元抽出。複数の補足比較に対する補正は行わない。これらは別録音集への移りやすさを調べる試験で、モデル選択の基準は R12 のまま。
