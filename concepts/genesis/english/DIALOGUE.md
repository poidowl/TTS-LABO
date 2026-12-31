# June & Max — Genesis Radio

**Choose a scene, press Play, then change one word.** This offline player synthesizes 24 English conversations with 146 lines. For uninterrupted listening, select **Play next scene**. Playback stops at the last scene and never enters your custom script. Open **Private message** and select **Sounds**. June asks “Did you read my note?” Max says “I read it yesterday.” Both spellings are *read*. Click the second one to change the pronunciation and replay that line. Reset it to hear the original again.

日本語設定のブラウザでは日本語の操作画面、それ以外では英語の操作画面になります。台詞はどちらでも英語。台詞を押すとその行から聴けます。上の例で最初の read は「リード」に近い R IY1 D、2つ目は「レッド」に近い R EH1 D です。

## 同じ台詞の声を切り替える

[前後の音を使う表](tour/COARTICULATION.md)と音の長さの表を入れたビルドでは、上の **前の声** と **新しい声** で、選んでいる台詞の頭から再生できます。
新しい声では、前後の音を手がかりに、一つの音の途中でも響き、息の混じり方、強さが移り変わります。音の長さも変わります。
「発音」を開き、語を押すと、左右の組み合わせを実際に使った箇所で、学習時の件数を表示します。件数は二人の朗読を合計した値です。
声を切り替えると時間配分と響きが切り替わり、語末の d を次の母音に渡す設定は解除されます。台詞と指定した読み、演技の選択は保持されます。
個々の効果を切り分けるには「声の規則」から一つずつ設定します。

With both buttons visible, **Original** and **Connected** play from the current line.
They use the same two characters and the same FS01 synthesizer. **Connected** starts with measured timing and changes in resonance, breath and level.
Select **Sounds** and a word to see the sound pairs used and how often they occurred in the training readings.

## 4つの聴きどころ

| 場面 | 試す操作 | 聴きどころ |
|---|---|---|
| Private message | 発音 → 2行目の read | 文脈で変わる同じ綴りの発音。自分で指定した箇所には印が付きます |
| A breath of fresh air | 発音 → wind | 時計を巻く動詞、聞き返し、最後の風を指す名詞。直前の相手の音を引き継いだかを確認できます |
| A perfect fit | 声の規則 → [単語のつながり](tour/LINKING.md) | need の d から a に20 ms 渡します。文の長さは同じです |
| Five more minutes | 演じる ↔ 淡々と | 同じ2人と同じ単語列のまま、返事までの間と強調語が変わります |

**連続再生** にチェックを入れると、いま選んだ場面から最後まで聴けます。自作の会話には進みません。

**台本を編集** で会話を書き換えられます。A は June、B は Max です。次の例では最初の訂正で blue、2度目で box を強調します。

```text
A: The red bird?
B: The blue bird.
A: The blue bird?
B: The blue box.
```

- 1〜40行、本文は1行240文字以内、合計2,400文字以内。1行の長さは合成器の上限60秒までです。推定した読みには印が付きます。辞書外の語や、語の使い方で発音が変わる語は誤ることがあります。
- **発音** を押してから単語を選ぶと、語の出所や音の長さを表示します。読みを直接指定する場合は米語の ARPAbet を空白で区切り、母音に強勢の数字を付けます。0 は無強勢、1 は主強勢、2 は副強勢。数字の展開は表示のみです。
- **声の規則** で元の響き、米語の朗読から測った[音の中央の響き](tour/CONTRAST.md)、[響きの移り変わり](tour/CONTOUR.md)を選べます。最後の設定は摩擦音にも効きます。[リズム](tour/CLOCK.md)は、元のまま、句の長さを保って再配分、速さまで反映の3通り。適用すると同じ行から再生します。前後の音を使う表を入れた版では新しい声から始めます。中央の響きと標準リズムに戻すと従来の音になります。
- **WAV 保存** で今の音を、**声の規則 → 発声計画を保存** で再編集できる台本と設定を残せます。保存されるのはすでに音にした設定です。選び直した設定は一度適用してから保存します。**計画を開く** で同じ版に戻してください。開くと自作欄の1本を置き換えます。保存しなかった編集は再読み込みで消えます。

