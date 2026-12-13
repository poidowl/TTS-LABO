# Where a reader changes the score / 読み手が譜面を変えるとき

A text resolver can call a renderer twice. First it makes a preview and measures its level to set the score. Later it renders the finished score. A change to one shared function can take both paths. Test them independently.

文章から声を作る途中で一度仮鳴らしし、その音量を測って譜面を調整する場合がある。最後の発声にも同じ関数を使うと、関数を変えただけで譜面まで変わり得る。二つの呼び出しを分けて比べる。

## Four renders / 4通りの出力

[stage_flow.py](stage_flow.py) reads a directory containing four subdirectories. Use a fixed utterance, sample clock and random draws throughout. Capture untrimmed signal taps at the same boundaries. The tool checks durations and score equality under the playback-only switch. It cannot verify that the caller used matching text, gain policy, random draws or time origins.

| Directory | Preview / 仮鳴らし | Playback / 本発声 |
|---|---|---|
| 00 | old | old |
| 01 | old | new |
| 10 | new | old |
| 11 | new | new |

Each directory contains a standard `score.koe` and three untrimmed mono files, 24 kHz little-endian float32, with no headers. Save the raw mix in `raw.f32`, the result of local gain in `level.f32`, and the result of final gain in `out.f32`. For a missing stage copy its input. This tool accepts ordinary KOE1 v1 only. It classifies byte 4 in the body, so do not supply an experimental repacking.

    python3 -m unittest -v test_stage_flow
    python3 stage_flow.py four_renders

The JSON lists changed rows and bytes by field. For each stage, the four signals A, B, C and D correspond to the table in order. Playback changes B−A, calibration changes C−A and the combined change is D−A. The interaction is (D−C)−(B−A). Report the sum of squared samples for each difference. To compare the same treatment over multiple utterances, sum energies before division and log conversion. The location counts use exact equality with 00 and the 00 voicing mask. A single changed least significant bit counts. No time alignment, trimming or level matching is automatic.

各フォルダに標準の譜面、合成直後、局所音量調整後、全体音量調整後の波形を置く。3種類の波形はすべて先頭を切る前の同じ長さで用意する。旧版との完全一致で差が広がる場所を数える。最下位ビットの差も1個とする。差分のエネルギーは複数発話の分を足してから割り算する。時間合わせや音量合わせは呼び出し側で管理する。

## A writer-specific neutral point / 書き手の標準値

[depth.rs](depth.rs) is a small, optional control. Supply a continuous voiced run, its zero-based sample position and the existing smoothed random disturbance with a mean of zero. It multiplies that disturbance by the interpolated byte 3 value divided by 18. Do not pass the full gain. A run of 18s preserves the original disturbance bit for bit. This assumes a writer that explicitly sets 18 in its preview score.

    rustc --edition=2021 --test depth.rs -o depth_test
    ./depth_test

The control leaves every other byte, random draw and sample position alone. The following is a usage example inside a renderer using a multiplier of 1 plus the disturbance.

```rust
let gain = 1.0 + depth::modulate(voiced_run, sample_index, eased_disturbance);
```

A global gain or a smoothed level controller can still propagate a local edit. Compare a run with those controls held fixed as a separate diagnostic. Feeding through values from an old render uses an offline reference and is not a single-pass deployment recipe.

`depth.rs` は仮鳴らし用の譜面で `m[3]` を18と書く実装に限った比較用の読み方。元の滑らかな乱数の深さに補間値を18で割った値を掛ける。18が続けば元と完全に同じ。18に特別な意味を持たせる規定を形式に加えてはいない。後続の音量制御による波及は別途調べる。比較用に旧出力の音量設定を使う操作はオフラインの実験に限る。

The [cycle probe](CYCLE_PROBE.md) also shows why the measured size of a cycle difference alone cannot prescribe an amount of randomness. Neither diagnostic changes the default renderer.

