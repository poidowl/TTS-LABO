"""Unit tests for MIMI R20 ("Neural Slayer") — 100% synthetic, zero private-corpus dependency.

Covers all 4 weapons:
  1. Weapon 1: 3-state Diagonal+Rank-4 acoustic model, R19 20ms boundary-locus, 20ms short-phone HSMM.
  2. Weapon 2: Blind VesselOp⁻¹ vocal-tract warp (lambda) & glottal-tilt canonicalization.
  3. Weapon 3: Formant-diversity speech-island gate (0/5 non-speech triggers, sparse speech in 5s silence).
  4. Weapon 4: Compact float16 `.mimi20` binary codec (< 200 KB) & Rust CLI parity (if built).
"""

from __future__ import annotations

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

from dsp20 import FEAT_DIM, N_MELS, SR, extract_raw_frames, resample_to_16k
from model20 import Mimi20Model, decode_mimi20, train_mimi20
from noise20 import analyze_noise_and_speech
from train_eval20 import make_noise_waveform
from vessel_norm20 import (
    estimate_and_apply_vessel_inv,
    fit_canonical_vowel_template,
    warp_mel_spectrum,
)


def _synth_vowel(f0: float, formants: tuple[float, float, float], dur_s: float, sr: int = SR) -> np.ndarray:
    """Pure-DSP additive harmonic vowel synthesizer with 3 formant resonances."""
    n = int(round(dur_s * sr))
    t = np.arange(n, dtype=np.float64) / float(sr)
    y = np.zeros(n, dtype=np.float64)
    for h in range(1, 28):
        f = h * f0
        if f >= sr * 0.45:
            break
        # Simple Lorentzian formant envelope
        amp = 0.0
        for fc, bw in zip(formants, (110.0, 160.0, 240.0)):
            amp += 1.0 / (1.0 + ((f - fc) / bw) ** 2)
        amp *= (1000.0 / (f + 400.0)) ** 0.7
        y += amp * np.sin(2.0 * np.pi * f * t + 0.3 * h)
    # Smooth onset/offset
    ramp = min(n // 8, 80)
    if ramp > 1:
        env = np.ones(n, dtype=np.float64)
        env[:ramp] = np.linspace(0.0, 1.0, ramp)
        env[-ramp:] = np.linspace(1.0, 0.0, ramp)
        y *= env
    return y / (np.max(np.abs(y)) + 1e-9) * 0.35


def _synth_utterance(scale: float = 1.0, f0: float = 190.0) -> tuple[np.ndarray, list[tuple[float, float, str]]]:
    """Synthesize a clean multi-vowel utterance (sil - a - i - u - e - o - sil) with optional VTLN scale."""
    specs = [
        ("sil", 0.12, None),
        ("a", 0.10, (780.0 * scale, 1280.0 * scale, 2600.0 * scale)),
        ("i", 0.10, (310.0 * scale, 2350.0 * scale, 3100.0 * scale)),
        ("u", 0.10, (360.0 * scale, 1150.0 * scale, 2450.0 * scale)),
        ("e", 0.10, (520.0 * scale, 1950.0 * scale, 2750.0 * scale)),
        ("o", 0.10, (500.0 * scale, 920.0 * scale, 2500.0 * scale)),
        ("sil", 0.12, None),
    ]
    chunks = []
    segs = []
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


class TestMimiR20(unittest.TestCase):
    def test_dsp_decimation_and_harmonicity(self) -> None:
        t48 = np.arange(4800, dtype=np.float64) / 48000.0
        sig48 = 0.5 * np.sin(2.0 * np.pi * 220.0 * t48)
        sig16 = resample_to_16k(sig48, 48000)
        self.assertEqual(len(sig16), 1600)
        raw_tone = extract_raw_frames(sig16)
        self.assertGreater(float(np.median(raw_tone["harm"])), 0.85)

        rng = np.random.default_rng(7)
        raw_white = extract_raw_frames(rng.standard_normal(3200) * 0.2)
        self.assertLess(float(np.median(raw_white["harm"])), 0.25)

    def test_weapon2_vessel_inv_recovers_vtln_scale(self) -> None:
        x_base, _ = _synth_utterance(scale=1.0, f0=180.0)
        raw_base = extract_raw_frames(x_base)
        voiced = raw_base["harm"] >= 0.45
        tmpl = fit_canonical_vowel_template(raw_base["mel"][voiced])

        # Shorter vocal tract (formants shifted up by 1.18x, higher pitch)
        x_high, _ = _synth_utterance(scale=1.18, f0=240.0)
        raw_high = extract_raw_frames(x_high)
        _, params = estimate_and_apply_vessel_inv(
            raw_high["mel"], raw_high["log_rms"], raw_high["harm"],
            tmpl["canon_mu"], tmpl["canon_std"], enabled=True,
        )
        self.assertGreater(params["lambda"], 1.06)
        self.assertLessEqual(params["lambda"], 1.24)
        # Warping with lam=1.0 is an exact identity
        self.assertTrue(np.allclose(warp_mel_spectrum(raw_base["mel"], 1.0), raw_base["mel"]))

    def test_weapon3_noise_gate_rejects_all_nonspeech_and_passes_sparse_speech(self) -> None:
        for nk in ("modulated_r17", "gust_motor", "white", "pure_tone", "impulse_clicks"):
            x = make_noise_waveform(SR * 5, nk, seed=42) * 0.15
            raw = extract_raw_frames(x)
            ns = analyze_noise_and_speech(
                raw["mel"], raw["log_rms"], raw["harm"], raw["zcr"], raw["flux"], enabled=True
            )
            self.assertFalse(ns["has_speech"], f"false trigger on {nk}")

        # Sparse 0.5s speech buried inside 5s pure digital silence must pass!
        x_sp, _ = _synth_utterance(scale=1.0, f0=190.0)
        padded = np.zeros(SR * 5, dtype=np.float64)
        padded[SR * 2 : SR * 2 + len(x_sp)] = x_sp
        raw_sp = extract_raw_frames(padded)
        ns_sp = analyze_noise_and_speech(
            raw_sp["mel"], raw_sp["log_rms"], raw_sp["harm"], raw_sp["zcr"], raw_sp["flux"], enabled=True
        )
        self.assertTrue(ns_sp["has_speech"])
        self.assertGreater(int(ns_sp["speech_mask"].sum()), 20)
        self.assertLess(int(ns_sp["speech_mask"].sum()), 200)

    def test_weapon1_and_4_train_roundtrip_and_rust_parity(self) -> None:
        # Train tiny synthetic model on 4 utterances
        utts = [
            _synth_utterance(scale=1.0, f0=180.0),
            _synth_utterance(scale=1.02, f0=195.0),
            _synth_utterance(scale=0.98, f0=175.0),
            _synth_utterance(scale=1.01, f0=185.0),
        ]
        m_mle = train_mimi20(utts, discriminative_epochs=0)
        m = train_mimi20(utts, discriminative_epochs=4)
        self.assertEqual(m.mean.shape[2], FEAT_DIM)
        self.assertEqual(m.canon_mu.shape, (N_MELS,))

        with tempfile.TemporaryDirectory() as td:
            tdp = pathlib.Path(td)
            mp_mle = tdp / "tiny_mle.mimi20"
            mp = tdp / "tiny.mimi20"
            nbytes_mle = m_mle.save_mimi20(mp_mle)
            nbytes = m.save_mimi20(mp)
            self.assertEqual(nbytes, nbytes_mle)
            self.assertLess(nbytes, 100_000)

            m2 = Mimi20Model.load_mimi20(mp)
            self.assertEqual(m2.vocab, m.vocab)

            x_test, _ = _synth_utterance(scale=1.0, f0=190.0)
            py_res = decode_mimi20(m2, x_test)
            self.assertEqual(py_res["guard"], "ok")
            self.assertGreaterEqual(len(py_res["phones"]), 3)

            rust_bin = HERE / "rust_r20/target/release/mimi20_rust"
            if rust_bin.exists():
                wp = tdp / "test.wav"
                _write_wav16(wp, x_test)
                proc = subprocess.run(
                    [str(rust_bin), str(mp), str(wp)],
                    capture_output=True, text=True, check=True,
                )
                import json
                rs_res = json.loads(proc.stdout.strip().splitlines()[0])
                self.assertEqual(rs_res["guard"], py_res["guard"])
                self.assertEqual(rs_res["phones"], py_res["phones"])


if __name__ == "__main__":
    unittest.main()
