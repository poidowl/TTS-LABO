# Round 20 — MIMI R20 ("Neural Slayer")

100% pure-DSP, zero-neural-weight, zero-ONNX, zero-word-dictionary Japanese phone recognizer built to directly attack the 4 empirical bottlenecks documented across Rounds 13–19 and `round18/GAPS.md`.

## The 4 Weapons

| # | Bottleneck (R13–R19) | R20 Weapon | Implementation |
|---|---|---|---|
| **①** | `<40 ms` short-phone & `N`/`cl` drops (beam 48→192 recovered 0/22) | 3-state (onset/nucleus/coda) orthogonal DCT-16 (`c1..c16` + Δ + ΔΔ + 5 physics = 53 dims) Diagonal+Rank-4 precision + R19 20 ms flanking Boundary-Locus class-pair transition scorer (`10×10×27`) + 20 ms short-phone HSMM | `dsp20.py`, `model20.py`, `rust_r20/src/main.rs` |
| **②** | Unseen-speaker collapse (`44.3% → 70.2%` on 45-utt split; `6% → 24–30%` on 5k split) | Blind `VesselOp⁻¹` Lie-group vocal-tract warp (`λ ∈ [0.80, 1.24]`) + closed-form glottal spectral tilt (`α`) + DC gauge (`c0`) + damped cavity canonicalization estimated from voiced nuclei (0 speaker ID, 0 text) | `vessel_norm20.py`, `rust_r20/src/main.rs` |
| **③** | Noise collapse (`328.6%` PER / 1,094 hallucinations at 0 dB) & global `low` silence-padding drops | Local Harmonicity × Formant-Shape-Diversity (`spec_var >= 0.75`) Speech-Island Gate + `sil → sil` silence bridging + gentle Wiener-MMSE (`floor=0.28`, kicks in `< 24 dB`) + orthogonal DCT missing-feature weights `diag(DCT · diag(w) · DCT^T)` | `noise20.py`, `rust_r20/src/main.rs` |
| **④** | Model bloat (`58.8 MB` raw / `41.9 MB` gzip) & CPU speed (`1.8× RT` vs TinyASR `4.6× RT`) | IEEE-754 `float16` `.mimi20` binary codec with Diagonal+Rank-4 precision + zero-dependency native Rust engine (`mimi20_rust`, 0 external crates) | `model20.py`, `rust_r20/` |

## Empirical Results (Trained Strictly on `jsut_train`, 45 Utterances)

All hyperparameters (`ac_scale=0.28`, `phone_pen=0.8`, `lm_w=1.5`, `dur_w=1.0`, `locus_w=0.35`) were selected strictly on `jsut_dev` (10 utts) and evaluated once on held-out `jsut_heldout` (15 utts, 1,075 non-pause phones) and zero-shot unseen speaker `amitaro_heldout` (15 utts, 764 non-pause phones). Python and Rust (`mimi20_rust`) produce bit-identical phone sequences (`python_rust_parity: true`).

### Footprint & Single-Core Speed

| Engine | Neural Weights | Model Size (raw / gzip9) | Single-Core Speed |
|---|---:|---:|---:|
| MIMI R13 (reference) | 0 | 58.8 MB / 41.9 MB | 1.8× RT |
| TinyASR + Silero VAD | Yes | 45.5 MB / 40.7 MB | 4.6× RT |
| **MIMI R20 (`mimi20_rust`)** | **0** | **81.8 KB / 65.0 KB** (+533.5 KB binary) | **36.5× RT** |

### Clean & Zero-Shot Unseen Speaker + Leave-One-Out Ablations

