# MIMI R22 — Heavyweight Unified Pure-DSP Neural Slayer (`1.40 MB` raw / `0.92 MB` gzip9)

[何を聞き取り、何を引き去るか](CONTRAST.md) — 伸縮率の切替と情報の復元を検証する Python 研究用オプション。既定の復号は維持。

**MIMI R22** moves Genesis MIMI up from the `115.8 KB` featherweight monophone tier (R21.2) into the **`1.40 MB` (`0.916 MB` gzip9)** heavyweight pure-DSP tier while eliminating R21's threshold staircases and duplicate DP loops.

- **Zero neural weights · Zero hidden layers · Zero ONNX · Zero word dictionary · Zero neural alignment teacher · Zero external Rust crates.**
- **100% deterministic, bit-exact Python ↔ Rust parity** verified on clean studio speech (`15/15`), `0 dB` modulated noise (`5/5`), `--no-lm5`, and constrained forced alignment (`5/5`).
- **`11.46× RT` solo single-core Rust** on 71 minutes of crowdsourced smartphone speech (`3.0×` faster than `116.3 MB` HuBERT ONNX at `3.88× RT`; `6.4×` faster than `58.8 MB` MIMI R13 at `1.8× RT`; **`13.0× RT`** with `--no-bound`).

---

## 1. Unified Glassbox DSP Architecture (Two Collapsing Principles)

Instead of stacking ad-hoc `if-else` patches on top of R21.2, R22 collapses the entire front-end and decoder into two unified mathematical primitives:

### Principle 1 — One Continuous Physical Speech-Presence Field (Zero `if-else` SNR Cliffs)
R21.2 maintained four separate threshold patches (`speech_mask` binary dilation at `18 dB`, interior gap relaxation at `14 dB`, `+25.0` non-speech walls, and a `24 dB` denoiser switch). R22 collapses all four into one continuous physical speech-presence posterior $p_{\text{sp}}(t) = P_{\text{utt}} \cdot e_{\text{sp}}(t) \in (0, 1)$ computed strictly from smooth sigmoids and the explicit 49-tap 120 ms Gaussian kernel:

1. **Continuous Voiced-Core Posterior & Formant Diversity** (`dsp22.py`, `rust_r22/src/main.rs`):
   - Weighted spectral shape diversity `spec_var` and excess SNR produce $P_{\text{utt}} \in (0, 1)$, cleanly separating all 30 non-speech noise files ($\max P_{\text{utt}} \le 0.007$) from real speech including `0 dB` modulated noise and 78 smartphone `fleurs_dev` clips ($\min P_{\text{utt}} \ge 0.935$).
2. **Continuous FS01 Dual-Stream Wiener + F0-Harmonic-Comb Cleaner**:
   - Noise weight $w_{\text{noise}} = \sigma((18 - \text{SNR}_{\text{dB}})/4)$ blends the periodic harmonic-comb spectrum and aperiodic high-band burst protection smoothly across all SNRs (guaranteed gain $G \in [0.28, 1.0]$ with no hard clamps or `24 dB` cliffs).
3. **Continuous `v_core`-Weighted `VesselOp⁻¹` + `p_sp`-Weighted Active CMVN**:
   - 1-pass blind vocal-tract warp ($\lambda \in [0.80, 1.32]$) with smooth quadratic prior and $C^\infty$ cavity shrinkage, followed by `p_sp`-weighted active-frame CMVN DCT-16 (`16`), 120 ms slow-background Motion DCT-16 (`16`), 6 raw physics channels, and 6 short `±20 ms` deltas (`C_FRAME = 44`).
4. **One Continuous Marginalized Acoustic Cost**:
   $$\text{cost}(p \ge 1, t) = \text{ac\_scale} \cdot \text{nll}_{\text{ac}}(s, t) - 1.5 \log\!\bigl(10^{-4} + (1 - 10^{-4})\,p_{\text{sp}}(t)\bigr)$$
   Inside speech ($p_{\text{sp}} \approx 0.99$) the prior adds `~0.015`, eliminating R21's `14 dB` deletion cliff; in 5 s silence padding or non-speech ($p_{\text{sp}} \to 0$) it rises smoothly to `+13.8 / frame`, yielding **`0 / 30` non-speech false triggers**.

