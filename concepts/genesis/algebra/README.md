# Genesis × AKINA　発話・発音・韻律の代数

**[AKINA で読みと演技から直接 DM02 を作る](../../akina/neon/UAP.md)**

規則表を作るのは Genesis。新しいかなから発声を計画する JS の正本は AKINA の [algebra.mjs](../../akina/neon/algebra.mjs)、[direction.mjs](../../akina/neon/direction.mjs)、[score.mjs](../../akina/neon/score.mjs)。以下の従来の比較実験と局の一声も、この発声計画を使う。Python の分析・照合は独立して残す。

Python で作った比較実験の計画も [synth.akina](synth.py) から [bridge.mjs](bridge.mjs) 経由で同じ `encode8` に渡す。休止、無声音、各範囲への制限を AKINA 側で決定し、量子化前に制限された指示を従来の `clamped` の形式で記録する。すでに DM02 の行がある場合の対照実験だけは、指示を再計算せず `write` でそのまま符号化する。

### 更新と照合

[固定版とファイルごとの検証値](../../../tools/akina.lock.json) は公開ソースだけを対象とする。Genesis 側で AKINA の演算を別に修正しない。AKINA 側で変更を検証した後に、そのコミットを使って次のように更新する。試聴や起動のたびに GitHub を参照する処理はない。

```sh
node tools/sync_akina.mjs
git fetch origin AKINA
node tools/sync_akina.mjs "$(git rev-parse FETCH_HEAD)"
node --test test/akina_source.test.mjs test/akina_uap.test.mjs test/kokoro*.test.mjs
```

引数なしは照合のみ。既存ファイルが固定版からずれていれば、更新前に停止する。発声に必要なモジュールを追加した場合は対象リストと [配信用の依存ファイル](../on_air/release.json) を併せて確認する。Python の分析手順と比較実験は以下に続く。

ひとつの録音から、音を置く時間、音のつながり、声の上がり下がりを別々に学ぶ。新しいかなを渡すと、同じ発声計画を **Genesis FS01** と **AKINA NEON** の二通りで鳴らせる。各規則を切り替え、どの段階で録音から離れたかを調べるためのオフライン研究用。配信用 MAXI、辞書、従来のレンダラの既定値には手を入れない。

相手の反応で言い方を変える実験は [もう一度、言う？](../kokoro/README.md) へ。この規則表と、同じ学習区間から作る目盛りを使う。

## まず一声

手元に自分の規則表 `voice.laws.json` がある場合は、リポジトリのルートで Node.js を使う。出力先は Git 管理外の新規ディレクトリを指定する。以下は POSIX シェルでの例。公開版には録音、採寸結果、学習済みの規則表を含めていない。

```sh
work="$HOME/voice-private"
rules="$work/study/voice.laws.json"
node concepts/akina/akina.mjs genesis "$rules" 'あのね、きこえる？' "$work/take"
node concepts/akina/akina.mjs genesis "$rules" 'あのね、きこえる？' "$work/articulation" --options A
```

| 出力 | 調べられること |
|---|---|
| `voice.koe` と `genesis.wav` | FS01 の部分音24本と残差36帯域から出る音。1行132バイト |
| `body.akina` と `body.dm02` と `akina.wav` | AKINA NEON の ROW 命令、再コンパイルした DM02、七つの音源を通した音 |
| `trace.json` | 規則表のハッシュ、要求した音と使えた音、開始・終了行、隣接例数、保持率、指示した高さとレベル、DM02 の制限、共通再生ゲイン |

かなと区切りを入力する。漢字の読みはこの実験の外。長音・促音を区別し、母音などの後ろの `'` は人が指定するアクセント。録音で見なかった音には [代理候補](compose.py) を探し、使った音を記録する。候補もない場合は処理を止める。

- `--options ''` は各音の長さの中央値、各音の響きの軌跡、一定の音高。学習済みの対照条件。U、A、P の部分集合で計8条件を試せる。既定は UAP。
- `--direction pooled|rise|fall|level|auto` は節の曲線を指定。auto の疑問符で上げる選択は記譜上の約束。データが足りなければ pooled を使う。
- `--speed` は速さの倍率、`--contrast` は高さと強さの曲線の起伏、`--offset` は半音、`--gain` は dB。音の高さのずれは両出力で同じ結果になるとは限らない。
- `--variants` は A の母音無声化、`--link` は AP の高さと音響特徴の連動を試す。どちらも任意。

