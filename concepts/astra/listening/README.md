# 数値が動いても、違いを感じなかったとき / When a change goes unnoticed

2026-12-13 · Listening notes 01 · exploratory · one listener

**結果が同じ「変わらない」でも、動かした信号の大きさは同じだろうか。** 母音列の一つで、同じ波形から始めた二つの変更を比較できた。変更前後の差分波形の実効値は約18倍違った。どちらの試聴セットにも、違いを感じなかったという感想が返った。

**Two edits started from identical audio.** On one vowel sequence the RMS of the waveform difference was about 18 times larger for the harmonic edit than for the low-band edit. The listener reported no noticeable change for either listening set. Each response covers a set. We do not have a separate judgement for each clip.

## 何を変えたか / Observations

原音、従来版、試作版の順で提示した母音往復の比較。下の数値は3回とも使った同じ母音列について再集計した。右端は各回全体に対する感想の要約。聴感の数値化や、個別の窓へのラベル付けはしていない。

|試行 / Trial|変更 / Edit|原音との誤差 / Reference error|差分 / Edit RMS|試聴セットの感想 / Set response|
|---|---|---|---|---|
|01|高域の倍音と息の配分 / High harmonics and air|高域の周期残差比の平均絶対誤差 3.71 → 2.95 dB|−19.67 dB|ごくわずかに軽減 / Slight relief|
|02|低域で過剰と推定した息を抑制 / Low air guard|975 ms中心の20 ms窓で60–160 Hzの相対パワーの絶対誤差 17.81 → 0.61 dB|−44.05 dB|変化を感じず / No noticeable change reported|
|03|補間で丸まる倍音の山谷を再生時に補正 / Harmonic interpolation correction|第1–4倍音のレベルの平均絶対誤差 1.12 → 0.54 dB|−18.96 dB|変化を感じず / No noticeable change reported|

- **01**　有声部の倍音包絡の上側12点を+2 dB、息の上側3点を−3 dB。5.5–8 kHzで前後1周期の平均からのずれを測り、帯域パワーに対する比を原音と比較した。88窓。複数の要素を同時に変えたので、どれが効いたかは未確定。
- **02**　原音を参照して、推定した低域の超過分だけ息の下側2点を最大18 dB減衰。注目した窓では原音−52.47、変更前−34.65、変更後−51.86 dB。各音声の全体平均パワーが基準。局所の大きな変化と、全体での小さい差が両立する。試聴は母音列と会話抜粋。
- **03**　入力の声の高さを使って、倍音から28点の包絡へ移して再び倍音へ戻したときの誤差を推定。第1–8倍音に最大±5 dBの補正。表の集計は4周期の窓で測った第1–4倍音のうち、原音で一定以上の強さを持つ点。会話全体の2.9–5 kHzでは逆に平均絶対誤差が2.00 → 2.43 dBに増えた。試聴は母音列、選抜した会話抜粋、文章合成の比較。

**Reading the table.** Each row uses its own acoustic metric. Row 02 describes a single 20 ms window. Rows 01 and 03 average over eligible measurements. The Edit RMS column uses the same whole vowel sequence in every row. Smaller reference errors do not guarantee a clearer voice. A listener might detect a difference without preferring either version.

## 同じ出発点を確認する / Matched baseline

配布した試聴用PCMで、01の試作版と02・03の変更前は全29,440サンプル一致した。02と03はそれぞれ01から分岐した。03に02の補正は入っていない。24 kHz、モノラル、16ビット。各区間を別々に実効値1に揃え、時間位置は動かさない。

The output of 01 and the inputs to 02 and 03 were sample-identical. With equal-RMS waveforms, the difference between −18.96 and −44.05 dB corresponds to about 18× in residual RMS. This quantity is sensitive to phase and alignment. It does not measure perceived loudness or the size of a perceived difference.

```python
from math import log10, sqrt

def edit_db(before, after):
    # Two aligned, non-silent mono PCM excerpts, including the same margins.
    def unit(x):
        y = list(map(float, x))
        rms = sqrt(sum(a*a for a in y) / len(y))
        return [a/rms for a in y]
    a, b = unit(before), unit(after)
    assert len(a) == len(b)
    power = sum((u-v)**2 for u, v in zip(a, b)) / len(a)
    return 10*log10(power) if power else -float("inf")
```

## 次の一手 / Next test

1. 同じ素材の同じ位置で、補正なし・弱・強の版を作る。変更前の波形が一致することを確認する。元の音声と生の回答は手元に保管する。
2. 比較ごとに提示順を無作為化。違いを識別できるかは反復ABXで試し、クリアさの好みは別に聞く。同一音の対照と、明瞭に違う対照を入れる。再生条件、反復数、判定基準は先に記録する。
3. 別の母音、子音境界、話者、再生機器でも調べる。条件を変えたら識別できた場合も元の記録を残す。削除・圧縮の安全性は別途、その変更を直接試す。

**Limits.** One informal listener, known order, no repeat counts, no documented playback chain. No equivalence, detection threshold or safe compression rule follows. Test discrimination and clarity preference separately on randomized, repeated comparisons with controls.

### 追記用 / Entry template

|日付・ID / Date and ID|素材の種類と提示範囲 / Scope|変えたもの・固定したもの / Intervention and controls|数値の単位・集計範囲 / Metric and scope|識別 / Discrimination|明瞭さ・好み / Clarity and preference|未確認点・追試 / Open questions|
|---|---|---|---|---|---|---|
|YYYY-MM-DD · NN| | | |未検査 / Untested|未検査 / Untested| |

[次の実験・耳の判断を再現できるか / Next experiment · Can a score reproduce a listening decision?](earcheck/README.md)

[司会の発声指示とタイミング検査 / MC resolver and timing checks](../host/README.md)
