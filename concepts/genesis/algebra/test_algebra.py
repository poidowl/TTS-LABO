"""Synthetic invariants. No recording, ASR runtime, server or network needed."""

import hashlib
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
from articulation import add_stop_context, apply_stop, stop_peak
from audit import digest, fingerprint, verify
from compose import compile_reading, control, plan
from evaluate import comparison, evaluate
from findings import clock_checks, landmarks
from io_local import HERE, fresh, load_wav, private, put_wav, read, save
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

    def test_add_missing_stop_only(self):
        from run import main

        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            base, extra, out = root / "base.json", root / "extra.json", root / "study"
            m = json.loads(json.dumps(self.model))
            original = m["A"]["stops"].pop("k|i")
            save(base, m)
            save(extra, self.model)
            inputs = [p.read_bytes() for p in (base, extra)]
            args = ["add-stop", str(base), str(extra), "k|i", str(out)]
            with patch("builtins.print"):
                main(args)
            target = out / "voice.laws.json"
            self.assertEqual(read(target), self.model)
            self.assertEqual(read(target)["A"]["stops"]["k|i"], original)
            self.assertEqual(read(out / "source.json"), dict(
                key="k|i", base=digest(base), extra=digest(extra), output=digest(target)
            ))
            self.assertFalse((out / "units.json").exists())
            with self.assertRaises(FileExistsError):
                main(args)
            self.assertEqual(inputs, [p.read_bytes() for p in (base, extra)])
            self.assertEqual(read(target), self.model)

    def test_stop_context_requires_matching_clock_and_evidence(self):
        base = json.loads(json.dumps(self.model))
        with self.assertRaises(ValueError):
            add_stop_context(base, self.model, "k|i")
        base["A"]["stops"].pop("k|i")
        before = json.dumps(base)
        for bad in ("k", "k|n", "k|u", "p|i", "k|i|a"):
            with self.subTest(key=bad), self.assertRaises(ValueError):
                add_stop_context(base, self.model, bad)
        with self.assertRaises(ValueError):
            add_stop_context(base, dict(self.model, hop_ms=20), "k|i")
        for change in (dict(n=1), dict(mass=0), dict(to=0), dict(law=[[0]]),
                       dict(law=[[float("nan")] * 141] * 7)):
            extra = json.loads(json.dumps(self.model))
            extra["A"]["stops"]["k|i"].update(change)
            with self.assertRaises(ValueError):
                add_stop_context(base, extra, "k|i")
        add_stop_context(base, self.model, "k|i")
        self.assertEqual(json.dumps(base), before)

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

    def test_akina_keeps_pre_move_bounds_and_trace(self):
        # Captured with the independent Python implementation at Genesis 3c90748.
        x = np.zeros((6, 141))
        normal = [420.125, 1735.1, 3060.2, 0.1, 0.75, 0.3]
        x[:, 134:] = [*normal, -30.2]
        x[0, 140] = -83.5
        x[1, 129] = 0.5
        x[2, 134:] = [250, 1735.1, 3890, -0.1, 1.25, 0.3, -83.25]
        x[3, 140] = -18
        x[4, 140] = -83.499
        lanes = dict(rows=x, pitch=[270, 112, 212, 421, 260, 0], rest=[False] * 5 + [True])
        score, report = akina(lanes)
        self.assertEqual(
            hashlib.sha256(score.encode()).hexdigest(),
            "14d0cd1ca886102b550e7e18f6e9104eb43acfc097a0fa71f4dbe7396fe3dd46",
        )
        self.assertEqual(report, dict(quiet=[0], unvoiced=[1], clamped=[
            dict(i=2, hz=215, db=-83, body=[260, 1735.1, 3800, 0, 1, 0.3]),
            dict(i=3, hz=420, db=-20, body=normal),
            dict(i=4, hz=260, db=-83, body=normal),
        ]))
        with self.assertRaises(ValueError):
            akina(dict(lanes, rest=[True]))
        x[1, 140] = np.nan
        with self.assertRaises(ValueError):
            akina(lanes)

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


