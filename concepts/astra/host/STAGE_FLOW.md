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