## 発声計画の読み方

[台本](scenes.mjs)と[演技規則](dialogue.mjs)は手書きです。二人とも英語の発声計画から FS01 を経て Sparkless で鳴らします。音声認識や応答文の生成はプレイヤーに含みません。発音辞書の展開から合成、保存まで端末内で完結します。

淡々と読む場合の行間は一律300 ms。演じる場合は相づち150 ms、聞き返し170 ms、一語の訂正195 ms、ためらい470 ms など。両モードとも通常は相手の前の行を参照できます。live、read などの一語の聞き返しでは、相手の使った読みが一意ならそれを引き継ぎます。通常の綴りだけを採点すると、この読み違いは検出できません。

JSON の lines に台本と指定した読み、acted、useContrast、pace に各設定があります。響きの移り変わりを選ぶと motion、単語の連結を選ぶと linking が true で加わります。連結で時間を移した場合、D の timing に link が付き、移動量を movedMs で確認できます。turns は演技の根拠となった分類、行間、強調語、語尾を記録。words は各語の原文位置、出所、読み、timing は各音の開始・終了時刻を会話の先頭からミリ秒で記録します。適用された音だけに contrast の観測数と最大変化量や rhythm の係数と標本数が入ります。復元時は台本から再合成して発声計画を照合します。音声波形は JSON に入りません。音まで一致させるには同じ声・辞書・規則・合成器を使ってください。

## 同じ綴りの読み分け

文字起こしの正誤だけでは read の母音や use の最後の子音が区別できません。別の著者による英文で、読みが2通りある15語を人手の注釈と照合しました。154か所のうち、旧版で95、今回の文脈改訂前で127、改訂後で144か所が一致。開発文と重なる1件を除くと改訂後は143/153です。[データと読み別の成績](tour/HOMOGRAPHS.md) に、残った10件と適用範囲を記録しました。

## 機械による聞き取り

以下は従来の声での試験です。新しい声との比較は[隣接音の実験](tour/COARTICULATION.md)を参照してください。

[外部の64会話で同じ2人の旧版と新版を比べた実験](tour/DEFAULTS.md) では、4行続けて合成した音声を認識器に渡しました。旧版からの単語誤り率の変化は Whisper tiny で13.33 → 10.84%、Vosk で23.96 → 21.32%でした。以下はプレイヤーの自作台本で「淡々と」と「演じる」を比べた別の実験です。

開発用の24本、602語です。各組の音素列の一致と PCM の範囲を確認後、[朗読の試験](tour/CONTRAST.md)と同じ2台に全文を1場面ずつ渡しました。台詞や正解文字列は認識器に渡していません。数字は原則そのまま採点し、15 と fifteen などの表記をそろえた結果も別に出しています。

| 認識器 | 淡々と | 演じる | 数字展開後の淡々と | 数字展開後の演じる | 演技で改善・同数・悪化 |
|---|---:|---:|---:|---:|---|
| Whisper tiny | 209 / 34.72% | 223 / 37.04% | 186 / 30.90% | 202 / 33.55% | 7・8・9 |
| Vosk small en-US | 111 / 18.44% | 121 / 20.10% | 111 / 18.44% | 121 / 20.10% | 6・10・8 |

各欄は単語の置換・削除・挿入の合計と単語誤り率。演技ありは両認識器で誤りが増えました。既存の12場面285語に限った旧版と新版の比較では、同じ方法で取り直した Whisper の誤りが平読み160→157、演技168→168、Vosk が49→47、52→50でした。旧12場面は版による読み上げ全体の改善を強く支持しません。未知の朗読文での改善、会話での聞き取り、人間が感じる自然さは別々に扱います。

### 空港の場面で何が起きたか

Last call は7行22語です。Whisper は両モードで「Gate 15」を反復しました。数字を展開しても誤りは141件、内訳は置換13件、挿入128件。元の WAV を行間の中央で7つに切り、同じ全サンプルを同じ順に1行ずつ認識すると、同じ採点法で平読み5件、演技4件でした。演技ありで最初の gate を date と取り違えた箇所も残ります。Vosk は場面全体で平読み2件、演技4件。これは反復を見てから行った診断で、通しの採点は置き換えていません。[語頭の破裂の測定](tour/STOPS.md)に進んだきっかけです。

