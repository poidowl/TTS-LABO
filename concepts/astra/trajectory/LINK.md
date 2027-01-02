# Link 01 · Does relative motion matter? / 声のリンクを崩す

Use the KOE1 v2 base from [Kick 01](KICK.md). Run from this directory
on Astra with NumPy, SciPy, Python and Node in a fresh private folder.

    python test_link.py
    python link_trial.py private-kick/base.koe private-link
    python link_score.py private-link
    python link_detect.py private-link
    python link_listen.py private-link

Open private-link/listen.html offline. It embeds recording-derived audio.
Keep the page and votes private. The fixed shuffle supports a single
listening session. No listener data are included.

## Intervention

In each of 66 voiced runs of at least 160 ms in sample_all_talk.wav,
sample the 28 voiced and 12 air levels at u = t ± d sin²(πt/(N−1)).
Here d is 1 or 3 frames, one frame is 10 ms, and t runs from 0 to N−1.
The map is monotone with unmodified endpoints. Split both grids at 3 kHz.
Hold pitch, phase, attack and shimmer fixed. Coarse conditions blend
toward 6 dB rounding with the same sine-squared envelope. The underlying
KOE1 grid already has 0.5 dB steps.

A fine joint, B coarse joint, C fine opposing, D coarse opposing. Both
directions are rendered per cell. For A/C and B/D respectively the two
orientations contain the identical pair of KOE sequences per band, with
the high sequences exchanged. Assertions check this. This property applies
before rendering and across a pair, not to single WAVs. Perturbations
can also change timbre, level and alignment to pitch.

## Measurements

Five audio band levels per 10 ms from experiment.spec. Compare to unmodified
L1 at reference levels above −65 dBFS. Equal weight per run after averaging
orientations. Sum linear band powers below and above 3 kHz separately,
then convert to dB. Cosine compares their two first-difference vectors.
Balance is mean absolute change in their dB difference per frame.
SOLO and REF are counts of MIMI peaks inside eligible runs averaged over
the two orientations. Zero reference timing offset is assumed for REF.

|Max relative lag|Cell|Cosine|Balance|MAE dB|SOLO|REF|
|---|---|---:|---:|---:|---:|---:|
|0|L1|0.610|2.616|0|2|0|
|20 ms|A|0.618|2.462|1.597|4.5|23|
|20 ms|B|0.607|2.551|1.640|4|22|
|20 ms|C|0.503|2.818|1.539|2.5|20.5|
|20 ms|D|0.497|2.873|1.590|3|20|
|60 ms|A|0.618|2.423|3.672|5|65|
|60 ms|B|0.605|2.494|3.680|4.5|66|
|60 ms|C|0.326|3.282|3.499|1.5|64.5|
|60 ms|D|0.320|3.322|3.508|2.5|67|

For 60 ms C minus B, cosine changes by −0.279 and MAE by −0.181 dB.
C has lower MAE in 61/66 runs. The 4999-resample intervals in links.json
resample paired runs from one recording. They do not represent speakers.

## Detection and listening

Flag cosine below the early L1 tenth percentile (0.342). On 36 late runs
at 60 ms, each class has 144 clips counting both orientations and both
precisions. Flagged 60 opposing and 13 joint clips. Clean late L1 has
3/36 flags. AUC for negative cosine is 0.753 at 60 ms, 0.620 at 20 ms.
MIMI REF count AUC is 0.494 at 60 ms. detect.json AUC order is negative
cosine, balance, MAE, SOLO, REF. The clips share content. The detector
measures this intervention, not naturalness, causation or human hearing.

Use the longest twelve runs, alternating two B/C runs and one A/C run
by duration rank. Present both directions of each and two identical A/A
catch pairs from the next two runs. RMS match after 10 ms edge fades.
First judge naturalness, then inspect totals. The 16 B/C and 8 A/C votes
share material. One listener cannot establish population preference.

帯域別の値を方向ペアで揃え、同時に鳴る組み合わせを変えた。最大60 msの
ずれで、精細な非同期版は粗い同期版よりL1に近い区間が61/66。機械が
ずれを拾えることと、耳が同期を好むことは別。後者は試聴待ち。
