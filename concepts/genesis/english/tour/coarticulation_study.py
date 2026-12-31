"""Lock, render and read back English speech. Use a private study folder."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
import wave

from arctic import texts
from default_dialogue import HISTORY, SELECTION, select
from paired import words, alignment, scores
from readback import load_asr
from service import HERE, save

INPUTS = {
    "cmudict.dict": "81917843c7f44ce2b094ac63873c2c7a4cf802040792c455ba3ca406891c3d22",
    "contrast.json": "1ca6bf3dd825c6112c5e91715899ec16393dcf95ce9f4dd8be7459bbf12af3b5",
    "clocks/clock-12.json": "bb9324269bb53d19f8bbcbcad65077f88e6ac0d8dc361048c83ca551c215e67b",
    "reader-all.json": "2bb234589fa660a951aa8a66c33982e9edbe576ccda0e9d96fdcb53282189c75",
}
CONTEXT = "dd96e7b0f542bfc159d940a62c02d8a7f3557a990d02ca355f3ab5fcbdd4e2a1"
CASES = "7ab3745e22cc0a267910f16b9badc84710984908371286d35faaeb5f8f1ee101"
MOS = "ece7ddb0999d0f12ffe8d7586b3618b8b6fa89269b5152288e4440d686409f69"


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def manifest(root):
    # R8 and all its predecessors are excluded by ID and by normalized line.
    history = {**HISTORY, "default-scenes": SELECTION}
    conversations = select(root, history=history, seed="coarticulation:", count_per_file=4,
                           files=(2, 5, 8, 12, 14, 17, 20, 23))
    scripts = [texts(root / reader) for reader in ("slt", "bdl")]
    def normalized(s):
        return re.sub("[^a-z]", "", s.lower())
    seen = {normalized(scripts[0][f"arctic_{part}{i:04}"])
            for part, last in (("a", 480), ("b", 340)) for i in range(1, last+1)}
    seen.update(normalized(line["text"]) for case in conversations for line in case["lines"])
    reading = []
    for i in range(341, 381):
        name = f"arctic_b{i:04}"
        text = scripts[0][name]
        key = normalized(text)
        if scripts[1][name] != text or not key or key in seen:
            raise ValueError("Repeated or mismatched reading " + name)
        seen.add(key)
        # Each voice and each condition have equal representation at each slot.
        speaker = "AB"[(i-341) % 2]
        index = (i-341)//2 % 4
        order = "abcd"[index:]+"abcd"[:index]
        reading.append(dict(id=name, lines=[dict(speaker=speaker, text=text)], order=order))
    return conversations+reading


def verify(out, cases):
    meta = json.loads((out / "audio.json").read_bytes())
    rows = []
    for case in cases:
        for side in case["order"]:
            name = case["id"]+"-"+side+".wav"
            path = out / name
            with wave.open(str(path), "rb") as f:
                n = f.getnframes()
                if (f.getframerate(), f.getnchannels(), f.getsampwidth()) != (48000, 1, 2) or \
                        n <= 0 or len(f.readframes(n)) != 2*n:
                    raise ValueError("Invalid PCM " + name)
            rows.append(dict(file=name, sha=digest(path), frames=n))
    if rows != [{k: item[k] for k in ("file", "sha", "frames")} for item in meta]:
        raise ValueError("Changed PCM or order")
    return meta


def estimator(model):
    import numpy as np
    import onnxruntime as ort
    from scipy.signal import resample_poly
    if digest(model) != MOS:
        raise ValueError("Unexpected UTMOS model")
    options = ort.SessionOptions()
    options.inter_op_num_threads = options.intra_op_num_threads = 1
    options.log_severity_level = 3
    session = ort.InferenceSession(str(model), options, providers=["CPUExecutionProvider"])

    def estimate(path, bounds):
        with wave.open(str(path), "rb") as f:
            x = np.frombuffer(f.readframes(f.getnframes()), "<i2").astype(float)/32768
        results = []
        for start, end in bounds:
            # Equal silence for every turn. Boundaries use the synthesizer's
            # own hop times. Keep one additional overlap-add hop on both ends.
            pcm = np.pad(x[start-480:end+480], (3360, 6240))
            y = resample_poly(pcm, 1, 3).astype("f")
            value = float(session.run(None, {"wave": y[None, :]})[0].item())
            if not np.isfinite(value):
                raise ValueError("Invalid estimate")
            results.append(value)
        return results
    return estimate


def listen(out, cases, method, model):
    rows = verify(out, cases)
    hear = estimator(model) if method == "mos" else load_asr(method, model)
    result = []
    for i, rec in enumerate(rows, 1):
        path = out / rec["file"]
        data = hear(path, rec["bounds"]) if method == "mos" else hear(path)
        result.append(dict(file=rec["file"], sha=rec["sha"], result=data))
        if i % 16 == 0:
            print(method, i, len(rows), flush=True)
    if verify(out, cases) != rows:
        raise ValueError("Audio changed")
    save(out / (method+".json"), result)


def summarize(cases, data, sides):
    import numpy as np
    # Weight each conversation equally and keep the turns together.
    means = {s: np.array([np.mean(data["mos"][case["id"]+"-"+s+".wav"])
                          for case in cases]) for s in sides}
    estimates = {s: round(float(np.mean(values)), 4) for s, values in means.items()}
    pairs = {}
    idx = np.random.default_rng(20261231).integers(len(cases), size=(10000, len(cases)))
    for a, b in (("a","b"), ("a","c"), ("b","c"), ("d","b")):
        if a not in sides or b not in sides:
            continue
        delta = means[b]-means[a]
        pair = dict(delta=round(float(delta.mean()), 4),
                    higher=int((delta>0).sum()), lower=int((delta<0).sum()),
                    paired95=np.quantile(delta[idx].mean(1), [.025, .975]).round(4).tolist())
        rows = []
        for case in cases:
            name = case["id"]
            ref = words(" ".join(t["text"] for t in case["lines"]))
            if not ref:
                raise ValueError("Empty reference")
            paths = [name+"-"+s+".wav" for s in (a, b)]
            mos = [data["mos"][p] for p in paths]
            row = dict(id=name, n=len(ref), mos=mos,
                       roles="".join(line["speaker"] for line in case["lines"]))
            for k in ("v", "w"):
                row[k] = [alignment(ref, words(data[k][p])) for p in paths]
            rows.append(row)
        for k in ("v", "w"):
            pair[k] = scores([dict(n=r["n"], a=r[k][0], b=r[k][1]) for r in rows])
        pairs[a+b] = dict(summary=pair, rows=rows)
    return dict(mos=estimates, pairs=pairs)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("step", choices=["select", "render", "v", "w", "mos", "score"])
    p.add_argument("root", type=Path)
    p.add_argument("out", type=Path)
    p.add_argument("--model", type=Path)
    args = p.parse_args()
    root, out = args.root.resolve(), args.out.resolve()
    if args.step == "select":
        cases = manifest(root)
        out.mkdir(mode=0o700, exist_ok=True)
        save(out / "cases.json", cases)
        return
    cases = json.loads((out / "cases.json").read_bytes())
    if digest(out/"cases.json") != CASES or cases != manifest(root):
        raise ValueError("Script changed")
    if digest(out/"context.json") != CONTEXT:
        raise ValueError("Unexpected coarticulation rules")
    if any(digest(root / k) != v for k, v in INPUTS.items()):
        raise ValueError("Input changed")
    if args.step == "render":
        save(out / "inputs.json", {**INPUTS, "context.json":digest(out/"context.json"),
                                   "cases.json":digest(out/"cases.json")})
        subprocess.run(["node", HERE/"coarticulation-study.mjs", root, out], check=True)
        verify(out, cases)
        return
    if json.loads((out / "inputs.json").read_bytes()) != {
            **INPUTS, "context.json":digest(out/"context.json"), "cases.json":digest(out/"cases.json")}:
        raise ValueError("Changed rules or cases")
    if args.step != "score":
        if not args.model:
            p.error("Supply --model")
        listen(out, cases, args.step, args.model)
        return
    rows = verify(out, cases)
    data = {}
    for k in ("mos","v","w"):
        records = json.loads((out/(k+".json")).read_bytes())
        if [(r["file"], r["sha"]) for r in records] != [(r["file"], r["sha"]) for r in rows]:
            raise ValueError("Changed audio or record order")
        data[k] = {r["file"]:r["result"] for r in records}
    for case in cases:
        for s in case["order"]:
            if len(data["mos"][case["id"]+"-"+s+".wav"]) != len(case["lines"]):
                raise ValueError("Missing turn")
    result = {}
    for label, sides in (("sgd","ab"),("arctic","abcd")):
        group = [r for r in cases if len(r["order"]) == len(sides)]
        result[label] = summarize(group, data, sides)
    save(out/"results.json", result)
    for label, rec in result.items():
        print(label, rec["mos"], rec["pairs"]["ab"]["summary"])


if __name__ == "__main__":
    main()
