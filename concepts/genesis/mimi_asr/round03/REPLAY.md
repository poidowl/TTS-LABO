# 再現と利用

ローカルの非商用研究向け。コードは Genesis の MIT ライセンスを同梱。学習用データ、モデル、辞書は提供元ごとに利用条件が異なる。許諾を確認したうえで、生成物を Git や同期フォルダの外に置くこと。録音・モデル・台本の再配布は行っていない。

## MIMI だけを動かす

付属の mimi_phones は [Genesis の初戦実装](https://github.com/poidowl/Genesis/commit/a0179de65e06ef1a99ccf5588a349107fbaefc0a) の必要ファイル。学習と認識は Python 3.12.14、NumPy 2.3.5、SciPy 1.17.0、Linux x86-64 で確認。Python の最適化オプションは使わない。準備済みのデータから訓練した後の認識には、台本、モデル配布サービス、Open JTalk、ASR 比較相手は不要。

1. S はこのキットの絶対パス、J は jsut/README.md のとおりに用意した JSUT の入力ディレクトリ。CV は cv22/README.md に従って作った作業ディレクトリ。そちらの説明中の S はキット内の cv22 自体を指す。準備時だけ PyAV 16.0.1、pyopenjtalk-plus 0.4.1.post11 と辞書が必要。
2. X は存在しない新しい作業先を絶対パスで、WAV は任意のモノラル PCM16 音声のパスで指定する。1本0.1〜30秒。以下は学習を一度行い、その後1本読む例。

~~~sh
set -eu
umask 077
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 PYTHONDONTWRITEBYTECODE=1
export PYTHONPATH="$S${PYTHONPATH:+:$PYTHONPATH}"
mkdir "$X"
cd "$X"
python3 "$S/jsut/prepare.py" "$J" jsut-private
ln -s jsut-private/training/480.jsonl s480
ln -s "$CV/train" cvtrain
python3 "$S/train.py"
python3 "$S/listen.py" mix-motion.npz "$WAV" --trace
~~~

--trace を外すと音素とひらがなだけを簡潔に表示する。lo から hi の直前までが10 ms刻みの区間。phases は3区間の音響コスト、duration は長さ、transition は前の音から移るコスト。全ての和に exit_cost を足すと total になる。確率としては解釈できない。low_contrast はレベルの90百分位と10百分位の差が6 dB未満での棄却。読みへ変換できない子音は置換文字で残す。

## 全方式の再計算

比較は別の新規作業先で実行する。上の J と CV に加えて下記の絶対パスを環境変数として export する。手順中に生成される録音、学習済みモデル、キャッシュ、参照列、推定列はローカルだけで扱う。

- X は存在しない作業先。再開時に古い特徴キャッシュと混ぜない。
- M、V2、V3 は jvnv1、jvnv2、jvnv の各 README に従って用意した JVNV 作業先。各ディレクトリで prepare.py と label.py を実行する。後の2群の check.py は replay.sh が呼ぶ。
- A は [HuBERT 日本語音素 CTC v4 の ONNX](https://huggingface.co/mikasa0231/japanese-hubert-base-phoneme-ctc-v4-onnx/tree/1d6391f253afc3cb43c1acf527f3018bd8d01419) の phoneme_ctc.onnx と vocab.json があるディレクトリ。ctc.py でハッシュ照合。CPU、16 kHz、貪欲復号。
- W は rival/README.md の Whisper tiny の4ファイルを置いたディレクトリ。日本語固定、温度0、ビーム幅5、VADと前発話の引き継ぎは無効。rival/README.md の手順で依存パッケージを rival/lib 内に分離する。Whisper 側の NumPy 2.6.0 を MIMI 学習用の環境に上書きしない。onnxruntime 1.32.0、faster-whisper 1.2.1 を使用。
- ANTHY は Debian の anthy-common_0.4-3_all.deb と libanthy1t64_0.4-3+b1_amd64.deb のハッシュを anthy.sha256 で照合し、dpkg-deb -x で同じ場所に展開したルート。辞書の用意は [初戦の手順](https://github.com/poidowl/Genesis/tree/b984fbac326c78f99aab1c5121242cbbdf75af8d/benchmarks/mimi-asr) も参照。

~~~sh
export J CV X M V2 V3 A W ANTHY
sh "$S/replay.sh"
~~~

認識後に tally.py で全方式を採点。results/scores.csv は発話別、totals.csv は条件別。speaker の記号は各群内でのみ使用。W/T/L は列名の方法より誤りが少ない、同数、多い発話数。reference は正解音素からの文字変換対照。j3、cv3、v3 のみが新規72発話。j2、v2 は前回分、noise は j3 と同じ台詞の雑音版。開発出力の数値7列は順に除数、挿入補正、遷移倍率、JSUT の誤りと出力数、JVNV の誤りと出力数。freeze.txt は選択内容とその時点のコードおよびモデルの SHA-256。

個別工程と分割の検査を実行。train.py で元 WAV から再学習したモデルファイルは実験版とバイト一致。check.py は140本を WAV から直接再復号して実験時の区間記号列と照合した。全比較をまとめた replay.sh の一括実行は未検証。数値ライブラリや依存関係の違いで出力がずれる場合がある。
