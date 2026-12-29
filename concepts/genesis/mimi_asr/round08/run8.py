"""Run the preregistered comparison. No references enter the prediction step."""

import argparse
import os
from pathlib import Path

from listen8 import HERE, Reader8
from run7 import DEV, PARTS, run
from run_panel import validate

if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("work", type=Path)
    parser.add_argument("parts", nargs="+", choices=DEV + PARTS)
    args = parser.parse_args()
    engine = Reader8(args.work)
    validate(engine, HERE / "freeze.json")
    for p in args.parts:
        run(engine, args.work, p, "pred8")