## 合成する三つの演算

同じ10 ms単位の区間を使う。開始行を含み、終了行を含まない。[代数](algebra.py) と [推定](learn.py) と [かなからの実行](compose.py) を個別に読める。

| 演算 | 入力と作用 | 録音から求める部分 |
|---|---|---|
| U 発話 | 音と長さの列を連結する。後半の全時刻に前半の長さを足す。空列が単位元 | 音別の長さを基に、節の位置や前後の音ごとの対数比を足す。短い間と長い間の分布も分ける |
| A 発音 | 前の音の終端のスペクトル輪郭 x を次の音の目標 g に寄せる。各時点で `x ↦ kx + (1−k)g` | 各音を7点で採寸。129点の相対スペクトル、非周期性5点、DM02 の6座標、音量。保持率 k の回帰は相対スペクトルだけに使う |
| P 韻律 | 高さを半音、強さを dB にして、それぞれ基準の周りで伸縮してから平行移動する | 節を13点にそろえて各節に一票。全体、上がり、下がりの曲線と局所の抑揚を分ける |

U の結合法則は長さを確定した列について成り立つ。連結後に文脈を再推定すれば長さ自体も変わる。A と P の各座標では、`x ↦ ax+b` に続いて `x ↦ cx+d` を施すと `x ↦ cax+cb+d` になる。順番を替えた結果は一般には違う。

例えば「えあうい」と「えうあい」。A の保持だけなら、末尾「い」の時点 j に残る前者と後者の差は `k[j] · (1−k[end])² · (gう[end]−gあ[end])`。前の二母音で同じ保持率を使う条件で、[母音全10組](order.py) の直接計算と突き合わせる。さらに隣接補正まで加えた結果も残す。破裂の位置と強さ、端の減衰、無声化は [独立した](articulation.py) [追加規則](voicing.py) で、上式の適用範囲を越える。

[FS01 への変換](synth.py) はひとつのエネルギー予算を周期音と残差に配分する。楽譜上の高さから位相を積分し、最小位相の仮定を使う。録音の位相を復元する機能はない。再生時は `sparkless` の `glottalDepth=0`、`plosiveGuard=false`、`residualScale=1`。この条件では再生側の H1 検出を使った振幅変調を止める。[AKINA NEON](../../akina/neon/README.md) へは有声時の周波数を DM02 の範囲に収めて書く。既存の WAV 分析経路にあるオクターブ折り返しは別途検査する。両経路は命令の粒度も位相の作り方も異なる。

## 自分の録音を分析する

48 kHz、モノラル、16 bit PCM WAV、長さが10 msの整数倍。節が十分にあり、五母音の例を含むデータが必要。対象話者と環境音を自動で分離する機能はない。使える範囲を確認した素材だけを手元で扱う。規則表、全出力、組み立てた HTML にも話者の情報があるので Git の外に保つ。

動作確認は Node.js 24、Python 3.12、NumPy 2.3.5、SciPy 1.17.0、pyworld 0.3.5、onnxruntime 1.32.0。pyworld のビルドには C/C++ ツールチェーンが必要になる場合がある。分析用の外部モデルにはそれぞれの利用条件がある。合成時は Node.js と手元の規則表だけを使う。

