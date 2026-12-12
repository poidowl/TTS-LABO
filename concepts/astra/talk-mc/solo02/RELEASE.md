# Motion audit 02 · how voicing ends / 声の引き際

Astra Solo 02, offline experiment. Both switches are off by default. See [Motion 01](MOTION.md) for the reference split, indicators and false alarms.

## Reproduction

In this directory use Rust 1.85.1, Python 3.11+, NumPy and SciPy. Executable and data names below are overwritten. Supply your own 24 kHz mono speech. The original recording, its derived KOE1 and the replay are private inputs.

```sh
opts="--edition=2021 -O --cfg join_air --cfg soft_stop --cfg nasal_body --cfg deess"
rustc $opts main.rs -o edge
rustc $opts --cfg release_tilt main.rs -o fade
rustc $opts --cfg release_motion main.rs -o move
rustc $opts --cfg release_tilt --cfg release_motion main.rs -o both
rustc $opts --cfg release_tilt --cfg release_motion --test main.rs -o tests
./tests
./both 'あした、すきな、けしきを、みにいこう。' sample
python3 ../../analysis.py sample_all_talk.wav input.koe
rustc --edition=2021 -O replay.rs -o replay
./replay input.koe wtw.f32
python3 release_probe.py sample_all_talk.wav --replay wtw.f32
```

For the text experiment alone omit the three encoder/replay commands and the --replay option. replay.rs is a local test harness for trusted KOE1 v1 files. It exports little-endian float samples from the same Rust renderer, before CLI distance and level control.

## What changed

A voiced run must last at least 50 ms with 30 ms unvoiced after it. At most eight 10 ms frames change. The resolver only writes KOE1 bytes 4 through 31 (zero-based). Duration, F0, phase codes and air bytes stay fixed. The renderer still derives minimum phase from the spectrum. Final normalization can change levels outside the edited interval.

* release_tilt attenuates upper harmonics earlier and more deeply. The first 30 ms of a short run are protected from this decay.
* release_motion redistributes harmonic energy between two broad, time-varying spectral shapes. A separate endpoint-seeded generator makes it repeatable. Power is matched before quantization. This is a synthetic perturbation. The speaker's underlying motor trajectory is unknown.

## Controls and failures

The 42.38 s reference was encoded and rendered again. In 121 fixed partial blocks from the five held-out intervals, the recording flagged 5 times and its replay 6. With identical white noise added at −45 and −35 dB relative to each split's 95th percentile 10 ms RMS the pairs were 6/6 and 10/7. The trial controls added noise, not the pre-existing recording background. Neural weights and recording snippets are absent from the TTS.

On the 60 development prompts a uniform final fade reduced partial alerts from 32.77% to 25.49% but increased the share of nearly straight paths. Copying a quieter voiced frame into the gap gave 31.40% and changed voicing. Neither is used. Earlier spectral decay alone also made some paths straighter.

24 additional lines in fresh.txt informed the short-run rule. An 80/50 ms minimum missed 58 of 145 releases at 1.6x. The shorter rule recovered these. At 1x on the 24 lines the partial rates were 32.29% (edge), 21.33% (fade), 28.38% (move), 16.48% (both). On 145 release windows, the fraction with turn below 0.2 was 65.52%, 94.48%, 24.83%, 45.52% respectively. The two controls address different indicators.

## Unseen text after tuning

16 additional prompts in check.txt. Partial masks are fixed from edge for each sentence and speed. Scores average five reference thresholds per block. Counts below are unique blocks. All-active rates use each variant's own active mask.

|Speed|Partial blocks|Edge → both, partial|Edge → both, all active|
|---|---:|---:|---:|
|0.65x|155|31.10 → 24.39%|20.26 → 16.29%|
|1x|137|31.39 → 16.64%|16.68 → 9.91%|
|1.6x|93|26.88 → 17.63%|17.67 → 9.77%|

At each rate 14 lines improved, one tied and one worsened on partial alerts. The aggregate direction survived shifts of 25, 50 and 75 ms and paired white noise at −45 and −35 dB using the clean baseline mask at zero shift. Maximum whole-line RMS difference was below 0.04 dB. The probe checks payload isolation and clipping.

Release-specific metrics use 80 ms before and 20 ms after the boundary, pooled after per-line scaling. Fast means peak periodic proxy loss above 17 dB per hop and straight means turn below 0.2. At 1x over 86 endings fast fell from 81.40% to 24.42%, straight from 80.23% to 48.84%, median rank rose from 1.116 to 1.389. These exploratory cutoffs are diagnostic. A stochastic perturbation can improve this score without improving the sound. No evidence here establishes listener preference, intelligibility, or generalization to another speaker.

## 日本語メモ

同じ発話の往復で警報率は近かった。かな合成では声の終端で倍音の消え方が揃い、急落も多かった。上の倍音から引き、倍音間の配分も少し動かす実験を独立に切り替えられる。未調整の16文でも警報は減ったが、音質の改善は未確認。人声とかな合成は別の発話で、録音環境の違いも残る。次の判定は音量を揃えた盲検で語尾の欠落とザラつきを別々に調べたい。
