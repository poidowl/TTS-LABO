# L2 experiment 01 · Relative acoustic paths / 音響軌道

Can one budget of knots cover both held sounds and rapid changes?
Use the untouched KOE1 v2 control from [Talk 02](../vowel/TALK.md).
Only sample_all_talk.wav was used. No label or vowel detector is required.

From this directory on Astra with Python, NumPy, SciPy and Node 24, after
running talk.py and context.py as described in Talk 02, run

    python test_path.py
    python trial.py ../vowel/private-talk/context/control.koe /path/to/sample_all_talk.wav private-path
    python listen.py private-path

Use a fresh output directory. Keep all outputs private, including the generated
listening page. Its four 3 s windows are specific to the 42.38 s recording.
The six RMS-matched choices include the L1 reference. Percentages are sizes
relative to uncompressed L1. The renderer in flight/render.mjs is unchanged.

## KTR1 prototype

Little endian. After ASCII KTR1, repeat until EOF for each contiguous voiced
or unvoiced run. Store u16 duration in 10 ms units (1..65535), u16 count,
count u16 normalized positions (0..65535), then count 52-byte KOE1 v2 states.
Endpoints included, singleton position zero. For trusted whole-frame inputs.
Times are relative inside each run. Duration, voicing boundaries and sampled
acoustic states still come from L1. No articulatory identification is claimed.
Decode by linear interpolation of pitch and quantized fields with shortest
arc interpolation for eight phase channels. At native speed recover the
original time grid first. Full density is byte-exact. The extra slow.wav
uses shared3 with durations multiplied by 1.2 and rounded per run (50.82 s).

Grid spaces knots evenly within each run. Path greedily inserts the largest
log pitch and amplitude interpolation errors within that same run budget.
Shared keeps endpoints then spends all remaining points across runs by
weighted band error and pitch error, using a heap. This requires offline
lookahead. Each stride sets the same total count for the three methods.

## One recording, exploratory

|Method|Bytes|MAE vs L1 dB|REF vs L1|MAE vs WAV dB|REF vs WAV|Fast %|
|---|---:|---:|---:|---:|---:|---:|
|L1|220392|0|0|1.865|107|21.59|
|Grid 3|93078|2.080|23|2.937|92|7.74|
|Path 3|93078|1.922|21|2.866|105|12.31|
|Shared 3|93078|1.483|5|2.553|112|16.19|
|Shared 2|127260|0.986|0|2.135|116|19.56|
|Shared 5|65592|2.538|20|3.442|110|10.83|

metrics.json stores [mean absolute error, p95, MIMI REF count] per reference.
Compare 10 ms levels in five bands from experiment.spec wherever the reference
band exceeds −65 dBFS. REF flags high-frequency excess only. Smoothing may
lower counts even as details vanish. Fast is the share of temporal FFT energy
at or above 12 Hz for centered voiced spectral shape, following Flight's
mirrored FFT with all voiced runs of at least 16 frames (2291 frames).
The fraction alone does not establish that the same movements survived.

有声・無声の278区間をまたいで点を配分すると、同容量で等間隔より
L1再生に近づいた。原音との誤差は残り、知覚上の同等性は未確認。
今回は発声器官の動作を推定する手前の段階。既存の音響状態を相対時間で
結んでおり、時間を伸ばすと息や子音も一緒に伸びる。

[Clock 01](CLOCK.md) reconstructs voiced timing from acoustic trajectories.

[Clock 02](DURATION.md) predicts voiced run durations from acoustic shape.

[Bridge 01](BRIDGE.md) checks ordered targets and integer interpolation.

[Bridge 02](SPEED.md) compiles to a requested duration with verified step limits.

[Motion 01](MOTION.md) tests lookahead and jerk between fixed visits.

[Turn 01](TURN.md) tests acoustic reversals and component-wise interpolation.

[Kick 01](KICK.md) replays signed velocity changes with time or distance triggers.

[Link 01](LINK.md) isolates the relative timing of low and high bands.

[Relink 01](RELINK.md) estimates and repairs opposed band timing in Link 01.
