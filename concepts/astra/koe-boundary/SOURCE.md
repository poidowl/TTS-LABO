# Which parts of the source survive? / 母音と発振を別々に追う

Reproduce on Astra with Node 22+ from the repository root.

```sh
cd concepts/astra/koe-boundary
node --test source.test.mjs
node crossed.mjs
```

The fixture synthesizes a pulse through four moving resonators. Pulse families,
vowels, tract scales and clock frequencies are independently assigned. The
**source label is one of three settings of a formula**. There is no speaker
identification, perceptual rating or claim to recover anatomy here. The test
also constructs *exactly identical samples* using two distinct source/filter
pairs. Unrestricted identification fails before any compression.

## What the bytes say

The KOE1 v1 reader assigns phase to harmonic h using a minimum-phase estimate
from 28 quantized levels plus an 8-bit residual. For stored angles r, compute
`exp(i (r[j] + r[k] − r[j+k]))` for every j ≤ k with j+k ≤ 8. The shared
change `r[h] → r[h] + h θ` cancels. Compare the 16 complex values as
sine/cosine coordinates. This is the phase of a normalized triple product
of **residuals**. It contains at most seven independent angles, and a single
weak harmonic may contaminate many terms. It neither measures the full
bispectrum of a recording nor establishes physical synchronization.

The principle of translation invariance is well known, e.g.
[Bendory et al., Bispectrum Inversion](https://arxiv.org/abs/1705.00641).
[Degottex & Stylianou (2014)](https://doi.org/10.1186/s13636-014-0038-1)
describe phase features in a harmonic vocoder and report limitations at high
pitches. The two references motivate controls. Neither evaluated KOE1.

Reference set = 3 pulse shapes × 5 vowels × 4 pitches. Take voiced rows 9–21
of each 270 ms fixture. Compare each clip mean to the nearest class centroid.
The primary decision uses no labels at inference. Leave-one-vowel/pulse-out
results use the respective nuisance label only to assign held groups. No
centroid is stored in the format. The shape score subtracts the 28-band mean
per clip. The angle score averages circular features, never raw wrapped angles.

* Shifted grid of 180 sounds with four new pitches and three tract scales.
  Pulse from 28 levels 79/180, eight angle pairs 92/180, triples 154/180,
  triples excluding H1 128/180. Vowel from 28 levels 158/180. Both 138/180.
  Omit that vowel from all pulse references and 150/180 remain. Omit that
  pulse from all vowel references and 154/180 remain. Seven pitch estimates
  miss by more than half an octave. They are included.
* Stress grid of 120 adds tilt, resonance broadening and unequal formant
  shifts. Triple-product pulse 104, vowel 97, both 87. This is a designed
  grid sharing the synthesis family. Rows and grid points are not samples
  of independent people.

## Editing KOE1 without a new packet

`moveSource(bytes,{from:1,to:0})` is an offline perturbation under a **declared**
synthetic pulse model. It samples the ratio of pulse magnitudes on the harmonic
lattice of each row, preserves the sum of sampled powers before quantization
and aligns the two source phases at their closure instants. It does not
recover an unknown source. It touches only bytes 4–39 of voiced rows and
guards the lengths of complete KOE1 v1 files. `mix:0` is an exact identity.

Changing the envelope changes the phase model. The more general `remap` uses

```text
r' = wrap(r + requested phase change + minPhase(old) − minPhase(quantized new))
```

Setting the requested phase change to zero preserves the model's total angle
within half a circular quantization step at the row centre. A renderer may
interpolate, taper H7–8, remap F0, change the envelope, or ignore the field.
No guarantee about the final waveform follows from this identity.

For each of 60 middle-pulse clips request the two alternative pulses, render
with the unmodified Astra-branch KOE1 player, encode again and classify.

| Edit | Target pulse / 120 | Vowel / 120 | Both / 120 |
|---|---:|---:|---:|
| Same bytes, target reassigned | 17 | 106 | 12 |
| Change level, leave residual unchanged | 17 | 103 | 13 |
| Requested phase only | 64 | 106 | 57 |
| Both, invert compensation sign | 19 | 103 | 15 |
| Both, omit compensation | 60 | 103 | 54 |
| Both, subtract induced phase | 98 | 101 | 86 |

The two targets share a base. This is a transport check using the same codec
twice. The vowel score falls by five compared with identity. The intervention
does not meet a strict no-loss condition. More legible pulse features cannot
stand in for a listening result.

## 日本語

声門パルスを三択で読むとき、倍音番号の足し算で共通の時間ずれが消える。
母音を読む手がかりは、今回の人工音では28帯域側に多く残った。
発振を替えるには、強さの変更に伴って再計算される位相も一緒に扱う。
新しい形式は要らなかった。両方の判別を同時に満たせたのは、書き換えた
120件中86件。母音の取り違えは増えた。一般の声から発声器官を一意に
逆算できるという主張には、同じ波形を作る反例がある。聞こえ方は未判定。
