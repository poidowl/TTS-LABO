"""Generate target hypotheses from WAV alone after freezing the two selected settings."""

from loop4 import *
import json, resource


def freeze():
    same, new = [read(k + "-selected.json") for k in ("same", "new")]
    fixed = dict(weights={"motion": 1}, par=[6, 0, 1, 1, 0])
    conf = {
        "R3": fixed,
        "same": same,
        "large_raw": dict(weights={"large": 1}, par=fixed["par"]),
        "R4": new,
        "R4_pair": dict(weights=new["weights"], par=new["par"][:4] + [0]),
        "R4_flat": dict(weights=new["weights"], par=fixed["par"]),
    }
    if not new["par"][4]:
        conf["R4_three"] = dict(weights=new["weights"], par=new["par"][:4] + [1])
    tags = sorted({k for item in conf.values() for k in item["weights"]})
    out = dict(
        config=conf,
        primary="R4",
        test="cv4",
        old=OLD,
        models={
            x: hashlib.sha256(path_model(x).read_bytes()).hexdigest() for x in tags
        },
    )
    path = Path("freeze.json")
    if path.exists():
        assert read(path) == out
    else:
        path.write_text(json.dumps(out, indent=2))
    return out


def run(groups):
    doc = freeze()
    conf = doc["config"]
    pack = {x: load(path_model(x)) for x in doc["models"]}
    m0 = model_of(pack["motion"])
    m1 = model_of(pack["large"])
    assert all(model_of(p).labels == m0.labels for p in pack.values())
    for k, p in conf.items():
        m = m0 if k in ("R3", "same") else m1
        p["slot"] = settings(m, *p["par"])
    lm = lm0()
    Path("preds").mkdir(exist_ok=True)
    lib()
    phone_lm._decoder()
    for g in groups:
        start = time.time()
        records = []
        for i, f in enumerate(data(g)):
            cache = {}
            if low(f):
                records.append({k: [] for k in conf})
                continue
            for name, p in pack.items():
                cache[name] = emit(mixcost(f, p))
            h = {}
            for k, v in conf.items():
                if g in OLD and k not in ("R3", "same", "R4"):
                    continue
                c = sum(cache[name] * w for name, w in v["weights"].items())
                h[k] = decide(
                    c, v["slot"], lm if k in ("R3", "same") else pack["large"]["lm"]
                )
            records.append(h)
        if g in OLD:
            baseline = read(Path("..") / (g + "-mix-motion.json"))
            assert [r["R3"] for r in records] == [
                [s for s in baseline[k]["hyp"] if s != "_"] for k in sorted(baseline)
            ]
        Path("preds", g + ".json").write_text(json.dumps(records))
        print(
            g,
            len(records),
            time.time() - start,
            resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
            flush=True,
        )


if __name__ == "__main__":
    run(sys.argv[1:] or ["cv4"] + OLD)
