# 英語の破裂は母音の何ミリ秒前か

空港の[英会話](../DIALOGUE.md)を1行ごとに区切ると、Whisper tiny が gate を date と誤記する例があった。これをきっかけに有声破裂音を調べた。従来の合成器は B、D、G でいずれも母音の2フレーム前に破裂を置く。英語の語頭で破裂から次の母音までの長さを変えたら、同じ文の認識誤りが減るかを試す。

## 観測

CMU ARCTIC の SLT と BDL。辞書と英語の発声計画を参照ラベルに照合し、同じ語内で語頭の破裂音とそれに続く母音が両方一致し、間に休止がない組を拾う。24 ms 未満の子音、30 ms 未満の母音は除く。16 kHz の録音に10 ms の Hann 窓を1 ms ごとに当て、1〜7 kHz のパワーを dB に変換。母音開始の55 ms 前から4 ms 後までの範囲で、8 ms 前の値に0.65を掛けて引いた量が最大になる点を探す。子音の開始から8 ms に満たない位置は検索しない。引く値は検索窓の最大値から40 dB 下で下限を設ける。

自動ラベル上の母音開始から検出点を引いた時間の中央値。声帯振動の開始時刻を検出する VOT の測定とは異なる。検出対象には近くの別の音や母音の立ち上がりが入る可能性がある。以下は1話者ずつ同じ文を読む計2話者の合算。

| 音 | 学習 a0001–0320 件 | 中央値 ms | 開発 a0321–0400 件 | 中央値 ms | 合成での目標フレーム数 |
|---|---:|---:|---:|---:|---:|
| B | 207 | 3 | 56 | 2 | 1 |
| D | 126 | 8 | 41 | 7 | 1 |
| G | 65 | 25 | 16 | 26.5 | 3 |
| P | 82 | 36 | 20 | 41 | 4 |
| T | 112 | 44.5 | 15 | 37 | 4 |
| K | 135 | 42 | 38 | 38 | 4 |

10 ms 単位に丸めた学習値を、閉鎖と破裂を各1フレーム以上残す範囲に制限する。対象は単語の先頭にある6音のうち、直後が同じ語の母音のときだけ。破裂は1回。残りの閉鎖・呼気の配分だけが変わる。語中、語末、子音連続、破擦音は従来どおり。値が入っているときは音の記録の `rhythm.release` に件数、実測中央値、採用フレーム数を残す。

## 事前に決めた比較

未使用の b0261–0340 共通80文をすべて合成し、条件間で同じ英文、声、音素、音素境界、総尺であることを確認する。両方とも[50音の響き](CONTRAST.md)と[句長を保った時間配分](CLOCK.md)を使用。対照は従来の破裂位置、試験側は上記の実測表を追加。処理の有無による選別はしない。文の重複チェック、2認識器、採点、区間推定は[時間変化の試験](CONTOUR.md)と同じ。聴感、子音ごとの因果、自然さの判定は別に必要。

| ファイル | SHA-256 |
|---|---|
| stops.json | d52a6ebdec18008f168d2bd901c61603db875bbd8bdbd43725bd5eb5677aa139 |
| clocks/clock-12.json | bb9324269bb53d19f8bbcbcad65077f88e6ac0d8dc361048c83ca551c215e67b |
| landmarks/clock.json | 45fe2fcd2051118466e19a881c3c226bdadacf41fa94fa0d52b62ea606e59d04 |

## 再現

D、W、V は[時間配分](CLOCK.md)と同じ。D の下にランドマーク用の新規ディレクトリを用意する。

```sh
t=concepts/genesis/english/tour
mkdir "$D/landmarks"
python3 "$t/stop_study.py" "$D" "$D/landmarks/train.json"
python3 "$t/stop_study.py" "$D" "$D/landmarks/dev.json" --part dev
python3 "$t/stop_study.py" "$D" "$D/landmarks/clock.json" --clock "$D/clocks/clock-12.json"
python3 "$t/readback.py" split-stops "$D"
for mode in fixed release; do
  python3 "$t/readback.py" render "$D" stops "$mode"
done
for mode in fixed release; do
  python3 "$t/readback.py" listen "$D" stops "$mode" w "$W"
  python3 "$t/readback.py" listen "$D" stops "$mode" v "$V"
done
python3 "$t/paired.py" "$D" stops release --base fixed
```
