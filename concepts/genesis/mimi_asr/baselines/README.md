# 同じ録音を MIMI とニューラル認識器で聞く

数字は音素誤り率 PER。参照長に対する置換・脱落・挿入の合計で、小さいほどよい。100%を超えることもある。各群で入力は同じ。各機の課題と学習歴には差がある。

## TinyASR 日本語版との比較

[保存容量、音素誤り率、読み変換、雑音の影響](tinyasr/README.md) を測った。同じ gzip で MIMI 41.90 MB、TinyASR は音声区間判定込み40.70 MB。Common Voice 224本に人工雑音を加えたとき、MIMI の誤り率は12.06ポイント、TinyASR は表記別に2.22〜2.49ポイント上がった。

## 採点する読みが変わるとき

[同じ128文を二つの読みで採点した](DUAL.md)。人が付けた発音注釈なら MIMI R13 は464件、再試行ありの Whisper tiny は490件。台本の自動読みなら511件と500件。順位が入れ替わり、差の95%区間は両方とも0を含む。学習で聞いた話者一人の別録音に限る。

## 研究用の既定 R13 を含む再集計

| 録音 | R13 | Whisper tiny 温度0固定 | 同 再試行あり | HuBERT 音素 CTC | R13 対 再試行ありの勝・分・負 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Common Voice 予約 C | 30.011% | 48.932% | 20.982% | 6.332% | 46・16・162 |
| 同じ音声に人工雑音 10 dB | 42.076% | 86.787% | 30.898% | 8.555% | 52・20・152 |
| FLEURS 日本語 test の固定分 | 24.195% | 15.887% | 14.164% | 4.195% | 33・11・273 |

[録音単位の対応を取った再集計](paired13.csv) は R13 の誤り率から比較機を引いた差も載せた。正は R13 の負け。再試行ありとの95%区間は順に +6.702～+11.296、+8.140～+14.158、+9.051～+11.023 ポイント。単位は録音で復元抽出2万回、種122917。下の従来の比較とは差の向きが違う。R13 はこの3組で既に診断した後の方式で、これらを新規の検証とは数えない。初見の別の133本との比較は [第十三戦](../round13/README.md)。

Whisper の再試行で、長い挿入の影響が変わる。温度0で挿入が100件を超えた録音を事後に集計した。原版5本の誤りは2,302件から63件、10 dB 版9本は4,743件から252件、FLEURS 2本は662件から32件。残りの録音の総誤りの変化は順に +1、+16、−1 件。[内訳](tail.csv) は原因の診断用で、採点からは何も除いていない。音素を直接推定する HuBERT 音素 CTC も3組で最小の PER。単語の補完だけで説明できる差とは言えない。

[再試行の原版](original-retry-totals.csv) · [10 dB 版](mixed-retry-totals.csv) · [FLEURS](fleurs-retry-totals.csv)。下の数値は先行する R12 までの記録。

## R12 までの比較

| 録音 | 本数 | 参照音素 | R10 | R12 | Whisper tiny 温度0固定 | HuBERT 音素 CTC |
|---|---:|---:|---:|---:|---:|---:|
| 既出3群 | 72 | 3,672 | 22.086% | 20.153% | 8.578% | 3.404% |
| うち JSUT | 24 | 1,079 | 9.824% | 8.804% | 8.897% | 0.278% |
| Common Voice 22 予約 C | 224 | 8,007 | 31.085% | 30.011% | 48.932% | 6.332% |
| 同じ録音に人工雑音 10 dB | 224 | 8,007 | 43.200% | 42.113% | 86.787% | 8.555% |
| FLEURS 日本語 test の固定分 | 317 | 36,615 | 33.249% | 39.033% | 15.887% | 4.195% |

[既出3群の内訳と別の雑音試験](prior-totals.csv) · [予約 C の集計](original-totals.csv) · [予約 C の全件](original.csv) · [10 dB の集計](mixed-totals.csv) · [10 dB の全件](mixed.csv) · [FLEURS の集計](fleurs-totals.csv) · [FLEURS の全件](fleurs.csv)

