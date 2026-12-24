# Genesis • ひとこと、四つの場面

同じ「おかえり」でも、いつもの夕方か、もう会えないと思った人が玄関にいるのかで、返事が変わる。その違いを発話の前に指定する日英の実験です。日本語と英語にはそれぞれ別の手書きの声を使います。録音、話者別の規則表、外部の音声合成サービスは使いません。

## まず試す

Node.js 20 以降で、リポジトリ直下から実行します。合成とテストに外部パッケージは要りません。

```sh
out=$(mktemp -d)
entry=concepts/genesis/expression/cli.mjs
for role in daily reunion suspicion sleepy
do
  node "$entry" "おかえり" --scene "$role" --wav "$out/ja-$role.wav" --trace "$out/ja-$role.json"
  node "$entry" "Welcome home." --lang en --scene "$role" --wav "$out/en-$role.wav"
done
node "$entry" "おかえり" --scene reunion --load 0.65 --intensity 0.8 --wav "$out/mixed.wav"
node --test test/expression.test.mjs
```

既存のファイルには上書きしません。出力先を省くと譜面を標準出力に出します。`--fs01` で再生用のバイナリも保存できます。生成物はリポジトリの外に置いてください。

## ブラウザで聴く

持ち運び用の HTML を作るときだけ esbuild を使います。作成済みの HTML は外部ファイルやサーバーなしで動きます。Chrome などの新しいブラウザで開いてください。

```sh
temp=$(mktemp -d)
npm install --prefix "$temp" --no-save esbuild@0.25.12
ESBUILD="$temp/node_modules/.bin/esbuild" node concepts/genesis/expression/build.mjs "$temp/Genesis-Scenes.html"
```

「順に聴く」で4つの場面を再生します。各カードで個別の再生、WAV と譜面 JSON の保存ができます。図の横軸は発話前の間を含む時間。実線は音高の指示値で、音声から推定した値とは区別します。薄い帯は同じ時間幅ごとの出力波形の最大絶対値です。縦横の目盛りはカード間で共通です。

「二つの気持ちを混ぜる」では、左右の場面の4変数を線形補間してから発声指示を計算し、一度だけレンダリングします。左右の端ではそれぞれの場面の FS01 に戻ります。「演出の強さ」は全カードに効き、0% で各言語の演出前に戻ります。

## 何が動くか

| 場面 | 指示の狙い | 「おかえり」の出だし | 発話区間 | 最後の「り」の母音に出した音高指示 |
| --- | --- | ---: | ---: | ---: |
| 🍎 daily | いつもの挨拶。小さく弧を描いて下りる | 80 ms | 550 ms | 211 → 179 Hz |
| 🦍 reunion | 驚いて一瞬待ち、前半で上がり、ほどける | 220 ms | 630 ms | 260 → 189 Hz |
| 🎺 suspicion | 一拍おいて、低く入り、最後に問い返す | 340 ms | 620 ms | 188 → 309 Hz |
| 🐼 sleepy | 母音を伸ばし、語尾に向けて弱まる | 210 ms | 830 ms | 174 → 141 Hz |

表は既定の強さでの譜面です。出だしは共通の先頭余白80 msを含みます。発話区間は最初の音素の開始から最後の音素の終端まで。音高は表示用に整数に丸め、JSON に全フレームの値を残します。

- `expected` は相手の登場をどのくらい予想していたか、`value` はそれをどう受け止めたか。予想どおりでもうれしい場合を表現できます。`doubt` は問い返したい強さ、`load` は疲れの設定です。`value` は −1 から 1、ほかは 0 から 1 までです。係数は演出用の仮説です。
- [perform.mjs](perform.mjs) が AKINA の [appraise と drives](../../akina/neon/mind.mjs) を使い、応答の間、母音長、音高と強さの動きを決めます。子音のフレーム数とスペクトル形状の指示は保ちます。声の高さと強さは子音区間にもかかるので、波形まで同じとは限りません。
- 日本語は [japanese.mjs](japanese.mjs) の母音と子音の規則を [AKINA の発声計画](../../akina/neon/algebra.mjs) に渡します。かな入力で、漢字の読みや単語ごとのアクセント辞書はありません。英語は [英単語](../english/words.mjs) から強勢付きの音素を作り、[韻律](../english/prosody.mjs) と [調音](../english/instrument.mjs) を決めます。大文字での強調指示も使えます。未知語の推測は画面と譜面の `guessed` に出ます。
- 両方とも [FS01 拡張版](../algebra/fs01.mjs) に10 msあたり132バイトで書き、[Sparkless](../on_air/sparkless.cjs) で48 kHzモノラルにします。英語の発声処理・AKINA の計画と演出・FS01 の符号化と再生は [global の f589350](https://github.com/poidowl/TTS-LABO/commit/f589350984ac7fd6370c91610b60df930060dc24) から移植しました。既存の Astra のかな解析を使い、DM02 の音声は合成経路に入れません。

```js
import { blendScenes, perform } from "./concepts/genesis/expression/perform.mjs";
const state = blendScenes("reunion", "sleepy", 0.5);
const { audio, fs01, trace } = perform("おかえり", { state, intensity: 0.8 });
```

`trace.context` が実際に使った4変数と発声指示です。場面名は初期値を選びます。上書きした値を優先します。`events` の区間は先頭の間を含む時間軸で lo 以上 hi 未満。演出前の長さは originalHops です。`pitchHz` と `levelDb` は10 msごとの指示で無音は null、音高が符号化範囲に達して制限した位置は `limited` に残します。

## 確かめた範囲

既定の2文を各4場面で出力し、16 kHz モノラルに変換して whisper.cpp v1.7.6 の多言語 base で各ファイルを単独認識しました。言語を指定し、台詞のヒントは与えていません。句読点を除いて8件とも入力と一致しました。短い2文での確認に限ります。聞き手がどの場面を想像するか、好み、自然さは未評価です。
