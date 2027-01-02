# Neon Glassbox Kawaii Core (New Chapter)

Zero-recording, zero-weight, zero-`solo02`, zero-atlas **Glassbox MIT Kawaii TTS** core (`neon/glassbox/kawaii_distill_core.mjs`).

Instead of disguising an external front-end (`solo02`) or searching a unit-selection atlas, this module drives **6 continuous physical axes** (`F1, F2, F3, OQ, P_sub, Constriction`) through a critically damped 2nd-order articulatory spring-damper with anticipatory coarticulation and Tokyo-style accent nuclei, writing **standard `52 B / 10 ms hop` FS01 scores** directly for playback via `decodeFs01Sparkless` v2.

## Distilled Physical Principles

1. **H1-Dominant Open Glottis + Female Smile F2/F3 Ribs**: Keeps the low chest band (`400–1100 Hz`) clean while elevating young-female short-tract formants (`F2/F3`, `1.5–3.8 kHz`) to avoid both unisex neutrality and chesty announcer artifacts.
2. **Organic `2.0–6.6 kHz` Silk Breath Dome**: Keeps `<1.5 kHz` voiced residual clean (`~-62 dB`, zero mic-pop mud) while modulating the `2.0–6.6 kHz` vocal-tract airflow dome dynamically by vowel openness, open quotient (`OQ`), and phrase-edge flux (`Std ~5.5–6.5 dB`).
3. **Clean Devoiced Vowels & Zero-Click Transitions**: Eliminates half-voiced mid-band mud on Japanese devoiced syllables (such as `/ts-u-k-a/` in *otsukaresama*) and smooths consonant/vowel boundaries (`MIMI-0.1 PASS(0)`, `click: false`, intra-utterance vacuum `5–7%`).

## Presets

- `akina_silk` (default): Calm low-register female silk voice (`baseF0: 214 Hz`, `vtlScale: 1.07`, open-glottis `2.0–6.6 kHz` breath dome).
- `otome_bright`: Bright, crisp young-female voice (`baseF0: 278 Hz`, `vtlScale: 1.13`, elevated `F2/F3` smile sparkle).

## Usage

```js
import { synthKawaiiDistill, compileKawaiiDistillFs01 } from "./neon/glassbox/kawaii_distill_core.mjs";

const { samples, sr, fs01 } = synthKawaiiDistill("きょ'うも いちにち'、おつかれさま。", {
  preset: "akina_silk",
});
```
