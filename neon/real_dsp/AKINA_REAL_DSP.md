# Complete Akina V29 — Real DSP Unified Glottal-Tract + Sparkless FS01 TTS

Zero-dependency pure-JS 48 kHz Real-DSP engine (`neon/real_dsp/akina_real_dsp.mjs`) designed directly from 24-band spectral, voice-breath temporal co-movement, glottal-cycle modulation, and Astra `timing.py` effective-dimension forensics.

> **Astra Interoperability Guarantee:** `neon/fs01/fs01_codec.mjs` is untouched (`SHA256 = 90e065ed332eee23655265ba74d3e135f5cc7e153833de1e6dace591d559a0a5`, pinned by Astra commit `124bfba0`). Every V29 score is a 100% standard `52 bytes / 10 ms hop` FS01 binary decodable by both `fs01_codec.mjs` and Astra `free.py`.

## Six Physical DSP Innovations

1. **Unified Subglottal Pressure $P_{\mathrm{sub}}(t)$ & Open Quotient $\mathrm{OQ}(t)$**
   - Periodic harmonics and vocal-tract breath share ONE common subglottal envelope (zero anti-phase phrase-end puff).
   - Rising $\mathrm{OQ}(t)$ on intimate low-F0 syllables and phrase releases smoothly tilts upper harmonic energy into vocal-tract airflow turbulence (Akina *"息漏れ響き"* & *"声の抜き方"*).
2. **Real Human Pre-Aspiration Lead (`-3 ms`)**
   - Airflow gate opens ~3 ms ahead of vocal-fold contact on voiced onsets, matching real full-band speech (`breath_lag_ms = -2.5..-5.0 ms`).
3. **Zero-Lag Post-Tract Glottal-Cycle Lock (`glottal_mod_hi ≈ 20%`)**
   - Wide-Q, low-group-delay vocal-tract breath resonators (`1.2–8.8 kHz`, zero `<1.2 kHz` mud) run **before** sample-accurate glottal-cycle modulation, eliminating 8–20 ms filterbank delay/smear and locking breath to the vocal-fold cycle with 0.0 ms timing error.
4. **Full-Band 48 kHz Vocal-Tract Silk Extension (`4.5–8.8 kHz`)**
   - Closes Solo02's 24 kHz `-20 dB` cliff above 4.8 kHz with a vocal-tract-anchored lip-radiation extension driven by the same $P_{\mathrm{sub}}(t) \cdot \mathrm{OQ}(t)$ and glottal lock.
5. **Continuous 2-Pole Lorentzian Harmonic Continuum (`>510 Hz`)**
   - Keeps `100–510 Hz` crystal-pure while smoothly bridging upper harmonic valleys with bounded -12 dB/oct complex envelopes, glottal-cycle locked above `2.2 kHz`.
6. **Sparkless Glottal-Locked FS01 Decoder (`decodeFs01Sparkless`)**
   - Reads any standard 52 B/hop FS01 binary and phase-locks each voiced row's 12-band residual to that row's own fundamental atom (`H1`), restoring real ~20% glottal-cycle modulation and eliminating stationary white-phase high-band sparks (*"火の粉"*) with zero extra bytes or side channels.

## Closed-Loop Verified Metrics

| Metric | Real `akina_fb_1` (ref) | V27.2 (FS01) | **V29 Direct** | **V29 Sparkless FS01** | **V29 妖艶 FS01** |
|---|---:|---:|---:|---:|---:|
| 24-Band Full MAE (`150 Hz–9.5 kHz`) | `1.62 dB` | `6.85 dB` | **`1.79 dB`** | **`2.33 dB`** | **`1.88 dB`** |
| Formant Fidelity (`vs V27.2`, 0.3–3.5 kHz) | — | — | **`0.937`** | **`0.934`** | **`0.926`** |
| Glottal F0 Mod (`>3.5 kHz`) | **`20.1%`** | `11.5%` | **`21.6%`** | **`19.4%`** | **`20.1%`** |
| 100 Hz Spark Flicker (`hop100`) | `0.13` | `0.10` | **`0.05`** | **`0.07`** | **`0.10`** |
| Adjacent Band Unity (`unity.adj`) | **`0.848`** | `0.797` | **`0.840`** | **`0.838`** | **`0.844`** |
| Low-Mid Unity (`vsH1_mid`) | **`0.542`** | `0.238` | **`0.404`** | **`0.401`** | **`0.376`** |
| Astra `shapeD_med` | **`1.39`** | `1.47` | **`1.35`** | **`1.37`** | **`1.40`** |
| MIMI-0.1 (`SOLO`) | PASS (0) | PASS (0) | **PASS (0)** | **PASS (0)** | **PASS (0)** |
| AirCaress / Click | 46% / — | 77% / false | **75% / false** | **77% / false** | **69% / false** |

## Usage

```js
import { synthRealDspAkina, renderRealDspFs01, decodeFs01Sparkless } from "./neon/real_dsp/akina_real_dsp.mjs";

const { samples, sr, fs01 } = synthRealDspAkina("きょうもいちにち、おつかれさま。");
// Replayable directly from the standard 52 B/hop FS01 binary (sparkless glottal-locked decode):
const replay = renderRealDspFs01(fs01);
```
