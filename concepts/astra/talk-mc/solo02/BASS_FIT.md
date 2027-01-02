# Motion audit 09 · Does the low pulse repeat every other cycle?

## Half-frequency check

For the [heartbeat excerpt](BOUNCE.md), a listener asked whether the speaker produced a subharmonic. In the original, low-pass at 1200 Hz, then inspect 30 ms Hann windows every 10 ms. Pick the strongest line between 245 and 439 Hz. Measure its half-frequency level relative to that line and compare time-domain normalized similarity at the corresponding period T and 2T. A pure 400 Hz control and one with a 200 Hz component exercise this screen.

At 19.61–19.66 s the candidate falls from 398 to 306 Hz. The half-frequency reading is 40.5–51.7 dB down. At all nine centres through 19.69 s similarity at T exceeds that at 2T. At 19.70 s it reverses (0.03 vs 0.39), with a weak 255 Hz candidate. There is little evidence here for sustained period doubling. This short, changing sound can defeat a stationary frequency test. A single line is no guarantee of F0. The bass filter also passes some energy above its nominal cutoff. Neither speaker intent nor a physical source can be inferred from this result.

## One feedback pass

Render the combined carry and wind-guard KOE1 once. Compare 70–240 Hz RMS against the original in each 10 ms hop. Apply the clipped dB difference (−12 to +6) to air bytes 40 and 41 only. Preserve zeros, skip quiet hops and protect coded fundamentals up to 300 Hz. A third air channel increased adjacent-band errors in development. No phrase-specific timing enters the fit. The original is needed offline during encoding. The resulting file plays through the same decoder without a recording or extra fields.

In the 120 ms display starting at 19.61 s the strongest centred 10 ms window moved from 65.2 to 79.4 ms (original 87.3). Across the first 90 ms, excess level dropped from 4.08 to 2.30 dB and time centre moved from 61.8 to 64.6 ms (original 73.8). **Counterexample:** share in the last 40 ms went from 76.1% to 72.2% (original 88.3%). No listening result yet.

## Wider check

Use each baseline coded transition with eight preceding voiced and five following unvoiced hops. Score the next 90 ms even if voicing returns. The mean absolute error per hop uses a −95 dBFS floor. Peak timing in this table uses only 10 ms windows fully contained in 90 ms. These are reconstruction errors on the same inputs used for correction. The encoder is tied to the trial render, including its random seed.

|Recording|Windows with reduced 70–240 Hz mean absolute error|Mean absolute error dB|Median absolute time centre error ms|Median absolute peak error ms|250–600 Hz mean absolute error dB|
|---|---:|---:|---:|---:|---:|
|sample_all_talk|55/55|3.392 → 1.810|5.09 → 2.10|4.00 → 2.21|2.745 → 2.801|
|angel_ref|93/109|3.140 → 2.314|4.12 → 2.11|3.00 → 2.00|2.304 → 2.310|

## Reproduce

Use [the four existing replay commands](BOUNCE.md) to create base.koe, both.koe, both.f32 and replay. Use a fresh output path.

```sh
python3 half_probe.py sample_all_talk.wav
python3 bass_fit.py "$wav" both.koe both.f32 fitted.koe
./replay fitted.koe fitted.f32
python3 bass_fit.py "$wav" both.koe both.f32 fitted.koe --audit base.koe fitted.f32
```

## 日本語メモ

原音の「さい」に持続する半周波数の線や一周期おきの強弱を示す明確な証拠は得られなかった。最後の一窓は保留。話者の意図は不明。試しに一度再生し、原音との低域の強さの差を既存の息欄二つに書き戻した。ピーク時刻は近づいたが、語尾の最後に集まる割合は遠ざかった。録音を使うオフライン変換の試作で、テキストからの発声には未導入。
