"""Python counterpart of Genesis Generalized Law Discovery & Operator Execution.

Pure Python stdlib + NumPy only (no pyworld, no onnxruntime, no recordings).
Mirrors `concepts/genesis/discovery/{expr,core,proposers}.mjs` with cross-runtime
`genesis.lawbook.v1` JSON compatibility.
"""

from __future__ import annotations

import ast
from dataclasses import dataclass, field
import http.client
import json
import math
from typing import Any, Callable, Iterable
from urllib.parse import urlsplit

import numpy as np

LAWBOOK_SCHEMA = "genesis.lawbook.v1"
MAX_EXPR_LENGTH = 160
MAX_AST_NODES = 48
MAX_CONST_ABS = 500.0
MAX_LAWBOOK_RULES = 32
MAX_LAWBOOK_BYTES = 16384

_FORBIDDEN_KEYS = {
    "env129", "timbre129", "targets", "samples", "pcm", "wav", "frames", "koe", "bank", "lut",
}
_LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "::1"}


def _clamp(x: float, lo: float, hi: float) -> float:
    return lo if x < lo else (hi if x > hi else x)


def _fn_hinge(x: float) -> float:
    return x if x > 0.0 else 0.0


def _fn_step(x: float) -> float:
    return 1.0 if x > 0.0 else 0.0


def _fn_sigmoid(x: float) -> float:
    return 1.0 / (1.0 + math.exp(-_clamp(x, -40.0, 40.0)))


def _fn_bell(x: float, mu: float, w: float) -> float:
    s = max(1e-3, abs(w))
    z = (x - mu) / s
    return math.exp(-0.5 * z * z)


_FUNCS: dict[str, tuple[int, Callable[..., float]]] = {
    "abs": (1, abs),
    "min": (2, min),
    "max": (2, max),
    "clamp": (3, lambda x, lo, hi: _clamp(x, min(lo, hi), max(lo, hi))),
    "hinge": (1, _fn_hinge),
    "step": (1, _fn_step),
    "sigmoid": (1, _fn_sigmoid),
    "bell": (3, _fn_bell),
}


def _fmt_num(val: float) -> str:
    return str(int(val)) if float(val).is_integer() else str(round(float(val), 6))


@dataclass(frozen=True)
class CompiledExpr:
    source: str
    canonical: str
    node_count: int
    complexity: float
    vars_used: tuple[str, ...]
    _fn: Callable[[dict[str, float]], float]

    def eval(self, ctx: dict[str, float], low: float = -1e6, high: float = 1e6) -> float:
        val = float(self._fn(ctx))
        if not math.isfinite(val):
            raise ValueError(f'Non-finite result from "{self.source}"')
        return _clamp(val, low, high)


@dataclass(frozen=True)
class CompiledPredicate:
    source: str
    canonical: str
    complexity: float
    vars_used: tuple[str, ...]
    _fn: Callable[[dict[str, float]], bool]

    def test(self, ctx: dict[str, float]) -> bool:
        return bool(self._fn(ctx))


