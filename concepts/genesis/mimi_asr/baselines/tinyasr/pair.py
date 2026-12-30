"""Paired, offline TinyASR replay. Keep its predictions on private storage."""

import argparse
import hashlib
import json
import os
import struct
import subprocess
import sys
import tempfile
from functools import lru_cache
from importlib.metadata import version
from pathlib import Path
from unicodedata import normalize

import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly

from diagnostics import diagnostics
from results import HERE, ROOT, SCRIPTS, SIZES, ordered, read_csv, totals

sys.path[:0] = (
    [str(ROOT), str(HERE.parent)]
    + [str(ROOT / f"round{i:02}") for i in range(17, 2, -1)]
    + [str(ROOT / "round03/cv22")]
)
import ambient16
import scenes17
from overlap import certainty
from stats5 import write_csv

PANELS = ("fleurs", "jsut", "original", "mixed", "scenes", "ambient")


def load(p):
    return json.loads(p.read_text(encoding="utf-8"))


def sha(p):
    with p.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def require(b, message):
    if not b:
        raise ValueError(message)


def frozen(where):
    return load(ROOT / where / "freeze.json")


def check_jsut(folder, index, expected):
    chain = hashlib.sha256()
    for j in index:
        for ext in ["wav", "lab"]:
            chain.update(bytes.fromhex(sha(folder / f"BASIC5000_{j:04d}.{ext}")))
    require(chain.hexdigest() == expected, "JSUT WAV or label changed")


def sources(p, g):
    if g == "ambient":
        ambient16.checked(p.ambient)
        for i, (_, _, path, _) in enumerate(ambient16.paths(p.ambient, [4, 5])):
            yield f"ambient_{i:03d}", path
    elif g == "scenes":
        check_jsut(p.j3, scenes17.JSUT, frozen("round17")["fresh"])
        with tempfile.TemporaryDirectory() as d:
            for i, num in enumerate(scenes17.JSUT):
                orig = p.j3 / f"BASIC5000_{num:04}.wav"
                variants, _ = scenes17.scene(scenes17.extract(orig)[0], i)
                for part in scenes17.GROUPS:
                    path = orig
                    if part != "full":
                        path = Path(d) / "scene.wav"
                        wavfile.write(path, scenes17.SR, variants[part])
                    yield f"{part}_{i:03d}", path
    else:
        directory = {
            "fleurs": p.fleurs / "wavs",
            "jsut": p.j2,
            "original": p.work / "reserve9/reserveC/wavs",
            "mixed": p.mixed,
        }[g]
        if g == "jsut":
            check_jsut(directory, range(583, 711), frozen("round15")["new"])
        paths = sorted(directory.glob("*.wav"))
        require(len(paths) == SIZES[g], "wrong number of recordings")
        for path in paths:
            yield path.name, path


def scripts(g):
    return list(SCRIPTS[:1] if g in ("ambient", "scenes") else SCRIPTS)


def pcm(path):
    rate, x = wavfile.read(path)
    require(
        rate in (16000, 44100, 48000)
        and x.ndim == 1
        and x.dtype == np.int16
        and 0 < len(x) <= 30 * rate,
        "expected mono PCM16 up to 30 s",
    )
    x = x.astype(np.float64) / 32768.0
    if rate != 16000:
        x = resample_poly(x, 16000, rate)
    return x.astype("<f4")


def predict(p, g):
    require(getattr(p, "tiny", None) is not None, "include tiny in config for predict")
    for item in read_csv(HERE / "table-sizes.csv"):
        if item["model"] == "TinyASR":
            require(
                sha(p.tiny / "models" / item["part"]) == item["sha256"],
                "different TinyASR weights",
            )
    target = p.private / (g + ".jsonl")
    languages = scripts(g)
    # The model receives only PCM and requested script, one session per file and script.
    with (
        target.open("x", encoding="utf-8") as f,
        subprocess.Popen(
            ["target/release/eval", *languages],
            cwd=p.tiny,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
        ) as proc,
    ):
        for k, path in sources(p, g):
            y = pcm(path)
            proc.stdin.write(struct.pack("<I", len(y)) + y.tobytes())
            proc.stdin.flush()
            b = proc.stdout.readline()
            cells = b.decode("utf8")[:-1].split("\t")
            require(
                b.endswith(b"\n") and len(cells) == len(languages),
                "missing or extra output",
            )
            print(
                json.dumps(
                    {
                        "key": k,
                        "sha": sha(path),
                        "samples": len(y),
                        "pred": dict(zip(languages, cells, strict=True)),
                    },
                    ensure_ascii=False,
                ),
                file=f,
                flush=True,
            )
        proc.stdin.write(struct.pack("<I", 0))
        proc.stdin.flush()
        require(proc.wait(timeout=30) == 0, "TinyASR failed")


