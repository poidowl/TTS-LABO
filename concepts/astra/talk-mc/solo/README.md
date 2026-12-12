# Astra Solo 01 · お手本の波形を外す

[Talk MC](../README.md) · [Pinned engine](https://github.com/poidowl/Nice_boat_period/tree/5eaaa81d8d2ff92705a1e3cdc4ae49e99ed6b812/mini_bunshinkyoku)

司会の実験専用。Carbon/KUDA の文章解析・発声スコア・息継ぎは使う。solo と balanced は声道の波形合成ループに入る前に分岐し、お手本の音声も補正用の仮レンダリングも使わず、スコアから初代 KOE1 v1 のフレームを生成する。配信版は変更していない。

This lab patch retains KUDA text processing, presets, timing, pitch, controls and inhalation. Solo and balanced return before the native waveform loop. They skip the draft render, FFT guide and donor gain. The patch assumes ordinary short MC speech and contains experimental assertions. Keep it out of the live checkout.

## 再現 / Reproduce

Use Bash, Git, tar, patch, Rust 1.85.1 or compatible, Python 3, NumPy and SciPy. Supply a local Git clone containing the pinned revision. The script extracts a temporary copy and prints its path.

```bash
bash concepts/astra/talk-mc/solo/run.sh /path/to/Nice_boat_period
```

Listen to ladder.wav in the order below. Each stage uses a common −21.8 dBFS RMS target with peak protection, so full is a level-controlled reference. The short phrase is 「あしたの、ちゃいろい、そら。」. A separate .koe per stage captures frames before output gain and breaths.

|Stage|Method / 方法|Excluded 10 ms hops on first 50 lines|
|---|---|---:|
|full|Reference waveform / お手本あり|0|
|core|Whole voiced vowel hops with 20 ms margins / 母音中央|2,041|
|vowels|Whole voiced vowel hops / 母音内の完全な区間|3,697|
|solo|Score only / お手本波形なし|13,425|
|balanced|Score only with F/P/H adjustments / 子音補正あり|13,425|

For core and vowels the native synth still runs. Exclude masked hops from the gain reference, skip overlapping spectral windows and replace masked PCM with alternating ±0.9 in a second resolution pass. Frame bytes matched for every line. This checks direct use of those samples. Unmasked audio can retain earlier acoustic history. Vowel boundaries, devoiced portions and nasal morae are outside the vowel mask.

## 結果 / Results

全60文×5条件で発音時刻・サンプル数が一致。母音の差し替え試験も通過。各条件の例示ファイルを研究版 astra.py で復号し、それぞれ24 kHz、65,640サンプルを確認。自然さ・明瞭さは未評価。

All 60 lines had matching event times and sample counts across stages. The first 50 informed the adjustments. On 10 additional lines, median absolute consonant level differences from full were as follows. Measurements use whole consonant intervals of at least 30 ms. Listen to holdout.wav in full, solo, balanced order for each sentence.

|Group|Count|Solo|Balanced|
|---|---:|---:|---:|
|F / ふ|8|7.49 dB|2.06 dB|
|P / パ行|9|5.73 dB|1.28 dB|
|H / は・ひ・へ・ほ等|10|5.41 dB|3.10 dB|

Local Rust measurement on the same 2.735 s utterance with the example bank, opt-level 1 and 15 timed calls after warm-up. Median synthesis times were 116.74 ms for the unmodified engine, 35.49 ms for solo and 35.91 ms for balanced. This is one machine and phrase. It excludes playback and streaming. Similar levels and lengths do not establish intelligibility.
