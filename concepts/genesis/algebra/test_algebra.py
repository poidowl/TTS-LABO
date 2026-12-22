"""Synthetic invariants. No recording, ASR runtime, server or network needed."""

import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np
from algebra import ENV, LEVEL, Affine, Prosody, Span, Utterance, reading
from align import align, reconcile
from articulation import apply_stop, stop_peak
from audit import digest, fingerprint, verify
from compose import compile_reading, control, plan
from evaluate import comparison, evaluate
from findings import clock_checks, landmarks
from io_local import HERE, fresh, load_wav, private, put_wav, save
from labels import Annotator, anchors, correspond
from learn import fit, phrases
from listening import bands, layout
from measure import observe
from order import order_summary, swap
from page import build, inline_source
from synth import akina, fs01, play
from voicing import fit_variants


def example():
    """Repeated toy consonants and five vowels, varying length and direction."""
    ev = []
    i = 4
    for g in range(6):
        for s in ("a", "k", "i", "u", "e", "o", "s", "U", "k", "n", "a"):
            length = 8 + g % 3 + (5 if s == "a" else 0)
            ev.append(
                dict(lo=i, hi=i + length, symbol=s, group=g, mate=1, trust=0.8, adjusted=False)
            )
            i += length
        i += 18 if g % 2 else 79
    pitch = np.full(i, np.nan)
    level = np.full(i, -90.0)
    dm = np.tile([400.0, 1800.0, 3000.0, 0.1, 0.1, 0.2], (i, 1))
    ap = np.ones((i, 129))
    spec = np.zeros((i, 129))
    for e in ev:
        s, g = e["symbol"], e["group"]
        a, b = e["lo"], e["hi"]
        j = np.arange(a, b)
        spec[j] = ("aiueo".find(s) + 1) * np.sin(np.linspace(0.0, 7.0, 129))
        if s in "aiueo":
            pitch[j] = 3.0 + (-1) ** g * 0.03 * (j % 80) + g
            ap[j] = np.linspace(0.0, 1.0, 129)
            level[j] = -35.0 + g + 0.25 * pitch[j]
        elif s == "k":
            level[b - 3 : b] = -42.0
        else:
            level[j] = -44.0
    f = np.nan_to_num(220 * 2 ** (pitch / 12.0))
    return dict(
        events=ev,
        db=level,
        pitch=pitch,
        raw=f,
        dio=f,
        ap=ap,
        spec=spec,
        dm=dm,
        active=level > -80,
        corr=(f > 0).astype(float),
    )


class Operations(unittest.TestCase):
    def test_shift_on_append(self):
        a = Utterance((Span("k", 2), Span("a", 5)))
        b = Utterance((Span("_", 3),))
        c = Utterance((Span("a", 6),))
        self.assertEqual(a.then(b).then(c), a.then(b.then(c)))
        self.assertEqual(a.then(Utterance()), Utterance().then(a))
        self.assertEqual(a.then(b).then(c).timeline()[-1], dict(symbol="a", lo=10, hi=16))
        for row in [("r", 0), ("s", True), ("xx", 2), ("n", 1.5)]:
            with self.assertRaises(ValueError):
                Span(*row)

    def test_affine(self):
        rng = np.random.default_rng(49)
        for _ in range(10):
            a, b, c = [Affine.toward(rng.normal(size=24), rng.random()) for _ in range(3)]
            x = rng.normal(size=24)
            np.testing.assert_allclose(a.then(b).then(c)(x), c(b(a(x))))
            np.testing.assert_allclose(a.then(b.then(c))(x), c(b(a(x))))
            np.testing.assert_allclose(a.then(Affine())(x), a(x))
            self.assertFalse(np.allclose(a.then(b)(x), b.then(a)(x)))
            np.testing.assert_allclose(a.then(Affine.toward(x, 0))(x), x)
        with self.assertRaises(ValueError):
            Affine.toward(7, 1.01)

    def test_prosody_not_in_general_commutative(self):
        t = Prosody.shift(2, -3)
        s = Prosody.scale(0.5, 0.75, (4.0, 0.0))
        self.assertEqual(t.then(s)(4, 0), (5, -2.25))
        self.assertEqual(s.then(t)(4, 0), (6, -3))
        self.assertEqual(s.then(t).then(Prosody())(6, -8), t(*s(6, -8)))
        self.assertEqual(t.then(Prosody.shift(-2, 3))(2, 5), (2, 5))

    def test_strict_text(self):
        r = reading("キャッチ、ネー'？")
        self.assertEqual([v["symbol"] for v in r[0][0]], ["ky", "a", "cl", "ch", "i"])
        self.assertTrue(r[1][0][-1]["acc"])
        self.assertEqual(r[1][0][-1]["long"], 1)
        self.assertEqual(r[1][1], "?")
        for s in ("未対応", "つっ", "っす", "はい！あ2", "", "ー", "っ、", "a", "a" * 367):
            with self.assertRaises(ValueError):
                reading(s)


