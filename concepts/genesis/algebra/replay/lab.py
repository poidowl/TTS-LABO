"""Private player for post-verification exploration. Run from the algebra directory."""

import argparse
import base64
import json
import os
from pathlib import Path

import numpy as np
from audit import digest, fingerprint
from io_local import HERE, fresh, load_wav, read
from learn import phrases
from measure import reopen, wav_bytes
from page import inline_source
from replay.exchange import exchange
from replay.pairs import survey

FILES = Path(__file__).resolve().parent


def packet(y):
    return base64.b64encode(wav_bytes(y)).decode("ascii")


def cut(sample, a, b):
    y = sample[a:b].copy()
    if len(y) < 480:
        raise ValueError("Missing excerpt")
    edge = np.linspace(0, 1, 240)
    y[:240] *= edge
    y[-240:] *= edge[::-1]
    return y


def repetitions(root, model, wav, minimum):
    results = survey(root, minimum)
    data = {k: reopen(root / k) for k in results["origins_48k"]}
    sequences = {k: phrases(d["events"]) for k, d in data.items()}
    if not results["pairs"]:
        raise ValueError("No repeated sequences at this length")
    if len(results["pairs"]) > 80:
        raise ValueError("More than 80 comparisons. Choose a longer minimum")

    def item(spec, n):
        part, i, k = spec.split("/")
        seq = sequences[part][int(i)][int(k) : int(k) + n]
        return data[part], seq, dict(selection=spec)

    sources = {}
    for rec in results["pairs"]:
        slots = []
        for key in ("a", "b"):
            slot = item(rec[key], rec["n"])
            slots.append(slot)
            origin = results["origins_48k"][rec[key].split("/")[0]]
            begin = origin + 480 * slot[1][0]["lo"]
            end = origin + 480 * slot[1][-1]["hi"]
            name = f"{begin}-{end}"
            sources.setdefault(name, packet(cut(wav, begin, end)))
            rec[key + "Audio"] = name
            rec[key + "Start"] = begin / 48000
        try:
            base, score = exchange(*slots, model)
        except ValueError as exc:
            rec["reason"] = str(exc)
            continue
        rec["score"] = score
        rec["baseline"] = [
            None if rest else dict(row=row.tolist(), hz=float(f))
            for rest, row, f in zip(base["rest"], base["rows"], base["pitch"], strict=True)
        ]
    results["sources"] = sources
    return results


def spectrum(x, at, ms):
    n = ms * 24
    z = x[at - n : at + n]
    if len(z) != n * 2:
        raise ValueError("Leave 30 ms on both sides of the clock edit")
    hann = np.hanning(len(z))
    db = 20 * np.log10(
        1e-12 + abs(np.fft.rfft((z - z.mean()) * hann, n=48000)[:1001]) * 2 / hann.sum()
    )
    return db.tolist()


def clocks(root, folder, wav, neon=None):
    from replay.clock import clock_controls, observe
    from replay.gaps import separate_clocks
    from synth import play

    meta = read(folder / "clock.json")
    if meta["lock"] != read(root / "locked.json") or meta["implementation"] != digest(
        FILES / "clock.py"
    ):
        raise ValueError("Use the matching clock experiment")
    folder0 = root / meta["split"]
    for name in ("voice.dm.json", "frames.study.npz"):
        if meta["input_sha256"][name] != digest(folder0 / name):
            raise ValueError("Clock inputs have changed")
    lo, hi = meta["lo"], meta["hi"]
    i = meta["at"] - lo
    origin = read(folder0 / "interval.json")["start"]
    start = origin + 480 * lo
    end = origin + 480 * hi
    if start != meta["frame0_samples"] or start < 0 or end > len(wav) or end - start > 48000 * 30:
        raise ValueError("Use an excerpt inside the recording")
    d = reopen(folder0)
    base = observe(d, lo, hi)
    variants, changed, proofs = clock_controls(base, i, meta["coding_hz"], True)
    if [lo + k for k in changed] != meta["later_phase_rows"] or proofs != meta["proofs"]:
        raise ValueError("Regenerate the clock comparison with --cycles")
    samples = {"stream": wav[start:end]}
    if neon:
        if digest(neon / "input.wav") != read(root / "plan.json")["wav_sha256"]:
            raise ValueError("Expected a complete study of the same input")
        for name, tag in (("full", "dm"), ("partials", "independent")):
            samples[tag] = load_wav(neon / (name + ".wav"), start / 48000, end / 48000)
    for key, code in variants.items():
        if code != (folder / (key + ".koe")).read_bytes():
            raise ValueError("The stored clock record has changed")
        samples[key] = play(code, seed=meta["seed"]) * meta["master"]
    reset, audit = separate_clocks(base)
    samples["restart"] = play(reset, seed=meta["seed"]) * meta["master"]
    curves = {}
    for key, sound in samples.items():
        curves[key] = dict(
            audio=packet(cut(sound, 0, len(sound))),
            db={ms: spectrum(sound, i * 480, ms) for ms in (20, 30, 40, 60)},
        )
    return dict(meta=meta, views=curves, restart=audit)


