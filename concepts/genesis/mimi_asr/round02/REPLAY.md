# 再計算の手引き

[初戦の実装とコーパス・モデルの準備手順](https://github.com/poidowl/Genesis/tree/b984fbac326c78f99aab1c5121242cbbdf75af8d/benchmarks/mimi-asr) の同じ commit を使う。JSUT の利用条件、JVNV の CC BY-SA 4.0 など各提供元の条件に従って、非商用のローカル研究用に実行する。録音・話者のパラメータ・台本は含めていない。focus.log に診断対象の冒頭の短い推定列を含む。予測を含む作業先は Git や同期フォルダの外に置く。初戦の作業先と、JSUT の WAV・lab を BASIC5000_0198 まで用意する。JVNV 追加分は jvnv/README.md 参照。

検証は Linux x86-64、Python 3.12。初戦の環境を使い、Python の最適化オプションは無効にする。以下の変数には絶対パスを渡す。S はこのキット、G は Genesis、B は初戦の作業先、J は JSUT、C は HuBERT のモデルディレクトリ、X は新規作業先。B には初戦のスクリプトが生成した学習用 manifest と認識出力が必要。

```sh
set -eu
umask 077
K="$G/benchmarks/mimi-asr"
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 PYTHONDONTWRITEBYTECODE=1
export PYTHONPATH="$G/mimi:$K/scripts${PYTHONPATH:+:$PYTHONPATH}"
mkdir "$X"
cd "$X"
for part in dev fresh confirm multi training controls; do
    ln -s "$B/$part" "$part"
done
python3 "$S/future.py" "$J"
mkdir new4
(cd new4 && python3 "$S/jvnv/prepare.py" && python3 "$S/jvnv/label.py" && python3 "$S/jvnv/check.py" "$B")
# Optional development sweeps. No evaluation text used for model fitting.
python3 "$S/tune.py" >tune.log
python3 "$S/adapt.py" >adapt.log
# Keep the baseline predictions beside the resolved panel directory.
if [ -L "$B/multi" ]; then
    mv multi original-multi-link
    mkdir multi
    ln -s "$B/multi/wavs" multi/wavs
    ln -s "$B/multi/phones.json" multi/phones.json
    ln -s "$B/multi-120.json" multi-120.json
fi
python3 "$S/predict.py" new1 new4 controls fresh confirm multi
for part in new1 new4; do
    python3 "$K/scripts/ctc.py" "$C" "$part/wavs" "$part-ctc.json"
    python3 "$K/rival/transcribe.py" "$part/wavs" "$part-whisper.json"
    python3 "$K/rival/validate.py" "$part/wavs" "$part-whisper.json"
done
python3 "$S/compare.py" new1 new4 controls fresh confirm multi >all.log
python3 "$S/deltas.py"
python3 "$S/focus.py" >focus.log
for f in scores.csv confusions.csv all.log; do diff -u "$S/$f" "$f"; done
# Optional, after the Anthy step in the first benchmark
export LD_LIBRARY_PATH="$B/anthy/files/usr/lib/x86_64-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
python3 "$S/textscore.py" "$B/anthy/files" >chars.log
diff -u "$S/text.csv" text.csv
```

個別のスクリプトを用いて検証した。上の手順全体を空の環境から通す試験は未実施。学習時に実験用の関数を一時的に切り替えるため、単独プロセス用。配信用ではない。異なる依存関係や丸めは結果に影響しうる。

## 出力

- scores.csv は正解音素数、編集誤り数、置換・削除・挿入、かなの文字数と誤り。confusions.csv は音素対ごとの誤り数。text.csv は Anthy の第1候補または Whisper 直接出力を正規化した文字誤り。oracle は正解の読みを入れた対照。
- all.log は各行で正解音素数、誤り、置換、削除、挿入、かなの文字数、かなの誤り、現行より誤りが少ない・同数・多い発話数を順に示す。focus.log は初戦の confirm 012 の冒頭を10ms単位で示す。最後の t は休止終了付近の推定で、正解時刻にも誤差がある。
- tune.log は特徴種、係数数、発話内標準偏差での除算、開発12文の誤り数と休止変更時、既出4人8発話の誤り数と休止変更時、逆行列のバイト数。adapt.log は周波数変形幅、3段階の共分散を共有する割合、t分布の自由度、開発12文、既出4人8発話の誤り。自由度0は従来のガウス分布を示す便宜上の指定。全行で休止変更あり。selection.txt には追加評価の採点前に選んだ構成とファイルハッシュを記録した。
