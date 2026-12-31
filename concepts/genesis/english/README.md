# Genesis English

英語を英語の音素と強勢で発声するオフラインの実験。日本語のカナ変換、拍の計画、話者辞書は通りません。既存の Genesis から FS01 の符号化と Sparkless を使います。英語の規則表が手元になくても、手書きの米語の音響規則で動きます。

[二人の英会話を鳴らす](DIALOGUE.md)では、24本の会話と自作の台本を平読みと演技ありで比較できます。発音を1語だけ変え、学習した響きやリズムを切り替え、発声計画を保存して再編集できます。聞き返しや訂正で変わる発音、強調語、間を発話ごとに追えます。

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
- `context.mjs` は同じ句の助動詞、時の表現、近くの語を見て読みを選びます。`Did you read it yesterday?` の read は R IY1 D、`I read it yesterday.` なら R EH1 D。動詞の use は Z で終わり、名詞は S。選択の根拠は `words[].cue`。直前の相手の語を1語で聞き返す場合は、その人の読みが一意なら引き継ぎます。局所的な規則なので、文脈の遠い例や曖昧な語義は外れます。
- 許可を得た複数の英語音声から [音素間の響きの差](tour/CONTRAST.md) を学び、同じ音源・同じ発声計画のまま適用できます。`--contrast` 省略時はこの補正を行いません。
- `prosody.mjs` は音節を分け、強勢、弱形、語尾、休止から長さと音高を決めます。`street` は S T R IY1 T で、母音は一つです。計画の lo 以上 hi 未満がその音素に割り当てた10 ms単位のフレーム番号です。
- `instrument.mjs` は隣り合う音をつなぎ、二重母音の共鳴の移動、摩擦、閉鎖と解放を記述します。`speak.mjs` が Genesis 拡張 FS01 の132バイトずつに変換し、Sparkless で 48 kHz モノラル音声を生成します。WAV は PCM16 です。日本語側と配信の入口は変更しません。

### 時刻・値段・順番

```sh
node concepts/genesis/english/cli.mjs 'At 8:05, the 21st ticket costs $2.05.' --trace ticket.json --wav ticket.wav
```

| 元の表示 | `words[].spoken` の読み |
|---|---|
| `8:05` | eight oh five |
| `4:00 pm` | four p.m. |
| `$2.05` | two dollars and five cents |
| `$0.50` | fifty cents |
| `21st` | twenty first |
| `-12.5%` | minus twelve point five percent |

語番号は表示単位で数えます。例えば `$2.08` は1語で、中の `dollars` と `eight` の音節境界は保ちます。
`Dr.` などの敬称は後ろに英字の名前があれば文の区切りを作りません。
米ドルはセントまでです。時刻の秒、日付、単位の自動判別は対象外です。曖昧な数字は意図した英語を直接書けます。

## 同じ英文の言い方を変える

```sh
out=$(mktemp -d)
node concepts/genesis/english/cli.mjs "I WANTED the blue one." --style conversational --wav "$out/wanted.wav"
node concepts/genesis/english/cli.mjs "I wanted the BLUE one." --style conversational --wav "$out/blue.wav"
node concepts/genesis/english/cli.mjs "You are coming home." --ending fall-rise --wav "$out/home.wav"
node concepts/genesis/english/cli.mjs "We can try again." --style reflective --focus 3 --pause 2=250 \
  --trace "$out/again.json" --wav "$out/again.wav"
```