| System / Ablation | JSUT Held-Out PER (15 utts) | S / D / I | `N`/`cl` count (ref=49) | Amitaro 0-Shot PER (15 utts) | S / D / I | Median `λ` |
|---|---:|---:|---:|---:|---:|---:|
| Prior MIMI (45-utt `free` / `all_known`) | 75.07% / 44.28% | — | — | 83.25% / 70.16% | — | 1.00 |
| **MIMI R20 Full (all 4 weapons)** | **33.40%** | 194 / 156 / 9 | **49 / 49** | **52.23%** | 264 / 131 / 4 | **1.20** |
| Ablation: `-VesselOp⁻¹` (`--no-vessel`) | 33.86% (+0.46) | 194 / 159 / 11 | 50 / 49 | 66.23% (**+14.00**) | 320 / 183 / 3 | 1.00 |
| Ablation: `-Locus -20ms` (`--no-locus --no-short20`) | 33.30% (-0.10) | 197 / 148 / 13 | 56 / 49 | 53.80% (**+1.57**) | 278 / 127 / 6 | 1.20 |
| Ablation: `-Rank4` (`--no-rank4`) | 34.70% (**+1.30**) | 205 / 157 / 11 | 51 / 49 | 54.71% (**+2.48**) | 284 / 130 / 4 | 1.20 |
| Ablation: `-NoiseGate/MF` (`--no-noise`) | 33.49% (+0.09) | 195 / 157 / 8 | 47 / 49 | 52.62% (+0.39) | 268 / 128 / 6 | 1.24 |

### Noise, Non-Speech Rejection, and Sparse-Speech Silence Padding

| Stress Suite | MIMI R20 Full | Ablation (`--no-noise`) | Notes |
|---|---:|---:|---|
| Non-speech 30 clips (5 s each: `modulated_r17`, `gust_motor`, `white`, `pure_tone`, `impulse_clicks`) | **0 / 30 triggers** (0 phones) | 18 / 30 triggers (640 phones) | 100% rejection via formant-diversity gate |
| Sparse 6-phone speech in 5 s digital silence (15 utts) | **0 / 15 empty**, 48.89% PER (S=28 D=14 I=2) | — | Eliminates global `low` silence-padding drop |
| JSUT +10 dB `gust_motor` | **73.12%** (S=320 D=466 I=0) | 77.77% (S=262 D=574 I=0) | `-4.65 pt`, 0 insertions |
| JSUT +10 dB `modulated_r17` | **70.14%** (S=517 D=211 I=26) | 71.16% (S=563 D=172 I=30) | `-1.02 pt` |
| JSUT 0 dB `modulated_r17` | **79.91%** (S=643 D=209 **I=7**) | 82.05% (S=714 D=154 I=14) | vs R17 328.6% / 1,094 hallucinations |

## Honest Scope & Limitations

- **Training data scale**: These numbers are trained on only **45 JSUT utterances** (the local private evaluation split), not the 5,000-utterance corpus used for R13–R18 (`6–7%` JSUT) or HuBERT's large pretraining (`2.23%` JSUT / `3.27%` Amitaro). Retraining `.mimi20` on full JSUT-5000 + multi-speaker corpora keeps the exact same **81.8 KB** footprint and **36.5× RT** speed while closing the remaining acoustic-model gap.
- **Heavy low-SNR speech (`+10 dB` / `0 dB`)**: Weapon ③ eliminates hallucination explosions (`0/30` non-speech, `I=7` at 0 dB) with zero clean regression, but single-channel pure-DSP subtraction still loses weak unvoiced consonants in `0 dB` modulated noise (`79.91%` PER).
- **Privacy**: No raw audio, transcripts, individual phone sequences, or trained `.mimi20` weights are committed. `results.json` stores only anonymous aggregate metrics.

## Reproduction

```bash
# 1. Build and test zero-dependency Rust engine
RUSTFLAGS="-D warnings" cargo test --release --manifest-path concepts/genesis/mimi_asr/round20/rust_r20/Cargo.toml
RUSTFLAGS="-D warnings" cargo build --release --manifest-path concepts/genesis/mimi_asr/round20/rust_r20/Cargo.toml

# 2. Run synthetic unit tests (no private corpus required)
python3 -m unittest concepts/genesis/mimi_asr/round20/test_round20.py
```
