from summary import *


def main():
    rows = []
    tab = []
    for g in ["cv5", "cv4"] + OLD:
        if not Path("preds/" + g + "-hits.json").exists():
            continue
        out = read("preds/" + g + "-hits.json")
        path = Path("reserved/cv5") if g == "cv5" else panel(g)
        targets = read(path / "phones.json")
        for j, (name, pred) in enumerate(zip(sorted(targets), out, strict=True)):
            label = targets[name]
            for tag, y in pred.items():
                e, s, d, i = edits(label, y)
                rows.append(
                    dict(
                        group=g,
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
        tab += summarize(rows, [g], g)
    if len(tab) == 15:
        tab += summarize(rows, OLD, "old72")
    save("hits-paired.csv", rows)
    save("hits-totals.csv", tab)
    for g in ["cv5", "cv4"]:

        def vec(k, j):
            return np.array(
                [r[j] for r in rows if r["group"] == g and r["method"] == k]
            )

        n = vec("R3", "length")
        if not len(n):
            continue
        ix = np.random.default_rng(20261229).integers(len(n), size=(20000, len(n)))
        for met in ["matches", "errors"]:
            for k in ["R4", "hits"]:
                dif = vec(k, met) - vec("R3", met)
                print(
                    g,
                    k,
                    met,
                    "against R3",
                    sum(dif > 0),
                    sum(dif == 0),
                    sum(dif < 0),
                    "95% delta (pp)",
                    np.quantile(
                        100 * dif[ix].sum(axis=1) / n[ix].sum(axis=1), [0.025, 0.975]
                    ),
                )


if __name__ == "__main__":
    main()
