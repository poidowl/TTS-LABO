"""Japanese phone recognition on a WAV. Any working directory, no reference text or word dictionary."""

import argparse
import json
import sys
from dataclasses import replace
from pathlib import Path

ROOT = Path(__file__).resolve().parent
# Legacy research files are independent scripts and use sibling imports.
if __name__ == "__main__":
    sys.path[:0] = [str(ROOT / f"round{k:02}") for k in range(18, 2, -1)] + [
        str(ROOT / "round03/cv22")
    ]


METHODS = ("R10", "R12", "R13", "R14", "R15", "R16", "R17", "R18")


def frozen(n):
    return json.loads((ROOT / f"round{n:02}" / "freeze.json").read_text())


def required(r3, work, method):
    """List only the tables used for this method, never a model picked by glob."""
    if method not in METHODS:
        raise ValueError("expected one of " + ", ".join(METHODS))
    r6 = frozen(6)
    files = {
        "large": r3 / "acc4/large.npz",
        "motion": r3 / "mix-motion.npz",
        "log": r3 / "mix-log.npz",
        "boundary": work / "r5/boundary.npz",
    }
    files.update({k: work / "r6" / (k + ".npz") for k in ("phase", "phone", "rhythm")})
    rows = {k: (p, r6["sha256"][k]) for k, p in files.items()}
    rows["pairs"] = (work / "r8/pairs.npz", frozen(8)["pairs_sha256"])
    rows["warp"] = (work / "r9/warp.npz", frozen(9)["warp_sha256"])
    if method == "R10":
        rows["history"] = (work / "r10/continuations.npz", frozen(10)["context_sha256"])
    else:
        if method == "R14":
            rows["history"] = (work / "r14/votes.npz", frozen(14)["votes_sha256"])
        else:
            rows["history"] = (
                work / "r11/history.npz",
                frozen(11)["models"]["history"],
            )
        rows["without_rank"] = (
            work / "r11/without_rank.npz",
            frozen(11)["models"]["without_rank"],
        )
        rows["split"] = (work / "r12/split.npz", frozen(12)["models"]["split"])
    if method == "R15":
        rows["short"] = (work / "r15/short.npz", frozen(15)["model"])
    return rows


def checked(files):
    from hashlib import file_digest

    for name, (path, target) in files.items():
        with path.open("rb") as f:
            if file_digest(f, "sha256").hexdigest() != target:
                raise ValueError("recorded weights do not match for " + name)


def reader(r3, work, method):
    """Load only the necessary tables. Reuse the frozen recognizer unchanged."""
    import context10
    import listen11
    import listen12
    from features import load
    from lattice10 import Search
    from listen6 import Reader6
    from mixtures import model_of

    class OnePath:
        prepare = Reader6.prepare
        hear = listen12.Reader12.hear

    files = required(r3, work, method)
    checked(files)
    tables = {k: load(path) for k, (path, _) in files.items()}
    kernel = OnePath()
    kernel.best = {"weights": frozen(6)["weights"]}
    kernel.packs = {k: tables[k] for k in kernel.best["weights"]}
    kernel.large = tables["large"]
    kernel.seed = model_of(kernel.large)
    kernel.edge = tables["boundary"]
    kernel.phase = tables["phase"]
    kernel.phone = tables["phone"]
    kernel.params = tables["rhythm"]
    kernel.transition = tables["pairs"]
    kernel.calibration = tables["warp"]
    graph = context10.build(kernel.params["lm"], tables["history"], listen11.DISCOUNT)
    if method != "R10":
        kernel.windows = {"without_rank": tables["without_rank"]}
        kernel.variant = {"split": tables["split"]}
        graph = replace(graph, cost=graph.cost * listen11.SCALE)
    key = (
        "votes"
        if method == "R14"
        else listen12.PLANS[
            "R12" if method in ("R13", "R15", "R16", "R17", "R18") else method
        ][0]
    )
    kernel.search = {key: Search(graph, kernel.seed.labels)}
    if method == "R15":
        import short15

        short15.validate(tables["short"], kernel.seed.labels)
        kernel.short = tables["short"]
    return kernel


def render(segments, guard, mode, method, trace):
    from mimi_phones.kana import reading

    tokens = [s for s, _, _ in segments]
    result = {
        "method": method,
        "guard": guard,
        "mode": mode,
        "phones": [t for t in tokens if t != "_"],
        "kana": reading(tokens),
    }
    if trace:
        result["segments_10ms"] = segments
    return result


def transcribe(kernel, path, method, trace):
    if method in ("R16", "R17", "R18"):
        from dataclasses import asdict

        if method in ("R17", "R18"):
            if method == "R18":
                import listen18

                results, e, peak, check = listen18.decode(kernel, path)
            else:
                import listen17

                results, e, peak = listen17.decode(kernel, path, (method,))
            result = results[method]
            segments, guard, mode, used = (
                result.segments,
                result.guard,
                result.mode,
                result.adjusted,
            )
        else:
            import decode16

            segments, guard, mode, used, e = decode16.decode(kernel, path, trace=True)
        out = render(segments, guard, mode, method, trace)
        if trace:
            out["adjusted"] = used
            if method == "R18":
                out["sparse_check"] = None if check is None else asdict(check)
            if method in ("R17", "R18"):
                out["steady_band"] = None if peak is None else asdict(peak)
            out["speech_evidence"] = (
                None if e is None else {**asdict(e), "support": e.support}
            )
        return out
    if method in ("R13", "R14", "R15"):
        if method == "R14":
            from resolve14 import hear as decode
        else:
            from bed13 import hear as decode
        plan = "R13" if method == "R15" else method
        result, guard, modes, used = decode(kernel, path, (plan,), trace=True)
        segments = result[plan]
        rescued = False
        if method == "R15" and not segments and guard == "low":
            import background7
            import short15

            f, _ = background7.read_input(path)
            segments, hint = short15.rescue(f, guard, segments, kernel.short)
            rescued = hint is not None
            if rescued:
                guard = "short"
        out = render(segments, guard, modes[plan], method, trace)
        if trace:
            out["adjusted"] = plan in used
            if method == "R15":
                out["short_rescue"] = rescued
        return out
    result, guard, mode = kernel.hear(path, (method,), trace=True)
    return render(result[method], guard, mode, method, trace)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument(
        "r3", type=Path, help="private R3 directory containing acc4 and mixture models"
    )
    ap.add_argument("work", type=Path, help="private directory containing r5, r6, ...")
    ap.add_argument(
        "wavs", type=Path, nargs="+", help="0.1 to 30 seconds of mono PCM16 per file"
    )
    ap.add_argument(
        "--method",
        choices=METHODS,
        default="R13",
        help="research decoder (default: R13)",
    )
    ap.add_argument(
        "--trace", action="store_true", help="include phone intervals in 10 ms units"
    )
    args = ap.parse_args()
    try:
        kernel = reader(args.r3, args.work, args.method)
        for wav in args.wavs:
            record = transcribe(kernel, wav, args.method, args.trace)
            print(json.dumps(record, ensure_ascii=False), flush=True)
    except (OSError, ValueError, ImportError) as e:
        ap.error(str(e))


if __name__ == "__main__":
    main()
