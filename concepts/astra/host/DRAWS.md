# The last row can change the first vowel / 語尾の編集が最初の母音を変える

[draws.rs](draws.rs) keeps the random sequence comparable across a pair of renders. This matters when a noise layer consumes a block of draws only for active rows and a later voice layer continues from the same generator. The last noise row can move the starting point for the first voiced sample. An early change can shift all subsequent noise phases. Resetting only the voice generator fixes the first problem.

[draws.rs](draws.rs) は一か所の編集を調べるために、変更前の乱数の位置を保存する実験用コード。雑音を先に全部作り、残った乱数列で声の揺らぎを作る実装では、語尾の雑音が有効になるだけで、冒頭の声に使う乱数もずれる。冒頭を編集した場合は後続の雑音の位相もずれる。揺らぎ用の乱数を分けるだけで止まるのは前者。

## Reproduce the invariant / 不変条件のテスト

```sh
rustc --edition=2021 --test draws.rs -o draws_test
./draws_test
```

Use the **reference** noise activity mask, one bit per row. Precompute it before editing. Keep the durations and frame indices fixed. For every active reference row the primary generator advances a full block, even if that row is now silent. For each silent reference row a separately seeded generator advances one block. It supplies noise for insertions. The original generator continues into the next layer at its old position. The tests exhaust all 1,024 combinations of two five-row masks and check actual draw indices.

```rust
let mut tape = draws::Draws::new(primary, spare);
for (was_on, is_on) in reference_mask.iter().zip(&trial_mask) {
    let bins: Option<[f64; 255]> =
        tape.block(*was_on, *is_on, |rng| rng.next_unit());
    // Render this row from bins when present.
}
let mut amplitude_generator = tape.finish();
```

This fragment assumes equally long masks and a user-supplied generator with a one-draw `next_unit` method. Ensure the callback depends only on the supplied generator and consumes one draw. The spare stream must have a distinct seed. This isolates a fixed-length edit. It does not synchronize other random choices, a new pitch clock or changed durations.

編集前の各行に雑音があるかを1ビットで記録する。元々有効な行では、消音しても元の系列を1行分進める。元々無音の行では別の種の予備系列を進め、挿入があればその値を使う。最後に元の系列を取り出せば、振幅の揺らぎを従来と同じ位置で開始できる。テストでは5行の変更前と変更後の全1,024通りで、乱数の位置を確認する。

使用例は同じ長さの2つのマスクと、渡された生成器だけを1回進めるメソッドを仮定する。発声の長さや音高の時計が変わった場合、別の乱数源を使った場合の整合は保証しない。

## One-byte challenge / 1バイトの試験

In a Japanese text renderer an air row is active when any of 12 magnitude bytes is nonzero. Each active 10 ms row consumes 255 draws. After the entire air layer, the same generator controls amplitude variations of the voiced layer. Using a fixed duration and score, we changed only the lowest noise byte from 0 to 1 in the first or last silent row, after calibration. The interior excludes 30 ms at both ends. The counts below refer to float32 samples right after synthesis, before level processing and trimming. Each row compares its own edited and unedited pair.

日本語合成の例では、雑音12欄のどれかがゼロを超えた行だけが乱数を255個使う。雑音の合成が終わってから、同じ生成器を有声部の振幅の揺らぎに使う。仮鳴らしを含む譜面作成が終わったところで、先頭または末尾の無音行で一番低い雑音の欄だけを0から1に変更した。両端30 msを除き、音量調整と先頭の切り出し前の単精度のサンプルを、各方式の編集前後で比較した。

| Intervention / 介入 | Interior samples changed in 232 renders / 通常 | In 32 other texts at 1.15× / 早口 |
|---|---:|---:|
| Last row, shared generator / 末尾・共用 | 7,815,190 | 1,222,448 |
| Same last row, 1 to 2 / 同じ末尾で1から2 | 0 | 0 |
| Last row, separate voice generator / 末尾・揺らぎを独立 | 0 | 0 |
| First row, shared generator / 冒頭・共用 | 9,749,155 | 1,506,360 |
| First row, separate voice generator / 冒頭・揺らぎを独立 | 9,748,315 | 1,505,760 |
| First row, separate voice generator and fixed slots / 冒頭・独立と行ごとの予約 | 0 | 0 |