class PhaseTransport(unittest.TestCase):
    @staticmethod
    def score():
        from algebra import AP, LANES

        state = np.zeros((12, LANES))
        state[:, LEVEL] = -26.0
        state[:, AP] = 0.15
        rest = np.zeros(12, bool)
        rest[8] = True
        return dict(rows=state, pitch=np.linspace(220, 300, 12), rest=rest)

    def test_one_turn_half_turn_and_rest(self):
        from replay.clock import clock_controls

        b = self.score()
        at = 4
        clips, changed, proofs = clock_controls(b, at, b["pitch"][at] + 1.6, True)
        self.assertEqual(changed, [5, 6, 7])
        self.assertLess(proofs["turn"]["max_error_bytes"], 1e-9)
        for key in ("turn", "half"):
            for q in proofs[key]["rows"]:
                step = 128 if key == "half" and q["row"] < 8 else 0
                self.assertEqual(q["delta_byte"], [(h * step) % 256 for h in q["harmonics"]])
        border = 16 + 132 * (at + 1)
        self.assertEqual(clips["observed"][border:], clips["turn"][border:])
        self.assertEqual(clips["observed"][border:], clips["restore"][border:])
        x = play(clips["observed"])
        for key in ("restore", "turn"):
            y = play(clips[key])
            np.testing.assert_array_equal(x[: at * 480 - 240], y[: at * 480 - 240])
            np.testing.assert_array_equal(x[at * 480 + 720 :], y[at * 480 + 720 :])
            self.assertFalse(np.array_equal(x, y))

    def test_first_active_row_has_only_one_edge(self):
        from replay.clock import clock_controls

        b = self.score()
        for i in (0, 9):
            tracks, changed, proof = clock_controls(b, i, b["pitch"][i] + 100, False)
            self.assertTrue(changed)
            self.assertEqual(proof["carry"]["edge_weight"], 0.5)
            self.assertEqual(proof["carry"]["turns"], 0.5)
            self.assertEqual(proof["carry"]["max_error_bytes"], 0)
            with self.assertRaises(ValueError):
                clock_controls(b, i, 230, True)
        with self.assertRaises(ValueError):
            clock_controls(b, 8, 230, False)

    def test_unpitched_clock_does_not_leak(self):
        from algebra import AP
        from replay.gaps import separate_clocks

        b = self.score()
        b["rows"][3:5, AP] = 1
        before = fs01(b)
        restart, info = separate_clocks(b)
        self.assertEqual(info["missing"], [3, 4])
        self.assertEqual(info["starts"], [0, 5, 9])
        self.assertTrue(info["changed"])
        b["pitch"][3:5] += 13
        after = fs01(b)
        self.assertNotEqual(before, after)
        self.assertEqual(before[16 + 3 * 132 : 16 + 5 * 132], after[16 + 3 * 132 : 16 + 5 * 132])
        self.assertEqual(separate_clocks(b)[0], restart)

        def untouched(x):
            rows = np.frombuffer(x, dtype="u1", offset=16).reshape(-1, 132)
            return np.delete(rows, np.arange(3, 96, 4), axis=1)

        np.testing.assert_array_equal(untouched(before), untouched(restart))

    def test_restarted_clocks_match_in_both_compilers(self):
        import base64

        from replay.gaps import separate_clocks

        b = self.score()
        b["rows"][2:5, 129:134] = 1
        b["rows"][2:5, LEVEL] = -40
        frames = [
            None if r else dict(row=x.tolist(), hz=float(f))
            for r, x, f in zip(b["rest"], b["rows"], b["pitch"], strict=True)
        ]
        code, proof = separate_clocks(b)
        js = """import {encode132} from './desk-engine.mjs';
        import {separateClocks} from './replay/gaps.mjs';
        import {readFileSync} from 'node:fs';
        const f=JSON.parse(readFileSync(0,'utf8'));
        const src=encode132(f); const buf=src.slice();
        const {code,...audit}=separateClocks(f,src,encode132);
        if(!src.every((v,i)=>v===buf[i])) throw Error('source modified');
        console.log(JSON.stringify([Buffer.from(code).toString('base64'),audit]));"""
        packet, audit = json.loads(
            subprocess.check_output(
                ["node", "--input-type=module", "-e", js],
                input=json.dumps(frames),
                text=True,
                cwd=HERE,
            )
        )
        self.assertEqual(base64.b64decode(packet), code)
        self.assertEqual(audit, proof)


