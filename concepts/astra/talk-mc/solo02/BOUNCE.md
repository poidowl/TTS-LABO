# Motion audit 08 · A heartbeat at the end / 語尾の跳ね

One listener described the [isolated bass](WIND.md) as a heartbeat. The original seemed to bounce upward, the replay had a more insistent ending, and the guard weakened that presence slightly. Does the timing of low-band energy contribute?

Hold 19.61–19.70 s fixed across renders. Use the same zero-phase 70–240 Hz filter as audit 07. Measure mean square level, time weighted by squared samples relative to the start, and the fraction of energy in the final 40 ms. These quantities describe amplitude timing. They cannot establish a perceived pitch rise. In fact the [carry](CARRY.md) pitch estimates fall from 393 to 316 Hz before tracking stops, above the nominal passband.

|Input or switches|dBFS|Centre ms|Last 40 ms|
|---|---:|---:|---:|
|Original|−66.27|73.85|88.29%|
|Baseline|−50.29|39.85|42.91%|
|Guard|−61.63|51.96|64.82%|
|Carry|−53.89|64.12|95.50%|
|Both|−62.20|61.78|76.06%|

Guard and both differ by only 0.57 dB in this window, yet the centre moves about 10 ms. Carry alone overshoots the final fraction. In paired repeats replacing the renderer seed 144 with each integer from 1 to 8, the centre always moved later from baseline to guard to both. Combined centres ranged from 57.9 to 65.4 ms. The same ordering holds for upper cutoffs of 200 and 280 Hz with seed 144. The measured fractions vary with cutoff. Filter skirts can admit descending energy from above 240 Hz. This is one selected ending and one informal report.

## Reproduce

From this directory, with the private 24 kHz PCM16 mono recording, Python, NumPy, SciPy and Rust:

```sh
wav=sample_all_talk.wav
python3 ../../analysis.py "$wav" base.koe
python3 ../../analysis.py "$wav" guard.koe --wind-guard
python3 ../../analysis.py "$wav" carry.koe --carry
python3 ../../analysis.py "$wav" both.koe --carry --wind-guard
rustc --edition=2021 -O replay.rs -o replay
for t in base guard carry both; do ./replay "$t.koe" "$t.f32"; done
python3 bounce_probe.py "$wav" base.f32 guard.f32 carry.f32 both.f32 --out bounce
```

The two amplified low-band clips each start with original and guard. The third segment of combined.wav uses both encoder switches. In timing.wav the third segment applies an exponential gain ramp to the guard signal to match the original time centre while preserving the guard's 90 ms energy. The ramp tapers into adjacent 10 ms regions. It changes instantaneous levels, giving 98.36% in the final 40 ms. This deliberately exaggerated control uses original timing and is only for listening. Each file uses common gain across segments.

## 日本語メモ

「でゅんでゅふぉぅっ」の最後に低音の強さがいつ集まるかを調べた。低域の息を抑える処理と声の周期を追う処理を併用すると、前回の修正版より重心が約10 ms遅くなった。上に跳ねる印象と対応するかは未確認。比較用に語尾の総エネルギーを保ちながら重心を原音に合わせた音も作った。
