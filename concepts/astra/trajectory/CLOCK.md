# Clock 01 · 声の時計

Can acoustic shape predict timing within a voiced run?
Use only sample_all_talk.wav and the outputs of [L2](README.md).
From this directory with fresh private folders, run

    python arc.py private-path/shared3.ktr private-clock-arc
    python isolate.py private-clock-arc
    python clock_trial.py private-clock-arc private-clock
    node ../flight/render.mjs render private-clock
    python check_clock.py private-path/base.koe private-clock
    python clock_listen.py private-clock

Open private-clock/listen.html locally. It contains audio. The reference
is the same path with the recorded timing, not the raw recording.

## Method

arc.py separates the ordered acoustic states from a clock of run durations
and (vertex index, frame) pairs. Acoustic distance combines clipped band
levels, log pitch, phase and two detail fields. It is a heuristic. Keep
unvoiced runs and each run's duration. Strip voiced interior timestamps
before synthesis. Only the reference and scoring use those times on test
runs. The fixed-size predictor sees 33 equally spaced arc positions of
pitch and bands. The renderer follows the original polyline.

After Gaussian smoothing, measure turning by differences of unit tangent
vectors and strength by relative voiced band power in dB. Integrate positive
time per distance exp(turn + 0.25 strength), normalize and invert. Strength
is relative to the run maximum in units of 12 dB with a floor of -2.
This is a heuristic with grid-selected constants, no neural model.
The reverse control reverses only the predicted time density.

## Scores on the second half

Use runs with at least three states and positive length. Choose constants
on 56 runs ending before 21.19 s. Evaluate 55 runs starting at or after
21.19 s, with equal weights on 31 interior arc positions per run.
The recording was explored previously. This split tests within-recording
prediction only. Audio columns use second-half voiced frames including
short runs, five bands above -65 dBFS in the reference, and MIMI REF
peaks relative to the same path under the original clock.

|Clock|Mean ms|P95 ms|Audio MAE dB|REF|
|---|---:|---:|---:|---:|
|Uniform|17.20|57.42|5.34|30|
|Slow in middle|15.65|57.20|4.89|27|
|Bends only|14.81|56.20|4.62|30|
|Strength only|14.85|46.25|4.31|37|
|Bends + strength|14.32|49.65|4.44|35|
|Reverse|17.24|60.37|5.17|34|

The combined rule won 43/55 on mean timing error against uniform.
Its biggest regression starts at 34.56 s. On full-density L1 paths,
with the same constants, 62 eligible late runs gave 11.58 to 9.75 ms
(44 wins, 17 losses, 1 tie). These paths change the distance and cohort.
The check also inserts collinear samples into the predictor polyline.
This verifies interpolation invariance only. The original sampling grid,
KTR1 selection and path geometry can still carry timing cues. The method
uses future states and cannot infer pauses, whole-run duration or holds
from an identical repeated state. No listening preference is established.

有声区間内の通過時刻は予測できる部分があった。区間長と無声部分は元のまま。
曲がりと強さの併用で時刻の平均誤差は減ったが、高域突出候補は増えた。
時刻の再現と自然さは別々に評価する。単一録音の探索結果。
