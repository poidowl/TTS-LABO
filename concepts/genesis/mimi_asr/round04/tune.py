"""No test results, reference text or speaker ID used to decode."""

from loop4 import *
from itertools import product
import csv


def combine(cc, w):
    vals = [z for z in w if w[z]]
    return [
        sum(x * w[k] for x, k in zip(seq, vals))
        for seq in zip(*(cc[k] for k in vals), strict=True)
    ]


def tune(wide):
    tag = "new" if wide else "same"
    m0 = "large" if wide else "motion"
    pack = load(path_model(m0))
    m = model_of(pack)
    lm = pack["lm"] if wide else lm0()
    c = {
        name: costs(name)
        for name in ["motion", "second", "power", "log"] + (["large"] if wide else [])
    }
    check = {g: refs(g) for g in DEV}
    refs_all = sum(check.values(), [])
    totals = [sum(map(len, check[g])) for g in DEV]
    print("ref", totals, flush=True)
    if not wide:
        for idx in [0, 7, 13, 19, 35]:
            cost = c["motion"][idx] / 6
            assert decode(m, cost) == tokens(r.decode(m, cost))
    trials = []

    def trial(w, par):
        m2 = settings(m, *par)
        C = combine(c, w)
        hypo = [decide(z, m2, lm) for z in C]
        err = [edit(t, h) for t, h in zip(refs_all, hypo, strict=True)]
        panel = np.split(err, np.cumsum([len(v) for v in check.values()])[:-1])
        res = dict(
            weights=w, par=par, dev_errors=sum(err), panels=[int(sum(q)) for q in panel]
        )
        trials.append(res)
        return res

    def best():
        q = min(trials, key=lambda r: r["dev_errors"])
        print(len(trials), q, flush=True)
        return q

    base = [6, 0, 1.0, 1.0, 0.0]
    allw = (
        [
            {m0: 1},
            {m0: 0.75, "motion": 0.25},
            {m0: 0.5, "second": 0.5},
            {m0: 0.5, "motion": 0.3, "power": 0.2},
            {m0: 0.6, "motion": 0.2, "log": 0.2},
        ]
        if wide
        else [
            {"motion": 1},
            {"second": 1},
            {"power": 1},
            {"log": 1},
            {"motion": 0.5, "second": 0.5},
            {"motion": 0.4, "second": 0.3, "power": 0.3},
            {"motion": 0.4, "second": 0.3, "log": 0.3},
        ]
    )
    for w in allw:
        trial(w, base)
    print("unmodified", trials[0], flush=True)
    w = best()["weights"]
    for T, bias in product([4, 6, 8, 10], [-0.5, 0.25, 1.0, 1.75]):
        trial(w, [T, bias, 1.0, 1.0, 0.0])
    par = best()["par"]
    for scale, dur in product([0.6, 1.0, 1.5, 2.0], [0.4, 0.7, 1, 1.3]):
        trial(w, par[:2] + [scale, dur, 0.0])
    par = best()["par"]
    for tri in [0.35, 0.7, 1]:
        trial(w, par[:4] + [tri])
    par = best()["par"]
    for w in allw:
        trial(w, par)
    q = best()
    for T, bias in [(-1, 0), (1, 0), (0, -0.35), (0, 0.35)]:
        trial(q["weights"], [q["par"][0] + T, q["par"][1] + bias] + q["par"][2:])
    q = best()
    Path(tag + "-grid.json").write_text(json.dumps(trials))
    Path(tag + "-selected.json").write_text(json.dumps(q))


if __name__ == "__main__":
    tune(sys.argv[1] == "new")
