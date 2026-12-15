# KOE1 analysis and playback boundaries / 分析と再生の境界

Reproduce from the Astra checkout with Node 22+, Git and a POSIX shell.

```sh
git fetch origin Summit
sh concepts/astra/koe-boundary/run.sh
```

The script extracts two verified files at Summit revision
`63e868493b84eabe2100bfb9f2ea10d3a38816ac`, applies the adjacent
[phase probes](../phase-smoothing) and the experiments here in a temporary directory.
An optional argument points to a checkout of the pinned source. All fixtures are synthetic.
No preset or wire format is changed. Use the patches in the order shown in run.sh.

## Periodic carriers / 倍音の発振周波数

The KOE1 JS analysis stops at min(0.47 × source rate, 10900 Hz). In Summit v2
the final voiced envelope value extends beyond its last grid node. The oscillator
bank can reach 0.44 × 48000 Hz. Separately, a harmonic present at one endpoint
can still have nonzero amplitude as the pitch moves beyond that limit.

* `guardCarriers: true` fades the individual oscillator between 0.44 and 0.46 times the output rate.
* `boundCarriers: true` selects the stricter WTW experiment instead. It fades over
  the last 2.5% of the analysis band. This can also attenuate real edge content.
  Use it only for sources known to follow the JS analysis convention.
* Both checks act on h × instantaneous F0 at every sample. Unvoiced excitation
  is unchanged before mixing. Global gain can still change. Both switches default off.

The test inspects the oscillator amplitudes after the fade. The values are shares of
summed squared gated amplitudes, before mixing, output filters and gain. These
figures cannot quantify audibility, phase modulation sidebands or all aliasing.
The 375/400 Hz two-tone probes put a partial near the band edge. A deliberately
edited 250 → 600 Hz step gives carriers up to 27.14 kHz, reduced to 22.08 kHz by
the guard. Both steady controls stay byte-identical with the guard on. A 16 kHz
input with a strong final partial is particularly sensitive to extrapolation.
No claim about typical speech follows from this stress case.

分析範囲を超える倍音の外挿と、急な音程移動で補間中の倍音が再生側の
ナイキスト周波数を超える現象は別々に起きる。後者だけを抑えるのが
`guardCarriers`。前者も調べるには `boundCarriers` を指定する。
いずれも発振時に作用する。全体の正規化によって他帯域の出力も変わり得る。
測定対象は搬送波であり、聴感上の原因や位相変調の側帯波までは判定しない。
