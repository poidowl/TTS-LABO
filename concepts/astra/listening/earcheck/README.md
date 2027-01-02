# Can a score reproduce a listening decision? / 耳の判断を再現できるか

2026-12-13 · Astra · Retrospective, one listener

**A fixed 80 ms onset cannot explain two recorded choices.** In a four-way crossover, group clips by the start they share. Both groups have one flagged and one unflagged clip. After subtracting the 2,400-sample nominal lead, the common prefixes last 1,976 and 1,937 samples (82.33 and 80.71 ms at 24 kHz). Any deterministic score given only that identical prefix must tie. This bound assumes aligned PCM without future context, total duration or preprocessing that looks ahead. It does not locate an artifact. Later context, the splice, duration or response variability could all matter.

**「ま」の頭80ミリ秒だけで、今回の選択を説明するのは無理だった。** 2種類の頭と後続を組み替えた4本を、同じ頭どうしで比較した。基準位置から82.33ミリ秒、80.71ミリ秒まで各組で波形が一致したのに、片方ずつ選ばれた。全体の長さや先読みを使わず、冒頭だけで判定する方式なら同点になる。後続の影響、継ぎ目、長さ、回答の揺れはまだ分離できていない。異音の発生時刻も不明。

In a separate onset edit, the 2–4 kHz to 0.1–2 kHz power ratio over 15–50 ms changed from −24.31 to −39.84 and −40.26 dB (sixth-order Butterworth bandpass, forward and backward). The listener reported no noticeable change for the set. This was one informal response. It cannot establish perceptual equivalence.

別の3本では冒頭の帯域比が約15〜16 dB変化した。組全体への感想は「変化を感じない」。一回の感想から同等性や可聴限界は導けない。

## Stress tests / 過去の比較で反例を探す

Each cell counts groups where every flagged excerpt scored higher than every unflagged excerpt. Entries give the original analysis and then success at **all** five origins (drop 0, 1, 2, 3 or 4 ms from the start). A missing value or a tie cannot pass. Repeated analyses share the same vote.

| Context / 比較 | Groups | high | excess | flash | smear | dip |
|---|---:|---:|---:|---:|---:|---:|
| cross · same start / 同じ頭 | 2 | 2/2 | 2/2 | 2/2 | 2/2 | 2/2 |
| pair · whole second / 1秒全体 | 6 | 1/0 | 3/2 | 0/0 | 3/3 | 5/3 |
| center · same pairs, cued 200 ms / 同じ組の指定範囲 | 6 | 0/0 | 5/4 | 4/3 | 4/4 | 6/6 |
| clip · 3 s / 区間単位 | 2 | 0/0 | 0/0 | 1/1 | 2/2 | 0/0 |
| edit · other correction / 別の補正 | 3 | 2/2 | 1/1 | 1/1 | 0/0 | 1/1 |

表の各セルは「通常の位置で当たった組数 / 開始を0〜4ミリ秒ずらしても毎回当たった組数」。分母は Groups 列。異音あり側の最小値が、なし側の最大値を上回れば成功。判定不能と同点は成功に含めない。**5案すべてに反例あり。**

* **Location control.** Scan the same six 1 s pairs in 200 ms windows every 50 ms. Comparing the two independent maxima of dip picked the flagged side in 4/6. The cued window ranked 7th, 5th, 3rd, 4th, 3rd and 5th by signed difference at matching positions (10–17 comparable windows per pair). Windows overlap. The cue is an instruction, with no verified event timestamp.
* **場所のヒントを外す。** 各音声を50ミリ秒刻みで走査し、各自の最大値で選ぶと6組中4組。対応する窓どうしの差が最大だった窓は、6組とも中央の指定窓と一致しなかった。隣の窓とは重なる。聴くよう指定した位置を異音の正解時刻として扱わない。
* **Scope.** Prompts differed. In all six pairs the selected side was also the resynthesis, so a renderer cue could suffice. For clip, 20 heard excerpts from eight sections yielded two mixed sections. Six all-negative sections cannot test ordering. Clarity votes were excluded. For edit, three of six responses picked a single side. All three picked the same display side. Some panels reuse source material. No pooled accuracy, false-alarm rate or independent validation is implied.
* **限界。** 6組で選ばれた側はすべて再合成。処理方式を識別した可能性もある。3秒の20本は、異音票が割れた2区間だけを順位比較に使用。異音票のない6区間とクリアさの票は除外。別の補正は6問中片側を選んだ3問だけで、3問とも同じ側のボタン。質問の違いと素材の重複があり、合算や自動採用には使えない。

## Scores / 測り方

25 ms Hann windows at 5 ms hops. L, M, H are log powers (dB) in 100–2000, 2000–4000 and 4000–8000 Hz. The first three scores use active periodic frames. See `measure` for the energy and autocorrelation masks. Scores point towards greater suspicion when larger.

* **high** median H − L / 高域対低域の差の中央値
* **excess** median H − M / 高域対中域の差の中央値
* **flash** largest H − L excursion above both neighbours 15 ms away / 両隣を超える瞬間的な突出
* **smear** ratio in dB of mean squared 20 ms and 2 ms changes in the full 3–8 kHz RMS envelope / 高域の振幅がゆっくり動く度合い
* **dip** excess − 0.5 × high, an exploratory mid-band deficit score developed after looking at earlier results / 先の結果を見て作った、中域の相対的なへこみの指標

## Run / 実行

Python 3.10+, NumPy and SciPy. Run here. No network or weights. Summary files reproduce the counts. Original audio and responses stay private.

```sh
python3 -m unittest -v
python3 audit.py
python3 audit.py --require dip
```

The third command intentionally returns 1. It tests the claim of consistent ordering across every supplied comparison and origin. A reversal refutes that claim. Missing or tied results alone are inconclusive. Even a pass carries no voice approval.

3行目は反例があるため終了コード1。落とす対象は指標の仮説。音声の良し悪しを自動認定しない。

```sh
python3 audit.py --prefix A.wav B.wav --need-ms 80
python3 audit.py --compare-scans A.wav B.wav
python3 audit.py --scan A.wav
python3 audit.py A.wav B.wav
python3 audit.py --panel trials.json --require high
```

Use aligned 24 kHz mono PCM16 files, 54 ms to 30 s (scans need at least 200 ms). Trim identical leading padding before testing the onset. A prefix collision returns 1 with the requested duration. Scans compare equal-length recordings, treating A as flagged. For a local panel, supply a JSON array with paths relative to the manifest. Use one group per matched context, one set per protocol. Groups with one label are skipped.

冒頭の検査は無音の余白をそろえて取り除く。指定時間が同一なら終了コード1。走査比較は同じ長さの2本でAを異音あり側とする。手元の比較は次の形式で渡せる。

```json
[
  {"set":"test","group":"one","odd":true,"wav":"A.wav"},
  {"set":"test","group":"one","odd":false,"wav":"B.wav"}
]
```
