"""Test only the frozen choices. No references loaded during decoding."""

from loop4 import *


def test(groups):
    choices = read("freeze.json")["config"]
    choices["hits"] = read("hits-selected.json")
    names = ("R3", "R4", "hits")
    packs = {
        name: load(path_model(name))
        for name in sorted(set(k for n in names for k in choices[n]["weights"]))
    }
    cfg = {
        n: settings(
            model_of(packs["motion" if n == "R3" else "large"]), *choices[n]["par"]
        )
        for n in names
    }
    for group in groups:
        root = Path("reserved", group) if group == "cv5" else panel(group)
        paths = sorted((root / "wavs").glob("*.wav"))
        assert paths
        y = []
        for f in paths:
            feat = features(f)
            if low(feat):
                y.append({n: [] for n in names})
                continue
            cc = {k: emit(mixcost(feat, p)) for k, p in packs.items()}
            hyp = {}
            for n in names:
                cost = sum(cc[k] * w for k, w in choices[n]["weights"].items())
                hyp[n] = decide(cost, cfg[n], packs["large"]["lm"])
            y.append(hyp)
        if group != "cv5":
            old = read("preds/" + group + ".json")
            for p, q in zip(old, y, strict=True):
                assert p["R3"] == q["R3"] and p["R4"] == q["R4"]
        Path("preds", group + "-hits.json").write_text(json.dumps(y))
        print(group, len(y), flush=True)


if __name__ == "__main__":
    test(sys.argv[1:])
