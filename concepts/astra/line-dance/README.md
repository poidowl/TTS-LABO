# Line Dance · 声はふたつ、喉はひとつ

Two KOE1 parts share **one** deterministic 48 kHz player. An original 120 BPM duet, a same-note relay and a continuous timbre change test the same playback function. All sound comes from the repository's mathematical synthesizers. There are no recordings, learned weights or new KOE1 fields.

## 聴きどころ

- `LineDance.wav` は20.4秒。左の明るい声と右の低い声が「右、左」と応答し、8〜12秒で12組の三度を歌う。最後の「ラインダンス」は同時に発声する。
- `LineDance-SameNote.wav` は2.7秒。既存の KOE1 **一本**に、同じレ、同じ長さの「らー」を明・低・明・低の順に記録した。モノラル。高さと左右位置を手がかりから外せる。
- `LineDance-Glide.wav` は3.5秒。1本の譜面の中で明 → 低 → 明と連続的に移る。発声中の320行にはすべて同じ基本周波数 293.65625 Hz を記録した。再生時の微小な揺らぎは残る。
- `LineDance.html` はこの3演目をオフラインで再合成する。ソロ、ハモり反復、WAV と元の .koe の保存に対応。「一息で往復」の2本の曲線は合成後の PCM を60 ms Hann 窓で基音・第3倍音に射影した振幅。
- `LineDance-AB.wav` は「みぎ、ひだり。いっしょに、おどろう。」を明の専用版 → 共通版 → 低の専用版 → 共通版の順で比較。前後の静けさを短くし、各例の標準偏差を0.079、ピーク上限を0.86に調整した。知覚音量の一致は未確認。
- `Spacing.wav` は低い声の専用版 → 共通版 → 共通版に句間の休みを記録した版。低い声の短い台詞で音声認識が語を取りこぼす例がある。休みだけで結果が変わる例もあり、聴き取りが一律に良くなるとはいえない。

## Reproduce

Run from this checkout's root using Node 20 or later. Tested with Node 24.22.3. Playback and six unit tests require only this branch. The CLI creates new files and refuses to overwrite existing output.

```sh
D=concepts/astra/line-dance
node --test "$D/test.mjs"
node "$D/run.mjs" play path/to/relay.koe relay.wav
node "$D/run.mjs" duet path/to/bright.koe path/to/velvet.koe duo.wav
```

Generating the scores also requires the Solo02 WebAssembly module, the two preset implementations and their imports from [Neon at 081987d](https://github.com/poidowl/TTS-LABO/tree/081987d92a0553736095dcbb208ed67099835a09). Use a separate, trusted checkout. No network is needed during synthesis.

```sh
D=concepts/astra/line-dance
REV=081987d92a0553736095dcbb208ed67099835a09
git fetch origin "$REV"
git worktree add --detach ../line-dance-neon "$REV"
N=../line-dance-neon
LINE_DANCE_NEON="$N" node --test "$D/test.mjs"
node "$D/run.mjs" demo "$N" ./out
node "$D/run.mjs" write "$N" bright 'みぎ、ひだり。' 1 bright-line.koe
node "$D/run.mjs" write "$N" velvet 'みぎ、ひだり。' 1 velvet-line.koe speech
node "$D/run.mjs" play velvet-line.koe velvet-line.wav
```

In the standalone bundle use `N=.` and omit the Git steps. The duet, relay and glide use the default `grid` timing. `speech` optionally adds rests for the lower voice. Open the generated HTML in a current browser with JavaScript and Web Audio. The page decodes its embedded scores on the device.

## どこを共通化したか

`upstream.mjs` が Solo02 のかな譜から Neon の `magical_mirai` と `v11_natural` を呼ぶ。後者は基準版と同じ F0 倍率1.18、シフト −0.35半音。両方とも話速1.00で比較し、ダンスでは拍に合わせて短い台詞ごとに話速を決めた。実際の歌手との類似性は評価していない。

`resolve.mjs` が母音の入りと抜け、倍音の強さ、息の配分、揺れ幅を既存の52バイトに反映する。低次8倍音は量子化後の包絡から計算した最小位相を引き、差を保存する。`stage.mjs` で音程を移すときも、同じ位相を再生できるよう差を計算し直す。各フレーズのレベル合わせには共通レンダラでの仮再生を使う。

`play.mjs` は `play(bytes)` だけで鳴る。声名、譜面上の役、台詞、別の音声を受け取らない。中域の非周期成分と有声包絡の比から、息を声道に沿わせる割合、摩擦成分のフィルタの幅、高次倍音の位相変調の深さを連続的に決める。これらの結び付けと係数は仮説。二つの設定以外への汎化は未検証。

`bend.mjs` は両端の有声包絡を振幅で、息をパワーで、復元した低次位相を最短の円弧で補間する。中間の倍音エネルギーを見積もって倍率を補正し、もう一度 KOE1 に量子化する。再生は1回。出力波形のクロスフェードは使わない。

## 比較の限界

- 完全な10 ms行のみを受け付けるオフラインの試作。出力は48 kHz。最大10分。無声区間は前後最大15行の幅を参照し、音量は全体から決める。リアルタイム配信向けの因果性はない。attackTilt は使っていない。
- 低い声の専用版にある末尾の時間伸縮、180 msの残響処理と適応フィルタは移植していない。85 msの句間休止は任意で9行と8行を交互に追加する。ダンスの発声時刻は譜面で指定する。
- この版の V11 は有声行で 0〜255 を −96〜0 dB に対応させて書き、KOE1 は −95〜+32.5 dB で読む。たとえば −30 dB は175になり、−7.5 dB と読まれる。無声行はその変換を通らない。今回は専用版と比較するため既存のデコード値を維持した。これが聞き取りの原因かどうかは未確定。
- コードだけを追加した。通常の KOE1 コーデック、Neon の専用レンダラ、配信の設定は変えていない。

## Optional motion check

```sh
node "$D/compare.mjs" "$N" ./motion-work
python3 "$D/motion.py" ./motion-work
```

Requires a little-endian host and NumPy. Compare each dedicated synthesizer to the common player with either the upstream baked rows directly or the same rows after compilation. F0 bytes stay fixed in each pair. These are ten original synthesized lines per setting, used during development.

A 50 ms Hann window on a 10 ms grid gives 28 ERB-spaced band magnitudes. Normalize each vector, difference 13 consecutive vectors, center the 12 differences, and compute the participation ratio `tr(G)^2 / ||G||²` of the Gram matrix. Require F0 above 60 Hz and reference magnitude above 1% of its utterance peak at all 13 rows. The lower reference uses its own row centers, skipping extra rest and tail time. Require at least ten eligible windows per line. The consonant drill has only two and one, respectively.

In nine eligible lines per side, median within-line mean absolute dimension error against the dedicated version fell from **0.150 to 0.017** for the bright part and **0.378 to 0.118** for the low part. All 18 paired differences had this direction. Windows overlap and the same texts recur. The measurement describes short-term spectral motion. It does not measure identity, cuteness, word recognition or listening preference.