class Repeats(unittest.TestCase):
    def test_edit_backtrace_with_gaps(self):
        from replay.readback import distance

        # Exercise exactly the code in the self-contained player, including the array helper.
        ui = (HERE / "replay/lab.js").read_text(encoding="utf8")
        header = (HERE / "replay/player.js").read_text(encoding="utf8").split("const C =", 1)[0]
        body = "function align(" + ui.split("function align(", 1)[1].split("const modes =", 1)[0]
        cases = [
            ([], []),
            (["t"], []),
            ([], ["t", "e"]),
            (["k", "a", "k", "a"], ["k", "a"]),
            (["sh", "i", "r", "o"], ["h", "i", "o", "o"]),
        ]
        script = (
            header
            + body
            + "console.log(JSON.stringify("
            + json.dumps(cases)
            + ".map(([a,b])=>align(a,b))))"
        )
        pairs = json.loads(subprocess.check_output(["node"], input=script, text=True, timeout=10))
        for (a, b), hit in zip(cases, pairs, strict=True):
            self.assertEqual([x for x, _ in hit if x != "□"], a)
            self.assertEqual([y for _, y in hit if y != "□"], b)
            self.assertEqual(sum(x != y for x, y in hit), distance(a, b))

    def test_lab_without_optional_panels(self):
        from replay.lab import build as lab

        with tempfile.TemporaryDirectory() as td:
            p = Path(td)
            wav = p / "test.wav"
            put_wav(wav, np.zeros(48000))
            save(p / "voice.laws.json", {})
            save(p / "plan.json", dict(code=fingerprint(), wav_sha256=digest(wav)))
            save(
                p / "locked.json",
                dict(plan=digest(p / "plan.json"), model=digest(p / "voice.laws.json")),
            )
            opts = SimpleNamespace(
                study=p,
                wav=wav,
                out=p / "view",
                neon=None,
                clock=None,
                minimum=6,
                example=["1=</script>"],
                sentences=None,
            )
            with patch("replay.lab.repetitions", return_value=dict(pairs=[{}])):
                result = lab(opts)
            self.assertEqual(result["sentences"], 0)
            document = (p / "view/observations.html").read_text(encoding="utf8")
            self.assertIn("connect-src 'none'", document)
            self.assertEqual(document.count("</script>"), 2)
            self.assertNotIn("/* DATA */", document)
            self.assertNotIn("/* JS */", document)
            js = document.rsplit("<script>", 1)[1].split("</script>", 1)[0]
            subprocess.run(["node", "--check"], input=js, text=True, check=True)

    def test_nonoverlap_and_maximality(self):
        from replay.pairs import pairs

        seq = [dict(symbol=s, group=g) for g, z in enumerate(["aeae", "ae", "ie"]) for s in z]
        marks = list(pairs({"train": dict(events=seq)}, 2))
        self.assertEqual(len(marks), 3)
        for a, b, x, y in marks:
            self.assertEqual([t["symbol"] for t in x], ["a", "e"])
            self.assertEqual([t["symbol"] for t in y], ["a", "e"])
            self.assertNotEqual(a, b)
        self.assertFalse(list(pairs({"train": dict(events=seq)}, 3)))
        with self.assertRaises(ValueError):
            list(pairs({"train": dict(events=seq)}, 1))

    def test_exact_shift_and_sensitivity(self):
        from replay.pairs import compare

        d = example()
        for i in np.flatnonzero(np.isfinite(d["pitch"])):
            d["pitch"][i] = 2.0
        runs = phrases(d["events"])
        a, b = runs[:2]
        d["pitch"][a[0]["lo"] : a[0]["hi"]] = np.nan
        d["pitch"][a[0]["lo"]] = 8.0
        t = compare(d, d, a, b)
        self.assertEqual(t["one"]["spread"], 6.0)
        self.assertEqual(t["three"]["spread"], 0.0)
        self.assertEqual(t["three"]["n"], t["one"]["n"] - 1)
        self.assertEqual(t["paired"], t["three"])


