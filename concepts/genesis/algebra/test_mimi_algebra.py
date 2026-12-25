"""Integration test for opt-in --mimi-bank in Genesis algebra (no onnxruntime)."""

from __future__ import annotations

import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import wave

import numpy as np


def _write_pcm16(path: Path, sig: np.ndarray, sr: int = 48000) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    pcm = np.clip(np.rint(sig * 32767.0), -32768, 32767).astype("<i2")
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(pcm.tobytes())


def _synth_vowel(sym: str, n_samples: int, sr: int, rng: np.random.Generator, f0: float = 210.0) -> np.ndarray:
    t = np.arange(n_samples, dtype=np.float64) / sr
    glottal = np.zeros(n_samples, dtype=np.float64)
    for h in range(1, 24):
        if h * f0 < 0.45 * sr:
            glottal += (1.0 / (h**0.85)) * np.sin(2.0 * np.pi * h * f0 * t)

    def _bp(sig: np.ndarray, fc: float, bw: float) -> np.ndarray:
        r = np.exp(-np.pi * bw / sr)
        theta = 2.0 * np.pi * fc / sr
        a1 = -2.0 * r * np.cos(theta)
        a2 = r * r
        g = 1.0 - r
        out = np.zeros_like(sig)
        y1 = 0.0
        y2 = 0.0
        for i in range(len(sig)):
            y0 = g * sig[i] - a1 * y1 - a2 * y2
            out[i] = y0
            y2 = y1
            y1 = y0
        return out

    formants = {
        "a": ((760.0, 110.0, 1.0), (1320.0, 140.0, 0.8), (2750.0, 200.0, 0.35)),
        "i": ((300.0, 80.0, 1.0), (2320.0, 150.0, 0.85), (3100.0, 200.0, 0.4)),
        "u": ((350.0, 90.0, 1.0), (1120.0, 130.0, 0.65), (2450.0, 200.0, 0.3)),
        "e": ((520.0, 95.0, 1.0), (1950.0, 145.0, 0.8), (2650.0, 200.0, 0.35)),
        "o": ((470.0, 95.0, 1.0), (900.0, 125.0, 0.75), (2480.0, 200.0, 0.3)),
    }[sym]
    y = sum(gain * _bp(glottal, fc, bw) for fc, bw, gain in formants)
    y = y / max(1e-8, float(np.max(np.abs(y)))) * 0.32
    return y + rng.normal(0.0, 0.0015, size=n_samples)


