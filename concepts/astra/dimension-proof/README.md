# Effective dimension and harmonic support

Run `lean Checks.lean` with Lean 4.24.0 and Std alone. The file includes all integer witnesses. No audio is required.

## 何を証明したか

正規化した28帯域の振幅ベクトルを時刻間で差分化し、各列の平均を引いた行列を X とする。G = XᵀX のトレース t、対角要素の二乗和 q、非対角要素の二乗和 r を使う。t, q が正のとき実効次元（participation ratio）D = t²/(q+r)。Q = q/t² は各帯域の分散の偏り、R = r/t² は正規化した帯域間共分散の二乗和。R は因果関係を測らない。

- threshold と sufficient は R が増えたとき D が下がる必要十分条件と十分条件を示す。1/D = Q + R なので、R の増加が Q の減少を上回る必要がある。Lean では分母を払った整数の不等式を使う。
- invariant は G の共通倍率が D を変えないことを交差積で示す。比として読むとき倍率は正とする。
- counterexample は中心化した4点の例。動きの総量 t と R が増えても D が上がる。
- gap は 1/32 Hz 刻みの基音 303〜320 Hz の全整数次倍音が開区間 (641,909) Hz に入らないことを示す。帯域の影響が前処理や非周期経路にも及ぶ場合、出力不変は導けない。
- measured と medians は収録した整数組について検査。R 増加は15条件、D 低下は14条件、t 増加は13条件。中央値は [3.896,3.897) → [2.048,2.049)。330 Hz の「え」は D が上昇。

## 再計算と証明の境界

任意の空の作業フォルダにこの3ファイルと Nice_boat_period の 146bc1c69d9e7686ea5dadb19e08a06c01070350 にある mini_bunshinkyoku/src/kuda/summit.rs を置く。run.py が Git blob ID を確認する。Python、NumPy、rustc が必要。

```sh
python3 run.py
python3 cert.py
lean Replay.lean
cmp Checks.lean Replay.lean
```

5母音 × 3入力音高、同じ52バイトを160行反復。モード14は bake を通さず、15は通す。24 kHz、50 ms Hann、10 ms 刻み、両端23行除外。処理後は各母音の3音高の出力が同一ハッシュになる。15条件を独立標本とは扱えない。

Rust の合成、FFT、特徴抽出、G から整数組を作る工程は証明の外。中心化した binary64 の値を 2^110 倍して正確な整数に変換し、そこからは Python の整数演算。環境によって FFT 等の丸めが異なると cmp に差が出る可能性がある。Lean は渡された整数組以降の比較を検査する。聴感、発話一般、可愛さへの因果は未確定。
