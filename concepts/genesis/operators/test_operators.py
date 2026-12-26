"""Unit tests for the Python Vocal Operator Algebra (no pyworld, no onnxruntime)."""

from __future__ import annotations

from pathlib import Path
import sys
import unittest

import numpy as np

OPS_DIR = Path(__file__).resolve().parent
ALGEBRA_DIR = OPS_DIR.parent / "algebra"
sys.path.insert(0, str(OPS_DIR))
sys.path.insert(0, str(ALGEBRA_DIR))

from operators import VACUUM, FrameOp, audit_energy_conservation
from algebra import Affine, Prosody
from synth import fs01


class VocalOperatorPythonTests(unittest.TestCase):
    def test_no_world_or_onnx_imported(self):
        self.assertNotIn("pyworld", sys.modules)
        self.assertNotIn("onnxruntime", sys.modules)

    def test_semidirect_laws_and_inverses(self):
        rng = np.random.default_rng(2026)
        for _ in range(15):
            ops = [
                FrameOp.tilt(float(rng.uniform(-2.0, 2.0))),
                FrameOp.dilate(float(rng.uniform(0.75, 1.35))),
                FrameOp.gauge(float(rng.uniform(-8.0, 8.0))),
                FrameOp.pole(float(rng.uniform(400.0, 3200.0)), float(rng.uniform(80.0, 250.0))),
                FrameOp.prosody_shift(float(rng.uniform(-4.0, 4.0)), float(rng.uniform(-6.0, 6.0))),
            ]
            a, b, c = [ops[int(i)] for i in rng.integers(0, len(ops), size=3)]
            s_left = a.then(b).then(c).apply(VACUUM)
            s_right = a.then(b.then(c)).apply(VACUUM)
            s_seq = c.apply(b.apply(a.apply(VACUUM)))
            np.testing.assert_allclose(s_left.evaluate_env129(), s_right.evaluate_env129(), atol=1e-11)
            np.testing.assert_allclose(s_left.evaluate_env129(), s_seq.evaluate_env129(), atol=1e-11)
            np.testing.assert_allclose(s_left.body, s_seq.body, atol=1e-11)

            # Group inverse restores VACUUM exactly
            comp = a.then(b)
            restored = comp.then(comp.inverse()).apply(VACUUM)
            np.testing.assert_allclose(restored.evaluate_env129(), VACUUM.evaluate_env129(), atol=1e-11)

        # Tilt Abelian group: pink ▷ pink == brown
        np.testing.assert_allclose(
            FrameOp.pink().then(FrameOp.pink()).apply(VACUUM).evaluate_env129(),
            FrameOp.brown().apply(VACUUM).evaluate_env129(),
            atol=1e-12,
        )

        # Tilt and Dilate commute modulo Gauge (scale invariance of colored noise)
        d1 = FrameOp.pink().then(FrameOp.dilate(1.35)).apply(VACUUM).evaluate_env129()
        d2 = FrameOp.dilate(1.35).then(FrameOp.pink()).apply(VACUUM).evaluate_env129()
        np.testing.assert_allclose(d1 - d1.mean(), d2 - d2.mean(), atol=1e-12)

    def test_matches_existing_genesis_affine_and_prosody(self):
        rng = np.random.default_rng(7)
        target = rng.normal(size=129)
        start = rng.normal(size=129)
        k = 0.37
        aff_out = Affine.toward(target, k)(start)
        s0 = FrameOp.toward(start, 0.0).apply(VACUUM)
        op_out = FrameOp.toward(target, k).apply(s0).evaluate_env129()
        np.testing.assert_allclose(op_out, aff_out, atol=1e-11)

        p_old = Prosody.scale(0.8, 1.2, (2.0, -24.0)).then(Prosody.shift(1.5, -3.0))
        st_old, db_old = p_old(3.0, -20.0)
        p_new = FrameOp.prosody_scale(0.8, 1.2, (2.0, -24.0)).then(FrameOp.prosody_shift(1.5, -3.0))
        st_in = FrameOp.prosody_shift(3.0, 8.0).apply(VACUUM)
        s_new = p_new.apply(st_in)
        self.assertAlmostEqual(s_new.st, st_old, places=12)
        self.assertAlmostEqual(s_new.level_db, db_old, places=12)

    def test_energy_conservation_and_fs01_gauge_invariance(self):
        vowel_a = dict(f1=950, f2=1710, f3=3200, nasal=0.0, constr=0.0, place=0.3)
        frames = []
        for s in (0.0, 0.25, 0.5, 0.75, 1.0):
            op = FrameOp.pink().then(FrameOp.tract(vowel_a)).then(FrameOp.condense(s=s, st=4.0))
            frames.append(op.apply(VACUUM).to_genesis_frame())
        audit = audit_energy_conservation(frames)
        self.assertTrue(audit["conserved"])
        self.assertLess(audit["max_rel_error"], 1e-12)
        self.assertEqual(audit["harmonic_shares"][0], 0.0)
        self.assertGreater(audit["harmonic_shares"][-1], 0.9)
        self.assertEqual(audit["harmonic_shares"], sorted(audit["harmonic_shares"]))

        # Gauge invariance of Genesis synth.fs01
        base = FrameOp.pink().then(FrameOp.tract(vowel_a)).then(FrameOp.condense(s=1.0)).apply(VACUUM).to_genesis_frame()
        shifted = (
            FrameOp.pink()
            .then(FrameOp.tract(vowel_a))
            .then(FrameOp.gauge(6.0))
            .then(FrameOp.condense(s=1.0))
            .apply(VACUUM)
            .to_genesis_frame()
        )
        lanes_a = dict(rows=base["row"][None], pitch=np.array([base["hz"]]), rest=np.array([False]))
        lanes_b = dict(rows=shifted["row"][None], pitch=np.array([shifted["hz"]]), rest=np.array([False]))
        self.assertEqual(fs01(lanes_a), fs01(lanes_b))

    def test_blind_waveform_inverse_noise_and_voice(self):
        from operators import SR, invert_waveform_to_operators

        rng = np.random.default_rng(12345)
        n = SR * 2  # 2.0 s @ 48 kHz
        white = rng.standard_normal(n) * 0.04
        # Exact spectral shaping in frequency domain for 1/f (pink) and 1/f^2 (brown)
        freqs = np.fft.rfftfreq(n, d=1.0 / SR)
        w_spec = np.fft.rfft(white)
        pink = np.fft.irfft(w_spec * np.where(freqs > 0, (1000.0 / np.maximum(freqs, 20.0)) ** 0.5, 0.0), n=n)
        brown = np.fft.irfft(w_spec * np.where(freqs > 0, (1000.0 / np.maximum(freqs, 20.0)) ** 1.0, 0.0), n=n)

        inv_w = invert_waveform_to_operators(white)
        inv_p = invert_waveform_to_operators(pink)
        inv_b = invert_waveform_to_operators(brown)
        self.assertAlmostEqual(inv_w["summary"]["mean_alpha"], 0.0, delta=0.18)
        self.assertAlmostEqual(inv_p["summary"]["mean_alpha"], 1.0, delta=0.18)
        self.assertAlmostEqual(inv_b["summary"]["mean_alpha"], 2.0, delta=0.22)
        self.assertEqual(inv_w["summary"]["voiced_hops"], 0)
        self.assertEqual(inv_p["summary"]["voiced_hops"], 0)
        self.assertEqual(inv_b["summary"]["voiced_hops"], 0)

        # Harmonic vowel-like waveform at 260 Hz
        t = np.arange(SR, dtype=np.float64) / SR
        voiced_sig = sum((1.0 / k) * np.sin(2.0 * np.pi * 260.0 * k * t) for k in range(1, 20)) * 0.04
        inv_v = invert_waveform_to_operators(voiced_sig)
        self.assertGreater(inv_v["summary"]["mean_condensation_s"], 0.90)
        self.assertAlmostEqual(inv_v["summary"]["mean_voiced_f0_hz"], 260.0, delta=1.5)

    def test_relative_speaker_groupoid_and_warped_timbre_cancellation(self):
        from operators import relative_speaker_operator, speaker_operator

        rng = np.random.default_rng(99)
        s_a = speaker_operator(lam=0.91, mean_alpha=1.4, mean_st=-3.0, sd_st=1.8, timbre129=rng.normal(0, 1.5, 129), name="A")
        s_b = speaker_operator(lam=1.14, mean_alpha=0.8, mean_st=4.2, sd_st=2.7, timbre129=rng.normal(0, 1.5, 129), name="B")
        s_c = speaker_operator(lam=1.03, mean_alpha=1.9, mean_st=1.1, sd_st=2.1, timbre129=rng.normal(0, 1.5, 129), name="C")

        rel_ab = relative_speaker_operator(s_a, s_b)
        rel_bc = relative_speaker_operator(s_b, s_c)
        rel_ac = relative_speaker_operator(s_a, s_c)
        rel_ba = relative_speaker_operator(s_b, s_a)

        neutral_vowel = FrameOp.pink().then(FrameOp.tract(dict(f1=780, f2=1220, f3=2550))).then(FrameOp.condense(s=1.0, st=1.2)).apply(VACUUM)
        state_a = s_a.apply(neutral_vowel)
        state_b_direct = s_b.apply(neutral_vowel)
        state_b_via_rel = rel_ab.apply(state_a)

        # Warped timbre of A is cancelled and replaced by B identically!
        np.testing.assert_allclose(state_b_via_rel.evaluate_env129(), state_b_direct.evaluate_env129(), atol=1e-11)
        self.assertAlmostEqual(state_b_via_rel.st, state_b_direct.st, places=11)
        np.testing.assert_allclose(state_b_via_rel.sigma, state_b_direct.sigma, atol=1e-11)

        # Groupoid transitivity: S_{A->B} ▷ S_{B->C} == S_{A->C} and S_{A->B} ▷ S_{B->A} == Id
        np.testing.assert_allclose(
            rel_ab.then(rel_bc).apply(state_a).evaluate_env129(),
            rel_ac.apply(state_a).evaluate_env129(),
            atol=1e-11,
        )
        np.testing.assert_allclose(
            rel_ab.then(rel_ba).apply(state_a).evaluate_env129(),
            state_a.evaluate_env129(),
            atol=1e-11,
        )


if __name__ == "__main__":
    unittest.main()