class MimiAlgebraIntegrationTests(unittest.TestCase):
    def test_fit_verify_and_say_with_mimi_bank_without_onnxruntime(self):
        self.assertNotIn("onnxruntime", sys.modules)
        algebra_dir = Path(__file__).resolve().parent
        genesis_dir = algebra_dir.parent
        run_py = algebra_dir / "run.py"
        sr = 48000
        hop = sr // 100
        rng = np.random.default_rng(108)

        with tempfile.TemporaryDirectory() as td:
            root = Path(td)

            # Build a small 5-vowel training corpus for the MIMI bank
            bank_lines = []
            bank_specs = [
                ("b1", [("sil", 10), ("a", 18), ("i", 18), ("u", 18), ("e", 18), ("o", 18), ("sil", 10)], 205.0),
                ("b2", [("sil", 10), ("o", 16), ("e", 16), ("u", 16), ("i", 16), ("a", 16), ("sil", 10)], 220.0),
                ("b3", [("sil", 10), ("a", 16), ("u", 16), ("i", 16), ("o", 16), ("e", 16), ("sil", 10)], 195.0),
            ]
            for rid, seq, f0 in bank_specs:
                chunks, phones, cur = [], [], 0
                for sym, nh in seq:
                    ns = nh * hop
                    seg = rng.normal(0.0, 0.0003, size=ns) if sym == "sil" else _synth_vowel(sym, ns, sr, rng, f0)
                    chunks.append(seg)
                    phones.append({"symbol": sym, "start_sample": cur, "end_sample": cur + ns})
                    cur += ns
                wp = root / "bank_wav" / f"{rid}.wav"
                _write_pcm16(wp, np.concatenate(chunks), sr)
                bank_lines.append(
                    json.dumps(
                        dict(
                            recording_id=rid,
                            speaker_id="spk_syn",
                            sentence_id=rid,
                            source_recording_id=f"src_{rid}",
                            wav_path=str(wp.relative_to(root)),
                            label_source="synthetic_fixture",
                            phones=phones,
                        )
                    )
                )
            manifest = root / "bank_train.jsonl"
            manifest.write_text("\n".join(bank_lines) + "\n", encoding="utf-8")
            bank_dir = root / "mimi_bank"
            res_train = subprocess.run(
                [sys.executable, "-m", "mimi_phones", "train", "--manifest", str(manifest), "--out", str(bank_dir)],
                cwd=str(genesis_dir),
                capture_output=True,
                text=True,
            )
            self.assertEqual(res_train.returncode, 0, res_train.stderr)

            # Build a disjoint 48 kHz WAV for Genesis fit (0..2.4 s), gap (2.4..2.8 s), holdout (2.8..4.0 s)
            def _phrase(syms, f0):
                parts = [rng.normal(0.0, 0.0003, size=10 * hop)]
                for s in syms:
                    parts.append(_synth_vowel(s, 18 * hop, sr, rng, f0))
                parts.append(rng.normal(0.0, 0.0003, size=10 * hop))
                return np.concatenate(parts)

            train_sig = np.concatenate(
                [
                    _phrase(["a", "i", "u", "e", "o"], 210.0),  # 110 hops = 1.1 s
                    rng.normal(0.0, 0.0003, size=20 * hop),  # 0.2 s
                    _phrase(["o", "e", "u", "i", "a"], 215.0),  # 110 hops = 1.1 s
                    rng.normal(0.0, 0.0003, size=20 * hop),  # 0.2 s
                    _phrase(["a", "u", "o", "i", "e"], 202.0),  # 110 hops = 1.1 s
                    rng.normal(0.0, 0.0003, size=20 * hop),  # 0.2 s
                    _phrase(["e", "a", "i", "o", "u"], 218.0),  # 110 hops = 1.1 s -> total 5.0 s
                ]
            )
            gap_sig = rng.normal(0.0, 0.0003, size=40 * hop)  # 0.4 s
            hold_sig = _phrase(["a", "e", "i", "o", "u"], 208.0)  # 110 hops = 1.1 s
            full_wav = root / "session.wav"
            _write_pcm16(full_wav, np.concatenate([train_sig, gap_sig, hold_sig]), sr)

            study = root / "study"
            res_fit = subprocess.run(
                [
                    sys.executable,
                    str(run_py),
                    "fit",
                    str(full_wav),
                    str(study),
                    "--mimi-bank",
                    str(bank_dir),
                    "--until",
                    "5.0",
                    "--holdout",
                    "5.4",
                ],
                cwd=str(algebra_dir),
                capture_output=True,
                text=True,
            )
            self.assertEqual(res_fit.returncode, 0, res_fit.stderr)
            self.assertTrue((study / "voice.laws.json").exists())
            self.assertTrue((study / "mimi.proposals.json").exists())
            self.assertTrue((study / "train" / "mimi.evidence.json").exists())
            self.assertTrue((study / "train" / "mimi.withheld.json").exists())
            plan = json.loads((study / "plan.json").read_text(encoding="utf-8"))
            self.assertEqual(plan["ear"], "mimi")
            self.assertNotIn("onnxruntime", plan["runtime"])
            interval_tr = json.loads((study / "train" / "interval.json").read_text(encoding="utf-8"))
            self.assertEqual(interval_tr["ear"], "mimi")
            self.assertTrue(interval_tr["aligned"])

            res_ver = subprocess.run(
                [
                    sys.executable,
                    str(run_py),
                    "verify",
                    str(full_wav),
                    str(study),
                    "--mimi-bank",
                    str(bank_dir),
                ],
                cwd=str(algebra_dir),
                capture_output=True,
                text=True,
            )
            self.assertEqual(res_ver.returncode, 0, res_ver.stderr)
            self.assertTrue((study / "holdout" / "results.json").exists())
            results = json.loads((study / "holdout" / "results.json").read_text(encoding="utf-8"))
            self.assertEqual(results["ear"], "mimi")

            # Verify say works from MIMI-fitted voice.laws.json
            say_out = root / "say_out"
            res_say = subprocess.run(
                [sys.executable, str(run_py), "say", str(study / "voice.laws.json"), "あいうえお", str(say_out)],
                cwd=str(algebra_dir),
                capture_output=True,
                text=True,
            )
            self.assertEqual(res_say.returncode, 0, res_say.stderr)
            self.assertTrue((say_out / "genesis.wav").exists())

            # Negative check: combining --mimi-bank with --julius/--hmm must fail
            fake_j = root / "julius"
            fake_j.write_text("", encoding="utf-8")
            res_bad = subprocess.run(
                [
                    sys.executable,
                    str(run_py),
                    "fit",
                    str(full_wav),
                    str(root / "bad_study"),
                    "--mimi-bank",
                    str(bank_dir),
                    "--julius",
                    str(fake_j),
                    "--hmm",
                    str(fake_j),
                    "--until",
                    "5.0",
                    "--holdout",
                    "5.4",
                ],
                cwd=str(algebra_dir),
                capture_output=True,
                text=True,
            )
            self.assertNotEqual(res_bad.returncode, 0)


if __name__ == "__main__":
    unittest.main()