def verify_route(path, veto=False):
    """Validate when R17 must follow R13 or R16 without redoing the search."""
    import listen17
    import voice16
    from mimi_phones import dsp

    w = dsp.read_wav_pcm16(path)
    samples = resample_poly(w["samples"] * 32768, 16000, w["sr"])
    e = voice16.measure(samples)
    skip = voice16.abstain(e)
    require(skip == veto, "unexpected R16 veto")
    if not skip and e is not None and e.level_db > -48.0:
        require(listen17.carrier(samples) is None, "must run R17 separately")


def records(p, g):
    data = [
        json.loads(line)
        for line in (p.private / (g + ".jsonl"))
        .read_text(encoding="utf-8")
        .splitlines()
    ]
    require(len(data) == (320 if g == "scenes" else SIZES[g]), "incomplete predictions")
    for (k, path), entry in zip(sources(p, g), data, strict=True):
        require(
            entry["key"] == k
            and entry["sha"] == sha(path)
            and entry["samples"] == len(pcm(path)),
            "different input audio",
        )
        require(
            list(entry["pred"]) == scripts(g)
            and all(isinstance(t, str) for t in entry["pred"].values()),
            "wrong scripts",
        )
        if g == "ambient":
            i = int(k.rsplit("_", 1)[1])
            old = load(p.pred16 / "ambient" / f"{i:04d}.json")
            verify_route(path, old["veto"][-1])
        elif g != "scenes":
            verify_route(path)
    return data


def swap(t, hira):
    """After-score control only. Change the kana block, preserving punctuation."""
    frm, to = (0x30A1, 0x3041) if hira else (0x3041, 0x30A1)
    return "".join(
        chr(ord(c) + to - frm) if frm <= ord(c) <= frm + 85 else c
        for c in normalize("NFKC", t)
    )


@lru_cache(maxsize=512)
def reading(t):
    from score import fold, phones

    return fold(phones(t))


def count(g, i, m, y, h):
    from score import edits

    e, s, d, j = edits(y, h)
    return {
        "group": g,
        "clip": i,
        "method": m,
        "N": len(y),
        "hyp": len(h),
        "S": s,
        "D": d,
        "I": j,
        "E": e,
    }


def condition(g, i, y, pred):
    from score import edits

    k, h = pred["ja-Kana"], pred["ja-Hira"]
    kh, hk = swap(k, True), swap(h, False)
    return {
        "group": g,
        "clip": i,
        "N": len(y),
        "identical": int(kh == swap(h, True)),
        "K_as_H": edits(y, reading(kh))[0],
        "H_as_K": edits(y, reading(hk))[0],
    }


def dual(i, y, z, predictions):
    for tag, a, b in [("label", y, z), ("script", z, y)]:
        mask = certainty(a, b)[1] == 1
        for m, h in predictions.items():
            _, s = certainty(a, h)
            yield {
                "clip": i,
                "basis": tag,
                "method": m,
                "positions": int(sum(mask)),
                "hit": int(sum(s[mask] == 0)),
                "tie": int(sum(s[mask] == 2)),
            }


