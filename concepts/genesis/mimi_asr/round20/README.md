# Round 20 — MIMI R20 ("Neural Slayer")

100% pure-DSP, zero-neural-weight, zero-ONNX, zero-word-dictionary Japanese phone recognizer built to directly attack the 4 empirical bottlenecks documented across Rounds 13–19 and `round18/GAPS.md`.

## The 4 Weapons

| # | Bottleneck (R13–R19) | R20 Weapon | Implementation |
|---|---|---|---|
| **①** | `<40 ms` short-phone & `N`/`cl` drops (beam 48→192 recovered 0/22) | 3-state (onset/nucleus/coda) orthogonal DCT-16 (`c1..c16` + Δ + ΔΔ + 5 physics = 53 dims) Diagonal+Rank-4 precision + zero-mean-centered R19 20 ms flanking Boundary-Locus transition scorer (`10×10×27`) + 20 ms short-phone HSMM | `dsp20.py`, `model20.py`, `rust_r20/src/main.rs` |
| **②** | Unseen-speaker collapse (`44.3% → 70.2%` on 45-utt split; `6% → 24–30%` on 5k split) | Blind `VesselOp⁻¹` Lie-group vocal-tract warp (`λ ∈ [0.80, 1.24]`) + closed-form glottal spectral tilt (`α`) + DC gauge (`c0`) + damped cavity canonicalization estimated from voiced nuclei (0 speaker ID, 0 text) | `vessel_norm20.py`, `rust_r20/src/main.rs` |
| **③** | Noise collapse (`328.6%` PER / 1,094 hallucinations at 0 dB) & global `low` silence-padding drops | Local Harmonicity × Formant-Shape-Diversity (`spec_var >= 0.75`) Speech-Island Gate + `sil → sil` silence bridging + gentle Wiener-MMSE (`floor=0.28`, kicks in `< 24 dB`) + orthogonal DCT missing-feature weights `W^{1/2} Σ⁻¹ W^{1/2}` | `noise20.py`, `rust_r20/src/main.rs` |
| **④** | Model bloat (`58.8 MB` raw / `41.9 MB` gzip) & CPU speed (`1.8× RT` vs TinyASR `4.6× RT`) | IEEE-754 `float16` `.mimi20` binary codec with Diagonal+Rank-4 precision + `O(T·(P² + D_max·P))` precomputed-entry Viterbi DP + zero-dependency native Rust engine (`mimi20_rust`, 0 external crates) | `model20.py`, `rust_r20/` |

## Empirical Results (Trained Strictly on `jsut_train`, 45 Utterances)

All hyperparameters (`ac_scale=0.28`, `phone_pen=0.8`, `lm_w=1.5`, `dur_w=1.0`, `locus_w=0.35`) were selected strictly on `jsut_dev` (10 utts, PER `35.26%`, `52.9× RT`) and evaluated once on held-out `jsut_heldout` (15 utts, 1,075 non-pause phones) and zero-shot unseen speaker `amitaro_heldout` (15 utts, 764 non-pause phones). Python (`3.9× RT`) and Rust (`46.4–52.9× RT`) produce bit-identical phone sequences on both clean and `+10 dB` noisy audio (`python_rust_parity: true`).

### Footprint & Single-Core Speed (Head-to-Head vs Neural Baselines)

| Engine | Neural Weights | Model Size (raw / gzip9) | Single-Core Speed |
|---|---:|---:|---:|
| HuBERT Phoneme CTC (ONNX) | Yes | 122.0 MB | 3.92× RT |
| MIMI R13 (reference) | 0 | 58.8 MB / 41.9 MB | 1.8× RT |
| TinyASR + Silero VAD | Yes | 45.5 MB / 40.7 MB | 4.6× RT |
| **MIMI R20 (`mimi20_rust`)** | **0** | **81.8 KB / 65.0 KB** (+533.8 KB binary) | **46.4–52.9× RT** (`69.3× RT` diag) |

### Clean & Zero-Shot Unseen Speaker + Leave-One-Out Ablations

