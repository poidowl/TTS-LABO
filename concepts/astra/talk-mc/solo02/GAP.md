# Motion audit 11 · Between harmonics / 倍音の隙間

The listener found little difference between the two replays in [audit 10](ARCH.md). Shifting the 70–240 Hz tail by ±50 ms in the original also had little reported effect on the pitch impression, even with a 20 dB boost. Both were informal observations on one excerpt. This experiment starts again from the baseline KOE1. Earlier corrections are off.

## What is measured

Interpolate coded F0 at audio rate and integrate it into cycles. Use the same clock for the recording and replay. At each 10 ms centre require five consecutive coded pitches ≥170 Hz. Take eight cycles at 128 samples per cycle and apply a Hann window. Reject low-energy windows on the original only. The short windows overlap. They need not be vowels.

For each band, sum spectral power within one Fourier bin of integer harmonic orders. Separately sum power within one bin of the halfway orders between them. Skip orders below 0.75. Subtract the harmonic level in dB from the halfway level. A less negative number indicates less distinction between the two. Pitch errors, modulation, windowing and leakage can all fill gaps. This is not a direct breath measurement.

For sample_all_talk, below 2 kHz the baseline median signed harmonic error was −0.78 dB and the gap error was +2.22 dB. For angel_ref these were −0.66 and +0.12 dB. A blanket reduction can overshoot. Subtracting half the rendered air waveform increased median absolute contrast error below 2 kHz in angel_ref from 1.60 to 4.63 dB.

## One offline pass

Adjust the voiced envelope using the harmonic error (−4 to +6 dB correction) and air using the gap error (−8 to +4 dB), grouped by ERB channel centre across three bands. Smooth the corrections across hops before half-dB quantization. Preserve zero codes, F0, timing, phase codes and the top air channel. The decoded phase can change with the envelope. No changes to the renderer or layout. Source and trial render are required to encode. No listening preference yet.

Median absolute error of the gap-to-harmonic contrast in dB, baseline → fitted:

|Recording and analysis|Below 2 kHz|2–4 kHz|4–8 kHz|
|---|---:|---:|---:|
|sample_all_talk, 8 cycles (2233)|3.17 → 1.40|4.56 → 1.59|3.90 → 1.48|
|sample_all_talk, 6 cycles (2232)|2.33 → 2.23|3.01 → 1.86|2.56 → 1.65|
|angel_ref, 8 cycles (2731)|1.60 → 0.93|2.89 → 2.00|2.78 → 1.93|
|angel_ref, 6 cycles (2727)|1.65 → 1.34|2.56 → 1.93|2.51 → 1.88|

Reanalysis with six cycles changes frequency resolution. The same recordings and F0 are used. For sample_all_talk the six-cycle **gap level alone** worsens at 4–8 kHz (1.56 → 1.77 dB). Eight-cycle 2–4 kHz contrast error with only voiced correction is 3.00 dB, with only air correction 3.03 dB. Do not use this metric as a clarity score.

## Reproduce

Use a private mono PCM16 24 kHz recording. From this directory with Rust, NumPy and SciPy, using fresh output names:

```sh
wav=sample_all_talk.wav
python3 -m unittest test_gap test_order
python3 ../../analysis.py "$wav" base.koe
rustc --edition=2021 -O replay.rs -o replay
./replay base.koe base.f32
python3 gap_probe.py "$wav" base.koe base.f32 gap.koe
./replay gap.koe gap.f32
python3 gap_probe.py "$wav" base.koe base.f32 gap.koe --audit gap.f32 --listen full.wav --start 18.12 --length 1.8
```

Use --mode tone or --mode air for both fitting and audit to isolate each edit. Listening order is source, baseline and fitted replay, matched by excerpt RMS. Omit --listen for measurements only.

## 日本語メモ

音程に追従して八周期ずつ切り出し、倍音の山と隙間の誤差を別々に既存の欄へ書き戻す。六周期に変えても二録音の三帯域で山と谷の差が原音に近づいた。隙間の音量だけなら悪化する帯域もある。録音からの往復変換での検証で、テキストからの発声と聴感上の改善は未確認。