- 予約 C で R12 は Whisper に50勝16分158敗。録音ごとの PER の中央値はそれぞれ25.947%と15.268%。Whisper は挿入2,569件のうち2,247件が5本に集中し、最も多い1本で872件。これらを外さずに集計した。総 PER が逆転しても通常の録音で勝るという結論は出ない。HuBERT に対しては3勝9分212敗。
- 雑音を加えた同じ224本では R12 は Whisper に57勝20分147敗。各録音での PER 中央値は41.043%と25.866%。Whisper の挿入4,953件のうち4,554件は1本100件超の9本に集中した。これも全件含めた。同じ話者、同じ発話に雑音を重ねた比較で、独立した追加224人ではない。
- [FLEURS で固定した317本](../fleurs/README.md) では R12 は Whisper に24勝8分285敗、HuBERT に3勝0分314敗。録音別の PER 中央値は順に R12 が25.806%、Whisper が13.333%、HuBERT が2.564%。Whisper の挿入1,620件中、100件を超える挿入があった2本の合計は573件。R12 の長い繰り返しも含め、全件をそのまま採点した。
- JSUT は学習と同じ話者。R12 は95件、Whisper は96件。各録音で比べると7勝4分13敗。1本での最大誤り数は順に9件と12件。JSUT の24本は未知の収録環境での比較にはならない。
- 誤り数は録音ごとに対応をつけた。勝敗は R12 側から見た誤りの少なさ。差は各行から R12 を引いたポイント数。区間は録音単位の対応を保つ再抽出2万回の95%区間。比較は探索的。参照は文字からの標準読みを含み、実際に発音された全音素を人が確定したものではない。
- MIMI は録音から音響と短い音素履歴で推定する。辞書検索もニューラル推論も使わないが、履歴には頻出語の一部も反映される。HuBERT は日本語の音素を直接出す。Whisper tiny は日本語の文字列を出すため、Open JTalk で読み直して採点した。文字認識、読みの変換、発音の違いが混じる。これらのニューラルモデルの訓練と評価資料の重複は未確認。両者の出力は MIMI の入力にも学習にも使わない。

## Whisper の再試行だけで合計の勝敗が変わる

温度0で失敗したときの切り替えを有効にして、予約 C の全224録音をもう一度処理した。音声とモデルの SHA-256、ビーム5、言語、前文を使わない設定、VAD 無効、CPU float32 は同じ。変えたのは [温度の指定](retry_whisper.py) だけ。faster-whisper 1.2.1 の既定の列を使い、0から0.2刻みで最大1.0まで再試行できる。圧縮率2.4、平均対数確率−1.0、best_of 5。CTranslate2 4.9.5 で乱数の種を122916に固定。抽選を含む1回の追試で、全ての Whisper 設定を代表する数字ではない。

| 予約 C 原音 | 誤り | PER | 録音ごとの PER 中央値 | 1本の最大挿入 |
| --- | ---: | ---: | ---: | ---: |
| Whisper tiny 温度0固定 | 3,918 | 48.932% | 15.268% | 872 |
| Whisper tiny 再試行あり | 1,680 | 20.982% | 15.385% | 34 |
| MIMI R12 | 2,403 | 30.011% | 25.947% | 11 |
| HuBERT 音素 CTC | 507 | 6.332% | 2.456% | 12 |

[再試行ありの集計](original-retry-totals.csv) と [録音別の誤り数](original-retry.csv)。再試行ありから見て、R12 に162勝16分46敗。差は −9.030 ポイント、録音ごとの対応95%区間は −11.217〜−6.733。温度0固定に対しては5勝218分1敗。固定時に100件を超える挿入があった5本で誤りが2,302件から63件に減り、他の219本の総誤りは1件増えた。再試行で全般に音の識別が改善したとは言えない。21本で温度0を超える出力区間を確認した。出力に残らなかった試行はカウントしない。

