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

    def test_vessel_lie_group_geodesics_and_privacy_guard(self):
        from operators import VesselOp, audit_vessel_privacy

        rng = np.random.default_rng(20261226)

        def rand_vessel(name: str) -> VesselOp:
            return VesselOp(
                lambda_=float(rng.uniform(0.82, 1.22)),
                d_alpha=float(rng.uniform(-0.4, 0.4)),
                c0=float(rng.uniform(-2.0, 2.0)),
                cavity_cos=tuple(float(v) for v in rng.uniform(-0.8, 0.8, size=4)),
                cavity_sin=tuple(float(v) for v in rng.uniform(-0.8, 0.8, size=4)),
                sigma_scale=tuple(float(v) for v in rng.uniform(0.6, 1.8, size=5)),
                depth_scale=float(rng.uniform(0.7, 1.3)),
                pitch_range_scale=float(rng.uniform(0.75, 1.35)),
                pitch_mean_st=float(rng.uniform(-5.0, 5.0)),
                slope_st=float(rng.uniform(-2.0, 2.0)),
                bow_st=float(rng.uniform(-1.5, 1.5)),
                ending_st=float(rng.uniform(-1.5, 1.5)),
                level_shift_db=float(rng.uniform(-3.0, 3.0)),
                ending_feather_db=float(rng.uniform(-3.0, 1.5)),
                log_speed=float(rng.uniform(-0.25, 0.25)),
                vowel_tilt=float(rng.uniform(-0.2, 0.2)),
                pause_scale=float(rng.uniform(-0.25, 0.25)),
                final_lengthening=float(rng.uniform(-0.15, 0.25)),
                coarticulation_logit=float(rng.uniform(-0.6, 0.6)),
                release_gain_db=float(rng.uniform(-2.0, 1.0)),
                ending_breath_logit=float(rng.uniform(-0.5, 0.6)),
                name=name,
            )

        base_state = FrameOp.pink().then(FrameOp.tract(dict(f1=780, f2=1220, f3=2550))).then(FrameOp.condense(s=0.9, st=2.1)).apply(VACUUM)
        neutral = VesselOp.neutral()

        for _ in range(10):
            a, b, c = rand_vessel("A"), rand_vessel("B"), rand_vessel("C")
            # Associativity & inverse through frame_op_at homomorphism
            for tau in (0.15, 0.5, 0.88):
                for role in ("nucleus", "obstruent"):
                    lhs = a.then(b).then(c).frame_op_at(tau, role).apply(base_state)
                    rhs = a.then(b.then(c)).frame_op_at(tau, role).apply(base_state)
                    seq = c.frame_op_at(tau, role).apply(b.frame_op_at(tau, role).apply(a.frame_op_at(tau, role).apply(base_state)))
                    np.testing.assert_allclose(lhs.evaluate_env129(), rhs.evaluate_env129(), atol=1e-11)
                    np.testing.assert_allclose(lhs.evaluate_env129(), seq.evaluate_env129(), atol=1e-11)
                    self.assertAlmostEqual(lhs.st, seq.st, places=11)
                    self.assertAlmostEqual(lhs.level_db, seq.level_db, places=11)
                    np.testing.assert_allclose(lhs.sigma, seq.sigma, atol=1e-11)

                    inv_s = a.then(a.inverse()).frame_op_at(tau, role).apply(base_state)
                    np.testing.assert_allclose(inv_s.evaluate_env129(), base_state.evaluate_env129(), atol=1e-11)
                    self.assertAlmostEqual(inv_s.st, base_state.st, places=11)
                    np.testing.assert_allclose(inv_s.sigma, base_state.sigma, atol=1e-11)

            # 1-parameter Lie subgroup: v.scale(s).then(v.scale(t)) == v.scale(s + t)
            s_exp, t_exp = -0.35, 0.82
            lhs_g = a.scale(s_exp).then(a.scale(t_exp)).frame_op_at(0.84, "nucleus").apply(base_state)
            rhs_g = a.scale(s_exp + t_exp).frame_op_at(0.84, "nucleus").apply(base_state)
            np.testing.assert_allclose(lhs_g.evaluate_env129(), rhs_g.evaluate_env129(), atol=1e-11)
            self.assertAlmostEqual(lhs_g.st, rhs_g.st, places=11)
            np.testing.assert_allclose(lhs_g.sigma, rhs_g.sigma, atol=1e-11)

            # Privacy audit roundtrip
            doc = a.to_json_dict()
            audit = audit_vessel_privacy(doc)
            self.assertTrue(audit["ok"], f"Unexpected privacy failure: {audit}")
            self.assertLessEqual(audit["dof_count"], 32)
            self.assertLessEqual(audit["byte_length"], 2048)
            rebuilt = VesselOp.from_json_dict(doc)
            self.assertAlmostEqual(rebuilt.lambda_, a.lambda_, places=4)

        # Reject tampered biometric payload
        bad_doc = neutral.to_json_dict()
        bad_doc["S"]["env129"] = [0.0] * 129
        self.assertFalse(audit_vessel_privacy(bad_doc)["ok"])
        with self.assertRaises(ValueError):
            VesselOp.from_json_dict(bad_doc)


if __name__ == "__main__":
    unittest.main()

