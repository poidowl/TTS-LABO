"""R8. Compare the old radio and the new default on identical external lines."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
import wave

from paired import alignment, scores, words
from readback import load_asr
from service import FILES, HERE, save

HISTORY = {
    "service": "f7503cce390196c213b52b1480d3098fea947b2087f0fa788a1cc52e83206cd7",
    "link": "dcd9b1d7020a917fbf6f3f02c71356302f226fabe6fbece50a0500a76efb0f01",
    "link-scenes": "3908f9182732efea53c9312fcfcb8203625919a2ff55a03108caadfe4e652292",
}
SELECTION = "87018cea9410b1333ad794db3c6ca54a8880daeaa6c738cd26586d4e5b0422a8"


def checked(path, digest):
    raw = path.read_bytes()
    if sha256(raw).hexdigest() != digest:
        raise ValueError("File changed: " + path.name)
    return json.loads(raw)


def select(root, *, history=HISTORY, seed="default-r8:", count_per_file=8, files=FILES):
    def key(line):
        return re.sub("[^a-z]", "", line.lower())

    def rank(row):
        return sha256((seed + row["dialogue_id"]).encode()).digest()

    old = [s for name, digest in history.items()
           for s in checked(root/(name+".json"), digest)]
    used = {s["id"] for s in old}
    seen = {key(t["text"]) for s in old for t in s.get("lines", [s])}
    chosen = []
    for n in files:
        folder = root/"service-input"
        path = folder/f"dialogues_{n:03}.json"
        if not path.exists():
            path = folder/f"openings_{n:03}.json"
        data = json.loads(path.read_bytes())
        if len(data) != 128 or {r["dialogue_id"] for r in data} != {f"{n}_{j:05}" for j in range(128)}:
            raise ValueError("Incomplete SGD file")
        count = 0
        for row in sorted(data, key=rank):
            ident = row["dialogue_id"]
            turns = row["turns"][:4]
            if ident in used or any(len(t["utterance"]) > 240 or
                                    not re.fullmatch(r"[a-zA-Z .,;:'!?\-’]+", t["utterance"]) or
                                    key(t["utterance"]) in seen for t in turns):
                continue
            if [t["speaker"] for t in turns] != ["USER", "SYSTEM"]*2:
                raise ValueError("Unexpected speaker order")
            roles = "AB" if count % 2 == 0 else "BA"
            lines = [dict(speaker=roles[j % 2], text=t["utterance"]) for j, t in enumerate(turns)]
            seen.update(key(t["text"]) for t in lines)
            chosen.append(dict(id=ident, lines=lines, order="ab" if count % 4 < 2 else "ba"))
            count += 1
            if count == count_per_file:
                break
        if count != count_per_file:
            raise ValueError(f"Insufficient independent openings in {n}")
    return chosen


def verify(root, selected):
    rows = []
    for case in selected:
        ident = case["id"]
        for side in case["order"]:
            file = f"default-pairs/{ident}-{side}.wav"
            path = root/file
            with wave.open(str(path), "rb") as f:
                frames = f.getnframes()
                if (f.getframerate(), f.getnchannels(), f.getsampwidth()) != (48000, 1, 2) or \
                        frames <= 0 or len(f.readframes(frames)) != 2*frames:
                    raise ValueError("Unexpected PCM format")
            rows.append(dict(file=file, sha=sha256(path.read_bytes()).hexdigest(), frames=frames))
    return rows


def score(selected, audio, heard):
    if [{k: v for k, v in r.items() if k != "text"} for r in heard] != audio:
        raise ValueError("Transcripts do not match WAVs")
    transcripts = {r["file"]: words(r["text"]) for r in heard}
    rows = []
    for case in selected:
        ident = case["id"]
        ref = words(" ".join(t["text"] for t in case["lines"]))
        pair = [alignment(ref, transcripts[f"default-pairs/{ident}-{s}.wav"]) for s in "ab"]
        rows.append(dict(id=ident, n=len(ref), a=pair[0], b=pair[1]))
    summary = scores(rows)
    delta = summary["b"]["edits"] - summary["a"]["edits"]
    without = [100*(delta + sum(r["a"]) - sum(r["b"])) / (summary["words"] - r["n"]) for r in rows]
    return dict(all=summary, omitOnePP=[round(min(without), 3), round(max(without), 3)], rows=rows)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("step", choices=("select", "render", "listen", "score"))
    ap.add_argument("root", type=Path)
    ap.add_argument("--old", type=Path)
    ap.add_argument("--method", choices=("v", "w"))
    ap.add_argument("--model", type=Path)
    args = ap.parse_args()
    root = args.root.resolve()
    manifest = root/"default-scenes.json"
    lock = root/"default-audio.json"
    if args.step == "select":
        save(manifest, select(root))
        return
    selected = checked(manifest, SELECTION)
    if args.step == "render" and args.old:
        subprocess.run(["node", HERE/"default-dialogue.mjs", root, args.old.resolve()], check=True)
        save(lock, verify(root, selected))
        return
    audio = verify(root, selected)
    if audio != json.loads(lock.read_bytes()):
        raise ValueError("Recordings changed")
    if args.step == "listen" and args.model and args.method:
        hear = load_asr(args.method, args.model)
        heard = []
        for i, row in enumerate(audio, 1):
            heard.append(dict(**row, text=hear(root/row["file"])))
            if i % 16 == 0:
                print(args.method, i, len(audio), flush=True)
        if audio != verify(root, selected):
            raise ValueError("Audio changed during ASR")
        save(root/f"default-{args.method}.json", heard)
    elif args.step == "score":
        result = {m: score(selected, audio, json.loads((root/f"default-{m}.json").read_bytes()))
                  for m in "vw"}
        save(root/"default-results.json", result)
        for method, result_set in result.items():
            print(method, result_set["all"])
    else:
        ap.error("render needs --old, listen needs --method and --model")


if __name__ == "__main__":
    main()
