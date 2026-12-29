"""Score after the recognizers have finished. Only numeric counts are exported."""

from loop4 import *
import csv
from collections import Counter


def edits(ref, hyp):
    row = [(i, 0, 0, i) for i in range(len(hyp) + 1)]
    for i, x in enumerate(ref, 1):
        nxt = [(i, 0, i, 0)]
        for j, y in enumerate(hyp, 1):
            e, s, d, a = row[j - 1]
            sub = e + (x != y), s + (x != y), d, a
            e, s, d, a = row[j]
            delete = e + 1, s, d + 1, a
            e, s, d, a = nxt[-1]
            insert = e + 1, s, d, a + 1
            nxt.append(min(sub, delete, insert, key=lambda item: item[0]))
        row = nxt
    return row[-1]


def compare(group, out):
    a = refs(group)
    assert len(out) == len(a)
    if group == "cv4" and Path("cv4-ctc.json").exists():
        H = read("cv4-ctc.json")
        W = read("cv4-whisper.json") if Path("cv4-whisper.json").exists() else None
        if W:
            from score import phones, fold

            meta = read("cv4-whisper.meta.json")
            assert meta["decode"]["initial_prompt"] == None
        for file, r in zip(split(group), out, strict=True):
            r["HuBERT"] = H[file.name]
            if W:
                assert (
                    hashlib.sha256(file.read_bytes()).hexdigest()
                    == meta["files"][file.name]["wav_sha256"]
                )
                r["Whisper"] = fold(phones(W[file.name]))
    rows = []
    for j, (label, pred) in enumerate(zip(a, out)):
        for tag, y in pred.items():
            e, s, d, i = edits(label, y)
            rows.append(
                dict(
                    group=group,
                    clip=j,
                    method=tag,
                    length=len(label),
                    errors=e,
                    S=s,
                    D=d,
                    I=i,
                    matches=len(label) - s - d,
                )
            )
    return rows


def save(path, rows):
    with open(path, "w") as fp:
        w = csv.DictWriter(fp, fieldnames=list(rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def summarize(rows, groups, g):
    part = [r for r in rows if r["group"] in groups]

    def get(k):
        return [r for r in part if r["method"] == k]

    tab = []
    for name in dict.fromkeys(r["method"] for r in part):
        q = get(name)
        s = {
            k: sum(r[k] for r in q)
            for k in ["length", "errors", "S", "D", "I", "matches"]
        }
        W = np.array(
            [r["errors"] - o["errors"] for r, o in zip(q, get("R3"), strict=True)]
        )
        s["PER"] = round(100 * s["errors"] / s["length"], 3)
        s["match_percent"] = round(100 * s["matches"] / s["length"], 3)
        s.update(wins=sum(W < 0), ties=sum(W == 0), losses=sum(W > 0))
        tab.append(dict(group=g, method=name, **s))
        print(g, name, *s.values())
    return tab


if __name__ == "__main__":
    rows = []
    tabs = []
    for g in ["cv4"] + OLD:
        if Path("preds", g + ".json").exists():
            rows.extend(compare(g, read(Path("preds", g + ".json"))))
            tabs.extend(summarize(rows, [g], g))
    if all(Path("preds", g + ".json").exists() for g in OLD):
        tabs.extend(summarize(rows, OLD, "old72"))
    save("paired.csv", rows)
    save("totals.csv", tabs)

    def vec(k, j):
        return np.array(
            [r[j] for r in rows if r["group"] == "cv4" and r["method"] == k]
        )

    n = vec("R3", "length")
    ix = np.random.default_rng(20261229).integers(len(n), size=(20000, len(n)))
    for k in ["R4", "same", "R4_pair", "large_raw"]:
        dif = vec(k, "errors") - vec("R3", "errors")
        print(
            "paired bootstrap %pt",
            k,
            np.quantile(100 * dif[ix].sum(axis=1) / n[ix].sum(axis=1), [0.025, 0.975]),
        )
