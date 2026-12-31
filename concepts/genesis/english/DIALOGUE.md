# June & Max — Genesis Radio

12本の短い英会話を、同じ声と台本で「淡々と」と「演じる」に切り替えて聴けます。ブラウザで単体版の HTML を開き、台詞を押すとその行から再生します。再生中にモードを替えると、同じ行の頭から聴けます。英語の台本は「台本を編集」で書き換えられます。

```text
A: The red bird?
B: The blue bird.
A: The blue bird?
B: The blue box.
```

最初の返答では blue、次の返答では box に強勢を置きます。別の例では、相手の “We're live.” を聞き返す “Live?” は /laɪv/、相手の “Where do you live?” を聞き返す “Live?” は /lɪv/ です。

- A が June、B が Max。1〜40行、本文は1行240文字以内、合計2,400文字以内です。自作の台本はタブ内に1本だけ保持します。再読み込みで消えるので、残したい音は WAV で保存してください。
- 合成も発音辞書の展開も端末内で行います。最近のブラウザで開いてください。表示は日本語環境で日本語、それ以外は英語です。発話は英語です。
- [台本](scenes.mjs)と[演技規則](dialogue.mjs)は手書きです。二人とも英語の発声計画を同じ FS01 と Sparkless で鳴らします。音声を聞いて応答文を考える機能はありません。

## 相手の言葉で何が変わるか

両モードとも直前の別話者の単語を参照できます。live、read、record、present の一語での聞き返しは、相手の発音が一意なら引き継ぎます。正書法だけを採点すると、この読み違いは検出できません。

淡々と読む場合の台詞間隔は一律300 ms。演じる場合は、例えば相づち150 ms、聞き返し170 ms、一語の訂正195 ms、選択肢への返事245 ms、言いよどみ470 msです。発声計画の境界で測ります。短い聞き返しは重なる語を、一語だけ置き換えた返事は変化した語を強調します。JSON には時刻、演技の根拠となった分類、強調語、語尾、読みの出所、音素列を出します。母音に付いた数字は語彙上の強勢です。

## 同じ台本を外部の耳にかけた結果

全24本を合成し、各組で音素列の一致と PCM の範囲を確認しました。評価には [英語朗読の実験](tour/README.md)と同じ Whisper tiny 多言語版を使用。英語指定、プロンプトなし、CPU int8、ビーム幅3、VAD なしで、1場面ずつ認識しました。表の右2列は単語の置換、削除、挿入の合計です。

| 場面 | 発話 | 語数 | 淡々と | 演じる |
|---|---:|---:|---:|---:|
| Are we live? | 7 | 19 | 0 | 0 |
| The usual | 6 | 20 | 1 | 1 |
| Last call | 7 | 22 | 71 | 71 |
| The night shift | 6 | 23 | 0 | 4 |
| The talking bird | 6 | 26 | 3 | 2 |
| The quiet car | 6 | 23 | 0 | 4 |
| A perfect fit | 6 | 21 | 0 | 0 |
| The spare key | 6 | 27 | 5 | 5 |
| Piano lessons | 6 | 22 | 3 | 7 |
| A red umbrella | 6 | 22 | 1 | 1 |
| Customer support | 6 | 31 | 2 | 0 |
| One small step | 6 | 29 | 1 | 0 |
| 合計 | 74 | 285 | 87 | 95 |

単語誤り率は30.53%から33.33%へ悪化。演技ありで3場面が改善、6場面が同数、3場面が悪化しました。これは開発用の台本です。人間の聴感や未知の会話での性能は未評価です。

Last call では両モードとも認識結果に “Gate 15” が反復して現れました。合成した7発話にその回数の反復はありません。既存の採点は英字と語中のアポストロフィだけを拾うため、数字の 15 と英単語の fifteen は一致しません。全体の誤り率にはこの影響も含みます。

事後にこの場面だけ発話ごとに startMs から endMs まで切り出して同じ設定で再認識しました。“Gate fifty.” は平読みで “Day 15.”、演技ありで “Day 50.” ですが、“Fifty?” は順に “15.” と “with me.” でした。切り出しの結果は表に混ぜていません。

## 再現

Node.js 20 以降を使います。[CMUdict](https://github.com/cmusphinx/cmudict/tree/74790861f652b15e4ac49015a90074ad62a27690) の cmudict.dict と LICENSE を同じフォルダに置きます。HTML の生成には Python 3 と PATH 上の esbuild 0.25.12、任意の認識実験には faster-whisper とローカルのモデルが必要です。モデルは合成に使いません。

```sh
g=concepts/genesis/english
d=./cmudict
out=$(mktemp -d)
node --test test/english_dialogue.test.mjs
node "$g/tour/dialogues.mjs" "$d/cmudict.dict" "$out/pairs"
python3 "$g/build-bench.py" --dialogue "$d" "$out/Genesis-Radio.html"
python3 "$g/tour/dialogue_asr.py" "$out/pairs/manifest.json" "$MODEL" > "$out/results.json"
```