### Principle 2 — One Unified Semi-Markov Graph DP Kernel (`run_semimarkov_dp`)
Free 5-gram decoding (`Lm5Graph`) and pure-DSP forced alignment (`AlignGraph`) execute the **exact same `run_semimarkov_dp` kernel** with `O(N)` generation-stamped recombination:
- Eliminates R21's duplicate aligner DP loop, hand-coded `+0.5` internal silence entry cost, and skip-to-self plosive-closure stealing loophole.
- `AlignGraph` tracks the exact 5-gram suffix state along the gold phone sequence and reads word-internal `sil` transition, boundary, and duration costs directly from the trained model.

### Heavyweight Statistical Geometry (`1.400 MB` raw / `0.916 MB` gzip9)
- **9-Frame `±120 ms` Context Splice** (`OFFSETS = (-12, -7, -4, -2, 0, 2, 4, 7, 12)` → `396` dims)
- **Context-Aware Generalized-Eigenvalue Fisher LDA** (`396 → 72` dims, jointly maximizing 3-state + left/right triphone scatter on `300k` frames)
- **Strictly-Convex Multinomial Quadratic Log-Linear Classifiers** (`QUAD_ORDER = 52`, `QUAD_DIM = 1,451` explicit terms `[3.0, z, 0.35*(z_i*z_j - δ_ij)]`, zero hidden units):
  - `W_phase [1451, 108]` (`f16`, `313 KB`) — 3-state acoustic log-posteriors (`2.0M` frames × 9 epochs)
  - `W_phone [1451, 36]` (`f16`, `104 KB`) — phone-level acoustic log-posteriors (`2.0M` frames × 9 epochs)
  - `W_bound [1451, 100]` (`f16`, `290 KB`) — zero-centered 10×10 class-pair boundary-locus (`420k` boundaries × 8 epochs)
- **Compact Sparse 5-Gram Phone Suffix Automaton** (`PhoneLM5`, `18,457` states, `683.5 KB`, zero word dictionary, `sil` resets context).

---

## 2. Two-Pass Pure-DSP Self-Bootstrapped Training (`13.6 hours`, Zero Neural Teacher)

Trained strictly on `JSUT-5043` (`6.5h` studio) + `Google FLEURS ja_jp/train` (`2,202` crowdsourced clips, `7.07h`) + `1,781` multi-condition noisy views (`0, 5, 10, 14 dB` `gust_motor` / `modulated_r17` / `white`), with decoder weights calibrated **exclusively on `jsut_dev` + `fleurs_dev`** (`lm_w=2.2, dur_w=0.70, bound_w=0.50, phone_pen=-0.70, beam=36` — verified search-exact against `beam=48`):

| Stage | Training Data | Size (raw) | `jsut_dev` PER | `fleurs_dev` PER | FLEURS `train` Pure-DSP Alignment |
|---|---|---:|---:|---:|---|
| **Stage-1** (`r22_jsut`) | JSUT-5043 only (`64→44`) | `1.04 MB` | `10.30%` | `46.35%` (0-shot) | `2,202 / 2,202` (`100.0%`, `0` fail, `354s`) |
| **Pass-1** (`r22_pass1`) | JSUT-5043 + FLEURS P1 (`64→44`) | `1.12 MB` | `12.41%` | `26.62%` | `2,202 / 2,202` (`100.0%`, `0` fail, `357s`) |
| **Pass-2 Final** (`r22_final`) | JSUT-5043 + FLEURS P2 (`72→52`, `2.0M` fr) | **`1.40 MB`** (`0.92 MB` gz9) | **`12.84%`** | **`23.27%`** | Ready (`W_phase` CE `1.126 → 1.004`) |

---

## 3. Sealed Full-Corpus Head-to-Head Scoreboard

All locked test suites (`jsut_heldout`, `amitaro_0shot`, noise stress, non-speech, sparse silence, and `Google FLEURS ja_jp` locked test: **319 clips, 36,895 phones, ~71 min**) evaluated strictly on solo single-core Rust (`eval_full_corpus22.py --workers 1`):