def sentences(root, folder):
    """Optional, explicit opt-in for an externally prepared ASR comparison."""
    doc = read(folder / "report.json")
    if doc["model_sha256"] != digest(root / "voice.laws.json"):
        raise ValueError("ASR results refer to another model")
    for i, s in enumerate(doc["sentences"], 1):
        for key, case in s["cases"].items():
            if not key.isascii() or not key.replace("-", "").isalnum():
                raise ValueError("Unexpected take ID")
            case["audio"] = packet(load_wav(folder / f"{i:02d}" / (key + ".wav")))
    return doc


def panel(name, title, data, lib=""):
    js = (
        lib
        + (FILES / "player.js").read_text(encoding="utf8")
        + (FILES / (name + ".js")).read_text(encoding="utf8")
    )
    menu, body = (FILES / (name + ".html")).read_text(encoding="utf8").split("<!-- PANELS -->")
    tpl = (
        (FILES / "frame.html")
        .read_text(encoding="utf8")
        .replace("<!-- TITLE -->", title)
        .replace("<!-- MENU -->", menu)
        .replace("<!-- PANELS -->", body)
    )
    if "</script" in js.lower():
        raise ValueError("Unsafe source")
    lic = (HERE.parents[2] / "LICENSE").read_text(encoding="utf8")
    html = (
        tpl.replace("<!-- LICENCE -->", "<!--\n" + lic + "\n-->")
        .replace("/* JS */", js)
        .replace("/* DATA */", data.replace("<", r"\u003c"))
    )
    return html


def build(opt):
    root = opt.study
    lock = read(root / "locked.json")
    plan = read(root / "plan.json")
    if (
        lock["plan"] != digest(root / "plan.json")
        or lock["model"] != digest(root / "voice.laws.json")
        or plan["code"] != fingerprint()
        or plan["wav_sha256"] != digest(opt.wav)
    ):
        raise ValueError("Use the source of the frozen study")
    wav = load_wav(opt.wav)
    if opt.neon and not opt.clock:
        raise ValueError("--neon is available with --clock")
    found = repetitions(root, read(root / "voice.laws.json"), wav, opt.minimum)
    found["shortcuts"] = []
    for label in opt.example:
        index, sep, title = label.partition("=")
        if (
            not sep
            or not title.strip()
            or not index.isdecimal()
            or not 1 <= int(index) <= len(found["pairs"])
        ):
            raise ValueError("Expected 1-based pair index and display title, INDEX=TITLE")
        i = int(index) - 1
        if i in found["shortcuts"]:
            raise ValueError("Duplicate index")
        found["shortcuts"].append(i)
        found["pairs"][i]["example"] = title.strip()
    clk = clocks(root, opt.clock, wav, opt.neon) if opt.clock else None
    test = sentences(root, opt.sentences) if opt.sentences else None
    data = json.dumps(
        dict(survey=found, clk=clk, test=test),
        separators=(",", ":"),
        ensure_ascii=False,
        allow_nan=False,
    )
    lib = inline_source().removesuffix((HERE / "desk-ui.js").read_text(encoding="utf8"))
    html = panel("lab", "同じ音の別の言い方", data, lib)
    p = fresh(opt.out) / "observations.html"
    with p.open("x", encoding="utf8") as f:
        f.write(html)
    return dict(
        size=p.stat().st_size,
        pairs=len(found["pairs"]),
        sentences=len(test["sentences"]) if test else 0,
    )


def main():
    os.umask(0o077)
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("study", type=Path)
    cli.add_argument("wav", type=Path)
    cli.add_argument("out", type=Path)
    cli.add_argument("--minimum", type=int, default=6)
    cli.add_argument("--clock", type=Path)
    cli.add_argument("--neon", type=Path)
    cli.add_argument("--sentences", type=Path)
    cli.add_argument(
        "--example",
        action="append",
        default=[],
        metavar="INDEX=TITLE",
        help="Label a pair in the private view; first three become shortcuts",
    )
    print(build(cli.parse_args()))


if __name__ == "__main__":
    main()