## A controlled example / 同じ入力での観測

In an isolated Japanese text experiment the preview assigned 18 to byte 3 in every row. The finished writer varied that byte in 19,572 of 66,740 rows at normal speed. The existing player used a fixed random depth of 0.012. We compared it with a depth of `0.20 * code / 255`, keeping the player’s own interpolation, smoothing, draw sequence and phase clock. At 18 this produces about 0.01412, so even the **constant** preview is affected. The table reports changes just after synthesis, before local and global gain. The dB reference is the sum of baseline energies across utterances in each set.

| Synthetic inputs / 合成条件 | Changed scores via preview / 変わった譜面 | Changed rows / 行 | Changed bytes / バイト | Playback only / 本発声だけ | Preview only / 仮鳴らしだけ | Interaction / 交互作用 |
|---|---:|---:|---:|---:|---:|---:|
| Normal, 232 utterances | 230 | 3,657 | 14,803 | −53.19 dB | −42.39 dB | −97.50 dB |
| 1.15×, 32 utterances | 31 | 518 | 1,836 | −53.30 dB | −43.14 dB | −99.78 dB |

The playback-only switch left all scores unchanged. The preview switch changed only bytes 4 through 31 in the finished scores. In the normal set, the RMS of the preview-only change was 3.47 times that of the playback-only change. Both changes were small relative to the baseline signal. A downstream operation can magnify an integer change at a zero boundary. In one example two versions of a single field went from 0 and 1 to 0 and 11. Swapping that final byte alone added no peak under the [local detector](peaks.py).

With the neutral control above, toggling just the preview left the score and waveform unchanged on all 264 inputs. Toggling playback still affected voiced samples. For the 232 normal utterances, we counted signed 16-bit PCM values that differed in the unvoiced part of the original score.

| Level processing / 音量調整 | Changed unvoiced samples / 変わった無声のサンプル数 | Maximum difference in PCM counts / 最大差 |
|---|---:|---:|
| Both controls free / 通常 | 116,010 | 3 |
| Hold final gain / 全体音量を固定 | 23,065 | 2 |
| Hold final and local gains / 全体と局所を固定 | 0 | 0 |

We aligned the untrimmed clocks before counting the common portion. The leading cut shifted in one normal utterance by 65 samples. This is an offline attribution test on one voice. There are 231 distinct texts in the normal set. The faster set uses 32 separate texts, so this comparison does not isolate speed. Counts are sensitive to quantization. Neither a preference nor the audibility of a particular difference follows from these measurements.

日本語の合成例で、仮鳴らしでは全行に18が書かれ、通常の最終譜面では66,740行中19,572行が18から動いた。従来の乱数の深さ0.012を `0.20 × 欄の値 ÷ 255` に置き換えると、18でも約0.01412になる。同じ乱数と時計を使って仮鳴らしと本発声を別々に切り替えた。上表の dB は局所音量調整の前、変更前の合成波形の総エネルギーを基準にした値。

本発声だけの切り替えでは全譜面が一致した。仮鳴らしを切り替えると、完成した譜面の4〜31番だけに差が出た。通常速度での波形差の実効値は、本発声だけを変えた場合の3.47倍。差の絶対量は小さい。ある値が0か1かの違いを、後段が0か11かに広げた例もあった。この1バイトだけを交換しても、局所的な山は増えなかった。

18で従来と同じ深さになる対照では、仮鳴らしだけを変えても264発話すべてで譜面と波形が一致した。本発声の有声部分を変えると、後の音量制御を通じて無声部分にも差が及ぶ。下表は元の時計をそろえ、両方に残った区間を比較した。通常の1発話で先頭の切り出しが65サンプル動いた。通常232発話には同じ文が1組ある。早口32発話には別の32文を使ったため、速度だけの差は求められない。一つの合成音声について、値が伝わる経路を確かめた実験。聴感や声の好みは検査していない。
