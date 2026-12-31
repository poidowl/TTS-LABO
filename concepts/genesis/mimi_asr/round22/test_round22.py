"""Unit & bit-exact Python/Rust parity tests for MIMI R22 ("Heavyweight Pure-DSP Neural Slayer").

100% self-contained synthetic audio tests (zero private-corpus dependency):
  1. 44-dim active-CMVN + 120 ms Gaussian motion + ±120 ms 9-frame splice invariants.
  2. Sparse 5-gram PhoneLM5 suffix automaton backoff, advance, and binary round-trip.
  3. Formant-diversity non-speech gate (0/5 triggers) + sparse speech in 5 s silence.
  4. End-to-end Context-Aware LDA + Convex Quadratic training + `.mimi22` float16 round-trip
     + bit-exact Python vs Rust (`mimi22_rust`) parity on clean, +10 dB, 0 dB, `--no-lm5`,
     `--segments`, and pure-DSP `--align-file`.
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
R21 = HERE.parent / "round21"
for p in (str(HERE), str(R21)):
    if p not in sys.path:
        sys.path.insert(0, p)

from dsp22 import (  # noqa: E402
    C_FRAME,
    MOTION_KERNEL,
    OFFSETS,
    SR,
    WIN_DIM,
    extract_r22_frontend,
    read_wav_16k,
    smooth_120ms_clamped,
    splice_context_window,
)
from lm22 import PhoneLM5, fit_phone_lm5  # noqa: E402
from model22 import (  # noqa: E402
    LDA_DIM,
    QUAD_DIM,
    Mimi22Model,
    decode_mimi22,
    train_mimi22_small,
)
from train_eval21 import make_noise_waveform, mix_at_snr  # noqa: E402


def _synth_vowel(f0: float, formants: tuple[float, float, float], dur_s: float) -> np.ndarray:
    n = int(round(dur_s * SR))
    t = np.arange(n, dtype=np.float64) / float(SR)
    y = np.zeros(n, dtype=np.float64)
    for h in range(1, 28):
        f = h * f0
        if f >= SR * 0.45:
            break
        amp = sum(1.0 / (1.0 + ((f - fc) / bw) ** 2) for fc, bw in zip(formants, (110.0, 160.0, 240.0)))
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
        wf.setparams((1, 2, SR, 0, "NONE", "NONE"))
        wf.writeframes(pcm.tobytes())


class TestMimiR22(unittest.TestCase):
    def test_frontend_44_motion_and_splice(self) -> None:
        self.assertAlmostEqual(float(MOTION_KERNEL.sum()), 1.0, places=12)
        const = np.full((60, 24), 1.5, dtype=np.float64)
        self.assertTrue(np.allclose(smooth_120ms_clamped(const), const, atol=1e-12))

        x, _ = _synth_utterance()
        canon_mu = np.zeros(24, dtype=np.float64)
        canon_std = np.ones(24, dtype=np.float64)
        fe = extract_r22_frontend(x, canon_mu, canon_std)
        self.assertTrue(fe["has_speech"])
        self.assertEqual(fe["feats_44"].shape[1], C_FRAME)
        win = splice_context_window(fe["feats_44"], OFFSETS)
        self.assertEqual(win.shape, (fe["feats_44"].shape[0], WIN_DIM))
        self.assertTrue(np.isfinite(win).all())

    def test_phone_lm5_automaton_and_roundtrip(self) -> None:
        seqs = [[1, 2, 3, 4, 5, 1, 2, 3, 4, 5] for _ in range(10)] + [[1, 2, 3, 5, 4] for _ in range(4)]
        lm = fit_phone_lm5(seqs, vocab_size=6, depth=5, min_count_3=2, min_count_4=2, min_count_5=2)
        blob = lm.to_bytes()
        lm2, end_off = PhoneLM5.from_bytes(blob, 0)
        self.assertEqual(end_off, len(blob))
        s = 0
        for p in (1, 2, 3, 4):
            s = lm2.advance(s, p)
        # After (1,2,3,4), 5 must have much lower NLL than unobserved 2
        self.assertLess(lm2.cost(s, 5), lm2.cost(s, 2))
        # Silence resets history to state 0
        self.assertEqual(lm2.advance(s, 0), 0)

    def test_nonspeech_gate_and_sparse_speech(self) -> None:
        canon_mu = np.zeros(24, dtype=np.float64)
        canon_std = np.ones(24, dtype=np.float64)
        for nk in ("modulated_r17", "gust_motor", "white", "pure_tone", "impulse_clicks"):
            x = make_noise_waveform(SR * 5, nk, seed=42) * 0.15
            fe = extract_r22_frontend(x, canon_mu, canon_std)
            self.assertFalse(fe["has_speech"], f"false trigger on {nk}")

        x_sp, _ = _synth_utterance()
        padded = np.zeros(SR * 5, dtype=np.float64)
        padded[SR * 2 : SR * 2 + len(x_sp)] = x_sp
        fe_sp = extract_r22_frontend(padded, canon_mu, canon_std)
        self.assertTrue(fe_sp["has_speech"])

    def test_end_to_end_train_roundtrip_and_rust_parity(self) -> None:
        utts = [
            _synth_utterance(scale=1.00, f0=180.0),
            _synth_utterance(scale=1.03, f0=195.0),
            _synth_utterance(scale=0.97, f0=170.0),
            _synth_utterance(scale=1.01, f0=185.0),
        ]
        m = train_mimi22_small(utts, epochs=6)
        self.assertEqual(m.A.shape, (WIN_DIM, LDA_DIM))
        self.assertEqual(m.W_phase.shape, (QUAD_DIM, 3 * len(m.vocab)))

        with tempfile.TemporaryDirectory() as td:
            tdp = pathlib.Path(td)
            mp = tdp / "tiny.mimi22"
            sz = m.save_mimi22(mp)
            self.assertGreater(sz, 100_000)
            m2 = Mimi22Model.load_mimi22(mp)
            self.assertEqual(m2.vocab, m.vocab)

            x_clean, _ = _synth_utterance(scale=1.0, f0=190.0)
            x_noisy = mix_at_snr(x_clean, make_noise_waveform(len(x_clean), "gust_motor", 99), 10.0)
            x_0db = mix_at_snr(x_clean, make_noise_waveform(len(x_clean), "modulated_r17", 77), 0.0)
            wp_c, wp_n, wp_0 = tdp / "c.wav", tdp / "n.wav", tdp / "z.wav"
            _write_wav16(wp_c, x_clean)
            _write_wav16(wp_n, x_noisy)
            _write_wav16(wp_0, x_0db)

            py_c = decode_mimi22(m2, read_wav_16k(wp_c))
            py_n = decode_mimi22(m2, read_wav_16k(wp_n))
            py_0 = decode_mimi22(m2, read_wav_16k(wp_0))
            py_2g = decode_mimi22(m2, read_wav_16k(wp_c), use_lm5=False)
            self.assertEqual(py_c["guard"], "ok")
            self.assertEqual(py_c["phones"], ["a", "i", "u", "e", "o"])

            rust_bin = HERE / "rust_r22/target/release/mimi22_rust"
            if rust_bin.exists():
                proc = subprocess.run(
                    [str(rust_bin), str(mp), "--segments", str(wp_c), str(wp_n), str(wp_0)],
                    capture_output=True, text=True, check=True,
                )
                lines = [json.loads(ln) for ln in proc.stdout.strip().splitlines()]
                self.assertEqual(lines[0]["guard"], py_c["guard"])
                self.assertEqual(lines[0]["phones"], py_c["phones"])
                self.assertEqual(lines[1]["guard"], py_n["guard"])
                self.assertEqual(lines[1]["phones"], py_n["phones"])
                self.assertEqual(lines[2]["guard"], py_0["guard"])
                self.assertEqual(lines[2]["phones"], py_0["phones"])
                self.assertGreaterEqual(len(lines[0]["segments"]), 3)

                p2 = subprocess.run(
                    [str(rust_bin), str(mp), "--no-lm5", str(wp_c)],
                    capture_output=True, text=True, check=True,
                )
                self.assertEqual(json.loads(p2.stdout.strip())["phones"], py_2g["phones"])

                tsv = tdp / "align.tsv"
                tsv.write_text(f"{wp_c}\ta i u e o\n", encoding="utf-8")
                ap = subprocess.run(
                    [str(rust_bin), str(mp), f"--align-file={tsv}"],
                    capture_output=True, text=True, check=True,
                )
                al = json.loads(ap.stdout.strip())
                py_al = decode_mimi22(m2, read_wav_16k(wp_c), align_phones=["a", "i", "u", "e", "o"])
                self.assertEqual(al["guard"], "ok")
                self.assertEqual(py_al["guard"], "ok")
                self.assertEqual([s[0] for s in al["segments"] if s[0] != "sil"], ["a", "i", "u", "e", "o"])
                # Unified Semi-Markov Graph DP must match Python & Rust segment-for-segment!
                self.assertEqual(
                    [(s[0], s[1], s[2]) for s in al["segments"]],
                    py_al["segments"],
                )


if __name__ == "__main__":
    unittest.main()
