"""Add CV22 training examples in rounds across train clients, up to 3 each."""

import prep as c, numpy as np
from pathlib import Path
from collections import defaultdict
import json

D = Path("..")


def read(p):
    return json.loads(Path(p).read_text())


text = {v["text"] for v in read(D / "cvtrain/references.json").values()}
text.update(r["sentence"] for r in c.read("cvtest.tsv"))
test = {r["client_id"] for r in c.read("cvtest.tsv")}
seq = {
    tuple(v)
    for p in "dev multi j2 v2 cv3 j3 v3 cvtrain".split()
    for v in read(D / p / "phones.json").values()
}
seq.update(
    tuple(u["symbol"] for u in json.loads(line)["phones"] if u["symbol"] != "_")
    for line in (D / "s480").read_text().splitlines()
)
sym = set(np.load(D / "mix-motion.npz")["labels"]) - {"_"}
by = defaultdict(list)
for r in c.read("cvtrain.tsv"):
    s = r["sentence"]
    if (
        r["client_id"] not in test
        and 7 <= len(s) <= 40
        and c.re.fullmatch("[ぁ-んァ-ヶー一-龥、。？！々・]+", s)
        and int(r["up_votes"]) >= 2
        and int(r["down_votes"]) == 0
        and s not in text
    ):
        by[r["client_id"]].append(r)
keys = sorted(by, key=c.key)
for k in keys:
    by[k].sort(key=lambda r: c.key(r["path"]), reverse=True)
result = {}
for j in range(3):
    for i, k in enumerate(keys):
        while by[k]:
            r = by[k].pop()
            s = r["sentence"]
            if s in text:
                continue
            t = c.pyopenjtalk.g2p(
                s,
                join=False,
                use_vanilla=True,
                run_marine=False,
                use_tsqyomi=False,
                use_sudachi_kanji_yomi=False,
                predict_nani=False,
            )
            t = tuple(
                p.lower() if p in ("I", "U") else p
                for p in t
                if p not in ("sil", "pau")
            )
            if not t or set(t) - sym or t in seq:
                continue
            text.add(s)
            seq.add(t)
            result[f"{len(result):04}.wav"] = (r["path"], s, t, f"extra-{i:04}")
            break
        if len(result) >= 2400:
            break
    print("round", j, len(result), flush=True)
    if len(result) >= 2400:
        break
c.seen_audio = set()
c.make("train", result)
