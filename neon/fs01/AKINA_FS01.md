# Complete Akina V27.2 — Pure-JS Open-Air Perceptual FS01 TTS

Zero-dependency pure-JS implementation of the Astra **FS01** (`52 bytes / 10 ms hop = 41.6 kbit/s`, 48 kHz) independent sinusoidal architecture, paired with the **V27.2 Complete Akina FS01-TTS** engine.

## Files

- [`neon/fs01/fs01_codec.mjs`](./fs01_codec.mjs): Bit-compatible pure-JS FS01 encoder & decoder (matches `concepts/astra/fs01/free.py` header, quantization, 20 ms periodic Hann OLA, and exact 960-pt mixed-radix IFFT residual), plus optional `perceptualWeight` peak ranking.
- [`neon/fs01/akina_fs01_tts.mjs`](./akina_fs01_tts.mjs): Japanese kana -> Open-Air Akina vocal-tract synthesis (unlocked 1.5–10 kHz projection & Akina *"息漏れ響き"*) -> Perceptual-Weighted 10-Atom + 12-Residual FS01 score -> unmodified standard FS01 OLA decoder.
- [`test/akina_fs01.test.mjs`](../../test/akina_fs01.test.mjs): Format, roundtrip, determinism, MIMI-0.1 PASS, ERLE waterfall, AirCaress, and zero-click regression tests.

## Verified Repository Metrics (`v27_2_fs01_akina`)

| Metric | V26 (KOE1) | **V27.2 FS01 (`v27_2_fs01_akina`)** | Real `akina_fb_1` (ref) |
|---|---:|---:|---:|
| MIMI-0.1 (`SOLO`) | PASS (0) | **PASS (0)** | PASS (0) |
| AirCaress | 78% | **78–79%** | 46% |
| `erleLow` | 13.6 dB | **18.2 dB** | 13.0 dB |
| `erleAir` | 5.0 dB | **4.8 dB** | 1.1 dB |
| **ERLE Drop (`Low − Air`)** | 8.6 dB | **13.4 dB** | 11.9 dB |
| Electric Click | false | **false** | — |

## Presets

- `v27_2_fs01_akina` (default): Open-Air source + Perceptual-Weighted 10-atom extraction + light residual (`0.72`). Zero DSP artifacts, crisp vocal projection, preserves Akina *"息漏れ響き"*, MIMI-0.1 PASS.
- `v27_2_fs01_open`: Open-Air source + standard unweighted FS01 roundtrip (`residualScale: 1.0`).
- `v27_2_fs01_pure10`: Open-Air source + Perceptual-Weighted 10 atoms only (`atomsOnly: true`, residual muted).

## Usage

```js
import { synthAkinaFs01, renderAkinaFs01 } from "./neon/fs01/akina_fs01_tts.mjs";

const { samples, sr, fs01 } = synthAkinaFs01("きょうもいちにち、おつかれさま。");
// Replayable directly from the standalone 52 B/hop FS01 binary (also decodable by Astra free.py):
const replay = renderAkinaFs01(fs01);
```
