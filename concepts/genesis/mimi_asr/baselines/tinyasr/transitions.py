"""Post-hoc clean to +10 dB changes where rival readings stay stable.

All recognizers are scored against the same script reading. A reference position
gets one vote even if there are many minimum-edit alignments. Insertions have
no reference position. Counts are diagnostic, not a new error rate.
"""

import argparse
import json
from collections import Counter, defaultdict
from pathlib import Path

from pair import HERE, ROOT, SCRIPTS, load, read_csv, reading, require, sha

# isort: split
from overlap import outcomes
from score import edits, fold
from stats5 import write_csv

RIVALS = ("HuBERT", "Whisper_retry", *SCRIPTS)
STATES = ("hit", "miss", "tie")


def archived(p, group, refs):
    rival = p.rivals / group
    hubert = load(rival / "ctc.json")
    retry = load(p.retry / group / "fallback.json")
    whisper = load(rival / "whisper.meta.json")
    require(
        sha(rival / "whisper.meta.json") == retry["meta_sha256"],
        "different retry inputs",
    )
    expected = {}
    for f in (
        HERE / "edits.csv",
        HERE.parent / f"{group}.csv",
        HERE.parent / f"{group}-retry.csv",
    ):
        for r in read_csv(f):
            if r["group"] == group:
                expected[int(r["clip"]), r["method"]] = tuple(
                    int(r[k])
                    for k in (("N", "E") if "N" in r else ("length", "errors"))
                    + ("S", "D", "I")
                )
    with (p.private / f"{group}.jsonl").open(encoding="utf8") as file:
        for i, (key, line) in enumerate(zip(sorted(refs), file, strict=True)):
            r = json.loads(line)
            a = load(p.pred13 / group / f"{i:04d}.json")
            wav = sha(
                (p.mixed if group == "mixed" else p.work / "reserve9/reserveC/wavs")
                / key
            )
            require(
                a["key"] == r["key"] == key
                and a["part"] == group
                and a["input"]
                == r["sha"]
                == wav
                == whisper["files"][key]["wav_sha256"]
                == retry["files"][key]["sha256"],
                "PCM mismatch",
            )
            require(tuple(r["pred"]) == SCRIPTS, "scripts")
            y = fold(refs[key])
            models = {
                "R13": fold(a["pred"]["R13"]),
                "HuBERT": fold(hubert[key]),
                "Whisper_retry": reading(retry["files"][key]["text"]),
                **{m: reading(t) for m, t in r["pred"].items()},
            }
            state = {}
            for m, b in models.items():
                dist, bits, symbols = outcomes(y, b)
                e = expected[i, m]
                require(
                    e[1] == dist and (len(y), *edits(y, b)) == e,
                    "mismatch to published row",
                )
                state[m] = bits, symbols
            yield {
                "i": i,
                "ref": y,
                "kind": a["kind"],
                "audio": wav,
                "source": a["source"],
                "mask": state,
            }


def summarize(clear, mixed):
    hist = defaultdict(Counter)
    examples = defaultdict(set)
    conf = Counter()
    clips = defaultdict(set)
    for x, y in zip(clear, mixed, strict=True):
        require(
            x["ref"] == y["ref"] and x["audio"] == y["source"] and x["i"] == y["i"],
            "not a pair",
        )
        for j, p in enumerate(x["ref"]):
            u, v = (int(t["mask"]["R13"][0][j]) for t in (x, y))
            stable = all(t["mask"][m][0][j] == 0 for t in (x, y) for m in RIVALS)
            groups = [("sample", "all")]
            if stable:
                groups.extend(
                    [("sample", "stable"), ("noise", y["kind"]), ("phone", p)]
                )
            for k in groups:
                hist[k][u, v] += 1
                examples[k, u, v].add(x["i"])
            if stable and (u, v) == (0, 1):
                symbol = y["mask"]["R13"][1][j]
                conf[p, symbol] += 1
                clips[p, symbol].add(x["i"])
    matrix = []
    for (kind, name), c in sorted(hist.items()):
        items = {
            a + "_" + b: c[i, j]
            for i, a in enumerate(STATES)
            for j, b in enumerate(STATES)
        }
        matrix.append(
            {
                "group": kind,
                "value": name,
                "positions": sum(c.values()),
                **items,
                "lost_clips": len(examples[(kind, name), 0, 1]),
                "gained_clips": len(examples[(kind, name), 1, 0]),
            }
        )
    errors = [
        {"ref": a, "out": b, "lost": n, "clips": len(clips[a, b])}
        for (a, b), n in sorted(conf.items())
    ]
    return matrix, errors


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("config", type=Path)
    cli.add_argument("out", type=Path)
    args = cli.parse_args()
    p = argparse.Namespace(**{k: Path(v) for k, v in load(args.config).items()})
    path = p.work / "reserve9/reserveC/phones.json"
    require(
        sha(path)
        == load(ROOT / "round09/reserves.json")["panels"]["reserveC"]["phones_sha256"],
        "reference mismatch",
    )
    refs = load(path)
    matrix, errors = summarize(*(archived(p, g, refs) for g in ("original", "mixed")))
    args.out.mkdir(exist_ok=True)
    write_csv(args.out / "transitions.csv", matrix)
    write_csv(args.out / "lost.csv", errors)


if __name__ == "__main__":
    main()
