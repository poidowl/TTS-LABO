"""Unit tests for the Python Genesis Law Discovery & Operator Execution engine."""

import math
import sys
from pathlib import Path
import unittest

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / "operators"))

from discovery import (  # noqa: E402
    AlgebraicProposer,
    GenesisDiscoveryEngine,
    LawBook,
    LawRule,
    assert_loopback_endpoint,
    audit_law_book,
    parse_law_expr,
    parse_predicate_expr,
)
from operators import FrameOp, VACUUM  # noqa: E402


def _make_oscillator_domain():
    def simulate(book: LawBook, ep: dict, fast: bool = False):
        x, v = float(ep["x0"]), float(ep["v0"])
        dt = 0.05
        err = 0.0
        energy_total = 0.0
        for step in range(40):
            shock = 1.0 if 10 <= step < 18 else 0.0
            ctx = {"x": x, "v": v, "shock": shock, "pos": x if x > 0 else 0.0}
            u, _ = book.operator_at(domain, ctx)
            a_true = -2.2 * x - 0.9 * shock * v
            a_ctrl = u
            x_next = x + dt * v
            v_next = v + dt * (a_true - a_ctrl)
            err += (x_next ** 2 + 0.1 * v_next ** 2) / 40.0
            energy_total += abs(u) * dt
            x, v = x_next, v_next
        return {"loss": math.sqrt(err), "energy": energy_total}

    domain = {
        "name": "damped_oscillator",
        "features": ("x", "v", "shock", "pos"),
        "identity_op": 0.0,
        "compose_ops": lambda a, b: a + b,
        "generators": {
            "force": {"min": -20.0, "max": 20.0, "neutral": 0.0, "to_op": lambda val, _ctx: val},
        },
        "execute_program": simulate,
        "evaluate_episode": simulate,
        "basis_templates": lambda: [
            {"generator": "force", "when": "true", "expr_of": lambda c: f"{round(c, 3)} * x", "coeffs": [-4.0, -2.2, -1.0, 1.0, 2.2], "hypothesis": "restoring spring law"},
            {"generator": "force", "when": "shock > 0", "expr_of": lambda c: f"{round(c, 3)} * v", "coeffs": [-1.5, -0.9, -0.4, 0.4, 0.9], "hypothesis": "shock damping law"},
        ],
        "falsifiers": [
            {
                "id": "energy_budget",
                "check": lambda _b, _eps, ev: {"ok": all(r["energy"] <= 14.0 for r in ev["results"])},
            }
        ],
    }
    return domain


class GenesisDiscoveryPythonTests(unittest.TestCase):
    def test_ast_safety_and_anti_parrot_audit(self):
        e = parse_law_expr("2.5 * hinge(x - 0.5) + abs(v)", ("x", "v"))
        self.assertAlmostEqual(e.eval({"x": 1.0, "v": -1.5}), 2.75)
        self.assertTrue(parse_predicate_expr("shock > 0 && x >= 0", ("shock", "x")).test({"shock": 1, "x": 0.2}))
        with self.assertRaises(ValueError):
            parse_law_expr("__import__('os').system('ls')", ("x",))
        with self.assertRaises(ValueError):
            parse_law_expr("unknown_var + 1", ("x",))
        with self.assertRaises(ZeroDivisionError):
            parse_law_expr("1 / x", ("x",)).eval({"x": 0.0})

        bad_doc = LawBook.empty("vocal_operators").to_json_dict()
        bad_doc["env129"] = [0.0] * 129
        self.assertFalse(audit_law_book(bad_doc)["ok"])
        with self.assertRaises(ValueError):
            LawBook.from_json_dict(bad_doc)

    def test_loopback_endpoint_security_guard(self):
        assert_loopback_endpoint("http://127.0.0.1:11434/v1/chat/completions")
        assert_loopback_endpoint("http://localhost:8080/v1/chat/completions")
        with self.assertRaises(ValueError):
            assert_loopback_endpoint("https://api.openai.com/v1/chat/completions")
        with self.assertRaises(ValueError):
            assert_loopback_endpoint("http://example.com:8080/v1/chat/completions")

    def test_domain_independent_oscillator_discovery(self):
        domain = _make_oscillator_domain()
        train = [{"x0": 1.0, "v0": 0.0}, {"x0": -0.8, "v0": 0.4}]
        holdout = [{"x0": 1.2, "v0": -0.3}, {"x0": -1.1, "v0": 0.2}]
        engine = GenesisDiscoveryEngine(domain, AlgebraicProposer(top_k=4), mdl_weight=0.002, min_gain=0.005, max_rules=4)
        res = engine.discover(train, holdout, rounds=3)
        self.assertGreaterEqual(len(res["law_book"].rules), 1)
        self.assertLess(res["final"]["holdout_loss"], res["baseline"]["holdout_loss"])
        audit = audit_law_book(res["law_book"].to_json_dict())
        self.assertTrue(audit["ok"])

    def test_vocal_operator_lawbook_execution_on_frameop(self):
        book = LawBook.from_json_dict({
            "schema": "genesis.lawbook.v1",
            "domain": "vocal_operators",
            "rules": [
                {"id": "r1", "generator": "tilt_alpha", "when": "isFricative > 0", "expr": "-0.5"},
                {"id": "r2", "generator": "pitch_st", "when": "true", "expr": "1.5 * arch"},
            ],
        })
        domain = {
            "name": "vocal_operators",
            "features": ("isFricative", "arch"),
            "identity_op": FrameOp.identity(),
            "compose_ops": lambda a, b: a.then(b),
            "generators": {
                "tilt_alpha": {"min": -1.2, "max": 1.2, "neutral": 0.0, "to_op": lambda v, _c: FrameOp.tilt(v)},
                "pitch_st": {"min": -12.0, "max": 12.0, "neutral": 0.0, "to_op": lambda v, _c: FrameOp.prosody_shift(st_delta=v)},
            },
            "execute_program": lambda b, ctx: b.operator_at(domain, ctx),
        }
        op, fired = book.execute(domain, {"isFricative": 1.0, "arch": 0.8})
        st = op.apply(VACUUM)
        self.assertEqual(len(fired), 2)
        self.assertAlmostEqual(st.env.alpha, -0.5, places=6)
        self.assertAlmostEqual(st.st, 1.2, places=6)


if __name__ == "__main__":
    unittest.main()
