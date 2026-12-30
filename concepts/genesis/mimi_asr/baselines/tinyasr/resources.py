"""Local Linux process measurements on a fixed subset. Run once per fresh process."""

import argparse
import json
import os
import struct
import subprocess
from pathlib import Path

from pair import SIZES, load, pcm, sha, write_csv

INDEX = tuple(range(1, SIZES["fleurs"], 32))
LIMITS = ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS")


def peak(pid):
    lines = Path(f"/proc/{pid}/status").read_text().splitlines()
    return int(next(s for s in lines if s.startswith("VmHWM:")).split()[1])


def measure(p, method, out):
    paths = sorted((p.fleurs / "wavs").glob("*.wav"))
    if len(paths) != 317 or any(os.environ.get(k) != "1" for k in LIMITS):
        raise ValueError("check input panel and thread limits")
    rows = []
    if method == "R13":
        import hear

        reader = hear.reader(p.r3, p.work, method)
        pid = os.getpid()

        def decode(path, buf):
            return hear.transcribe(reader, path, method, False)["phones"]

        def previous(i):
            rec = load(p.pred13 / "fleurs" / f"{i:04d}.json")
            return rec["input"], rec["pred"][method]
    else:
        outputs = [
            json.loads(s) for s in (p.private / "fleurs.jsonl").read_text().splitlines()
        ]
        if len(outputs) != len(paths):
            raise ValueError("finish FLEURS prediction first")
        proc = subprocess.Popen(
            ["target/release/eval", method],
            cwd=p.tiny,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
        )
        pid = proc.pid

        def decode(path, buf):
            proc.stdin.write(buf)
            proc.stdin.flush()
            x = proc.stdout.readline()
            if not x.endswith(b"\n"):
                raise ValueError("decoder stopped")
            return x[:-1].decode("utf8")

        def previous(i):
            return outputs[i]["sha"], outputs[i]["pred"][method]

    try:

        def cpu():
            s = Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()
            return int(s[11]) + int(s[12])

        hz = os.sysconf("SC_CLK_TCK")
        for i in (0, *INDEX):
            path = paths[i]
            raw = pcm(path)
            frame = struct.pack("<I", len(raw)) + raw.tobytes()
            h, expected = previous(i)
            if h != sha(path):
                raise ValueError("different recording")
            before = cpu()
            result = decode(path, frame)
            ticks = cpu() - before
            if result != expected:
                raise ValueError("different result")
            if i:
                rows.append(
                    {
                        "method": method,
                        "clip": i,
                        "samples": len(raw),
                        "ticks": ticks,
                        "hz": hz,
                        "peak_kib": peak(pid),
                    }
                )
    finally:
        if method != "R13":
            if proc.poll() is None:
                proc.stdin.write(struct.pack("<I", 0))
                proc.stdin.close()
            if proc.wait(timeout=30) != 0:
                raise ValueError("TinyASR failed")
            proc.stdout.close()
    write_csv(out, rows)
    print(
        method,
        len(rows),
        sum(r["samples"] for r in rows) / 16000,
        sum(r["ticks"] for r in rows) / hz,
        rows[-1]["peak_kib"],
    )


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("config", type=Path)
    ap.add_argument("method", choices=("R13", "ja-Kana"))
    ap.add_argument("out", type=Path)
    args = ap.parse_args()
    p = argparse.Namespace(
        **{k: Path(v).resolve() for k, v in load(args.config).items()}
    )
    measure(p, args.method, args.out)
