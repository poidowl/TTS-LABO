"""Reproduce every aggregate from anonymous edit counts without training files."""

import argparse
import json
from pathlib import Path

import verify9
import verify10
import verify11

HERE = Path(__file__).resolve().parent


def design():
    return json.loads((HERE / "freeze.json").read_text())


def sources():
    verify11.sources()
    verify9.sources(HERE, design())


def verify(directory):
    verify10.verify(directory, design(), "round11", sources)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("directory", type=Path, nargs="?", default=HERE / "results")
    verify(p.parse_args().directory)
