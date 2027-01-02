# Where air power goes / 息の強さはどこで変わるか

This is an offline, reversible WTW probe on the same revision as
[root-probe.sh](root-probe.sh). It keeps the original codec and presets intact.
Use Node 22+, Git and a POSIX shell at the root of the Astra checkout.

~~~sh
git fetch origin Summit
d=concepts/astra/koe-boundary
node --test "$d/bin-air.test.mjs"
sh "$d/air-run.sh"
sh "$d/air-run.sh" input.wav new-folder
sh "$d/air-run.sh" new-folder/calibrated.koe replay-folder
~~~

Alternatively set SUMMIT_SRC to an absolute path with both pinned source
files. The script verifies their Git blob IDs and patches temporary copies.
Supply a 24 kHz PCM16 WAV or a complete 24 kHz KOE1 score with 4–20 ms rows.
Use 40 ms to 90 s. Choose a **new** output directory. For a WAV, analysis
runs on a 10 ms pitch grid, interpolates pitch inside voiced runs and writes
fresh measurements every 5 ms. A KOE1 input skips analysis entirely.

## Separate the three decisions

1. **Write**. `as-written` uses the earlier analyser.
   `calibrated` accounts for the variance introduced by subtracting a weighted
   sum of the previous and next periods from the current sample. Only bytes
   40–51 in a 52-byte row may differ. Frame windows overlap.
2. **Read the periodic envelope**. `styled` keeps the earlier probe's voice
   shaping. `direct` bypasses its gain and frequency shaping at the envelope
   grid and carriers. The interpolator, three-row smoothing, oscillator phase
   rules, gating, output filters and automatic level remain. Both use stored
   low phases and the same high harmonic walk.
3. **Read the residual**. `bank` uses the preset's shared random excitation,
   bandpass filters and voicing-dependent shaping. `bins` uses the written
   one-sided power per input FFT bin. The new path bypasses bank-specific
   gains, voicing suppression, temporal smoothing and colour controls.
   It includes no extra attack-tilt shaping or pulse-synchronous modulation.
   The difference between these two paths therefore includes more than gain.
   Start with `calibrated-direct-bins.wav` and toggle one condition at a time.

All takes use Summit's peak and RMS controls. They can change the level of
**both** layers when one changes. For isolation, measure before the final
mix as well. Values from the bin synthesizer are in writer units. The patch
applies the same factor 2.2 to this lane and the harmonic sum.

## What can be checked with no recordings?

* At an interior point, write x minus a times the earlier period minus b
  times the later period. Independent unit-variance samples give variance
  1 + a² + b² at integer lags. For a fractional lag multiply each squared
  coefficient by the sum of the squared cubic interpolation weights.
  Take the row mean and divide by its square root. This treats fitted
  coefficients as known. Correlation, clamped edges and transients can
  violate those assumptions.
* With `calibrateAir:true, sweepAir:true` the analysis also solves the time
  to travel one phase cycle forward and backward using a locally linear
  pitch curve, then refits the two weights in the original box constraint.
  This extra option is tested separately. It stays off in the file trials.
* The synthetic smoke test uses a known 300 ± 58 Hz contour at 5 Hz,
  three harmonics and an independent uniform excitation. On the clean
  glide, spurious reconstructed residual power as a fraction of the clean
  power is 0.00621, 0.00446 and 0.0000110 (legacy, calibrated, plus sweep).
  With excitation added, ratios to the known added power are 2.022, 1.442
  and 0.925. A zero output would fail the second test. This fixture uses
  known pitch. It says nothing about the accuracy of the pitch tracker.
* The inverse FFT length changes with both rates and hop. Each output
  bin gets the physical width ratio times the input power. A square-root
  Hann crossfade gives constant expected power in the interior. All eligible
  bins advance the deterministic random stream, even silent bins. A local
  edit cannot change later non-overlapping blocks. Subsequent IIR filters
  and global normalization can still change final samples.

## 日本語

息を測るとき、前後の周期を引き算すると、その前後にあった息まで差に
混ざる。一方、再生時に「細い周波数区間あたりの電力」を「広い帯域を
鳴らすフィルタの係数」に使うと、同じ値でも強さが変わる。書き込みと
読み出しを独立に切り替えて検査する。音色を決める処理も別に切り替える。
三つを同時に替えた出力だけを聞いて、原因を決めない。

倍音の谷に成分が戻れば、混ぜた後に測る位相も変動し得る。合成前の倍音が
同じか、混合後の位相が原音に近いか、聞いた人が一つの声だと感じるかは
別の問い。試聴用の優劣や既存のTTS設定への採用はここでは決めない。
