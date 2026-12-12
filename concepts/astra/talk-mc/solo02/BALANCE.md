# Motion audit 04 · Which harmonic fades first? / 声の消え際

**Opt-in experiment.** The question is whether the second harmonic fades faster than the fundamental as voicing ends. No listening result yet. The default build and KOE1 layout stay unchanged.

## Controls

[Two-step continuity](ORDER.md) can give a false impression of reversals. Add independent position errors to a straight ten-dimensional path and adjacent differences share one error with opposite signs. In 5,000 seeded paths with unit slopes and noise SD 10, mean C falls from 2 to 0.516. This is a counterexample, not an estimate of microphone noise.

Measure a second quantity directly on the waveform. At each coded hop centre, project a 20 ms Hann window onto F0 and 2×F0. Take 20 log10 of their amplitude ratio. For eight voiced hops followed by at least five unvoiced hops, ΔH is the last two ratios in dB averaged minus the first two averaged. Positive means H1 gains relative to H2. Formants, pitch errors and overlap with noise can all affect this uncorrected measure.

* One recording, sample_all_talk.wav, 55 endings. Median +15.92 dB, 48 positive. The 10th and 90th percentiles were −1.00 and +26.11 dB.
* On the same 44 endings with another 80 ms voiced beforehand, median ΔH was −0.91 dB in that earlier window and +16.12 dB at the end.
* A synthetic pair of equal-amplitude harmonics following the recorded pitch and common RMS envelope gave +0.69 dB median across 55. The estimator and common fade alone produced little shift in this control.
* The seven exceptions include both a 5.41 dB rise and a 39.66 dB fall in broadband level over the same interval. A single level threshold cannot isolate them. Inspect formant crossings and unreliable F0 near silence before adding conditional rules.

## One changed parameter

Build the combined [release trial](RELEASE.md) with harmonic_release to move its 440–1000 Hz crossover to 1.15–1.80 times the current F0. Keep the attenuation schedule and motion unchanged. Only the voiced envelope bytes can change. A stronger schedule on 24 development lines pushed median aligned C to 1.414, so we kept the original schedule.

For shape metrics, locate the nearest downward crossing within ±30 ms of the encoded boundary. Use 100–1700 Hz filtered RMS over 10 ms every millisecond, 15 dB below the maximum from −65 to −25 ms. Calculate C and the distance between first and last normalized band vectors over the preceding 80 ms. This shifts the time origin separately for each waveform. Reference coverage is 43/55, C 1.226, distance 0.656. ΔH still uses the coded clock.

16 comparison lines in boundary.txt, 89 endings per speed, all aligned. Each cell shows combined trial → pitch-relative trial. Flags use identical partial blocks selected on the combined trial, averaged over five reference folds.

|Speed|Median ΔH (dB)|Median C|Median distance|Flags (%)|
|---|---|---|---|---|
|0.85×|2.90 → 8.99|1.119 → 1.280|0.298 → 0.421|16.05 → 15.51|
|1×|2.51 → 8.54|1.056 → 1.245|0.294 → 0.387|16.81 → 15.83|
|1.15×|2.25 → 8.21|0.979 → 1.158|0.277 → 0.384|16.79 → 15.18|

The trial always produced positive ΔH. At 1× its 10th–90th percentile span was 6.62–10.77 dB. Median step length held at 0.106 compared with 0.243 in the recording. The motion remains too uniform. Text and speaker differ, endings are clustered, and these flags do not measure preference.

## Reproduce

Use the same local mono 24 kHz WAV and KOE1 encoding as in RELEASE.md. Run in this directory with NumPy and SciPy.

```sh
opts='--edition=2021 -O --cfg join_air --cfg soft_stop --cfg nasal_body --cfg deess --cfg release_tilt --cfg release_motion'
rustc $opts main.rs -o both
rustc $opts --cfg harmonic_release main.rs -o trial
rustc $opts --cfg harmonic_release --test main.rs -o test-release && ./test-release
python3 balance_probe.py sample_all_talk.wav input.koe ./both ./trial
```

## 日本語メモ

有声区間の終わりで、基本音に比べて第2倍音が先に弱まる傾向を見つけた。減衰を分ける周波数だけ音程に追従させると、3話速で変化幅の中央値が録音に近づいた。録音では逆に動く例もあり、試作は全例同じ向き。明瞭さや聴き心地は未確認。既定版への採用は保留。
