# Motion audit 10 · Does the arch line up with the voice? / アーチとの同期

A listener described the isolated 70–240 Hz ending as flat when its envelope modulated a fixed 180 Hz sine, similar but slightly less forceful when the original bass level was flattened, and quicker when the flattened tail was reversed. Reversal also changes phase and local onsets. The 70 ms difference between spectral peaks of forward and reversed clips is not a measured inter-band lag.

## Operational hypothesis

Treat 250–2000 Hz as a proxy for the voice core, 3500–8000 Hz as one possible high arch, and 70–240 Hz as a separate low curve. These are mixed bands. We have no independent noise or glottal recording. Measure squared bandpass output per millisecond and normalize to unit energy per window. Compare each band's time centre minus the core time centre. Overlap is the sum of square roots of paired normalized energies, with one for identical distributions. Synchrony here means preserving the recorded relationship, including any delay.

For sample_all_talk at 19.61–19.70 s, low minus core is +58.0 ms in the original, +22.7 ms in baseline replay and +49.6 ms after [bass fitting](BASS_FIT.md). High minus core is +2.82, +3.05 and +7.62 ms respectively. The early baseline was already close on this particular high-band measure. The trial following bass fitting brings it to +3.44 ms. For 19.53–19.70 s the high offsets are +33.22, +40.10, +41.98 and +37.34 ms. The window matters.

## Experiment

Start with the fitted KOE1 and its replay. Choose boundaries on the original unextended code using the same rule as audit 09. Locally approximate what adjusting high air levels would do to the high-band centre. Fit the original high-to-core lag in two windows while penalizing level changes. Use three small regularized least-squares steps, taper boundaries and limit changes to ±5 dB in air bytes 48–50. Keep zero codes unchanged. Only the encoder needs the recording. Verify on an actual second replay with 1 ms energy bins. This also changes local spectral balance and cannot isolate timing as the sole cause.

Median absolute high-to-core lag error in ms, before → after, on the same recordings used to fit the correction:

|Window relative to boundary|sample_all_talk (55)|angel_ref (109)|
|---|---:|---:|
|0 to +90 ms|2.204 → 0.722|3.057 → 2.355|
|−80 to +90 ms|4.654 → 2.584|3.288 → 1.758|
|−30 to +90 ms, outside objective|2.396 → 2.278|3.335 → 2.902|

The 170 ms window improves at 44/55 and 59/109 sites. Median absolute overlap error there changes from 0.058 to 0.046 and 0.048 to 0.038. Overlap error in the third window is nearly unchanged. No clarity preference established.

## Reproduce

Follow [audit 09](BASS_FIT.md) through fitted.f32. Use a new output name. Omit --listen outside sample_all_talk.

```sh
python3 arch_probe.py "$wav" base.koe fitted.koe fitted.f32 arch.koe
./replay arch.koe arch.f32
python3 arch_probe.py "$wav" base.koe fitted.koe fitted.f32 arch.koe --audit arch.f32 --listen sai.wav
```

The RMS-matched excerpts play input, bass fit, then bass fit plus this trial.

## 日本語メモ

声の芯とアーチがどう重なるかを原音に合わせる試作。低域と高域は別々に調べた。「さい」の低域は原音でも遅れて強まる。高域は前回の試作で遅れが増えたため、息の三欄だけ調整した。アーチと帯域の対応は仮説。聴感は未確認。
