# AKINA

**[かなと演技指定から声を作る。発話・発音・韻律の譜面](neon/UAP.md)**

**[Neon · 配信音を分解し、DM02 と FS01 の譜面だけで再合成する](neon/README.md)**

**[0.12 · Kana to FS01 / かなから発声動作を書く](v12/README.md)**

The hand-written 0.1–0.3 scores below keep their original syntax.

# AKINA 0.3 · Anticipatory gestures / 先回り

Run in this directory with Node.js 22+. Use fresh output names.

    node test.mjs
    node akina.mjs compile turn.akina turn.koe
    node akina.mjs render turn.koe turn.wav

The example plays the same opening toward three different destinations. Set the second AIM argument to zero for a hard join. Keep the output volume low when trying new scores.

- AIM rows strength shift — between two PLAY commands. Rewrites only the last rows of the outgoing gesture. Strength is 0–1. Shift translates the direction of change by −2 to +2 bands, with fractional interpolation. A positive shift moves the adjustment higher. The destination is the RMS shape of the first three incoming rows (or fewer for a short gesture). A smoothstep ramp steers normalized amplitudes, clamps negative components and restores each row's pre-quantization norm before BIND. Silence stays silent. These controls are a synthesis hypothesis. They are not coefficients inferred from a speaker.
- LINK n — a two-sided comparison in 0.2 and 0.3. Transports power along the band axis across n rows on each side. Only works with BIND 0 0. Neither operation crosses REST, BIND or an already edited transition.
- One row is 10 ms. FS01 overlap-add spreads changes outside the edited rows in PCM. Extraction still returns a 0.1 envelope score. It cannot infer intention or phoneme boundaries.

## 日本語
同じ出だしを三つの行き先へ向ける手書き例です。AIM 9 0.85 0 は直前の90msに、次の音の形へ向かう変化を強さ0.85、帯域移動なしで書きます。行き先を変えて確かめられます。LINK は境界の両側、AIM は手前だけに作用します。テストは譜面とバイト列を検査します。聴感や言葉の聞き取りやすさは未評価です。

# AKINA 0.1 · 発声動作の実験

A tiny score compiler for FS01 and the existing Sparkless decoder. Node.js 22+. From the repository root, use fresh output names.

    node concepts/akina/akina.mjs compile concepts/akina/sigh.akina sigh.koe
    node concepts/akina/akina.mjs render sigh.koe sigh.wav
    node concepts/akina/akina.mjs extract sigh.koe reduced.akina 0.18
    node concepts/akina/akina.mjs compile reduced.akina reduced.koe
    node concepts/akina/akina.mjs render reduced.koe reduced.wav

LENGTH gives the source timeline in 48 kHz samples. OPEN, TURN and CLOSE mark the first, inner and final knots. Each has a zero-based 10 ms row and 12 FS01 level codes (0 silent, 1–255 increasing, low to high). Interpolation is linear in RMS amplitude. PLAY takes start, exclusive end and duration multiplier. REST inserts silent rows. BIND takes Hz and a nominal power fraction for subsequent PLAY commands. It transfers band power to up to ten harmonics, one per occupied band below 3.1 kHz, reducing the fraction for treble-heavy sounds. BIND 0 0 uses only the residual bands.

## 何を捨てたか

逆変換は正弦波の電力を対応する残差帯域に加え、12帯域の強さの軌道を折れ線にします。帯域外の音、個別の周波数、相対位相、相殺関係は失われます。既定では BIND 0 0。元の音程も単語の境界も推定しません。抽出の第4引数は折れ線近似の許容誤差で、大きいほど節点を減らせます。実効次元の推定は未実装です。

手書き例の BIND を 0 0 にすると息だけの対照になります。PLAY を追加して軌道の一部を再利用できます。一般の日本語読み上げや話者再現は未検証です。実験用の音声は含みません。
