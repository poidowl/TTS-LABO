"""Count logical tensor elements by storage width in the exact Japanese TZF7 and NPZ files."""

import argparse
import csv
import io
import math
import struct
from collections import Counter
from pathlib import Path

import numpy as np

from table_size import digest
from tables import tables


def tzf7(raw):
    """Read storage metadata only, as in TinyASR src/model.rs parse_cursor."""
    stream = io.BytesIO(raw)
    if stream.read(4) != b"TZF7":
        raise ValueError("expected TZF7")

    def number(fmt="I"):
        return struct.unpack("<" + fmt, stream.read(struct.calcsize("<" + fmt)))[0]

    def skip(n):
        if stream.seek(n, 1) > len(raw):
            raise ValueError("truncated file")

    def string():
        skip(number("H"))

    def align():
        skip(-stream.tell() % 4)

    for _ in range(number()):
        string()
        skip(4)
    for _ in range(number()):
        string()
        string()
    counts = Counter()
    for _ in range(number()):
        string()
        quantized = number("B")
        dims = [number() for _ in range(number("B"))]
        n = math.prod(dims)
        if quantized == 0:
            align()
            skip(n * 4)
            counts["float32"] += n
        else:
            bits, group, kind = number("B"), number(), number("B")
            if bits not in (4, 8) or group < 1 or n == 0:
                raise ValueError("unknown format")
            blocks = dims[0] * math.ceil(n // dims[0] / group)
            align()
            skip((bits * blocks * group + 7) // 8)
            align()
            skip(blocks * (2 if kind == 1 else 4))
            counts["int" + str(bits)] += n
    pieces = number()
    for _ in range(pieces):
        string()
    if stream.tell() != len(raw):
        raise ValueError("leftover bytes")
    return counts, pieces


def inventory(r3, work, tiny):
    with Path(__file__).with_name("table-sizes.csv").open() as f:
        rawsha = {r["part"]: r["sha256"] for r in csv.DictReader(f)}
    m = Counter()
    for name, (path, h) in tables(r3, work).items():
        data = path.read_bytes()
        if digest(data) != h or rawsha[name] != h:
            raise ValueError("different MIMI tables")
        with np.load(io.BytesIO(data), allow_pickle=False) as z:
            for key in z.files:
                a = z[key]
                if a.dtype.kind in "fiub":
                    m[str(a.dtype)] += a.size
    raw = (tiny / "models/ja.tzf").read_bytes()
    if digest(raw) != rawsha["ja.tzf"]:
        raise ValueError("different model")
    a, pieces = tzf7(raw)
    for k, v in [("MIMI", m), ("TinyASR", a)]:
        print(k, sum(v.values()), dict(v))
    print("pieces", pieces)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    for key in ("r3", "work", "tiny"):
        cli.add_argument(key, type=Path)
    args = cli.parse_args()
    inventory(args.r3, args.work, args.tiny)