def _compile_expr_node(node: ast.AST, allowed: set[str], state: dict[str, Any]) -> tuple[Callable, str]:
    state["nodes"] += 1
    if state["nodes"] > MAX_AST_NODES:
        raise ValueError(f"Expression exceeds MAX_AST_NODES ({MAX_AST_NODES})")

    if isinstance(node, ast.Constant) and type(node.value) in (int, float):
        val = float(node.value)
        if not math.isfinite(val) or abs(val) > MAX_CONST_ABS:
            raise ValueError(f"Constant {val} exceeds |limit|={MAX_CONST_ABS}")
        state["const_penalty"] += math.log1p(abs(val))
        return (lambda _ctx, v=val: v), _fmt_num(val)

    if isinstance(node, ast.Name):
        if node.id not in allowed:
            raise ValueError(f'Disallowed identifier "{node.id}"')
        state["vars"].add(node.id)

        def _read(ctx: dict[str, float], name: str = node.id) -> float:
            if name not in ctx:
                raise KeyError(f'Missing feature "{name}"')
            v = float(ctx[name])
            if not math.isfinite(v):
                raise ValueError(f'Non-finite feature "{name}"')
            return v

        return _read, node.id

    if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.USub, ast.UAdd)):
        child_fn, child_c = _compile_expr_node(node.operand, allowed, state)
        if isinstance(node.op, ast.UAdd):
            return child_fn, child_c
        return (lambda ctx, f=child_fn: -f(ctx)), f"(-{child_c})"

    if isinstance(node, ast.BinOp) and isinstance(node.op, (ast.Add, ast.Sub, ast.Mult, ast.Div)):
        lf, lc = _compile_expr_node(node.left, allowed, state)
        rf, rc = _compile_expr_node(node.right, allowed, state)
        if isinstance(node.op, ast.Add):
            return (lambda ctx, a=lf, b=rf: a(ctx) + b(ctx)), f"({lc}+{rc})"
        if isinstance(node.op, ast.Sub):
            return (lambda ctx, a=lf, b=rf: a(ctx) - b(ctx)), f"({lc}-{rc})"
        if isinstance(node.op, ast.Mult):
            return (lambda ctx, a=lf, b=rf: a(ctx) * b(ctx)), f"({lc}*{rc})"

        def _safe_div(ctx: dict[str, float], a: Callable = lf, b: Callable = rf) -> float:
            r = b(ctx)
            if not math.isfinite(r) or abs(r) < 1e-12:
                raise ZeroDivisionError("Division by near-zero")
            return a(ctx) / r

        return _safe_div, f"({lc}/{rc})"

    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and not node.keywords:
        spec = _FUNCS.get(node.func.id)
        if not spec:
            raise ValueError(f'Forbidden or unknown function "{node.func.id}"')
        arity, fn = spec
        if len(node.args) != arity:
            raise ValueError(f'Function "{node.func.id}" expects {arity} args, got {len(node.args)}')
        compiled_args = [_compile_expr_node(a, allowed, state) for a in node.args]
        arg_fns = [ca[0] for ca in compiled_args]
        arg_cs = [ca[1] for ca in compiled_args]
        return (
            lambda ctx, f=fn, afs=arg_fns: float(f(*(af(ctx) for af in afs))),
            f"{node.func.id}({','.join(arg_cs)})",
        )

    raise ValueError(f"Unsupported AST node: {type(node).__name__}")


def parse_law_expr(source: str, allowed_vars: Iterable[str]) -> CompiledExpr:
    if not isinstance(source, str):
        raise TypeError("Expression must be a string")
    trimmed = source.strip()
    if not trimmed or len(trimmed) > MAX_EXPR_LENGTH:
        raise ValueError(f"Expression length must lie in 1..{MAX_EXPR_LENGTH}")
    tree = ast.parse(trimmed, mode="eval")
    state: dict[str, Any] = {"nodes": 0, "const_penalty": 0.0, "vars": set()}
    fn, canonical = _compile_expr_node(tree.body, set(allowed_vars), state)
    complexity = round(state["nodes"] + 0.15 * state["const_penalty"], 4)
    return CompiledExpr(trimmed, canonical, state["nodes"], complexity, tuple(sorted(state["vars"])), fn)


