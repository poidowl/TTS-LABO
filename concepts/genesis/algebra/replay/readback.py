"""Secondary check, run locally with the rule table frozen. No code fitting."""

import argparse
import json
import os
import sys
from pathlib import Path

import numpy as np
from algebra import reading
from audit import digest, fingerprint
from compose import control, plan
from io_local import HERE, fresh, put_wav, read, save
from labels import Annotator, anchors
from learn import phrases
from scipy.signal import resample_poly
from synth import akina, fs01, play


def distance(a, b):
    d = list(range(len(b) + 1))
    for i, s in enumerate(a):
        t = [i + 1]
        for j, z in enumerate(b):
            t.append(min(d[j + 1] + 1, t[-1] + 1, d[j] + int(s != z)))
        d = t
    return d[-1]


def unify(a):
    return [p.lower() if p in ("I", "U") else p for p in a]


def recognize(x, ann, vos, ref, key, folder):
    import vosk

    signal = np.pad(resample_poly(x, 1, 3), 6000)
    raw = ann.logits(signal)
    norm = ann.logits(signal, True)
    A = [a["symbol"] for a in anchors(raw, ann.names)]
    B = [a["symbol"] for a in anchors(norm, ann.names)]
    r = vosk.KaldiRecognizer(vos, 16000)
    r.SetWords(True)
    r.AcceptWaveform(np.clip(np.rint(signal * 32768), -32768, 32767).astype("<i2").tobytes())
    result = json.loads(r.FinalResult())
    xpk = float(np.max(abs(x)))
    if xpk >= 1:
        raise ValueError("Wave overflow")
    put_wav(folder / (key + ".wav"), x)
    return dict(
        ms=len(x) / 48,
        peak=xpk,
        power_db=10 * np.log10(np.mean(x**2)),
        ctc=A,
        ctc_norm=B,
        vosk=result,
        edits=distance(ref, unify(A)),
        edits_norm=distance(ref, unify(B)),
        change=distance(unify(A), unify(B)),
    )


def compare(text, ref, m, modes, ann, vos, out):
    from solo02 import score

    parts = reading(text)

    def gen(opt, variant=False):
        events = plan(parts, m, opt, variants=variant)
        return control(m, events, opt)

    base = gen("")
    full = gen("UAP")

    def waveforms():
        yield "solo02", play(score(text))
        yield "neon-say", play("AKINA NEON 1\nSAY " + text + "\n", "render")
        yield "dm02-basic", play(akina(base)[0], "render")
        yield "dm02-UAP", play(akina(full)[0], "render")
        for op in modes:
            lanes = gen(op) if op not in ("", "UAP") else (base if op == "" else full)
            yield "fs01-" + (op or "basic"), play(fs01(lanes))
        variant = gen("UAP", True)
        if fs01(variant) != fs01(full):
            yield "fs01-UAP-variant", play(fs01(variant))

    result = {}
    for key, x in waveforms():
        result[key] = recognize(x, ann, vos, ref, key, out)
    return result


def main():
    import vosk

    os.umask(0o077)
    cli = argparse.ArgumentParser(description=__doc__)
    for key in ("study", "ctc", "vosk_model", "out", "kana_file"):
        cli.add_argument(key, type=Path)
    a = cli.parse_args()
    study, modelroot, vosroot, folder, input_file = a.study, a.ctc, a.vosk_model, a.out, a.kana_file
    sys.path.insert(0, str(HERE.parent))
    locks = read(study / "locked.json")
    if locks["model"] != digest(study / "voice.laws.json") or locks["plan"] != digest(
        study / "plan.json"
    ):
        raise ValueError("The rules or plan changed")
    if read(study / "plan.json")["code"] != fingerprint():
        raise ValueError("Measurement dependency changed")
    m = read(study / "voice.laws.json")
    ann = Annotator(modelroot)
    vosk.SetLogLevel(-1)
    vos = vosk.Model(str(vosroot))
    train = [
        " " + " ".join(unify([e["symbol"] for e in run])) + " "
        for run in phrases(read(study / "train/events.json"))
    ]
    lines = input_file.read_text(encoding="utf8").splitlines()
    if not lines or any(not line.strip() for line in lines):
        raise ValueError("Supply one kana reading per line")
    out = fresh(folder)
    modes = ["", "U", "A", "P", "UA", "UP", "AP", "UAP"]
    report = dict(input_sha256=digest(input_file), model_sha256=locks["model"], sentences=[])
    for i, text in enumerate(lines):
        ref = [e["symbol"] for r, b in reading(text) for e in r]
        if any(" " + " ".join(unify(ref)) + " " in g for g in train):
            raise ValueError(f"Line {i + 1} is in the estimated training phones")
        path = fresh(out / ("%02d" % (i + 1)))
        cases = compare(text, ref, m, modes, ann, vos, path)
        trial = dict(text=text, reference=ref, n=len(ref), cases=cases)
        save(path / "results.json", trial)
        report["sentences"].append(trial)
        print("Scored", i + 1, "of", len(lines), flush=True)
    summary = {}
    for key in sorted(set(k for q in report["sentences"] for k in q["cases"])):
        paired = [(r["n"], r["cases"][key]) for r in report["sentences"] if key in r["cases"]]
        summary[key] = dict(
            n=len(paired),
            phones=sum(n for n, t in paired),
            **{attr: sum(t[attr] for n, t in paired) for attr in ("edits", "edits_norm", "change")},
        )
    report.update(summary=summary)
    print(json.dumps(summary))
    save(out / "report.json", report)


if __name__ == "__main__":
    main()
