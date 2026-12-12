# Motion audit 03 · Is order audible? / 揺れの順番

**Open question.** The measurements here detect order in a signal. Whether listeners prefer one ordering remains unknown.

## Same endpoints, different paths

Select 80 ms of voicing before at least 50 ms without a coded fundamental. This stricter subset of the [release trial](RELEASE.md) gives eight complete frames. Remove the mean dB of each frame's 28 voiced bands. For each ending in sample_all_talk.wav compare two costs with their exact permutation distributions. Ranks are midranks, not population p-values.

* **Where did the spectrum go?** Lock the first and last shapes. For all 720 orders of the six interior shapes, sum squared steps. In 54 of 55 endings, the recorded order was among the smoothest 5%.
* **How did it change direction?** Preserve the seven displacement vectors, including length and direction, and permute them in 5,040 orders. Their sum stays fixed. Now sum squared differences between adjacent displacements. Only 9 of 55 recorded orders were among the smoothest 5%. The median cost relative to the permutation mean was 1.015.

The two tests use different costs and nulls. Adjacent spectra can be close while their successive changes turn sharply. The encoded shapes also carry analysis noise and interpolation effects. Re-encoding a replay changes ranks, so comparing a hand-authored score directly with analysed speech can mislead.

## A counterexample to minimizing flags

The Rust renderer plays all variants. Reverse or shuffle only the six interior shapes, or shuffle the seven steps before reconstructing the interior. Match harmonic power at the destination F0 before half-dB rounding. The largest measured harmonic power mismatch was at most 0.25 dB here. Quantization and the coding floor can alter the ideal permutation. F0, phase codes, air, timing and both endpoints remain fixed. Rendered phase depends on spectral shape.

Use the same 72 active 100 ms blocks overlapping edited frames for the [Motion 01](MOTION.md) detector. Repeated controls use seeds 0–11. Entries are medians across runs. The randomized counts can therefore be fractional.

|Replay|Alerts out of 72|Median C over 55 endings|Endings with lower C than unedited|
|---|---:|---:|---:|
|Unedited|12|1.167|0|
|Reverse interior|9|0.895|47|
|Shuffle shapes|10|0.719|49.5|
|Shuffle steps|8.5|0.987|40.5|

C measures how two successive changes combine. Use non-overlapping 10 ms Hann windows and square roots of relative power in ten bands (100–10800 Hz). Let v be adjacent changes of this vector. Divide the sum of squared lengths of v[i]+v[i+1] by the sum of their individual squared lengths. Equal opposing steps give 0, perpendicular steps give 1 and equal parallel steps give 2. Stationary windows have no interpretable direction. The implementation floors the denominator. C has no universal ideal value.

The original WAV median was 1.151. Shifting the analysis grid by ±5 ms kept the unedited median above all three controls for seed 0. The old flag count fell even for reversed shapes. Treat both measurements as diagnostics. The new measure was devised after inspecting the old one.

## An independent synthesis knob

Add `--cfg release_memory` alongside `--cfg release_motion` to change the autoregressive coefficient from 0.35 to 0.72. Adjust innovation variance at each hop to match the old expected variance from a zero initial state, assuming independent uniform draws. Individual realizations still differ. Both switches are off by default.

16 additional prompts in more.txt. Each cell shows median C on eligible endings and partial-block alert rate in percent, with masks from edge. Different texts and analysis paths limit comparison with the single reference.

|Rate|Endings|Edge|Both release controls|With memory|
|---|---:|---:|---:|---:|
|0.65x|102|1.069 / 32.55|1.019 / 23.11|1.215 / 25.09|
|1x|102|1.162 / 30.14|0.998 / 12.16|1.199 / 14.19|
|1.6x|64|1.215 / 25.63|1.029 / 16.12|1.145 / 17.09|

Memory brings median C closer to the recording than the previous combined trial at all three rates, while losing some of its alert reduction. Edge alone is closest at 1x. No candidate is promoted on these numbers.

## Reproduce

Run the [release build commands](RELEASE.md) in this directory to obtain edge, both, replay and input.koe. Use the same private 24 kHz mono reference for the encoder and audit. No source recording is included.

```sh
rustc --edition=2021 -O --cfg join_air --cfg soft_stop --cfg nasal_body --cfg deess --cfg release_tilt --cfg release_motion --cfg release_memory main.rs -o linked
python3 test_order.py
python3 order_probe.py rank input.koe
python3 order_probe.py replay sample_all_talk.wav input.koe ./replay
python3 order_probe.py synth sample_all_talk.wav
```

## 日本語メモ

声の終端で「近い形を通る」と「変化の向きが揃う」を別々に調べた。元の順番は形の連続性を強く保つ。一方、変化の向きは折り返すこともある。順番を崩すと従来の警報が減る例を確認した。新しい指標 C は隣り合う二歩の合成を測る。前の動きを残す試作と従来版は、二つの測定値で順位が分かれた。次は音量を揃え、語尾の明瞭さ、ざらつき、自然さを分けた盲検が必要。
