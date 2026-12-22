"""Trace the influence of two neighbouring rows on annotated FS01 stop releases.

Reuse the held-out clock and the complete runner. Each intervention keeps
all encoded rows *inside* each selected consonant. Check for spill-over
beyond the overlap of synthesis windows, including through the noise state.
"""

import argparse
import hashlib
import json
import os
from pathlib import Path

import numpy as np
from audit import digest, fingerprint
from compose import control
from io_local import fresh, load_wav, put_wav, read, save
from learn import phrases
from listening import bands, layout
from replay import factors
from replay.lab import cut, packet, panel
from synth import fs01, play

PATH = Path(__file__)
SEEDS = (108, 137, 911)
FIELDS = ("all", "before", "after", "both", "off")


def power(spec):
    return 10 * np.log10(np.sum(10 ** (spec[:, 3:16] * 0.1), axis=1))


def interior(wave):
    """10 ms Hann windows tiling [5 ms, duration - 5 ms)."""
    if len(wave) < 1440 or len(wave) % 480:
        raise ValueError("Need at least three complete hops")
    v = wave[240:-240].reshape(-1, 480)
    window = np.hanning(480)
    p = abs(np.fft.rfft(v * window, axis=1)[:, 15:80]) ** 2
    p = p.reshape(-1, 13, 5).sum(2) * 2 / (480 * window.dot(window))
    return 10 * np.log10(np.maximum(p, 1e-10).sum(1))


def readings(level):
    d = np.diff(level)
    i = int(d.argmax()) + 1
    return dict(db=level.tolist(), step=float(d[i - 1]), ms=10 * i)


def outcome(spectrum, wave, a, b):
    sig = wave[480 * a : 480 * b]
    return dict(wide=readings(power(spectrum[a:b])), inner=readings(interior(sig)))


def rows(code):
    if code[:4] != b"FS01" or len(code) != 16 + 132 * int.from_bytes(code[12:16], "little"):
        raise ValueError("Expected FS01/132")
    return np.frombuffer(code, dtype="u1", offset=16).reshape(-1, 132)


def edits(full, disabled, stops):
    """Make only simultaneous non-overlapping interventions on the event grid."""
    a, b = rows(full), rows(disabled)
    if full[:16] != disabled[:16]:
        raise ValueError("Duration changed")
    prev, next_ = [], []
    end = -1
    for ev in stops:
        i, j = ev["lo"], ev["hi"]
        if not end + 1 < i < j < len(a) or i < 1 or j - i < 3:
            raise ValueError("Use stops separated by at least two rows, with both neighbours")
        if not np.array_equal(a[i:j], b[i:j]):
            raise ValueError("A stop row changed with the edge rule")
        prev.append(i - 1)
        next_.append(j)
        end = j
    if not prev:
        raise ValueError("No eligible release")
    result = {"all": full, "off": disabled}
    for key, indices in [("before", prev), ("after", next_), ("both", prev + next_)]:
        c = a.copy()
        c[indices] = b[indices]
        result[key] = full[:16] + c.tobytes()
    return {key: result[key] for key in FIELDS}