def parse_predicate_expr(source: str | None, allowed_vars: Iterable[str]) -> CompiledPredicate:
    if source is None or str(source).strip() in ("", "true", "1"):
        return CompiledPredicate("true", "true", 0.5, (), lambda _ctx: True)
    trimmed = str(source).strip()
    if len(trimmed) > MAX_EXPR_LENGTH:
        raise ValueError(f"Predicate length must lie in 1..{MAX_EXPR_LENGTH}")
    py_src = trimmed.replace("&&", " and ").replace("||", " or ")
    tree = ast.parse(py_src, mode="eval")
    allowed = set(allowed_vars)
    state: dict[str, Any] = {"nodes": 0, "const_penalty": 0.0, "vars": set()}

    def _compile_pred(node: ast.AST) -> tuple[Callable, str]:
        if isinstance(node, ast.Name) and node.id == "true":
            state["nodes"] += 1
            return (lambda _ctx: True), "true"
        if isinstance(node, ast.Name) and node.id == "false":
            state["nodes"] += 1
            return (lambda _ctx: False), "false"
        if isinstance(node, ast.BoolOp) and isinstance(node.op, (ast.And, ast.Or)):
            parts = [_compile_pred(v) for v in node.values]
            state["nodes"] += len(parts) - 1
            if state["nodes"] > MAX_AST_NODES:
                raise ValueError("Predicate exceeds MAX_AST_NODES")
            if isinstance(node.op, ast.And):
                return (lambda ctx, ps=parts: all(p[0](ctx) for p in ps)), "(" + "&&".join(p[1] for p in parts) + ")"
            return (lambda ctx, ps=parts: any(p[0](ctx) for p in ps)), "(" + "||".join(p[1] for p in ps) + ")"
        if isinstance(node, ast.Compare) and len(node.ops) == 1 and len(node.comparators) == 1:
            lf, lc = _compile_expr_node(node.left, allowed, state)
            rf, rc = _compile_expr_node(node.comparators[0], allowed, state)
            state["nodes"] += 1
            if state["nodes"] > MAX_AST_NODES:
                raise ValueError("Predicate exceeds MAX_AST_NODES")
            op = node.ops[0]
            if isinstance(op, ast.Gt):
                return (lambda ctx, a=lf, b=rf: a(ctx) > b(ctx)), f"({lc}>{rc})"
            if isinstance(op, ast.GtE):
                return (lambda ctx, a=lf, b=rf: a(ctx) >= b(ctx)), f"({lc}>={rc})"
            if isinstance(op, ast.Lt):
                return (lambda ctx, a=lf, b=rf: a(ctx) < b(ctx)), f"({lc}<{rc})"
            if isinstance(op, ast.LtE):
                return (lambda ctx, a=lf, b=rf: a(ctx) <= b(ctx)), f"({lc}<={rc})"
            if isinstance(op, ast.Eq):
                return (lambda ctx, a=lf, b=rf: abs(a(ctx) - b(ctx)) <= 1e-9), f"({lc}=={rc})"
            raise ValueError(f"Unsupported comparator {type(op).__name__}")
        ef, ec = _compile_expr_node(node, allowed, state)
        return (lambda ctx, f=ef: f(ctx) > 0.0), f"({ec}>0)"

    fn, canonical = _compile_pred(tree.body)
    complexity = round(state["nodes"] + 0.15 * state["const_penalty"], 4)
    return CompiledPredicate(trimmed, canonical, complexity, tuple(sorted(state["vars"])), fn)


def audit_law_book(doc: dict[str, Any]) -> dict[str, Any]:
    errors: list[str] = []
    if not isinstance(doc, dict):
        return {"ok": False, "rule_count": 0, "byte_length": 0, "errors": ["LawBook must be a dict"]}
    if doc.get("schema") != LAWBOOK_SCHEMA:
        errors.append(f'Expected schema "{LAWBOOK_SCHEMA}", got "{doc.get("schema")}"')
    if not isinstance(doc.get("domain"), str) or not doc["domain"].strip():
        errors.append("LawBook domain must be a non-empty string")
    rules = doc.get("rules")
    if not isinstance(rules, list):
        errors.append("LawBook rules must be a list")
    elif len(rules) > MAX_LAWBOOK_RULES:
        errors.append(f"LawBook exceeds rule cap ({len(rules)} > {MAX_LAWBOOK_RULES})")

    def _walk(node: Any, path: str) -> None:
        if node is None:
            return
        if isinstance(node, (int, float)) and not isinstance(node, bool):
            if not math.isfinite(float(node)):
                errors.append(f"Non-finite number at {path}")
            return
        if isinstance(node, list):
            if path != "rules" and len(node) > 8:
                errors.append(f"Array at {path} exceeds anti-parrot cap (len={len(node)} > 8)")
            for i, item in enumerate(node):
                _walk(item, f"{path}[{i}]")
            return
        if isinstance(node, dict):
            for k, v in node.items():
                if str(k).lower() in _FORBIDDEN_KEYS:
                    errors.append(f'Forbidden parrot/audio key "{k}" at {path or "root"}')
                _walk(v, f"{path}.{k}" if path else str(k))

    _walk(doc, "")
    serialized = json.dumps(doc, separators=(",", ":"), ensure_ascii=False)
    byte_length = len(serialized.encode("utf-8"))
    if byte_length > MAX_LAWBOOK_BYTES:
        errors.append(f"Serialized LawBook exceeds byte cap ({byte_length} B > {MAX_LAWBOOK_BYTES} B)")
    return {
        "ok": len(errors) == 0,
        "rule_count": len(rules) if isinstance(rules, list) else 0,
        "byte_length": byte_length,
        "errors": errors,
    }


