# Complete Akina V27 — Pure-JS FS01 (10 Free Sinusoidal Atoms) TTS

Zero-dependency pure-JS implementation of the Astra **FS01** (`52 bytes / 10 ms hop = 41.6 kbit/s`, 48 kHz) independent sinusoidal architecture, paired with the **V27 Complete Akina FS01-TTS** engine.

## Files

- [`neon/fs01/fs01_codec.mjs`](./fs01_codec.mjs): Bit-compatible pure-JS FS01 encoder & decoder (matches `concepts/astra/fs01/free.py` header, quantization, 20 ms periodic Hann OLA, and exact 960-pt mixed-radix IFFT residual).
- [`neon/fs01/akina_fs01_tts.mjs`](./akina_fs01_tts.mjs): Japanese kana -> Solo02 phonetic/prosodic timeline -> direct 10-free-atom + 12-band-residual FS01 score -> 48 kHz PCM.
- [`test/akina_fs01.test.mjs`](../../test/akina_fs01.test.mjs): Format, roundtrip, determinism, unseen-sentence, zero-click, and ERLE gradient regression tests.

## Why FS01 Solves the Husky Voice Wall

In KOE1 (`F0` + 28 voiced bands + 12 air bands), every vocal sound is forced into either integer harmonics `k * F0` or broadband noise, creating a structural 2-layer separation for breathy/husky voices.

FS01 drops the `F0` field and voicing gate entirely, allocating **10 independent sinusoidal atoms** (40 B) + **12 residual bands** (12 B) per 10 ms hop:

- **Slots 0–5 (6 Core Harmonics `H1–H6`)**: Quantized-frequency-exact continuous phase integration with phase-locked `H1/H2` and smooth biological micro-detuning from `H3` upward.
- **Slot 6 (Non-Harmonic / Half-Integer Mode `3.5*F0` / `2.5*F0`)**: Coherent husky-creamy vocal fold warmth inside the exact same sinusoidal layer as the voice (zero 2-layer separation).
- **Slot 7 (Mid-Formant Breath Resonance `1.9–3.2 kHz`)**: Semi-coherent `F2/F3` vocal-tract peak tracker.
- **Slots 8–9 (High Silk & Breath-Leak Resonance `3.2–8.9 kHz`)**: Formant-weighted turbulent breath atoms reproducing full-band Akina *"息漏れ響き"* with zero vowel background hiss.
- **12-Band Residual**: Reserved for unvoiced consonants (`s/sh/t/k/h`), keeping vowels studio-clean.

## Presets

- `v27_fs01_akina` (default): Full-band Akina calibration (**0.76 dB** 8-band spectral MAE vs real full-band reference, pure 10-atom vowels, zero clicks, crest 9.5 dB).
- `v27_fs01_yoyen`: Lower chest register (~180 Hz) with deeper breath-leak resonance bloom.
- `v27_fs01_airy`: Adds an ultra-subtle `>4.4 kHz` silk residual floor to the 10-atom core.

## Usage

```js
import { synthAkinaFs01, renderAkinaFs01 } from "./neon/fs01/akina_fs01_tts.mjs";

const { samples, sr, fs01 } = synthAkinaFs01("きょうもいちにち、おつかれさま。");
// Replayable directly from the standalone 52 B/hop FS01 binary (also decodable by Astra free.py):
const replay = renderAkinaFs01(fs01);
```
