# 『玻璃 (HARI)』— Neon Glassbox Kawaii Core (v5.8)

Zero-recording, zero-weight, zero-`solo02`, zero-atlas **Glassbox MIT Kawaii TTS** core (`neon/glassbox/kawaii_distill_core.mjs`) — and the live proving ground for **TTS-LABO's full 8-Gate Unified Audit** (`src/unified_gate.mjs`).

## Closed-Loop Earless Audit Results (`node neon/glassbox/hari_audit.mjs`)

Polished purely against TTS-LABO's repository-wide objective gates (zero human listening loop), achieving **`8 / 8 PASS_ALL_GATES (8/8)`** across 2 presets (`akina_silk`, `otome_bright`) × 4 Japanese sentences:

| Gate (`src/unified_gate.mjs`) | Requirement | HARI v5.8 Result (8 / 8 tracks) |
|---|---|---|
| `MIMI_01` | `SOLO=PASS (0 events)` | **PASS (0 events)** |
| `VOWEL_SOBRIETY` | `SOBER_CRISP` (`comb <= 2.04 dB`, `drift <= 0.58 dB`) | **98.8–100%** (`comb 0.65–1.46 dB`, `drift 0.30–0.39 dB`) |
| `CROSS_BAND_LINK_01` | `COHERENT` | **COHERENT** (`diffCos 0.50–0.75`) |
| `AIR_CARESS_1D` | `>= 65%` & `click=false` | **87–91%**, `click=false` |
| `MIRROR_31_CORE` | `coreVeto <= 0` | **`0`** |
| `MIRROR_31_DIAG` | `diagDefect <= 2` | **`0 [none]`** (all 8 tracks!) |
| `YATA_EAR_F79_F93` | `fired <= 0/15` | **`0/15 [none]`** (all 8 tracks!) |
| `AXES_10_PHYSIOLOGY` | `>= 50%` | **51–70%** |

## Key Physical Mechanisms (6 Continuous Axes → Direct 52B FS01 → Sparkless v2)

1. **Dynamic Glottal Adduction**: Accented nuclei tighten into firm open-oral F1 projection (`H1-H2 ~ +4 dB`), while soft syllables and phrase tails relax into open-glottis silk breath (`H1-H2 ~ +12..+14 dB`).
2. **H1–H3 LF Closure Asymmetry + H4–H10 Golden-Angle Dispersion**: Synchronizes `H1–H3` to a soft asymmetric LF glottal closure (`dSkew ~ 0.30`, `cavityDecay ~ 5 dB`) while dispersing `H4–H10` with the golden angle (`2.39996 rad`) to eliminate cochlear click buzzers (`T23/F91`) and android high-band comb lock (`T11/F79`).
3. **Sober Contiguous Harmonics + Tract-Shaped Continuum**: Keeps `H1..H10` contiguous across vowel nuclei with subtle vocal-tract-shaped airflow (`340–1950 Hz`) and organic `2.0–6.6 kHz` breath dome (`<300 Hz` clean).
4. **Clean Devoiced Vowels & Moist Consonants**: Eliminates mid-band mud on Japanese devoiced syllables (`/ts-u-k-a/`) and couples fricatives/bursts to vocal-tract moisture (`T18/F86` zero).

## Usage

```sh
node neon/glassbox/hari_audit.mjs
node --test test/neon_glassbox.test.mjs
```