def regular(p, g, data):
    from score import fold

    if g == "jsut":
        require(
            sha(p.transcript)
            == "34150d56cf3f72d1dcadc93b4019ae087826bc422697556b57e533be9a219084",
            "wrong JSUT script",
        )
        txt = dict(
            s.split(":", 1)
            for s in p.transcript.read_text(encoding="utf8").splitlines()
            if s
        )
        j = load(p.dual / "mimi.json")
        require(list(j) == [r["key"] for r in data], "different JSUT clips")
    else:
        refs = (
            p.fleurs / "refs.json"
            if g == "fleurs"
            else p.work / "reserve9/reserveC/phones.json"
        )
        expected = (
            load(ROOT / "fleurs/split.json")["reference_sha256"]
            if g == "fleurs"
            else load(ROOT / "round09/reserves.json")["panels"]["reserveC"][
                "phones_sha256"
            ]
        )
        require(sha(refs) == expected, "reference mismatch")
        refs = load(refs)
        require(sorted(refs) == [r["key"] for r in data], "wrong keys")
    for i, r in enumerate(data):
        k = r["key"]
        if g == "jsut":
            require(r["sha"] == j[k]["sha256"], "stale JSUT clip")
            path = p.j2 / k
            y = fold(
                [
                    s.split()[2].split("-", 1)[1].split("+", 1)[0]
                    for s in path.with_suffix(".lab").read_text().splitlines()
                ]
            )
            base = fold(j[k]["R13"])
        else:
            old = load(p.pred13 / g / f"{i:04d}.json")
            require(
                old["protocol"] == frozen("round13")
                and old["part"] == g
                and old["key"] == k
                and old["input"] == r["sha"],
                "different R13 prediction",
            )
            require(
                old["source"]
                == (
                    sha(p.work / "reserve9/reserveC/wavs" / k)
                    if g == "mixed"
                    else r["sha"]
                ),
                "different clean source",
            )
            if g == "fleurs":
                require(refs[k]["sha256"] == r["sha"], "unexpected FLEURS audio")
            y = fold(refs[k]["phones"] if g == "fleurs" else refs[k])
            base = fold(old["pred"]["R13"])
        hypotheses = {"R13": base, **{m: reading(t) for m, t in r["pred"].items()}}
        rows = [count(g, i, m, y, h) for m, h in hypotheses.items()]
        detail = []
        if g == "jsut":
            script = reading(txt[path.stem])
            rows.extend(count("script", i, m, script, h) for m, h in hypotheses.items())
            detail = list(dual(i, y, script, hypotheses))
        yield rows, condition(g, i, y, r["pred"]), detail


def controls(p, g, data):
    from score import fold

    for r in data:
        part, k = r["key"].split("_")
        i = int(k)
        if g == "ambient":
            t = load(p.pred16 / "ambient" / f"{i:04d}.json")
            meta = t["meta"]
            require(
                (meta["audio"], meta["clip"], meta["freeze"], meta["group"])
                == (r["sha"], i, sha(ROOT / "round16/freeze.json"), "ambient"),
                "different environment clip",
            )
            # R17 replay checked no carrier and no change to R16 on all 240.
            y = []
            base = [] if t["veto"][-1] else t["pred"]
        else:
            t = load(p.pred17 / f"{i:03d}-{part}.json")
            require(
                t["meta"]
                == {
                    "audio": r["sha"],
                    "group": part,
                    "clip": i,
                    "lock": sha(ROOT / "round17/freeze.json"),
                },
                "different R17 scene",
            )
            path = p.j3 / f"BASIC5000_{scenes17.JSUT[i]:04d}.wav"
            y = (
                [s for _, _, s in scenes17.labels(path)]
                if part == "full"
                else []
                if part == "bed"
                else scenes17.extract(path)[1]
            )
            base = fold([s for s, a, b in t["segments"]["R17"]])
        yield count(part, i, "R17", y, base)
        yield count(part, i, "ja-Kana", y, reading(r["pred"]["ja-Kana"]))


def score_all(p):
    require(version("pyopenjtalk-plus") == "0.4.1.post11", "check text reader version")
    for name, h in frozen("round17")["files"].items():
        require(sha(ROOT / "round17" / name) == h, "different R17 code")
    data = {}
    for g in PANELS:
        data[g] = records(p, g)
        print("validated", g, len(data[g]), flush=True)
    rows = []
    diag = []
    jsut = []
    for g, entries in data.items():
        print("scoring", g, flush=True)
        if g in ("scenes", "ambient"):
            rows.extend(controls(p, g, entries))
        else:
            for items, kana, detail in regular(p, g, entries):
                rows.extend(items)
                diag.append(kana)
                jsut.extend(detail)
    rows = ordered(rows)
    report = list(totals(rows))
    p.public.mkdir(exist_ok=False)
    for name, items in [
        ("edits", rows),
        ("summary", report),
        ("script-switch", diag),
        ("pronunciation", jsut),
    ]:
        write_csv(p.public / (name + ".csv"), items)
    diagnostics(p.public, rows, write=True)


def main():
    os.umask(0o077)
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("action", choices=("predict", "score"))
    cli.add_argument("config", type=Path)
    cli.add_argument("--groups", choices=PANELS, nargs="+", default=PANELS)
    args = cli.parse_args()
    p = argparse.Namespace(
        **{k: Path(v).resolve() for k, v in load(args.config).items()}
    )
    for path in (p.private, p.public):
        require(
            not path.is_relative_to(ROOT.parents[2]), "store intermediates outside Git"
        )
    if args.action == "predict":
        p.private.mkdir(exist_ok=True)
        for g in args.groups:
            predict(p, g)
    else:
        require(tuple(args.groups) == PANELS, "score all groups together")
        score_all(p)


if __name__ == "__main__":
    main()
