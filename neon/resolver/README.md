# Akina Direct FS01 Resolver (`neon/resolver/`)

Zero-dependency pure-JS Japanese kana -> **standard 52 B/hop FS01 binary** direct resolver (`48 kHz mono`), eliminating intermediate WAV synthesis and FFT greedy re-encoding completely.

> **Astra Interoperability & Pin Guarantee:**
> [neon/fs01/fs01_codec.mjs](../fs01/fs01_codec.mjs) is completely untouched (`SHA256 = 90e065ed332eee23655265ba74d3e135f5cc7e153833de1e6dace591d559a0a5`, pinned by Astra commit `124bfba0`). Every `.fs01` stream emitted by `resolveAkinaFs01` is 100% standard `52 bytes / 10 ms hop` and decodes cleanly with `decodeFs01Sparkless`, standard `decodeFs01`, and Astra Python `free.py`.

## Architecture (Zero Intermediate WAV, Strictly Causal `<= t+1`)

```text
Japanese Kana
  -> solo02.mjs + bakeCompleteAkina          (natural Japanese mora & Akina F0 trajectory)
  -> neon/resolver/akina_tract_model.mjs     (strictly causal P_sub(t) x OQ(t), -3 ms breath lead, 28-band full-band tract)
  -> neon/resolver/direct_atoms.mjs          (continuous-phase 28-harmonic bank -> H1/H2 locked + dynamic Top-8 <= 4.55 kHz)
  -> neon/resolver/direct_residual.mjs       (exact unpicked harmonic spill + unified 1.2-9.6 kHz breath + crisp consonants)
  -> buildFs01Bytes (fs01_codec.mjs)         (standard 52 B/hop .fs01 binary — ZERO WAV, ZERO FFT!)
  -> decodeFs01Sparkless (akina_real_dsp.mjs)(H1 glottal-cycle locked 48 kHz playback, zero sparks)
```

### Structural Anti-Creature & Anti-Nasal Invariants
1. **Dynamic Top-10 across H1..H28 (`<= 4.55 kHz`)** with `H1`/`H2` permanently locked in Slots 0–1 (guarantees `decodeFs01Sparkless` H1 phase lock and `erleLow >= 16 dB`) and `+2.2 dB` hysteresis (prevents frame-to-frame slot chatter).
2. **Exact Trapezoidal Continuous-Phase Bank**: All 28 harmonics advance continuously using quantized FS01 frequencies (`packFs01Freq(f) * 0.25`) even when temporarily unpicked -> `0.000 rad` Hann-OLA midpoint phase mismatch, zero frame clicks.
3. **Zero Lone High-Band Sinusoids (`> 4.55 kHz`)**: Breath resonance (*"息漏れ響き"*) and unvoiced fricatives live strictly in the 12-band residual (`bytes 40..51`) and receive exact spill-energy accounting from unpicked harmonics & Lorentzian skirts.
4. **Strict Causality (`GUARDRAILS.md` Rule 2.2)**: Mutating KOE1 input frames `>= t+2` produces **0 byte difference** in `.fs01` rows `0..t` and **0 sample difference** in decoded PCM through row `t`.

## Measured Results (Development vs Held-Out Separated)

### 1. Development 3-Sentence Benchmark (`きょうもいちにち… / もうちょっとだけ… / それでね…`)

| Metric | Real Ref (`akina_fb_1`) | V27.2 (FS01) | V29 Real DSP (`WAV -> FFT -> FS01`) | **Direct `akina_resolver` ★** | **Direct `akina_resolver_yoyen`** |
|---|---:|---:|---:|---:|---:|
| 24-Band Full MAE (`150 Hz–9.5 kHz`) | `1.62 dB` | `6.85 dB` | `2.33 dB` | **`1.76 dB`** | **`1.63 dB`** |
| Formant Fidelity (`vs V29`, 0.35–3.4 kHz) | — | — | `1.000` | **`0.955`** | **`0.947`** |
| Glottal F0 Mod (`>3.5 kHz`) | **`20.1%`** | `11.5%` | `19.4%` | **`18.9%`** | **`19.9%`** |
| Adjacent Band Unity (`unity.adj`) | **`0.848`** | `0.797` | `0.838` | **`0.842`** | **`0.851`** |
| Astra `shapeD_med` | **`1.39`** | `1.47` | `1.37` | **`1.41`** | **`1.44`** |
| 100 Hz Flicker (`hop100`) | `0.13` | `0.10` | `0.07` | **`0.11`** | **`0.11`** |
| AirCaress / Click Flag | `46%` / — | `77%` / false | `77%` / false | **`76%` / false** | **`75%` / false** |
| ERLE Low / Air / Drop | `~15 / ~4 / ~11` | `18.2 / 4.8 / 13.4` | `13.9 / 4.8 / 9.1` | **`16.1 / 2.0 / 14.1`** | **`17.4 / 2.0 / 15.4`** |
| MIMI-0.1 (`SOLO`) | PASS (0) | PASS (0) | PASS (0) | **PASS (0)** | **PASS (0)** |
| End-to-End Speed (~10 s audio) | — | — | `5,378 ms` | **`~750 ms` (`87 ms` resolve, 7.2× faster)** | **`~750 ms`** |

*(Note: `hop100 = 0.11` is cleaner than Real `0.13`, and 0.01 above V29's `0.07` because `>4.55 kHz` uses 100% broadband residual with zero high-band hopping atoms.)*

### 2. Anti-Goodhart 6 Counterexamples & Held-Out Unseen Sentences (One-Shot Fixed Coeffs)
All 8 cases pass `MIMI-0.1 SOLO PASS (0)`, `electricClickFlag: false`, and causal peak `<= 0.75`:
- High F0 (`+2.0 st`), Low F0 (`-3.5 st`), Breathy/Yoyen, Plosives & Sibilants (`さしすせそ・たちつてと・ぱぴぷぺぽ・れで・とだ・しだ`), Long Vowels (`あーーーー…`), Difficult Phrase Tail (`それでね、すこしだけ…`).
- Held-out unseen #1 (`あしたのあさは、あたたかいコーヒーをいれようね。`): `MIMI PASS(0)`, `AirCaress 78%`, `erleLow 16.3 dB`, `erleDrop 13.0 dB`.
- Held-out unseen #2 (`まどのそとで、あめがおとをたててふっているよ。`): `MIMI PASS(0)`, `AirCaress 79%`, `erleLow 17.7 dB`, `erleDrop 15.4 dB`.

## Usage & Reproduction

```js
import { resolveAkinaFs01, renderAkinaResolverFs01, synthAkinaResolver } from "./neon/resolver/resolve_akina_fs01.mjs";

// Direct zero-WAV compilation to standard 52 B/hop FS01:
const { fs01, trace, resolveMs } = resolveAkinaFs01("きょうもいちにち、おつかれさま。");

// Replay standalone .fs01 through Sparkless Glottal-Locked decoder (or { sparkless: false } for standard decodeFs01):
const { samples, sr } = renderAkinaResolverFs01(fs01);

// Or end-to-end in one call:
const out = synthAkinaResolver("もうちょっとだけ、ここにいて。", { preset: "akina_resolver_yoyen" });
```

Verification commands:
```sh
node --test test/akina_resolver.test.mjs test/akina_real_dsp.test.mjs test/akina_fs01.test.mjs test/complete_akina.test.mjs
npm run guard
sha256sum neon/fs01/fs01_codec.mjs
```
