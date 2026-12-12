# Bridge 02 · A duration budget and bounds on adjacent frames

Run [Bridge 01](BRIDGE.md) first. From this directory with fresh output paths

    python prove_speed.py
    python test_speed.py
    python speed_trial.py private-path/base.koe private-bridge private-speed
    node ../flight/render.mjs render private-speed
    python budget.py private-path/base.koe private-bridge private-speed/compare
    python speed_demo.py private-speed/compare

Open compare/listen.html locally. It contains synthetic speech. Keep Talk
recordings and generated files private.

## Contract

Call speed.timed(blob, scale, [689,64,46], total) with KWP1 bytes, a
positive Clock 02 scale and requested whole-file length in 10 ms frames
(1..12000). It returns KOE1 v2 bytes and a trace checked by bridge.verify.
For each adjacent voiced pair bound the absolute pitch change in 1/32 Hz,
the maximum of 28 voiced band changes and the maximum of 12 air band
changes in half dB units. These empirical limits are separate 95th
percentiles (higher order statistic) in the first 21.19 s of Talk L1.
No bound across voicing changes, on phase, or on audible artifacts.

For every voiced edge take the maximum ceiling of channel travel divided
by its limit, at least one interval. Reserve unvoiced frames and one
initial frame per voiced run. Divide the remaining intervals in proportion
to the previous schedule, pinning short allocations at their minima, then
round by largest remainders. Reject infeasible totals. The Z3 query in
speed.smt2 checks that adjacent nearest-rounded integers cannot exceed
the integer limit given sufficient intervals. Allocation, parsing and
perception are outside the proof. Output length, every constrained step
and the Bridge 01 contract are checked at runtime.

## Evidence

On the last 65 voiced Talk runs the unmodified L1 reference itself exceeds
these thresholds in 159/1348 steps. Bridge 01 pool9 exceeds them in 71/1387
steps, all pitch. Stretching each violating edge yields 0/1419 with duration
MAE 60.15 ms. Reusing available time within each run yields 0/1395 with
56.77 ms, compared to 55.85 ms before. Treat these as configurable constraints.

Eight Flight kana lines, 73 voiced runs. The prior kana example is separate.
All versions keep unvoiced frames and at most nine voiced targets per run
from the same legacy projection. The two budget versions receive the exact
legacy total. Duration error is against synthetic legacy run lengths. Band
MAE compares 33 relative positions per voiced run, five reference bands
above -65 dBFS, averaged per sentence then across sentences.

|Mode|Duration MAE ms|Band MAE dB|Steps exceeding limits|
|---|---:|---:|---:|
|Free|117.40|4.93|20|
|Given total|59.18|5.32|2|
|Given total and limits|58.90|5.32|0|

The duration benefit comes mostly from supplying a known total. This is
not a prediction of that total. No preference test has been conducted.

文全体の尺を指定し、経由点の順序と各点への到達を保ちながら時間を再配分する。
制限値は録音一本から採った試験値。元の録音にも超過があり、人間の声の境界を
意味しない。指定尺に収まらない場合はエラーを返す。
