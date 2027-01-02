# Motion audit 07 · Low air spill / 「まちください」の風

A listener heard faint wind in the original and stronger or different wind in the round trip of [the bass swap excerpt](LOW.md). This test looks at one candidate in the final 90 ms of active speech, 19.61–19.70 s. Its audibility in the complete voice is an open question.

## What changed

During these nine unvoiced KOE1 hops, air channel 1 (zero-based, centre about 187 Hz) includes energy from FFT bins up through 328 Hz. Repeating the encoder's triangular weighting shows that bins from 234 Hz upwards contribute 88.3–99.9% of its weighted power here. Replay spreads that channel back across frequencies with randomized phase. The [periodic tail](CARRY.md) overlaps the first 50 ms of this interval. Air is a synthesis layer and may include misclassified voice.

The optional encoder switch --wind-guard caps this channel at the mean power of the 141 and 187 Hz bins plus 3 dB on unvoiced hops only. Keep positive codes positive to preserve subsequent decoder random draws. No renderer or format change. Default encoding of sample_all_talk matched the prior KOE1 byte for byte.

Band RMS in dB relative to full-scale amplitude, measured on unnormalized files using a fifth-order Butterworth bandpass applied forward and backward:

|Hz|Input|WTW|Trial|
|---|---:|---:|---:|
|70–240|−66.27|−50.29|−61.63|
|250–600|−35.05|−37.78|−38.22|
|3500–8000|−27.49|−27.72|−27.72|

Returning the baseline renderer's air buffer just before adding harmonics gave −50.32 dB in 70–240 Hz. Replacing the renderer's initial seed 144 with seeds 1 through 8 in paired offline runs reduced this band by 10.4–13.4 dB with the switch. This establishes an encoder contribution but cannot identify the specific percept reported by the listener.

## Wider check

Score every unvoiced 10 ms hop with original RMS above −60 dBFS, including unchanged hops. The nearby band loses a little accuracy. The second recording gains much less. No default change.

|Clip|Scored hops|70–240 Hz median absolute error dB|70–240 Hz signed error p95 dB|250–600 Hz median absolute error dB|
|---|---:|---:|---:|---:|
|sample_all_talk|656|3.34 → 2.70|16.41 → 9.63|2.36 → 2.43|
|angel_ref|1376|2.37 → 2.31|6.25 → 5.68|1.84 → 1.85|

## Reproduce

From this directory, using a local mono 24 kHz PCM16 recording, NumPy, SciPy and Rust. Omit --out on other inputs. Use fresh output paths.

```sh
wav=sample_all_talk.wav
python3 ../../analysis.py "$wav" base.koe
python3 ../../analysis.py "$wav" trial.koe --wind-guard
rustc --edition=2021 -O replay.rs -o replay
for t in base trial; do ./replay "$t.koe" "$t.f32"; done
python3 wind_probe.py "$wav" base trial --out wind
```

Both files play input, baseline replay, trial. speech.wav matches broadband RMS before identical edge fades. bass.wav isolates 70–240 Hz and uses a common gain across all three clips. The isolated signal is amplified for diagnosis and contains voice as well as noise.

## 日本語メモ

語尾の90 msで、低い息を記録する欄に上の周波数の情報が強く入った。無声判定のときだけこの欄に上限を設けた。70〜240 Hzの過剰分は約16 dBから約4.6 dBに減った。聞き手が感じた風と一致するかは未確認。隣の帯域で誤差がわずかに増えたため研究用に留める。
