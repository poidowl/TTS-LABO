"""Unit tests for MIMI R21 ("FS01 × 3-Wall Assault") — 100% synthetic, zero private-corpus dependency.

Covers all 3 walls:
  1. Wall 1: VesselOp⁻¹ v2 dead-zone (zero jitter on canonical voice, full warp on shifted voice) + 2-iter canonicalizer.
  2. Wall 2: Shared-Precision K=3 Sub-Means, 51-dim [diff, mean] Boundary-Locus, float16 `.mimi21` round-trip.
  3. Wall 3: FS01 F0 harmonic-comb + aperiodic transient burst + 0/5 non-speech rejection + sparse speech in 5s silence.
  4. Native Rust CLI (`mimi21_rust`) bit-exact parity on both clean and noisy synthetic WAVs.
"""

from __future__ import annotations

import json
import pathlib
import subprocess
import sys
import tempfile
import unittest
import wave

import numpy as np

HERE = pathlib.Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

from dsp21 import FEAT_DIM, N_MELS, SR, extract_raw_frames, resample_to_16k
from model21 import K_SUB, LOCUS_DIM, Mimi21Model, decode_mimi21, train_mimi21
from noise21 import analyze_noise_and_speech
from train_eval21 import make_noise_waveform, mix_at_snr
from vessel_norm21 import (
    estimate_and_apply_vessel_inv,
    fit_canonical_vowel_template_iter2,
    warp_mel_spectrum,
)


def _synth_vowel(f0: float, formants: tuple[float, float, float], dur_s: float, sr: int = SR) -> np.ndarray:
    n = int(round(dur_s * sr))
    t = np.arange(n, dtype=np.float64) / float(sr)
    y = np.zeros(n, dtype=np.float64)
    for h in range(1, 28):
        f = h * f0
        if f >= sr * 0.45:
            break
        amp = 0.0
        for fc, bw in zip(formants, (110.0, 160.0, 240.0)):
            amp += 1.0 / (1.0 + ((f - fc) / bw) ** 2)
        amp *= (1000.0 / (f + 400.0)) ** 0.7
        y += amp * np.sin(2.0 * np.pi * f * t + 0.3 * h)
    ramp = min(n // 8, 80)
    if ramp > 1:
        env = np.ones(n, dtype=np.float64)
        env[:ramp] = np.linspace(0.0, 1.0, ramp)
        env[-ramp:] = np.linspace(1.0, 0.0, ramp)
        y *= env
    return y / (np.max(np.abs(y)) + 1e-9) * 0.35


def _synth_utterance(scale: float = 1.0, f0: float = 190.0) -> tuple[np.ndarray, list[tuple[float, float, str]]]:
    specs = [
        ("sil", 0.12, None),
        ("a", 0.10, (780.0 * scale, 1280.0 * scale, 2600.0 * scale)),
        ("i", 0.10, (310.0 * scale, 2350.0 * scale, 3100.0 * scale)),
        ("u", 0.10, (360.0 * scale, 1150.0 * scale, 2450.0 * scale)),
        ("e", 0.10, (520.0 * scale, 1950.0 * scale, 2750.0 * scale)),
        ("o", 0.10, (500.0 * scale, 920.0 * scale, 2500.0 * scale)),
        ("sil", 0.12, None),
    ]
    chunks, segs = [], []
    t = 0.0
    for ph, dur, fmts in specs:
        if fmts is None:
            chunks.append(np.zeros(int(round(dur * SR)), dtype=np.float64))
        else:
            chunks.append(_synth_vowel(f0, fmts, dur))
        segs.append((t, t + dur, ph))
        t += dur
    return np.concatenate(chunks), segs


def _write_wav16(path: pathlib.Path, x: np.ndarray) -> None:
    pcm = np.clip(np.round(x * 32767.0), -32768, 32767).astype("<i2")
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())


