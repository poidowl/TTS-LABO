# Motion audit 05 · Is voicing really over? / 息の下に残る声

One listener reported relief in the previous [pitch-relative TTS pair](BALANCE.md). That was an informal, unblinded comparison. This follow-up changes **offline WAV analysis** and uses the existing KOE1 format. No listening result for this change yet.

## Seven exceptions

For each of the 55 endings in sample_all_talk.wav compare H1−H2 at the first and last two hop centres of the final 80 ms. Of seven negative changes, four stayed negative across 16, 20 and 30 ms Hann windows using both the coded pitch and an independent eight-harmonic spectral comb. Three also stayed negative when the coded 20 ms measurement moved one hop earlier. This is a sign check. Only 7.29 s of the three also met the tighter one-semitone agreement and 0.55 comb contrast checks at all four centres.

Peak changes in dB within ±0.25 F0 of each harmonic, using a 20 ms Hann window:

|End (s)|H1|H2|H3|
|---|---:|---:|---:|
|7.29|−1.83|+4.12|−17.81|
|11.09|−2.54|+8.02|+11.51|
|23.21|+4.29|+9.84|+12.62|

At 7.29 s the low band still showed a falling periodic component after coded voicing ended. This motivated an encoder experiment. It does not establish the anatomical cause of any of these changes.

## Optional encoder pass

After eight voiced and five unvoiced hops, follow normalized lag correlation in 100–1700 Hz filtered audio. Require a 30 ms correlation ≥0.70 near the previous period, centre-hop power within 20 dB below the preceding 40 ms and above a floor. Keep 2–8 consecutive qualifying hops and stop before the next voiced run. Recompute the usual voiced and residual fields. The zero-phase filter uses future samples. These exploratory thresholds were developed on this recording.

The 42.38 s file gained 13 voiced hops across four endings. At 7.29 s the added pitches were 286, 270, 258 and 250 Hz. Of the three sign-consistent exceptions only this one triggered. A separate 116.8 s angel_ref recording triggered **0 of 109** eligible endings. Generalization remains open.

## Paired replay

Measure low-band normalized correlation over each added interval at the lag maximizing it in the original, using that same lag for all outputs. The frozen control re-encodes identical extension positions using the preceding pitch. Compile replay with local_wobble to seed amplitude perturbations per voiced run. Otherwise changed cycle counts alter later draws. Interpolation and analysis windows can still change adjacent samples.

|Start (s)|Added ms|Original|Baseline|Frozen|Tracked|
|---|---:|---:|---:|---:|---:|
|7.29|40|0.75|−0.06|0.15|0.64|
|8.64|20|0.82|0.22|0.49|0.51|
|19.61|50|0.84|−0.02|0.84|0.91|
|23.51|20|0.93|−0.12|0.84|0.95|

Median absolute correlation error was 0.831 / 0.211 / 0.094 for baseline / frozen / tracked. Median absolute low-band level error was 1.54 / 1.01 / 1.21 dB. Frozen wins at 19.61 s on correlation and at 8.64 s both extensions worsen low-band level error. Selection and scoring both use periodicity. These four selected intervals cannot establish perceptual quality. Check false extensions into frication and narrow-band background tones before considering adoption.

## Reproduce

From this directory with the private mono 24 kHz PCM16 input, SciPy, NumPy and Rust. Use fresh output paths. The control script is for experiments only.

```sh
wav=sample_all_talk.wav
python3 ../../test_carry.py
python3 ../../analysis.py "$wav" base.koe
python3 ../../analysis.py "$wav" new.koe --carry
python3 ../../frozen.py "$wav" frozen.koe
python3 reverse_probe.py "$wav" base.koe
rustc --edition=2021 -O --cfg local_wobble replay.rs -o replay
for t in base new frozen; do ./replay "$t.koe" "$t.f32"; done
python3 carry_probe.py "$wav" base new
python3 carry_probe.py "$wav" base frozen
```

## 日本語メモ

全帯域で無声と判定したあとにも、低域に声の周期が続くことがある。既存の KOE1 にその続きを書き戻した。7.29 秒では下降する音程を追う効果が大きく、19.61 秒では直前の音程のまま伸ばしても周期性が戻った。別録音では発動せず、聴感は未確認。TTS で次に試すのは、声の終わりと息の始まりを別々に決めること。