def assert_loopback_endpoint(endpoint_url: str) -> Any:
    u = urlsplit(endpoint_url)
    if u.scheme != "http" or u.hostname not in _LOOPBACK_HOSTS:
        raise ValueError(f'Local loopback HTTP endpoint required (refused "{endpoint_url}")')
    if u.username or u.password or u.query or u.fragment:
        raise ValueError("Loopback endpoint must not contain credentials, query, or fragment")
    return u


@dataclass(frozen=True)
class LawRule:
    id: str
    generator: str
    expr: str
    when: str = "true"
    hypothesis: str = ""
    source: str = "algebraic"
    evidence: dict[str, float] = field(default_factory=dict)

    def compile(self, domain: dict[str, Any]) -> dict[str, Any]:
        gen = domain["generators"].get(self.generator)
        if not gen:
            raise ValueError(f'Unknown generator "{self.generator}"')
        pred = parse_predicate_expr(self.when, domain["features"])
        val_expr = parse_law_expr(self.expr, domain["features"])
        return {
            "gen": gen,
            "pred": pred,
            "expr": val_expr,
            "complexity": round(pred.complexity + val_expr.complexity, 4),
            "signature": f"{self.generator}|{pred.canonical}|{val_expr.canonical}",
        }

    def apply_at(self, domain: dict[str, Any], ctx: dict[str, float]) -> dict[str, Any]:
        c = self.compile(domain)
        if not c["pred"].test(ctx):
            return {"fired": False, "value": c["gen"]["neutral"], "op": domain["identity_op"]}
        val = c["expr"].eval(ctx, c["gen"]["min"], c["gen"]["max"])
        return {"fired": True, "value": val, "op": c["gen"]["to_op"](val, ctx)}

    def to_json_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "generator": self.generator,
            "when": self.when,
            "expr": self.expr,
            "hypothesis": self.hypothesis,
            "source": self.source,
            "evidence": {k: round(float(v), 5) for k, v in self.evidence.items() if math.isfinite(float(v))},
        }


@dataclass(frozen=True)
class LawBook:
    domain: str
    rules: tuple[LawRule, ...] = ()
    description: str = ""
    metadata: dict[str, Any] = field(default_factory=dict)

    @staticmethod
    def empty(domain: str, description: str = "") -> "LawBook":
        return LawBook(domain=domain, rules=(), description=description)

    def append(self, rule: LawRule) -> "LawBook":
        return LawBook(self.domain, self.rules + (rule,), self.description, dict(self.metadata))

    def without(self, rule_id: str) -> "LawBook":
        return LawBook(self.domain, tuple(r for r in self.rules if r.id != rule_id), self.description, dict(self.metadata))

    def operator_at(self, domain: dict[str, Any], ctx: dict[str, float]) -> tuple[Any, list[dict[str, Any]]]:
        op = domain["identity_op"]
        fired = []
        for rule in self.rules:
            res = rule.apply_at(domain, ctx)
            if res["fired"]:
                op = domain["compose_ops"](op, res["op"])
                fired.append({"id": rule.id, "generator": rule.generator, "value": round(float(res["value"]), 5)})
        return op, fired

    def execute(self, domain: dict[str, Any], inp: Any, **kwargs: Any) -> Any:
        if domain["name"] != self.domain:
            raise ValueError(f'Domain mismatch: book="{self.domain}" vs domain="{domain["name"]}"')
        return domain["execute_program"](self, inp, **kwargs)

    def to_json_dict(self) -> dict[str, Any]:
        return {
            "schema": LAWBOOK_SCHEMA,
            "domain": self.domain,
            "description": self.description,
            "metadata": dict(self.metadata),
            "rules": [r.to_json_dict() for r in self.rules],
        }

    @staticmethod
    def from_json_dict(doc: dict[str, Any]) -> "LawBook":
        audit = audit_law_book(doc)
        if not audit["ok"]:
            raise ValueError("LawBook audit failed: " + "; ".join(audit["errors"]))
        rules = tuple(
            LawRule(
                id=str(r.get("id", f"r{i}")),
                generator=str(r["generator"]),
                when=str(r.get("when", "true")),
                expr=str(r["expr"]),
                hypothesis=str(r.get("hypothesis", "")),
                source=str(r.get("source", "algebraic")),
                evidence={k: float(v) for k, v in (r.get("evidence") or {}).items() if isinstance(v, (int, float))},
            )
            for i, r in enumerate(doc["rules"])
        )
        return LawBook(
            domain=doc["domain"],
            rules=rules,
            description=str(doc.get("description", "")),
            metadata=dict(doc.get("metadata") or {}),
        )