class TestMimiR21(unittest.TestCase):
    def test_fs01_f0_comb_and_burst_frontend(self) -> None:
        t48 = np.arange(4800, dtype=np.float64) / 48000.0
        sig16 = resample_to_16k(0.5 * np.sin(2.0 * np.pi * 220.0 * t48), 48000)
        self.assertEqual(len(sig16), 1600)
        raw = extract_raw_frames(sig16)
        self.assertGreater(float(np.median(raw["harm"])), 0.85)
        self.assertAlmostEqual(float(np.median(raw["f0_hz"])), 220.0, delta=8.0)

        # Unvoiced high-frequency burst must spike `burst` while keeping low harmonicity
        rng = np.random.default_rng(11)
        x_b = np.zeros(SR // 2, dtype=np.float64)
        noise_hi = rng.standard_normal(480)
        noise_hi[1:] -= 0.9 * noise_hi[:-1]
        x_b[3200:3680] = noise_hi * 0.25
        raw_b = extract_raw_frames(x_b)
        self.assertGreater(float(np.max(raw_b["burst"])), 1.0)

    def test_wall1_vessel_v2_deadzone_and_iter2(self) -> None:
        x_base, _ = _synth_utterance(scale=1.0, f0=180.0)
        x_high, _ = _synth_utterance(scale=1.18, f0=240.0)
        x_low, _ = _synth_utterance(scale=0.84, f0=125.0)
        r_base = extract_raw_frames(x_base)
        r_high = extract_raw_frames(x_high)
        r_low = extract_raw_frames(x_low)

        tmpl = fit_canonical_vowel_template_iter2([
            (r_base["mel"], r_base["log_rms"], r_base["harm"], r_base["harm"] >= 0.45),
        ])
        # Same canonical speaker snaps cleanly to lambda == 1.0 via dead-zone!
        _, p_same = estimate_and_apply_vessel_inv(
            r_base["mel"], r_base["log_rms"], r_base["harm"], tmpl["canon_mu"], tmpl["canon_std"]
        )
        self.assertAlmostEqual(p_same["lambda"], 1.0, places=5)

        # Shifted unseen voices fire full bidirectional VTLN warp
        _, p_high = estimate_and_apply_vessel_inv(
            r_high["mel"], r_high["log_rms"], r_high["harm"], tmpl["canon_mu"], tmpl["canon_std"]
        )
        _, p_low = estimate_and_apply_vessel_inv(
            r_low["mel"], r_low["log_rms"], r_low["harm"], tmpl["canon_mu"], tmpl["canon_std"]
        )
        self.assertGreater(p_high["lambda"], 1.08)
        self.assertLess(p_low["lambda"], 0.94)
        self.assertTrue(np.allclose(warp_mel_spectrum(r_base["mel"], 1.0), r_base["mel"]))

    def test_wall3_dual_stream_gate_rejects_nonspeech_and_passes_sparse(self) -> None:
        for nk in ("modulated_r17", "gust_motor", "white", "pure_tone", "impulse_clicks"):
            x = make_noise_waveform(SR * 5, nk, seed=42) * 0.15
            raw = extract_raw_frames(x)
            ns = analyze_noise_and_speech(
                raw["mel"], raw["mel_comb"], raw["log_rms"], raw["harm"], raw["zcr"], raw["flux"], raw["burst"],
                enabled=True,
            )
            self.assertFalse(ns["has_speech"], f"false trigger on {nk}")

        x_sp, _ = _synth_utterance(scale=1.0, f0=190.0)
        padded = np.zeros(SR * 5, dtype=np.float64)
        padded[SR * 2 : SR * 2 + len(x_sp)] = x_sp
        raw_sp = extract_raw_frames(padded)
        ns_sp = analyze_noise_and_speech(
            raw_sp["mel"], raw_sp["mel_comb"], raw_sp["log_rms"], raw_sp["harm"], raw_sp["zcr"], raw_sp["flux"], raw_sp["burst"],
            enabled=True,
        )
        self.assertTrue(ns_sp["has_speech"])
        self.assertGreater(int(ns_sp["speech_mask"].sum()), 20)
        self.assertLess(int(ns_sp["speech_mask"].sum()), 200)

    def test_wall2_and_4_k3_locus51_roundtrip_and_rust_parity(self) -> None:
        utts = [
            _synth_utterance(scale=1.0, f0=180.0),
            _synth_utterance(scale=1.02, f0=195.0),
            _synth_utterance(scale=0.98, f0=175.0),
            _synth_utterance(scale=1.01, f0=185.0),
        ]
        m_mle = train_mimi21(utts, discriminative_epochs=0, seq_epochs=0, multi_cond=False)
        m = train_mimi21(utts, discriminative_epochs=3, seq_epochs=1, multi_cond=True)
        self.assertEqual(m.mean.shape[2:], (K_SUB, FEAT_DIM))
        self.assertEqual(m.locus_mean.shape[2], LOCUS_DIM)
        self.assertEqual(m.canon_mu.shape, (N_MELS,))

        with tempfile.TemporaryDirectory() as td:
            tdp = pathlib.Path(td)
            mp_mle = tdp / "tiny_mle.mimi21"
            mp = tdp / "tiny.mimi21"
            self.assertEqual(m.save_mimi21(mp), m_mle.save_mimi21(mp_mle))
            self.assertLess(mp.stat().st_size, 150_000)

            m2 = Mimi21Model.load_mimi21(mp)
            self.assertEqual(m2.vocab, m.vocab)

            x_clean, _ = _synth_utterance(scale=1.0, f0=190.0)
            x_noisy = mix_at_snr(x_clean, make_noise_waveform(len(x_clean), "gust_motor", 99), 10.0)
            py_clean = decode_mimi21(m2, x_clean)
            py_noisy = decode_mimi21(m2, x_noisy)
            self.assertEqual(py_clean["guard"], "ok")
            self.assertGreaterEqual(len(py_clean["phones"]), 3)

            rust_bin = HERE / "rust_r21/target/release/mimi21_rust"
            if rust_bin.exists():
                wp_c = tdp / "clean.wav"
                wp_n = tdp / "noisy.wav"
                wp_0db = tdp / "noisy0db.wav"
                x_0db = mix_at_snr(x_clean, make_noise_waveform(len(x_clean), "modulated_r17", 77), 0.0)
                _write_wav16(wp_c, x_clean)
                _write_wav16(wp_n, x_noisy)
                _write_wav16(wp_0db, x_0db)
                # Read back quantized PCM16 so Python and Rust see identical samples
                from dsp21 import read_wav_16k
                py_c_q = decode_mimi21(m2, read_wav_16k(wp_c))
                py_n_q = decode_mimi21(m2, read_wav_16k(wp_n))
                py_0_q = decode_mimi21(m2, read_wav_16k(wp_0db))
                proc = subprocess.run(
                    [str(rust_bin), str(mp), "--segments", str(wp_c), str(wp_n), str(wp_0db)],
                    capture_output=True, text=True, check=True,
                )
                lines = [json.loads(ln) for ln in proc.stdout.strip().splitlines()]
                self.assertEqual(lines[0]["guard"], py_c_q["guard"])
                self.assertEqual(lines[0]["phones"], py_c_q["phones"])
                self.assertEqual(lines[1]["guard"], py_n_q["guard"])
                self.assertEqual(lines[1]["phones"], py_n_q["phones"])
                self.assertEqual(lines[2]["guard"], py_0_q["guard"])
                self.assertEqual(lines[2]["phones"], py_0_q["phones"])
                self.assertGreaterEqual(len(lines[0]["segments"]), 3)

                # Verify pure-DSP forced alignment (--align-file) matches target sequence exactly
                tsv = tdp / "align.tsv"
                tsv.write_text(f"{wp_c}\ta i u e o\n", encoding="utf-8")
                aproc = subprocess.run(
                    [str(rust_bin), str(mp), f"--align-file={tsv}"],
                    capture_output=True, text=True, check=True,
                )
                al = json.loads(aproc.stdout.strip())
                self.assertEqual(al["guard"], "ok")
                self.assertEqual([s[0] for s in al["segments"] if s[0] != "sil"], ["a", "i", "u", "e", "o"])


if __name__ == "__main__":
    unittest.main()
