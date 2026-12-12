# Flight · 声の変化は少数の軸で説明できるか

KOE1の有声28帯域だけを対象にした探索。10 msごとに帯域間の平均dBを引き、発話の平均形状も引いた行列を使う。軸は統計的な方向。器官の数や知覚上の自由度は推定していない。

## 再現 / Reproduce

Run in concepts/astra on Astra with NumPy, SciPy, Node.js and [koe-fourier](https://github.com/poidowl/TTS-LABO/tree/2c6739426e893a76cf9dcb5b674f128e31c6eea8/tools/koe-fourier) from main. Use private input recordings, 24 kHz mono PCM16. Keep the output directory private. Both HTML files embed audio. No datasets, fitted axes or votes are included.

    git fetch origin main
    export PYTHONPATH="$(mktemp -d)"
    git show 2c6739426e893a76cf9dcb5b674f128e31c6eea8:tools/koe-fourier/koe_fft.py > "$PYTHONPATH/koe_fft.py"
    export OPENBLAS_NUM_THREADS=1
    python flight/test_flight.py
    python analysis.py angel24.wav angel.koe
    python analysis.py talk24.wav talk.koe
    python flight/study.py angel.koe talk.koe private-flight
    python flight/control.py private-flight > private-flight/control.json
    python flight/weight.py private-flight
    python flight/listen.py private-flight
    python flight/pair.py private-flight

Use a fresh folder. The preset listening windows need at least 115.8 s of Angel and 36 s of Talk. Edit listen.py for other sources. Outputs include results.json, weight.json, back-weight.json and two offline listening pages.

## Resolver probe / 8文の検査

比較するのはA005から展開した互換v2と録音由来のAstra v1。再生はどちらもgesture/angel.mjsのrenderAngelで行う。A005固有の追加動作は再生しない。再解析は両方ともanalysis.py。発話は一致していない。F0、話者、台詞、録音環境、v1/v2の経路は交絡する。録音は2本。閾値はkoe-fourierと同じピーク下35 dB以内かつ有声。

|観測値|合成8文|Angel|Talk|
|---|---:|---:|---:|
|90%の分散を説明するSVD軸数|2〜3|10|8|
|再生・再解析後|4〜9|8|8|
|有効160フレーム単位の軸数中央値|2|8|7|
|同じ集計、再生・再解析後|5.5|8|7|
|12 Hz以上の時間変調比率（合成は中央値）|16.28%|22.31%|20.38%|
|同じ比率、再生・再解析後|29.72%|24.77%|20.18%|
|weight(h)の2方向への投影で説明できる分散|78.18〜82.69%|41.12%|50.16%|
|同じ投影、再生・再解析後|61.81〜78.70%|48.74%|53.45%|

160フレームは各ファイル内で非重複、端数除外。これはSVDだけに使用。時間FFTは連続した有効区間（16フレーム以上）ごとに平均形状を引き、端を鏡映し、長さで正規化した電力を合算。異なる発話の時間をつないでいない。

pair.html は合成側の介入。gesture/angel.mjs の weight(h) に含まれる高域傾斜と中域減衰の2方向を直交化し、平均形状からの変化のうちその平面への投影だけを40%残す。元の帯域パワー和を目標に再調整後、0.5 dBに再量子化。ほかの項目は保持。weight関数以外からの同方向の動きにも作用する。元のマスクで軸数は4〜5に増えた。情報が増えたとは言えない。60%減は差を聴くための仮設定。実機での採否は保留。

## Transfer / 軸の移植と固定式

|残した軸と平均形状の扱い|Angel 分散説明率|Talk 分散説明率|
|---|---:|---:|
|別録音4軸、対象の平均あり|68.78%|72.10%|
|別録音12軸、対象の平均あり|90.37%|90.94%|
|合成8文の8軸、対象の平均あり|79.07%|81.22%|
|固定DCT12軸、対象の平均なし|85.87%|87.57%|
|固定DCT16軸、対象の平均なし|91.70%|93.12%|

説明率は1−二乗残差和/対象の中心化二乗和。plainは平均音色を与えず、再量子化後に評価。他は平均を与えた投影直後の値。firstのみ前半から平均と軸を求め、中心の前後0.5秒を外し後半を評価。12軸で92.86%と94.87%。係数と音量は対象から取得。リゾルバがテキストから予測できたわけではない。データサイズは不変。

listen.html は各区間の初代再生を基準に、同じ音を含む6候補をRMS整合して提示。slow は連続有声160 ms以上に限り形状の12 Hz以上の動きを取り除く。音高、記録済み位相差、息は固定。最小位相はレンダラで再計算される。audio_mae_db は実験用5帯域で基準再生が−85 dBFS超の有効セルを集計。原録音との誤差や聴感評点ではない。
