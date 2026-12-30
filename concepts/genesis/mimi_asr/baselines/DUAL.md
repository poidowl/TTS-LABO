# 声を採点するか、台本を採点するか

**同じ128文、同じ認識結果でも、どの読みを正解に置くかで MIMI と Whisper tiny の合計誤りの順位が入れ替わった。** どちらの基準でも HuBERT 音素 CTC の誤りが最も少ない。

[第十五戦](../round15/README.md) で切り出しに使った JSUT の別録音128本を文全体で処理した。学習で480本聞いた話者一人の読み上げで、未知の話者の評価には使えない。事後診断であり、モデル選択用の新規試験に数えない。ニューラルモデルの学習資料と JSUT の重複は未確認。

- label は [jsut-label](../round03/jsut/README.md) の人手が入った発音注釈。時刻は用いない。個々の音を実際にどう発音したかや、聞き手の知覚と完全に一致する保証はない。
- script は台本を pyopenjtalk-plus 0.4.1.post11 の既存設定で音素化したもの。Whisper が返した文字列にも同じ変換を使う。この二つには読み変換の誤差が共通に乗り得る。MIMI と HuBERT は直接音素を返す。
- どの列も休止を除き、無声化の I と U は小文字に統合した。参照間で106本が一致し、22本が違った。編集距離の和は65。認識器には録音だけを渡し、[二つの参照での採点](dualrefs.py) にのみ読みを使った。

## 実測

| 方式 | 発音注釈 6,102音 | 台本の自動読み 6,094音 |
| --- | ---: | ---: |
| MIMI R13、R16 とも | 464件　7.604% | 511件　8.385% |
| Whisper tiny 温度0固定 | 559件　9.161% | 569件　9.337% |
| Whisper tiny 再試行あり | 490件　8.030% | 500件　8.205% |
| 日本語 HuBERT 音素 CTC v4 | 34件　0.557% | 90件　1.477% |

- MIMI と再試行ありの比較は発音注釈で50勝15分63敗。総数では26件少ない。自動読みは46勝13分69敗、総数で11件多い。判定が動いた7本のうち勝敗が逆転したのは3本。どの1本を外しても各基準での合計差の符号は同じ。Whisper の2設定は1本で82件から13件へ変わった。
- 参照が違う22本で MIMI の出力が発音注釈に近いものは19本、自動読みに近いものは1本、同距離は2本。再試行ありでは順に13、8、1本。距離は文全体での編集数。
- MIMI から再試行ありを引いた PER 差は、発音注釈で −0.426 ポイント、自動読みで +0.181 ポイント。対応する録音を2万回復元抽出した95%区間はそれぞれ −1.974 から +1.029、−1.382 から +1.677。種122922。**この比較で全般的な優劣を結論づけられない。**
- [各文の匿名集計](dual.csv) · [再集計](dual-totals.csv) · [対比較](dual-paired.csv)

## 食い違った場所だけを追う

[最短の並べ方をすべて調べる手続き](overlap.py) で、片方の参照のある音が、もう片方の参照とどう並べても一致しない位置を拾った。並べ方次第で一致する発音注釈側12音、自動読み側6音は対象から外した。その上で、各認識結果ともすべての最短経路で一致する位置だけを数えた。これは二つの向きで別々に取った位置で、対になった二択問題ではない。

| 方式 | 発音注釈側の50位置で一致 | 自動読み側の45位置で一致 |
| --- | ---: | ---: |
| R13、R16 とも | 40 | 1 |
| Whisper tiny 両設定 | 25 | 14 |
| HuBERT 音素 CTC | 44 | 3 |

この50位置に限れば MIMI は発音注釈のほうをよく残している。実際の発音との食い違いを確定するには独立した注釈が要る。話者の意図、聞き手が感じた音、正書法のどれに近いかはこの一表からは決められない。

## 検算と再現

公開した行だけで再計算できる。dualstats は標準ライブラリのみ、dualpaired は NumPy も使用。

    python3 dualstats.py
    python3 dualpaired.py
    python3 test_dualstats.py

録音を使う再現には [R16](../round16/README.md) の環境、[比較に使用した認識器](README.md)、[JSUT の研究利用条件](../round03/jsut/README.md) に沿って用意した BASIC5000 の0583〜0710の WAV と LAB だけが入った J2、および J に transcript_utf8.txt が必要。R3、OUT、T3、T14、COMP、WHISPER、ALG の設定はこれらの文書と同じ。DUAL は新しい私用ディレクトリ。各推論は対応する依存関係を入れた環境で行う。

    umask 077
    cd "$R3/acc4"
    mkdir "$DUAL"
    export PYTHONPATH="$T14/../round16:$T14/../round15:$COMP:$PYTHONPATH"
    python3 "$COMP/dualmimi.py" "$OUT" "$J2" "$DUAL/mimi.json"
    python3 "$T3/ctc.py" "$ALG" "$J2" "$DUAL/ctc.json"
    python3 "$T3/rival/transcribe.py" "$J2" "$DUAL/whisper.json" --model "$WHISPER"
    python3 "$T3/rival/validate.py" "$J2" "$DUAL/whisper.json"
    python3 "$COMP/retry_whisper.py" "$J2" "$DUAL" "$WHISPER" "$DUAL/retry"
    python3 "$COMP/dualrefs.py" "$J2" "$DUAL" "$J/transcript_utf8.txt" "$DUAL/report"
    python3 "$COMP/dualstats.py" "$DUAL/report"
    python3 "$COMP/dualpaired.py" "$DUAL/report" --write

再試行ではサンプリングを使う。環境をまたいだ完全一致は保証できない。公開集計を検算するだけでは非公開の音源との対応は証明できない。
