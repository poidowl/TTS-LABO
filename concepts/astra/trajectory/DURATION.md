# Clock 02 · Predicting voiced duration / 声の長さを軌道から決める

Run [Clock 01](CLOCK.md) first on sample_all_talk.wav. In this directory run

    python duration.py private-clock-arc private-clock/dense private-clock02
    python duration_check.py private-clock-arc private-clock02
    node ../flight/render.mjs render private-clock02
    python duration_listen.py private-clock private-clock02

Keep generated files private. The local listen.html embeds six sets of
recording-derived clips. Their start labels use reference times, and their
edges follow the same run boundaries across versions. Responses stay local.

## Rule

Keep voicing order and unvoiced runs. Each voiced run supplies 33 samples at
equal acoustic distance (see tempo.py). Compute polyline length L in pitch
(48 units per octave) and 40 clipped spectral levels in dB divided by sqrt(40).
B is mean smoothed turn from Clock 01. Use one frame plus L times (1+B)
times a scalar, rounded to whole 10 ms frames. Calibrate the scalar so that
summed durations before rounding match the first 74 voiced runs (0.17964
frames per unit here). Clock 01 generates the internal timing. No neural
model. A stationary state gets one frame. The rule cannot infer a held note
from a single state. The phase and timing of the source are still implicit
in acoustic sampling. This is an offline reconstruction study.

## Results

At 21.19 s split the recording chronologically. Report duration errors
on 65 later voiced runs, with each run counting once. This recording was
already explored. The split does not establish generalization.

|Rule|MAE ms|P95 ms|Voiced total s|
|---|---:|---:|---:|
|Recorded|0|0|14.13|
|Training median rounded to 100 ms|144.46|426|6.50|
|Endpoint distance|135.69|334|14.79|
|Length|54.62|138|14.54|
|Length and turn|49.85|120|14.49|
|Knot count diagnostic|35.23|106|14.18|

Even the best constant on the test set (180 ms) gives 128.77 ms MAE.
Adding turn to length improves 34 runs, ties 16 and worsens 15. At 38.05 s
the 590 ms run becomes 390 ms. Maximum accumulated drift from the test
start is 790 ms. The whole file becomes 42.77 s from 42.38 s.

Knot count is strongly coupled to recording duration. On dense input the
same count scalar gives 253.38 ms MAE. With recalibration it trivially gives
zero because dense frames are 10 ms apart. Length and turn transfer with
54.31 ms MAE, or 44.31 ms with recalibration. Reducing 33 samples to five
and interpolating back before recalibration raises MAE to 94.62 ms.
Removing all voiced times and start indices after calibration reproduces
identical output bytes. This does not eliminate implicit timing leakage.
A future test needs independently drawn paths and another recording.
Time-aligned MIMI REF is inappropriate across unequal durations.

有声区間の長さと内部の時計を生成した。無声区間の長さと音響軌道は録音由来。
後半65区間で平均誤差49.85 ms。点の数にも元の時間情報が残るので、形だけから
発声時間が一意に決まるとは言えない。聴感の評価は別途必要。
