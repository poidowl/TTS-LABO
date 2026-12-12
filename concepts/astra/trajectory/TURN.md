# Turn 01 · Do bands take turns? / 声の折り返し

Use the same original sample_all_talk.wav as [Motion 01](MOTION.md).
After Bridge 02, from this directory with a fresh private output folder

    python turns.py "$src" private-path/base.koe private-turn
    python turn_control.py "$src" private-path/base.koe private-turn
    python turn_trial.py private-path/base.koe private-bridge private-speed/compare private-turn/test
    python turn_view.py "$src" private-path/base.koe private-turn
    python -m unittest test_turns test_motion test_path test_bridge test_speed

Set src to the local WAV path. Keep all outputs private. The offline
listen.html shows the original spectrum during every playback condition.
Examples were chosen after inspection to illustrate different outcomes.

## Observation

Use Hann-windowed power at a 10 ms hop in five bands with edges 150,
750, 1500, 3000, 6000 and 10500 Hz, floored at −75 dB. Use KOE1 for
voicing only. In the primary 20 ms window configuration require runs
of at least 130 ms, omit the outer 40 ms on each side, and call a
coordinate a turn when its two 20 ms differences have opposite signs
and magnitudes at least 2 dB. Overlapping windows are dependent.

Across 73 runs, 837 of 1803 centers had a turn. Only 30 met the criterion
in all five bands. In 324 of the 837 the incoming and outgoing five-band
vectors had positive dot product. After subtracting the frame mean there
were 817 centers with turns and 2 with all five. These are acoustic
measurements, not individual articulators.

For each turning coordinate, average over the other four coordinates.
Compare absolute change during +20 to +40 ms with 0 to +20 ms.
The difference averaged −0.705 dB versus +0.390 under circular shifts
within runs. Subtracting the mirrored backward result gives −0.159 dB,
inside the shifted central 95% range [−0.727, 0.688]. turns.json arrays
give observation, null mean, lower and upper percentiles and upper-tail
rank including observation. Alternate windows and mean removal are probes.

## Exploratory matched control

Match each turn to the closest straight crossing in the same source band
and run, with replacement, requiring both absolute changes to match within
3 dB. Exclude responding bands that turn at either time. Results below
use 4999 whole-run bootstrap resamples. No multiple-testing correction.
control.json columns are post-turn change, matched post-straight change,
difference and the difference minus its time mirror.

735 matched pairs gave +0.96 dB excess [0.11, 1.81], but the directional
contrast was −0.44 [−1.38, 0.65]. After frame-mean removal the excess
was +0.27 [−0.05, 0.64]. Selection and overall level matter. A large
change near a turn does not establish causal transfer or a preferred
direction in time. This is one previously explored recording.

## Synthesis

Hold arrival times fixed. All three methods use cubic Hermite curves.
At interior targets halt zeros all tangents, axis zeros tangents only for
coordinates that reverse or flatten, and ahead uses Motion 01 tangents.
Only pitch and the 40 bands are controlled. Outer endpoints, clipping,
rounding, phase, attack and shimmer are handled as in Motion 01.
Tangents refer to the curve before quantization. Tests cover visit and
step constraints. The integer linear proof does not apply to cubic curves.

|Mode|Recorded timing dB|REF flags|Generated timing dB|Eight kana lines dB|
|---|---:|---:|---:|---:|
|Ahead|2.149|7|4.574|5.279|
|Halt|2.438|14|4.547|5.150|
|Axis|2.133|8|4.587|5.236|

Same scoring as Motion 01. No consistent winner, no default change.
The five observed bands do not map one-to-one onto 41 synthesis channels.

全体が進みながら一部が反転する例はあった。別の帯域への加速の受け渡しは
時間逆転や音量変化を考慮すると未確認。成分別の制御は試験用。
