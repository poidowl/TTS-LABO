"""Locked, isolated-turn readback of the final-D timing experiment."""
import argparse
from hashlib import sha256
import json
from pathlib import Path

from paired import alignment, scores, words
from readback import load_asr
from service import save


def matched(reference, hypothesis):
    """Return one hypothesis token or None per reference. Same ties as paired.py."""
    d = [list(range(len(hypothesis)+1))]
    for i, a in enumerate(reference, 1):
        row = [i]
        for j, b in enumerate(hypothesis, 1):
            row.append(min(d[-1][j-1]+(a != b), d[-1][j]+1, row[-1]+1))
        d.append(row)
    i, j = len(reference), len(hypothesis)
    out = [None]*i
    sub = delete = insert = 0
    while i or j:
        if i and j and d[i][j] == d[i-1][j-1]+(reference[i-1] != hypothesis[j-1]):
            i -= 1
            j -= 1
            out[i] = hypothesis[j]
            sub += reference[i] != hypothesis[j]
        elif i and d[i][j] == d[i-1][j]+1:
            delete += 1
            i -= 1
        else:
            insert += 1
            j -= 1
    edits = (sub, delete, insert)
    if alignment(reference, hypothesis) != edits:
        raise ValueError("Alignment mismatch")
    return out, edits


def locked(root):
    manifest = json.loads((root/"link-audio.json").read_bytes())
    data = (root/"link.json").read_bytes()
    rows = manifest["rows"]
    if (sha256(data).hexdigest() != manifest["selection"] or len(json.loads(data)) != 64 or
            [r["file"] for r in rows] != [f"link/{i}-{k}.wav" for i in range(64) for k in "ab"]):
        raise ValueError("Changed study or audio order")
    for r in rows:
        if sha256((root/r["file"]).read_bytes()).hexdigest() != r["sha"]:
            raise ValueError(r["file"])
    return json.loads(data), rows


def listen(root, method, model):
    _, audio = locked(root)
    hear = load_asr(method, model)
    heard = []
    for i, r in enumerate(audio, 1):
        heard.append(dict(**r, text=hear(root/r["file"])))
        if i % 16 == 0:
            print(method, i, flush=True)
    if audio != locked(root)[1]:
        raise ValueError("Audio changed")
    save(root/f"link-{method}.json", heard)


def report(rows):
    result = scores(rows)
    for side in ("left", "right"):
        # 0 correct, 1 wrong. Paired discordances expose regressions.
        pairs = [r[side] for r in rows]
        result[side] = dict(a=sum(x for x, y in pairs), b=sum(y for x, y in pairs),
                            fixed=sum(x>y for x, y in pairs), broken=sum(x<y for x, y in pairs))
    return result


def evaluate(root, selected, audio, method):
    heard = json.loads((root/f"link-{method}.json").read_bytes())
    if [{k:v for k,v in row.items() if k != "text"} for row in heard] != audio:
        raise ValueError("Wrong ASR file or order")
    rows = []
    for i, item in enumerate(selected):
        ref = words(item["text"])
        j = item["left"]
        if (ref[j+1] == "a") != (item["group"] == "article"):
            raise ValueError("Wrong target")
        r = dict(id=item["id"], turn=item["index"], group=item["group"], voice=item["voice"],
                 movedMs=item["movedMs"], n=len(ref), left=[], right=[])
        for k, rec in zip("ab", heard[2*i:2*i+2], strict=True):
            predicted, r[k] = matched(ref, words(rec["text"]))
            r["left"].append(int(predicted[j] != ref[j]))
            r["right"].append(int(predicted[j+1] != ref[j+1]))
        rows.append(r)
    return dict(all=report(rows), rows=rows,
                groups={g:report([r for r in rows if r["group"] == g]) for g in ("article", "other")})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["listen", "score"])
    parser.add_argument("root", type=Path)
    parser.add_argument("--method", choices=["v", "w"])
    parser.add_argument("--model", type=Path)
    args = parser.parse_args()
    if args.action == "listen":
        if not args.model or not args.method:
            parser.error("listen needs method and model")
        listen(args.root, args.method, args.model)
    else:
        sample, audio = locked(args.root)
        result = {k:evaluate(args.root, sample, audio, k) for k in "vw"}
        save(args.root/"link-results.json", result)
        for k, data in result.items():
            print(k, data["all"], data["groups"])


if __name__ == "__main__":
    main()
