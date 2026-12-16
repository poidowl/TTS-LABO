# KOE1 analysis and playback boundaries / 分析と再生の境界

[Measure and replay the 12 air bands / 息の強さを切り分ける](BIN-AIR.md)

[One-slider lab / 一つのつまみで声を削る](CLOCK.md)

[A replayable voice / 譜だけから鳴る司会の試作](HOST.md) · [Air units / 息の単位](../../koe/AIR_UNITS.md)

[Source changes and vowel preservation / 母音と発振を別々に追う](SOURCE.md)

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

## Pitch analysis / 音程推定

Apply `pitch.patch` after the encoder probe. Two independent encoder options
leave the previous path available. In the test tree the calling convention is

```js
import {propose} from './contour.mjs';
import {encodeWavToKoe} from './concepts/koe/src/koe_codec.mjs';
const bytes = encodeWavToKoe(pcm, sr, {fixedVertex:true, contour:propose});
```

* The fractional lag of the parabolic minimum with samples L, C, R is
  (L − R) / (2 × (L − 2C + R)). The original curvature had the opposite
  sign. With `fixedVertex`, median absolute error after the local refinement
  and binary encoding drops from 1.448 to 0.146 cents on the steady probe
  (150 frequencies, six interior rows each). This corrects the vertex
  within a valley. A wrong valley can still give a half or third frequency.
* `contour` is an offline hypothesis. A voiced gap up to 50 ms with pitch
  near a half or third of the track between its flanks can be re-estimated.
  It needs an identifiable higher line, a weak lower line and no strong
  competing locked partial. For a competing partial compare its phase advance
  over one long period with the advance predicted from the higher line.
  A conflicting row vetoes the entire gap. An accepted pitch seeds the
  existing refinement **before** envelope, phase and residual analysis.
  To log the proposal supply a wrapper like the one in `pitch.mjs`.
* With a steady source and a 40 ms extra tone at 2.5 × F0 + 25 Hz,
  the central estimates change from 121.94, 194.41, 286.53 to 240.59,
  384.16, 559.03 Hz (targets 240, 385, 568). Removing the 25 Hz detuning
  produces a real period doubling even with no component at F0/2. The
  second pass leaves those bytes, genuine octave drops and silent gaps intact.
  The seeded third-frequency test isolates the second pass from the tracker.
  The thresholds are exploratory. Multi-source recordings, fast glides,
  low SNR and weak true subharmonics can still defeat the veto.

谷底の補間式で曲率の符号を直しても、別の谷を選ぶ誤りは残る。
そこで短い区間で音程が半分・三分の一になる場合に限り、原音から
どちらの周期を支持する成分があるか調べる。基音が弱くてもほかの成分が
長い周期に同期している反例を残した。推定の変更は解析前に行い、倍音と
非周期成分も再計算する。しきい値は仮説であり、聴感の合否基準には使わない。

## What eight angle bytes can distinguish / 位相8バイトの反例

Two synthetic 400 Hz tones differ in the sign of a 3.6 kHz sinusoid (H9).
They contain 10,241 samples at 25.6 kHz. The ordinary 10 ms JS encoder produces
**identical 2,148 bytes** including the partial last row. The 5 ms analysis
probe gives identical 4,228 bytes as well. No pitch is forced. Moving the
sign change to H7 gives different phase fields. These particular parameters
were found by search. The result says nothing about prevalence. Other tones
can leak the H9 change into several fields, especially near the edges.

This is a collision of the **tested mappings**. The KOE1 schema has no
dedicated H9 phase slot. It does not follow that a 52-byte budget must lose
that distinction. To test this, `relative.mjs` and `relative.patch` use
a diagnostic **RP09** packet, rejected by the KOE1 reader. All row fields
except offsets 32–39 retain their original meanings. For harmonic order
h = 2…9, store wrap(φh − hφ1) as one unsigned circular byte with zero at 128.
A common time shift cancels. This spends the whole budget on eight relative
angles and gives up the old residual phase convention and its prior.
It needs a usable fundamental and at least nine analysed harmonics per voiced
row. A weak H1 makes the reference unreliable. Altering a filter envelope also
has different semantics from recomputing minimum phase with stored residuals.

In this pair the only differing bytes are at row offset 39. The new reader
distinguishes 40/40 and 80/80 voiced rows and produces different PCM.
A separate periodic-only, drift-off 10 ms readback gives about 180° relative
phase separation at H9. The two packets are incompatible. No version upgrade
or preference claim is implied.

第9倍音の位相を反転しても、両端を含めて同じデータになる合成音がある。
記録間隔を半分にしても、この組は区別できなかった。基音を角度の基準に
取ると、同じ8バイトを第2〜9倍音の相対位相に割り当てて区別できる。
この試作は既存の残差の意味を失い、基音が弱いと不安定になる。
元の読み手が誤読しないよう別の識別子で隔離した。形式の採用は未定。

## Time base / 測定時刻と再生時刻

* `centerRows:true` in Summit maps the JS encoder's periodic row measurements to
  their sample positions, holding the first and last values out to the boundaries.
  Voicing labels still apply from row start. A partial final row uses its own
  midpoint for the periodic estimate. The same convention is used for air,
  whose analysis window can in fact be centered beyond a partial row.
  Use the source length for duration and round each **absolute** boundary.
  At 44.1 kHz with 221-sample hops a synthetic one-second input previously
  gave 48,200 samples at 48 kHz. This gives 48,000. The opt-in path checks row
  coverage and caps duration at 30 minutes. A different writer may intentionally
  place a target at row start.
* `followPitch:true` follows voiced F0 (>60 Hz) directly, bypassing the TTS
  pitch mapping, 75–620 Hz clamp, neighboring smoothing and vibrato.
  It retains envelope, segment balance, voicing gate and postprocessing.
  This can expose pitch errors. Pair with `guardCarriers` for large jumps.
  On a synthetic ramp with this option held fixed, centering lowers median
  absolute H1 error at row midpoints from 7.47 to 0.04 Hz.
* `holdFirst:true` in the JS KOE1 decoder prevents an early blend with
  the second row when the time coordinate is negative. A silent first row
  previously emitted a peak of 0.101 in its first half in the air-free probe.
  This fix also changes how much carrier phase has accumulated by the onset.

JSの周期成分の測定時刻に合わせる補間と、TTS用の音程操作の解除を
独立に試す。行ごとの再生長を先に丸めると長い発話で時刻がずれる。
最終行が短いときは元の長さも守る。音程の推定ミスや保存前の平滑による
遅れは、再生時刻だけを直しても残る。付属レンダラの先頭の補間ミスは
Summitとは別の実装上の問題。
