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

The `--example` option constructs a tiny artificial atlas in memory. It covers just
ア イ ッ テ. It makes the timing and data flow testable. Expect a simple
synthetic sound. The checkout includes no measured speaker atlas or
recordings for this experiment. For a compatible atlas, replace `--example`
with the path stem of local `.json` and `.env` files outside the checkout.
See [example.mjs](example.mjs) for the minimal schema. Full profiles can also
contain timing, anticipation, vowel, carry and context tables.

## Build a local atlas and change the words

From this folder run the following with Node.js 22+. No downloads, speaker
files or external programs are needed. `mktemp` puts all outputs outside
the repository. The two input utterances come from the public
[Hitofude](../../../src/engines/hitofude.mjs) synthesizer.

```sh
d=$(mktemp -d)
node teach.mjs "$d/examples"
node atlas.mjs "$d/examples/labels.json" "$d/table"
node compile.mjs "$d/table/voice" exchange.akina "$d/out.koe" "$d/trace.json"
node playback/render.mjs "$d/out.koe" "$d/out.wav"
echo "$d/out.wav"
```

[teach.mjs](teach.mjs) writes **あしたのそら** and **ほしのひかり**.
[exchange.akina](exchange.akina) asks for **あしたのひかり** and
**ほしのそら**. The paths cross inside ノ, in opposite directions. Look up
each trace entry's `edge` in `voice.json` under `edges`. The last field
is the zero-based phrase index. Both sentences reuse familiar transitions.
This example tests recombination with a synthetic voice. It does not
reproduce a private speaker or demonstrate new phonemes.

To supply your own material, replace the first Node command with FS01
scores and a local JSON array. Each entry describes one uninterrupted phrase.
Paths resolve relative to the JSON file. For example, a 30-row clip of アシ
could be labelled as follows.

```json
[{"file":"take.koe","start":0,"end":30,"marks":[["ア","","a",7],["シ","sh","i",21]]}]
```

- `start` is inclusive and `end` exclusive. Use zero-based 10 ms row
  numbers in strictly increasing order, with every mark inside the interval.
- Each mark gives the katakana mora, consonant, vowel and **centre row**
  of the vowel, nasal or closure. Use `N` for ン and `cl` for ッ, with
  an empty consonant. Uppercase `I` and `U` mark devoicing. Supply the
  alignment yourself. A bare FS01 score contains no kana labels.
- [atlas.mjs](atlas.mjs) pools peak power and spreads each residual band's
  power uniformly over its bins, then quantizes 52 RMS trajectories up to
  12 kHz. It drops phase, individual peak identity and source paths.
  This is an approximation. The table retains voice information. Keep it private.
- The minimal atlas supports ordinary `SAY` and punctuation. It has no
  measured tables for `~`, anticipation, carry or rhythm. A missing mora
  or final vowel can prevent compilation. The [round-trip test](../../../test/akina_atlas.test.mjs)
  removes the sources before compilation and the atlas before playback.

**公開コードだけで別の台詞を作る。** 上の4コマンドで「明日の空」と
「星の光」から「明日の光」と「星の空」を作ります。二つの台詞の軌跡が「の」の
途中で入れ替わります。手元の別の声で試す場合は、FS01 とモーラの中心位置を
用意してください。書き出した表から話者の特徴を読み取れるので、手元で扱って
ください。試聴に使った非公開の声や、`~` 前後の動きはこの例には含みません。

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

## AKINA 0.13 · Intent at a join / つなぎの狙い

```text
AKINA 0.13
INTENT REACH 1
SAY あいあ~い。
INTENT LINGER 1
SAY あいあ~い。
```

直後の SAY の各 ~ で、響きの変化を早める（REACH）か、手前の音に
粘る（LINGER）かを指定する。句の長さは変えない。強さは 0〜1、既定は 1。
0 は元の譜面と同じ。意図を音声から推定する機能はない。

Run the public example above with intent.akina in place of contrast.akina.
Use --example and a fresh output path. Existing scores keep their original syntax.
INTENT applies once to the following SAY and requires at least one ~.
The goal is a shift in the mean time of spectral movement, weighted by
Euclidean distance between adjacent amplitude vectors. Full strength asks
for 15% of the first-to-last row interval, clamped to the gesture.
The compiler compares the unchanged gesture with 24 monotone time maps
in the requested direction, preserving endpoints and row count.
Each tie.intent records before, target, achieved and warp. A flat path has
null times. These are estimates before smoothing and FS01 quantization.
The renderer and byte layout are unchanged. A timing shift alone does
not establish any particular listener impression.

## AKINA 0.14 · Competing goals / 同時に狙う

```text
AKINA 0.14
INTENT QUIET 1
INTENT DICTION 1
SAY いってい。
```

小声で、かつ音の移り変わりを残したい。直後の SAY に限り、句ごとに
強さを配分する。各句の先頭の trace に goals と allocation を残す。
聞き取りやすさは未検証。既存のささやき用コンパイラで使う。

Run competition.akina with --example for the two goals alone and together.
Each goal accepts a strength from 0 to 1 (default 1) once before SAY.
Combine with one REACH or LINGER if the reading contains a tie.
Intent order is immaterial. Commas separate budgets.

QUIET sets a ceiling on summed squared band amplitudes, relative to
the original phrase, of (1 − 0.55 × strength)². DICTION gives priority
to transitions detected by movement between unit spectral vectors.
This proxy may also emphasize incidental fluctuations. The solver
minimizes weighted squared gain error under that ceiling, after timing
and contact edits and before FS01 encoding. It changes each row's gain
without changing its spectral proportions or duration.
Trace power and budget are relative to the unedited curve for this pass.
The cue object gives target and achieved mean gains weighted by squared
movement score times row power, and their difference. A null cue means
there was no measurable movement. All figures describe the compiler's
plan. Playback, intelligibility and listener preference need separate checks.
