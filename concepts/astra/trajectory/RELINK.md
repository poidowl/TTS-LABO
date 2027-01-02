# Relink 01 · Estimate and undo relative timing errors / 帯域のずれを補正する

Offline, opt-in experiment for [Link 01](LINK.md). With Python and NumPy,
a single trusted 24 kHz KOE1 v2 file can be processed without votes,
labels, the original recording or a reference track.

    python relink.py input.koe corrected.koe

Use a new output path. Keep link_trial.py and path2.py alongside relink.py.
To reproduce the evaluation in the Astra tree after Link 01 with Node and SciPy

    python -m unittest test_relink test_link
    python relink_trial.py private-link private-relink
    python relink_extra.py private-link private-relink/extra
    python relink_listen.py private-link private-relink "$votes"

The last command requires a local Link 01 votes file. It extracts comparisons
where the listener preferred A or B to C. Keep audio, the player and votes
private. The player asks which sample catches the ear more, then unlocks the
prior choice and L1 reference. The WAV montage alternates before and after.

## Scope

For voiced runs of at least 160 ms, try seven warp magnitudes, −3 through
+3 frames. Invert the two opposed sine-squared time maps and measure the
dispersion of level differences between neighbors across the 3 kHz split
in the periodic and air streams. Use mean absolute deviations from the
respective medians plus a 0.12 penalty per frame. Apply only when this
score improves by at least 1.0. Endpoints, unvoiced frames, pitch, phase,
attack, shimmer and total length are fixed. Uses whole-run lookahead.

The warp family and frequency split are known from the intervention.
The gate was chosen after inspecting control scores. This is a one-recording
engineering probe. A naturally occurring artifact need not have this cause.
Re-interpolation also smooths some detail. No listener preference is implied.

## Rendered comparison

Same 66 runs and five-band L1 error as Link 01. Pool the two orientations,
giving 132 run instances per row. REF counts peaks inside those runs.

|Maximum opposing shift|Runs edited|MAE before / after dB|REF before / after|
|---|---:|---:|---:|
|20 ms|92|1.539 / 0.948|41 / 0|
|60 ms|124|3.499 / 1.000|129 / 1|

At 60 ms, 116/132 recovered the exact signed warp setting. Changed 2 of
528 A/B controls over both delays. Unaltered L1 and nine Bridge 02 budget
examples stayed byte identical. An additional triangular 48 ms perturbation
on the same material gave 2.997 / 1.271 dB and 55 / 1 REF over 66 runs.

前回の人工的な帯域ずれを対象にした試作。補正処理に投票や正解音は使わない。
試聴時だけ投票から該当区間を選ぶ。未加工の合成音で自然に生じる異音への
有効性は未確認。標準レンダラの動作は変えていない。
