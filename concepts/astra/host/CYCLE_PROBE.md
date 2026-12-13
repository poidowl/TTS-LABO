# How a cycle change disappears / 測る位置で消える強弱

These are diagnostics for KOE1 byte 3. They use generated signals, the existing encoder and optional round trips. The format and renderers stay unchanged.

## One value, several motions / 同じ数値、違う動き

[analysis.py](../analysis.py) samples four pitch cycles at 256 points per cycle. Let A, B, C and D denote their positive RMS levels. With rounding and saturation to one byte, the middle pair gives

    q = 510 × abs(C − B) / (C + B)

The magnitude discards direction. A continuous exponential rise, its reverse and a repeating alternation can give the same q. For a diagnostic, take the logarithms a, b, c, d and use

    q_signed = 510 × tanh((c − b) / 2)
    q_detail = 510 × tanh((a − 3b + 3c − d) / 8)

The second expression removes constant, linear and quadratic terms in **log level** across four cycles. It preserves the signed middle contrast of exact alternation. Other rapid changes can also produce large values.

| 200 Hz control | Encoded q | Signed | Absolute detail |
|---|---:|---:|---:|
| Flat / 一定 | 0 | 0 | 0 |
| Rise / 滑らかに強まる | 18 | +18 | 0 |
| Fall / 滑らかに弱まる | 18 | −18 | 0 |
| Alternating / 一周期ずつ強弱 | 18 | −18 | 18 |

All twelve central rows per condition gave the values shown. In a separate round trip with [astra.py](../astra.py), replace **only** those twelve bytes with absolute detail. Reuse the encoded pitch clock and score the central ten rows. Mean absolute error in signed detail fell from 0.873 to 0.339 for the rise and from 0.780 to 0.225 for the fall. For alternation the edited bytes stayed the same and the error remained 20.948. These are continuous byte-scale differences. No listening test was performed.

位相をそろえて4周期を取り、中央の2周期の音量差を絶対値で表すと、増加・減少・一周期ごとの交替がすべて18になった。4周期で滑らかな増減を差し引くと、交替だけ18が残った。これを中央12行の `m[3]` だけに入れた追試では、滑らかに強弱が変わる2例の余分な揺れが減った。一周期ごとの強弱は依然として再現できなかった。添字はゼロ始まり。

## Same waveform, different origin / 波形をずらすだけで変わる値

Circularly shift a fully periodic, 24 kHz PCM16 signal by 0, ¼, ½, ¾ and 1 period. Its DFT magnitude is unchanged. For each position the central twelve rows all gave the same rounded value. The four-cycle RMS diagnostic also depends on where the RMS windows begin.

| Pitch | Byte 3 for the five offsets | Waveform comparison |
|---|---|---|
| 200 Hz | 18, 5, 0, 5, 18 | 18 at every offset |
| 300 Hz | 0, 5, 18, 5, 0 | 18 at every offset |
| 400 Hz | 18, 5, 0, 5, 18 | 18 at every offset |

At 200 Hz, a 60-sample shift moves the boundary by 2.5 ms. Each RMS interval can then contain equal contributions from adjacent strong and weak cycles. The information remains in the waveforms. This example does not establish a collision of the whole 52-byte row.

同じ信号を循環移動した。200 Hzで60サンプル、わずか2.5 msずらすと18が0になった。強い周期と弱い周期の一部を同じ窓に入れるため、各窓の音量が等しくなる。前後4周期を使っても、各周期を最初に音量一つにまとめるとこの問題は残る。52バイトすべてが同一になるという結果ではない。

## Check the waveform first / 同じ位相のサンプルから調べる

[cycle_shift.py](cycle_shift.py) uses two consecutive groups of four pitch cycles. In each group use the four aligned waveforms, before computing RMS, to form an average S and an alternating difference U.

    S = (A + 3B + 3C + D) / 8
    U = (A − 3B + 3C − D) / 8