class AlgebraicProposer:
    def __init__(self, top_k: int = 6) -> None:
        self.top_k = top_k

    def propose(self, domain: dict[str, Any], current_book: LawBook, train: list[Any], seen: set[str], mdl_weight: float) -> list[dict[str, Any]]:
        eval_ep = domain["evaluate_episode"]
        base_loss = float(np.mean([eval_ep(current_book, ep, fast=True)["loss"] for ep in train]))
        templates = domain["basis_templates"]() if "basis_templates" in domain else self._generic(domain)
        scored = []
        for tpl in templates:
            gen = domain["generators"][tpl["generator"]]
            grid = tpl.get("coeffs") or [round(fr * max(abs(gen["min"]), abs(gen["max"])), 4) for fr in (-0.65, -0.35, -0.15, 0.15, 0.35, 0.65)]
            best_c, best_loss = 0.0, base_loss
            for c in grid:
                if abs(c) < 1e-4 or c < gen["min"] - 1e-6 or c > gen["max"] + 1e-6:
                    continue
                r = LawRule("p", tpl["generator"], tpl["expr_of"](c), tpl.get("when", "true"))
                try:
                    r.compile(domain)
                    loss = float(np.mean([eval_ep(current_book.append(r), ep, fast=True)["loss"] for ep in train]))
                except Exception:
                    continue
                if math.isfinite(loss) and loss < best_loss - 1e-6:
                    best_c, best_loss = c, loss
            if best_c == 0.0 or base_loss - best_loss <= 1e-5:
                continue
            expr = tpl["expr_of"](best_c)
            when = tpl.get("when", "true")
            comp = LawRule("c", tpl["generator"], expr, when).compile(domain)
            if comp["signature"] in seen:
                continue
            score = (base_loss - best_loss) - mdl_weight * comp["complexity"]
            if score > 0.0:
                scored.append((score, {"generator": tpl["generator"], "when": when, "expr": expr, "hypothesis": tpl.get("hypothesis", ""), "source": "algebraic"}))
        scored.sort(key=lambda x: -x[0])
        return [x[1] for x in scored[: self.top_k]]

    @staticmethod
    def _generic(domain: dict[str, Any]) -> list[dict[str, Any]]:
        tpls = []
        for g in domain["generators"]:
            tpls.append({"generator": g, "when": "true", "expr_of": lambda c: f"{round(c, 4)}", "hypothesis": f"shift {g}"})
            for f in domain["features"]:
                tpls.append({"generator": g, "when": "true", "expr_of": lambda c, fn=f: f"{round(c, 4)} * {fn}", "hypothesis": f"linear {f}"})
                tpls.append({"generator": g, "when": f"{f} > 0", "expr_of": lambda c: f"{round(c, 4)}", "hypothesis": f"gated {f}"})
        return tpls


