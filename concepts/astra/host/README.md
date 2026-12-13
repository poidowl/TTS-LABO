# MC voice experiments / 司会の声を試す

The three Rust modules in this folder are the same source files as the MC resolver passes in [#130](https://github.com/poidowl/Nice_boat_period/pull/130), [#131](https://github.com/poidowl/Nice_boat_period/pull/131) and [#132](https://github.com/poidowl/Nice_boat_period/pull/132). The small runner accepts an existing KOE1 score, a synthesized dry guide and timed events. It needs no weights. The production station supplies the text frontend, renderer and live routing.

司会の発声指示を整える3段の処理を、配信局の外で試せる。既存の KOE1 に合成ガイドと発声時刻を添えて入力する。重みは不要。日本語の読み、波形レンダラ、配信の切り替えは局側が担当する。

| Pass | Station revision | What changes |
|---|---|---|
| [sweet09.rs](sweet09.rs) | [31dd4d4](https://github.com/poidowl/Nice_boat_period/commit/31dd4d4a274f59591b4bf60aa7ff075ae6544e7d) | Measure four pitch periods of the guide and estimate air from the residual between adjacent periods. / ガイドの4周期で響きを測り、隣接周期との差から息を推定する。 |
| [sweet10.rs](sweet10.rs) | [7f8036a](https://github.com/poidowl/Nice_boat_period/commit/7f8036ae661e85523d22432107f184c5679c8977) | Smooth the vowel weights across adjacent gestures, support a soft opening vowel, slightly widen pitch movement and ease the upper noise bands of selected stops. / 母音の間で響きをつなぎ、出だしと抑揚を支え、一部の破裂音の高域を丸める。 |
| [sweet11.rs](sweet11.rs) | [ce542bd](https://github.com/poidowl/Nice_boat_period/commit/ce542bd2e85e7c59d81694680071939282aa0c7d) | Ease the harmonics inside vowels and distinguish continuing phrases from direct address. / 母音の内側で倍音を整え、次の言葉につなぐ声と呼びかけの語尾を分ける。 |

## Run / 試す

Rust 1.85, Python 3.11+, NumPy and SciPy. Run in this folder. Use a new directory for each example. The fixture is an artificial tone for exercising the signal path.

    rustc --edition=2021 --test lab.rs -o lab_test
    ./lab_test
    python3 -m unittest -v
    rustc --edition=2021 -O lab.rs -o lab
    python3 example.py demo
    ./lab demo/base.koe demo/guide.f32 demo/pitch.f64 demo/events.tsv demo/current.koe
    KOE_SWEET11=0 ./lab demo/base.koe demo/guide.f32 demo/pitch.f64 demo/events.tsv demo/previous.koe
    python3 prosody.py demo/previous.koe demo/current.koe demo/events.tsv
    python3 ../astra.py demo/current.koe demo/current.wav

合成した検査用の音で経路を確認する。実際の司会の台詞は含まない。デモ用ディレクトリと出力ファイルは新しい名前を使う。最後の行は LABO の Python 版レンダラを使用し、局の最終波形とは異なる。KOE_SWEET11=0 で10まで、KOE_SWEET10=0 で09まで。KOE_SWEET09=0 または KOE_SWEET05=0 で3段とも停止する。

### Input contract / 入力

1. KOE1 v1 immediately before pass 09. Mono, 24 kHz, 10 ms per row, 30 s maximum. 09の直前の譜面。最後の行は端数可。
2. Headerless little-endian float32 dry guide. One finite sample per sample of the score. 同じ長さの合成ガイド。
3. Headerless little-endian float64 guide F0 in Hz every 5 ms. ガイド側の音高。出力の音高とは別。
4. Ten whitespace-separated fields per event. Use seconds for onset, consonant end and end. Then supply kind (Cv, Long, Pau or another type), consonant (None, K, T, S or another consonant), vowel (a/i/u/e/o or -), devoiced flag, phrase-start flag, raw katakana mora and palatalization flag. Write booleans as true/false. The previous eight-column format omits the last two fields and stops at pass 10. Keep a consistent column count. 開始秒、子音終端秒、終了秒、モーラ種、子音、母音、無声化、句頭、カタカナのモーラ、拗音フラグ。休止は Pau と書き、旧8列では10まで処理する。
5. A new KOE1 output path. 既存ファイルは上書きしない。

## Regression checks / 変更点を検査する

    python3 guard.py before.koe after.koe
    python3 pcm.py before.wav after.wav
    python3 pcm.py before.wav after.wav --local

Use guard.py only when the first 40 bytes of each row must stay fixed. Exit 0 means identical scores. Exit 1 means the changed span in the last 12 lanes matches exactly one neighbouring frame shift with at least three changed rows. The direction indicates how to undo it. Exit 2 means changed context, ambiguity or invalid input. The WAV check accepts aligned, equal-length, 24 kHz mono audio. Use 0.3–30 s for whole clips or 0.6–30 s for the local search. A keep decision concerns timing alone.

各行の先頭40バイトを変えない予定の変更で使う。終了値0は譜面が同一、1は末尾12バイトの変更範囲が隣接行に一意に一致して3行以上が変化、2は前提の変化、判定保留または入力不備。方向は元へ戻す向き。波形比較では2 ms刻みで声の芯と高域の動きを追う。意図的に音高を動かす09→10の比較で、譜面の検査が保留になるのは仕様どおり。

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
