# Neon -> Astra Engineering Handoff: Reverse-`.koe` Diagnostic & FS01 Resolver Bottleneck

**Branch / Commit lineage:** `Neon` (following `8d8d1b6`, `c6f7c98`)  
**Invariant:** `neon/fs01/fs01_codec.mjs` is untouched (`SHA256 = 90e065ed332eee23655265ba74d3e135f5cc7e153833de1e6dace591d559a0a5`, pinned by Astra `124bfba0`).

---

## 1. Executive Summary (What Was Proven Today)

We ran a four-way controlled diagnostic on the **exact same real 48 kHz recording** (private scratch sample `akina_fb_1.wav`, never committed) to isolate where the remaining gap between **WTW ("インチキレベルの完成度")** and **text-to-speech (`solo02 -> .koe -> Direct FS01`)** actually lives:

- **A:** Original 48 kHz recording
- **B:** Original -> `encodeFs01` (52 B/hop) -> `decodeFs01Sparkless` (**Sparkless WTW**)
- **C:** Original -> `encodeWavToKoe` (52 B/frame KOE1, 48 kHz, hop 480) -> `renderKoeToWav`
- **D:** Original -> `encodeWavToKoe` (52 B/frame KOE1) -> neutral direct 52 B/hop FS01 (zero Akina EQ / zero VTL warp) -> `decodeFs01Sparkless`

### User Ear Verdict (Ground Truth)
- Speaker identity ("明菜・乙女さ") **survived even through reverse KOE1 (`C`, `D`)**.
- The perceived degradation across `A..D` was specifically **low-band mic breath-pop / wind-like noise**, strictly ordered:
  > **`C  >  D  >>>  B  >  A`**

### Two Hard Engineering Conclusions
1. **The bottleneck is NOT FS01, NOT `decodeFs01Sparkless`, and NOT even KOE1's 52 B/frame bandwidth.**  
   The bottleneck is **`solo02.mjs`'s front-end acoustic trajectory** (speaker-fixed formant geometry, choppy syllable-to-vacuum gating, flat intonation). Trying to turn `solo02`'s `.koe` into a different speaker (young low-pitched breathy female) via post-hoc EQ / VTL warp / F0 shift oscillated between *unisex* (`VTL 1.00`), *bright TV announcer / 岡部まり* (`VTL 1.14 + 3.6 kHz lift`), and *deep auntie* (`VTL 1.08 + heavy low chest`) — because the underlying vowel transitions, coarticulation, and phrasing still belonged to `solo02`.
2. **Why `C > D >>> B` had "mic breath-pop" noise:**  
   `encodeWavToKoe` (`concepts/koe/src/koe_codec.mjs`) uses a single integer-harmonic F0 model per frame, so all non-harmonic low-band energy (`< 1.5 kHz`, ~33–50% of real atoms in `akina_fb`) spills into KOE1's `airBinDb` low bands. Both `renderKoeToWav` (`C`) and naive `KOE1 -> FS01` (`D`) resynthesize that low-band `airBinDb` as broadband noise (`200–1450 Hz`), which the ear hears as breath hitting the microphone.  
   By contrast, `encodeFs01` (`B`, WTW) captures non-harmonic low-band components directly as free sinusoidal atoms, leaving `200–1450 Hz` residual at `-40.5 .. -42.0 dB` rel H1 (`0.39–0.58%` total voiced power).

---

## 2. Quantified 52-Byte FS01 Grammar Gap (WTW vs `solo02`-Backed Direct Resolver)

Direct row-level and spectrogram comparison between **Real -> FS01 Sparkless WTW** and **`neon/resolver/` (`8d8d1b6`)** exposed three structural differences that 24-band time-averaged MAE (`1.76 dB`) completely hid:

