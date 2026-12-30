"""Post-hoc check on the 56 unpadded CV inputs behind the 30 s scenes.

Matching the scene builder is essential. The full-input condition knows the
original file boundaries, not the timestamps of its individual phones.
"""

import argparse
import json
import os
import tempfile
from pathlib import Path

import numpy as np
import trial18 as t


def files(p):
    paths = []
    for folder in (p.work / "reserve9/reserveC", p.cvd):
        for k in sorted(t.load(folder / "phones.json")):
            w = folder / "wavs" / k
            _, y = t.wavfile.read(w)
            if len(y) <= 41600:
                paths.append(w)
    t.require(len(paths) == t.PANELS["cv"], "CV selection")
    return paths


def tiny(p):
    import struct
    import subprocess

    with (
        subprocess.Popen(
            ["target/release/eval", "ja-Kana"],
            cwd=p.tiny,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
        ) as proc,
        (p.out / "whole-tiny.jsonl").open("x", encoding="utf8") as out,
    ):
        for w in files(p):
            _, y = t.wavfile.read(w)
            proc.stdin.write(
                struct.pack("<I", len(y)) + (y.astype("<f4") / 32768.0).tobytes()
            )
            proc.stdin.flush()
            line = proc.stdout.readline()
            t.require(line.endswith(b"\n") and b"\t" not in line, "missing output")
            print(
                json.dumps({"sha": t.sha(w), "text": line[:-1].decode("utf8")}),
                file=out,
                flush=True,
            )
        proc.stdin.write(bytes(4))
        proc.stdin.close()
        t.require(not proc.stdout.read() and proc.wait() == 0, "TinyASR exit")


def decode(p):
    reader = t.hear.reader(p.r3, p.work, "R17")
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "clip.wav"
        with (
            (p.out / "cv.jsonl").open(encoding="utf8") as lines,
            (p.out / "whole.jsonl").open("x", encoding="utf8") as output,
        ):
            paths = files(p)
            for w, (x, _), line in zip(paths, t.cv_inputs(p), lines, strict=True):
                rate, y = t.wavfile.read(w)
                audio, _, _, pred = json.loads(line)
                offset = 192000
                t.require(
                    rate == 16000
                    and audio == t.corrupt.save(path, 16000, x)
                    and np.array_equal(y, x[offset : offset + len(y)])
                    and not np.any(x[:offset])
                    and not np.any(x[offset + len(y) :]),
                    "different recording",
                )
                check = t.listen18.inspect(x)
                whole, _, _, _ = t.listen18.decode(reader, w)
                row = {
                    "sha": t.sha(w),
                    "guard": whole["R17"].guard,
                    "phones": {
                        m: t.fold([s for s, _, _ in whole[m].segments])
                        for m in ("R17", "R18")
                    },
                }
                if pred["R18"]:
                    t.require(check and check.supported, "unexpected response")
                    on, off = check.start * t.listen18.HOP, check.stop * t.listen18.HOP
                    t.corrupt.save(path, rate, x[on:off])
                    crop, _, _, _ = t.listen18.decode(reader, path)
                    row["crop"] = t.fold([s for s, _, _ in crop["R17"].segments])
                    row["left"] = int(np.count_nonzero(x[:on]))
                    row["right"] = int(np.count_nonzero(x[off:]))
                    row["retained"] = bool(on <= offset and off >= offset + len(y))
                print(json.dumps(row), file=output, flush=True)


def score(p):
    rows = []
    with (
        (p.out / "cv.jsonl").open(encoding="utf8") as lines,
        (p.out / "whole.jsonl").open(encoding="utf8") as full,
        (p.out / "whole-tiny.jsonl").open(encoding="utf8") as rival,
        tempfile.TemporaryDirectory() as tmp,
    ):
        for i, (w, (x, ref), line, own, theirs) in enumerate(
            zip(files(p), t.cv_inputs(p), lines, full, rival, strict=True)
        ):
            audio, _, _, pred = json.loads(line)
            y, z = json.loads(own), json.loads(theirs)
            t.require(
                t.sha(w) == y["sha"] == z["sha"]
                and audio == t.corrupt.save(Path(tmp) / "scene.wav", 16000, x),
                "changed input",
            )
            responded = bool(pred["R18"])
            t.require(responded == ("crop" in y), "wrong paired group")
            extended = [
                ("whole", "R17", y["phones"]["R17"]),
                ("whole", "R18", y["phones"]["R18"]),
                ("whole", "ja-Kana", t.reading(z["text"])),
            ]
            if responded:
                extended.append(("crop", "R17", y["crop"]))
            for group, method, phones in extended:
                rows.append(
                    {
                        **t.count(group, i, method, ref, phones),
                        "answered_scene": int(responded),
                        "same_as_scene": int(
                            phones
                            == (
                                pred["R18"]
                                if method != "ja-Kana"
                                else t.reading(pred["ja-Kana"])
                            )
                        ),
                        "nonzero_outside": int(
                            (y.get("left", 0) + y.get("right", 0)) > 0
                        )
                        if responded
                        else "",
                    }
                )
    t.write_csv(p.out / "whole.csv", rows)


if __name__ == "__main__":
    os.umask(0o077)
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("config", type=Path)
    ap.add_argument("--score-only", action="store_true")
    args = ap.parse_args()
    p = argparse.Namespace(
        **{k: Path(v).resolve() for k, v in t.load(args.config).items()}
    )
    t.require(not p.out.is_relative_to(t.ROOT.parents[2]), "private output")
    t.require(t.protocol(p) == t.load(t.HERE / "freeze.json"), "different conditions")
    if not args.score_only:
        decode(p)
        tiny(p)
    score(p)
