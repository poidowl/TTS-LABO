"""Post-hoc intervention on the same scenes. Keep either the speech samples
or the exterior silence bit-identical. No new model selection or tuning.
"""

import argparse
import json
import os
import tempfile
from pathlib import Path

import numpy as np
import trial18 as t

GROUPS = ("quiet", "outside", "inside", "floor")


def parts(voice, i):
    bank, (a, b) = t.scenes17.scene(voice, i + 64)
    quiet = bank["quiet"]
    noise = np.rint(np.random.default_rng(t.SEED + i).normal(0, 2, len(quiet))).astype(
        "<i2"
    )
    outside = quiet.copy()
    outside[:a] += noise[:a]
    outside[b:] += noise[b:]
    inside = quiet.copy()
    inside[a:b] += noise[a:b]
    if (
        np.any(quiet[:a])
        or np.any(quiet[b:])
        or not np.array_equal(outside[a:b], quiet[a:b])
    ):
        raise ValueError("changed speech")
    return {
        "quiet": quiet,
        "outside": outside,
        "inside": inside,
        "floor": quiet + noise,
    }


def stimuli(p, group):
    for i, (w, _) in enumerate(t.trial15.files(p.j4, t.NEW)):
        v, ref = t.scenes17.extract(w)
        yield parts(v, i)[group], ref


def experiments(p):
    # Use the frozen MIMI decoder and the same TinyASR PCM protocol.
    import struct
    import subprocess

    reader = t.hear.reader(p.r3, p.work, "R17")
    with (
        tempfile.TemporaryDirectory() as tmp,
        subprocess.Popen(
            ["target/release/eval", "ja-Kana"],
            cwd=p.tiny,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
        ) as proc,
    ):
        path = Path(tmp) / "scene.wav"
        for g in ("outside", "inside"):
            out = p.out / (g + ".jsonl")
            with out.open("x", encoding="utf8") as fp:
                for x, _ in stimuli(p, g):
                    audio = t.corrupt.save(path, 16000, x)
                    results, _, _, _ = t.listen18.decode(reader, path)
                    seq = {
                        k: t.fold([s for s, _, _ in results[k].segments])
                        for k in ("R17", "R18")
                    }
                    proc.stdin.write(
                        struct.pack("<I", len(x)) + (x.astype("<f4") / 32768).tobytes()
                    )
                    proc.stdin.flush()
                    line = proc.stdout.readline()
                    t.require(
                        line.endswith(b"\n") and b"\t" not in line, "missing output"
                    )
                    seq["ja-Kana"] = line[:-1].decode("utf8")
                    print(
                        json.dumps(
                            [audio, results["R17"].guard, None, seq], ensure_ascii=False
                        ),
                        file=fp,
                        flush=True,
                    )
        proc.stdin.write(bytes(4))
        proc.stdin.close()
        t.require(not proc.stdout.read() and proc.wait() == 0, "invalid TinyASR exit")


def score(p):
    rows = []
    with tempfile.TemporaryDirectory() as tmp:
        for g in GROUPS:
            with (p.out / (g + ".jsonl")).open(encoding="utf8") as f:
                for i, ((x, ref), line) in enumerate(
                    zip(stimuli(p, g), f, strict=True)
                ):
                    audio, guard, _, pred = json.loads(line)
                    t.require(
                        audio == t.corrupt.save(Path(tmp) / "one.wav", 16000, x),
                        "input changed",
                    )
                    for k in ("R17", "R18", "ja-Kana"):
                        y = t.reading(pred[k]) if k == "ja-Kana" else pred[k]
                        rows.append({**t.count(g, i, k, ref, y), "guard": guard})
    t.write_csv(p.out / "floor.csv", rows)


if __name__ == "__main__":
    os.umask(0o077)
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("config", type=Path)
    cli.add_argument("--score-only", action="store_true")
    args = cli.parse_args()
    p = argparse.Namespace(
        **{k: Path(v).resolve() for k, v in t.load(args.config).items()}
    )
    t.require(not p.out.is_relative_to(t.ROOT.parents[2]), "private directory")
    t.require(
        t.protocol(p) == t.load(t.HERE / "freeze.json"), "changed primary protocol"
    )
    if not args.score_only:
        experiments(p)
    score(p)
