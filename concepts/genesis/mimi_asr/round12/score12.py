"""Join the locked audio predictions with references and export counts only."""

import argparse
from pathlib import Path

import score10
import verify12

if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("work", type=Path)
    args = p.parse_args()
    score10.export(
        args.work,
        args.work / "results12",
        verify12.design(),
        "pred12",
        "round11",
        verify12.sources,
    )
