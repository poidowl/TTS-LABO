# 第十四戦　次に聞く録音を先に分ける

R13 までに聞いた録音で原因や修正案を調べ、次の案を固定してから使う。ここでは選別と照合まで。どの組の音声、標準読み、予測も学習には入れない。

| 予約名 | 出所 | 本数 | 参照音素数 |
| --- | --- | ---: | ---: |
| reserveD | Common Voice 22.0 日本語 dev の残り | 118 | 4,180 |
| field14 | FLEURS 日本語 train | 200 | 20,662 |
| field15 | 同じ区分から後日の試験用 | 200 | 22,200 |
| field16 | 同じ区分から後日の試験用 | 200 | 21,982 |

[Common Voice の手順](../round09/README.md) を予約 A〜C まで再現し、以前の選択と一致することを確かめてから同じ順に続きを取る。D は118の別々の投稿者 ID に対し各1本。過去の参照に使った読みや音声、追加学習の読み、FLEURS で既に確保した文も照合する。照合値は [reserve.json](reserve.json)。

[Google FLEURS 日本語](https://huggingface.co/datasets/google/fleurs/tree/70bb2e84b976b7e960aa89f1c648e09c59f894dd/data/ja_jp) は Conneau らの [FLEURS](https://arxiv.org/abs/2205.12446) から [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) で利用。公式の train はこの実験では評価専用。train での得点を公式 test の得点には数えない。[以前の分割](../fleurs/README.md) に合わせ、16 kHz モノラルのまま PCM16 に丸め、無音や音量を変えない。2,292本から表せない読み34本と重複等947本を除き、残り1,311本の先頭600本を順に分けた。読みの重複は避けるが、話者の重複は判定できない。採点用の読みは文字由来で、発音を人間が書き取ったものではない。照合値は [fields.json](fields.json)。

## 再現

[第十三戦](../round13/README.md) までの学習と分割を行った私用フォルダを使う。音声や読み、学習済みの表を公開しない。アーカイブ全体を一度だけ読み、必要な録音だけを保存する。

    export T14="$T13/../round14"
    export PYTHONPATH="$T14:$T13:$FE:$PYTHONPATH"
    cd "$R3/acc4"
    python3 "$T14/reserve14.py" "$R3" "$OUT" "$CV" "$OUT/extra6" "$OUT/dev9-set" "$OUT/fleurs-source" "$OUT/fleurs-test" "$OUT/fleurs-dev" "$OUT/reserveD"
    SRC=https://huggingface.co/datasets/google/fleurs/resolve/70bb2e84b976b7e960aa89f1c648e09c59f894dd/data/ja_jp
    curl -fLsS "$SRC/train.tsv" -o "$OUT/fleurs-source/train.tsv"
    curl -fLsS "$SRC/audio/train.tar.gz" -o "$OUT/fleurs-source/train.tar.gz"
    python3 "$T14/holdout14.py" "$R3" "$OUT" "$CV" "$OUT/extra6" "$OUT/fleurs-source" "$OUT/fleurs-test" "$OUT/fleurs-dev" "$OUT/reserveD" "$OUT/fields14" < "$OUT/fleurs-source/train.tar.gz"
