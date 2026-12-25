# Genesis 01 — Nukumi with full assistance

TTS-LABO is the audio section of Project Genesis, part of 文心局.

Can the presenter deliver a new script using speech gestures collected from other lines?
Start with every available aid. Keep the source of each choice inspectable.

## Languages

[4言語で話者と発話先を分ける研究経路](shared/README.md) では、抽出元と発話先を独立に選べます。公開コードだけで4言語のWAVを生成でき、声の響きがどこまで移るかを測れます。

### 従来の経路

| 言語 | 発音の組み立て | WAV に必要なもの |
| --- | --- | --- |
| [日本語](algebra/README.md) | かなと拍から発声を計画 | 手元の Genesis 規則表 |
| [English](english/README.md) | 米語の39音素と音節の強勢から発声を計画 | 内蔵の音響規則で合成可能。英語用 `en-1` または共通 U/A/P v1 を任意で指定可能 |
| [Español](kokoro/README.md#スペイン語ラテンアメリカ式-seseoの合成) | ラテンアメリカ式の読みを既存の音素に近似 | 手元の Genesis 規則表の組。音素列の表示だけなら不要 |
| [Català](kokoro/README.md#カタルーニャ語中央カタルーニャ語の合成) | 中央カタルーニャ語の強勢と母音弱化を既存の音素に近似 | 手元の Genesis 規則表の組。音素列の表示だけなら不要 |

4言語とも FS01 で鳴らせます。英語も共通 U/A/P v1 を読み込めます。英語専用の `en-1` は音素と強勢ごとに響きを記録し、他言語では使いません。

リポジトリのルートで、話者データを用意せずに英語の音声と、スペイン語・カタルーニャ語の音素列を試せます。

```sh
out=$(mktemp -d)
node concepts/genesis/english/cli.mjs "Hello, world." --wav "$out/hello.wav"
node concepts/genesis/kokoro/spanish.mjs --text "¡Feliz Navidad! ¿Cómo estás?" --print-phones
node concepts/genesis/kokoro/catalan.mjs --text "Bon Nadal i feliç any nou!" --print-phones
```

## Offline research

[発話・発音・韻律の代数](algebra/README.md) takes a private recording to editable rules and generates new kana through Genesis FS01/132 and AKINA NEON/DM02. It runs separately from the presenter and MAXI.

[発話の心理モデル](kokoro/README.md) adds a local experiment on the next speaking decision, timing and delivery. A pair of histories can give identical first sounds and different continuations.

## First run

LIVE cec867a. Each host collected 11,600 mora units across 59 consonant/vowel keys from 500 lines. Each rendered 20 held-out combinations with 358/358 mora matches. The two banks remain separate on their hosts. This measures lookup coverage. The sentences share templates and the query engine supplies reading, duration and pitch. Voice identity, naturalness and generalization to unrelated scripts remain open.

## Private playback

Python 3.10+, NumPy, Node 20+, local query service and the pinned private pilot pack required. Set NUKUMI_PRIVATE_VOICE_DIR outside this checkout. Keep both maxi-v1-0 and maxi-v1-1 directories under that root on the same host. Only move private files over the private LAN. Keep all outputs local and observe source terms and credits.

    python3 -B concepts/genesis/check.py
    echo '今夜の一曲は、だれのリクエストかな？' | python3 -B concepts/genesis/say.py

The smoke test uses simulated records and the pilot. The second command checks all 1,000 records, queries the reading and prosody, selects FS01 spans, fills uncovered moras with the pilot, then renders with Sparkless. It writes voice.koe, voice.wav and trace.json in a fresh genesis-* directory under the private root. Source IDs are zero-based. Source and output intervals are half-open 10 ms frame ranges. Unselected spans retain the pilot output. The voice service supplies no target waveform during playback.

## 創声記（1）マキシ補助輪ぬくみ

文心局のプロジェクト「Genesis」。その音響セクションを担うのが TTS-LABO。最初の研究対象は、局アナのぬくみ。

初見の台本を、別の台詞から集めた発声でどこまで喋れるか。読み、長さ、音程は外部の音声合成エンジンに頼る。選んだ発声の出所を手元に記録する。

最初の両機合計は1,000文、23,200モーラ分。各機で別々に試した計40文は定型句の組み替え。716モーラすべてに候補があった。聴感の満点は未確認。統合版の次の試験では、素材と文型を共有しない生放送の台詞を使う。

## ぬくみの並列実験 / Parallel experiments

`say.py` が動く環境で、リポジトリ直下から実行します。公開コードだけで試す場合は最後のテストを使えます。出力は毎回 `NUKUMI_PRIVATE_VOICE_DIR` 内の新しい `parallel-*` に置きます。試聴ページのパスは開始時に表示されます。

```sh
python3 -B concepts/genesis/parallel.py --jobs 3 --rounds 2
```

ローカルの OpenAI 互換サーバーを使う場合、モデル名は手元のものを指定します。Mac で長時間試す例です。

```sh
caffeinate -i python3 -B concepts/genesis/parallel.py --model qwen3:8b --jobs 3 --rounds 30 \
  --goal 'ぬくみの声を保ち、ノとネの硬い入りを減らす' \
  --text 'あのね、今夜は晴れそうやね。' --text '次の曲、いってみよう。'
```

- LLM は1周に1回、各班の親の式、基準値、直近2周の結果から6案を返します。既定の接続先は `http://127.0.0.1:11434/v1/chat/completions`。変更は `--endpoint` で、HTTP ループバック限定です。ローカル推論専用のサーバーを使います。モデル未指定・通信失敗・不正な式・重複案では該当班が内蔵式を試し、出所を表示します。
- 式は [lab_rules.py](lab_rules.py) の変数・定数・四則演算・絶対値で組めます。出力範囲は班ごとに固定。A は発声素材の順位、B は隣接素材の接続コスト、C は母音の長さ、D は周波数別のゲイン、E は Sparkless に渡す直前の部分音の位相補正、F は評価式を担当します。Sparkless 本体は既存の固定版を使用します。
- 台詞ごとに読みと基準ガイドを一度取得。A〜E は同じ基準から一要因ずつ独立に実験し、最大 `--jobs` 本を並行実行します。長さが変わる場合はガイドも再生成します。各班の歴代首位のうち基準を上回った式をまとめて再合成します。2班に満たない場合は当周の比較可能な上位2班を試します。合成に失敗した班は記録して次に進みます。
- 固定損失は標準偏差で正規化後の最大隣接差、二階差分の標準偏差×10、10 ms RMS の平均絶対段差×10 の和を台詞間で平均します。低い順に表示します。素材の欠落増、長さが基準の80〜120%外、各測定値の35%超の悪化は保留。声の同一性・読み・自然さは耳で確認してください。
- F は基準音にクリック・雑音・断続的な無音を加え、元音との差が全条件で正になる式を比較します。最小の相対差を改善すると次の実験に引き継ぎ、参考値を experimental_loss に記録。固定損失による順位も残します。
- 毎周 `index.html` と `results.json` を更新します。各試行の WAV・FS01・素材の選択履歴を一緒に保存します。既定は2並列・3周、指定は1〜5並列・1〜300周。配信への反映は手動です。

```sh
python3 -B -m unittest discover -s concepts/genesis -p test_parallel.py
```

## 独立テーマを並行して調べる / Institute

Genesis 01 の非公開環境で実行します。上の並列実験と同じ `NUKUMI_PRIVATE_VOICE_DIR`、pilot、両バンク、ローカルの音声サービスが必要です。研究ごとに問い、測定値、終了条件が異なり、共通の総合順位は付けません。

### 1. 比較用の音声を一度作る

```sh
cd concepts/genesis
python3 -B institute.py --prepare research.tsv
```

表示されたフォルダがコーパスです。TSV は分割名（train/test）、台詞、期待する発音のかなをタブで区切ります。各台詞についてぬくみの FS01 と WAV、素材履歴、同じ台詞の VOICEVOX（話者69、24 kHz）を保存します。同一読みの分割間重複を拒否します。同梱6文は動作確認用です。実験では素材集と重複しない文を増やし、読みを確認してください。

### 2. 研究を走らせる

音声認識にはローカルの日本語 Wav2Vec2 CTC ディレクトリ（例 jonatasgrosman/wav2vec2-large-xlsr-53-japanese）を指定します。実行する Python 環境に torch、transformers 4.57系、scipy、pykakasi が必要です。private root に .venv がある場合はその環境を使用します。別の ASR の結果も、corpus.json の各行の `asr` に独立に認識したかなを入れて使えます。空文字は全脱落です。全行にあれば --ctc は省けます。

```sh
python3 -B institute.py --corpus /path/to/corpus --ctc /path/to/japanese-ctc --jobs 2
```

- **響き**　40 ms の有音窓で帯域電力を正規化し、帯域ごとの中央値から平均を引いたスペクトル包絡の近似値を比較。train の平均絶対差が改善したときだけ FS01 の部分音ゲインを採用します（±5 dB）。最大5回、目標0.5 dBまたは更新幅が小さくなるまで。test の調整前後を測り、試聴用に基準・調整・手本を並べます。音高や母音の長さの影響も残ります。
- **聞き落とし**　基準音を正解文なしで認識し、かなの最小編集距離から挿入・置換・脱落と文字誤り率を計算。文脈別の分母は正解側の出現数、分子は置換と脱落です。挿入は別計上。編集位置は文字番号で、音素境界ではありません。漢字読みの変換ミスも含むので raw と decoded を照合してください。集計できない文は skipped に残ります。
- **篩（sieve）**　ぬくみの訓練文から帯域のバランスを学び、未知の文の乱れを補正します。下の実験手順を参照。
- **追試**　モデルなしの既定では響き班の調整音を篩に通します。ASR も単独かなで再集計し、文の長さと脱落率を比較。相関は3文未満または分散ゼロなら null です。試聴・研究台帳・全測定結果は実行時に表示される index.html から開けます。1研究が失敗しても他を続行し、最後に終了コード1を返します。

### 歴代の耳と発声実験

既定の第1世代は響き・ASR・篩・耳・引越・KUDA の6研究。並列数は --jobs で指定します。Node 20 以上を使用。新しい3研究だけを試す場合は次を --studies に渡します。

```json
[
  {"method":"ears","question":"どの文で過去の聴感に対応する指標が反応するか"},
  {"method":"hikkoshi","question":"部分音の音量を滑らかにするとどうなるか","strength":0.5},
  {"method":"kuda","question":"薄い抑揚の追加で聞き取りやすさが変わるか","strength":0.5}
]
```

- **ears** は全行の voice.wav を Air-Caress と yata_ear_bridge に通す。click、jerk、caress、反応数 flags、観測された F79〜F93 のスコアを保存。反応した項目の過去の聴感コメントは試聴画面、数値根拠は result.json。既定のモデルなし第2世代では同じ文の ASR 脱落率と click の相関も調べる。文単位の探索であり、因果関係は判断できない。
- **hikkoshi** は引越の critDamp を部分音の合計レベルに前後方向から適用。部分音が2本以上ある50 ms以上の連続区間で、部分音の振幅を最大±3 dB調整する。残差は固定。
- **kuda** は KUDA の f0Rule と ACCENT_KAWAII から得た相対曲線で各部分音の周波数を最大±1半音動かす。位相、残差、長さは保持。倍音以外の部分音も動くため音色の変化や位相の乱れも試聴する。読みと trace.json のモーラ数が合い、全モーラに素材がある文を使用。読みからのアクセント推定で、子音の終了時刻はモーラ先頭で近似する。

引越・KUDA は test の同じ FS01 を配信用 render.cjs で基準と候補に描画する。strength は0〜1。0 は無加工。台詞ごとに base.wav、candidate.wav、candidate.koe を研究フォルダ内に保存。changed は FS01 が変わった文数。delta_ は候補から基準を引いた値。--ctc があれば基準と候補をそれぞれ再認識し、かなの文字誤り率も比較する。保存済み asr は候補の認識には使わない。指標は試聴の手掛かりで、配信への自動採用は行わない。

ASR の脱落候補は前後150 msを含めて再生できる。すべての最小編集経路で脱落する文字だけを対象に、拗音などの小書きかなをまとめ、合成時のモーラ区間を参照する。素材履歴が欠ける場合や区間数が合わない文では切り出しを省く。表示時刻は合成時の推定位置で、認識器の確定時刻ではない。

### 3. 研究方法を追加する

`--model qwen3:8b --waves 4` のようにローカルモデル名と世代上限を指定すると、各世代の完了後に直近6件の台帳を渡し、次の問いと方法を最大3件提案させます。既定の接続先は `http://127.0.0.1:11434/v1/chat/completions`。--endpoint は HTTP ループバック限定。台帳にはかなやエラー情報も入るためローカル推論専用サーバーを使います。同じ条件は省略し、空配列で提案終了。接続エラーは台帳の notes に残します。

人が書いた研究計画は --studies plan.json で指定します。例は2世代で新しい測定器を作り、ASRとの関係を調べます。

```json
[
  {"question":"聞き落としはどこか","method":"asr","context":1,"min_count":2},
  {"question":"高域を伴う急な立ち上がりがあるか","method":"probe","ms":20,"expr":"(rise+abs(rise))*high","percentile":95},
  {"wave":2,"question":"その指標と誤り率は連動するか","method":"derive","sources":["r1-1","r1-2"],"expr":"probe","against":"cer"}
]
```

probe はぬくみの基準音を10〜80 msの窓で測定。rms、rise（隣の窓とのRMS差）、zcr（符号反転率）、low・mid・high（80〜600、600〜3000、3000〜8000 Hz の電力比）から四則演算と abs で測定器を組めます。derive は前の世代の研究を文番号で内部結合し、数値列から新しい指標を作ります。ID は r世代-受付番号。同名の数値列は結合できません。探索後は別の素材で再検証してください。

新しい処理は --plugin /path/to/example.py で追加し、計画の method に example を指定できます。信頼するローカル Python コードを直接実行します。関数 `study(ctx, spec, out)` は ctx.rows（各行に id、clip、reading、split）、設定辞書、専用出力先を受け、`{"summary": {...}, "features": [{"id": 0, "my_metric": 1.2}]}` 形式のJSON化可能な値を返します。共有データは読み取り専用として扱います。モデルが提案できるのは組み込み8方式と計測式です。

テストはこのディレクトリで `python3 -B -m unittest discover -p 'test_*.py'`。

### ぬくみの声の篩 / sieve

Neon の DM01 にある「話者の特徴から外れた動きを抑える」という発想を Genesis の FS01（132 B/10 ms）に適用します。学習には手元の train 側のぬくみだけを使います。上の institute.py の既定実験で動きます。ASR やモデルを使わず単独実験を行う場合は、次を --studies に渡します。

```json
[{"method":"sieve","question":"元の声を保って乱れを抑えられるか","rank":5,"strength":0.75}]
```

- 部分音と残差をそれぞれ8帯域に集計。部分音優勢のフレームで、相対エネルギー16変数を主成分分析します。32フレーム以上の訓練データと test 側の発話が必要です。rank は1〜12。各軸の2〜98百分位を外れた分と残差の許容幅を超えた分に補正を掛けます。
- 80 ms 以上連続して音量が平坦な区間には訓練時の典型的な音量曲線を使います。単発の急な音量変化も抑えます。strength は0〜1で最大補正量は8 dB。無音や残差優勢のフレームを避け、振幅だけを変更します。周波数、位相、長さは保持します。発音の誤りや別人の声を直す機能はありません。
- test の同じ文で、無加工・音色の偏り・平坦な音量・帯域ごとの乱れを比較します。10 ms ごとに出力波形の0〜12 kHzを1 kHzずつ集計し、元の出力との対数電力の平均絶対差を dB で表示。gain は補正前の差から補正後の差を引いた値です。clean.after は無加工音への副作用です。before がほぼゼロの条件は復元能力を判定できません。話者の同一性と聴感は試聴してください。
- source に前世代の resonance の ID を指定すると、調整音の補正も測定します。candidate は元のぬくみとの時間別の差、teacher_envelope_db は響き班と同じ尺度での手本との差です。尺度が違うので各項目の前後を比較します。既定のモデルなし運転で2世代目に自動実行します。

実験フォルダの model.json を別の FS01 に適用できます。結果は新規ファイルに書きます。モデルと試聴素材は非公開フォルダで管理してください。

```sh
python3 -B sieve.py /path/to/r1-3/model.json /path/to/voice.koe /path/to/filtered.koe --strength 0.75
```
