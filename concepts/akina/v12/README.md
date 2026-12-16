# AKINA 0.12 · Kana to gestures to FS01

This experiment uses unit selection for whispers. Given a kana reading,
the compiler selects and edits spectral transitions from a local atlas,
writes one FS01 score and stops. The player reads the score alone. There is no solo02 call, pitch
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
   with an offset and length into a bank of RMS trajectories. The examples
   use 52 input bands. A custom atlas uses its own band count (32 to 128)
   for both ordinary gestures and the two contexts of a tie.
3. [motion.mjs](engine/motion.mjs) schedules and joins the edges.
   [tie.mjs](engine/tie.mjs) replaces the marked transition using the
   two surrounding phrase lengths. In the example, compare SHORT and LONG.
   AUTO projects the two counts onto the line between (2, 3) and (5, 5).
   The saved trace identifies the edge, start row, duration and tie weight.
4. [air.mjs](engine/air.mjs) samples ten spectral peaks and assigns the
   remaining power to twelve bands. The **band count** belongs to the compiler.
   The 52 **bytes** per 10 ms of output are ten four-byte sinusoidal slots
   and twelve one-byte residual levels. The dimensions are different.
5. [render.mjs](playback/render.mjs) and the Real DSP engine import the same
   [Sparkless decoder](../../../neon/fs01/sparkless.mjs). The AKINA player
   restarts the random stream after empty rows. Use `--local` at both steps
   only for the separate row-local experiment.

## Replay one score through two versions

```sh
node playback/render.mjs /tmp/contrast.koe /tmp/contrast-v2.wav --v2
node --test ../../../test/akina_sparkless.test.mjs
```

The default on this branch is V1, the playback used in the 0.12 trial.
`--v2` selects Neon's H1 estimation, fricative and burst handling from
[`fe2ea74`](https://github.com/poidowl/TTS-LABO/commit/fe2ea74944a268dff44416c168b071c789fb729a).
Both use the same FS01 bytes. The player checks the first four bytes
(`FS01`) regardless of the file extension. A `.koe` file with a `KOE1`
header requires a different reader. Neither the playback version nor
`--local` is encoded in the file. Record those options with the score.
In JS use `wav(bytes, { version: 2 })`.

## 日本語

0.3 の手書き動作に加えて、0.12 ではかなから直接、発声動作を選んで
`.koe` に書けます。漢字の読みは入力側で決めます。
`SAY あいあ~い。` の `~` は前後をひと息でつなぐ指示。
`CONTEXT SHORT` と `LONG` はその区間だけに違う動きを与えます。
同じ語の前後の長さに応じて選ぶのが `AUTO` です。
`AIM` は 0.3 と文法が違い、0.12 では次の音との一致をどれだけ重視するかを
数値一つで指定します。ほかの指示と範囲は [パーサ](engine/score.mjs) にあります。

再生は従来の0.12を既定にし、同じ譜面で `--v2` を試せます。
かなからの選択・接続と、再生時の処理を別々に比較できます。
`.koe` の中身は先頭4バイトが `FS01` の形式です。
V2で低い周波数の山から基本波を推定しても、譜面に音程の指示が増えるわけではありません。

手元では新しい台詞を先に譜面にしてから、手本と聴き比べました。
機械で読みが安定していた2文で、試聴者1人が狙ったささやきだと判定。
同じ人が子音の近くに違和感も指摘しています。音色と発音上の課題は分けて扱います。
公開したコードに手元の測定表を渡すと、保存した56文の譜面、動作列、
再生音を再現できました。公開例の人工データによる試験は処理の確認用です。
高い声や歌、任意の話者での再現性は未検証です。

## Boundary experiment / 子音から母音への移り方

The optional `--contact` pass targets two distinct errors in unit selection
and trajectory writing. The original compiler and player settings remain
the default. Neither path reads an utterance waveform. See
[contact.mjs](engine/contact.mjs) and [the synthetic cases](boundary.mjs).

```sh
node compile.mjs --boundary boundary.akina /tmp/before.koe /tmp/before.json
node compile.mjs --contact --boundary boundary.akina /tmp/after.koe /tmp/after.json
node playback/render.mjs /tmp/before.koe /tmp/before.wav
node playback/render.mjs /tmp/after.koe /tmp/after.wav
node --test ../../../test/akina_contact.test.mjs
```

1. A brief low peak coinciding with the end of a sibilant can stick out
   before a nasal. `spreadRow` marks a local redistribution of energy over
   five rows. It conserves power per affected band in the **input** to the
   peak selector. Quantization, peak selection and overlap can change it.
2. The selected approach to ッ may still carry a strong sibilant belonging
   to another syllable with the same vowel. `entry.edge` records a different
   spectral direction for the approach. The old edge still sets the clock.
   A bare vowel after a tie may also inherit a weaker re-entry. An intended
   sibilant remains intact. The release selection stays fixed.
   When the exact left mora is missing, compare the previous ending and
   the proposed entrance as vectors of band RMS. Borrow only if the
   part perpendicular to the ending exceeds twice the ending's RMS and
   the substitute aligns better. For a borrowed closure following a nasal,
   `entry.leadRows` records the two-row preview. The compiler blends a
   quarter of the upcoming power into each of up to seven rows. The
   final closed row, the release and the length stay fixed. Both the
   cutoff and the blend are experimental settings.
3. The artificial score exercises both changes followed by a real シ sound
   as a negative control. The fixture exaggerates each case. Its purpose is
   to reproduce the branching behavior in a public checkout. These examples
   cannot reproduce the listener's voice or validate perceived clarity.

0.12 はささやき向けのユニット選択合成です。発声器官の運動を直接記述する
モデルではありません。周波数ごとの強さの軌跡を選び、境目を作り直します。
試験用に `--contact` を指定すると「ちに」の鋭い山を時間方向に分け、
「みって」に別の子音が入る例では促音の手前の響きを選び直します。
「しって」はシが必要なので対照に残します。いずれも人工的に作った条件です。

手元の既知120文では4文だけ譜面が変わりました。変更のあった4文では、
一つの日本語認識器で開始位置を4通りに動かしたとき、前後でかなの編集数は
同じでした。語頭や境目を選んだ追加48文では16文で譜面が変わり、全文の
編集数合計が減ったのは2文、増えたのも2文です。設定の調整にも使った例です。

「みっ」を含む7文で、促音の近くにMIMIのSOLO警報が出るか、開始位置を
0.5 ms刻みで10通り変えて確認しました。1回以上出た文は、既定で1文、
最初の試作で4文、今回の試作で0文でした。複数の文で同じ軌跡を共有しています。
この警報は「ちに」の指摘箇所では既定でも出ません。違和感の解消は未判定です。

「こっちに」の直後に読点を付け外しした12組でも、試験用の設定で
全文のかな編集数合計は68から73に増えました。別の実験で読点直前を長く
すると、音響上の変化量は手本に近づいても後続語の認識が崩れる例があり、
長さの変更は採用していません。これらの数は、同じ認識器で先頭の余白を
0、10、20、30 msにした4回の合計で、独立した聞き手の数ではありません。
