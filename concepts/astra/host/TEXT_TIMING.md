# Predicting 5 ms noise timing from a text score / 文章から子音の前後を読む

[air_window.rs](air_window.rs) is an optional Rust experiment. The station and the default lab renderer do not call it. It uses no recordings or weights. It tests conditional timing, with **no listener labels**.

## Question / 問い

A single front/back share cannot describe every possible order of low and high noise. A resolver reading text has no source waveform to copy. Do neighbouring KOE1 rows already predict some of this motion?

For each 10 ms row, use the neighbouring 12-knot noise envelopes, without reading byte 2 or 4. Split each envelope into 7 lower and 5 higher knots. Within each group sum `10^(code/20)` in linear power units. The byte scale is 0.5 dB per step and the constant offset cancels. If log power follows a straight line, a ratio across 5 ms is the fourth root of that across 20 ms. With the earlier sum L and later sum R the predicted front share is

    1 / (1 + (R / L)^(1/4))

The reader operates on the noise stem, before mixing. For each band it redistributes energy within the row with a tapered gain bounded to [0, 2]. The first and last samples of each 5 ms half stay fixed. The energy constraint applies to the two separate bands before summation. Re-filtering the sum can give a different result. The FIR sees the original left margin because writing one pending row is deferred.

`Aim::Interior` also skips the row if the maximum of the upper five knots differs by **more than** 18 codes (9 dB) from either neighbour. The threshold reuses an existing air-taper convention. Limiting changes around a steep onset protects the surrounding contrast. The variant was designed after inspecting the failures below.

初代の1行だけでは、低域と高域が逆向きに動くすべての場合を表せない。文章からの合成では、隣り合う行にどこまで手掛かりが残っているか。雑音12点を低い7点と高い5点に分け、群ごとに前後のパワーから傾きを求める。各群のエネルギー配分を変える間も5 msの両端サンプルを保つ。再合成後のエネルギーや発話全体の音量調整は別途確認する。

保護版では高い5点の最大値を両隣と比較し、どちらかと9 dBを超える差がある行に触れない。立ち上がりの前が静かになると、山の中心が同じでも目立ち得る。この条件は失敗例を調べてから加えた。

## Reproduce the local invariants / 手元で動かす

    rustc --edition=2021 --test air_window.rs -o air_test
    ./air_test

Seven Rust tests use generated tones and rows. They check the layout, timing reversal, budget, endpoints, absence of recursive filtering, invalid input, quiet sections and protection on both sides of a transition. For an existing renderer, work on a fresh in-memory stem:

```rust
// rows: &[[u8; 52]], noise: &mut [f32] at 24 kHz, untrimmed
use air_window::{redistribute, Aim};
let eligible = redistribute(rows, noise, 0.5, Aim::Interior)?;
```

The synthetic tests need no station files. The following offline comparison requires the separate station and speech inputs. The repo includes no private clips or text from that comparison.

## Offline observation / 合成した音声の測定

Station snapshot [762503f](https://github.com/poidowl/Nice_boat_period/commit/762503fbfc0bc670e9615627b81a783d2502f3a2). The observation build matched all 232 archived PCM outputs exactly. Freeze the resolved score, the noise generator in the reader, event times and breath plan. Generate four dry signals by changing **only** the sample-generator seed, after scoring, with XOR masks 0, 0x826f1, 0xc758 and 0x91c14. Only the first dry signal is available to the writer. The other three are independent noise draws from the same synthesizer. They share its systematic biases.

Take the middle of five complete unvoiced rows if both unmodified noise bands exceed −60 dBFS. For evaluation also require both dry bands above that floor for **all four** seeds. Reuse this mask for every treatment, including protected rows. Split audio at 2.2 kHz with the 49-tap filter in [edge24.py](../edge24.py). Compare the front 5 ms energy share of the re-filtered noise with each held-out dry signal. A miss means an absolute error above 20 percentage points in either band. Of 2,230 eligible rows, 1,431 across 232 utterances satisfied the common scoring mask, giving 4,293 repeated checks. The faster 32 additional lines give 136 × 3 checks, from 211 eligible rows. Counts in a row share the same speech context. The 232 include one repeated line. At each strength the protected reader changed 1,481 rows, including 784 of the 1,431 scored rows. The others stay in the denominator.

| Treatment / 条件 | Misses / 4,293 | Added peaks in final output | Misses at 1.15× / 408 | Added peaks at 1.15× |
|---|---:|---:|---:|---:|
| Current / 現行 | 1,955 | — | 184 | — |
| Mark only / 書くだけ | 1,955 | 0 | 184 | 0 |
| Reverse shares, half / 前後を逆に | 2,761 | 0 | 270 | 0 |
| Move halfway to equal / 均等へ半分 | 2,232 | 0 | 205 | 0 |
| Marked, half / 仮音声から半分 | 1,129 | 3 | 120 | 1 |
| Marked, full / 仮音声から全量 | 1,156 | 8 | 127 | 2 |
| Neighbours, half / 前後から半分 | 1,181 | 3 | 108 | 1 |
| Neighbours, full / 前後から全量 | 939 | 8 | 90 | 1 |
| Interior, half / 保護して半分 | 1,703 | 0 | 160 | 0 |
| Interior, full / 保護して全量 | 1,559 | 0 | 141 | 0 |

Count additional peaks with [peaks.py](peaks.py) on **trimmed** 24 kHz PCM. The full protected run also gained one peak in the **untrimmed** fast condition, before level processing. The two grids start at different samples. In one fast example, all samples inside the flagged 20 ms peak were unchanged. The louder flank fell by 1.76 dB under full unprotected prediction. The drop took relative prominence across the 12 dB threshold. No detector here establishes audibility.

A separate writer-only test put the mean of the two neighbour predictions into byte 2 in the original renderer. This produced 1,361 misses but 108 new high-band losses exceeding 6 dB in a 5 ms cell compared with the baseline, before gain processing. Applying the same transition guard gave 1,961 misses and zero such losses. The native reader overlaps successive noise windows. The new experiment instead constrains the change to the selected row.

同じ発話で仮音声の乱数だけを4通りにした。書き手が使ったのは最初の1通り。評価には残り3通りを使う。無声が5行続く中央で、変更前の雑音と全仮音声の両帯域が −60 dBFS超の行を共通に採点した。前半5 msの比率がどちらかの帯域で20ポイントを超えて外れたら1件。通常232発話は1,431行×3、追加の早口32文は136行×3。早口の保護全量では最終出力の山は増えず、音量調整前には1件増えた。

従来の前半比だけを更新した場合、通常のずれは1,361件。前後の行に影響が及び、高域が6 dBを超えて下がった5 ms区間が108個あった。同じ保護条件を付けると高域の不足はゼロ、ずれは1,961件だった。前後の傾きに手掛かりはある。既存の前半比を動かす方法と、行の中で配分を変える方法は作用範囲が違う。

This measures agreement among synthesized controls. The band split and guard were explored on these materials. It cannot establish naturalness, intelligibility, appeal, or a causal explanation of a listener report. No format change or deployment follows from this test.

同一の合成器が出した動きの再現性を調べた。帯域分割と保護条件の検討にこの素材を使った。人の声の正解、異音の原因、可愛さを判定した結果ではない。形式も配信も変更しない。
