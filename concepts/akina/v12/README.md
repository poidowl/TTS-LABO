# AKINA 0.12 · Kana to gestures to FS01

A reading can drive the whisper experiment directly. The input is kana. The
compiler selects transitions from a local atlas, writes one FS01 score and
stops. The player reads the score alone. There is no solo02 call, pitch
track, waveform input or model inference in this path.

## Run a public example

From this folder, with Node.js 22 or newer, use new output names.

```sh
node compile.mjs --example contrast.akina /tmp/contrast.koe /tmp/contrast.json
node playback/render.mjs /tmp/contrast.koe /tmp/contrast.wav
node --test ../../../test/akina_kana.test.mjs
```

The example constructs a tiny artificial atlas in memory. It covers just
ア イ ッ テ. It makes the timing and data flow testable. Expect a simple
synthetic sound. No speaker atlas, recorded audio, derived score or listening
material ships here. For a compatible atlas of your own, replace `--example`
with the path stem of local `.json` and `.env` files outside the checkout.
See [example.mjs](example.mjs) for the minimal schema. Full profiles can also
contain timing, anticipation, vowel, carry and context tables.

## Follow one syllable

1. [score.mjs](engine/score.mjs) parses readings into moras. `~` keeps both
   sides in a single search. A normal comma separates two phrases.
2. [path.mjs](engine/path.mjs) searches for a sequence of vowel-to-vowel
   transitions. An edge carries its previous, left, right and next moras,
   with an offset and length into a bank of 52-band RMS trajectories.
3. [motion.mjs](engine/motion.mjs) schedules and joins the edges.
   [tie.mjs](engine/tie.mjs) replaces the marked transition using the
   two surrounding phrase lengths. In the example, compare SHORT and LONG.
   AUTO projects the two counts onto the line between (2, 3) and (5, 5).
   The saved trace identifies the edge, start row, duration and tie weight.
4. [air.mjs](engine/air.mjs) samples ten spectral peaks and assigns the
   remaining power to twelve bands. These 52 **bands** are compiler inputs.
   The 52 **bytes** per 10 ms of output are ten four-byte sinusoidal slots
   and twelve one-byte residual levels. The dimensions are different.
5. [render.mjs](playback/render.mjs) uses the local Sparkless variant and
   the existing [FS01 codec](../../../neon/fs01/fs01_codec.mjs).
   It restarts the random stream after empty rows. Use `--local` at both
   steps only for the separate row-local experiment. This snapshot keeps
   the decoder used in the listening trial. A newer decoder can be tested
   independently against identical bytes.

## 日本語

0.3 の手書き動作に加えて、0.12 ではかなから直接、発声動作を選んで
`.koe` に書けます。漢字の読みは入力側で決めます。
`SAY あいあ~い。` の `~` は前後をひと息でつなぐ指示。
`CONTEXT SHORT` と `LONG` はその区間だけに違う動きを与えます。
同じ語の前後の長さに応じて選ぶのが `AUTO` です。
`AIM` は 0.3 と文法が違い、0.12 では次の音との一致をどれだけ重視するかを
数値一つで指定します。ほかの指示と範囲は [パーサ](engine/score.mjs) にあります。

手元では新しい台詞を先に譜面にしてから、手本と聴き比べました。
機械で読みが安定していた2文で、試聴者1人が狙ったささやきだと判定。
同じ人が子音の近くに違和感も指摘しています。音色と発音上の課題は分けて扱います。
公開したコードに手元の測定表を渡すと、保存した56文の譜面、動作列、
再生音を再現できました。公開例の人工データによる試験は処理の確認用です。
高い声や歌、任意の話者での再現性は未検証です。
