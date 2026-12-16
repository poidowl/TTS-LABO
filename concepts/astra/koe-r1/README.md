# KOE-R1 • editable voice prototype / 響きを直接記述する実験

Node.js 18+ / 依存パッケージ不要。既存のKOE1と区別するため拡張子は .json。
配信コードから独立した実験。話者の移植に必要十分な量は未確定。

```sh
node test.mjs
node koe-r.mjs render vowel.json vowel.wav
node koe-r.mjs import input.koe voice.json
node test.mjs input.koe
node koe-r.mjs render voice.json voice.wav 0.5
```

The last argument is a linear output gain. Clipping fails explicitly.
The native example runs without a recording. Import accepts KOE1 v1 at 24 kHz and 240 samples per frame.

## JSON

format = KOE-R1, rate = 24000 Hz, samples = output length (1–2880000).
frames has ceil(samples/240) entries, 10 ms each. A complete frame example follows.

```json
{"f0":200,"spectrumDb":[[70,-24],[800,-34],[2400,-45],[10800,-88]],"peaks":[[800,120,19],[1300,160,12],[3100,300,9]],"phaseRad":[0,-0.9,-2,0.3],"attackMs":30,"releaseMs":80,"airDb":[[0,-95],[11000,-95]]}
```

|key|meaning / 単位と意味|
|---|---|
|f0|Hz. 0 ends the voiced run. 基音の位相は有声区間ごとに積分|
|spectrumDb|[Hz, dB re unit amplitude] points, ascending. 基音と倍音の周波数で線形補間。範囲外は端の値|
|peaks|[center Hz, width Hz, prominence dB] per resonance. 共鳴ごとに中心・幅・高さを指定。空配列可|
|phaseRad|cosine phase offsets in radians for harmonics 1..N relative to the integrated clock. 省略した高次成分の位相オフセットは0。倍音間の相対位相は φk − kφ1|
|attackMs / releaseMs|Voiced-run onset and end raised-sine-squared ramps. 毎時点で指定可。境界からの距離に対して適用。0は瞬時|
|airDb|[Hz, dB] per 512-point bin, deterministic seeded random phase, windowed overlap-add. −95 dB以下で無音|
|base.peaks|Optional fixed reference for peaks already embedded in the spectrum. 元の包絡に含まれる山の控え。編集時も固定|

For each harmonic frequency f, each peak contributes
10 log10(1 + (10^(gain/10) − 1)/(1 + (2(f−center)/width)^2)).
Width is full width at half excess power above the local floor. Peak contributions add in dB.
The renderer uses spectrum + peaks − base.peaks. A newly authored spectrum can omit base entirely.
Imported peaks are approximate local maxima on the coarse grid. Unedited annotations cancel exactly.
Imported low harmonic phase residuals serve as offsets, higher offsets default to zero.
KOE1 has no measured attack/release pair here. Both start at 6.5 ms.
Air, phase and fade synthesis differ from other renderers. Import does not reproduce their PCM.

時間変化は各行で全値を直接指定するか、前行からの変化量を指定。
例えば `{"delta":{"f0":2,"phaseRad":[0,0.1,0,0]}}` は前行が4次までなら2 Hz上昇し第2倍音を0.1 rad進める。
空のdeltaは保持。配列の形を変える場合は全値を指定。微分値を格納する場合は呼び出し側で実時間を掛け、変化量に変換する。
The renderer samples harmonic controls at frame centers, then interpolates amplitude, F0 and shortest-arc phase offsets over time. Frequencies taper above 10.8 kHz to zero at 11.4 kHz.
No speaker identity metric, voice separation or phoneme alignment is assumed.

