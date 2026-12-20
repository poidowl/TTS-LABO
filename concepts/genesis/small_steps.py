"""Small, separate FS01 contrasts for institute.py and yata. MIT."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
from types import SimpleNamespace

import numpy as np

from research_data import corpus, write_wav
from sieve import analyze

HERE = Path(__file__).resolve().parent
RENDER = HERE/"on_air"/"render.cjs"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def settings(spec):
    mode = spec["mode"]
    result = {"mode": mode}
    if mode == "band":
        low, high = spec.get("hz", [3300, 6500])
        if not all(type(x) is int for x in (low, high)) or not 100 <= low < high <= 16000:
            raise ValueError("Invalid partial band")
        step = spec["db"]
        if type(step) not in (int, float) or step not in (-0.5, 0.5):
            raise ValueError("Use a single signed 0.5 dB step")
        result.update(hz=[low, high], db=step)
    elif mode == "seam":
        threshold = spec.get("min_jump_db", 3)
        if type(threshold) not in (float, int) or not 1 <= threshold <= 12:
            raise ValueError("min_jump_db must be 1..12")
        result.update(min_jump_db=threshold)
    elif mode != "control":
        raise ValueError("Unknown mode")
    extra = set(spec)-set(result)-{"method","question","why","wave"}
    if extra:
        raise ValueError("Unknown settings: "+str(sorted(extra)))
    return result


def shift(data, trace, spec):
    cfg = settings(spec)
    frames, _, _, level, active = analyze(data)
    out = frames.copy()
    mag = out[:, 2:96:4]
    hz = (frames[:, :96:4].astype(float)+256*frames[:, 1:96:4].astype(float))/4
    joins = []
    unverified = 0
    if cfg["mode"] == "band":
        low, high = cfg["hz"]
        step = int(cfg["db"]*2)
        mask = active[:, None] & (hz >= low) & (hz < high) & (mag > 0)
        mag[mask] = np.clip(mag[mask].astype(int)+step, 1, 255)
    if cfg["mode"] == "seam":
        spans = trace["selected"]
        previous = 0
        for span in spans:
            a, b = span["output"]
            if type(a) is not int or type(b) is not int or not previous <= a < b <= len(frames):
                raise ValueError("Invalid trace span")
            previous = b
        for left, right in zip(spans, spans[1:]):
            i = right["output"][0]
            if i != left["output"][1] or not (active[i-1] and active[i]):
                continue
            if any(s.get("source") is None or len(s.get("frames", [])) != 2 for s in (left,right)):
                unverified += 1
                continue
            if left["source"] == right["source"] and left["frames"][1] == right["frames"][0]:
                continue
            jump = float(level[i]-level[i-1])
            if abs(jump) < cfg["min_jump_db"]:
                continue
            loud = i if jump > 0 else i-1
            joins.append(dict(boundary=i, frame=loud, jump_db=jump,
                              sources=[left["source"], right["source"]]))
        # If two joins share a loud frame, change it only once.
        for i in sorted({j["frame"] for j in joins}):
            mag[i, mag[i] > 1] -= 1
    code = data[:16]+out.tobytes()
    if joins:
        new_level = analyze(code)[3]
        for join in joins:
            i = join["boundary"]
            join["after_db"] = float(new_level[i]-new_level[i-1])
    changed = np.flatnonzero((frames != out).any(axis=1))
    return code, dict(settings=cfg, joins=joins, unverified=unverified, frames=changed.tolist(),
                      bytes=int(np.count_nonzero(frames != out)),
                      before_sha256=digest(data), after_sha256=digest(code))


def play(code):
    packet = subprocess.run(["node", str(RENDER)], input=code, capture_output=True,
                            check=True, timeout=30).stdout
    pcm = np.frombuffer(packet, "<f4").astype(float)
    if len(pcm) != int.from_bytes(code[8:12], "little") or not np.isfinite(pcm).all() or not pcm.any():
        raise ValueError("Invalid renderer output")
    return pcm


def study(ctx, spec, out):
    cfg = settings(spec)
    features, clips = [], []
    for row in ctx.rows:
        if row["split"] != "test":
            continue
        i, src = row["id"], row["clip"]
        data = (src/"voice.koe").read_bytes()
        trace = json.loads((src/"trace.json").read_text())
        code, info = shift(data, trace, spec)
        x, y = play(data), play(code)
        if data == code and not np.array_equal(x, y):
            raise ValueError("Unchanged input produced different audio")
        # Reference-only gain is shared across the whole sweep. Never normalize away an edit.
        gain = min(0.70/np.max(abs(x)), 0.06/np.sqrt(np.mean(x*x)))
        if np.max(abs(y))*gain > 1:
            raise ValueError("Candidate clips at shared gain")
        folder = out/str(i)
        folder.mkdir(mode=0o700)
        for stem, raw, pcm in [("base", data, x), ("candidate", code, y)]:
            (folder/(stem+".koe")).write_bytes(raw)
            write_wav(folder/(stem+".wav"), pcm*gain, 48000)
            info[stem+"_wav_sha256"] = digest((folder/(stem+".wav")).read_bytes())
        delta = float(np.sqrt(np.mean((y-x)**2))*gain)
        features.append(dict(id=i, changed_frames=len(info["frames"]),
                             changed_bytes=info["bytes"], pcm_difference_rms=delta))
        clips.append(dict(id=i, text=row.get("text",row["reading"]), trace=trace,
                          gain=float(gain), **info))
    if not clips:
        raise ValueError("Need test utterances")
    renderer = {p.name:digest(p.read_bytes()) for p in sorted(RENDER.parent.glob("*.cjs"))}
    return dict(summary=dict(settings=cfg, n=len(clips), changed=sum(bool(c["frames"]) for c in clips)),
                features=features, clips=clips, renderer=renderer)


def main():
    from institute import Context, run
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("corpus", type=Path)
    parser.add_argument("--plan", type=Path, default=HERE/"small_steps.json")
    parser.add_argument("--jobs", type=int, choices=range(1,9), default=2)
    parser.add_argument("--yata", type=Path, help="trusted local yata checkout")
    args = parser.parse_args()
    root = Path(os.environ["NUKUMI_PRIVATE_VOICE_DIR"]).resolve()
    if root.is_relative_to(HERE.parents[1]) or (args.yata and root.is_relative_to(args.yata.resolve())):
        parser.error("Choose a private root outside both repositories")
    tasks = json.loads(args.plan.read_text())
    if not isinstance(tasks,list) or not 1 <= len(tasks) <= 32:
        parser.error("Expected 1..32 experiments")
    for task in tasks:
        if task.get("method") != "small_steps" or task.get("wave",1) != 1:
            parser.error("Only single-wave small_steps experiments are accepted")
        settings(task)
    ctx = Context(corpus(args.corpus), None)
    os.umask(0o077)
    folder = Path(tempfile.mkdtemp(prefix="steps-",dir=root))
    print(folder/"index.html",flush=True)
    result = run(ctx, folder, SimpleNamespace(jobs=args.jobs,waves=1,model=None),
                 {"small_steps":study}, tasks)
    if any("error" in r for r in result):
        raise SystemExit(1)
    if args.yata:
        subprocess.run(["node",str(args.yata/"bench/genesis.mjs"),str(folder),str(folder/"mirror")],check=True)


if __name__ == "__main__":
    main()
