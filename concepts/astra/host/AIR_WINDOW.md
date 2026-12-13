# Two timing fractions on continuous signals / 連続音で前半比を二つに分ける

The [isolated test](band_order.py) gave one timing byte a new meaning. On continuous speech, changing that byte can affect neighbouring rows because the noise windows overlap. Here we retain byte 2. A second, experimental byte stores the first-half energy share of each band, with four bits per share. It occupies byte 4 only in complete, unvoiced rows where that byte was originally zero. Each row still has 52 bytes.

元の前半比を変えると、雑音の窓が重なる隣の行にも影響する。そこで `m[2]` は残し、無声で使っていなかった `m[4]` の上位4ビットに低域、下位4ビットに高域の前半比を仮置きした。対象の欄が既に使われていたら実験を止める。1行は52バイトのまま。

**Keep these rows in memory.** The prototype has no file identifier or interoperability contract. It changes no default codec, resolver or broadcast settings. The code uses the input recording for analysis. Generating these cues from text remains a separate problem.

**別解釈の譜面はメモリ内だけで使う。** 新しい識別子や互換性は定めていない。原音がある往復実験であり、文章からの推定は今後の課題。

## Run / 試す

From this folder with Python 3.11+, NumPy and SciPy

    python3 -m unittest -v test_air_window

[air_window.py](air_window.py) accepts the original waveform for the writer. For the reader, supply the same-length noise stem from the ordinary render, before mixing and final gain. Both arrays are 24 kHz mono floats in full-scale units. `rows` is the original N × 52 array of unsigned bytes.

```python
from air_window import mark, redistribute

marked = mark(source, rows)
unchanged, mask = redistribute(air, marked, strength=0)
half, _ = redistribute(air, marked, strength=0.5)
full, _ = redistribute(air, marked)
opposite, _ = redistribute(air, marked, strength=0.5, reverse=True)
```

- Split at 2.2 kHz with the lab filter. Use the first 5 ms of a 10 ms row as a fraction of its energy, separately in each band.
- The reader needs five consecutive unvoiced rows. Only the middle row can change. Both noise bands in that row must exceed −60 dBFS. Partial final rows stay unchanged.
- Move each fraction towards the decoded target. A half step interpolates the fractions. Preserve the endpoint samples of every 5 ms interval. Inside each half, taper over 12 samples, cap gain at two and solve for the closest feasible energy split. Each band keeps its total energy before recombination.
- Check the output again after mixing and gain control. A new global peak can still change samples outside the mask.

入力は24 kHzモノラル、フルスケール基準の浮動小数点配列。書き込みに原音、読み出しに合成した雑音の成分を使う。雑音の2帯域とも −60 dBFSを超え、無声が前後各2行続く場合だけ動かす。5 msごとの両端を固定し、12サンプルかけて内側の倍率に移る。倍率は最大2倍。再合成の直前まで、各帯域の10 msのエネルギー合計を保つ。最後に音量調整で対象外まで変わらなかったか確認する。

## What changed / どこが変わったか

Offline checks used the Python codec at `f53cc18`. The MC sources were synthesized with the local `762503f` code and then re-encoded. The table counts complete unvoiced rows in which at least one band missed the original first-half share by more than 20 percentage points. Both source bands had to exceed −60 dBFS. The measurement includes eligible and protected rows. A lower count means closer timing by this specific test.

| Signal group / 素材 | Rows scored | Original | Full | Half | Half reversed |
|---|---:|---:|---:|---:|---:|
| First development clip | 416 | 169 | 116 | 123 | 209 |
| Second development clip | 458 | 206 | 95 | 113 | 260 |
| Five other clips | 47 | 14 | 12 | 12 | 18 |
| MC · 232 utterances | 6,494 | 2,006 | 1,053 | 1,295 | 3,072 |
| Additional 32 texts | 1,053 | 339 | 209 | 241 | 490 |
| Same 32 at 1.15× | 934 | 283 | 182 | 207 | 394 |

表は原音の2帯域とも −60 dBFS超の無声行が対象。保護した行も含め、低域か高域の前半比が20ポイントを超えて外れた行を数えた。司会の232発話は保存済みの読み上げ波形を再符号化した。半分だけ動かすと193発話で減少、39発話は同数。全量を動かすと204発話で減少、28発話は同数。別の32文の2速度は同じ文章を使った。

### Why compare positions? / なぜ発生位置も照合するか

On the 232 utterances, 3,997 rows were eligible for adjustment. A full step removed 23 high-band excesses and introduced five, plus four new shortfalls. All nine new flags were in the first 5 ms of their row. Repeating just the marked row reproduced nine. Restoring just that row removed all nine. Even with unquantized timing, five remained.

The half step removed 18 excesses and introduced no new excesses or shortfalls in this set. Excess windows went from 454 to 436. Existing shortfalls remained at seven. The grouped reference alarms went from 432 to 417. No samples outside the mask changed in this condition. The two extra speeds each produced one new excess at full strength and none at half strength.

For these 5 ms checks use [mimi.py](../mimi.py) above 3 kHz. Excess requires an output above −60 dBFS and more than 9 dB above the reference. Shortfall means the reference exceeds −60 dBFS and the output is more than 6 dB below it. Report excess and shortfall separately. Count individual windows before grouping.

司会232発話で処理対象は3,997行。3 kHz超の音を5 msごとに測り、出力が −60 dBFS超かつ原音より9 dBを超えて大きい所を超過、原音が −60 dBFS超かつ出力が原音より6 dBを超えて小さい所を不足とした。

全量では超過23枠が消え、新たな超過5枠と不足4枠が出た。9枠とも各行の前半。その行だけ動かすと再現し、その行だけ戻すと消えた。丸めをなくしても5枠は残った。半分では超過が454から436に減り、元からの不足7枠は残った。新しい超過・不足と、対象外のサンプルの変化はゼロ。近い時刻の超過をまとめた警報は432件から417件になった。

The half step was examined after seeing the nine cases. These are exploratory signals, with shared texts, a repeated codec and no new listener labels. The tests cover the implementation invariants using synthetic inputs. No recordings, utterance-level data or automatic acceptance rule are included here.

9枠を見てから半分の条件を調べた。指標の改善を、声が可愛くなった、異音が消えたという判定には使えない。合成した対照のテストのみを収録した。
