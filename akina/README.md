# AKINA 0.1 · 発声動作の実験

A tiny score compiler for FS01 and the existing Sparkless decoder. Node.js 22+. From the repository root, use fresh output names.

    node akina/akina.mjs compile akina/sigh.akina sigh.koe
    node akina/akina.mjs render sigh.koe sigh.wav
    node akina/akina.mjs extract sigh.koe reduced.akina 0.18
    node akina/akina.mjs compile reduced.akina reduced.koe
    node akina/akina.mjs render reduced.koe reduced.wav

LENGTH gives the source timeline in 48 kHz samples. OPEN, TURN and CLOSE mark the first, inner and final knots. Each has a zero-based 10 ms row and 12 FS01 level codes (0 silent, 1–255 increasing, low to high). Interpolation is linear in RMS amplitude. PLAY takes start, exclusive end and duration multiplier. REST inserts silent rows. BIND takes Hz and a nominal power fraction for subsequent PLAY commands. It transfers band power to up to ten harmonics, one per occupied band below 3.1 kHz, reducing the fraction for treble-heavy sounds. BIND 0 0 uses only the residual bands.

## 何を捨てたか

逆変換は正弦波の電力を対応する残差帯域に加え、12帯域の強さの軌道を折れ線にします。帯域外の音、個別の周波数、相対位相、相殺関係は失われます。既定では BIND 0 0。元の音程も単語の境界も推定しません。抽出の第4引数は折れ線近似の許容誤差で、大きいほど節点を減らせます。実効次元の推定は未実装です。

手書き例の BIND を 0 0 にすると息だけの対照になります。PLAY を追加して軌道の一部を再利用できます。一般の日本語読み上げや話者再現は未検証です。実験用の音声は含みません。