class PitchBounds(unittest.TestCase):
    def test_mask_includes_unlabelled_intervals_and_checks_trace(self):
        from replay.limits import profile

        d = dict(
            raw=np.array([422, 426, 428, 420, 175, 422, 427, 423, 0]),
            db=np.full(9, -40.0),
            pitch=np.array([12, 12, np.nan, 12, 0, 12, 12, 12, np.nan]),
            dio=np.array([419, 423, 427, 420, 176, 424, 425, 424, 0]),
            events=[dict(lo=0, hi=1)],
        )
        old = [215, 216, 215, 420, 350, 0, 420, 215, 0]
        t = dict(
            rows=[dict(f0=f) for f in old],
            pitch=[dict(encodedHz=f, rawHz=int(v)) for v, f in zip(d["raw"], old, strict=True)],
        )
        change, marked, summary = profile(d, t)
        self.assertEqual(np.flatnonzero(change).tolist(), [0, 1, 7])
        self.assertEqual(np.flatnonzero(marked).tolist(), [0])
        self.assertEqual(summary["outside"]["selected"], 2)
        self.assertEqual(summary["all"]["below"], 1)
        t["pitch"][0]["rawHz"] = 220
        with self.assertRaises(ValueError):
            profile(d, t)

    def test_band_balance_keeps_losses_and_uses_waveform(self):
        from replay.limits import line_power, series

        t = np.arange(48000) / 48000
        low, high = [0.3 * np.sin(2 * np.pi * f * t) for f in (225, 425)]
        mask = np.arange(100) % 10 == 0
        result = series(np.r_[low[:24000], high[24000:]], low, high, mask, np.arange(100) < 50)
        self.assertEqual(set(result), {"20", "40", "60"})
        self.assertTrue(np.all(line_power(low)[4:-4, 0] > line_power(low)[4:-4, 1]))
        self.assertTrue(np.all(line_power(high)[4:-4, 0] < line_power(high)[4:-4, 1]))
        for w in result.values():
            self.assertGreaterEqual(w["inside"]["more"], 4)
            self.assertGreaterEqual(w["outside"]["less"], 4)
            self.assertEqual(w["untouched"]["n"], 90)
            self.assertEqual(np.asarray(w["levels"]).shape, (3, 10, 2))

    def test_pitch_only_bytes_do_not_guarantee_a_pitch_only_sound(self):
        from replay.limits import audit_bytes, compile_rows, inspect
        from replay.oscillator import run_one

        rows = [
            dict(f0=215, driveDb=-28, f1=480, f2=1500, f3=3220, nasal=0.1, constr=0.01, place=0.05)
        ] * 40
        mask = np.full(40, True)
        alt = inspect(rows, mask)
        _, a, x = compile_rows(rows)
        _, b, y = compile_rows(alt)
        self.assertEqual(rows[0]["f0"], 215)
        self.assertEqual(audit_bytes(a, b, mask), 80)
        # Decoder's global flat-pitch rescue replaces both constant lines.
        np.testing.assert_array_equal(x, y)
        probe, z = run_one(b, "full")
        self.assertEqual(probe["rescue"], 1)
        np.testing.assert_array_equal(y, z)
        self.assertGreater(np.ptp(probe["target"]), 40)
        for k in (0, 18, 23):
            bad = bytearray(b)
            bad[k] ^= 1
            with self.assertRaises(ValueError):
                audit_bytes(a, bytes(bad), mask)
        with self.assertRaises(ValueError):
            inspect(alt, mask)

    def test_shared_noise_draws_and_independent_unvoiced_phase_control(self):
        js = """
        import { pair } from './replay/phase_pair.mjs';
        import { buildDm02Bytes } from '../../akina/neon/codec.mjs';
        const input=Array.from({length:60},(_,i)=>({
          f0:i>=38?0:240+3*i, driveDb:-34, f1:540,f2:1620,f3:3300,
          nasal:0,constr:i>=38?.6:.04,place:.85
        }));
        const edited=input.map((r,i)=>i>=13&&i<=25?{...r,f0:420}:r);
        const {meta} = pair(buildDm02Bytes(input),buildDm02Bytes(edited));
        console.log(JSON.stringify(meta));
        """
        result = json.loads(
            subprocess.check_output(
                ["node", "--input-type=module"], input=js, text=True, cwd=HERE, timeout=30
            )
        )
        self.assertGreater(result["angle_changed"], 0)
        self.assertEqual(result["angle_changed"], result["angle_frames"])
        self.assertEqual(result["bin_changed"], result["bins"])
        self.assertEqual(result["changed"], list(range(13, 26)))
        for k, h in result["stems"]["matched"].items():
            self.assertEqual(h, result["stems"]["neon" if k == "unv_ola" else "cap"][k])
        self.assertNotEqual(result["stems"]["neon"]["unv_ola"], result["stems"]["cap"]["unv_ola"])
        self.assertTrue(all(r == 0.0 for r in result["delta"][:37]))
        self.assertGreater(max(result["delta"]), 0.0)

    def test_private_report_windows_and_player(self):
        from replay.coverage import intervals
        from replay.lab import panel

        m = np.zeros(301, bool)
        self.assertEqual(list(intervals(m)), [])
        m[[0, 60, 121, 183, 300]] = True
        self.assertEqual(list(intervals(m)), [(0, 152), (153, 214), (270, 301)])
        html = panel("coverage", "Demo", json.dumps(dict(windows=["</script>"], reports={})))
        self.assertEqual(html.count("</script>"), 2)
        self.assertIn("connect-src 'none'", html)
        self.assertNotIn("<!-- PANELS -->", html)
        script = html.rsplit("<script>", 1)[1].split("</script>", 1)[0]
        subprocess.run(["node", "--check"], input=script, text=True, check=True)


