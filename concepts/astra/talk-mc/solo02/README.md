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

The baseline build stays unchanged. To reproduce the two independent controls in `voice.rs::link_air`, add either or both flags to rustc. Tests now include isolation across rates and gaps (22 tests).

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

## Listening trials / サ行と連続するイ

Build the reproduction of the sibilant trial here. Add `--cfg round_i` to try the separate vowel experiment. All switches default to off.

```sh
rustc --edition=2021 -O --cfg join_air --cfg soft_stop --cfg nasal_body --cfg deess main.rs -o edge
./edge 'あした、すきな、けしきを、みにいこう。' sky-edge
./edge 'さ、し、す、せ、そ。' s-row
```

* `nasal_body` compensates for the 320 Hz first-formant cutoff after register matching. This affects low first-formant frames including vowels.
* `deess` compresses strong noise bins in /s/ and /sh/ above a −66 dB source threshold, with more compression at high frequencies. One listener reported less sharpness and apparently intact articulation on matched excerpts. Independent listeners have yet to confirm this.
* `round_i` attenuates voiced /i/ around 3620 Hz. Resetting the ramp at に|い in みにいこう introduced a brief rebound in an earlier prototype. Merge adjacent /i/ spans and leave breaks intact. This is an unconfirmed listening hypothesis.

Run `python3 probe.py` from this directory for an optional offline check (Python 3.11+, NumPy, SciPy, Rust). It compiles three variants in a temporary directory and prints speed, lines changed by each switch, number of changed vowel spans and min/median/max band-power change in dB. The probe measures 3.1–4.5 kHz across changed spans, including final level control. It cannot score naturalness.

サ行は鋭さが和らぎ、滑舌は保たれたとの試聴報告が一件。イの補正は試聴未確定。74文を各速度で測定し、サ行は46文のノイズ欄、イは61文の有声スペクトル欄に変化。イの変更区間は各116か所。帯域パワーの変化の中央値は0.65倍速で−6.31 dB、等速で−6.14 dB、1.6倍速で−5.46 dB。既定ビルドの60文は fc681c0 と WAV・KOE ともに一致。

[Motion audit 01 / 声の動きの検証](MOTION.md) — Held-out speech, gaps and the limits of automatic flags.

[Motion audit 02 / 声の引き際](RELEASE.md) — Replay controls, harmonic decay and held-out text.

[Motion audit 03 / 揺れの順番](ORDER.md) — Permutation controls and two-step continuity.

[Motion audit 04 / 声の消え際](BALANCE.md) — Pitch-relative harmonic release and matched controls.

[Motion audit 05 / 息の下に残る声](CARRY.md) — Low-band voicing after coded release, with a frozen-pitch control.

[Motion audit 06 / 声のお化粧と低域](LOW.md) — Reciprocal low-band swaps and a pitch-relative air shelf.

[Motion audit 07 / 語尾の風](WIND.md) — Test low-frequency spill in one unvoiced air channel.

[Motion audit 08 / 語尾の跳ね](BOUNCE.md) — Time centre and level of a heartbeat-like ending.

[Motion audit 09 / 半周波数と低域補正](BASS_FIT.md) — Period doubling screen and a single offline feedback pass.

[Motion audit 10 / アーチとの同期](ARCH.md) — Inter-band timing in two overlapping windows.

[Motion audit 11 / 倍音の隙間](GAP.md) — Pitch-synchronous analysis of harmonic and interharmonic energy.