class Observation(unittest.TestCase):
    def test_repeated_labels_anchored_once(self):
        z = np.log([[0.9, 0.1], [0.1, 0.9], [0.2, 0.8], [0.8, 0.2], [0.2, 0.8]])
        pts = anchors(z, {0: "PAD", 1: "e"})
        self.assertEqual([p["frame"] for p in pts], [3, 9])
        self.assertEqual(correspond(pts, [dict(symbol="e", frame=6)]), {0: 0})
        fake = SimpleNamespace(logits=lambda x, *a: z, names={0: "PAD", 1: "e"})
        labels, *_ = Annotator.estimate(fake, np.zeros(9 * 160))
        self.assertEqual(len(labels["hits"]), 1)
        self.assertEqual(labels["padded"][0][0]["frame"], 9)

    def test_joint_boundaries(self):
        q = dict(
            hits=[
                dict(symbol=s, frame=i, weight=0.9)
                for i, s in [(0, "k"), (2, "a"), (5, "i"), (52, "e"), (59, "o")]
            ]
        )
        raw = align(np.zeros(60 * 160), q)
        x = reconcile(raw, np.zeros(60))
        self.assertEqual(len(x), 5)
        self.assertEqual([a["group"] for a in x], [0, 0, 0, 1, 1])
        self.assertTrue(
            all(e["first"] == r["lo"] and e["last"] == r["hi"] for e, r in zip(x, raw, strict=True))
        )
        self.assertTrue(all(a["hi"] <= b["lo"] for a, b in zip(x[:-1], x[1:], strict=True)))
        self.assertTrue(0 <= x[0]["lo"] < x[0]["hi"] <= 60)
        self.assertEqual(x[-1]["hi"], 60)

    def test_octave_disagreement_stays_unknown(self):
        f = np.array([300.0, 300.0, 0.0, 300.0, 300.0, 300.0])
        raw = [150.0, 300.0, 200.0, 300.0, 290.0, 0.0]
        x = np.full((6, 480), 0.05)
        x[4] = 1.0e-5
        score = dict(
            rows=[dict(f1=500, f2=1600, f3=3000, nasal=0, constr=0, place=0, driveDb=-25)] * 6,
            pitch=[
                dict(rawHz=v, foldedHz=300.0, selectedCorr=0.3 if i == 3 else 0.9)
                for i, v in enumerate(raw)
            ],
        )
        d = observe(x.ravel(), [], score, f, np.ones((6, 129)), np.zeros((6, 129)))
        self.assertEqual(np.flatnonzero(np.isfinite(d["pitch"])).tolist(), [1])
        self.assertEqual(clock_checks(d)["octave_at"], [0])
        self.assertEqual(d["raw"][0], 150.0)

    def test_adverse_examples_invalidate_variant(self):
        d = example()
        ev = sum(phrases(d["events"]), [])
        self.assertTrue(fit_variants(ev, d)["s|u|k"]["enabled"])
        e = next(e for e in ev if e["symbol"] == "U")
        d["pitch"][e["lo"]] = 1.0
        self.assertFalse(fit_variants(ev, d)["s|u|k"]["enabled"])
        self.assertEqual(landmarks(d)["all"]["all|end"]["n"], 6)


