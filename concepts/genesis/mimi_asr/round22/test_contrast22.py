"""Falsification tests for R22's observation and its complement. No corpus required."""
from __future__ import annotations

import unittest
from itertools import combinations
from unittest.mock import patch

import numpy as np

import dsp22 as dsp
from contrast22 import Contrast, first_warp_exit, log_cross_ratios, observation, split_change
from model22 import decode_mimi22, train_mimi22_small
from test_round22 import _synth_utterance


def analysis(x):
    raw = dsp.extract_raw_frames(x)
    field = dsp.analyze_continuous_speech_field(*(
        raw[key] for key in ("mel", "mel_comb", "log_rms", "harm", "zcr", "burst")
    ))
    return raw, field


def observe(x, lam, w):
    return dsp.assemble_frame_channels_44(
        dsp.warp_mel_spectrum(x, lam), *([np.zeros(len(x))] * 5), p_sp=w,
    )


def exact_ranks():
    # q is the image of exp(i*pi/48) at a root of Phi_96 in F_97.
    p, q = 97, 5
    assert (pow(q, 32, p) - pow(q, 16, p) + 1) % p == 0
    def cos2(n):
        return (pow(q, n, p) + pow(q, -n, p)) % p

    d = np.array([[cos2(k * (2*j+1)) for k in range(1, 17)]
                  for j in range(24)], dtype=np.int64)

    def dyadic(v):
        a, b = float(v).as_integer_ratio()
        return (a * pow(b, -1, p)) % p

    def rank(a):
        a = a.copy() % p
        r = 0
        for k in range(a.shape[1]):
            idx = np.flatnonzero(a[r:, k])
            if not len(idx):
                continue
            a[[r, r+idx[0]]] = a[[r+idx[0], r]]
            a[r] = a[r] * pow(int(a[r, k]), -1, p) % p
            a[r+1:] = (a[r+1:] - a[r+1:, k, None] * a[r]) % p
            r += 1
        return r

    views = []
    for lam in dsp.LAMBDA_GRID:
        w = dsp.warp_mel_spectrum(np.eye(24), lam)
        exact = np.vectorize(dyadic, otypes=[np.int64])(w)
        for j, col in enumerate(w.T):
            # Use f from the actual upper tap and the exact real 1-f.
            idx = np.flatnonzero(col)
            if len(idx) == 2:
                exact[idx[0], j] = (1 - exact[idx[1], j]) % p
        assert np.all(exact.sum(axis=0) % p == 1)
        a = exact @ d % p
        views.append(a)
    pairs = {(i, j): rank(np.hstack([views[i], views[j]]))
             for i, j in combinations(range(len(views)), 2)}
    return [rank(a) for a in views], pairs, rank(np.hstack(views))