| 変更するもの | 指示 |
| --- | --- |
| リズム | `--style plain` は従来の読み。`conversational` は会話調、`lively` は強弱を広げ、`reflective` は長めの強勢と間を使います。強勢母音・弱い母音・子音をそれぞれ調整します。 |
| 対比 | `--focus 4` は4語目。既定の `auto` は小文字を含む文中の英大文字だけの語を強調します。単独の I、1字ずつ読む略字、全編大文字は除きます。辞書にある略称と強調の区別には限界があります。`none` で解除できます。 |
| 語尾 | `--ending auto` は句読点に従います。`rise` は上昇、`fall` は下降、`level` は最後の高さを保持、`fall-rise` は一度下げて上昇させます。文中の区切りには継続の抑揚を残します。 |
| 句切り | `--phrasing punctuation` は句読点のみ。`auto` は語順と発話時間から前置きや対比などの境目を推定します。plain は前者、それ以外は後者が既定です。構文の解釈や実際の呼吸を推定する機能はありません。 |
| 指定した間 | `--pause 2=250` は2語目の後を250 msに指定。同じ位置の休止を置き換え、速度を変えても長さを保ちます。10〜2000 msを10 ms刻みで指定。複数の位置に指定できます。 |

JS で `speakEnglish(text, {style:"reflective", focus:2, pauses:[{after:1,ms:250}]})` と書く場合は0始まりです。CLI の語番号は1始まりです。どちらも数字はひとまとまりで1語と数えます。トレースの `words[].focus` は強調した語、`events[].emphasis` はその中心の母音です。`phrases[]` に範囲、文末の型、間の長さと理由が残ります。末尾の140 msは再生用の余白です。

強調では母音を伸ばし、音高の山と強さを変え、それ以降の山を句末まで抑えます。語彙の第一強勢や話者規則表の検索キーは保ちます。音高の値は合成への指示で、録音からの推定値ではありません。`delivery.mjs` の数値は聴き比べ用の仮説です。既存の規則表に追加学習は不要です。

ブラウザでは「強調」「文末」「間」「リズム」のカードを押すと、その都度、比較用の設定で全文を合成します。「強調」は内蔵辞書、ほかの3組は CMUdict 優先です。語の選択欄で同じ綴りの何番目を強調するかも選べます。金色の線は母音に指定した音高、水色は出力波形。任意の英文に変えたら「再生」を押します。

## 辞書とブラウザ版

CLI の内蔵辞書は小規模です。広い語彙には `--dict /path/to/cmudict.dict` を加えてください。複数の発音があれば原則として先頭を採ります。未登録語の推測には `guess` が付き、`--strict` ならそこで停止します。綴りからの推測や固有名詞には誤読があり得ます。

配布用の Genesis-English.html は単独で使えます。ダウンロードして新しいブラウザで開き、英文を入れて再生します。単語を押すとその区間だけ再生できます。従来の検証8文は設定を戻し、CMUdict を優先します。圧縮した辞書の展開結果はビルド時に全件照合します。入力と音声の外部送信はありません。

辞書に無い英字には小さな決定木も使えます。[学習と測定](tour/SPELLING.md)の手順で
`reader.json` を作り、`--spelling reader.json` を足します。辞書にある語を上書きしません。
`--strict` は引き続き推測を禁止します。単語の `source` が `spelling` なら、
`letters` で各文字の読み、条件分岐、他の候補を追えます。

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

## 読み、時間配分、響きの動きを分けて試す

外部辞書にない単語の推測では、接尾辞と綴りから母音、強勢、屈折語尾を決めます。内蔵語彙と外部辞書が優先されます。推測を避けるには `--strict` を使ってください。

```sh
g=concepts/genesis
laws=/private/english.laws.json
python3 -B "$g/english/fit.py" --rhythm /private/aligned "$laws"
node "$g/shared/cli.mjs" --demo --lang en --text "The light is on the right." \
  --movement "$laws" --out /private/english-motion
node "$g/english/cli.mjs" "The light is on the right." \
  --rhythm "$laws" --keep-tempo --wav /private/relative.wav --trace /private/relative.json
```

どちらの入口でも次の実験を同じ英語の発声計画に適用できます。共有経路ではその後に目的話者の特性を適用します。

