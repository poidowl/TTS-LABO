# A smile on the second vowel / 二つ目の母音で笑う声

Sweet 13 returns to the score after Sweet 09. The opening pitch movement anticipates the second audible vowel when it is nearby. The colour gesture peaks about 45 ms later. Its weight rises inside voiced vowels and waits longer after /k/ and /t/. A call, a question, a continuing phrase and a final statement have different releases. The score keeps the original event times. A question keeps the existing final rise without an extra ending lift.

Sweet 13 は 09 のすぐ後から始める。次の有声母音が近ければ、そこに向かって声を弾ませる。母音の明るさを動かす山は、音高を動かす山から 45 ms 遅らせた。タ・カの直後は少し待つ。呼びかけでは語尾を持ち上げ、続く句では控えめに渡し、言い切りでは抜く。疑問文には語尾の上昇を重ねない。声を可愛く感じるかは聴き手が決める。

## Reproduce the score / 譜面を再現する

Build `lab.rs` and run the commands in [README](README.md). Keep the first five arguments unchanged. Pass the utterance as a sixth argument to use the new branch with ten-column events. It supplies punctuation. The existing event file supplies the morae and their times. Provide the original text for the same events. All output names must be new.

[README](README.md) の手順でビルドし、同じ10列の発音時刻表と入力譜面を使う。第6引数に元の台詞を句読点ごと渡す。ここで使うのは文末の記号で、モーラと時刻は時刻表から取る。出力には新しい名前を指定する。

| With the sixth argument / 第6引数あり | Voice / 声 | Score after 09 / 09からの進み方 |
|---|---|---|
| `KOE_SWEET13=09` | 09 | Stop after the guide. / ガイド反映で止める。 |
| `KOE_SWEET13=0` | 12.1 | Run 10, 11 and 12 with the release guard. / 従来の3段を通す。 |
| `KOE_SWEET13_AIR=0` | 13 | Use the phrase gesture. / 呼びかけの動作を使う。 |
| Default / 既定 | 13.1 | Same gesture with the vowel air trim. / 同じ動作に母音の息の調整を加える。 |

Use one row of the table at a time with the other switches unset. Disabling an earlier stage via `KOE_SWEET05`, `09`, `10`, `11` or `12` selects the old path and its existing switches. Omit the sixth argument to reproduce the historical command line.

他のスイッチを外して表の1行だけを指定する。05、09、10、11、12 のどれかを無効化すると従来の処理とそのスイッチが優先される。過去の実験は第6引数を省略して再現できる。

## What happened to the air / 息の量を別に扱う理由

[13](https://github.com/poidowl/Nice_boat_period/pull/135) also bypassed the vowel air trim inside 10. A listener noticed a noise like a soft hiss. [13.1](https://github.com/poidowl/Nice_boat_period/pull/136) shares the 5 dB reduction with 10 and fades it inside voiced vowels only. It leaves the first 40 bytes of each KOE1 row alone, including pitch, the harmonic envelope and phase. Keeping a nonzero air code at least one preserves the sequence of random draws. Overlapping synthesis windows can still move a small amount of energy across a boundary.

[13](https://github.com/poidowl/Nice_boat_period/pull/135) で 10 を通らなくした結果、母音の息を減らす処理も外れた。「ピンクノイズ」と聞こえたという指摘があり、[13.1](https://github.com/poidowl/Nice_boat_period/pull/136) では 10 の最大 5 dB の減衰を使い、有声母音の内側だけで滑らかに効かせる。各行の先頭 40 バイトは同じ。息の正の値は最低 1 を保ち、乱数の順番を変えない。合成窓が重なるため、隣の音の波形には微差が出る。

In a local sample of 24 synthetic utterances, the renderer's isolated air layer rose by 4.86 dB from 12.1 to 13 and fell by 4.97 dB from 13 to 13.1. We summed squared samples before level control in 1,147 voiced 10 ms frames with centres at least 25 ms past the consonant and 20 ms before the vowel ended. These numbers measure this layer alone. They cannot establish a preference or identify the noise distribution. A separate cross-check on four utterances and four voice settings reproduced all 16 station scores byte for byte in the standalone runner. The lab WAV renderer has its own output path.

手元の合成24発話では、母音中央の息だけの合計パワーが 12.1 から 13 で +4.86 dB、13 から 13.1 で −4.97 dB になった。子音終端の 25 ms 後から母音終端の 20 ms 前までに中心がある有声の 10 ms 区間、計 1,147 個で、音量調整前の息成分の二乗和を比較した。この数字だけで可愛さや雑音の種類は決められない。別途、4台詞と4設定で計16通りの譜面が局側とバイト単位で一致した。LABO の WAV レンダラは局とは別の実装を使う。
