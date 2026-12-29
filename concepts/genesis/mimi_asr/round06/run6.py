"""Use the same WAV-only run protocol and edit definitions as R5."""

import argparse
import json
import os
from pathlib import Path

from listen6 import PLANS, Reader6
from run_panel import DEV, run, validate
from score5 import export

SPEC = Path(__file__).resolve().with_name("freeze.json")

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("work", type=Path)
    sub = parser.add_subparsers(required=True, dest="action")
    sub.add_parser("listen").add_argument("groups", nargs="+")
    sub.add_parser("score")
    args = parser.parse_args()
    os.umask(0o077)
    spec = json.loads(SPEC.read_text())
    base = args.work
    groups = [spec["benchmark"], *DEV, *spec["diagnostics"]]
    if args.action == "listen":
        reader = Reader6(base / "r5/boundary.npz", base / "r6")
        validate(reader, SPEC)
        dest = base / "pred6"
        dest.mkdir(parents=True, exist_ok=True)
        for group in args.groups:
            if group not in groups:
                parser.error("group outside the plan")
            run(reader, list(PLANS), base / "panels", dest, group)
    else:
        export(base / "panels", base / "pred6", base / "results6", groups, spec)