- `--rhythm` に en-1 を渡した場合、録音の有効区間で15〜450 ms の音を集め、強勢を区別した音素ごとの中央値と基準時間の比を0.55〜1.6に制限し、観測数に応じて効かせます。弱形、強調、句末などは引き続き計画側が扱います。適用した値は `events[].rhythm` に残ります。
- `--rhythm` に [en-clock-1](tour/CLOCK.md) を渡すと、強勢、前後の音、語内位置と句末までの距離を参照します。追加の [release](tour/STOPS.md) がある場合、母音の直前にある語頭の破裂音で、閉鎖を解く位置だけを変えます。
- `--keep-tempo` を添えると句内で時間を再配分し、元の句の長さと休止を保ちます。en-1 では未観測音の長さも保ちます。
- `--linking` は[語末の d と次の弱母音の境目](tour/LINKING.md)だけを調整する試験機能です。標準では無効です。
- `--contrast` は[中央の響き](tour/CONTRAST.md)の表と、[時間に沿って変わる響き](tour/CONTOUR.md)の表の両方を受け取れます。後者は動きも含むため `--movement` と重ねられません。
- `--movement` は音素内の周波数ごとの時間平均と各時点の帯域共通の変化を除き、残った動きを移します。6〜7 kHz で効果を落とし、補正は最大6 dB から観測数に応じて縮めます。`--laws` との併用はできません。話者の特徴を完全に除去できたかは未確認です。

[録音と合成音を使った検証](tour/README.md) では、録音に近い持続時間と、音声認識が通りやすい持続時間に差がありました。このため録音由来の変更は全て任意です。

## 音声認識による確認

[readback.json](readback.json) は合成コードの固定後に使った短文8本と、認識器が返した全文です。上記の CMUdict を指定し、既定の音声、strict、話者規則なしで各文を別々の WAV に変換しました。FFmpeg で16 kHz に変換して whisper.cpp v1.7.6 の base.en に英語指定、プロンプトなしで入力しました。認識モデルの SHA-256 は `a03779c86df3323075f5e796cb2ce5029f00ec8869eee3fdfb897afe36c6d002` です。

小文字の英字列を単語として比較し、全文一致は5/8、置換3/59語、挿入と削除は各0。cold が gold、a が the、watched が watch になりました。開発時にも同じ認識器を使っており、短く並べた ship と sheep は両方 ship と認識した例があります。人の聞き取り、自然さ、声の好みはこの試験の対象外です。

### 表現を付けたときの追加検査

上の8文とは別に、新しい6文を各2回、従来の読みと指定した話し方で合成しました。CMUdict 優先、既定の高さと速さ、話者規則なし、同じ Whisper base.en を使用。大文字・小文字と句読点を除くと両条件とも5/6文一致、34語で1語置換でした。

| 英文 | 比較した話し方 | 従来と変更後の認識結果 |
| --- | --- | --- |
| Could you pass the salt please? | 会話調 | どちらも salt → soul |
| The bus stops near the park. | 会話調 | 両方一致 |
| Look at that rainbow! | 弾ませる | 両方一致 |
| We finally made it home! | 弾ませる | 両方一致 |
| The room was quiet for a moment. | じっくり | 両方一致 |
| Maybe we should wait until tomorrow. | じっくり | 両方一致 |

さらに会話調で次の7本を検査しました。合わせて19本の WAV で PCM16 のクリップは0サンプルでした。

- I wanted the blue one. の blue を立てた場合は全文一致。wanted を立てると I won't hit the blue one. になりました。追加で強調なしの CMUdict と内蔵辞書で調べると、CMUdict の強調なし、内蔵辞書の強調なし・wanted 強調・blue 強調はいずれも全文一致しました。CMUdict は wanted に AO1、内蔵辞書は want からの語形変化で AA1 を使います。認識器による取り違えの原因までは分かりません。
- When you get to the end of the street turn right and take the first road on the left. は句読点のみと自動句切りで両方一致。自動のときだけ street の後に170 msの間が入りました。
- You are coming home. は上昇、下降、水平の3通りで単語が一致しました。

この検査は小規模な認識比較です。対比や気持ちが聞き手に伝わったか、流暢になったかは未評価です。