class GenesisDiscoveryEngine:
    def __init__(self, domain: dict[str, Any], proposer: Any, mdl_weight: float = 0.004, min_gain: float = 0.005, max_rules: int = 12) -> None:
        self.domain = domain
        self.proposer = proposer
        self.mdl_weight = mdl_weight
        self.min_gain = min_gain
        self.max_rules = max_rules

    def _eval_split(self, book: LawBook, episodes: list[Any]) -> dict[str, Any]:
        results = [self.domain["evaluate_episode"](book, ep, fast=False) for ep in episodes]
        mean_loss = float(np.mean([r["loss"] for r in results])) if results else 0.0
        return {"mean_loss": mean_loss, "results": results}

    def _run_falsifiers(self, book: LawBook, episodes: list[Any], split_eval: dict[str, Any]) -> tuple[bool, list[str]]:
        failed = []
        for f in self.domain.get("falsifiers", []):
            res = f["check"](book, episodes, split_eval)
            if not res.get("ok"):
                failed.append(f["id"])
        return len(failed) == 0, failed

    def discover(self, train: list[Any], holdout: list[Any], rounds: int = 5) -> dict[str, Any]:
        book = LawBook.empty(self.domain["name"])
        tr_ev = self._eval_split(book, train)
        ho_ev = self._eval_split(book, holdout)
        baseline = {"train_loss": tr_ev["mean_loss"], "holdout_loss": ho_ev["mean_loss"]}
        seen: set[str] = set()
        ledger: list[dict[str, Any]] = []

        for rnd in range(1, rounds + 1):
            if len(book.rules) >= self.max_rules:
                break
            cands = self.proposer.propose(self.domain, book, train, seen, self.mdl_weight)
            best = None
            for cand in cands:
                try:
                    rule = LawRule(f"r{rnd}_{len(book.rules)+1}", cand["generator"], cand["expr"], cand.get("when", "true"), cand.get("hypothesis", ""), cand.get("source", "algebraic"))
                    comp = rule.compile(self.domain)
                except Exception as exc:
                    ledger.append({"round": rnd, "accepted": False, "stage": "syntax_or_eval", "reason": str(exc)})
                    continue
                if comp["signature"] in seen:
                    continue
                seen.add(comp["signature"])
                cb = book.append(rule)
                if not audit_law_book(cb.to_json_dict())["ok"]:
                    ledger.append({"round": rnd, "accepted": False, "stage": "audit"})
                    continue
                ctr = self._eval_split(cb, train)
                cho = self._eval_split(cb, holdout)
                tr_gain = tr_ev["mean_loss"] - ctr["mean_loss"]
                ho_gain = ho_ev["mean_loss"] - cho["mean_loss"]
                if tr_gain < self.min_gain + self.mdl_weight * comp["complexity"]:
                    ledger.append({"round": rnd, "accepted": False, "stage": "train_mdl", "train_gain": tr_gain})
                    continue
                if holdout and ho_gain <= 0.0:
                    ledger.append({"round": rnd, "accepted": False, "stage": "holdout", "holdout_gain": ho_gain})
                    continue
                ok_tr, fail_tr = self._run_falsifiers(cb, train, ctr)
                ok_ho, fail_ho = self._run_falsifiers(cb, holdout, cho) if holdout else (True, [])
                if not (ok_tr and ok_ho):
                    ledger.append({"round": rnd, "accepted": False, "stage": "falsifier", "failed": sorted(set(fail_tr + fail_ho))})
                    continue
                score = tr_gain - self.mdl_weight * comp["complexity"]
                ledger.append({"round": rnd, "accepted": True, "stage": "promoted", "rule": rule.to_json_dict()})
                if best is None or score > best[0]:
                    best = (score, cb, ctr, cho)
            if best is None:
                break
            _, book, tr_ev, ho_ev = best

        final_book = LawBook.from_json_dict(book.to_json_dict())
        return {
            "law_book": final_book,
            "baseline": baseline,
            "final": {"train_loss": tr_ev["mean_loss"], "holdout_loss": ho_ev["mean_loss"]},
            "ledger": ledger,
        }
