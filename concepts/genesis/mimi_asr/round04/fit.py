"""From independent 3-phase alignments to a phone-only model. Use bounded-memory LDA."""

from mixtures import *
from features import load_manifest
import phone_lm
from pathlib import Path
import hashlib, wave, resource


def samples():
    before = Path("..")
    timed = list(load_manifest(before / "s480"))
    train0 = [before / "feat/s480" / f"{i}.npz" for i in range(480)]
    seg = [spans(rec, load(p)) for rec, p in zip(timed, train0, strict=True)]
    return train0 + [
        before / "feat/cvtrain" / f"{i}.npz" for i in range(600)
    ], seg + read("../alignment2.json")


def check():
    import re

    def norm(s):
        return re.sub(r"\W", "", s)

    def gather(root):
        return [read(Path(root) / k) for k in ["phones.json", "references.json"]]

    q, w = gather("train")
    assert len(q) == len(w) == 2400
    for p in [
        "../accuracy4-fresh/cvdev",
        "../accuracy4-fresh/cv4",
        "../cvtrain",
        "../cv3",
    ]:
        q1, w1 = gather(p)
        assert not {tuple(v) for v in q.values()} & {tuple(v) for v in q1.values()}
        assert not {v["sha256"] for v in w.values()} & {
            v["sha256"] for v in w1.values()
        }
        assert not {norm(v["text"]) for v in w.values()} & {
            norm(v["text"]) for v in w1.values()
        }
    for p in ["dev", "multi", "j2", "j3", "v2", "v3", "fresh", "confirm"]:
        q1 = read(Path("..", p, "phones.json"))
        assert not {tuple(v) for v in q.values()} & {tuple(v) for v in q1.values()}


def fit(limit=16, dim=54):
    t = time.time()
    check()
    files, seg = samples()
    files.extend(Path("more", str(i) + ".npz") for i in range(2400))
    seg.extend(read("extra.json"))
    original = load("../mix-motion.npz")
    assert len(files) == len(seg) == 3480
    m = grammar(seg)
    assert list(m.labels) == original["labels"].tolist()
    y = np.concatenate(states(seg, m.labels))
    k = len(m.labels) * 3
    d = 291
    xy = np.zeros((k, d))
    xx = np.zeros((d, d))

    def stream():
        for p, row in zip(files, seg, strict=True):
            yield stack(load(p), "motion")[: row[-1][2]]

    saved = np.memmap("x.f32", mode="w+", dtype=np.float32, shape=(len(y), d))
    i = 0
    for h in stream():
        saved[i : i + len(h)] = h
        i += len(h)
    assert i == len(y)
    print("features", i, round(time.time() - t, 2), flush=True)
    for i in range(0, len(y), 2048):
        x = saved[i : i + 2048].astype("d")
        ids = y[i : i + len(x)]
        xx += x.T @ x
        np.add.at(xy, ids, x)
    cnt = np.bincount(y, minlength=k)
    centre = xy.sum(0) / len(y)
    cov = xx / len(y) - np.outer(centre, centre)
    mu = xy / cnt.clip(1)[:, None] - centre
    between = (mu.T * cnt) @ mu / len(y)
    total = cov + 0.007 * np.diag(cov.diagonal().clip(1e-10))
    val, vec = eigh(between, total)
    proj = vec[:, -dim:][:, ::-1]
    u = np.empty((len(y), dim), "f")
    for i in range(0, len(y), 4096):
        h = saved[i : i + 4096]
        u[i : i + len(h)] = (h - centre) @ proj
    del saved
    print("project", round(time.time() - t, 2), flush=True)
    mu, p, det = gaussian(u, y, k, 40, 0.03)
    pack = dict(
        center=centre,
        A=proj,
        mu=mu,
        p=p,
        det=det,
        kind=np.array("motion"),
        labels=np.array(m.labels),
        trans=m.transitions,
        dur=m.durations,
    )
    model = fitmix(pack, u, y, limit)
    model["lm"] = phone_lm.learn(seg, m.labels)
    np.savez("large.npz", **model)
    print(
        len(files),
        len(model["mu"]),
        bytes_in(model),
        time.time() - t,
        resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
        flush=True,
    )


if __name__ == "__main__":
    fit()