| Suite / Metric | MIMI R21.2 Stg-2 (`115.8 KB`) | **MIMI R22 Final (`1.40 MB` / `0.92 MB` gz9)** | MIMI R13 (`58.8 MB`, lit.) | Whisper tiny (`75 MB`, lit.) | Live HuBERT CTC (`116.3 MB` ONNX) |
|---|---:|---:|---:|---:|---:|
| **Neural Weights / Word Dict** | `0 / No` | **`0 / No`** | `0 / No` | Neural + Text LM | Neural SSL (10k+h) |
| **Solo 1-Core Speed (FLEURS)** | `34.1× RT` | **`11.46× RT`** (`13.0×` `--no-bound`) | `1.8× RT` | — | `3.88× RT` |
| **JSUT held-out (15 utts, 1,075 ph)** | `26.61%` | **`13.30%`** (`-13.31 pt`, parity `15/15`) | `8.80%` | — | — |
| **Amitaro 0-shot (15 utts, unseen kawaii)** | `38.74%` | **`22.64%`** (`-16.10 pt`, `λ_med=1.32`) | — | — | — |
| **+10 dB `gust_motor`** | `39.16%` | **`20.28%`** (`-18.88 pt`) | — | — | — |
| **+10 dB `modulated_r17`** | `59.44%` | **`37.40%`** (`-22.04 pt`) | — | — | — |
| **0 dB `modulated_r17`** | `73.77%` | **`54.70%`** (`-19.07 pt`, `D: 639→66`, parity `5/5`) | — | — | — |
| **Non-speech 30×5s (false triggers)** | **`0 / 30`** (`0` ph) | **`0 / 30`** (`0` ph) | — | — | `2 / 30` (clicks) |
| **Sparse 6ph in 5s silence (empty)** | `0 / 15` | **`0 / 15`** (`50.00%`, `D=0`) | — | — | — |
| **FLEURS Locked Test (319 clips, 36,895 ph)** | `50.02%` | **`34.64%`** (`-15.38 pt`) | `24.20%` (317 clips) | `15.89%` / `14.16%` | `4.27%` |
| ↳ `simple` (167 clips) / `other` (152 clips) | `48.2%` / `51.7%` | **`33.28%`** / **`35.85%`** | — | — | `3.61%` / `4.86%` |
| ↳ `FEMALE` tag (41 clips, baritone `λ=0.84`) | `43.14%` | **`21.81%`** (`21.22%` `--no-bound`) | — | — | `3.37%` |
| ↳ `MALE` tag (278 clips, `λ=0.94`) | `50.95%` | **`36.38%`** | — | — | `4.40%` |

---

## 4. Leave-One-Out Ablations & 20,000-Resample Paired Bootstrap CIs (FLEURS 319)

Paired bootstrap (`20,000` resamples, seed `122917`) over the exact same `319` locked FLEURS clips (`results_r22.json`):

| Comparison (A vs B) | A PER | B PER | Δ PER (A − B) | 95% Bootstrap CI | Clip W–T–L | Verdict |
|---|---:|---:|---:|---:|---:|---|
| **R22 Final vs R21.2 Stg-2 (`115.8 KB`)** | `34.64%` | `50.02%` | **`-15.384 pt`** | `[-16.306, -14.437]` | `302–3–14` | Decisive heavyweight win (`95.6%` non-tie clips) |
| **R22 Final vs `--no-vessel`** | `34.64%` | `41.61%` | **`-6.974 pt`** | `[-7.800, -6.178]` | `258–20–41` | Blind `VesselOp⁻¹` still saves `-7.0 pt` even with CMVN + QMLR |
| **R22 Final vs `--no-lm5` (2-gram)** | `34.64%` | `38.40%` | **`-3.759 pt`** | `[-4.278, -3.241]` | `232–21–66` | Compact 5-gram suffix automaton wins decisively |
| **R22 Final vs `--no-noise`** | `34.64%` | `35.91%` | **`-1.274 pt`** | `[-1.746, -0.829]` | `185–33–101` | Continuous speech-presence field + FS01 cleaner helps real indoor speech too |
| **R22 Final vs `--no-bound`** | `34.64%` | `34.45%` | `+0.182 pt` | `[-0.099, +0.470]` | `94–105–120` | **Honest finding**: `W_bound` is redundant once `W_phase` sees `±120 ms` context (`--no-bound` saves `290 KB` & runs `13.0× RT`) |
| **R22 Final vs Live HuBERT (`116.3 MB`)** | `34.64%` | `4.27%` | `+30.362 pt` | `[+28.787, +31.998]` | `3–0–316` | SSL neural ceiling leads by `30.4 pt`; R22 is `83×` smaller (`127×` gz9), `3.0×` faster, `0/30` non-speech, and wins 3 clips head-to-head |

