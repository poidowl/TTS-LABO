# AKINA × Neon · 配信音から譜面を作り、譜面だけで再合成する

**[かなと演技指定から声を作る。発話・発音・韻律の譜面](UAP.md)**

48 kHz のモノラル音声を、同じ時間軸の二つの楽器で弾き直す。既存の AKINA に
`neon` サブコマンドを追加した。従来の AKINA、かなからのコンパイル、配信設定は変えない。

|音を作る方法|入力がなくても再生できるもの|失うもの・注意点|
|---|---|---|
|Neon DM02|10 ms ごとの発声指示8バイトから7系統を鳴らす。テキスト譜面を編集できる|推定 F0 の折返し、調音モデル、乱数、前後の行が作用する。入力の位相は保存しない|
|FS01|独立した部分音10本と12残差帯域。48 kHz、52バイト版を使う|基音を推定しない。部分音の位相は量子化、残差の位相は乱数で作り直す|
|入力の時間周波数分解|なし。比較用に入力の複素スペクトルを使う|配信音にはマイク、環境音、圧縮の影響も含まれる。話者の器官を分離できるわけではない|

録音から発話・発音・韻律の規則を求め、新しいかなに使う場合は [Genesis の三つの代数](../../genesis/algebra/README.md) を参照。
`akina.mjs genesis` は同じ DM02 の譜面と、Genesis の 132 バイト版 FS01 を書き出す。このページの部分音比較には 52 バイト版を使う。

## 実験を始める

リポジトリ直下で Node.js 22 以上を使う。入力はモノラル 48 kHz の RIFF WAV、
PCM16、PCM24、IEEE float32 に対応。全編をメモリに載せるオフライン実験。
長いときはメモリと出力先の残量を先に確認する。上限600秒。出力には新しい名前を使う。
譜面も声を再現できるため、音声、譜面、測定値、HTML は作業ツリーの外に保存する。

```sh
d=$(mktemp -d)
a=concepts/akina/akina.mjs
node "$a" neon study /path/to/mono.wav "$d/take"
mkdir "$d/scores"
cp "$d/take/body.akina" "$d/take/partials.koe" "$d/take/take.json" "$d/scores/"
node "$a" neon replay "$d/scores" "$d/replay"
cmp "$d/take/full.wav" "$d/replay/full.wav"
cmp "$d/take/partials.wav" "$d/replay/partials.wav"
```

`study` はコード化した DM02 をいったん AKINA に展開し、再コンパイルして
バイト一致を確認してから再生する。`replay` は指定した3ファイルだけを読み込む。
時間や乱数の位置が変わるため、途中だけ聴く場合も全体を合成してから切り出す。

試聴ページは Python 3 標準ライブラリのみ。開始位置と長さは 10 ms 行単位。
以下は先頭5秒の例。長さは入力に合わせて最大30秒まで。ページ内で同じ位置のまま
切替、区間反復、組み合わせの試聴、WAV 保存ができる。ブラウザでの組み合わせは
書き出した PCM16 の和。単独の7本とプリセットはそれぞれ量子化されている。

```sh
python3 concepts/akina/neon/listen.py "$d/take" "$d/listen.html" 0 500
python3 concepts/akina/neon/metrics.py "$d/take"
```

後者は任意。NumPy と SciPy を使い入力と同じ時刻のスペクトルと包絡の差を
`take/metrics.csv` と `take/metrics.json` に書く。既存の
`neon/koe3_audit/audit_koe3.mjs` に合わせ、対称 Hann 512点、10 ms 刻み、
70–10800 Hz に ERB 等間隔の64帯域を置く。帯域ごとのパワーの dB 差の絶対値を
平均する。低域には重複する FFT ビンがある。入力の log10(RMS + 1e-6) が −2.5 を
超える窓を active とする。無声・有声の判定ではない。全行の集計には末尾のゼロ詰めを
含め、別に従来の窓数でも集計する。音量補正や位置合わせはしない。
音の好み、発話の正否、可愛さは判定しない。

## 何を聴くか

- 🍎 `input` は解析に使った音。🦍 `full` は Neon の譜面から鳴らした音。
- 🎺 `three` は声道の周期音 `vt_per`、息と背景音 `vt_breath`、高域の周期音 `cloud_per`。
- 🐼 `four` は `cloud_noi`、`air_noi`、有声摩擦と破裂の `vfric_rel`、無声子音などの `unv_ola`。
  7本は合成器内の経路で、互いに直交する保証はない。和は DC 除去後、リミッター前の信号。
  `report.json` の合計誤差はリミッターも通して比べる。部分の和は自動正規化しない。
- `partials` は基音を推定しない FS01。部分音だけの `tones` と、部分音の欄を消し
  同じ種で鳴らす `residual` を独立に出す。Sparkless の H1 推定は使わない。
- `guided` と `guided_other` はこの FS01 の再合成を🎺側と🐼側に配ったもの。
  各時刻・周波数の🐼側の比率は、🐼のパワーを🎺と🐼のパワーの和で割った値。
  両者がゼロのときはすべて🎺側。位相は FS01 側を使う。両方残し、聞き取りへの
  影響を検討する。どちらの経路にも声は入りうる。一律の抑制は行わない。
- `hybrid`、`hybrid_other` は同じ比率を配信音に適用した対照。入力の位相が必要。
- `ridge`、`attack`、`diffuse` は入力だけで分けた、時間方向に続く音、短く立つ音、残り。
  40 ms 正弦窓、10 ms 刻み、2048点 FFT。時間方向9行と周波数方向17ビンの
  パワー中央値を比べ、差の絶対値を和で割った割合を優勢な側へ、残りを第3成分へ配る。
  各成分を別々に逆変換し、和を `rebuilt` に保存する。入力に戻ることは分離の正しさを保証しない。

## かなで鳴らす、実測の行を書き換える

```sh
printf 'AKINA NEON 1\nSAY ほしのひかり\n' > "$d/line.akina"
node "$a" neon compile "$d/line.akina" "$d/line.dm02"
node "$a" neon extract "$d/line.dm02" "$d/edit.akina"
node "$a" neon render "$d/line.dm02" "$d/all.wav" full
node "$a" neon render "$d/line.dm02" "$d/three.wav" three
node "$a" neon render "$d/line.dm02" "$d/pair.wav" vt_per,vt_breath
```

`SAY` は Neon 由来のかな規則で、入力 WAV から未知の文章の読み方を学習しない。
`ROW f0 driveDb f1 f2 f3 nasal constr place` は DM02 の1行。
`REST n` は無音指示を n 行挿入する。部屋のノイズはデコーダに残る。
`PLAY start end` は定義した行の0始まり、末尾を含まない範囲。末尾に複数書くと順に演奏。
`render` は最終行の末尾まで鳴らし、`replay` は元のサンプル数で切る。
`take.json` に記録した長さを変える場合は、対応する両方の譜面も作り直す。

`pitch.json` には各窓の相関の局所ピーク、前の周期を考慮した候補、選択後の
局所補間、215–420 Hz への折返し、3行中央値、符号化後の値が入る。相関は確率ではない。
デコーダにはこの後にも音高制御がある。入力の音高を確定したことにはならない。

Neon の実装と分離箇所は [32bb2e4](https://github.com/poidowl/TTS-LABO/tree/32bb2e4defe33b0557e6effbdeb461c63e3b6030)
の `neon/dm01` と `concepts/neon/s14-separation` から移植。
既存の DM02 と FS01 を使う。Neon の全体統計と先読み、時間周波数分解の前後窓により
未来の行が手前の音に影響する。配信用の因果性や聴感の合格を主張しない。
