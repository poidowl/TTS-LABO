# MC voice experiments / 司会の声を試す

The five Sweet modules in this folder use the same source files as the MC resolver passes in [#130](https://github.com/poidowl/Nice_boat_period/pull/130), [#131](https://github.com/poidowl/Nice_boat_period/pull/131), [#132](https://github.com/poidowl/Nice_boat_period/pull/132), [#133](https://github.com/poidowl/Nice_boat_period/pull/133), [#134](https://github.com/poidowl/Nice_boat_period/pull/134), [#135](https://github.com/poidowl/Nice_boat_period/pull/135) and [#136](https://github.com/poidowl/Nice_boat_period/pull/136). The small runner accepts an existing KOE1 score, a synthesized dry guide and timed events. It needs no weights. The production station supplies the text frontend, renderer and live routing.

司会の発声指示を整える5つのモジュールを、配信局の外で試せる。既存の KOE1 に合成ガイドと発声時刻を添えて入力する。重みは不要。日本語の読み、波形レンダラ、配信の切り替えは局側が担当する。

| Pass | Station revision | What changes |
|---|---|---|
| [sweet09.rs](sweet09.rs) | [31dd4d4](https://github.com/poidowl/Nice_boat_period/commit/31dd4d4a274f59591b4bf60aa7ff075ae6544e7d) | Measure four pitch periods of the guide and estimate air from the residual between adjacent periods. / ガイドの4周期で響きを測り、隣接周期との差から息を推定する。 |
| [sweet10.rs](sweet10.rs) | [7f8036a](https://github.com/poidowl/Nice_boat_period/commit/7f8036ae661e85523d22432107f184c5679c8977) | Smooth the vowel weights across adjacent gestures, support a soft opening vowel, slightly widen pitch movement and ease the upper noise bands of selected stops. / 母音の間で響きをつなぎ、出だしと抑揚を支え、一部の破裂音の高域を丸める。 |
| [sweet11.rs](sweet11.rs) | [ce542bd](https://github.com/poidowl/Nice_boat_period/commit/ce542bd2e85e7c59d81694680071939282aa0c7d) | Ease the harmonics inside vowels and distinguish continuing phrases from direct address. / 母音の内側で倍音を整え、次の言葉につなぐ声と呼びかけの語尾を分ける。 |
| [sweet12.rs](sweet12.rs) | [762503f](https://github.com/poidowl/Nice_boat_period/commit/762503fbfc0bc670e9615627b81a783d2502f3a2), [45fd69c](https://github.com/poidowl/Nice_boat_period/commit/45fd69c41fa583057ae26939c7c8a95d54837179) | Shape vowel resonances at the original pitch and support a fading end. / 高さを保ち、母音の響きと弱い語尾を整える。 |
| [sweet13.rs](sweet13.rs) | [1ccf948](https://github.com/poidowl/Nice_boat_period/commit/1ccf9489627727489b8457f5c31802e74b2d5c08), [#136](https://github.com/poidowl/Nice_boat_period/pull/136) | Start after 09, let the voice lift and then brighten the vowel. Adjust vowel air separately in 13.1. / 09 を起点に声が弾んだ後で母音の色を変える。13.1 では母音の息を別に調整する。 |

**[Sweet 14 research switch / 研究スイッチ](CARRY.md)**  
`KOE_SWEET14=1` carries the lower partial motion of Sweet 09 through the Sweet 13 melody in the six-argument lab. Off by default.  
第6引数に台詞を渡すときだけ使う。09 の低い倍音の動きを13の抑揚に引き継ぐ。指定しなければ従来どおり。

## Run / 試す

Rust 1.85, Python 3.11+, NumPy and SciPy. Run in this folder. Use a new directory for each example. The fixture is an artificial tone for exercising the signal path.

    rustc --edition=2021 --test lab.rs -o lab_test
    ./lab_test
    python3 -m unittest -v
    rustc --edition=2021 -O lab.rs -o lab
    python3 example.py demo
    ./lab demo/base.koe demo/guide.f32 demo/pitch.f64 demo/events.tsv demo/current.koe
    KOE_SWEET12=0 ./lab demo/base.koe demo/guide.f32 demo/pitch.f64 demo/events.tsv demo/previous.koe
    python3 resonance.py demo/previous.koe demo/current.koe demo/events.tsv
    python3 ../astra.py demo/current.koe demo/current.wav

[Sweet 13 and 13.1](SMILE.md) use a sixth argument with ten-column events. This example exercises the phrase controls on a synthetic tone. Supply the same utterance as the event file when using speech.

[Sweet 13 と 13.1](SMILE.md) は10列の時刻表と第6引数で使う。下の例は人工音で呼びかけの処理を確認する。実際の発話では時刻表と同じ台詞を指定する。

    KOE_SWEET13=09 ./lab demo/base.koe demo/guide.f32 demo/pitch.f64 demo/events.tsv demo/09.koe 'あね！'
    KOE_SWEET13_AIR=0 ./lab demo/base.koe demo/guide.f32 demo/pitch.f64 demo/events.tsv demo/13.koe 'あね！'
    ./lab demo/base.koe demo/guide.f32 demo/pitch.f64 demo/events.tsv demo/13-1.koe 'あね！'
    python3 ../astra.py demo/13-1.koe demo/13-1.wav

For the original five-argument command, set `KOE_SWEET12_EDGE=0` for Sweet 12 and `KOE_SWEET12=0` for Sweet 11. The example synthesizes a tone. Its final command uses the lab renderer and will sound different from the station.

合成した検査用の音で経路を確認する。実際の司会の台詞は含まない。デモ用ディレクトリと出力ファイルは新しい名前を使う。最後の行は LABO の Python 版レンダラを使用し、局の最終波形とは異なる。KOE_SWEET12_EDGE=0 で12まで、KOE_SWEET12=0 で11まで、KOE_SWEET11=0 で10まで、KOE_SWEET10=0 で09まで。KOE_SWEET09=0 または KOE_SWEET05=0 で4段とも停止する。

### Input contract / 入力

1. KOE1 v1 immediately before pass 09. Mono, 24 kHz, 10 ms per row, 30 s maximum. 09の直前の譜面。最後の行は端数可。
2. Headerless little-endian float32 dry guide. One finite sample per sample of the score. 同じ長さの合成ガイド。
3. Headerless little-endian float64 guide F0 in Hz every 5 ms. ガイド側の音高。出力の音高とは別。
4. Ten whitespace-separated fields per event. Use seconds for onset, consonant end and end. Then supply kind (Cv, Long, Pau or another type), consonant (None, K, T, S or another consonant), vowel (a/i/u/e/o or -), devoiced flag, phrase-start flag, raw katakana mora and palatalization flag. Write booleans as true/false. The previous eight-column format omits the last two fields and stops at pass 10. Keep a consistent column count. 開始秒、子音終端秒、終了秒、モーラ種、子音、母音、無声化、句頭、カタカナのモーラ、拗音フラグ。休止は Pau と書き、旧8列では10まで処理する。
5. A new KOE1 output path. 既存ファイルは上書きしない。
6. Optional original UTF-8 utterance with punctuation. Selects the Sweet 13 branch. Requires ten-column events. 任意の第6引数に台詞を渡すと 13 系に切り替わる。10列の時刻表が必要。

## Regression checks / 変更点を検査する

    python3 guard.py before.koe after.koe
    python3 pcm.py before.wav after.wav
    python3 pcm.py before.wav after.wav --local

Use guard.py only when the first 40 bytes of each row must stay fixed. Exit 0 means identical scores. Exit 1 means the changed span in the last 12 lanes matches exactly one neighbouring frame shift with at least three changed rows. The direction indicates how to undo it. Exit 2 means changed context, ambiguity or invalid input. The WAV check accepts aligned, equal-length, 24 kHz mono audio. Use 0.3–30 s for whole clips or 0.6–30 s for the local search. A keep decision concerns timing alone.

各行の先頭40バイトを変えない予定の変更で使う。終了値0は譜面が同一、1は末尾12バイトの変更範囲が隣接行に一意に一致して3行以上が変化、2は前提の変化、判定保留または入力不備。方向は元へ戻す向き。波形比較では2 ms刻みで声の芯と高域の動きを追う。意図的に音高を動かす09→10の比較で、譜面の検査が保留になるのは仕様どおり。

### Inspect a threshold crossing / 閾値をまたいだ場所を調べる

    python3 peaks.py before.wav after.wav --trace

The optional trace reports both sides of each added or lost flag. It checks the exact same 480 samples at the centre time, the local maximum, and the signed margins above the prominence and level thresholds. A margin must be positive to pass. The original JSON fields and thresholds are unchanged. Compare aligned renders at each stage to find where the change entered.

In an offline vowel ablation, one stop was flagged when its prominence moved from 11.9974 to 12.0028 dB. The original renderer produced identical samples in that 20 ms window. Later gain and output stages changed the final peak by 0.0045 dB. This observation supplies no listening label.

同じ時刻の480サンプル、局所最大の有無、前後との差と音量の閾値からの距離を、新規と消失の両方で表示する。距離が正ならその条件を通る。各段階で時間を合わせて比較すると、どこから差が出たかを追える。従来の出力と閾値はそのまま。

母音補正を切り分けた実験では、ある破裂音の周囲との差が11.9974から12.0028 dBへ動き、警報が増えた。合成直後の20 msは全サンプル一致。音量調整などを通した最終出力の山の変化は0.0045 dB。聴感は未判定。

### Isolate a vowel instruction / 母音の補正を一つずつ外す

After the example above, run

    python3 ablate.py demo demo/pulls
    cmp demo/current.koe demo/pulls/full.koe
    python3 resonance.py demo/pulls/full.koe demo/pulls/no_h6.koe demo/events.tsv

[ablate.py](ablate.py) compiles a temporary copy of the lab. It snapshots the four input files, requires ten event fields and enables the normal passes regardless of inherited pass switches. The printed counts are changed voiced rows relative to `full.koe`. Header, pitch, timing, shimmer, phases, noise and all unvoiced rows must remain identical. The original Rust files stay unchanged.

| File | What runs at pass 11 / 第11段階で残す処理 |
|---|---|
| `full.koe` | All processing / 全処理 |
| `no_h6.koe` | Set only the sixth harmonic **correction** to zero before smoothing. The harmonic remains present. / 平滑化前の第6倍音への補正だけをゼロにする。倍音自体は残る。 |
| `no_tone.koe` | Skip the vowel correction. Keep phrase shaping. / 母音の響きの補正を外して抑揚を残す。 |

Pass 12 runs on each result. Interpolation, energy matching, quantization and later processing can all redistribute changes across the envelope. A single disabled directive does not imply only one output harmonic changed. Use a fresh output directory. The test compares the baseline to an unmodified lab build byte for byte.

10列の発音表を使い、同じ入力で3条件を作る。環境変数による段階の停止は解除する。第12段階は全て通す。出力の数字は基準から変わった有声行の数。変化を許すのは有声行の `m[4]〜m[31]` だけ。隣の帯域にも変化が及ぶため、指示1個の効果と倍音1本の音量差を区別する。新規の出力先を指定する。

### Change the observer / 同じ音を別の採点方法で調べる

    python3 -m unittest -v test_vowel_axes
    python3 vowel_axes.py paired.tsv
    python3 vowel_axes.py separate.tsv --reference paired.tsv

[vowel_axes.py](vowel_axes.py) takes a headerless TSV of paired measurements. Each row has a group ID shared by every occurrence of the same text, a vowel label (`a i u e o`), five levels for the baseline and five for the variant. Use H2 through H6 in dB relative to H1, in that order, measured at the same vowel. Both conditions use identical target labels. Supply these levels separately from the 28 envelope knots and the output of `resonance.py`.

Each condition has its own five nearest-centre classes. Without a reference, hold out the entire text group when fitting the centres. With a reference, reject overlapping groups. The result covers all 31 nonempty subsets of the five features, reports ties, and counts errors both overall and on true /a/ or /o/. Ties break in the order above.

In one offline pass-11 comparison, there were 2,393 vowels in 232 utterances (231 distinct texts). For each steady vowel, four-period windows in the central half supplied relative harmonic levels. These results use the same phase interpolation in both conditions. The table counts classification errors on the 1,355 /a/ and /o/ targets. The classifier can choose any of the five vowels.

| Features / 採点に使う倍音 | Full | No H6 instruction | No vowel pulls |
|---|---:|---:|---:|
| H2–H6 | 117 | 95 | 78 |
| H2–H5 | 116 | 124 | 135 |

With the H6 instruction disabled, 15 of 16 subsets including H6 gave fewer errors. Ten of 15 excluding H6 gave more. These are overlapping measurements of the same audio. Neither direction establishes a change in human perception.

ヘッダなしのタブ区切りで、同文に同じID、母音1文字、変更前の5値、変更後の5値を書く。値は第1倍音に対する第2〜第6倍音の相対レベル。実際の音声から同じ位置で測る。同じ文章はまとめて中心の計算から外す。別の基準群を指定する場合は同文の混入を拒否する。

表は五母音から選ぶ検査で、元の指定が「ア」か「オ」だった1,355例の誤り数。第6倍音への指示を外すと、第6を含む採点で16通り中15通りが改善し、含まない採点で15通り中10通りが悪化した。採点の軸だけで判定が逆転する。人が聞き間違えた回数には換算できない。

### Does this field reach the waveform? / 書いた値は音まで届くか

    python3 lanes.py demo/pulls/full.koe
    python3 -m unittest -v test_lanes

[lanes.py](lanes.py) counts distinct bytes in the original score. It resets just one column, compares 0 with 255 and also checks each endpoint against the original. It uses the adjacent [Python renderer](../astra.py). To check another implementation, call `lanes.probe(path, render)` with a deterministic function returning the sample rate and the full mono array for a KOE1 path. Each renderer is compared with itself. The script checks repeated renders, input duration and sample format.

The component counts use nonzero noise codes for byte 2 and nonzero pitch for byte 3. These masks describe the input only. Overlap, interpolation and output quantization can affect the result. Zero changed samples in one test cannot prove a field is ignored. Try both mixed and isolated sources in [test_lanes.py](test_lanes.py).

元の譜面の値の種類、1列だけを基準値に戻したときの変化、0と255に振ったときの変化を分けて数える。2は雑音の符号、3は音高の符号がゼロ以外の行も数える。前後の行との重なりや丸めがあるため、差が出ない原因は1回の試験だけでは決まらない。同じレンダラの中で比べ、出力の再現性や長さが変わったら検査を止める。

#### Offline observations / 手元で調べた結果

In the MC path at `762503f`, byte 2 was 128 on all 66,740 rows of 232 utterances. On a 24-utterance subset, switching between 0 and 255 changed the audio in all 24 for both Rust and Python. Byte 3 was written by the resolver. Resetting just that column to 18 changed 0/24 Rust renders and 24/24 Python renders at `f53cc18`. Source inspection confirmed that the Rust path used a fixed modulation width. These results concern those versions. The synthetic fixture exercises the Python path only.

配信側の232発話では前半比 `m[2]` が全66,740行で128。24発話で0と255を比べると両実装とも24件で変化した。揺らぎ `m[3]` だけを18に戻すと配信側で0件、研究側で24件が変化。配信側のコードで揺らぎの幅が固定なのも確認した。聴感や可愛さの判定は含まない。上の合成例はPython版で動かせる。

### Two time orders in one row / 同じ行の中で順番を入れ替える

    python3 band_order.py --pairs 1
    python3 band_order.py

[band_order.py](band_order.py) makes 32 pairs of unvoiced 10 ms signals. Time reversal swaps the low and high packets while keeping the absolute value of every sample unchanged. Each pair encodes identically in KOE1 and in H24A. E24A stores two time-varying ceilings and distinguishes all 32 pairs. No recordings are needed.

For each target, measure how much of each band's energy falls in the first 5 ms. Report the larger of the two absolute errors in percentage points. The original readers get to try **all 256** timing values and keep the best single setting for both bands. Every other byte stays fixed.

| Decoder and timing / 読み方と前半比 | Both errors ≤20 pp / 両帯域とも許容内 | Median worst error / 誤差の中央値 |
|---|---:|---:|
| KOE1, best shared byte | 0/64 | 49.50 |
| H24A, best shared byte | 0/64 | 49.35 |
| E24A, source ceilings | 64/64 | 5.48 |
| E24A, same ceilings in reverse order | 0/64 | 97.28 |
| Experimental 4+4 bits, best equal pair of nibbles | 0/64 | 51.94 |
| Experimental 4+4 bits, independent fractions | 64/64 | 1.14 |
| Experimental 4+4 bits, opposite order | 0/64 | 98.72 |

The last three conditions reuse byte 2 in memory with a different meaning. The experimental reader renders neutral timing, splits the noise at 2.2 kHz and redistributes each band's energy between the halves. It conserves the two energies before recombining. The experiment writes no alternate file format. It tests one-row unvoiced timing only. Old readers cannot interpret the new byte, and a 5 ms gain step can create its own discontinuity.

10 msの人工音を32組作り、全サンプルの絶対値を保って低域と高域の出る順番を逆にする。初代では各組の譜面が一致した。各帯域の前半5 msのエネルギー比を測り、誤差の大きい方を採点した。初代の前半比を256通り試しても両方を20ポイント以内にできたのは0件。

実験用に同じ1バイトを低域4ビット、高域4ビットに振り分けると、52バイトのまま64件で許容内になった。同じ読み方で両帯域の指定を共通にすると0件。無声の1行での実験であり、既存の読み手との互換性や連続音の品質は保証しない。別解釈のファイルは出力しない。

See [Timing on continuous signals](AIR_WINDOW.md) for the branches of this test that kept the original timing byte. The follow-up counts new and removed flags separately. 連続音の追試は [前半比を残す実験](AIR_WINDOW.md) へ。元の前半比を保ち、警報の増減を同じ時刻で照合した。

### Read timing from neighbouring rows / 前後の行から配分を読む

    rustc --edition=2021 --test air_window.rs -o air_test
    ./air_test

[air_window.rs](air_window.rs) applies this experiment to the noise stem before mixing. It uses the Rust standard library and keeps a single pending row so the filter always sees the original left margin. It adds no pass to the default renderer. Work with aligned, untrimmed, mono 24 kHz float samples and one 52-byte row per 240 samples.

* `Aim::Neighbours` reads the two adjacent noise envelopes. Sum linear power separately for knots 0–6 and 7–11. A log-linear ramp between row centres 20 ms apart predicts a front share of `1 / (1 + (right / left)^0.25)` for two halves centred 5 ms apart. This path takes an ordinary score, with no extra field.
* `Aim::Marked` uses the two fractions from `mark` on a separate copy of the rows. Byte 4 must be unused on full unvoiced rows. Never save this experimental interpretation or guess its presence from a nonzero byte. `Reversed` and `Even` are negative controls.
* `redistribute` skips partial rows, the first and last two rows of every unvoiced run, and rows with either noise band at or below −60 dBFS. Half strength moves the target energy shares halfway. Band budgets apply before recombination. Check the final mix separately.

前後の行の雑音12点を低い7点と高い5点に分け、各群のパワーを足す。前後20 msの傾きを使い、5 ms離れた前半と後半の配分を予測する。この経路は既存の譜面だけで動く。比較用の `mark` は仮音声から配分を採り、無声部の空き欄に記録する。どの方式も実験用。低域と高域を足し直した後や音量調整後の山は別に確認する。聞こえ方を判定する機能は含まない。

See [predicting front/back energy from a text score](TEXT_TIMING.md) for the protected `Aim::Interior` option, repeated-seed controls and the cost of moving a shared timing byte. [日本語の測定結果](TEXT_TIMING.md)には立ち上がりを守る条件、乱数を変えた対照、従来の前半比だけを変えた場合を記録した。

### Shift the cycle boundary / 同じ音の測定位置を変える

[Cycle probe](CYCLE_PROBE.md) checks the two-cycle quantity in byte 3. Shifting a periodic 200 Hz control by 60 samples changes 18 to 0. The diagnostic includes negative controls and sensitivity limits. [日本語の検査結果](CYCLE_PROBE.md)では音量の傾き、一周期ごとの強弱、位相変化、雑音を切り分ける。試験用の波形はその場で生成する。

### Split calibration from playback / 仮鳴らしと本発声を分ける

[Four-way comparison](STAGE_FLOW.md) checks whether a renderer edit changes the score through an earlier calibration pass. The Rust control keeps the writer's default depth bit-exact. [使い方](STAGE_FLOW.md)には、譜面の変化と音量処理による波及を分けて測る手順と、仮鳴らしの標準値を保つ比較用コードを収録。

[Event check](EVENT_DELTA.md) counts changed samples inside each timed sound, with explicit leading cuts and incomplete coverage. [区間の確認](EVENT_DELTA.md)で、変更が届いた音と届かなかった音を試聴前に確かめる。

[Paired random draws](DRAWS.md) keep silent-row edits from shifting the generator for other sounds. [乱数の対照実験](DRAWS.md)で、語尾の無音行の変更が冒頭の揺らぎに波及する経路を確認できる。

### Circular interpolation / 位相の補間

    rustc --edition=2021 --test phase_arc.rs -o phase_test
    ./phase_test

[phase_arc.rs](phase_arc.rs) isolates the resolver operation that interpolates an 8-bit phase over four steps. One turn spans 256 codes. Going from 250 to 4, the direct numerical midpoint is 127. The short arc passes through 255. Keep the fractional value until blending, then wrap. The tests cover all 65,536 ordered endpoint pairs, all five positions and a change of angular origin. A half-turn tie uses the negative arc.

In a separate offline check, 15 intermediate phase values across five wrap intervals had a mean absolute angular error of 118.78° with linear interpolation and 2.02° with the short arc. The remaining 801 values were unchanged. The reference was the synthetic vowel before subsampling. This is a check of reconstruction, with no listening result attached.

1周256の位相を4分割する。250から4へ進む途中で、番号を直線補間すると127を通る。短い弧をたどると255を通る。全65,536組の両端と各5地点について、角度の原点をずらしても結果が同じか確認する。ちょうど半周は負の向き。音量と揺らぎにはこの計算を使わない。

手元で元の合成母音と比較したところ、0をまたぐ5区間の中間15点の平均絶対誤差は118.78度から2.02度に縮まり、残り801点は変わらなかった。元の動きを復元できたかどうかの検査。既存の配信コードと4段の処理は変更しない。

## Sweet 12.1 / 破裂音と母音のつなぎ目

Making the high part of a vowel quieter can expose a burst that did not get louder. All 13 new flags in the original 200 lines occurred 9–17 ms before the scored vowel onset after /t/ or /k/. Wait 20 ms before applying the change to the top nine ERB knots, starting at 3,557 Hz. Keep the lower 19 knots intact. The delay applies to the colour change only. If predicted harmonic power would shift by more than 0.2 dB before quantization, retain the original Sweet 12 shaping. Set `KOE_SWEET12_EDGE=0` to return to Sweet 12 or `KOE_SWEET12=0` to return to Sweet 11.

母音の高域を丸めると、直前の破裂音が大きくなっていなくても相対的に目立つ。元の200文で追加された13件はすべて、/t/ または /k/ に続く母音開始の9〜17 ms前にあった。そこで上の9点だけ、響きの変更を20 ms遅らせる。量子化前の倍音パワーの差が0.2 dBを超える場合は12の処理を保つ。発音時刻や下の19点は動かさない。`KOE_SWEET12_EDGE=0` で12、`KOE_SWEET12=0` で11に戻る。

    python3 peaks.py earlier.wav later.wav

[peaks.py](peaks.py) expects equal-length, time-aligned 24 kHz mono PCM16 files. Restore any known leading trim before comparison. It uses a 20 ms Hann window every 5 ms and the treble peak rule in the Sweet 12 results below. Flags within ±10 ms match. For each new flag it reports the peak change against the earlier local maximum, and the change in the louder of the two flanks. A lower flank can increase prominence even if the peak stays put. The test suite includes both a new burst and a fixed peak with quieter flanks.

[peaks.py](peaks.py) は24 kHzモノラルの16ビットPCMを比較する。冒頭を削った場合は既知の長さだけ戻して波形の時刻と長さをそろえる。20 msのハン窓を5 msごとに動かし、下記の12の基準で山を探す。前後10 msに対応する山がない場合に、山の高さの変化と両脇の高い側の変化を別々に出す。新しい音を足した対照と、山の高さを保って両脇だけを下げた対照の両方を検査する。

| Material | Peaks 11 → 12 → 12.1 | Added vs 11, 12 → 12.1 | ReazonSpeech 12 → 12.1 | Whisper 12 → 12.1 |
|---|---:|---:|---:|---:|
| Original 200 lines / 既存200文 | 85 → 97 → 83 | 13 → 0 | 1,007 → 996 / 2,547 | 257 → 271 / 2,208 |
| 32 more lines with stops / 破裂音を含む追加32文 | 17 → 20 → 17 | 3 → 0 | 145 → 138 / 401 | 29 → 28 / 401 |

Across both sets, 2,528 of 66,740 rows changed. Only voiced high magnitudes changed, with no change in PCM duration. The largest observed change in predicted frame power after quantization was 0.085 dB. The 176 lines outside vowel calibration had 17 nearest-centre errors in 1,873 nuclei. The 32 additional lines helped select the variant and are part of development. No listening verdict follows from a peak count or a recognizer score.

両組で66,740行のうち2,528行が変化。変更は有声部の高域に限られ、合成後の音声の長さも同一。量子化後のフレームごとの推定パワー差は最大約0.085 dB。母音の中心の推定に使わなかった176文では1,873個中17個を取り違えた。追加32文も案の選択に使った。警報の減少と、実際に気になる異音が減るかどうかは別の判断になる。

For an offline test we restored known leading trim, padded each line to the next 800-sample boundary plus 3,200 samples of silence, and encoded the audio at the station settings (AAC 128 kb/s, 48 kHz stereo). We decoded it to 24 kHz mono and removed the measured 512-sample delay. Across 200 lines the peak counts became 86 → 95 → 81, with 11 → 0 new flags relative to 11. In the 32-line set, starting the encoder at three different offsets gave zero new flags in 12.1 relative to 11. This checks one local codec pass. It cannot confirm the live stream or any further platform encoding.

手元で既知の冒頭の切り詰めを戻し、各文を800サンプル単位にそろえて3,200サンプルの無音を足した。配信設定のAAC 128 kb/s・48 kHzステレオを通し、24 kHzモノラルに戻して実測の512サンプルの遅れを除いた。200文の警報は86→95→81件、11に対する新規は11→0件。追加32文では開始位置を3通り変えても12.1の新規はゼロ。配信サービスでの再変換や実機の出音は未確認。

Recognition is sensitive to silence. Adding 0, 5, 20 and 50 ms to the same 200 utterances before individual recognition gave 1,007 / 1,008 / 1,021 / 1,006 edits with 12 and 996 / 1,011 / 1,053 / 1,019 with 12.1. These results do not establish an intelligibility gain.

同じ200文でも、先頭に足す無音を0、5、20、50 msと変えると、1文ずつの認識で新旧の成績は逆転する。警報が減っても滑舌が改善したとは言えない。

## Sweet 12 / 母音の響き

[Sweet 12](sweet12.rs) keeps the pitch, timing, phase and air instructions. It rounds the upper part of /a/ and /o/, separates them around 1.6–1.7 kHz, and brings out /i/ near 3.1 kHz and /e/ near 2.6 kHz. After shaping the envelope we restore harmonic power before quantization. A separate lift of at most 5.5 dB supports a voiced ending when its last vowel trails the strongest vowel in the phrase by more than 12 dB. The lift fades at the end and skips very quiet endings.

音程を固定し、「あ・お」は上の角を丸めつつ、1.6〜1.7 kHzの違いを残す。「い」は3.1 kHz付近、「え」は2.6 kHz付近を前に出し、量子化の前に倍音の合計パワーを戻す。末尾が句中で最も強い母音から12 dBを超えて落ち込んだときは、別に有声部を最大5.5 dB支える。ほぼ無音の語尾は対象外。

[resonance.py](resonance.py) accepts aligned before / after / event triples. It rejects changes outside the 28 voiced magnitude bytes. For each vowel it uses voiced centres more than 19 ms after release and more than 18 ms before the end. At least two centres must remain. It samples the ERB envelope on a common 320 Hz grid up to 4.8 kHz, removes each frame's level, then takes a median across frames. Contrast is the RMS difference in dB between two median vowel profiles. Each pair of reported numbers is ordered before, after.

    python3 resonance.py before.koe after.koe events.tsv
    python3 resonance.py check0.koe check1.koe check.tsv --calibration fit0.koe fit1.koe fit.tsv

Add more triples on either side of the flag as needed. For the optional nearest-centre check supply a separate calibration set covering all five vowels. The program estimates one centre per vowel and version. It tests how consistently the score encodes the intended vowel. It does not measure human preference, speaker identity or intelligibility.

[resonance.py](resonance.py) に変更前と変更後の譜面、共通のイベント表を3点組で渡す。母音の入口19 msと出口18 msを除き、有声の中心点が2つ以上ある母音を使う。320 Hz刻みで4.8 kHzまでの包絡を読み、各フレームの音量をそろえた後に中央値を取る。母音間の差は15点での二乗平均平方根。出力の2つの値は変更前、変更後の順。別の5母音入りの資料を `--calibration` に渡すと、各版の中心を別々に求め、目的の母音をどれだけ判別できるかを調べる。好みや話者の同一性、文章の聞き取りは別に判定する。

### Station results / 配信局での試験

| 11 → 12 | Lines | Vowels | Nearest-centre errors | Kana | ReazonSpeech | Whisper |
|---|---:|---:|---:|---:|---:|---:|
| Calibration / 開発 | 24 | 199 | — | 244 | 104 → 95 | 41 → 44 |
| Comparison / 比較 | 40 | 452 | 10 → 6 | 540 | 170 → 182 | 57 → 58 |
| Greetings / 挨拶 | 32 | 313 | 6 → 0 | 384 | 106 → 100 | 35 → 40 |
| Presenter / 司会 | 48 | 478 | 12 → 5 | 586 | 207 → 220 | 55 → 61 |
| Difficult / 難文 | 24 | 253 | 10 → 5 | 339 | 207 → 211 | — |
| Extra / 追加 | 32 | 377 | 5 → 2 | 454 | 194 → 199 | 48 → 54 |

The 200 lines are development material. Some were reused during tuning. Counts describe this run. The isolated example above checks the code path only. Across the 176 lines outside centre calibration, errors fell from 43 to 18 in 1,873 vowel nuclei. Whole sentence kana edits increased from 988 to 1,007 in 2,547 kana with one recognizer and from 236 to 257 in 2,208 with the second, grouped four lines at a time. Both recognizers run offline, outside synthesis. Across 57,764 frames the protected fields matched exactly. All 24 calibration lines had identical station and lab KOE1 payloads under each of five settings, including legacy events and rollback.

200文は調整にも使った手元の開発資料。上のサンプルは処理経路を確認するためのもの。母音の中心を決めた24文を除く1,873個で、取り違えは43→18個。一方、実際の合成波形のかな編集距離は1文ずつの認識で988→1,007 / 2,547、4文ずつの別の認識器で236→257 / 2,208と増加した。どちらも合成には使わない。57,764フレームの保護対象が一致し、旧形式と切り戻しを含む5条件で各24文の譜面が配信局と一致した。

After the station gain stage, the last vowel trailed the strongest vowel by over 10 dB in 36 → 16 of 457 phrases. Local high-band peaks rose from 85 to 97. We counted 3.5–8 kHz maxima more than 12 dB above both flanks at ±25 ms and within 30 dB of the 90th percentile broadband level. For 13 new flags with no earlier flag within 10 ms, the largest peak increase against the earlier local maximum was 0.06 dB. Lower flanks can expose an existing peak. These are flags for investigation.

音量補正後、末尾の母音が句内で最も強い母音より10 dBを超えて弱い句は457句中36→16。3.5〜8 kHzの山が前後25 msより12 dBを超えて高く、全帯域の90パーセンタイルから30 dB以内にある箇所は85→97。前版の前後10 msに警報がなかった13箇所で、近傍の山の高さの増加は最大0.06 dB。周囲の低下でも警報が増える。聞こえるかどうかは未確定。

## Sweet 11 / 会話の中の母音と語尾

Compare two aligned scores with [prosody.py](prosody.py). Add one group of three paths per utterance. The program rejects changes to voicing, unvoiced rows, attack, shimmer, phase or air. It uses the same event times for each pair. For clauses with at least 12 voiced frames it interpolates pitch to 41 equally spaced positions and subtracts the mean in semitones. The squared energy of the mean contour divided by mean contour energy gives `common_share`. A single clause or a flat batch has no useful estimate. `falling_tails` counts clauses dropping more than 0.8 semitones over the final fifth.

[prosody.py](prosody.py) に変更前の譜面、変更後の譜面、共通のイベント一覧を1文ずつ3点組で渡す。12フレーム以上の有声部分がある句を41点にそろえ、半音単位で句ごとの平均を引く。平均の線で説明できる動きの割合と、末尾の5分の1で0.8半音を超えて下がった句数を出す。単独の句や平坦な譜面では割合を出さない。

| 10 → 11 | Lines | Kana | ReazonSpeech | Whisper | Falling tails |
|---|---:|---:|---:|---:|---:|
| Development / 開発 | 24 | 244 | 100 → 104 | 48 → 41 | 33 → 15 / 50 |
| Comparison / 比較 | 40 | 540 | 158 → 170 | 60 → 57 | 91 → 28 / 104 |
| Greetings / 挨拶 | 32 | 384 | 114 → 106 | 38 → 35 | 40 → 19 / 62 |
| Fresh presenter lines / 追加の司会台詞 | 48 | 586 | 223 → 207 | 48 → 55 | 68 → 25 / 105 |
| Difficult / 難文 | 24 | 339 | 203 → 207 | — | 64 → 42 / 72 |

Across 393 clauses the common share went from 69.2% to 40.4% and median pitch span from 5.60 to 3.68 semitones. Narrowing the pitch span is a possible tradeoff. In the additional 48 lines the median absolute gap to the synthetic /a/ target over harmonics 2–6 fell from 6.57 to 2.01 dB, measured relative to the fundamental on prominent interior /a/ frames. The target informed the algorithm, so this is a fit check. Preference is still open.

393句で共通の山形の割合は69.2%から40.4%に下がった。音程の幅の中央値も5.60半音から3.68半音に縮んだ。追加48文の「あ」の中心で、基音に対する第2〜第6倍音の強さと合成した持続母音の目標値との絶対差は中央値6.57→2.01 dB。設計に使った目標への近さであり、かわいさの判定は未決。

The table counts kana edits on the station's Rust PCM output. Recognizer scores can shift when the audio is unchanged except for leading silence. With 0, 5, 20 and 50 ms added before the 40 comparison lines, ReazonSpeech gave 158, 187, 185, 171 before and 170, 189, 178, 167 after. Use paired controls. The lab reproduced the 24 development scores byte for byte at passes 09, 10 and 11, including the legacy event input for 10.

表は配信コードが合成した音のかな編集距離。比較40文で先頭の無音だけを0、5、20、50 ms増やすと、同じ認識器でも変更前は158、187、185、171、変更後は170、189、178、167と動いた。開発24文では09、10、旧8列の10、11の4条件で配信版の譜面と全バイト一致した。

## Sweet 09–10 / 測定

2026-12-13. The isolated passes matched the full Rust resolver's KOE1 payloads byte for byte on 24 utterances for each of 09 and 10. Both used the same intermediate inputs. Only the artificial example is included.

| 09 → 10 | Kana | Recognizer A | Recognizer B |
|---|---:|---:|---:|
| Development · 24 | 244 | 107 → 100 | 49 → 48 |
| Comparison · 40 | 540 | 177 → 158 | 58 → 60 |
| Difficult · 24 | 339 | 214 → 203 | — |
| Fresh greetings · 32 | 384 | 120 → 114 | 49 → 38 |

Counts are kana edit distances. A used ReazonSpeech k2-v2 int8 on individual lines. B used Whisper small int8 on groups of four. The first two sets informed development. The two metrics are not independent listener votes. No claim about preference or perceptual equivalence follows.

別途、20文の各200 ms区間で息の12列を10 ms早めたり遅らせたりした。変更した範囲と方向を譜面で40/40、波形で中心位置と方向を13/40特定。波形は最終音量調整前を比較し、13件は保留、14件は無警報。波形全体の遅延とゲイン変更20件は無警報、ローパス20件は保留。過去に異音を指摘された6組は全体の時間差では検出できなかった。人工的なずれの検出を、聞こえる異音の検出率と混同しない。

In a separate timing control, shifting 12 air lanes by ±10 ms over a 200 ms interval in 20 sentences gave 40 trials. The score check identified the direction and changed span in 40. The local PCM check found a centre in the interval and the correct direction in 13, abstained in 13 and missed 14. Use the signal before final level processing. A global delay and gain change gave no flags on 20 controls. Low-pass filtering led to 20 abstentions. Whole-clip lag missed six previously flagged listening pairs. Detecting a programmed shift does not establish its audibility.
