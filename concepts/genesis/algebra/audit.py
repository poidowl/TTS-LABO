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
    mimi = HERE.parent / "mimi_phones"
    files = list(HERE.glob("*.py")) + list(HERE.glob("*.mjs")) + list(akina.glob("*.mjs"))
    if mimi.is_dir():
        files += list(mimi.glob("*.py"))
    files += list((HERE.parent / "on_air").glob("*.cjs"))
    files += [HERE.parents[2] / "src" / "wav.mjs"]
    files = [p for p in files if not p.name.startswith(("test_", "test.", "page."))]
    return {str(p.relative_to(HERE.parents[2])): digest(p) for p in sorted(files)}


def runtime(ear="ctc"):
    info = {
        "node": subprocess.check_output(["node", "--version"], text=True).strip(),
        "python": platform.python_version(),
    }
    libs = ("numpy", "scipy", "pyworld") if ear == "mimi" else ("numpy", "scipy", "pyworld", "onnxruntime")
    for lib in libs:
        info[lib] = meta.version(lib)
    return info


def _bank_digest_file(path):
    p = Path(path)
    return digest(p / "bank.json" if p.is_dir() else p)


def _mimi_proposals(m, train_dir, mimi_bank_path):
    bank_doc = read(Path(mimi_bank_path) / "bank.json" if Path(mimi_bank_path).is_dir() else mimi_bank_path)
    bank_inv = sorted(bank_doc.get("inventory", []))
    bank_pairs = sorted(bank_doc.get("transitions", {}).get("pair_counts", {}).keys())
    targets = set(m.get("A", {}).get("targets", {}).keys())
    law_pairs = set(m.get("A", {}).get("pairs", {}).keys())
    withheld = read(train_dir / "mimi.withheld.json")
    return dict(
        schema="mimi_genesis_proposals_v1",
        applied_to_rules=False,
        mimi_bank_sha256=_bank_digest_file(mimi_bank_path),
        bank_phones_missing_from_laws=[p for p in bank_inv if p not in targets],
        bank_pairs_missing_from_laws=[k for k in bank_pairs if k not in law_pairs],
        train_withheld_summary=withheld,
    )


def prepare(args, out):
    mimi_bank = getattr(args, "mimi_bank", None)
    mimi_rules = getattr(args, "mimi_rules", None)
    ear_mode = "mimi" if mimi_bank is not None else "ctc"
    if ear_mode == "mimi" and (args.julius or args.hmm):
        raise ValueError("Cannot combine --mimi-bank with --julius/--hmm")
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
        ear=ear_mode,
        mimi_bank_sha256=_bank_digest_file(mimi_bank) if mimi_bank is not None else None,
        mimi_rules_sha256=digest(mimi_rules) if mimi_rules is not None else None,
        runtime=runtime(ear_mode),
        code=fingerprint(),
        julius=digest(args.julius) if args.julius else None,
    )
    save(out / "plan.json", manifest)
    train = out / "train"
    train.mkdir(mode=0o700)
    observations = archive(
        args.wav,
        0,
        split / 48000,
        train,
        args.model,
        args.julius,
        args.hmm,
        mimi_bank=mimi_bank,
        mimi_rules=mimi_rules,
    )
    save(train / "landmarks.json", landmarks(observations))
    save(train / "clocks.json", clock_checks(observations))
    m = fit(observations)
    save(train / "order.json", order_summary(m))
    save(out / "voice.laws.json", m)
    if ear_mode == "mimi":
        save(out / "mimi.proposals.json", _mimi_proposals(m, train, mimi_bank))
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
    mimi_bank = getattr(args, "mimi_bank", None)
    mimi_rules = getattr(args, "mimi_rules", None)
    ear_mode = "mimi" if mimi_bank is not None else "ctc"
    if ear_mode == "mimi" and (args.julius or args.hmm):
        raise ValueError("Cannot combine --mimi-bank with --julius/--hmm")
    if plan.get("ear", "ctc") != ear_mode:
        raise ValueError("Ear mode changed after fitting")
    if plan["wav_sha256"] != digest(args.wav) or plan["code"] != fingerprint():
        raise ValueError("Recording or analysis code changed after fitting")
    if (
        runtime(ear_mode) != plan["runtime"]
        or (digest(args.julius) if args.julius else None) != plan["julius"]
        or (_bank_digest_file(mimi_bank) if mimi_bank is not None else None)
        != plan.get("mimi_bank_sha256")
        or (digest(mimi_rules) if mimi_rules is not None else None)
        != plan.get("mimi_rules_sha256")
    ):
        raise ValueError("Measurement environment changed")
    if bool(args.hmm) != bool(args.julius):
        raise ValueError("Supply both executable and model")
    a, b = plan["test"]
    if not 0 < plan["fit"][1] < a < b:
        raise ValueError("Intervals must be disjoint")
    folder = out / "holdout"
    folder.mkdir(mode=0o700)
    obs = archive(
        args.wav,
        a / 48000,
        b / 48000,
        folder,
        args.model,
        args.julius,
        args.hmm,
        mimi_bank=mimi_bank,
        mimi_rules=mimi_rules,
    )
    results = evaluate(read(out / "voice.laws.json"), obs, load_wav(args.wav, a / 48000, b / 48000))
    results.update(
        vowels=landmarks(obs),
        clocks=clock_checks(obs),
        ear=ear_mode,
        model_sha256=lock["model"],
        plan_sha256=lock["plan"],
        fit=plan["fit"],
        test=plan["test"],
        time_unit="samples at 48000 Hz",
        detail_times="10 ms hops from start of test",
    )
    save(folder / "results.json", results)
    return results["support"]