1. [日本語 HuBERT CTC の ONNX 版](https://huggingface.co/mikasa0231/japanese-hubert-base-phoneme-ctc-v4-onnx/tree/1d6391f253afc3cb43c1acf527f3018bd8d01419) の `phoneme_ctc.onnx` と `vocab.json` を `$work/ctc/` に置く。[labels.py](labels.py) が両ファイルの SHA-256 を確かめる。
2. 境界の補助には [Julius](https://github.com/julius-speech/julius/tree/3b7174d0d4091f5e6ebb917769822032d079996f) と [単音 HMM](https://github.com/julius-speech/segmentation-kit/blob/e0e8bbaf98e27d19dfc6fe8312be607ad03592ad/models/hmmdefs_monof_mix16_gid.binhmm) を使える。下の例では `$work/julius` と `$work/mono.binhmm` に置く。両方の引数を外すと CTC と音量を使った境界候補で進む。
3. 分割を先に決めておく。下は60秒より長い録音の例で、学習は先頭から59秒未満、検証は60秒から末尾。隙間は使用しない。新しいディレクトリで実行する。

```sh
cd concepts/genesis/algebra
umask 077
work="$HOME/voice-private"
wav="$work/input.wav"
study="$work/study"
python3 run.py fit "$wav" "$study" --model "$work/ctc" \
  --julius "$work/julius" --hmm "$work/mono.binhmm" --until 59 --holdout 60
python3 run.py verify "$wav" "$study" --model "$work/ctc" \
  --julius "$work/julius" --hmm "$work/mono.binhmm"
python3 run.py desk "$study/voice.laws.json" "$work/desk" \
  --report "$study/holdout/results.json"
```

`desk/index.html` をブラウザで開く。録音の抜粋も一緒に聴く場合は `desk` に `--reference "$wav" --group 0` などを指定する。学習の節番号は0始まり、合計30秒まで。検証後に、採点した FS01 の全節もあわせて再生する場合だけ次を実行する。

```sh
python3 page.py "$study" "$wav" "$work/listen" --group 0
```

> **選択式の MIMI 経路（`onnxruntime` 不要）**: `--model "$work/ctc"` の代わりに `--mimi-bank "$work/bank"`（任意の `--mimi-rules` 併用可、`--julius/--hmm` とは排他）を指定すると、HuBERT CTC を使わずに音素推定と境界決定を [mimi_phones](../mimi_phones/README.md) へ切り替えられます。後段の音響測定は従来どおり `pyworld` と Node `bridge.mjs` を使用し、保留区間と未登録音素/ペアの提案は `train/mimi.withheld.json` と `mimi.proposals.json` に分離記録します。

## 誤差を読む

- [分析](measure.py) は区間を切ってから個別に実行する。音量処理の有無で CTC を二回動かし、両方の候補と確率列を保存する。発火間隔が270 ms以上の所で仮に区切る。音素の時刻は [境界推定](align.py) の結果で、台本や口の動きの正解を表さない。ラベル外にも声が残りうる。
- 高さは WORLD の DIO と StoneMask、Neon の折り返し前の推定値を両方残す。両者が正で差が0.75半音以内、相関が0.7以上、レベルが −55 dBFS 以上の行を P の候補に使う。これらは解析用の選択条件。二つの推定器が同じ誤りをする可能性もある。スペクトル包絡と非周期性の推定には選択前の WORLD の値が影響する。
- [固定手順](audit.py) は録音のハッシュ、学習と検証の時刻、解析コード、依存の版、Julius 実行ファイル、学習済み規則を照合する。検証先は一回だけ作る。実装や規則を後から変えた場合は、独立の新しい保留データを用意する。
- [採点](evaluate.py) は出現数、未観測、代理音、誤差が減った数、増えた数、同じ数、悪化側の裾も記録する。再標本化の単位は節。隣り合うフレームを独立の話者や発話として数えない。差は候補の誤差から対照の誤差を引くので負が改善。
- [実際に鳴った音](listening.py) では、両経路の PCM を500 Hz幅の24帯域で録音と比べる。音素と時間を与えて A、P、AP を比べる検査と、音素と節区切りだけを与えて U、AP、UAP を比べる検査がある。後者は伸縮せず、両方がある範囲、片側の不足を −100 dB とした全範囲、末尾の時刻差を分ける。FS01 では乱数種を替えた結果も記録する。いずれも好み、明瞭さ、話者同一性の証明には使えない。

## 採点後に原因を切り分ける

[replay](replay/) は検証を終えた録音から次の仮説を探すための道具。規則表の更新や本番自動反映はしない。以下は引き続き `concepts/genesis/algebra` で実行する。

```sh
python3 -m replay.pairs "$study" "$work/pairs" --minimum 6
python3 -m replay.lab "$study" "$wav" "$work/repeats"
```

`pairs/pairs.json` に同じ音素列が繰り返された場所が並ぶ。異なる組に同じ区間が含まれる場合もある。`repeats/observations.html` では同じ U と A に対し、両方の観測から高さと強さを交換して再生する。観測が足りない箇所では補間や保持が入る。長い音素列に絞る場合は両方に `--minimum` を指定する。

- `python3 -m replay.exchange STUDY OUT FIRST SECOND COUNT` は一覧の a と b を FIRST と SECOND、n を COUNT に指定する。場所は `train/節番号/音番号` または `holdout/節番号/音番号`。番号は0始まり。
- `python3 -m replay.clock STUDY OUT train LO HI AT --cycles` では半開区間 LO から HI のうち AT の1行の高さを交換する。時刻は指定した区間の先頭から数えた10 ms単位。両隣にも発声指示がある行を指定する。FS01 の積分を通って後続の第 h 倍音に残る差は休止まで `h × 0.010 × ΔHz` 回転。1回転と半回転の対照、後続の位相だけを戻す対照を保存する。表示する場合は前後に30 ms以上余白を取り、30秒以内に収めて `replay.lab` に `--clock OUT` を渡す。
- `python3 -m replay.readback STUDY CTC VOSK_MODEL OUT KANA_FILE` は一行一文のかなを複数経路で発声させる。追加で vosk と [日本語モデル](https://alphacephei.com/vosk/models) が必要。生の音量と正規化後で CTC の音素編集距離を比較し、Vosk の文字列も残す。`replay.lab` には `--sentences OUT` を渡す。学習時と同系統の認識器に由来する偏りに注意する。

### DM02 の上下限と七つの音源を追う

```sh
python3 -m replay.limits "$study" "$wav" "$work/limits"
python3 -m replay.oscillator "$work/limits" "$work/osc"
python3 -m replay.phase_pair "$study" "$wav" "$work/limits" "$work/paired"
python3 -m replay.coverage "$study" "$wav" "$work/limits" "$work/inspection" \
  --oscillator "$work/osc" --matched "$work/paired"
```

`inspection/limits.html` で音素ラベルの外まで見る。Neon の推定が420 Hzを超え、二つの推定が P の選択条件を満たし、記録された命令が0より大きく420 Hz未満になった行だけを420 Hzにする。録音と両方の合成音について、150〜300 Hzと350〜500 Hzの帯域差を20、40、60 msの窓で比べる。変更したい高さそのものに近い帯域を選んだ探索的な検査なので、広い範囲での改善は別に確かめる必要がある。

[観測用コード](replay/taps.mjs) は固定したレンダラのハッシュを検査してから、メモリ上のコピーで平滑、区間両端の揺れ、発振器の実際の回転を観測する。区間の終わりを編集して冒頭の出力にまで差が出るかも調べる。共通の乱数種だけでは周期の数が変わった後の雑音は一致しないことがある。[位相対照](replay/phase_pair.mjs) は無声音の乱数位相を周波数ごとにそろえ、七系統を個別に照合する。

### 発音の四つの規則と子音の境目

```sh
python3 -m replay.factors "$study" "$wav" "$work/factors" --dm02
python3 -m replay.contacts "$study" "$wav" "$work/factors" "$work/contacts"
```

音素列と長さを録音に合わせ、高さを一定にする。A の四つの表を一つずつ切り替え、全16通りをレンダラで鳴らす。FS01 では三つの乱数種、任意の `--dm02` で AKINA NEON も試す。計測済みの両端と照合した上で、音ごとに全24順序での誤差の変化を平均する。相互作用があると、単独で効いた量と平均の寄与は異なる。輪郭、音量を含むスペクトル、時間変化、破裂の大きさと時刻を別々に見る。

| マスクの値 | 有効にする規則 |
|---|---|
| 1 | 直前の響きの保持 |
| 2 | 音の前後による補正 |
| 4 | 破裂音などを除く音の両端の強さ |
| 8 | 閉鎖から解放にかけての形 |

`contacts/contacts.html` では、採点対象の各破裂音の直前または直後の1行だけ、端の強さの補正を省いた譜面に差し替える。比較する子音の全バイトが変わっていないことを確認し、再生波形の先頭と末尾の5 ms、中央区間を分ける。20 msの観測窓は隣の音を含むため、両端5 msを除く10 ms窓でも再計測する。同じ譜面が複数箇所にあるときは、その箇所を直接行き来できる。子音のバイトが同じでも、窓の重なりや雑音の乱数で波形に差が出ることがある。結果は開封済みの録音を使った探索として扱う。

破裂の規則を入れると、基本形が指定する解放位置の2行前から子音の末尾まで上書きされる。短い子音では隣接補正が全行で消える場合がある。画面で同じ譜面になった二音を選ぶと、書き込み前後の141座標とFS01の132バイトを10 msずつ比較できる。`contact.koe` と `contact.wav` は対象の子音だけを上書き前の指示に戻した検査用。前後の音は同じ譜面で、同じ節に検査対象が複数あれば全てを切り替える。

### 節の音高を中心、幅、山谷の形に分ける

```sh
python3 -m replay.prosody "$study" "$wav" "$work/prosody"
```

`prosody/prosody.html` で各節の録音、AP、APの高さを平行移動した音、さらに幅を合わせた音を聴く。平らにする対照も選べる。音素と時間割は共通で、強さの指示は AP のまま。音高を変えると FS01 の位相の進み方も、周期成分や残差への配分も変わりうる。最初に表示するのは山谷の形の誤差が最大の節。

節内の規則値 x と録音からの推定 y の平均二乗誤差を、次の三項に分ける。高さは半音、強さは A に足す dB で比較する。有効な行に音ごとの重みを均等配分し、全体を通じて一音一票にする。

- 中心の差の二乗
- 標準偏差の差の二乗
- 山谷の形と位置に対応する `2 × ［標準偏差の積 − 共分散］`

検証済みの平均絶対誤差を再現できたときだけ出力する。録音から中心や幅を借りた条件は、開封後にどこが外れたかを見るための実験。未知の文からその値を当てる能力は別に検証する。比較点を増やすための補間はしない。各節の指示値、採点対象となった点、条件を厳しくした再集計は `prosody.json` に残る。

### 同じ音の並びに現れた二つの言い方を移す

```sh
python3 -m replay.gesture "$study" "$wav" "$work/gesture" --reading 'あのね、きこえる？'
```

`gesture/gesture.html` で録音の二箇所を聴き、別の読みと高さを替える節を選ぶ。🍎 と 🦍 は各回の高さの曲線を移す。🎺 と 🐼 は移した後、行ごとの半音の平均を変更前の節にそろえる。時間、強さ、音色の指示は固定。四つの音を共通の倍率で WAV に保存できる。曲線の係数と節に与えた高さの列は JSON に残せる。

録音中の同じ推定音素列に対して、両方で高さが測れた音を一対ずつ比べる。音ごとに、220 Hz を基準とした半音の中央値を一つ取る。最初の比較点を −1、最後を +1 として、音素番号を x に写す。比較から外れた音の間隔を保つ。比較点が四つ以上の組で、各回を同じ位置・同じ重みで最小二乗近似する。定数、一次式、二次式の各々で、二つの式の係数差が高さの差を直接近似した係数と一致することを検査する。

位置を固定して一対ずつ抜き、その点の差を残りの点から予測する。条件ごとの採用数、係数、全点の誤差と抜いた点の予測は `gesture/curves.json` に保存する。組同士で区間が重なることがある。これは開封後の探索であり、新しい文の言い方を選べるかは未検証。

転写先では節を音素数で等分し、各音の長さに合わせて式を10 ms刻みの行の中心で評価する。無声区間にも指示値は存在するが、実際の発振は合成器が決める。図は符号化前の指示で、DM02 の音高範囲や FS01 の位相とスペクトル配分が出力に影響する。


## 動作確認

```sh
python3 -B -m unittest test_algebra
```

人工データで合成則、分割の検査、出力バイト、誤差集計、反例の再生経路を確かめる。音の出来は手元の録音と聴き比べる。採点後に見つかった別の仮説は次の独立した実験で検証する。
