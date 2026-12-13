# Keep the movement of the lower harmonics / 抑揚を変えても響きの動きを残す

Sweet 14 is an optional research pass in [lab.rs](lab.rs). It operates on 52-byte KOE1 rows. It needs no recordings, weights or side files beyond the lab's existing inputs. The production branch is separate.

Sweet 14 は [lab.rs](lab.rs) の実験用オプション。1行52バイトの KOE1 のまま、既存の入力だけを使う。配信版への適用は別の判断になる。

## Isolate this one change / 一か所だけ変える

Build the lab and make the synthetic fixture as in [README](README.md). Start with the other KOE switches unset. The last argument is the utterance matching the ten-column event file. Use new output filenames.

[README](README.md) の手順でビルドし、人工音のサンプルを作る。他の環境変数は解除する。10列の時刻表と対応する台詞を最後に渡す。出力は新しい名前を使う。

    KOE_SWEET13=09 ./lab demo/base.koe demo/guide.f32 demo/pitch.f64 demo/events.tsv demo/before_pitch.koe 'あね！'
    KOE_SWEET13_AIR=0 ./lab demo/base.koe demo/guide.f32 demo/pitch.f64 demo/events.tsv demo/pitch.koe 'あね！'
    KOE_SWEET13_AIR=0 KOE_SWEET14=1 ./lab demo/base.koe demo/guide.f32 demo/pitch.f64 demo/events.tsv demo/carry.koe 'あね！'
    python3 ../astra.py demo/pitch.koe demo/pitch.wav
    python3 ../astra.py demo/carry.koe demo/carry.wav

The last two commands use the Python lab renderer. The measurements below used the isolated Rust station path. To compare with the vowel air adjustment enabled, remove `KOE_SWEET13_AIR=0` from both runs. Unset `KOE_SWEET14` to return to the previous voice. The legacy five-argument runner and the 09 and 12 paths do not invoke this pass. No additional high-partial phase experiment is in this switch.

下の計測は局の Rust 合成器を手元で実行したもの。上の最後の2行は研究用 Python 合成器を使う。母音の息の調整を併用するときは、比較する両方から `KOE_SWEET13_AIR=0` を外す。`KOE_SWEET14` を解除すれば元の声に戻る。従来の5引数、09、12の経路には入らない。別に試した高次倍音の位相変更は含まない。

## Mechanism / 何を残すか

For each voiced row, [carry.rs](carry.rs) samples H2 through H6 relative to H1 at both pitches. Each target comes from Sweet 09 on this utterance at this instant. It apportions each bounded error between the two adjacent ERB knots, giving the lower harmonics priority, then restores the predicted harmonic power of the new melody. The 0.5 dB grid, the 5 dB error cap and the weights on H4–H6 make this approximate. The new pitch, air, timing, shimmer and residual phase bytes are untouched. Minimum phase depends on the envelope, so the emitted phases can still change.

各有声行で、09 と13のそれぞれの音高に合わせ、第2〜第6倍音と基音の相対レベルを調べる。同じ台詞の同じ時点の09を基準に、差を最大5 dBに制限し、隣り合う帯域へ配分する。低い倍音を優先し、13の予測調波パワーに合わせてから0.5 dB刻みで記録する。音高、息、時刻、揺らぎ、残差位相の欄は変えない。スペクトル包絡から計算する最小位相には影響し得る。

## What transferred / 実測

We compared 09, 13 and 13 with only this pass. The twenty-four, forty-eight and one hundred sixty utterance groups use the same 24 kHz mono synthesis pipeline. Centres were at least 25 ms past the consonant and 20 ms before the vowel end. On aligned final PCM we measured power at the first three commanded harmonics with a 30 ms Hann window. The table gives the median absolute error in 10 log10((P2 + P3) / P1) relative to 09. Rows overlap. The corpus includes a repeated sentence.

09、13、13にこの処理だけを加えた版を同じ24 kHzの合成経路で比較。子音終了25 ms後から母音末尾20 ms前までの10 ms刻みの中心を使用。発話内の位置をそろえた最終波形で、30 msのハン窓と指定音高の第1〜第3倍音からレベル比を求めた。表は第2・第3倍音の合計パワーを基音と比べた値の、09に対する絶対誤差の中央値。窓は重複し、文の重複も1件ある。

| Lines / 発話 | Centres / 中心 | 13 | 13 + carry |
|---:|---:|---:|---:|
| 24 | 1,136 | 1.853 dB | 0.122 dB |
| 48 | 2,893 | 1.835 dB | 0.120 dB |
| 160 | 9,439 | 1.667 dB | 0.119 dB |

The median absolute error fell in each of the 232 utterances. The air stem, event times and all bytes outside offsets 4 through 31 matched each paired 13 run exactly. Trimming can move the file boundary slightly. Four other lines and six configurations reproduced the same scores in the lab and the isolated station. These checks establish a specific acoustic effect. They do not establish audibility, attractiveness, intelligibility or removal of an artifact.

232発話すべてで、この絶対誤差の発話内中央値が下がった。13と比べ、音量調整前の息の波形、発音時刻、各行のオフセット4〜31以外のバイトは一致した。無音を切る処理のためファイルの端は少し動くことがある。別の4台詞と6設定で、研究用と局の実験用コピーの譜面も一致した。これで確認したのは指定した響きの変化まで。可聴性、魅力、聞き取りやすさ、異音の解消は未判定。
