# AKINA で発話、発音、韻律を一緒に書く

かなから声を作るときはここから始める。AKINA が読みと手元の規則表を一回の発声計画にまとめる。Genesis は表を作り、同じ計画を検証する。Kokoro は話し方を計画に与える。DM02 は計画を演奏するための既存の8バイトの行。音を足し引きする指定はない。

```text
AKINA NEON 1
UAP
U speed=1.1
A variants=on
P direction=rise contrast=0.8
SAY きいて、できた？
REST 10
MIND want=0.5 doubt=0.3 valence=0.4 focus=1
SAY できた！
```

この例を作業ツリー外の `line.akina` に置く。Node.js 22 以上。規則表は Genesis の `voice.laws.json`。演技指定には同じ規則表から作った `units.json` も使う。録音、規則表、譜面、演奏結果は手元に置く。公開用の表は同梱しない。

```sh
a=concepts/akina/akina.mjs
d=$(mktemp -d)
node "$a" compile "$HOME/line.akina" "$d/line.dm02" "$HOME/voice.laws.json" "$HOME/units.json"
node "$a" render "$d/line.dm02" "$d/line.wav"
node "$a" extract "$d/line.dm02" "$d/rows.akina"
node "$a" compile "$d/rows.akina" "$d/again.dm02"
cmp "$d/line.dm02" "$d/again.dm02"
```

## 何がどこで決まるか

|命令|次の SAY に効く操作|
|---|---|
|U|発話の時間配分。前後の音や句の位置で調整する。速度 `speed` は 0.5〜2、初期値1。実験用の `fixed` は各音素を2〜40行にそろえる|
|A|前後の接触、破裂、母音への移行を計画する。`variants=on` は表が許す短い無アクセント母音の無声化。`link=on` は表にある韻律との連動。双方とも初期値 off|
|P|`direction` は auto、pooled、level、rise、fall。`offset` は −12〜12半音、`contrast` は0〜2倍、`gain` は −30〜6 dB。初期値は auto、0、1、0|
|MIND|一声への演技指示。`want`、`doubt`、`arousal` は0〜1、`valence` は −1〜1、すべて初期値0。`focus` は音のまとまりを先頭から0、1、…と数える。長音は直前に含め、促音への強調は不可。指定がなければ焦点なし|

- ヘッダ直後に `UAP` を一度書く。U、A、P の行を省いても三つの規則はすべて働く。各設定は一声ごとに戻る。MIND のない譜面ではコマンド末尾の units ファイルは不要。異なる規則表用の units や規則表の渡し忘れを拒否する。
- 一声はかな360文字、前後の余白を含めて30秒まで。読みの空白は句切り。通常の譜面では語頭や句末の「っ」を拒否する。局から明示的な拍が渡る場合は促音を独立した閉鎖として扱う。音の代用があれば `events` の `requested` と `symbol` に残る。
- `ROW`、`REST`、`PLAY` は同じ譜面で使える。各行は10 ms。指定済みの `PLAY` が切り出すのは展開後の行で、終端は含まない。全体は600秒まで。列の並べ替えや切り出しで、合成器の前後関係や乱数の位置は変わる。
- `extract` は演奏用の行を復元する。かな、心理状態、規則の選択を逆算できないので、編集するには入力の譜面も残す。`UAP` を書かない既存の譜面は以前と同じ。規則表の読み込みに失敗した場合に旧来の読みを使うことはない。

## 研究と再生を同じ実装で扱う

- [algebra.mjs](algebra.mjs) が発声計画を作る。[mind.mjs](mind.mjs) が出来事から演技を、[direction.mjs](direction.mjs) が計画上の動きを計算する。連続した対話には `perform` を使える。人の内面の推定は行わない。
- [score.mjs](score.mjs) の `planUtterance` は一声、`compileScore` はテキスト譜面全体を扱う。計画があるときは `encode8(plan.frames)` に直接渡せる。内部の DM02 への変換は共通。波形から音高を推定し直す処理はない。規則から指示された有声の高さを215〜420 Hzに制限する。声の強さや調音位置にも出力範囲がある。表の全情報が8バイトに残るわけではない。
- `compileScore` の `phrases[].start` と `end` は PLAY 適用前の行番号。`events` と `audit` は各一声の先頭を0とし、出力範囲に制限した行は `bounded`、無声は `unvoiced`、弱すぎて休止にした行は `quiet`。出力順は `play` の `from` 以上 `to` 未満を `at` から置く。
- `encode8` が返す `rows` は範囲を制限した直後の指示で、まだ量子化していない。`score` と `bytes` は8バイトに量子化した後の譜面と演奏データ。別々に範囲を計算せず、制限の記録には `audit.bounded` の行番号で `rows` を参照する。
- [codec.mjs](codec.mjs) は Neon の 32bb2e4 由来の S14 系。7成分は同じ合成の途中で取り出す。9253889 の別の子音処理は未採用。
- `node --test test/akina_uap.test.mjs` は公開の人工入力で Genesis 3c90748 の出力と照合する。演奏の再現、可読性、好みはそれぞれ別に判断する。

### 司会の息と摩擦音

司会の出音を調べるには `instrument(encode8(plan.frames), { announcer: true })` を使う。通常の S14 と同じ譜面と乱数列で、48 kHz・10 ms の演奏だけが対象。比較時には同じ乱数種で `separateDm02(bytes, { seed, announcer: true })` とオプションなしの演奏を照合する。

- 摩擦の続く区間で毎回独立の位相を生成すると、Hann 窓の重なりで期待電力が 1 と 1/2 の間を 100 Hz で往復する。隣り合う窓の二乗和を周期平均 3/4 に合わせ、端では補正を滑らかに戻す。破裂、摩擦の開始と終了、調音方法の切り替わりには元の窓を残す。
- 有声区間では共鳴を通る本体と別経路の息で強弱の時刻が違う。高域の息を強める位置を発声周期上の流量の山から 5/12 周と 1/3 周後に置き、電力の変調深さをそれぞれ 1/2 と 1/3 にする。これらは二つのフィルタで中域との強弱のずれを減らすために比較した経験値。各周期の流量モデルから従来の二乗平均を計算し、再配分後の期待電力を合わせる。個々の実現値とフィルタ通過後の音量には差が出る。
- 声道の周期音と息、上の帯域の周期音、有声摩擦と破裂は同一。解析器を追加せず、発音時刻・音高の指示も変えない。テストが扱うのはこの保持と機械的な脈動で、明瞭さや魅力の判定は含まない。
