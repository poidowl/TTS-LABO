# Astra Solo 02 · かなから独立合成

A standalone Japanese kana-to-KOE1 and WAV experiment. Three Rust source files, standard library only. No native guide, pretrained weights, network calls, Carbon/KUDA score, voice bank, external dictionary or recorded audio at runtime. The renderer retains fixed acoustic tables from Astra Talk MC. [Solo 01](../solo/README.md) documents the preceding score-dependent experiment.

かなの読み → モーラ列 → 調音と抑揚 → 初代 .koe → 24 kHz モノラル WAV。司会の研究版。配信の実行経路は変更していない。

## Run / 実行

Use Rust 1.85.1 or newer. Build from this directory. The output prefix selects two files which will be overwritten if present.

```sh
rustc --edition=2021 -O -C strip=symbols main.rs -o astra
./astra 'あしたの、ちゃいろい、そら。' sky
./astra 'こんばんわ、ぶんしんきょくです。いま、わたしの、こえが、きこえますか？' host 1.0
rustc --edition=2021 -O --test main.rs -o tests
./tests
```

読む音をひらがな・カタカナで渡す。助詞の「は」「へ」は発音が「わ」「え」ならそのように書く。漢字・数字・英字の読みは入力側で処理する。速度は0.65〜1.6倍。出力先に同名ファイルがあれば上書きする。

Input is a phonetic reading. Convert kanji, digits and particles before calling. The parser supports common full-width kana, small ya/yu/yo, long vowels, nasal and geminate morae and punctuation. Loan words and unusual small-kana sequences are approximate. Unsupported characters return an error. Up to 400 units, speed 0.65–1.6. The rule-based pitch contour has no lexical accent dictionary. Automatic breathing in unpunctuated passages can split words.

## Implementation / 実装

- [kana.rs](kana.rs) builds the score from scratch. It controls voicing, vowel devoicing, nasal place, closure, friction, pitch, phrase boundaries and breath budget on a 10 ms clock.
- [voice.rs](voice.rs) adapts the Astra [Talk MC path](https://github.com/poidowl/Nice_boat_period/blob/5eaaa81d8d2ff92705a1e3cdc4ae49e99ed6b812/mini_bunshinkyoku/src/kuda/talk.rs) and Solo 01 F/P/H controls. Guide analysis and both guide gain paths are removed. A local xorshift stream supplies deterministic fluctuations. Inhalation noise is encoded in the same frame sequence.
- [main.rs](main.rs) writes little-endian KOE1 v1, 52 bytes per hop, and peak-limited PCM16 WAV. The WAV includes post-render level control. Other decoders may sound different.
- [lines.txt](lines.txt) is test input only. Run the CLI with just the three source files at build time.

## Checks / 検証

19 tests passed including synthesis of 60 lines. All 60 CLI calls combined produced 146.96 seconds of WAV in 2.14 seconds locally on Linux x86-64, including process start and two output writes per call. One run with Rust 1.85.1, no playback. The stripped binary measured 522,752 bytes. The Python decoder in [astra.py](../../astra.py) read lines 4, 20, 44 and 54 at the expected sample counts. No formal listener test.

独立したのは、読みが決まったかなから音声まで。自然さ、滑舌、話者の再現度、配信機での速度は未評価。旧版で指摘のあった「した」の異音が消えたかも未確認。

## Optional experiment / 無声化した「し・す」の息

The baseline build stays unchanged. To reproduce the two independent controls in `voice.rs::link_air`, add either or both flags to rustc. Tests now include isolation across rates and gaps (21 tests).

```sh
rustc --edition=2021 -O --cfg join_air --cfg soft_stop main.rs -o linked
./linked 'あしたの、ちゃいろい、そら。' linked-sky
rustc --edition=2021 -O --test --cfg join_air --cfg soft_stop main.rs -o linked-tests
./linked-tests
```

- `--cfg join_air` gives a devoiced /s/ or /sh/ mora a single hiss envelope before an adjacent /k t p/. In あした, measure 2.4–3.6 kHz from 310–360 ms.
- `--cfg soft_stop` reduces the following stop's noise by 11 dB before quantization. Measure 3.8–8 kHz from 380–420 ms.

For the sentence above at speed 1, Hann-windowed band power fell 16.53 dB in the first window with join alone and 11.02 dB in the second with softening alone. Both together reproduced the earlier focused trial's full renderer output for this sentence. Across 60 lines, 57 frames in 3 lines changed, all within the 12 noise bytes. Baseline WAV and KOE files matched the prior build locally.

「あした」の短い異音（ﾋｭｶ）を追う実験。前の試聴では両方を変えた区間で打撃感が弱まったとの感想が一件。各操作の聴感への寄与は未確定。「すき」「しか」「すぱ」でも子音が聞き取れるか確認したい。通常ビルドでは両方とも無効。
