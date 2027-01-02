# Bridge 01 · Ordered targets to KOE1 v2 / 経由点の順序を守る

From this folder after [Clock 01](CLOCK.md), with Python, NumPy, SciPy,
Node and the Z3 shared library for prove.py, run

    python prove.py
    python test_bridge.py
    python bridge_trial.py private-clock-arc private-clock private-bridge
    node ../flight/render.mjs render private-bridge
    python bridge_score.py private-clock private-bridge
    python bridge_listen.py private-clock private-bridge
    node bridge_kana.mjs private-bridge/kana

Use trusted private data and fresh output directories. Generated HTML embeds
audio. The kana smoke test takes the paired A005 and legacy projections from
resolveAngel, then converts the legacy projection through KWP1 to KOE1 v2.
The A005-specific motion and cycle channels are outside the contract.
KWP1 is an intermediate research format. It cannot reconstruct A005.

## Semantics and limits

KWP1 magic, followed by alternating runs. Each has a byte flag (1 voiced,
0 unvoiced), little-endian positive u16 count and that many KOE1 v2
52-byte state records. Voiced states are ordered targets with no timestamps.
Unvoiced records remain timed 10 ms frames. A separate positive scale
sets speaking speed. For replay call compile_ir(blob, scale) from bridge.py.
The trial writes each scale and the resulting frame indices into JSON.
Those indices are witnesses for verify, never synthesis inputs.

Clock 02 proposes a length and Clock 01 proposes target arrivals. Clamp
each arrival to leave one frame interval per remaining edge. Interpolate
linearly in quantized coordinates, using shortest circular phase offsets
with the half-turn tie at -128. The checker independently reads output
bytes, checks ordered exact target visits, verifies every integer rounding
residual and preserves every unvoiced frame. It checks feasibility, not
whether the clock picked the best duration.

bridge.smt2 asks for counterexamples over mathematical integers to three
local statements. Given a feasible previous arrival the next arrival is
strictly later and reserves sufficient space, with the final target hit
when requested at the end. A nearest integer offset stays between
endpoints and reaches them. The division formula meets that rounding rule.
All three queries return unsat. Induction starts at frame zero with span
at least the number of edges. Floating-point clock estimation, the actual
Python implementation, file parsing and human perception are outside the
SMT model. Tests exercise the implementation, including malformed input.

## One Talk recording

Train a separate speed scalar on the first 74 voiced runs for each rule.
Evaluate 65 later runs. Counts are voiced targets across the entire file.
Grid samples evenly by stored index. Pick splits maximum pitch/band chord
error within each run. Pool shares targets across the whole recording
using the same error, with lookahead across the split. This is exploratory.
Audio errors compare five band levels above -65 dBFS in the original-clock
reference at 33 positions per run after normalizing each run's duration.

|Rule|Targets|Duration MAE ms|Band MAE dB|
|---|---:|---:|---:|
|Endpoints|278|135.23|15.51|
|Grid up to 5|586|99.23|5.24|
|Pick up to 5|586|82.15|5.51|
|Pool 586|586|64.77|5.53|
|Pick up to 9|876|61.23|4.17|
|Pool 876|876|55.85|4.24|
|All with generated timing|1326|49.23|3.61|

Pool 876 required four extra frames across four later runs to visit
all targets. Point count remains an implicit timing cue. The generated
kana example uses scale 0.18 without refitting and shortens from 3.41 s
to 2.45 s. No cross-speaker or perceptual equivalence claim.

順序、経由点への到達、整数補間、無声区間の保存を検査する。
人間らしさは保証しない。A005の既存の互換出力を経由し、
元の動作情報に対する直接の等価性は未検証。録音の経由点を使う
経路と、かなから生成する経路を分けて試す。
