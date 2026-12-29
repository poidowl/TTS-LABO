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

## 先に決める比較

[第十三戦の事後診断](../round13/README.md) では第一探索の重みを一律に戻すと、連発のなかった録音で総誤りが増えた。そこで発話中の音素同士の点差を変えず、休止との区別だけをやり直す。もう一つの疑いは、同じ録音の繰り返しを何度も学習の証拠にしたこと。既出 test から連発した録音としなかった録音を交互に抜き出した探索で組み合わせを選んだ。既出の予約 C でも調べる。これらに対する成績で新しい汎用性を主張しない。

- [votes](votes14.py) は長さ3〜6の履歴と次の音素の組ごとに、同じ学習行からの票を最大1にする。一つの行で次の音素が違えば両方に投票できる。R11 と同じ6,741行の音声に基づくデータと5,875文の追加読み。全428,690項目のうち13,270項目で回数が変わり、合計は1,954,270から1,925,146票になった。履歴の登録条件、短い履歴、割引、倍率は変更しない。独立性の単位は行で、話者ではない。置換用の表なので両方を常駐させる必要はない。
- [pause](resolve14.py) は最初の事後確率に基づく項だけに注目する。時刻ごとに各候補の補正費用を f とし、休止の f と、休止以外で最小の f との差を取る。負のときだけその差の70%を休止の費用に加える。ほかの音素は全て R12 と同じ。これは区間全体の採点前に行うので、休止を選ぶ位置や前後の読みは変わり得る。
- 実装の違いによる差を調べるため、R10、R12、R13 を同じ音声・同じ処理の中で実行する。paired は R12 に上の二つを適用する。R14 はそこに R13 の定常背景処理を入れる。R13 と R14 が同じ入力で背景処理を使わなければ、それぞれ R12、paired と音素列の全要素が同じことを検査する。長い繰り返しも発話端も削除しない。

主比較は field14 の全200録音で R14 と R13 の対応を取る。R10 と R12 に対しても同様に比較する。録音単位で2万回の対応復元抽出、種122917、PER 差の95%区間。差は各行の方式から比較対象を引く。3比較の上端が全て負、D の原音と人工雑音 10 dB で総誤りが R13 以下、非発話104本で挿入が R13 以下、3発話群の空出力数も R13 以下なら次の研究用基準に進める。雑音の種は122914。多重性の補正なし。発見後に選んだ20連発の本数は診断専用で、合否には使わない。今回は field15 と field16 を採点しない。

### 実行と検算

全540入力の各方式の予測を保存してから、別のコマンドで全件を入力と照合し標準読みと比較する。混合音を含めて録音を再生成し照合する。学習行の数え直しでは従来の二つの学習表が全項目で一致することも確認する。読みに用いた辞書は認識に渡さない。

    cd "$R3/acc4"
    python3 "$T14/test_resolve14.py"
    python3 "$T14/test_audit14.py"
    python3 "$T14/votes14.py" "$R3" "$OUT" "$OUT/extra6" "$CV" "$OUT/r14/votes.npz"
    python3 "$T14/run14.py" "$OUT" "$OUT/fields14/field14" "$OUT/reserveD" "$OUT/pred14"
    python3 "$T14/score14.py" "$OUT/pred14" "$OUT/fields14/field14" "$OUT/reserveD" "$OUT/results14"
    python3 "$T14/verify14.py" "$OUT/results14"
