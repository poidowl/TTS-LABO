# 拍の計画を含む Genesis の規則表を手元で作る

`fit_mora.py` は音素の時刻が分かる日本語の WAV と読みから、発話・発音・韻律の規則と、アクセント句に応じた音素長・母音の高さの予測規則 `moraPlan` v1 を作る。録音だけから音素の境界を推定する機能はない。

出力は `voice.laws.json` と `units.json` の一組。後者に前者の SHA-256 を記録する。検査には [局の FS01 経路](../STATION.md) を使う。配信設定も稼働中の規則表も書き換えない。

## 入力を用意する

分析と利用の許可を確認した素材を使う。音声、音素列、生成した規則表は Git の外に保管する。このリポジトリのコードのライセンスは素材の利用条件を変更しない。

Git の外に作った作業用ディレクトリを `WORK` とする。`$WORK/input/` に次のファイルを置く。

- `groups.jsonl` は一行ごとに、拡張子を除いた相対パスを 1〜12 件並べた JSON 配列。例は `["line01","line02"]`。全行を通して重複は避ける。行単位で連結して分析するため、再現時には順番と行の区切りも揃える。
- 各項目の `.wav` は 24 kHz、モノラル、符号付き PCM16。
- 同名の `.json` は UTF-8。次は形式を示すための一音分の例。

```json
{"text":"あ","n":14400,"sample_rows":[["sil",2400],["a",9600],["sil",2400]]}
```

`text` は読み、`n` は WAV 全体の標本数。`sample_rows` の各要素は音素記号と継続標本数の組。前後の無音を `sil`、句間の休止を `pau` で表す。合計は `n` と一致させる。累積標本数を 240 で割って四捨五入し、10 ms ごとの境界を得る。ちょうど中間なら偶数側に丸める。無音と休止を除く各音素には最低 1 区間が必要。大文字小文字も含めて Open JTalk が返す音素順に合わせる。

既存の 256 標本刻みのデータでは `sample_rows` の代わりに `rows` を使える。こちらの長さは秒で、音素ごとに `round(秒数 × 24000 / 256) × 256` 標本に変換する。二形式の併記は不可。

学習には高さの推移を測れる句が少なくとも 4 つ必要。例の一音だけでは足りない。使う母音・子音を含む複数の文を用意する。

## 作成と検査

Linux での確認環境は Python 3.12、Node.js 24、NumPy 2.3.5、SciPy 1.17.0、pyworld 0.3.5、setuptools 80.10.2、[VOICEVOX CORE 0.17.1](https://github.com/VOICEVOX/voicevox_core/releases/tag/0.17.1) の Python 版と C API 版、Open JTalk 辞書 1.11、C コンパイラ。読みの解析に Open JTalk を使う。音声モデルの読み込みは行わない。辞書やライブラリは各配布元の条件に従って別途用意する。

リポジトリのルートから実行する。`WORK`、辞書ディレクトリ `DICT`、`include` と `lib` を含む C API ディレクトリ `CORE` を絶対パスで設定しておく。`$WORK/pair` と `$WORK/check-home` は未作成のものを使う。

```sh
set -eu
umask 077
: "${WORK:?}" "${DICT:?}" "${CORE:?}"
K="$PWD/concepts/genesis/kokoro/mora-kit"
python3 -B "$K/fit_mora.py" --repo "$PWD" --dict "$DICT" \
  --input "$WORK/input/groups.jsonl" --out "$WORK/pair"
```

検査用の読みを `$WORK/test.txt` に UTF-8 のかなで一行一文ずつ書く。次の例は検査専用のホームに読み解析器をビルドする。CPU や OS が異なる場合は実行先でビルドする。

```sh
R="$WORK/check-home/.local/share/nukumi-genesis/reading-v1"
mkdir -p "$R"
cc -O2 -I"$CORE/include" "$K/reading.c" -L"$CORE/lib" -lvoicevox_core \
  -Wl,-rpath,"$CORE/lib" -o "$R/parse"
ln -s "$DICT" "$R/dict"
python3 -B "$K/check.py" --repo "$PWD" --home "$WORK/check-home" \
  --pair "$WORK/pair" --lines "$WORK/test.txt"
```

`check.py` は規則表の対応と版を確認し、各行を実際にレンダリングして KKR1 の識別子、拍数、フレーム数、バイト長を検査する。音声は保存しない。聴感や発音の正しさは評価しない。

入力形式のテストは `python3 -B -m unittest discover -s "$K" -p 'test_*.py'` で実行できる。
