"""Measure file sizes. Local experiment in byte-identical storage for MIMI's four large matrices."""

import argparse
import csv
import gzip
import hashlib
import io
import struct
import sys
import zipfile
from pathlib import Path

import numpy as np

# This experiment operates only on four known, stored NPY members of local NPZ files.
# Keep all zip fields, NPY headers and other members verbatim. No float computation.
MEMBERS = {"large": "p.npy", "motion": "p.npy", "log": "p.npy", "boundary": "inv.npy"}
HEADER = struct.Struct("<4sQII")
MAGIC = b"MMX1"


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def shuffle(a):
    return np.ascontiguousarray(a, dtype="<u8").view("u1").reshape(-1, 8).T.tobytes()


def unshuffle(b):
    return np.frombuffer(b, "u1").reshape(8, -1).T.copy().view("<u8").ravel()


def encode(raw, member):
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        meta = z.getinfo(member)
        if meta.compress_type != zipfile.ZIP_STORED:
            raise ValueError("expected a stored NPY")
        values = np.load(io.BytesIO(z.read(member)), allow_pickle=False)
    if values.dtype.str != "<f8" or values.ndim != 3 or not values.flags.c_contiguous:
        raise ValueError("expected C-order binary64 stack")
    n, d, w = values.shape
    if w != d or n < 1 or d < 1 or d > 1024:
        raise ValueError("not square")
    namesize, extra = struct.unpack_from("<HH", raw, meta.header_offset + 26)
    start = meta.header_offset + 30 + namesize + extra + meta.file_size - values.nbytes
    end = start + values.nbytes
    if start < 0 or raw[start:end] != values.tobytes():
        raise ValueError("wrong raw offset")
    i, j = np.triu_indices(d, 1)
    a = values.view("<u8")
    upper = a[:, i, j]
    residual = upper ^ a[:, j, i]
    diag = a.diagonal(axis1=1, axis2=2)
    return b"".join(
        [
            HEADER.pack(MAGIC, start, n, d),
            raw[:start],
            shuffle(diag),
            shuffle(upper),
            shuffle(residual),
            raw[end:],
        ]
    )


def decode(buf):
    if len(buf) < HEADER.size:
        raise ValueError("short input")
    magic, start, n, d = HEADER.unpack_from(buf)
    s = HEADER.size + start
    stop = s + 8 * n * d * d
    if magic != MAGIC or n < 1 or d < 1 or stop > len(buf) or d > 1024:
        raise ValueError("invalid header")
    mid = s + 8 * n * d
    split = (mid + stop) // 2
    a = np.empty((n, d, d), dtype="<u8")
    i, j = np.triu_indices(d, 1)
    idx = np.arange(d)
    a[:, idx, idx] = unshuffle(buf[s:mid]).reshape(n, d)
    upper = unshuffle(buf[mid:split]).reshape(n, len(i))
    a[:, i, j] = upper
    a[:, j, i] = upper ^ unshuffle(buf[split:stop]).reshape(n, len(i))
    return b"".join([buf[HEADER.size : s], a.tobytes(), buf[stop:]])


def gz(raw):
    return gzip.compress(raw, compresslevel=9, mtime=0)


def measure(label, name, raw, dist):
    if label == "TinyASR" and gzip.decompress(dist) != raw:
        raise ValueError("wrong TinyASR archive")
    standard = gz(raw)
    if name in MEMBERS:
        packed = gz(encode(raw, MEMBERS[name]))
        restored = decode(gzip.decompress(packed))
    else:
        packed = standard
        restored = gzip.decompress(standard)
    if restored != raw:
        raise ValueError("not a lossless round trip")
    return {
        "model": label,
        "part": name,
        "disk": len(raw),
        "gzip9": len(standard),
        "matrix_gzip9": len(packed),
        "as_supplied": len(dist),
        "byte_identical": 1,
        "sha256": digest(raw),
        "supplied_sha256": digest(dist),
    }


def run(r3, work, tiny):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
    import hear

    files = hear.required(r3, work, "R13")
    if files != hear.required(r3, work, "R17"):
        raise ValueError("table sets changed")
    hear.checked(files)
    for name, (path, expected) in files.items():
        raw = path.read_bytes()
        if digest(raw) != expected:
            raise ValueError("table changed")
        yield measure("MIMI", name, raw, raw)
    for name in ("ja.tzf", "silero_vad.onnx"):
        p = tiny / "models" / name
        yield measure(
            "TinyASR", name, p.read_bytes(), (p.parent / (name + ".gz")).read_bytes()
        )


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    for k in ("r3", "work", "tiny", "out"):
        cli.add_argument(k, type=Path)
    args = cli.parse_args()
    rows = list(run(args.r3, args.work, args.tiny))
    with args.out.open("x", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)
    for m in ["MIMI", "TinyASR"]:
        print(
            m,
            {
                k: sum(r[k] for r in rows if r["model"] == m)
                for k in ["as_supplied", "disk", "gzip9", "matrix_gzip9"]
            },
        )
