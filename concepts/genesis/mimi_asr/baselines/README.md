# 同じ録音を MIMI と二つのニューラル認識器で聞く

数字は音素誤り率 PER。参照長に対する置換・脱落・挿入の合計で、小さいほどよい。100%を超えることもある。各群で入力は同じ。各機の課題と学習歴には差がある。

| 録音 | 本数 | 参照音素 | R10 | R12 | Whisper tiny | HuBERT 音素 CTC |
|---|---:|---:|---:|---:|---:|---:|
| 既出3群 | 72 | 3,672 | 22.086% | 20.153% | 8.578% | 3.404% |
| うち JSUT | 24 | 1,079 | 9.824% | 8.804% | 8.897% | 0.278% |
| Common Voice 22 予約 C | 224 | 8,007 | 31.085% | 30.011% | 48.932% | 6.332% |
| 同じ録音に人工雑音 10 dB | 224 | 8,007 | 43.200% | 42.113% | 86.787% | 8.555% |

[既出3群の内訳と別の雑音試験](prior-totals.csv) · [予約 C の集計](original-totals.csv) · [予約 C の全件](original.csv) · [10 dB の集計](mixed-totals.csv) · [10 dB の全件](mixed.csv)

- 予約 C で R12 は Whisper に50勝16分158敗。録音ごとの PER の中央値はそれぞれ25.947%と15.268%。Whisper は挿入2,569件のうち2,247件が5本に集中し、最も多い1本で872件。これらを外さずに集計した。総 PER が逆転しても通常の録音で勝るという結論は出ない。HuBERT に対しては3勝9分212敗。
- 雑音を加えた同じ224本では R12 は Whisper に57勝20分147敗。各録音での PER 中央値は41.043%と25.866%。Whisper の挿入4,953件のうち4,554件は1本100件超の9本に集中した。これも全件含めた。同じ話者、同じ発話に雑音を重ねた比較で、独立した追加224人ではない。
- JSUT は学習と同じ話者。R12 は95件、Whisper は96件。各録音で比べると7勝4分13敗。1本での最大誤り数は順に9件と12件。JSUT の24本は未知の収録環境での比較にはならない。
- 誤り数は録音ごとに対応をつけた。勝敗は R12 側から見た誤りの少なさ。差は各行から R12 を引いたポイント数。区間は録音単位の対応を保つ再抽出2万回の95%区間。比較は探索的。参照は文字からの標準読みを含み、実際に発音された全音素を人が確定したものではない。
- MIMI は録音から音響と短い音素履歴で推定する。辞書検索もニューラル推論も使わないが、履歴には頻出語の一部も反映される。HuBERT は日本語の音素を直接出す。Whisper tiny は日本語の文字列を出すため、Open JTalk で読み直して採点した。文字認識、読みの変換、発音の違いが混じる。これらのニューラルモデルの訓練と評価資料の重複は未確認。両者の出力は MIMI の入力にも学習にも使わない。

## 数値だけの再検算

Python と NumPy があればデータやエンジンは不要。録音番号、方式、参照長、編集件数の整合を照合する。

    python3 compare.py prior original mixed
    python3 test_compare.py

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
