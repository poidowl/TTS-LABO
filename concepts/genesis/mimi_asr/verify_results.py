"""Verify the records without loading models, audio, or non-standard packages."""
import csv
import hashlib
from pathlib import Path

from round03.summarize import summarize

ROOT = Path(__file__).resolve().parent
SECOND = ROOT / "round02"
THIRD = ROOT / "round03"


def verify_hashes(path, root, skip_first=False):
    lines = path.read_text(encoding="utf8").splitlines()[int(skip_first):]
    for line in lines:
        expected, name = line.split("  ", 1)
        # The training artifacts listed in the freeze record stay private.
        if name in ("mix-motion.npz", "mix-second.npz"):
            continue
        if hashlib.sha256((root / name).read_bytes()).hexdigest() != expected:
            raise ValueError(f"File differs from record: {name}")


def read(path):
    with path.open(encoding="utf8", newline="") as f:
        return list(csv.DictReader(f))


def check():
    if not __debug__:
        raise RuntimeError("Run with assertions enabled")
    verify_hashes(SECOND / "selection.txt", SECOND, True)
    verify_hashes(THIRD / "SHA256SUMS", THIRD)
    verify_hashes(THIRD / "results/freeze.txt", THIRD, True)
    rows = read(THIRD / "results/scores.csv")
    totals = read(THIRD / "results/totals.csv")
    for row, recorded in zip(summarize(rows), totals, strict=True):
        assert {k: str(row.get(k, "")) for k in recorded} == recorded, row
    methods = {"base": "stock", "base-t-pause": "base120",
               "HuBERT": "HuBERT", "Whisper+G2P": "Whisper"}
    panels = {"new1": "j2", "new4": "v2"}
    indexed = {(r["panel"], r["clip"], r["method"]): r for r in rows}
    matched = set()
    for old in read(SECOND / "scores.csv"):
        if old["panel"] not in panels or old["method"] not in methods:
            continue
        key = (panels[old["panel"]], old["clip"], methods[old["method"]])
        for field in ("ref", "errors", "S", "D", "I", "kana", "kana_errors"):
            assert old[field] == indexed[key][field], (key, field)
        matched.add(key)
    assert len(matched) == 40 * len(methods)
    for k, n in {"j3": 24, "cv3": 24, "v3": 24, "noise": 24,
                 "controls": 4, "j2": 24, "v2": 16, "all72": 72}.items():
        panel = [t for t in totals if t["panel"] == k]
        assert panel and all(int(t["n"]) == n for t in panel), k
    print(f"Verified {len(rows)} score rows, {len(totals)} totals, "
          f"and {len(matched)} shared observations.")


if __name__ == "__main__":
    check()