## 数値だけの再検算

Python と NumPy があればデータやエンジンは不要。録音番号、方式、参照長、編集件数の整合を照合する。

    python3 compare.py prior original mixed fleurs
    python3 test_compare.py
    python3 paired13.py

## 認識から再現する場合

[R3のモデルと実行環境](../round03/REPLAY.md)、[R12の私用作業領域](../round12/README.md)、[FLEURS](../fleurs/README.md) を用意する。R3 は作業領域、T3 は round03 のソースを指す。ALG に記録済みの HuBERT v4 ONNX と語彙、WHISPER に固定した tiny のローカルディレクトリを指定する。RIVALS は空の私用ディレクトリ。音源、読み、出力、モデルは共有しない。認識は各エンジンを導入した環境で行う。

    export COMP="$T12/../baselines"
    cd "$R3/acc4"
    python3 "$COMP/score_rivals.py" materialize "$OUT" "$RIVALS/mixed/wavs"
    for PART in original mixed fleurs
    do
      case "$PART" in
        original) WAV="$OUT/reserve9/reserveC/wavs" ;;
        mixed) WAV="$RIVALS/mixed/wavs" ;;
        fleurs) WAV="$OUT/fleurs-test/wavs" ;;
      esac
      DEST="$RIVALS/$PART"
      mkdir -p "$DEST"
      python3 "$T3/ctc.py" "$ALG" "$WAV" "$DEST/ctc.json"
      python3 "$T3/rival/transcribe.py" "$WAV" "$DEST/whisper.json" --model "$WHISPER"
      python3 "$T3/rival/validate.py" "$WAV" "$DEST/whisper.json"
      python3 "$COMP/score_rivals.py" score "$PART" "$OUT" "$OUT/fleurs-test" "$WAV" "$DEST" "$RIVALS/results"
    done

Whisper は CPU float32、ビーム5、温度0、日本語固定。VAD、前文の利用、プロンプトなし。HuBERT は最大値の反復をまとめて空白を落とす。発音辞書で訂正しない。方式の実行条件と照合範囲は [推論](../round03/ctc.py) と [採点](score_rivals.py) を参照。R3 の既出比較は以前の固定結果を使った。

### 温度切り替えの追試

元の比較で使ったバージョン、録音、モデル、設定ファイルを用意する。各組ごとに独立したプロセスで実行する。採点のみ R3 の読み解析環境を使う。最後の check はリポジトリと NumPy だけで実行可能。

    for PART in original mixed fleurs
    do
      case "$PART" in
        original) WAV="$OUT/reserve9/reserveC/wavs" ;;
        mixed) WAV="$RIVALS/mixed/wavs" ;;
        fleurs) WAV="$OUT/fleurs-test/wavs" ;;
      esac
      python3 "$COMP/retry_whisper.py" "$WAV" "$RIVALS/$PART" "$WHISPER" "$RIVALS/retry/$PART"
      python3 "$COMP/score_retry.py" score "$PART" "$OUT" "$OUT/fleurs-test" "$WAV" "$RIVALS/$PART" "$RIVALS/retry/$PART" "$RIVALS/results"
      python3 "$COMP/score_retry.py" check "$PART"
    done

check は公開ファイルを再集計する。再実行した場合は results の各組の -retry.csv と -retry-totals.csv も公開分と比較する。

## 同じ音を外しているか

各録音の参照列の同じ位置で、3方式を照らし合わせた。予約 C 原音の Whisper は再試行あり。R12 の出力を変える用途には使わない。

| 原音の参照位置 | 位置数 |
| --- | ---: |
| 3方式とも一致 | 5,061 |
| R12 だけ不一致 | 1,127 |
| Whisper だけ不一致 | 385 |
| HuBERT だけ不一致 | 46 |
| R12 だけ一致 | 27 |
| Whisper だけ一致 | 39 |
| HuBERT だけ一致 | 424 |
| 全て不一致 | 208 |
| 対応の選び方で一致判定が変わる | 690 |
| 合計 | 8,007 |

