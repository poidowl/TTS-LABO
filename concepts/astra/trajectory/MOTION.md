# Motion 01 · Anticipation between fixed targets / 声の先読み

After [Bridge 02](SPEED.md), from this directory, use fresh private output paths.

    export OPENBLAS_NUM_THREADS=1
    python -m unittest test_motion test_bridge test_path test_speed
    python motion_trial.py private-path/base.koe private-bridge private-speed/compare private-motion
    python motion_score.py private-motion
    python motion_clock.py private-path/base.koe private-bridge private-motion/clock
    python motion_listen.py private-motion

Open private-motion/listen.html locally. It contains recording excerpts.
The six shuffled choices include a copy of the reference. With generated
timing its duration can give it away. This is a listening aid.

## Intervention

Use 876 pooled voiced targets. For the recorded clock, match those states
to their original L1 indices, leaving all unvoiced L1 frames intact.
For the generated clock, use Bridge 02 reuse. For kana, use the Bridge 02
budget schedule. Within each trial all five methods use identical targets
and arrival times. Only pitch, voiced bands and air bands are varied.
Attack, shimmer and phase retain the linear path. Coordinates are clipped
to adjacent endpoint ranges. Generated schedules also enforce the existing
per-step limits. Check each target after rounding. The previous integer
linear interpolation proof does not establish correctness of these curves.

- Linear uses Bridge 01 integer interpolation.
- Stop uses the quintic 10u³ − 15u⁴ + 6u⁵ on each edge, imposing zero
  velocity and acceleration at every target before quantization.
- Past uses cubic Hermite interpolation. Its start tangent averages incoming
  and current slopes, and its end tangent is the current slope.
- Ahead changes only the end tangent, averaging current and next slopes.
  At the outer ends use one-sided slopes. This isolates one extra target
  at interpolation time. The common schedule already has lookahead.
- Jerk minimizes squared third differences plus 0.25 times squared deviation
  from linear over the full voiced run, fixing visits, before clipping.
  This dense solve is for offline experiments on short runs.

## Measurements

Compare five reference bands above −65 dBFS at 33 positions per voiced
run, normalizing duration. Talk uses the final 65 voiced runs of the same
previously explored recording. Kana averages the eight Flight sentences
against their original synthetic projections. The reference is L1 playback.
REF counts high-frequency excess flags for the recorded clock only.

|Interpolation|Talk recorded dB|REF|Talk generated dB|Kana dB|
|---|---:|---:|---:|---:|
|Linear|2.537|6|4.719|5.317|
|Stop|2.417|14|4.691|5.349|
|Past|2.249|9|4.705|5.330|
|Ahead|2.149|7|4.574|5.279|
|Jerk|2.310|6|4.548|5.288|

For the recorded clock, RMS first and second differences of acoustic
step distance (arc.distance, per 10 ms step) were 4.754 / 6.568 in L1,
4.590 / 6.485 linear, 5.441 / 8.100 stop, 4.553 / 6.490 past,
4.509 / 6.403 ahead, 4.590 / 6.499 jerk. These are proxies for the
acceleration and jerk of cumulative acoustic change. The vector jerk
column in scores.json instead measures the RMS norm of third differences
in pitch and band coordinates. Reducing one metric need not reduce the
other. The experiment does not infer brain activity or listener preference.

次の経由点を一つ余計に参照した補間は、直前と現在の区間だけを使う補間より
かな8文すべてで帯域誤差が小さかった。平均差は約0.05 dB。毎回静止する
五次補間では高域突出候補が増えた。元の録音から選んだ点と時刻を使う条件も
あるため、未知の声や文章への一般化は未確認。
