# WTW 02 · 本物はどれだ？ / Find the source

原音も伏せた4択。合成後の音の好みと原音の識別を別々に記録する。手元で聴く場合は生成した `listen.html` を開く。音声やキーはこのリポジトリに含まれない。公開用の [測定集計](results.html) は投票後、ローカルに保存して開く。1件の入力の探索実験で、聴感の優劣を一般化できない。

A single-clip blind test of the input WAV, WORLD, Astra Python KOE1 and the original JS KOE1 from the Carbon branch. Carbon here means the JS codec shared by both branches. The two additional encoder/renderer swaps are diagnostics only. No guide waveform enters a decoder. No station or TTS path changes.

## Reproduce on Linux

Use a little-endian system with Python 3.12, NumPy, SciPy, Git, g++ with C++17, FFmpeg with loudnorm, and Node 24. Fetch the history including Astra and Carbon in a local TTS-LABO checkout and [WORLD](https://github.com/mmorise/World) in a separate checkout. Source versions and normalized file digests are in [pins.json](code/pins.json). The pinned dependencies retain their upstream licenses. No external services are used for rendering or listening.

Run from this directory with your own 24 kHz mono PCM16 WAV (36–300 s). Use a fresh copy per trial. Repacking changes the answer key, so preserve the matching private directory.

```sh
python3 code/setup.py /path/to/TTS-LABO /path/to/World
python3 code/bench.py /path/to/input.wav
OPENBLAS_NUM_THREADS=1 python3 code/score.py
OPENBLAS_NUM_THREADS=1 python3 code/pack.py
# Optional Chromium / Python Playwright smoke test
python3 code/test_panel.py
```

- Keep `private/`, the self-contained ballot and the anonymous ZIP local. All three contain audio or recoverable information. The public snapshot is an aggregate only. A new run writes its aggregate inside private/. There is no upload button.
- Each round draws a permutation without replacement across rounds. A, B, C, D are reset for each clip. Choose the source and a listening preference separately, or abstain. Mark artifacts while listening, then submit all four rounds to reveal the key and measurements. Save JSON for a follow-up. The key is hidden from normal use, not encrypted. The 150 ms matching radius around manual timestamps is a heuristic.
- The 42.38 s source used here supplies overlapping evidence across the short and full rounds. The first two windows start at 14 and 33 s. Window three maximizes the sum of squared changes of 5 ms high-pass levels (>3 kHz, floor −60 dBFS) within 3 s excluding the other windows. The four WAVs in each round have equal lengths and headers. Each receives a constant gain to a common integrated LUFS, at most −23 LUFS, with 2 dB true peak headroom. FFmpeg only measures. No EQ, time alignment, dynamic normalization or repair. The packer checks the final PCM level spread ≤0.2 LU and peak ≤−1.8 dBTP.

## Method

WORLD follows the pinned C++ offline demo's Harvest (5 ms, floor 40 Hz), CheapTrick (71 Hz floor) and D4C (0.85), synthesizing the original sample count. Both KOE1 implementations use their standard 10 ms, 52-byte frames, no optional switches. WORLD bytes count uncompressed doubles for F0 and both spectral arrays, excluding the regular time grid. KOE1 bytes include the header. These are different representations, not minimum codec bitrates. The two swap labels are encoder → renderer.

A warm-up and five serial, single-core passes per implementation time analysis and synthesis separately. Speeds are audio duration divided by median elapsed time. The total uses the median of paired times. Max RSS (KiB) includes runtime and work buffers, collected before the swaps. Benchmarks include API overhead, cached file reads for Astra and preallocated output matrices for WORLD. They measure particular implementations. The rounded values are not architecture-independent.

## Reading the scores

- Match integrated levels across all six full recordings before analysis, then extract the same spans. Report absolute errors relative to the input. Pitch uses the same 40 ms normalized autocorrelation every 10 ms for all six, voiced peaks above 0.55 at 80–500 Hz. Pitch errors in cents use jointly voiced frames. Voicing disagreement uses active frames.
- On a 20 ms Hann window, compare levels in bands bounded by 150, 750, 1500, 3000, 6000 and 10500 Hz. Require either broad band above −60 dBFS in the reference and each evaluated band above −80. Shape subtracts per-frame mean signed error. Link compares the cosine of differences in lower and upper log energy around 3 kHz.
- Motion uses RMS change of 16 ERB-spaced log powers every 10 ms. Rank uses the participation ratio of covariance eigenvalues over 12 differences. Neither estimates the number of articulators. MIMI 0.1 SOLO and REF count flagged bursts by peak time. They are review candidates, including on clean speech.
- Over eight local reference periods, compare harmonics through 2 kHz, nearby half-harmonic levels and relative phase of low partials. Require five voiced frames and harmonic levels above −70 dB. Pitch error can affect these diagnostics. A gap is a proxy for aperiodicity.
- In complete 500 ms windows with ≥15 usable frames, group each codec vs WORLD by shape error (±0.25 dB deadband). Inspect the largest margin example per group. Compare residuals in 25 Hz spectral detail, 5 ms high-band motion, harmonic-to-gap contrast and relative phase. These conditioned comparisons identify hypotheses, not causation. The sample was used in development. No independent validation, listener votes or rankings are claimed.