| Structural Axis | Real -> FS01 Sparkless WTW (Target) | `neon/resolver/` (`8d8d1b6`) | Root Cause & Fix |
|---|---|---|---|
| **1.2–3.5 kHz Harmonics vs Residual** | Atoms `-30.5 dB` vs Res `-34.5..-36.5 dB` (**atoms stand `+4..+6 dB` above residual** -> crisp horizontal harmonic ribs up to 3.5 kHz) | Atoms `-39.5 dB` vs Res `-36.5..-40.5 dB` (**atoms buried in residual** -> fuzzy orange noise blob on spectrogram) | `lorentzCrossHz = 2420 Hz` dumped 50–70% of F2/F3 harmonic energy into `spillPower12`. Keeping picked atoms 100% coherent up to `3.6 kHz` immediately restored crisp harmonic ribs and raised `AirCaress` from `76%` -> `85–88%`. |
| **4.9–11.8 kHz Residual Dynamics (`std` across voiced frames)** | **`6.5 / 7.6 / 6.2 dB`** (organic phoneme-sculpted smoke) | **`3.0 / 3.0 / 3.0 dB`** (flat horizontal purple rectangular pillars at band edges `4.9 / 6.6 / 8.8 kHz`) | `evalFullBandTractDb` above 4.4 kHz used a static H1-locked floor (`h1RefDb + silkExtFloorDb`). Must be driven dynamically by upper vocal-tract openness + airflow per phoneme. |
| **Inter-Syllable Transitions & Vacuum** | `vRows: 251`, **`transRows: 224` (47%)**, `silRows: 0`, `zeroResPct: 0%` | `vRows: 291`, `transRows: 50`, `silRows: 231`, **`zeroResPct: 31.1%`** (choppy barcode columns) | `solo02.mjs` gates voiced frames sharply to digital vacuum between syllables instead of coarticulated breath/resonance transitions. |
| **Female Vocal-Tract & Open-Glottis Signature** | `F2_med = 2387 Hz`, `F3_med = 3128 Hz`, `centroid(350–4500 Hz) = 1771 Hz`, **`H1 - H2 = +15.8..+20.2 dB`** (`akina_fb_1..3`), `p90 F0 = 257–340 Hz` (`akina_talk_1..3`) | `F2_med = 2266 Hz`, `F3_med = 2931 Hz`, `centroid = 1437 Hz` (`-334 Hz` too low -> unisex) | `solo02`'s vocal tract is ~12–15% longer than a young female vocal tract and carries thicker low-mid chest energy. |

---

## 3. Recommended Joint Architecture (Astra × Neon)

Since **FS01 (52 B/hop) + `decodeFs01Sparkless`** is already validated as a transparent instrument (`B` ≈ `A` with zero sparks and ~18–20% glottal-cycle modulation), the remaining work is **purely front-end acoustic trajectory generation (Japanese kana -> 10 ms vocal-tract/glottal/coarticulation trajectory -> direct 52 B/hop FS01)**:

1. **Decouple from `solo02.mjs`'s speaker-fixed `.koe` bottleneck** (where `Astra-resolver` / `hitofude.mjs` already started):
   - Generate phoneme-to-formant/F0/coarticulation trajectories natively with **female vocal-tract geometry** (`F2 ~ 2.4 kHz`, `F3 ~ 3.1–3.2 kHz`), **continuous coarticulation across syllable boundaries** (no 31% digital-vacuum barcode gaps), and **open-glottis `H1 - H2` dynamics** (`+15..+20 dB` translucent chest-head balance).
2. **Emit standard 52 B/hop `.fs01` directly using WTW grammar**:
   - Keep `H1`/`H2` locked in Slots 0–1 (guarantees `decodeFs01Sparkless` H1 phase lock).
   - Keep Slots 2–9 as crisp coherent harmonic ribs up to `~3.6 kHz` (`+4..+6 dB` above residual — zero Lorentzian noise-blob smear, zero lone hopping sinusoids `> 4.5 kHz`).
   - Keep `200–1450 Hz` residual clean (`-41..-42 dB` rel H1 -> **zero mic breath-pop noise**), and drive `2.0–10 kHz` residual dynamically (`std ~ 6–7 dB`, `-34..-36 dB` rel H1) so `decodeFs01Sparkless` locks it to H1 with 0 ms unity.
3. **Keep `neon/fs01/fs01_codec.mjs` bit-identical** (`SHA256 = 90e065ed332eee23655265ba74d3e135f5cc7e153833de1e6dace591d559a0a5`) and verify every candidate on **spectrogram (0–10 kHz + 0–3.5 kHz)** alongside `MIMI-0.1`, `AirCaress`, `erleLow/Drop`, and Astra `timing.py` `shapeD` — never trust time-averaged 24-band MAE alone.
