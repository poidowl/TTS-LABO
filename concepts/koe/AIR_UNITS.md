# KOE1 air units / 非周期成分の単位

```js
const {pcm, sr} = renderKoeToWav(bytes, {matchAirBins:true});
```

The bundled JS encoder averages **one-sided power per 512-point FFT
bin** within each of 12 triangular ERB bands. The bin width is the input
sample rate divided by 512. The inverse transform may have to grow to fit
two hops. When an inverse transform of length N represents the same physical
band, each output bin is 512/N as wide and needs 512/N as much power.
The optional correction is a factor of sqrt(512/N) on its amplitude.
The gain due to the window and overlap stays separate.

* 24 kHz, 240 samples per hop → N=512. No change.
* 48 kHz, 480 samples → N=1024. The old reconstruction has twice the
  intended power on a flat, unvoiced in-band fixture. The difference is
  about 3.01 dB. At 48 kHz with 240 samples there is no such difference.
* 96 kHz, 960 samples → N=2048. The corresponding factor is four.
* Default playback is unchanged. An artistic writer may already have
  compensated. This option does not apply to unrelated filter banks.
  It cannot restore missing frequencies or fix a wrong F0 estimate.

Run `node --test concepts/koe/test/air-units.test.mjs`. The tests integrate
the actual available bins, compare across lengths, check a carrier-only
control and also run the writer and reader together on an in-band input.
White input filling the entire Nyquist band at 48 kHz is a poor control.
Most content above 11.5 kHz is excluded by analysis, and an unrelated
gain error in the remaining band could conceal that loss. The estimate
is for interior samples and stationary power. The 12-band interpolation,
quantization, window leakage, pitch gate and attack shape still matter.

付属 JS エンコーダは512点 FFT の一区画あたりの電力を格納する。
付属レンダラでは2行分の長さを確保するため、逆変換の点数が増える場合がある。
点数が倍になれば一区画の幅は半分。電力を半分、振幅を 1/√2 にする。
`matchAirBins: true` でこの換算だけを行う。52バイトの行と従来の既定音は維持。
指定はこの単位で書いたファイルに限る。聞こえ方への効果は未判定。