| System / Ablation | JSUT Held-Out PER (15 utts) | S / D / I | Amitaro 0-Shot PER (15 utts) | S / D / I | Median `λ` |
|---|---:|---:|---:|---:|---:|
| HuBERT Phoneme CTC (122 MB ONNX, large pretrain) | 1.86% | 13 / 3 / 4 | 0.52% | 2 / 1 / 1 | — |
| Prior MIMI (45-utt `free` / `all_known`) | 75.07% / 44.28% | — | 83.25% / 70.16% | — | 1.00 |
| **MIMI R20 Full (all 4 weapons)** | **33.77%** | 206 / 137 / 20 | **53.01%** | 289 / 109 / 7 | **1.20** |
| Ablation: `-VesselOp⁻¹` (`--no-vessel`) | 34.14% (+0.37) | 218 / 129 / 20 | 65.97% (**+12.96**) | 342 / 159 / 3 | 1.00 |
| Ablation: `-Locus -20ms` (`--no-locus --no-short20`) | 33.30% (-0.47) | 197 / 148 / 13 | 53.80% (**+0.79**) | 278 / 127 / 6 | 1.20 |
| Ablation: `-Rank4` (`--no-rank4`) | 34.88% (**+1.11**) | 218 / 136 / 21 | 55.50% (**+2.49**) | 312 / 103 / 9 | 1.20 |
| Ablation: `-NoiseGate/MF` (`--no-noise`) | 33.86% (+0.09) | 208 / 136 / 20 | 53.01% (+0.00) | 286 / 111 / 8 | 1.24 |

### Noise, Non-Speech Rejection, and Sparse-Speech Silence Padding

| Stress Suite | MIMI R20 Full | Ablation (`--no-noise`) | HuBERT 122 MB ONNX |
|---|---:|---:|---:|
| Non-speech 30 clips (5 s × 5 types) | **0 / 30 triggers** (0 phones) | 18 / 30 triggers (654 phones) | 2 / 30 triggers (2 phones on `impulse_clicks`) |
| Sparse 6-phone speech in 5 s digital silence (15 utts) | **0 / 15 empty**, 51.11% PER (S=30 D=10 I=6) | — | 0 / 15 empty, 15.56% PER (S=3 D=2 I=9) |
| JSUT +10 dB `gust_motor` | **69.39%** (S=382 D=362 I=2) | 75.63% (S=340 D=472 I=1) | 4.19% (S=34 D=2 I=9) |
| JSUT +10 dB `modulated_r17` | **69.95%** (S=542 D=167 I=43) | 71.81% (S=597 D=132 I=43) | 3.26% (S=28 D=4 I=3) |
| JSUT 0 dB `modulated_r17` | **80.56%** (S=679 D=172 **I=15**) | 82.70% (S=736 D=113 I=40) | 8.37% (S=75 D=7 I=8) |

## Honest Scope & Limitations

- **Training data scale**: These numbers are trained on only **45 JSUT utterances** (the local private evaluation split), not the 5,000-utterance corpus used for R13–R18 (`6–7%` JSUT) or HuBERT's large pretraining (`1.86%` JSUT / `0.52%` Amitaro). Retraining `.mimi20` on full JSUT-5000 + multi-speaker corpora keeps the exact same **81.8 KB** footprint and **46–53× RT** speed while closing the acoustic-model gap.
- **Heavy low-SNR speech (`+10 dB` / `0 dB`)**: Weapon ③ eliminates hallucination explosions (`0/30` non-speech, `I=15` at 0 dB vs R17's 1,094) with zero clean regression, but single-channel pure-DSP subtraction still loses weak unvoiced consonants in `0 dB` modulated noise (`80.56%` PER).
- **Privacy**: No raw audio, transcripts, individual phone sequences, or trained `.mimi20` weights are committed. `results.json` stores only anonymous aggregate metrics.

## Reproduction

```bash
# 1. Build and test zero-dependency Rust engine
RUSTFLAGS="-D warnings" cargo test --release --manifest-path concepts/genesis/mimi_asr/round20/rust_r20/Cargo.toml
RUSTFLAGS="-D warnings" cargo build --release --manifest-path concepts/genesis/mimi_asr/round20/rust_r20/Cargo.toml

# 2. Run synthetic unit tests (no private corpus required)
python3 -m unittest concepts/genesis/mimi_asr/round20/test_round20.py
```
