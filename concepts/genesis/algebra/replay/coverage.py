"""Play the pre/post DM02 boundary experiment on one shared sample clock."""

import argparse
import json
import os
from pathlib import Path

import numpy as np
from audit import digest, fingerprint
from io_local import fresh, load_wav, read
from measure import reopen
from replay import limits
from replay.lab import cut, packet, panel


def intervals(focus, pad=30):
    """A visit includes context on both sides. Overlapping visits play only once."""
    ids = np.flatnonzero(focus)
    if not len(ids):
        return
    for group in np.split(ids, np.flatnonzero(np.diff(ids) > 2 * pad + 1) + 1):
        yield max(0, int(group[0]) - pad), min(len(focus), int(group[-1]) + 1 + pad)


def visits(root, part, x, report, expected, oscillator=None, matched=None):
    r = read(report / "review.json")
    if r["part"] != part or r["counts"] != expected:
        raise ValueError("Mismatched partition")
    for folder, files, names in (
        (root, r["inputs"], ["interval.json", "frames.study.npz", "voice.dm.json", "events.json"]),
        (
            report,
            r["paths"],
            [k + ext for k in ("neon", "cap") for ext in (".dm02", ".akina", ".wav")],
        ),
    ):
        if any(digest(folder / key) != files[key] for key in names):
            raise ValueError("Experiment files have changed")
    d = reopen(root)
    trace = read(root / "voice.dm.json")
    changed, label, counts = limits.profile(d, trace)
    valid = np.isfinite(d["pitch"])
    origin = r["origin"]
    if (
        counts != expected
        or origin * 480 != read(root / "interval.json")["start"]
        or [p["i"] for p in r["points"]] != np.flatnonzero(changed).tolist()
    ):
        raise ValueError("Source, report and changed rows disagree")
    if r["changes"] != limits.audit_bytes(
        (report / "neon.dm02").read_bytes(), (report / "cap.dm02").read_bytes(), changed
    ):
        raise ValueError("Changed DM02 bytes disagree")
    sounds = [
        x[origin * 480 : (origin + len(valid)) * 480],
        load_wav(report / "neon.wav"),
        load_wav(report / "cap.wav"),
    ]
    extra = {}
    summary_extra = {}
    key = digest(report / "review.json")
    if oscillator:
        osc = read(oscillator / (part + ".json"))
        if (
            osc["review"] != key
            or osc["origin"] != origin
            or osc["taps"] != digest(Path(__file__).with_name("taps.mjs"))
            or osc["runner"] != digest(Path(__file__).with_name("process.mjs"))
        ):
            raise ValueError("Incompatible oscillator probe")
        main = osc["modes"]["full"]
        if main["rms"] != r["rms"]:
            raise ValueError("Different source or timing")
        for prefix in ("neon", "cap"):
            for field in ("smooth", "reshape", "target", "osc", "angle", "draws"):
                extra[prefix + "_" + field] = main[prefix][field]
        summary_extra["probe"] = {k: v["evidence"] for k, v in osc["modes"].items()}
    if matched:
        meta = read(matched / part / "phase.json")
        audio = matched / part / "matched.wav"
        if (
            meta["review"] != key
            or digest(audio) != meta["saved"]
            or digest(Path(__file__).with_name("phase_pair.mjs")) != meta["tool"]
            or meta["changed"] != np.flatnonzero(changed).tolist()
            or any(
                h != meta["stems"]["neon" if k == "unv_ola" else "cap"][k]
                for k, h in meta["stems"]["matched"].items()
            )
        ):
            raise ValueError("Incompatible OLA reference")
        sounds.append(load_wav(audio))
        extra.update(olaBins=meta["count"], olaChanged=meta["diff"], olaRms=meta["delta"])
        summary_extra["phase"] = {
            k: meta[k]
            for k in (
                "first_delta",
                "bins",
                "bin_changed",
                "angle_frames",
                "angle_changed",
                "bands",
            )
        }
    if any(len(w) != len(valid) * 480 for w in sounds):
        raise ValueError("Sample clocks differ")
    focus = valid & (~label | (d["raw"] > 420) | (d["raw"] < 215))
    # Include the *first* pre-response and the strongest OLA difference,
    # even if neither carries a marked phone or a supported pitch.
    if oscillator:
        t = summary_extra["probe"]["full"]["first"]["pcm"]
        if t is not None:
            focus[t // 480] = True
    if matched and any(extra["olaRms"]):
        k = int(np.argmax(extra["olaRms"]))
        focus[k] = True
        summary_extra["phase"]["peak"] = k
    windows = []
    events = np.full(len(valid), "", dtype=object)
    for e in d["events"]:
        events[e["lo"] : e["hi"]] = e["symbol"]
    for a, b in intervals(focus):
        rows = trace["pitch"][a:b]
        info = dict(
            raw=[p["rawHz"] for p in rows],
            fold=[p["foldedHz"] for p in rows],
            median=[p["medianHz"] for p in rows],
            before=[p["encodedHz"] for p in rows],
            after=[420 if changed[a + i] else v["encodedHz"] for i, v in enumerate(rows)],
            corr=[p["selectedCorr"] for p in rows],
            db=d["db"][a:b].tolist(),
            dio=d["dio"][a:b].tolist(),
            label=events[a:b].tolist(),
            agreed=valid[a:b].tolist(),
            delta=r["rms"][a:b],
            **{key: values[a:b] for key, values in extra.items()},
        )
        start = int(np.flatnonzero(changed[a:b] if changed[a:b].any() else focus[a:b])[0])
        windows.append(
            dict(
                part=part,
                begin=a + origin,
                end=b + origin,
                hops=info,
                initial=start,
                changes=int(changed[a:b].sum()),
                sounds=[packet(cut(w, a * 480, b * 480)) for w in sounds],
            )
        )
    summary = dict(
        origin=origin,
        counts=counts,
        changes=r["changes"],
        bands=r["bands"],
        points=[p["i"] + origin for p in r["points"]],
        affected=sum(t > 0 for t in r["rms"]),
        **summary_extra,
    )
    return windows, summary


def build(study, wav, folder, out, oscillator=None, matched=None):
    info = read(folder / "review.json")
    plan = read(study / "plan.json")
    if (
        info["plan"] != digest(study / "plan.json")
        or info["plan"] != read(study / "locked.json")["plan"]
        or info["engine"] != digest(limits.ENGINE)
        or info["implementation"] != digest(limits.__file__)
        or plan["code"] != fingerprint()
        or plan["wav_sha256"] != digest(wav)
    ):
        raise ValueError("Use matching source and review")
    x = load_wav(wav)
    windows, reports = [], {}
    for part in ("train", "holdout"):
        if part not in info["counts"]:
            continue
        cuts, reports[part] = visits(
            study / part, part, x, folder / part, info["counts"][part], oscillator, matched
        )
        windows.extend(cuts)
    if not windows:
        raise ValueError("No agreed pitch outside the labels or representable range")
    windows.sort(key=lambda a: (-a["changes"], a["begin"]))
    data = json.dumps(
        dict(windows=windows, reports=reports),
        allow_nan=False,
        ensure_ascii=False,
        separators=(",", ":"),
    )
    html = panel("coverage", "音高の折り返し", data)
    path = fresh(out) / "limits.html"
    with path.open("x", encoding="utf8") as fp:
        fp.write(html)
    print(
        len(windows),
        "intervals,",
        sum(w["changes"] for w in windows),
        "edits,",
        path.stat().st_size,
        "bytes",
    )


if __name__ == "__main__":
    os.umask(0o077)
    cli = argparse.ArgumentParser(description=__doc__)
    for k in ("study", "wav", "folder", "out"):
        cli.add_argument(k, type=Path)
    cli.add_argument("--oscillator", type=Path)
    cli.add_argument("--matched", type=Path)
    build(**vars(cli.parse_args()))