class ArticulationReplayTests(unittest.TestCase):
    def test_subsets_reproduce_the_two_endpoints_without_mutating_tables(self):
        from replay.factors import subset

        d = example()
        model = fit(d)
        before = json.dumps(model, sort_keys=True)
        for mask, option in ((0, ""), (15, "A")):
            original = control(model, layout(phrases(d["events"]), model)[0], option)
            reduced = control(subset(model, mask), layout(phrases(d["events"]), model)[0], "A")
            for k in ("rows", "pitch", "rest"):
                np.testing.assert_allclose(original[k], reduced[k], atol=1e-12, rtol=0.0)
        self.assertEqual(json.dumps(model, sort_keys=True), before)
        with self.assertRaises(ValueError):
            subset(model, 16)

    def test_joint_effect_is_shared_and_each_metric_keeps_its_sign(self):
        from replay.factors import attribution

        # Two rules contribute only together. Their joint effect must be counted once.
        errors = [20 + 4 * (i & 1) + 6 * ((i & 3) == 3) - 2 * bool(i & 8) for i in range(16)]
        self.assertEqual(attribution(errors), [7.0, 3.0, 0.0, -2.0])
        for invalid in (errors[:-1], [np.nan] + errors[1:]):
            with self.assertRaises(ValueError):
                attribution(invalid)

    def test_edit_only_the_encoded_rows_next_to_the_release(self):
        import struct

        from replay.contacts import edits, rows

        hdr = b"FS01" + struct.pack("<III", 48000, 4800, 10)
        full = hdr + bytes(1320)
        other = np.zeros((10, 132), dtype="u1")
        other[[0, 1, 5, 9]] = 13
        stops = [dict(lo=2, hi=5)]
        takes = edits(full, hdr + other.tobytes(), stops)
        for name, idx in [("before", [1]), ("after", [5]), ("both", [1, 5])]:
            self.assertEqual(np.flatnonzero(rows(takes[name]).any(axis=1)).tolist(), idx)
            np.testing.assert_array_equal(rows(takes[name])[2:5], rows(full)[2:5])
        with self.assertRaises(ValueError):
            edits(full, hdr + other.tobytes(), stops + [dict(lo=6, hi=9)])
        other[3, 1] = 42
        with self.assertRaises(ValueError):
            edits(full, hdr + other.tobytes(), stops)
        with self.assertRaises(ValueError):
            rows(full[:-1])

    def test_release_trace_compares_positions_before_and_after_encoding(self):
        import struct

        from replay.contacts import release_trace, row_diff, rows

        pairs = [
            dict(lo=1, hi=4, at=24, peers=[41], symbol="k"),
            dict(lo=6, hi=9, at=41, peers=[24], symbol="k"),
        ]
        plan = [dict(p, contact_keys=["left"], release=dict(offset=2, n=3, pair=0)) for p in pairs]
        wav = np.zeros((10, 141))
        wav[6:9, 0:2] = 1
        h = b"FS01" + struct.pack("<III", 48000, 4800, 10)
        simple = np.zeros((10, 132), dtype="u1")
        simple[6:9, 0] = 5
        simple[0, 3] = 255
        origin = h + bytes(1320)
        changed = release_trace(pairs, plan, wav, np.zeros_like(wav), h + simple.tobytes(), origin)
        self.assertEqual(
            pairs[0]["trace"]["vs"][0],
            dict(at=41, plain=[2, 2, 2], full=[0, 0, 0], simple=[1, 1, 1], packed=[0, 0, 0]),
        )
        self.assertFalse(rows(changed)[0].any())
        self.assertEqual(np.count_nonzero(rows(changed)), 3)
        self.assertEqual(row_diff(rows(changed), *pairs), [1, 1, 1])
        with self.assertRaises(ValueError):
            row_diff(rows(changed), pairs[0], dict(lo=1, hi=3))
        with self.assertRaises(ValueError):
            release_trace(pairs, plan, wav, wav, h + simple.tobytes(), h + bytes(1188))

    def test_interior_meter_excludes_both_overlap_regions(self):
        from replay.contacts import interior

        wave = np.zeros(4 * 480)
        baseline = interior(wave)
        wave[:240] = wave[-240:] = 0.8
        np.testing.assert_array_equal(interior(wave), baseline)
        wave[960] = 0.5
        np.testing.assert_array_equal(interior(wave) > baseline, [False, True, False])
        with self.assertRaises(ValueError):
            interior(wave[:-1])


