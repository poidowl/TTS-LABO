# Kick 01 · Impulse and distance-triggered WTW / 蹴りと壁

Run from this directory with Node, Python, NumPy and SciPy. Use the
original 24 kHz mono PCM16 sample_all_talk.wav. Keep all outputs private.

    export OPENBLAS_NUM_THREADS=1
    src=/path/to/sample_all_talk.wav
    python test_kick.py
    python kick_trial.py "$src" private-kick
    python kick_score.py "$src" private-kick
    python wall.py private-kick
    python kick_listen.py "$src" private-kick

Open private-kick/listen.html locally. It embeds recordings. Trial uses
the existing WAV encoder, Talk 02 v1 to v2 air conversion and Flight
renderer. Source and reconstructed 42.38 s signals have 4238 full frames.

## Preselected targets

Use at most 50% of the 220392-byte uncompressed KOE1 v2. Over the whole
file require mean absolute error at most 1 dB across five bands per 10 ms
where L1 exceeds -65 dBFS, with zero MIMI REF high-band excess events
relative to L1. Check raw WAV separately. Experiment uses one familiar
recording. There is no listening or speaker generalization claim.

## Recurrence

The 51 integer coordinates are pitch, attack, shimmer, 28 voiced bands,
8 unwrapped phase channels and 12 air bands. Pitch stays exact. The q
and phase steps are applied before differencing. Store initial position,
initial velocity, then signed changes in velocity. At frame i from 2
onwards add the impulse to velocity, then add velocity to position.
Zero impulse means coasting. Quantized phase wraps on output. For
negative dead settings the encoder looks up to eight frames ahead and
chooses a constant integer slope within a tolerance tube, keeping pitch
exact. The positive setting is a one-step coasting test. All variants
use a 10 ms grid. These are acoustic coordinates, not physical forces.

KIK1 header is little-endian 4sIBBB (magic, frames, order, q, phase).
XZ preset 3 compresses ZigZag u32 byte planes by axis then frame.
Order 2 is the kick stream. Orders 0 and 1 encode positions and first
differences yielding identical audio. test_kick.replay independently
replays only nonzero changes. Exact reproduces the L1 bytes and WAV.

WAL1 uses the same header with different magic, plus an XZ body with
two initial signed i32 vectors and 51 lists. Each list has an unsigned
varint count then varint pairs of distance and ZigZag impulse. While
moving decrement distance by absolute velocity each frame. At rest
decrement by one elapsed frame. Fire at zero before the next step.
This transforms known durations into distances. They still encode
timing implicitly. No claim of discovering physical walls or removing
time. Modifying velocities can make walls unreachable. Use trusted data.

## Results

|Mode|Bytes|Kicks|L1 MAE dB|L1 REF|WAV MAE dB|WAV REF|
|---|---:|---:|---:|---:|---:|---:|
|L1|220392|–|0|0|1.865|107|
|Exact KIK1|137811|149253|0|0|1.865|107|
|Mid KIK1|102019|135685|0.570|0|1.797|110|
|Tight KIK1|96519|98096|0.854|0|1.956|104|
|Light KIK1|83759|123004|0.799|0|1.851|109|
|Light WAL1|98387|123004|0.799|0|1.851|109|
|Far KIK1|75807|68148|1.444|0|2.235|121|

Five of eleven KIK1 settings pass. For Light WAL1, 93884 triggers use
distance and 29120 wait at rest. Re-rendering gives the same WAV as
Light KIK1. Original L1 compressed directly with XZ uses 128248 bytes.
Light first differences use 75263 bytes. Transposing and compressing
the same reconstructed L1 states uses 73876 bytes including 16 header
bytes. Thus the kick representation is not the size winner. scores.json
lists [MAE, p95, flags] and size controls. No XZ runtime costs included.

全尺で軽量版の距離トリガーは76.3%。停止中の再始動には時間を使った。
距離は既知の履歴から逆算した。別成分の到達で再始動できるかは未検証。
原音に対する異音候補は残る。保存量だけなら同じ音の位置列を圧縮する方が小さい。