After the last-row edit the interior noise stem was identical. Only voiced rows changed. In a second control we kept the score untouched and discarded 255 draws immediately before the voiced layer. The resulting interior matched the last-row edit sample for sample on all 264 inputs. The normal-speed RMS change was −41.63 dB relative to the original interior. A change of one least significant bit counts. Neither this energy nor the count measures audibility.

Using distinct streams and reserving all rows changed the original signal even before editing on all 264 inputs. To preserve the baseline during research, the paired instrument above advances the primary generator only on the original active rows.

末尾を0から1に変えたとき、両端を除いた雑音成分は完全に一致し、差は有声行だけに出た。譜面を変えず、声の揺らぎを作る直前に乱数を255個捨てた対照は、全264発話で末尾の編集と同じ内部波形になった。通常速度の差分の実効値は変更前の内部の波形比で −41.63 dB。最小ビットだけの差も1と数える。聴感上の差の大きさは分からない。

空の行にも乱数を割り当てて揺らぎを独立させると、編集を入れる前の波形まで264発話すべてで変わった。上の比較用コードは、元の有効行に限って元の乱数を進め、変更前の出力を保存する。

## Paired deletion and a real score pass / 削除と実際の補正

The paired implementation reproduced the unedited 16-bit PCM on all 264 inputs. We silenced the active noise row nearest the centre of each score. A row uses a 20 ms window, and its neighbours can react through edge tapering. Excluding the union of those three windows (40 ms), ordinary deletion changed 8,598,201 samples at normal speed and 1,351,543 in the faster set. Paired deletion changed zero samples outside the union and changed samples inside it on every input. This check precedes level processing.

A real voicing pass turned off 162 noise rows in 88 of 232 utterances, plus 21 in 12 of 32 faster ones. We rendered its **same output score** with the current draw order, then the input mask. In 55 normal and 10 faster utterances a raw sample differed **before** the first affected window or its neighbours. The noise stem was unchanged on that prefix. The effect can be isolated in the voiced layer.

| Input / 素材 | Local peaks before the pass / 補正前 | After, current order / 通常の順 | After, original mask / 位置を保存 |
|---|---:|---:|---:|
| First 24, plain synthesis | 40 | 5 | 6 |
| All 232, plain synthesis | 594 | 91 | 83 |
| Other 32 at 1.15×, plain synthesis | 105 | 16 | 17 |
| All 232, usual synthesis | 593 | 98 | 92 |
| Other 32 at 1.15×, usual synthesis | 104 | 15 | 17 |

Plain synthesis disables the noise edge taper and upper harmonic phase variation. Both use the [same detector](peaks.py) before level processing. A large reduction survives the control. Smaller differences can change direction. The first 24 belong to the normal set of 232 utterances (231 distinct texts). The faster set contains separate texts. These counts do not establish a perceptual improvement, nor do they justify selecting a seed by how few peaks it happens to produce.

変更前の有効行を予約した実装で、未編集の最終16ビットPCMは全264発話で元と一致した。中央に最も近い雑音ありの1行を消すと、従来はその窓と両隣の窓の範囲（合計40 ms）を外しても、通常8,598,201、早口1,351,543サンプルに差が生じた。予約すると外側は両方0。内側は全発話で変わった。ここでは音量調整前を調べた。

実際の声色の補正で、通常232発話中88発話の162行、早口32発話中12発話の21行から雑音が消えた。補正後の同じ譜面で乱数順だけを変えると、通常55発話と早口10発話で、最初に有効性が変わった窓と隣接窓より前にも差が出た。この区間では雑音の波形は一致していた。

表の plain は雑音の端処理と上の倍音の位相変動を外した検査条件、usual は通常の合成条件。いずれも音量調整前の3.5〜8 kHzの局所的な山を数えた。先頭24発話は通常232発話の一部。早口32発話には別の文を使った。大幅な減少は残るが、件数の小差は乱数の位置で増減する。聴感が改善したか、どの種の音が好ましいかは未検証。