class ProsodyReplayTests(unittest.TestCase):
    def test_opposite_contours_with_equal_means_and_widths(self):
        from replay.prosody import decompose

        m = decompose([np.array([[1.0, -1, 0], [-1, 1, 0]])])
        self.assertEqual(m["parts"], dict(centre=0, width=0, shape=4))
        self.assertEqual(m["correlation"], -1)
        self.assertEqual(m["mae"]["width"], 2)
        self.assertEqual(m["mae"]["flat"], 1)
        self.assertIsNone(decompose([]))

    def test_each_phone_votes_once_even_when_constant(self):
        from replay.prosody import decompose, pool

        m = decompose([np.array([[1.0, 3, 0]]), np.array([[1.0, 1, 0]] * 9)])
        self.assertEqual(m["frames"], 10)
        self.assertAlmostEqual(m["mae"]["tested"], 1.0)
        self.assertAlmostEqual(m["parts"]["centre"], 1.0)
        self.assertAlmostEqual(m["parts"]["width"], 1.0)
        self.assertAlmostEqual(m["parts"]["shape"], 0.0)
        self.assertIsNone(m["correlation"])
        self.assertAlmostEqual(m["mae"]["centre"], m["mae"]["width"])
        z = decompose([np.array([[0.0, 0, 0]])])
        self.assertAlmostEqual(pool([m, z, None])["mse"], 4 / 3)
        self.assertIsNone(pool([m, z], 3))

    def test_check_phrases_on_original_clock(self):
        from replay.prosody import analysis, check

        d = example()
        d["events"][0]["trust"] = 0.1
        m = fit(d)
        seq, parts = layout(phrases(d["events"]), m)
        x = control(m, seq, "A")
        y = control(m, seq, "AP")
        rows = [analysis(p, d, x, y) for p in parts]
        report = evaluate(m, d)
        totals = check(rows, report)
        self.assertEqual(
            totals["sensitivity"]["pitch_st"]["phones"],
            totals["proposed"]["pitch_st"]["phones"] - 1,
        )
        json.dumps(rows, allow_nan=False)
        report["proposed"]["pitch_st"]["base"] += 1.0
        with self.assertRaises(ValueError):
            check(rows, report)
        parts[0][0][0]["hi"] += 1
        with self.assertRaises(ValueError):
            analysis(parts[0], d, x, y)


