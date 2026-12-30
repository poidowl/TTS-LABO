"""A local reversible pack. The expected SHA-256s come from the published study."""

import argparse
import gzip
from pathlib import Path

from table_size import MEMBERS, decode, digest, encode, gz


def transform(data, name, unpack):
    if unpack:
        raw = gzip.decompress(data)
        return decode(raw) if name in MEMBERS else raw
    return gz(encode(data, MEMBERS[name]) if name in MEMBERS else data)


def tables(r3, work):
    import sys

    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
    import hear

    files = hear.required(r3, work, "R13")
    if files != hear.required(r3, work, "R17"):
        raise ValueError("unexpected file sets")
    return files


def pack(r3, work, dest):
    files = tables(r3, work)
    dest.mkdir(parents=True, exist_ok=False, mode=0o700)
    for name, (path, h) in files.items():
        raw = path.read_bytes()
        if digest(raw) != h:
            raise ValueError("different table " + name)
        data = transform(raw, name, False)
        if transform(data, name, True) != raw:
            raise ValueError("round trip mismatch")
        with (dest / (name + ".gz")).open("xb") as f:
            f.write(data)


def unpack(src, dest):
    files = tables(dest / "r3", dest / "work")
    if {p.name for p in src.iterdir()} != {k + ".gz" for k in files}:
        raise ValueError("incomplete or unexpected parts")
    dest.mkdir(parents=True, exist_ok=False, mode=0o700)
    for name, (out, h) in files.items():
        f = src / (name + ".gz")
        raw = transform(f.read_bytes(), name, True)
        if digest(raw) != h:
            raise ValueError("restored table changed " + name)
        out.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        with out.open("xb") as writer:
            writer.write(raw)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    sub = ap.add_subparsers(required=True)
    for action, args in [(pack, ("r3", "work", "dest")), (unpack, ("src", "dest"))]:
        command = sub.add_parser(action.__name__)
        for k in args:
            command.add_argument(k, type=Path)
        command.set_defaults(action=action)
    kw = vars(ap.parse_args())
    kw.pop("action")(**kw)
