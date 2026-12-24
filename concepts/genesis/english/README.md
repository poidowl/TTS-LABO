# Genesis English

英語を英語の音素と強勢で発声するオフラインの実験。日本語のカナ変換、拍の計画、話者辞書は通りません。既存の Genesis から FS01 の符号化と Sparkless を使います。英語の規則表が手元になくても、手書きの米語の音響規則で動きます。

## まず喋らせる

Node.js 20 以降。展開したフォルダの最上位で実行します。既存ファイルには上書きしません。

```sh
out=$(mktemp -d)
node concepts/genesis/english/cli.mjs "Hello, world. This is Genesis." --wav "$out/hello.wav"
node concepts/genesis/english/cli.mjs "I record a record." \
  --trace "$out/plan.json" --fs01 "$out/example.koe" --wav "$out/example.wav"
node --test test/english*.test.mjs
```

出力先を省くと発声計画が標準出力に出ます。英語の代わりに引数 `-` を渡すと標準入力から読みます。`--pitch 165 --range 1 --speed 1 --tract 1` で声の高さ、抑揚の幅、速さ、共鳴周波数の倍率を指定できます。

- `words.mjs` は数字などを展開し、単語を ARPAbet の母音15種と子音24種に写します。母音末尾の数字は 1 が第一強勢、2 が第二強勢、0 が無強勢です。`I record a record.` では動詞と名詞で強勢が動きます。同綴異音語の判別は一部の語と文脈に限ります。
- `prosody.mjs` は音節を分け、強勢、弱形、語尾、休止から長さと音高を決めます。`street` は S T R IY1 T で、母音は一つです。計画の lo 以上 hi 未満がその音素に割り当てた10 ms単位のフレーム番号です。
- `instrument.mjs` は隣り合う音をつなぎ、二重母音の共鳴の移動、摩擦、閉鎖と解放を記述します。`speak.mjs` が Genesis 拡張 FS01 の132バイトずつに変換し、Sparkless で 48 kHz モノラル音声を生成します。WAV は PCM16 です。日本語側と配信の入口は変更しません。

## 辞書とブラウザ版

CLI の内蔵辞書は小規模です。広い語彙には `--dict /path/to/cmudict.dict` を加えてください。複数の発音があれば原則として先頭を採ります。未登録語の推測には `guess` が付き、`--strict` ならそこで停止します。綴りからの推測や固有名詞には誤読があり得ます。

配布用の Genesis-English.html は単独で使えます。ダウンロードして新しいブラウザで開き、英文を入れて再生します。単語を押すとその区間だけ再生できます。検証文の再生時は設定を戻し、CMUdict を優先します。入力と音声の外部送信はありません。

ソースの bench.html は組み立て前のテンプレートです。次の手順で [CMUdict](https://github.com/cmusphinx/cmudict/tree/74790861f652b15e4ac49015a90074ad62a27690) を同梱できます。辞書のライセンス表示は HTML に含めてください。下のビルドが自動で付けます。

```sh
work=$(mktemp -d)
npm install --prefix "$work" esbuild@0.25.12
git clone https://github.com/cmusphinx/cmudict.git "$work/cmudict"
git -C "$work/cmudict" checkout --detach 74790861f652b15e4ac49015a90074ad62a27690
PATH="$work/node_modules/.bin:$PATH" python3 concepts/genesis/english/build-bench.py \
  "$work/cmudict" Genesis-English.html
```

## 手元の声の響きを測る場合

利用許可のある24 kHz モノラル PCM16 の WAV と同名の JSON を用意します。音素境界は与える必要があります。例えば 4,800 サンプルのファイルに対しては次のように各区間の長さをサンプル数で指定します。

```json
{"sample_rows":[["SIL",1200],["AH0",2400],["N",1200]]}
```

Python 3、NumPy、pyworld が必要です。録音、規則表、生成音声は利用条件に従い Git の外で扱います。

```sh
python3 -B -m unittest discover -s concepts/genesis/english -p test_fit.py
python3 -B concepts/genesis/english/fit.py /private/aligned /private/voice.laws.json
node concepts/genesis/english/cli.mjs "Hello, world." \
  --laws /private/voice.laws.json --wav /private/result.wav --trace /private/result.json
```

WORLD で音素と強勢ごとにスペクトル包絡129点と非周期性5点を測り、音素の進行に沿って7時点の中央値を保存します。分析の音高推定は窓を選ぶために使います。声の高さと長さは引き続き英語の発声計画が決めます。音素ごとに有効観測数 n と適用割合 n/(n+6) を記録します。6例で半分、未観測なら手書き規則のみを使う暫定設定です。話者の再現精度は未評価です。

## 音声認識による確認

[readback.json](readback.json) は合成コードの固定後に使った短文8本と、認識器が返した全文です。上記の CMUdict を指定し、既定の音声、strict、話者規則なしで各文を別々の WAV に変換しました。FFmpeg で16 kHz に変換して whisper.cpp v1.7.6 の base.en に英語指定、プロンプトなしで入力しました。認識モデルの SHA-256 は `a03779c86df3323075f5e796cb2ce5029f00ec8869eee3fdfb897afe36c6d002` です。

小文字の英字列を単語として比較し、全文一致は5/8、置換3/59語、挿入と削除は各0。cold が gold、a が the、watched が watch になりました。開発時にも同じ認識器を使っており、短く並べた ship と sheep は両方 ship と認識した例があります。人の聞き取り、自然さ、声の好みはこの試験の対象外です。
