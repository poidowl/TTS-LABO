"""Keep every non-OLA stem identical to cap. Force only the unvoiced phase inputs to match Neon."""

import argparse
import json
import os
import subprocess
from pathlib import Path

import numpy as np
from audit import digest
from io_local import fresh, load_wav, put_wav, read, save
from replay.limits import series

TOOL = Path(__file__).with_suffix(".mjs")


def control(root, report, out):
    paths = [root / (k + ".dm02") for k in ("neon", "cap")]
    if any(digest(f) != report["paths"][f.name] for f in paths):
        raise ValueError("Unknown scores")
    payload = subprocess.check_output(["node", str(TOOL), *map(str, paths)])
    line, buf = payload.split(b"\n", 1)
    meta = json.loads(line)
    n = report["counts"]["all"]["hops"]
    a, b, c = np.frombuffer(buf, dtype="<f4").reshape(3, n * 480)
    if not np.isfinite(c).all() or meta["changed"] != [p["i"] for p in report["points"]]:
        raise ValueError("Different intervention")
    for k, x in [("neon", a), ("cap", b)]:
        if not np.array_equal(
            np.rint(x.astype(float) * 32768), load_wav(root / (k + ".wav")) * 32768
        ):
            raise ValueError("Raw replay failed")
    if not np.array_equal(
        np.sqrt(np.mean((a.astype(float) - b).reshape(-1, 480) ** 2, axis=1)), report["rms"]
    ):
        raise ValueError("Raw waveform delta mismatch")
    path = out / "matched.wav"
    put_wav(path, c)
    meta.update(tool=digest(TOOL), saved=digest(path), review=digest(root / "review.json"))
    return meta, a, b, c


def measure(study, wav, folder, out):
    from measure import reopen
    from replay.limits import marked

    if digest(wav) != read(study / "plan.json")["wav_sha256"]:
        raise ValueError("Wrong reference")
    source = load_wav(wav)
    out = fresh(out)
    for part in ("holdout", "train"):
        root = folder / part
        if not (root / "review.json").exists():
            continue
        report = read(root / "review.json")
        if any(
            digest(study / part / file) != report["inputs"][file]
            for file in ("events.json", "frames.study.npz", "interval.json")
        ):
            raise ValueError("Use the corresponding study")
        dest = fresh(out / part)
        meta, a, b, c = control(root, report, dest)
        start = report["origin"] * 480
        mask = np.zeros(len(a) // 480, bool)
        mask[meta["changed"]] = True
        meta["bands"] = series(
            source[start : start + len(a)], a, c, mask, marked(reopen(study / part))
        )
        save(dest / "phase.json", meta)
        print(
            part,
            {
                k: meta[k]
                for k in ("angle_frames", "angle_changed", "bins", "bin_changed", "first_delta")
            },
            meta["bands"]["40"]["all"],
            flush=True,
        )


if __name__ == "__main__":
    os.umask(0o077)
    cli = argparse.ArgumentParser(description=__doc__)
    for k in ("study", "wav", "folder", "out"):
        cli.add_argument(k, type=Path)
    measure(**vars(cli.parse_args()))