[全27通りの集計](original-retry-overlap.csv)。各参照位置が最小編集距離を実現する経路すべてで一致すれば hit、一致しうる経路がなければ miss、両方ある場合は tie とした。[前後から編集距離を計算](overlap.py)し、始点からの最短費用と候補の一手と終点までの最短費用の和が全体の最小値になる一手を全て調べる。どれかの方式で tie となった690音を別にすると、7,317音でこの区別が確定する。挿入は対応する参照位置がないので、この表から PER は出せない。標準読みとの一致であり、人がその音をどう聴くかの判定ではない。

    python3 "$COMP/overlap.py" score original "$OUT" "$OUT/fleurs-test" "$OUT/reserve9/reserveC/wavs" "$RIVALS/original" "$RIVALS/retry/original" "$RIVALS/results" --use-retry
    python3 "$COMP/overlap.py" verify original --use-retry
    python3 "$COMP/test_overlap.py"

最後の2行は NumPy と公開ファイルだけで実行できる。全体の母数と各方式の一致数の上下限を検算する。短い文字列では全経路列挙の結果とも照合する。

### R12 だけが外す位置

[音別の母数と件数](original-retry-overlap-miss.csv) と [必ず同じ相手に置換される組](original-retry-overlap-subs.csv)。R12 だけ不一致の1,127音のうち、どの最短経路でも脱落するものが155音、どの経路でも同じ別の音に対応するものが422音。他の550音は、対応する相手や脱落かどうかが経路で変わる。同じ記号の別の位置に対応するだけなら置換先は同じと数える。

置換先が決まる組では o → a が29音、a → o が28音。元の出現回数は o が1,010音、a が1,268音。全出現に占める R12 だけの不一致は、100音以上ある記号の中では g が40/161、d が45/192、促音 cl が25/107、w が35/150。これは両方の比較機が正解した位置に限った不一致の件数で、R12 の全エラー率や発音自体の難しさは表さない。

同じ score と verify で集計する。FLEURS のみ、予測ファイルの位置に R12 の保存先を指定する。再試行も使う場合、温度切り替えの出力先を --retry-dir で別途渡す。

### 10 dB と FLEURS でも同じ位置を比べる

三者の最短編集経路で一致・不一致が変わらない位置のみを数えた。ここは前の表と同じ R12 で、Whisper は再試行あり。[10 dB](mixed-retry-overlap.csv) は 8,007 音中 7,080 音が判定可能、R12 だけが外すのは 1,387 音。[FLEURS](fleurs-retry-overlap.csv) は 36,615 音中 33,981 音が判定可能で、同じく 6,304 音。後者で必ず置換先まで決まる 2,893 音中、o → a が169音、i → e が105音。これらは位置に対応した外し方であり、単独の挿入を含まない。[10 dB 音別](mixed-retry-overlap-miss.csv) · [置換](mixed-retry-overlap-subs.csv) · [FLEURS 音別](fleurs-retry-overlap-miss.csv) · [置換](fleurs-retry-overlap-subs.csv)。

    python3 "$COMP/overlap.py" score mixed "$OUT" "$OUT/fleurs-test" "$RIVALS/mixed/wavs" "$RIVALS/mixed" "$RIVALS/retry/mixed" "$RIVALS/results" --use-retry
    python3 "$COMP/overlap.py" score fleurs "$OUT" "$OUT/fleurs-test" "$OUT/fleurs-test/wavs" "$RIVALS/fleurs" "$OUT/fleurs-pred" "$RIVALS/results" --use-retry --retry-dir "$RIVALS/retry/fleurs"
    python3 "$COMP/overlap.py" verify mixed --use-retry
    python3 "$COMP/overlap.py" verify fleurs --use-retry
