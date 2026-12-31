# Genesis | 話者と発話言語を別々に選ぶ

言語の異なる録音で同じ話者の特徴を測れるか。どの特徴が別の文にも移るか。
この研究経路で使う話者情報は、広い帯域の響き6係数、非周期成分の振幅差5個、声域の中心1個だけ。
音素、強勢、長さ、休止、相対的な抑揚と各フレームの目標音量は、発話先が決める。
話者の係数に音素名や言語名を保存しない。ただし係数に母語や収録環境の影響は残り得る。

## 公開コードだけで試す

リポジトリのルートで実行する。Node 20 以上。出力先は Git の外の新しいディレクトリを指定する。

```sh
g=concepts/genesis/shared
work=$(mktemp -d)
node "$g/cli.mjs" --demo --out "$work/four"
node "$g/cli.mjs" --voice "$work/four/voice.json" --lang ca --text 'Bon Nadal i feliç any nou!' --out "$work/again"
```

最初のコマンドは合成用の人工例から一つの声を作り、4言語で挨拶する。二番目は同じ係数で別の文を読む。
出力は各言語の48 kHzモノラルWAVと発音計画、再利用用の `voice.json`、抽出過程の `audit.json`。
`--neutral` は各言語の設計値を鳴らす。音量の自動正規化は行わず、クリップや無音はエラーにする。
英語の読みの推測は各言語のJSONの `guesses`、声域不明時の220 Hz代用は `usedFallback` で確認する。

英語だけの設定は `--lang en` で使えます。例えば、同じ `voice.json` を使って [単語のつながり](../english/tour/LINKING.md) だけを変えられます。

```sh
node "$g/cli.mjs" --voice "$work/four/voice.json" --lang en --text 'I need a ticket.' --out "$work/original"
node "$g/cli.mjs" --voice "$work/four/voice.json" --lang en --text 'I need a ticket.' --linking --out "$work/linked"
```

`en.json` の `events` で D の `link.movedMs` と前後の境目を確認できます。辞書と綴り表は `--dict` と `--spelling`、英語の響きと時間は `--contrast` と `--rhythm` に渡します。規則表は[英語版](../english/README.md)と共通です。

## 抽出元は発話先と独立

| 言語 | 取り込める表 | 発話先の計画 |
|---|---|---|
| ja | U/A/P v1、aligned-1 | かなと拍。AKINAの既存プランナーと合成用の日本語基準 |
| en | en-1、aligned-1 | 米語39音素、強勢、音節、語と句。AH0 と AH1 も別に照合 |
| es | aligned-1 | ラテンアメリカ式。l と r、ñ、軟口蓋摩擦音 x を個別に指定 |
| ca | aligned-1 | 中央カタラー。弱母音 @、開母音 E と O、語末の暗い l などを個別に指定 |

西語と中央カタラーは文字と句読点で指定し、数字は綴る。従来の経路はそのまま使える。
新経路は両言語で発音記号を時間と発音の両方のキーに使う。子音には英語の合成器の部品も再利用する。
日本語の話者表もカナへの変換も経由しない。子音や母音間の移行は近似を含む。

手元の日本語の規則表を試す例。M1 の既存の表を試す場合もこの入口を使う。必要なのは
`voice.laws.json` の母音の音響目標と任意の `P.base`。発話先の計画はその話者の
`moraPlan` や `units.json` に依存しない。配信の声をそのまま再生する機能とは異なる。

```sh
node "$g/cli.mjs" --source ja="$PAIR/voice.laws.json" --out "$work/from-ja"
node "$g/cli.mjs" --source en="$ENGLISH" --lang es --text 'La niña juega con el perro.' --out "$work/from-en"
```

同一話者を複数の言語で測った場合は `--source` を言語ごとに一度ずつ指定できる。
en-1 には声域がない。未知のまま保持し、他の表に値があれば既知の値だけを集約する。
録音、声の規則表、抽出値、合成音は利用許諾に従い手元で扱う。コードのライセンスは素材の利用条件を変更しない。

## 音声から測る

Python 3.12、NumPy、pyworld が必要。後述の往復実験だけ SciPy も使う。
pyworld をソースからビルドする環境では Python の開発用ヘッダーと C++ コンパイラも必要。
許可のある録音を24 kHzモノラルPCM16のWAVと、同名のJSONで用意する。
`sample_rows` の個数はサンプル単位で、無音を含めファイル全体と一致させる。
例は `{"lang":"ca","sample_rows":[["SIL",720],["ll",1200],["O",2400]]}`。
独立した音素境界推定は行わない。記号は [aligned.py](aligned.py) の PHONES、英語の母音は強勢数字つき。
実際の抽出には少なくとも異なる3種類の母音が要る。同じ母音の強勢違いだけでは足りない。

```sh
python3 -B "$g/aligned.py" --lang ca "$PAIRS" "$work/ca.laws.json"
node "$g/cli.mjs" --source ca="$work/ca.laws.json" --out "$work/from-ca"
```

## 追試

```sh
python3 -m venv "$work/venv"
. "$work/venv/bin/activate"
# Linux で GCC を使う場合。macOS は利用可能な C++ コンパイラを使う。
if [ "$(uname -s)" = Linux ] && command -v g++ >/dev/null; then export CC=gcc CXX=g++; fi
python3 -m pip install 'setuptools<81' numpy==2.3.5 scipy==1.17.0 pyworld==0.3.5
node --test test/genesis-shared.test.mjs
python3 -B -m unittest concepts.genesis.shared.test_aligned
node "$g/study.mjs" "$work/A" A
node "$g/study.mjs" "$work/B" B
```

実験ごとに `report.json` を保存する。A は196 Hz、B は252 Hzで響きの傾向も異なる人工話者。
挨拶を録音相当のPCMにして取り直し、別れの挨拶を各言語に移す。
`spoken` は抽出に使う文、`baseline` は同文の中立音、`matched` は推定声域を使った同文の中立音。
`target` は設計した声で読む別の文。例えば `ja/estimate/en.wav` は日本語から取り直した係数で英語を読む。
同じ箇所の `register` は高さだけ、`colour` は非周期補正なし、`reversed` は響き6係数の符号反転。
`control` と `recovered` は試聴用に各言語1件ずつ選んだコピー。

同文で比較可能な対照音が用意できる場合だけ、次のように指定する。
`--baseline` は声域の補正用で220 Hz設定の同一計画、`--control` は響きと非周期成分の差分用。
母音ラベルと件数の照合だけでは文や収録条件が一致したことを証明できない。対照の対応は作成時に確かめる。

```sh
node "$g/cli.mjs" --source en="$work/A/spoken-laws/en.laws.json" \
  --baseline en="$work/A/baseline-laws/en.laws.json" --control en="$work/A/matched-laws/en.laws.json" \
  --lang es --text 'Gracias. Hasta mañana.' --out "$work/check"
cmp "$work/check/es.wav" "$work/A/en/estimate/es.wav"
```

[測定手順・結果・反例](STUDY.md) に同一エンジン内の合成実験の範囲と限界を記す。
