# Motion audit 06 · Does bass change perceived clarity? / 声のお化粧と低域

A listener could not distinguish the [previous tail edits](CARRY.md) and highlighted the clarity of the original. Two possible cues are broad tonal balance and energy below the fundamental. The trials below separate them. Listening results pending.

## Matched spectral audit

Use the same KOE pitch mask for input and replay. Sum power over overlapping 40 ms Hann windows every 10 ms with four voiced frames and original spectral power above 1e−5 (FFT divided by 480, input full scale 1). The first measure compares bins below 600 Hz with the rest. The second measures 100 Hz through 100 Hz below the minimum coded F0, relative to full-band energy, only when that F0 is at least 250 Hz. These are aggregate ratios. Windows overlap and are not independent observations.

|Recording|Windows, broad / restricted|Measure (dB)|Original|WTW|sub_air|
|---|---:|---|---:|---:|---:|
|sample_all_talk|2329 / 1953|Low / upper|−5.813|−4.663|−4.665|
|same||Below F0 / total|−45.705|−39.927|−43.876|
|angel_ref|2930 / 2264|Low / upper|6.583|6.912|6.908|
|same||Below F0 / total|−35.090|−32.309|−37.084|

On sample_all_talk the raw replay loses 0.48 dB below 600 Hz, 1.59 dB from 600 to 3500 Hz and 2.46 dB from 3500 to 8500 Hz. This makes low frequencies relatively more prominent. A fixed EQ cannot be inferred from these two recordings.

The optional sub_air renderer switch reduces only the air spectrum on pitched hops. Gain goes from 0 dB at F0−40 Hz to −6 dB at F0−140 Hz and lower. The seeded random stream, harmonic synthesis and KOE1 are unchanged. It overshoots the second recording's restricted ratio by about 2 dB. The restricted band may contain real breath, room sound, modulation and analysis leakage. Keep this as a diagnostic.

## Listening controls

In this directory, use the [existing encoder and replay instructions](RELEASE.md) to produce input.koe and wtw.f32 using the default renderer. Supply private local recordings. No audio is committed.

```sh
rustc --edition=2021 -O --cfg sub_air replay.rs -o sub
./sub input.koe sub.f32
python3 low_probe.py sample_all_talk.wav input.koe wtw.f32 sub.f32 --centre 19.61 --out listen-low
```

The excerpt repeats 18.96–20.16 s. Each segment has identical edge fades and matches broadband RMS within 0.01 dB after PCM16 output. RMS does not ensure equal perceived loudness.

* swap.wav plays original, original with WTW bass, WTW, WTW with original bass. A centred 1201-tap Kaiser FIR transfers the low-passed difference after level matching. The reciprocal edits sum to the two inputs before final normalization. The 550–650 Hz transition region contains 0.52% and 0.21% of excerpt energy respectively. Phase differences can still change a hybrid.
* shelf.wav plays WTW, WTW with a −1.2 dB low shelf, then WTW with only sub_air. The last change is small. Its waveform difference before gain matching is about −47 dB relative to WTW in this excerpt.

## 日本語メモ

原音と往復音の低域を相互に交換し、クリアさがどちらについていくかを聴く。別の比較では、低域全体の音量と、基本音より低い息の成分を個別に変える。どちらも聴感は未確認。別録音で補正が過剰になったため既定版は据え置く。