class GestureTests(unittest.TestCase):
    def test_curve_subtraction_and_reverse(self):
        from replay.gesture import curve

        x = np.array([-1.0, -0.4, 0.0, 0.5, 1.0])
        b = np.sin(x * 4)
        a = b + 3 + 2 * x - 0.5 * x**2
        q = curve(x, a, b, 2)
        np.testing.assert_allclose(q["diff"], [3, 2, -0.5], atol=1e-12)
        self.assertLess(q["mae"], 1e-12)
        self.assertGreater(curve(x, a, b, 1)["mae"], 0.1)
        np.testing.assert_allclose(curve(x, b, a, 2)["diff"], -np.array(q["diff"]))
        a[2] += 80
        self.assertEqual(curve(x, a, b, 2)["predictions"][2], q["predictions"][2])

    def test_curve_masks_keep_holes_and_minimum_support(self):
        from replay.gesture import compare, fit

        def event(i):
            side = dict(paired=True, trust=0.6, n=3)
            return dict(a=dict(**side, st=i), b=dict(**side, st=1), step=i - 1)

        detail = [event(i) for i in range(6)]
        detail[1]["step"] = None
        detail[3]["a"]["trust"] = 0.49
        data = dict(details=detail, one=dict(n=5), three=dict(n=5), paired=dict(n=4))
        self.assertEqual(compare(data, "one")["ids"], [0, 2, 3, 4, 5])
        q = compare(data, "paired")
        self.assertEqual(q["ids"], [0, 2, 4, 5])
        np.testing.assert_allclose(q["x"], [-1, -0.2, 0.6, 1])
        detail[2]["b"]["n"] = 2
        data["paired"]["n"] = 3
        self.assertIsNone(compare(data, "paired"))
        with self.assertRaises(ValueError):
            fit(np.array([0, 1, 1]), [1, 2, 3], 2)

    def test_only_selected_pitch_changes(self):
        script = """
import assert from 'node:assert/strict';
import {transplant} from './replay/gesture.mjs';
const frames = Array.from({length:5}, (_,i)=>Object.freeze({hz:220,row:[i],amp:0.4}));
const events = [{group:0,lo:0,hi:1},{group:1,lo:1,hi:3},{group:1,lo:3,hi:4},{group:2,lo:4,hi:5}];
const s = {events,frames:Object.freeze(frames)};
const v=transplant(s,1,[3,4],false);
assert.deepEqual(v.after,[0,2,5]);
assert.equal(v.start,1);
assert.equal(v.end,4);
for (const i of [0,4]) assert.equal(v.frames[i],frames[i]);
for (const i of [1,2,3]) {
  assert.equal(v.frames[i].row,frames[i].row);
  assert.equal(v.frames[i].amp,0.4);
  assert.equal(frames[i].hz,220);
}
const z=transplant(s,1,[3,4],true);
assert.ok(Math.abs(z.after.reduce((a,b)=>a+b,0))<1e-12);
assert.deepEqual(transplant(s,1,[6],true).after,[0,0,0]);
for (const bad of [[NaN],[Infinity],[25],[],[1,2,3,4]])
  assert.throws(()=>transplant(s,1,bad,false));
assert.throws(()=>transplant(s,4,[0],false));
for (const lo of [2,4]) {
  const broken = [...events];
  broken[2]={group:1,lo,hi:4};
  assert.throws(()=>transplant({...s,events:broken},1,[0],false));
}
"""
        subprocess.run(["node", "--input-type=module", "-e", script], cwd=HERE, check=True)


if __name__ == "__main__":
    unittest.main()
