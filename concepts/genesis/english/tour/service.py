"""Read back short, externally authored dialogues. See SERVICE.md for data terms."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import wave

from dialogue_asr import normalize
from paired import scores, words, alignment
from readback import load_asr

FILES = range(1, 23, 3)
VARIANTS = ("contrast", "contour")
HERE = Path(__file__).resolve().parent


def save(path, obj):
    with path.open("x", encoding="utf-8") as out:
        json.dump(obj, out, ensure_ascii=False, separators=(",", ":"))
        out.write("\n")
    print(path.name, sha256(path.read_bytes()).hexdigest(), flush=True)


def select(source):
    """One deterministic sample. Accept original SGD files or projected openings."""
    scenes = []
    for n in FILES:
        path = source / f"dialogues_{n:03}.json"
        if not path.exists():
            path = source / f"openings_{n:03}.json"
        rows = json.loads(path.read_bytes())
        expected = {f"{n}_{i:05}" for i in range(128)}
        if len(rows) != 128 or {s["dialogue_id"] for s in rows} != expected:
            raise ValueError("Incomplete source file " + str(n))
        for s in sorted(rows, key=lambda r: sha256(r["dialogue_id"].encode()).digest())[:5]:
            key = s["dialogue_id"]
            turns = s["turns"][:4]
            if [t["speaker"] for t in turns] != ["USER", "SYSTEM"]*2:
                raise ValueError("Missing exchange " + key)
            roles = "AB" if len(scenes) % 2 == 0 else "BA"
            lines = [{"speaker": roles[i%2], "text": t["utterance"]} for i, t in enumerate(turns)]
            scenes.append(dict(id=key, lines=lines))
    return scenes


def load(root):
    data = json.loads((root/"service.json").read_bytes())
    if len(data) != 40 or sha256((root/"service.json").read_bytes()).hexdigest() != \
            "f7503cce390196c213b52b1480d3098fea947b2087f0fa788a1cc52e83206cd7":
        raise ValueError("Unexpected service IDs")
    return data


def verify(root):
    rows = []
    for s in load(root):
        key = s["id"]
        shared = None
        row = {"id": key}
        for v in VARIANTS:
            path = root/"service"/v/(key+".wav")
            detail = json.loads(path.with_suffix(".json").read_bytes())
            if detail["lines"] != s["lines"]:
                raise ValueError("Different script " + key)
            with wave.open(str(path), "rb") as wav:
                samples = wav.getnframes()
                if (wav.getframerate(), wav.getsampwidth(), wav.getnchannels()) != (48000, 2, 1) or \
                        len(wav.readframes(samples)) != samples*2:
                    raise ValueError("Bad WAV " + key)
            plan = {**detail, "samples": samples}
            if shared is not None and shared != plan:
                raise ValueError("Different voice or timing " + key)
            shared = plan
            row[v] = sha256(path.read_bytes()).hexdigest()
        rows.append(row)
    return rows


def listen(root, method, model):
    refs = json.loads((root/"service-audio.json").read_bytes())
    if refs != verify(root):
        raise ValueError("Changed audio")
    transcribe = load_asr(method, model)
    result = []
    # Use a fresh recognizer instance for each Vosk sentence. Each condition
    # visits identical scripts in the same order, with no prompt or transcript.
    for v in VARIANTS:
        for i, row in enumerate(refs):
            path = root/"service"/v/(row["id"]+".wav")
            transcript = transcribe(path)
            result.append(dict(id=row["id"], variant=v, sha=row[v], hyp=transcript))
            if (i+1)%10 == 0:
                print(method, v, i+1, flush=True)
    save(root/("service-"+method+".json"), result)


def score(root):
    refs = json.loads((root/"service-audio.json").read_bytes())
    if refs != verify(root):
        raise ValueError("Changed audio")
    result = {}
    for m in "vw":
        transcript = json.loads((root/("service-"+m+".json")).read_bytes())
        expected = [(r["id"], v, r[v]) for v in VARIANTS for r in refs]
        if [(r["id"], r["variant"], r["sha"]) for r in transcript] != expected:
            raise ValueError("Transcript ID or WAV mismatch")
        hyp = {(r["id"], r["variant"]):r["hyp"] for r in transcript}
        triples = []
        for r in refs:
            k = r["id"]
            data = json.loads((root/"service"/VARIANTS[0]/(k+".json")).read_bytes())
            triples.extend([data["spoken"], *(hyp[k, v] for v in VARIANTS)])
        result[m] = {}
        for label, texts in [("literal", [words(t) for t in triples]), ("expanded", normalize(triples))]:
            it = iter(texts)
            rows = []
            for r in refs:
                ref = next(it)
                rows.append(dict(id=r["id"], n=len(ref), a=alignment(ref, next(it)), b=alignment(ref, next(it))))
            result[m][label] = {"all": scores(rows), "rows": rows}
            print(m, label, result[m][label]["all"])
    save(root/"service-results.json", result)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("step", choices=("select", "render", "listen", "score"))
    ap.add_argument("root", type=Path)
    ap.add_argument("--source", type=Path)
    ap.add_argument("--method", choices=("v", "w"))
    ap.add_argument("--model", type=Path)
    args = ap.parse_args()
    root = args.root.resolve()
    if args.step == "select" and args.source:
        save(root/"service.json", select(args.source))
    elif args.step == "render":
        load(root)
        subprocess.run(["node", str(HERE/"service.mjs"), str(root)], check=True)
        save(root/"service-audio.json", verify(root))
    elif args.step == "listen" and args.model and args.method:
        listen(root, args.method, args.model)
    elif args.step == "score":
        score(root)
    else:
        ap.error("select needs --source, listen needs --model and --method")


if __name__ == "__main__":
    main()
