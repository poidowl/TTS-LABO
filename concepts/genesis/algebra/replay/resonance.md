# A shared voice on the station title clock

Offline experiment based on Genesis e241f44 and the Japanese projection
from c47d19d. The normal three-argument renderTitle call stays unchanged.
An optional callback in this branch transforms only the two foreign scores.

Run with Node 22.23 at the repository root.

    node --test --test-concurrency=1 test/kokoro-title.test.mjs test/mc-resonance.test.mjs test/kokoro-expression.test.mjs
    umask 077
    node concepts/genesis/algebra/replay/compare-resonance.mjs "$OUT"

Use an absolute, new output directory outside Git. Supply the usual
KOKORO_DIR, KOKORO_LAWS_SHA256 and KOKORO_UNITS_SHA256 in the local
environment for an approved Japanese FS01 pair with five vowels.
Keep results private and retain the source voice credit locally.
The Japanese wrapper is a test sentence. No station writes or playback.

* A uses the English and German instruments at their own register.
* B uses the existing six colour modes, five air offsets and register.
* C adds the existing vessel response if present. The moving F1/F2
  position blends vowel responses with experimental widths of 180
  and 420 Hz. No kana substitution.
* D adds DCT modes 7 through 20 of the common spectral difference between
  observed and analytic vowel centres, taking medians across vowels.
  The extra curve is peak limited to 4 dB before the edge fade.

Compare B/C for the vessel and C/D for the common colour. A/B also
changes pitch. All conditions share language events, timing and marks.
B through D retain pitch, noise parameters, level and formant coordinates.
Two frames at each edge are protected. FS01 phase and overlap can affect
adjacent PCM samples. The script checks B against the default and writes
48 kHz mono PCM16 at one gain. Waveform differences alone cannot establish
speaker identity. The residual can include reference model error.