For exact alternation, the absolute difference follows the absolute carrier. Averaging the product of the two U waveforms downweights uncorrelated noise. Size is `510 × sqrt(max(0, mean(U1 × U2)) / mean(S²))` with a small floor on carrier power. Look for a possible change of sign at one point in the period. Choose the split with the strongest projection on one group and score it on the other. Repeat with the groups exchanged. This estimate can exceed one in noise.

For the stress tests the size gate is 9, the cosine agreement gate is 0.8, and the final projection gate is 0.95. The latter two checks reject some phase motion and half-frequency tones that pass the size check. We developed these checks on the first set. Each condition in the second sweep uses a different carrier and five other pitches (163, 221, 267, 327, 371 Hz), five origins and twelve rows. Conditions and neighbouring rows share samples.

| Fixed second sweep / 別の音程と波形 | Size ≥9 | Pass all checks / 300 |
|---|---:|---:|
| Alternation, clean / 雑音なし | 300 | 300 |
| With white noise, SNR 40 dB | 300 | 300 |
| SNR 30 dB | 300 | 297 |
| SNR 25 dB | 300 | 1 |
| SNR 20 dB | 298 | 0 |
| Phase motion / 位相変調 | 300 | 0 |
| Half-frequency tone / 半分の周波数の音を加える | 300 | 0 |
| Random per-cycle gain / 無作為な強弱 | 39 | 33 |

**Limit.** The test targets a regular alternating pattern. A smooth modulation at half the pitch rate also passed the 180 first-sweep checks. A pass cannot distinguish the imposed shapes. It misses many examples in noise, and random gains can alternate by chance. It does not measure every kind of shimmer, identify a physiological source or classify preferred voices. An estimated size of 18 describes this test signal only.

8周期を4周期ずつの二組に分け、先に同じ位相の波形どうしを比較する。片方の組で強弱が入れ替わる位置を選び、もう片方で再現するかを調べた。最初の条件を見てから検査法を工夫し、別の音程と倍音構成では閾値を固定した。雑音が増えると見落としが激増し、無作為な変動も一部通過する。規則的な交替の検査に限る。声の良し悪しや人体の動きの判定には使えない。

## Check sensitivity on non-test signals / 実際の波形で検出し直す

As a separate sensitivity check, use a fixed pitch clock and add multiplicative, alternating gains `1 ± q/510` in memory. Evaluate only points with four complete pitched cycles before and after the centre and a row level above −50 dBFS. Keep the mask fixed. The first pool uses the encoder's pitch, the second the station's score. No waveform in either pool was annotated for the presence of period-two motion.

| Material | Rows | Before | q = 18 | q = 39 | q = 72 | Random gains, σ = 39/510 |
|---|---:|---:|---:|---:|---:|---:|
| Seven archived signals | 5,856 | 0 | 890 | 2,312 | 3,408 | 209 |
| 232 synthesized readings | 29,661 | 0 | 5,302 | 18,454 | 23,844 | 1,222 |

Counts are overlapping row decisions. At q = 18 only 15.2% and 17.9% of the injected rows were detected. A zero count before intervention gives little information about the absence of weak motion. None of these counts are speech quality scores.

同じ波形に既知の強弱を加え、音高の時計は固定。元からあった強弱に関する正解ラベルはない。強さ18の人工的な交替を加えた行で検出できたのは15.2％と17.9％だけ。元の判定がゼロでも、弱い動きが存在しないという判定には使えない。音声、票、モデルはこの実験に添付していない。

## Run / 追試

Run in this folder with Python, NumPy and SciPy. Input tones are generated in temporary directories.

    python3 -m unittest -v test_cycle_probe test_cycle_shift
    python3 cycle_probe.py
    python3 cycle_shift.py
    python3 cycle_stress.py
    python3 cycle_hold.py

All four scripts print JSON. The first two compare exact bytes. The last two report counts for generated controls. No model, recording, or station code is needed.