def observations(source, events, codes, clock):
    b = bands(source)
    main = rows(codes["all"])
    alt = rows(codes["off"])
    report = []
    for e in events:
        a, j = e["lo"], e["hi"]
        span = main[a:j]
        peers = [
            u
            for u in events
            if u is not e
            and u["symbol"] == e["symbol"]
            and np.array_equal(span, main[u["lo"] : u["hi"]])
        ]
        row = {k: e[k] for k in ("symbol", "prev", "post", "group", "lo", "hi", "at", "stop")}
        row.update(
            ms=10 * (j - a),
            stamp=(clock // 480 + e["at"]) / 100,
            target=outcome(b, source, e["at"], e["stop"]),
            bytes=int(span.nbytes),
            sha256=hashlib.sha256(span.tobytes()).hexdigest(),
            peers=[u["at"] for u in peers],
            changed=[int(np.sum(main[i] != alt[i])) for i in (a - 1, j)],
            measurements={},
        )
        report.append(row)
    return report


def approach(details, seed, key, sig, ref):
    matrix = bands(sig)
    for q in details:
        a, b = q["lo"], q["hi"]
        result = outcome(matrix, sig, a, b)
        for k in ("wide", "inner"):
            result[k]["err"] = abs(result[k]["step"] - q["target"][k]["step"])
            result[k]["time_err"] = abs(result[k]["ms"] - q["target"][k]["ms"])
        change = np.flatnonzero(sig[480 * a : 480 * b] != ref[480 * a : 480 * b])
        result.update(
            first=int(change.min()) if change.size else None,
            last=int(change.max()) if change.size else None,
            samples=int(change.size),
            start_count=int((change < 240).sum()),
            middle=int(np.sum((change >= 240) & (change < (b - a) * 480 - 240))),
        )
        q["measurements"].setdefault(str(seed), {})[key] = result


def summary(events, seed):
    groups = []
    for e in events:
        data = e["measurements"][str(seed)]
        groups.append(dict(group=e["group"], **{k: d["wide"]["err"] for k, d in data.items()}))
    return {k: factors.comparison(groups, "all", k) for k in FIELDS[1:]}


def row_diff(matrix, a, b):
    """Count differing coordinates on the two local clocks, never the file header."""
    x = matrix[a["lo"] : a["hi"]]
    y = matrix[b["lo"] : b["hi"]]
    if x.shape != y.shape or len(x) != a["hi"] - a["lo"] or not len(x):
        raise ValueError("Two complete intervals of equal length required")
    return np.count_nonzero(x != y, axis=1).tolist()


def release_trace(details, plan, plain, full, simple, packed):
    """Locate lost context at the landmark rule, before quantisation or playback.

    Apply the alternative only to complete target consonants in the study. In
    particular all adjacent rows, pauses and the random phase seed stay fixed.
    """
    index = {e["lo"]: e for e in plan}
    identity = {e["at"]: e for e in details}
    if simple[:16] != packed[:16] or len(identity) != len(details):
        raise ValueError("Changed clock or repeated stop")
    m0, m1 = rows(simple), rows(packed)
    if plain.shape != full.shape or len(plain) != len(m0):
        raise ValueError("Expected matching controls and bytes")
    swapped = m1.copy()
    for q in details:
        i, j = q["lo"], q["hi"]
        e = index[i]
        if not e.get("release") or e["hi"] != j or e["symbol"] != q["symbol"]:
            raise ValueError("Mismatched release table")
        first = max(0, e["release"]["offset"] - 2)
        if not np.array_equal(plain[i : i + first, :140], full[i : i + first, :140]):
            raise ValueError("Unexplained change before the release")
        swapped[i:j] = m0[i:j]
        q["trace"] = dict(
            first=first,
            release=e["release"],
            keys=e["contact_keys"],
            changed=np.count_nonzero(m0[i:j] != m1[i:j], axis=1).tolist(),
            vs=[
                dict(
                    at=t,
                    plain=row_diff(plain, q, identity[t]),
                    full=row_diff(full, q, identity[t]),
                    simple=row_diff(m0, q, identity[t]),
                    packed=row_diff(m1, q, identity[t]),
                )
                for t in q["peers"]
            ],
        )
    return packed[:16] + swapped.tobytes()


def compile_cases(root):
    m = read(root / "voice.laws.json")
    plan, groups = layout(phrases(read(root / "holdout/events.json")), m)
    if not groups:
        raise ValueError("No matching runs")
    plain = control(factors.subset(m, 7), plan, "A")
    versions = [control(factors.subset(m, bits), plan, "A") for bits in (15, 11)]
    for key in ("rest", "pitch"):
        if not np.array_equal(plain[key], versions[0][key]):
            raise ValueError("Release changed a rest or frequency")
    if not all(np.array_equal(versions[0][key], versions[1][key]) for key in ("rest", "pitch")):
        raise ValueError("Moved a time or pitch value")
    if not np.array_equal(versions[0]["rows"][:, :140], versions[1]["rows"][:, :140]):
        raise ValueError("Changed non-level controls")
    return [fs01(x) for x in versions], groups, plan, plain, versions[0]


def measure(study, wav, matrix, out):
    meta = read(matrix / "matrix.json")
    plan = read(study / "plan.json")
    lock = read(study / "locked.json")
    if not (
        meta["source"] == digest(wav) == plan["wav_sha256"]
        and meta["lock"] == lock
        and lock["plan"] == digest(study / "plan.json")
        and lock["model"] == digest(study / "voice.laws.json")
        and meta["code"] == digest(factors.__file__)
        and meta["events"] == digest(study / "holdout/events.json")
        and meta["report"] == digest(study / "holdout/results.json")
        and fingerprint() == plan["code"]
        and meta["keys"] == list(factors.KEYS)
        and meta["origin"] == plan["test"][0]
    ):
        raise ValueError("Use the original report, inputs and code")
    source = load_wav(wav, *[n / 48000 for n in plan["test"]])
    results = {}
    for name, key in meta["files"].items():
        folder = matrix / name
        if (
            name not in ("fs01-108", "fs01-137", "fs01-911", "dm02")
            or digest(folder / "scores.json") != key
        ):
            raise ValueError("Unexpected or inconsistent factorial measurements")
        results[name] = read(folder / "scores.json")
    if any(f"fs01-{s}" not in results for s in SEEDS):
        raise ValueError("Expected the three FS01 seed reports")
    sealed = results["fs01-108"]
    targets = [r for r in sealed["events"] if r["release"]]
    endpoints, groups, score, plain, full = compile_cases(study)
    codes = edits(*endpoints, targets)
    details = observations(source, targets, codes, meta["origin"])
    reverse = release_trace(details, score, plain["rows"], full["rows"], fs01(plain), codes["all"])
    out = fresh(out)
    files = {}
    for tag, code in codes.items():
        path = out / (tag + ".koe")
        path.write_bytes(code)
        files[path.name] = digest(path)
    sounds = {}
    stats = {}
    for seed in SEEDS:
        name = "fs01-" + str(seed)
        expected = {e["at"]: e for e in results[name]["events"]}
        original = play(codes["all"], seed=seed)
        for key, data in codes.items():
            sig = original if key == "all" else play(data, seed=seed)
            approach(details, seed, key, sig, original)
            if key in ("all", "off"):
                mask = 15 if key == "all" else 11
                for q in details:
                    err = q["measurements"][str(seed)][key]["wide"]["err"]
                    if abs(err - expected[q["at"]]["loss"]["rise"][mask]) > 1e-7:
                        raise ValueError("Replayed stop disagrees with factorial measurement")
            if seed == SEEDS[0]:
                path = out / (key + ".wav")
                put_wav(path, sig)
                files[path.name] = digest(path)
                sounds[key] = sig
        stats[str(seed)] = summary(details, seed)
    # UI-only listening comparison, only at the selected releases.
    sounds["contact"] = play(reverse, seed=SEEDS[0])
    for name, data in [("contact.koe", reverse), ("contact.wav", None)]:
        dest = out / name
        if data is not None:
            dest.write_bytes(data)
        else:
            put_wav(dest, sounds["contact"])
        files[name] = digest(dest)
    audit = dict(
        events=details,
        summary=stats,
        files=files,
        matrix=digest(matrix / "matrix.json"),
        code=digest(PATH),
    )
    save(out / "events.json", audit)
    excerpts = {}
    for orig, synth in groups:
        group = orig[0]["group"]
        if not any(q["group"] == group for q in details):
            continue
        start, end = orig[0]["lo"], orig[-1]["hi"]
        u, v = synth[0]["lo"], synth[-1]["hi"]
        audio = dict(stream=cut(source, start * 480, end * 480))
        audio.update({k: cut(w, 480 * u, 480 * v) for k, w in sounds.items()})
        if not all(len(w) == (end - start) * 480 for w in audio.values()):
            raise ValueError("Different listening clocks")
        gain = min(1.0, 0.98 / max(1e-9, max(float(abs(w).max()) for w in audio.values())))
        excerpts[group] = dict(
            at=start,
            ms=(end - start) * 10,
            gain=gain,
            audio={k: packet(y * gain) for k, y in audio.items()},
        )
    payload = dict(
        events=details,
        phrases=excerpts,
        stats=stats,
        totals={k: v["totals"] for k, v in results.items()},
    )
    doc = panel(
        "contacts", "破裂音の一つ前", json.dumps(payload, separators=(",", ":"), allow_nan=False)
    )
    (out / "contacts.html").write_text(doc, encoding="utf8")
    return dict(phrases=len(excerpts), stops=len(details), size=len(doc.encode()))


if __name__ == "__main__":
    os.umask(0o077)
    cli = argparse.ArgumentParser(description=__doc__)
    for k in ("study", "wav", "matrix", "out"):
        cli.add_argument(k, type=Path)
    print(measure(**vars(cli.parse_args())))
