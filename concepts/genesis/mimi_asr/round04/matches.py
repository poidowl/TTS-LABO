"""Maximize matching phones on dev with no additional insertions, missed phones or total errors vs R3."""

from tune import *
from summary import edits
import hashlib

grid = list(read("new-grid.json")) + list(read("same-grid.json"))
sets = [(e["weights"], e["par"]) for e in grid]
large = load("large.npz")
m = model_of(large)
lm = large["lm"]
cc = {k: costs(k) for k in ["motion", "second", "power", "log", "large"]}
b = model_of(load("../mix-motion.npz"))
refs_all = sum([refs(g) for g in DEV], [])


def evaluate(w, par, model=m):
    conf = settings(model, *par)
    es = np.array(
        [
            edits(ref, decide(z, conf, lm))
            for ref, z in zip(refs_all, combine(cc, w), strict=True)
        ]
    ).sum(axis=0)
    vals = {k: int(v) for k, v in zip(["errors", "S", "D", "I"], es)}
    return dict(
        weights=w,
        par=par,
        **vals,
        matches=sum(map(len, refs_all)) - vals["S"] - vals["D"],
    )


base = evaluate({"motion": 1}, [6, 0, 1, 1, 0], b)
print("R3", base, flush=True)


def allowed(q):
    return q["I"] <= base["I"] and q["D"] <= base["D"] and q["errors"] <= base["errors"]


def pick(xx):
    return min(
        [q for q in xx if allowed(q)], key=lambda x: (-x["matches"], x["errors"])
    )


trials = []
for w in [
    {"large": 1},
    {"large": 0.6, "motion": 0.2, "log": 0.2},
    {"large": 0.5, "second": 0.5},
]:
    for T, i in [(4, 0), (5, 0), (6, 0), (5, 0.5), (6, 0.5), (7, 0), (5, -0.5)]:
        trials.append(evaluate(w, [T, i, 1.0, 1.0, 0]))
print("top", pick(trials), flush=True)
for q in sorted(
    [x for x in trials if allowed(x)], key=lambda x: (-x["matches"], x["errors"])
)[:4]:
    for tri in [0.6, 1.0]:
        trials.append(evaluate(q["weights"], q["par"][:4] + [tri]))
q = pick(trials)
print("top2", q, flush=True)
for di in [-0.4, -0.2, 0.2, 0.4]:
    p = q["par"].copy()
    p[1] += di
    trials.append(evaluate(q["weights"], p))
q = pick(trials)
print("best", q, flush=True)
Path("hits-grid.json").write_text(json.dumps([base] + trials))
Path("hits-selected.json").write_text(json.dumps(q))