## 再現

Node.js 20 以降、Python 3 と PATH 上の esbuild 0.25.12 を使います。[CMUdict](https://github.com/cmusphinx/cmudict/tree/74790861f652b15e4ac49015a90074ad62a27690) の cmudict.dict と LICENSE を同じディレクトリに置きます。学習済みの表は[綴り](tour/SPELLING.md)、[響き](tour/CONTRAST.md)、[リズム](tour/CLOCK.md)の各実験から用意します。D はそれらの作業ディレクトリです。音響資料の利用条件に従い、NOTICE に出所、変更内容とライセンスを記載してください。

```sh
g=concepts/genesis/english
t="$g/tour"
d=./cmudict
out=$(mktemp -d)
node --test test/english*.test.mjs
node "$t/dialogues.mjs" "$d/cmudict.dict" "$out/pairs" "$D/contrast.json" "$D/reader-all.json"
python3 "$g/build-bench.py" --dialogue --spelling "$D/reader-all.json" \
  --contrast "$D/contrast.json" --contour "$D/contour.json" --clock "$D/clocks/clock-12.json" --notice "$NOTICE" \
  "$d" "$out/Genesis-Radio.html"
```

以前の移り変わりの表は[作成手順](tour/CONTOUR.md)を参照してください。中央の響きだけで使う場合には、ビルド時に `--contour` を省きます。
**新しい声**を入れるときは、上のコマンドと下の復元コマンドの両方で `--contour "$D/contour.json"` を `--contour "$D/context.json"` に変更します。[表の作り方と比較条件](tour/COARTICULATION.md)も参照してください。

プレイヤーで保存した発声計画を PLAN とすると、同じ合成を端末で行えます。既存の WAV を上書きしません。

```sh
node "$t/replay.mjs" "$PLAN" "$out/replayed.wav" --dict "$d/cmudict.dict" \
  --spelling "$D/reader-all.json" --contrast "$D/contrast.json" --contour "$D/contour.json" --rhythm "$D/clocks/clock-12.json"
```

任意の動作確認には Python 版 Playwright と Chromium、認識実験には faster-whisper、Vosk、SciPy、ローカルモデルの W と V を使います。合成に認識器は不要です。

```sh
python3 "$t/check-player.py" "$out/Genesis-Radio.html" "$out/pairs"
python3 "$t/dialogue_asr.py" "$out/pairs/manifest.json" "$W" --recognizer w > "$out/whisper.json"
python3 "$t/dialogue_asr.py" "$out/pairs/manifest.json" "$V" --recognizer v > "$out/vosk.json"
python3 "$t/turns.py" "$out/pairs" "$out/whisper.json" gate "$W" > "$out/gate.json"
```

## Render a conversation with subtitles

The player and the command line use the same script format. The editor saves the current English captions under **Voice rules → Save English subtitles**. To produce all three files in one pass, use a new output directory with Node.js 22 or newer.

```sh
g=concepts/genesis/english
printf '%s\n' 'A: Did you read my note?' 'B: I read it yesterday.' | node "$g/radio.mjs" - take
```

With the fitted tables, add `--dict cmudict/cmudict.dict --spelling rules/reader-all.json --contrast rules/contrast.json`. Use `--plain` for even pauses, `--strict` to reject unknown words, or replace the last table with `rules/contour.json` to try the changing tone. Add `--linking` to let a final d share its duration with the following weak vowel. For learned timing add `--rhythm rules/clocks/clock-12.json` and optionally `--keep-tempo`.

The new directory contains a 48 kHz mono **dialogue.wav**, timed **dialogue.srt** and a **dialogue.json** speech plan. Captions follow the displayed words, including dollar signs and times. Long turns split at word boundaries using the synthesis clock. The WAV itself is continuous. Open the JSON in the player built with the same rules or use [replay.mjs](tour/replay.mjs). For the same script, voice rules and performance, the desktop CLI and browser are expected to make the same plan. Different math libraries can affect the last bit of the PCM.