### Honest Diagnostic Findings (Next Frontier for R23)
1. **Why `FLEURS FEMALE` (41 clips) hit `21.81%` (beating 58.8 MB MIMI R13's `24.20%`) while `FLEURS MALE` (278 clips) sat at `36.38%`**:
   - Training data speaker diversity is heavily skewed: `JSUT` is 1 female speaker (`5,043` utts), and `fleurs_train` is `85%` female (`1,870` clips) vs only `15%` male (`332` clips from a handful of speakers), whereas `fleurs_test_locked` is `87%` unseen male voices (`278` clips). Even with `VesselOp⁻¹` recovering `-6.36 pt` on `MALE` (`42.74% → 36.38%`), adding genuine multi-speaker male corpora (e.g., Common Voice / JVS / ReazonSpeech) is the highest-leverage path to push overall FLEURS below `20%` without adding a single neural layer.
2. **Dropping redundant `W_bound` in R23**:
   - In R20/R21 (1-frame monophone Gaussians), boundary-locus voting yielded `-1.5` to `-2.5 pt`. In R22, `±120 ms` Context-Aware Fisher LDA + 1,451-term quadratic `W_phase` already captures phone transitions directly, making `W_bound` statistically neutral (`+0.18 pt`, CI crosses 0). Dropping `W_bound` frees `290 KB` (`1.40 → 1.11 MB`) and raises speed `11.46 → 13.0× RT`.

---

## 5. Reproduction

```bash
# 1. Build zero-dependency Rust engine & run unit + Python/Rust parity tests
RUSTFLAGS="-D warnings" cargo test --release --manifest-path concepts/genesis/mimi_asr/round22/rust_r22/Cargo.toml
RUSTFLAGS="-D warnings" cargo build --release --manifest-path concepts/genesis/mimi_asr/round22/rust_r22/Cargo.toml
python3 concepts/genesis/mimi_asr/round22/test_round22.py -v

# 2. Checkpointed full-corpus training (replace paths with local private prepared manifests)
OPENBLAS_NUM_THREADS=1 python3 concepts/genesis/mimi_asr/round22/train_full22.py extract-cache \
  --canon /tmp/mimi21_stage1/canon.npz --train-jsonl jsut_full_train.jsonl --out-cache /tmp/mimi22/jsut5k_r22.pkl --noisy-cap 1200 --workers 4
OPENBLAS_NUM_THREADS=4 python3 concepts/genesis/mimi_asr/round22/train_full22.py fit-lda \
  --canon /tmp/mimi21_stage1/canon.npz --caches /tmp/mimi22/jsut5k_r22.pkl /tmp/mimi22/fleurs_p2_r22.pkl --out-dir /tmp/mimi22/p2_work
OPENBLAS_NUM_THREADS=4 python3 concepts/genesis/mimi_asr/round22/train_full22.py fit-head --work-dir /tmp/mimi22/p2_work --head phase --epochs 9
OPENBLAS_NUM_THREADS=4 python3 concepts/genesis/mimi_asr/round22/train_full22.py fit-head --work-dir /tmp/mimi22/p2_work --head phone --epochs 9
OPENBLAS_NUM_THREADS=4 python3 concepts/genesis/mimi_asr/round22/train_full22.py fit-head --work-dir /tmp/mimi22/p2_work --head bound --epochs 8
python3 concepts/genesis/mimi_asr/round22/train_full22.py assemble --work-dir /tmp/mimi22/p2_work --out-model /tmp/mimi22/r22_final.mimi22

# 3. Full 8-suite evaluation (strict 1-core Rust)
OPENBLAS_NUM_THREADS=1 python3 concepts/genesis/mimi_asr/round22/eval_full_corpus22.py \
  --model /tmp/mimi22/r22_final.mimi22 --out-json /tmp/mimi22/eval_r22_full.json --workers 1
```
