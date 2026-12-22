"""Freeze code, model and time partition before opening a private holdout."""

import hashlib
import importlib.metadata as meta
import platform
import subprocess
import wave
from pathlib import Path

from evaluate import evaluate
from findings import clock_checks, landmarks
from io_local import HERE, load_wav, read, save
from learn import fit
from measure import archive
from order import order_summary


def digest(path):
    with Path(path).open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def fingerprint():
    akina = HERE.parent.parent / "akina" / "neon"
    files = list(HERE.glob("*.py")) + list(HERE.glob("*.mjs")) + list(akina.glob("*.mjs"))
    files += list((HERE.parent / "on_air").glob("*.cjs"))
    files += [HERE.parents[2] / "src" / "wav.mjs"]
    files = [p for p in files if not p.name.startswith(("test_", "test.", "page."))]
    return {str(p.relative_to(HERE.parents[2])): digest(p) for p in sorted(files)}


def runtime():
    info = {
        "node": subprocess.check_output(["node", "--version"], text=True).strip(),
        "python": platform.python_version(),
    }
    for lib in ("numpy", "scipy", "pyworld", "onnxruntime"):
        info[lib] = meta.version(lib)
    return info


def prepare(args, out):
    if bool(args.hmm) != bool(args.julius):
        raise ValueError("Supply both executable and model")
    with wave.open(str(args.wav)) as w:
        end = w.getnframes()
    split, held = [round(t * 48000) for t in (args.until, args.holdout)]
    if not 0 < split < held < end or split % 480 or held % 480 or end % 480:
        raise ValueError("Choose disjoint train and test intervals in whole 10 ms hops")
    manifest = dict(
        wav_sha256=digest(args.wav),
        fit=[0, split],
        test=[held, end],
        runtime=runtime(),
        code=fingerprint(),
        julius=digest(args.julius) if args.julius else None,
    )
    save(out / "plan.json", manifest)
    train = out / "train"
    train.mkdir(mode=0o700)
    observations = archive(args.wav, 0, split / 48000, train, args.model, args.julius, args.hmm)
    save(train / "landmarks.json", landmarks(observations))
    save(train / "clocks.json", clock_checks(observations))
    m = fit(observations)
    save(train / "order.json", order_summary(m))
    save(out / "voice.laws.json", m)
    save(
        out / "locked.json",
        dict(plan=digest(out / "plan.json"), model=digest(out / "voice.laws.json")),
    )
    return m["support"]


def verify(args, out):
    lock = read(out / "locked.json")
    if lock["plan"] != digest(out / "plan.json") or lock["model"] != digest(
        out / "voice.laws.json"
    ):
        raise ValueError("Experiment manifest or model was modified")
    plan = read(out / "plan.json")
    if plan["wav_sha256"] != digest(args.wav) or plan["code"] != fingerprint():
        raise ValueError("Recording or analysis code changed after fitting")
    if (
        runtime() != plan["runtime"]
        or (digest(args.julius) if args.julius else None) != plan["julius"]
    ):
        raise ValueError("Measurement environment changed")
    if bool(args.hmm) != bool(args.julius):
        raise ValueError("Supply both executable and model")
    a, b = plan["test"]
    if not 0 < plan["fit"][1] < a < b:
        raise ValueError("Intervals must be disjoint")
    folder = out / "holdout"
    folder.mkdir(mode=0o700)
    obs = archive(args.wav, a / 48000, b / 48000, folder, args.model, args.julius, args.hmm)
    results = evaluate(read(out / "voice.laws.json"), obs, load_wav(args.wav, a / 48000, b / 48000))
    results.update(
        vowels=landmarks(obs),
        clocks=clock_checks(obs),
        model_sha256=lock["model"],
        plan_sha256=lock["plan"],
        fit=plan["fit"],
        test=plan["test"],
        time_unit="samples at 48000 Hz",
        detail_times="10 ms hops from start of test",
    )
    save(folder / "results.json", results)
    return results["support"]
