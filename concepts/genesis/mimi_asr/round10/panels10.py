"""Run recognition on an anonymous reserve or an existing development panel.

Only the WAV directory is used during recognition. Reference validation and
the text-to-phone join happen separately, in the offline scorer.
"""

import argparse
import json
import os
import tempfile
import time
from pathlib import Path

import run7
from corrupt import assignments, save
from listen5 import digest
from pcm7 import precise
from run_panel import source, validate

HERE = Path(__file__).resolve().parent
RESERVES = json.loads((HERE.parent / "round09/reserves.json").read_text())["panels"]


def locate(panels, group):
    if group in RESERVES:
        return panels.parent / "reserve9" / group
    return source(panels, group)


def items(work, part, spec, tmp):
    if part in (*run7.DEV, "nonspeech"):
        yield from run7.items(work, part, spec, tmp)
        return
    name = spec["benchmark"]
    if part not in ("original", "mixed") or name not in RESERVES:
        raise ValueError("unknown panel")
    wavs = locate(work / "panels", name) / "wavs"
    paths = sorted(wavs.glob("*.wav"))
    if len(paths) != RESERVES[name]["clips"]:
        raise ValueError("bad WAV count")
    seed = spec["noise_seed"]
    kinds = assignments(len(paths), seed)
    for i, (path, kind) in enumerate(zip(paths, kinds, strict=True)):
        initial = digest(path)
        if part == "original":
            yield path.name, path, part, initial, initial
        else:
            out = tmp / "input.wav"
            sr, x = precise(path, kind, i, seed, spec["snr_db"])
            yield path.name, out, kind, initial, save(out, sr, x)


def run(reader, work, part, folder):
    spec = reader.design()
    dest = work / folder / (part + ".json")
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists():
        raise FileExistsError(dest)
    started = time.process_time()
    data = {}
    with tempfile.TemporaryDirectory() as tmp:
        for key, p, kind, h, input_hash in items(work, part, spec, Path(tmp)):
            if key in data:
                raise ValueError("duplicate input")
            pred, guard, mode = reader.hear(p, tuple(spec["plans"]))
            data[key] = {
                "source": h,
                "input": input_hash,
                "kind": kind,
                "guard": guard,
                "mode": mode,
                "pred": pred,
            }
            if len(data) % 64 == 0:
                print(
                    part, len(data), round(time.process_time() - started, 1), flush=True
                )
    with dest.open("x") as f:
        json.dump({"design": spec, "data": data}, f)
    print("done", part, len(data), round(time.process_time() - started, 1), flush=True)


def main(cls, lock, folder):
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("work", type=Path)
    parser.add_argument("parts", nargs="+", choices=run7.DEV + run7.PARTS)
    args = parser.parse_args()
    reader = cls(args.work)
    validate(reader, lock)
    for part in args.parts:
        run(reader, args.work, part, folder)


if __name__ == "__main__":
    from listen10 import Reader10

    main(Reader10, HERE / "freeze.json", "pred10")
