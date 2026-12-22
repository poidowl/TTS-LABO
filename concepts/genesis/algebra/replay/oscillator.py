"""Post-audit measurement of the DM02 oscillator. No edit of the archived codec."""

import argparse
import json
import os
import subprocess
from pathlib import Path

import numpy as np
from audit import digest
from io_local import fresh, load_wav, read, save
from replay.limits import audit_bytes

HERE = Path(__file__).resolve().parent


def run_one(data, mode):
    result = subprocess.check_output(["node", str(HERE / "process.mjs"), mode], input=data)
    data, buf = result.split(b"\n", 1)
    info = json.loads(data)
    pcm = np.frombuffer(buf, dtype="<f4")
    if len(pcm) != len(info["osc"]) * 480:
        raise ValueError("Instrument and PCM length mismatch")
    return info, pcm


def first(a, b):
    ids = np.flatnonzero(np.asarray(a) != np.asarray(b))
    return int(ids[0]) if len(ids) else None


def inspect(folder, out):
    report = read(folder / "review.json")
    n = report["counts"]["all"]["hops"]
    selected = np.zeros(n, bool)
    for pt in report["points"]:
        selected[pt["i"]] = True
    codes = {}
    for tag in ("neon", "cap"):
        f = folder / (tag + ".dm02")
        if digest(f) != report["paths"][f.name]:
            raise ValueError("The edited score has changed")
        codes[tag] = f.read_bytes()
    changes = audit_bytes(codes["neon"], codes["cap"], selected)
    if changes != report["changes"]:
        raise ValueError("Change count")
    results = dict(
        origin=report["origin"],
        review=digest(folder / "review.json"),
        taps=digest(HERE / "taps.mjs"),
        runner=digest(HERE / "process.mjs"),
        modes={},
    )
    for mode in ["full", "no-edge"]:
        a, x = run_one(codes["neon"], mode)
        b, y = run_one(codes["cap"], mode)
        if mode == "full":
            for name, t in [("neon", x), ("cap", y)]:
                # Stored PCM is rounded to nearest, ties to even. Do not
                # silently equate two outputs merely because the score matches.
                ref = load_wav(folder / (name + ".wav"))
                if not np.array_equal(np.rint(t.astype(float) * 32768), ref * 32768):
                    raise ValueError("Changed PCM16 after observing oscillator")
        if a["voiced"] != b["voiced"]:
            raise ValueError("Unexpected change of voicing")
        rms = np.sqrt(np.mean((x.astype(float) - y).reshape(-1, 480) ** 2, axis=1))
        if mode == "full" and not np.array_equal(rms, np.array(report["rms"])):
            raise ValueError("Waveform differences have changed")
        times = {
            k: first(a[k], b[k]) for k in ("smooth", "reshape", "target", "osc", "angle", "draws")
        }
        times["pcm"] = first(x, y)
        times["edit"] = first(selected, np.zeros(n, bool))
        diff = [i for i, (v, w) in enumerate(zip(a["angle"], b["angle"], strict=True)) if v != w]
        if any(
            v is None and w is not None or v is not None and w is None
            for v, w in zip(a["angle"], b["angle"], strict=True)
        ):
            raise ValueError("Unvoiced OLA positions changed")
        evidence = dict(
            first=times,
            neon_width=a["width"],
            cap_width=b["width"],
            rescue=[a["rescue"], b["rescue"]],
            angles_changed=len(diff),
            angles=sum(v is not None for v in a["angle"]),
            edited_hz=[float(np.median(np.asarray(q["osc"])[selected])) for q in (a, b)]
            if selected.any()
            else None,
        )
        results["modes"][mode] = dict(evidence=evidence, neon=a, cap=b, rms=rms.tolist())
        print(folder.name, mode, evidence, flush=True)
    save(out / (folder.name + ".json"), results)


if __name__ == "__main__":
    os.umask(0o077)
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("folder", type=Path)
    cli.add_argument("out", type=Path)
    args = cli.parse_args()
    out = fresh(args.out)
    for part in ("holdout", "train"):
        if (args.folder / part / "review.json").exists():
            inspect(args.folder / part, out)