class TestContrast(unittest.TestCase):
    def test_exact_ideal_dct_ranks(self):
        singles, pairs, joint = exact_ranks()
        self.assertEqual((singles, joint), ([16] * 27, 23))
        views = [observation(lam) for lam in dsp.LAMBDA_GRID]
        self.assertEqual(len(pairs), 351)
        conditioning = {}
        for (i, j), lower in pairs.items():
            a = np.column_stack((views[i], views[j]))
            # No common DC. Some low warps also miss the last band entirely.
            upper = int(np.any(a != 0, axis=1).sum()) - 1
            self.assertEqual(lower, upper)
            self.assertEqual(lower, np.linalg.matrix_rank(a))
            self.assertEqual(lower, 22 if j < 6 else 23)
            if lower == 23:
                s = np.linalg.svd(a, compute_uv=False)
                conditioning[i, j] = s[0] / s[22]
        self.assertEqual(len(conditioning), 336)
        self.assertEqual(min(conditioning, key=conditioning.get), (2, 25))
        self.assertIn((10, 25), conditioning)

    def test_grid_and_nearest_change(self):
        rng = np.random.default_rng(237)
        x, edit = rng.normal(size=(2, 71, 24))
        w = rng.uniform(size=len(x))
        frames = []
        for lam in dsp.LAMBDA_GRID:
            a = observation(lam)
            self.assertEqual(np.linalg.matrix_rank(a), 16)
            frames.append(a)
            hidden, seen = split_change(edit, w, lam)
            np.testing.assert_allclose(hidden + seen, edit, atol=1e-14)
            self.assertAlmostEqual(np.sum(w[:, None] * hidden * seen), 0., places=10)
            np.testing.assert_allclose(split_change(hidden, w, lam)[1], 0, atol=1e-13)
            expected = observe(x, lam, w)
            np.testing.assert_allclose(observe(x + hidden, lam, w), expected, atol=1e-12)
            self.assertGreater(np.max(abs(observe(x + seen, lam, w) - expected)), 0.1)
            c = Contrast.capture(x, expected, w, lam)
            self.assertEqual(c.mean.size + c.hidden.size, 8 * len(x) + 16)
            self.assertEqual(sum(map(len, c.ambiguity)), 0)
            np.testing.assert_allclose(c.recover(expected, w), x, atol=1e-10, rtol=0)
            np.testing.assert_allclose(c.invisible(w), split_change(x, w, lam)[0], atol=1e-12)
        joint = np.hstack(frames)
        self.assertEqual(np.linalg.matrix_rank(joint), 23)
        np.testing.assert_allclose(np.ones(24) @ joint, 0, atol=1e-13)

    def test_cross_ratios_are_the_two_view_invariant(self):
        rng = np.random.default_rng(2322)
        x = rng.normal(size=(53, 24))
        gains = rng.normal(size=(53, 1))
        eq = rng.normal(size=(1, 24))
        ratios = log_cross_ratios(x)
        np.testing.assert_allclose(log_cross_ratios(x + gains + eq), ratios, atol=1e-13)
        integrated = np.pad(ratios.cumsum(0).cumsum(1), ((1, 0), (1, 0)))
        np.testing.assert_allclose(integrated + x[:1] + x[:, :1] - x[0, 0], x, atol=1e-13)
        # Solve using only the two linear observations before clipping.
        w = rng.dirichlet(np.ones(len(x)))
        a = np.hstack([observation(1.), observation(1.30)])
        z = (x - w @ x) @ a
        recovered = z @ np.linalg.pinv(a)
        np.testing.assert_allclose(log_cross_ratios(recovered), ratios, atol=1e-11)
        # A real single-view loss: time-dependent detail along DCT k=17.
        detail = gains * np.cos(17 * np.pi * (np.arange(24) + .5) / 24)
        self.assertLess(np.max(np.abs(detail @ observation(1.))), 1e-12)
        self.assertGreater(np.max(np.abs(detail @ observation(1.30))), .1)
        self.assertGreater(np.max(np.abs(log_cross_ratios(detail))), .1)

    def test_clipping_counterexample(self):
        # CMVN of a rescaled alternating signal is identical. Every motion
        # sample in this channel saturates, so it cannot recover that scale.
        x = ((-1.0) ** np.arange(32))[:, None] * 100.0 * dsp.DCT_MAT[:1]
        w = np.ones(len(x))
        a, b = observe(x, 1., w), observe(2 * x, 1., w)
        self.assertTrue(np.all(np.abs(a[:, 16]) == 5))
        np.testing.assert_allclose(a, b, atol=1e-11, rtol=0)
        c = Contrast.capture(x, a, w, 1.)
        self.assertEqual(c.ambiguity[0].size, 1)
        np.testing.assert_allclose(c.recover(a, w), x, atol=1e-10, rtol=0)
        self.assertGreater(np.max(abs(split_change(x, w, 1.)[1])), 10.)

    def test_short_sparse_and_double_clipping(self):
        rng = np.random.default_rng(2201)
        for n in (1, 2, 4, 17, 59, 251):
            x = rng.normal(0, 0.1, size=(n, 24))
            x[max(n - 2, 0)] *= 350
            for w in (np.zeros(n), np.linspace(1., 0., n), np.ones(n)):
                a = observe(x, 1.32, w)
                c = Contrast.capture(x, a, w, 1.32)
                np.testing.assert_allclose(c.recover(a, w), x, atol=1e-9, rtol=0)
        self.assertTrue(np.any(np.abs(a[:, :16]) == 5))
        self.assertTrue(np.any(np.abs(a[:, 16:32]) == 5))

    def test_profile_reselection(self):
        raw, field = analysis(_synth_utterance()[0])
        x = field["mel_clean"]
        v, w = field["v_core"], field["p_sp"]
        tmpl = dsp.fit_canonical_vowel_template_iter2([
            (raw["mel"], raw["log_rms"], raw["harm"], raw["harm"] >= 0.40)
        ])
        mu, sd = tmpl["canon_mu"], tmpl["canon_std"]

        def actual(y, profile=False):
            out, params = dsp.apply_continuous_vessel_inv(y, v, w, mu, sd, profile_static=profile)
            return params["lambda"], dsp.assemble_frame_channels_44(
                out, *(raw[k] for k in ("log_rms", "harm", "zcr", "flux", "burst")), p_sp=w,
            )

        lam, baseline = actual(x)
        profile_lam, profile_baseline = actual(x, True)
        self.assertIsNone(first_warp_exit(x, v, mu, sd, np.ones(24)))
        self.assertIsNone(first_warp_exit(x, v * 0, mu, sd, 4 * dsp.DCT_MAT[2]))
        for shift in (4 * dsp.DCT_MAT[2], 10 * dsp._TILT_BASIS, 12 * dsp.DCT_MAT[5]):
            moved_lam, moved = actual(x + shift, True)
            self.assertEqual(moved_lam, profile_lam)
            np.testing.assert_allclose(moved, profile_baseline, atol=1e-11, rtol=0)
            edge = first_warp_exit(x, v, mu, sd, shift)
            self.assertTrue(0.0 < edge < 1.0)
            for t in (0.25 * edge, edge - 1e-6):
                winner, feats = actual(x + t * shift)
                self.assertEqual(winner, lam)
                np.testing.assert_allclose(feats, baseline, atol=1e-11, rtol=0)
            winner, feats = actual(x + (edge + 1e-6) * shift)
            self.assertNotEqual(winner, lam)
            self.assertGreater(np.max(abs(feats - baseline)), 1e-3)

        # Same winner at both endpoints, a different one in between.
        d = 20 * dsp.DCT_MAT[2]
        start = actual(x - d)[0]
        self.assertEqual(start, actual(x + d)[0])
        self.assertNotEqual(start, lam)
        first = first_warp_exit(x - d, v, mu, sd, 2 * d)
        self.assertTrue(0. < first < .5)
        self.assertEqual(actual(x + (2 * (first - 1e-6) - 1) * d)[0], start)
        self.assertNotEqual(actual(x + (2 * (first + 1e-6) - 1) * d)[0], start)

    def test_repeated_expression_controls(self):
        from contrast_eval22 import choice_summary, repeated_contrast

        # Orthogonal directions identify a wrong sentence, take, or actor.
        ref = np.eye(8).reshape(2, 2, 2, 8)
        key = np.array([[[-1, 1], [1, -1]], [[1, -1], [1, 1]]])
        queries = ref[:, ::-1, ::-1] * key[..., None]
        out = choice_summary(ref, queries, key)
        self.assertEqual((out["right"], out["other_right"]), (8, 0))
        # Two possible assignments of all actors give 8 and 0 correct.
        self.assertEqual(out["random_matching_mean"], 4.)
        self.assertEqual(out["random_matching_variance"], 16.)
        self.assertEqual(choice_summary(ref, queries, -key)["wrong"], 8)
        self.assertEqual(choice_summary(ref, -queries, -key), out)
        self.assertEqual(choice_summary(ref, 0 * queries, key)["unresolved"], 8)
        # Repetition noise need not be positive and must not be clamped.
        effect = np.array([[[[1.], [3.]], [[3.], [1.]]]])
        r = repeated_contrast(effect)
        self.assertEqual((r["shared_sum"], r["interaction_sum"]), (4., -1.))

    def test_real_decoder_free_and_forced(self):
        training = [_synth_utterance(a, f) for a, f in ((1., 180), (1.03, 195), (.97, 170), (1.01, 185))]
        model = train_mimi22_small(training, epochs=6)
        x = _synth_utterance()[0]
        _, field = analysis(x)
        for target in (None, list("aiueo")):
            before = decode_mimi22(model, x, align_phones=target)
            result = decode_mimi22(model, x, align_phones=target, keep_contrast=True)
            fe = result.pop("frontend")
            self.assertEqual(before, result)
            self.assertEqual(result["guard"], "ok")
            self.assertEqual(result["phones"], list("aiueo"))
            plain = dsp.extract_r22_frontend(x, model.canon_mu, model.canon_std)
            np.testing.assert_array_equal(fe["feats_44"], plain["feats_44"])
            np.testing.assert_allclose(fe["contrast"].recover(fe["feats_44"], fe["p_sp"]),
                                       field["mel_clean"], atol=1e-9, rtol=0)
        # A fixed stationary change can alter a real path through the grid
        # alone. Freeze only the field output to make that effect identifiable.
        probe = _synth_utterance(f0=160.)[0]
        _, frozen = analysis(probe)
        shift = 4 * dsp.DCT_MAT[3]
        x0 = frozen["mel_clean"]
        edge = first_warp_exit(x0, frozen["v_core"], model.canon_mu, model.canon_std, shift)
        paths = []
        for step in (edge - 1e-6, edge + 1e-6):
            moved = dict(frozen, mel_clean=x0 + step * shift)
            with patch.object(dsp, "analyze_continuous_speech_field", return_value=moved):
                paths.append(decode_mimi22(model, probe))
        self.assertNotEqual(paths[0]["vessel"]["lambda"], paths[1]["vessel"]["lambda"])
        self.assertNotEqual(paths[0]["phones"], paths[1]["phones"])
        quiet = decode_mimi22(model, x * 0, keep_contrast=True)
        self.assertEqual(quiet["guard"], "reject_nonspeech")
        self.assertNotIn("frontend", quiet)


if __name__ == "__main__":
    unittest.main()
