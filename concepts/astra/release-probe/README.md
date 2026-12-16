# KOE1 release experiment / 有声区間の終端と余韻

Offline diagnostic for one isolated pitch glide. No change to default synthesis.
The listener reported that the extra onset disappeared, but heard a separate reflection.
Coupling that reflection to a harmonic made the result sound like a game effect.
Keep this as a counterexample to optimizing the amplitude envelope alone.

## Reproduce with your own files

Use Python 3.10+, NumPy, SciPy and Node 24. Run from the repository root.
Supply an aligned reference WAV and an existing KOE1 score. Only the score feeds synthesis.
Use a fresh output directory outside the checkout.

```sh
git fetch origin 9806a3e31a5cd5089d3790c228edb9793b0dce46
git worktree add --detach ../release-engine 9806a3e31a5cd5089d3790c228edb9793b0dce46
python3 concepts/astra/release-probe/probe.py input.koe ../release-engine/concepts/hanabi/hanabi_renderer.mjs ../probe-output reference.wav
```

Use trusted renderer code only. The probe instruments the pinned source in memory.
Inputs must have full 10 ms rows at 24 kHz, a voiced calibration segment at 200–360 ms,
one dominant voiced run (at least 10 frames), five trailing rows, and at least 1.1 s in total.
The nearest harmonic at release must be H1 or H2. This deliberately drops later voiced runs.
**Do not apply to speech. It can remove words.**

- dry.wav — Hanabi hitotsubu with both reflection controls off.
- release.wav — eight harmonics with stored phase residuals and attack tilt, plus a bank of detuned decaying oscillators. Keep the dry renderer's nonperiodic path.
- fused.wav — replace the oscillator bank with a harmonic-following carrier and preserve its local decay envelope. The hand-tuned weighting also changes, so this comparison does not isolate phase alone.

Printed values are power percentages in [570,670), [1190,1310) and [3000,12000) Hz for 400–700 and 800–1100 ms. Stereo is averaged first. These are exploratory windows and bands chosen after inspection. No listening score or effective dimension is inferred.

## 何が残ったか

- 一つの短い音で、終端の再発声を抑えると、聴き手が指摘した引っかかりが消えた。ただし余韻が別の反響として聞こえた。
- 余韻を声に溶かそうとした版では、終端のエネルギーが低い側の狭い帯域に集中し、聴き手には電子的な効果音に聞こえた。甘さの再現には失敗。終端より前にも原音との違いが残る。
- 同じ入力で attackTilt、shimmer、lowPhase を一群ずつ全ビット反転しても、指定した Hanabi 経路の比較用出力は同一だった。欄の不要論を裏付ける結果ではない。試作では位相残差と立ち上がりを使用。shimmer の隔周期変調は任意の仮説で、試聴版では無効。
- 次の問いは、下降中の複数帯域の動きがどこで失われるか。帯域への集中と時間変化の実効次元は別の量。後者と甘さの関係は未検証。

Private recordings, scores, measured traces and audio outputs are excluded.