class Study(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d = example()
        cls.model = fit(cls.d)

    def test_transposition_and_context(self):
        q = order_summary(self.model)
        self.assertEqual(len(q), 10)
        self.assertLess(max(x["composition_error"] for x in q), 1e-10)
        self.assertTrue(all(not any(x["without"]["suffix_db"]) for x in q))
        self.assertFalse(any(swap(self.model, "i", "i")["neighbors"]["suffix_db"]))
        with self.assertRaises(ValueError):
            swap(self.model, "k", "a")
        self.assertNotIn("events", self.model["A"])

    def test_independent_switches_and_explicit_proxies(self):
        m = self.model
        e, l = compile_reading("すき、かな？", m, variants=True)
        self.assertIn("U", [x["symbol"] for x in e])
        self.assertIn("n", [x["requested"] for x in e if "requested" in x])
        self.assertEqual(
            next(q for q in plan(reading("すーき"), m, variants=True) if q["symbol"] == "u")[
                "long"
            ],
            1,
        )
        self.assertEqual(
            next(q for q in plan(reading("ふ"), m) if q.get("requested") == "h")["symbol"], "s"
        )
        self.assertTrue(all((t["hi"] - t["lo"]) > 0 for t in e))
        s = e[1]
        self.assertEqual(s["prev"], "#")
        self.assertEqual(e[2]["spelling"], "u")
        self.assertEqual(e[2]["symbol"], "U")
        self.assertTrue(l["rest"][0] and l["rest"][-1])
        _, p = compile_reading("すき、かな？", m, variants=True, offset=1)
        active = ~p["rest"]
        np.testing.assert_allclose(p["pitch"][active] / l["pitch"][active], 2.0 ** (1 / 12))
        np.testing.assert_allclose(p["rows"], l["rows"])
        z = control(m, e, "")
        self.assertTrue(all(not q.get("release") for q in e))
        self.assertTrue(not np.any(abs(np.diff(z["pitch"][active]))))
        with self.assertRaises(ValueError):
            compile_reading("い", m, options="Z")
        with self.assertRaises(ValueError):
            compile_reading("すき", m, options="U", variants=True)
        with self.assertRaises(ValueError):
            compile_reading("い", m, options="A", link=True)

    def test_stop_time_does_not_stretch(self):
        s = self.model["A"]["stops"]
        t = next(e for e in self.d["events"] if e["symbol"] == "k")
        self.assertEqual(stop_peak(t, self.d)["from_end"], 3)
        for n in [7, 15, 40]:
            ctrl = np.zeros((n, 141))
            ctrl[:, LEVEL] = -60.0
            result = apply_stop(ctrl, dict(symbol="k", post="i"), s)
            self.assertEqual(result["offset"], n - 3)
            self.assertEqual(1 + np.argmax(np.diff(ctrl[:, LEVEL])), n - 3)

    def test_no_duration_leak(self):
        r = phrases(self.d["events"])
        z = [[dict(q, lo=q["lo"] * 2, hi=q["hi"] * 2) for q in g] for g in r]
        self.assertEqual(layout(r, self.model, "UAP")[0], layout(z, self.model, "UAP")[0])
        self.assertNotEqual(layout(r, self.model)[0], layout(z, self.model)[0])
        y = evaluate(self.model, self.d)
        self.assertEqual(y["proposed"]["duration_ms"]["n"], 66)
        self.assertEqual(y["support"]["missing"], 0)
        self.assertEqual(y["variants"]["hit"], 6)

    def test_report_includes_losses(self):
        x = [dict(group=i // 2, x=1.0, y=q) for i, q in enumerate([0.0, 2.0, 1.0, None])]
        a = comparison(x, "x", "y")
        self.assertEqual((a["n"], a["wins"], a["losses"], a["ties"], a["runs"]), (3, 1, 1, 1, 2))
        self.assertEqual(a["worst_tenth"], 1.0)
        self.assertIsNone(comparison(x, "z", "y"))

    def test_both_renderers_and_lookahead(self):
        m = self.model
        e, c = compile_reading("きく、かきくけこ", m)
        b = fs01(c)
        self.assertEqual(b[:4], b"FS01")
        self.assertEqual(len(b), 16 + e[-1]["hi"] * 132)
        a = play(b)
        self.assertEqual(len(a), e[-1]["hi"] * 480)
        self.assertTrue(np.array_equal(a, play(b)))
        self.assertFalse(np.array_equal(a, play(b, seed=1)))
        self.assertTrue(np.all(np.isfinite(bands(a))))
        t = 15
        c["rows"][t + 2 :, ENV] -= 5
        c["rows"][t + 2 :, LEVEL] -= 9.0
        c["pitch"][t + 2 :] *= 1.07
        a2 = play(fs01(c))
        np.testing.assert_array_equal(a[: 480 * (t + 1)], a2[: 480 * (t + 1)])
        self.assertFalse(np.array_equal(a, a2))
        score, audit = akina(c)
        self.assertTrue(score.startswith("AKINA NEON 1\n"))
        self.assertEqual(len(play(score, "render")), len(a))
        self.assertIn("clamped", audit)
        c["pitch"][10] = 57.0
        with self.assertRaises(ValueError):
            fs01(c)

    def test_browser_compiler_matches_python(self):
        cases = [
            ("かきくけこ、すき？", {}),
            ("すきなこ", dict(variants=True, contrast=0.85)),
            ("かあい'、きーく", dict(options="AP", speed=1.3, offset=-1.2)),
            ("すき", dict(options="")),
        ]
        script = """import {synthesize} from './desk-engine.mjs';
        import {readFileSync} from 'node:fs';
        const [model,cases]=JSON.parse(readFileSync(0,'utf8'));
        console.log(JSON.stringify(cases.map(([t,k])=>{const x=synthesize(t,model,k);
        return [Buffer.from(x.code).toString('base64'),x.dm.score]})));"""
        import base64

        out = subprocess.run(
            ["node", "--input-type=module", "-e", script],
            input=json.dumps([self.model, cases]),
            cwd=HERE,
            text=True,
            stdout=subprocess.PIPE,
            check=True,
        )
        for (text, k), [code, dm] in zip(cases, json.loads(out.stdout), strict=True):
            _, c = compile_reading(text, self.model, **k)
            self.assertEqual(fs01(c), base64.b64decode(code))
            self.assertEqual(akina(c)[0], dm)

    def test_akina_genesis_entrypoint(self):
        with tempfile.TemporaryDirectory() as td:
            p = Path(td)
            save(p / "voice.laws.json", self.model)
            cmd = [
                "node",
                str(HERE.parents[1] / "akina" / "akina.mjs"),
                "genesis",
                str(p / "voice.laws.json"),
                "すきなこ",
                str(p / "out"),
                "--variants",
                "--offset",
                "1.5",
            ]
            result = json.loads(subprocess.check_output(cmd, cwd=td))
            _, c = compile_reading("すきなこ", self.model, variants=True, offset=1.5)
            self.assertEqual(result["hops"], len(c["pitch"]))
            self.assertEqual((p / "out" / "voice.koe").read_bytes(), fs01(c))
            self.assertEqual((p / "out" / "body.akina").read_text(), akina(c)[0])
            self.assertFalse((p / "out" / "voice.laws.json").exists())
            self.assertEqual((p / "out" / "trace.json").stat().st_mode & 0o077, 0)
            with self.assertRaises(subprocess.CalledProcessError):
                subprocess.run(cmd, cwd=td, check=True, stderr=subprocess.DEVNULL)

    def test_standalone(self):
        with tempfile.TemporaryDirectory() as td:
            p = Path(td)
            save(p / "voice.laws.json", self.model)
            args = SimpleNamespace(
                laws=p / "voice.laws.json",
                reading=["かきくけこ"],
                group=None,
                reference=None,
                phrase=None,
                report=None,
            )
            out = build(args, p)
            self.assertFalse(out["includes_recording"])
            page = (p / "index.html").read_text()
            self.assertIn("connect-src 'none'", page)
            self.assertNotIn("/* BUNDLE */", page)
            self.assertNotIn("/* MEASUREMENTS */", page)
            self.assertNotIn("module.exports", inline_source())
            subprocess.run(
                ["node", "--input-type=module", "--check"],
                input=inline_source(),
                text=True,
                check=True,
            )


class Privacy(unittest.TestCase):
    def test_files(self):
        with tempfile.TemporaryDirectory() as td:
            p = Path(td)
            d = fresh(p / "private")
            with self.assertRaises(FileExistsError):
                fresh(d)
            self.assertEqual(d.stat().st_mode & 0o777, 0o700)
            x = np.linspace(-0.2, 0.2, 4800)
            put_wav(d / "x.wav", x)
            np.testing.assert_allclose(load_wav(d / "x.wav"), x, atol=1.0 / 65536)
            with self.assertRaises(FileExistsError):
                put_wav(d / "x.wav", x)
            (p / ".git").write_text("gitdir: test")
            with self.assertRaises(ValueError):
                private(p / "x")
            with self.assertRaises(ValueError):
                private(p / "private")

    def test_changed_laws_rejected_before_measurement(self):
        with tempfile.TemporaryDirectory() as td:
            p = Path(td)
            save(p / "plan.json", {"code": fingerprint()})
            save(p / "voice.laws.json", {})
            save(
                p / "locked.json",
                {"plan": digest(p / "plan.json"), "model": digest(p / "voice.laws.json")},
            )
            (p / "voice.laws.json").write_text('{"edit":true}')
            with patch("audit.archive") as call:
                with self.assertRaisesRegex(ValueError, "modified"):
                    verify(SimpleNamespace(), p)
                call.assert_not_called()
            self.assertFalse((p / "holdout").exists())


class Exchange(unittest.TestCase):
    def setUp(self):
        self.obs = example()
        self.model = fit(self.obs)
        self.runs = phrases(self.obs["events"])

    def test_exchange_only_moves_the_chosen_lanes(self):
        from replay.exchange import exchange, variants

        a, b = [(self.obs, r, {}) for r in self.runs[:2]]
        base, score = exchange(a, b, self.model)
        cases = dict(variants(base, score))
        self.assertEqual(len(cases), 12)
        for item in cases.values():
            np.testing.assert_array_equal(item["rows"][:, :LEVEL], base["rows"][:, :LEVEL])
            np.testing.assert_array_equal(item["rest"], base["rest"])
            self.assertTrue(np.isfinite(item["pitch"]).all())
        for label in ("a", "b"):
            np.testing.assert_array_equal(cases[label + "-pitch"]["rows"], base["rows"])
            np.testing.assert_array_equal(cases[label + "-gain"]["pitch"], base["pitch"])
            np.testing.assert_array_equal(cases["a-" + label]["rows"], cases["b-" + label]["rows"])
            np.testing.assert_array_equal(
                cases[label + "-a"]["pitch"], cases[label + "-b"]["pitch"]
            )
            self.assertGreater(np.ptp(cases[label + "-pitch"]["pitch"][~base["rest"]]), 0.0)
            self.assertEqual(np.ptp(cases[label + "-flat"]["pitch"][~base["rest"]]), 0.0)
        self.assertFalse(np.array_equal(cases["a-a"]["pitch"], cases["b-b"]["pitch"]))
        self.assertFalse(np.array_equal(cases["a-a"]["rows"], cases["b-b"]["rows"]))

    def test_unknown_pitches_are_never_observations(self):
        from replay.exchange import exchange

        a, b = self.runs[:2]
        self.obs["pitch"][b[-1]["lo"] : b[-1]["hi"]] = np.nan
        _, score = exchange((self.obs, a, {}), (self.obs, b, {}), self.model)
        self.assertFalse(score["common"][-1])
        self.assertTrue(score["a"]["phones"][-1]["values"])
        self.assertFalse(score["b"]["phones"][-1]["values"])
        for k in ("a", "b"):
            self.assertLess(score[k]["positions"][-1], score["events"][-1]["lo"])
        self.obs["pitch"][:] = np.nan
        with self.assertRaisesRegex(ValueError, "No corresponding"):
            exchange((self.obs, a, {}), (self.obs, b, {}), self.model)

    def test_mismatched_symbols_not_exchanged(self):
        from replay.exchange import exchange

        a, b = self.runs[:2]
        b[-1] = dict(b[-1], symbol="o")
        with self.assertRaisesRegex(ValueError, "same estimated symbols"):
            exchange((self.obs, a, {}), (self.obs, b, {}), self.model)


if __name__ == "__main__":
    unittest.main()
