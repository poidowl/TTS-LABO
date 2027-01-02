# Motion audit 01 / 声の動きの検証

Can an acoustic outlier score find transitions worth listening to? This offline experiment uses a single 42 s speech recording. Supply your own 24 kHz mono reference. The recording and its features are not bundled. No changes to synthesis.

## Reproduce

Run from solo02 with Python 3.11+, NumPy, SciPy and rustc 1.85.1. Use an empty output directory for the executables. The CSV is replaced on rerun.

```sh
mkdir -p bin
rustc --edition=2021 -O main.rs -o bin/base
opts="--cfg join_air --cfg soft_stop --cfg nasal_body"
rustc --edition=2021 -O $opts main.rs -o bin/body
rustc --edition=2021 -O $opts --cfg deess main.rs -o bin/edge
rustc --edition=2021 -O $opts --cfg deess --cfg round_i main.rs -o bin/trial
python3 test_motion.py
python3 motion.py sample_all_talk.wav bin/base bin/body bin/edge bin/trial
python3 phase.py sample_all_talk.wav bin/edge
```

## Measurement

Five contiguous folds rotate through three fit blocks, one calibration block and one test block. Compute features separately for each split and each generated sentence. Discard incomplete 100 ms tails. Each block contains nine 20 ms Hann windows, 10 ms apart. Keep blocks with at least one window above 0.003 times the 95th percentile of 90 Hz–10.8 kHz power. Full means all nine clear this level. Partial includes quiet consonants, pauses and transitions. This label is metadata only.

* Rise and fall are the largest signed 10 ms changes in a periodic-energy proxy below 2.1 kHz, in dB with a relative floor. Overlap measures the geometric mean of this proxy and energy above 4.1 kHz. These are approximate cues. Harmonics and aspiration are not isolated.
* Differentiate 12 band powers after 0.3 compression. Compute effective rank as squared trace divided by squared Frobenius norm of the uncentred velocity Gram matrix. Compare the first and second halves. Turn averages one minus cosine between consecutive changes, weighted by the smaller speed. Bend measures peak second-difference magnitude. Tiny movements can still yield high rank.
* Divide each deviation from the fit median by its corresponding 10th or 90th percentile distance. Take the maximum across seven features. Flag scores strictly above the calibration 95th percentile. A CSV ratio over 1 indicates a flag. The axis is the strongest deviation. Code uses zero-based line numbers, with the two extra prompts at 60 and 61. Human timestamps are absolute, synthetic timestamps relative to each line.

## Results on sample_all_talk.wav

|Source|Flags / scored blocks|Rate|
|---|---:|---:|
|Held-out speech|28 / 337|8.31%|
|Same blocks, centre 20 ms zeroed|229 / 337|67.95%|
|Base|906 / 5355|16.92%|
|Body|903 / 5355|16.86%|
|Edge|908 / 5345|16.99%|
|Trial|916 / 5350|17.12%|

The stress test reuses the original active mask. Each synthetic line is scored five times with different reference thresholds. These are repeated evaluations. Human flags vary from 0 to 19.7% by fold. The source was used in earlier research. A held-out time interval cannot establish generalization across speakers.

|Source|Full|Partial|
|---|---:|---:|
|Human|23 / 216 (10.65%)|5 / 121 (4.13%)|
|Edge|178 / 3110 (5.72%)|730 / 2235 (32.66%)|

456 of 730 partial Edge flags were driven by turn, 429 of those below 0.2. This suggests overly straight trajectories or nearly static windows. It could also reflect the noise floor, phrase timing or different phonetic content. The largest remaining group was fast periodic-energy loss (244). On the original 60 lines only, shifting the Edge grid by 0, 25, 50 and 75 ms gave 32.77, 42.57, 32.50 and 37.82% partial flags versus 5.65, 4.97, 4.24 and 5.44% full. The grouping was exploratory. The human calibration grid stayed fixed.

人声は録音内の別区間で検証。Solo は小さい音を含む区間で警報が増え、変化の方向があまり曲がらない例が多い。サ行の聴感改善は総警報率に反映されなかった。警報を聴取候補の抽出に使い、音質の合否判定や自動補正には使わない。次は同一発話の再合成と録音の暗騒音を揃えた対照実験が必要。
