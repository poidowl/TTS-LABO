"""After the audit, inspect one observed clock decision through one fixed decoder.

The FS01 takes change one frequency instruction, then optionally restore
the original atom phases on later rows. The splice isolates the direct support of the
changed row. Phase continuity is deliberately broken in that control.
"""

import argparse
import os
from pathlib import Path

import numpy as np
from algebra import AP, AP_INDEX
from audit import digest, fingerprint
from io_local import fresh, put_wav, read, save
from measure import reopen
from synth import fs01, play


def observe(d, lo, hi):
    q = slice(lo, hi)
    freq = d["dio"][q]
    rows = np.column_stack((d["spec"][q], d["ap"][q][:, AP_INDEX], d["dm"][q], d["db"][q]))
    rows[freq <= 0, AP] = 1
    return dict(rows=rows, pitch=np.where(freq > 0, freq, 290.0), rest=d["db"][q] < -82)


def interventions(base, frame, alternative):
    if frame < 0 or frame >= len(base["pitch"]) or base["rest"][frame]:
        raise ValueError("Expected a non-rest frame in this window")
    if not np.any(base["rows"][frame, AP] < 1) or not alternative > 0:
        raise ValueError("This comparison needs two pitched alternatives")
    pitch = base["pitch"].copy()
    pitch[frame] = alternative
    original = fs01(base)
    altered = fs01(dict(base, pitch=pitch))
    a, b = 16 + 132 * frame, 16 + 132 * (frame + 1)
    if original[:a] != altered[:a]:
        raise ArithmeticError("Input leaked into earlier rows")
    if original[a:b] == altered[a:b]:
        raise ValueError("No change in the encoded row")
    later = np.frombuffer(original[b:], "u1").reshape(-1, 132) != np.frombuffer(
        altered[b:], "u1"
    ).reshape(-1, 132)
    if np.any(np.delete(later, np.arange(3, 96, 4), axis=1)):
        raise ArithmeticError("Only phase bytes may differ on later rows")
    splice = altered[:b] + original[b:]
    return dict(observed=original, carry=altered, restore=splice), (
        frame + 1 + np.flatnonzero(later.any(axis=1))
    ).tolist()


def differences(a, b):
    diff = a - b
    changed = np.flatnonzero(diff != 0)
    return dict(
        first=int(changed[0]) if len(changed) else None,
        stop=int(changed[-1] + 1) if len(changed) else None,
        samples=int(len(changed)),
        peak=float(np.max(abs(diff))),
        hop_rms=np.sqrt(np.mean(diff.reshape(-1, 480) ** 2, axis=1)).tolist(),
    )


def phase_proof(base, frame, alternative, tracks):
    """Predict every surviving phase increment, including rests and a first-row edit.

    The changed row has a different sampling grid and is excluded. Between
    two active rows, a changed endpoint contributes half its area. Each
    complete interior hop contributes its full area. A rest cancels the
    history. Round-off in two 8-bit phase fields permits one quantum.
    """

    def atoms(key):
        return (
            np.frombuffer(tracks[key], "u1", offset=16).reshape(-1, 132)[:, :96].reshape(-1, 24, 4)
        )

    old, new = atoms("observed"), atoms("carry")
    change = alternative - base["pitch"][frame]
    harmonics = np.arange(1, 25)
    factor = 0.005 if frame == 0 or base["rest"][frame - 1] else 0.010
    rotation = change * factor
    errors = []
    rows = []
    for i in range(frame + 1, len(old)):
        if base["rest"][i]:
            rotation = 0.0
        used = old[i, :, 2] > 0
        if not np.any(used):
            continue
        actual = (new[i, used, 3].astype(int) - old[i, used, 3]) % 256
        guess = (256 * rotation * harmonics[used]) % 256
        errors.extend(np.abs((actual - guess + 128) % 256 - 128))
        rows.append(
            dict(
                row=i,
                harmonics=harmonics[used].tolist(),
                delta_byte=actual.tolist(),
                predicted=guess.tolist(),
            )
        )
    worst = float(max(errors, default=0.0))
    if worst > 1 + 1e-8:
        raise ArithmeticError("Decoded phase outside quantisation error")
    return dict(
        checked=len(errors),
        max_error_bytes=worst,
        rows=rows,
        delta_hz=float(change),
        turns=float(change * factor),
        edge_weight=0.5 if factor == 0.005 else 1.0,
    )


def clock_controls(base, i, alternative, cycles):
    cases = {"carry": alternative}
    if cycles:
        if i == 0 or i + 1 >= len(base["pitch"]) or base["rest"][i - 1] or base["rest"][i + 1]:
            raise ValueError("Use an interior active hop for the cycle controls")
        for name, hz in (("turn", 100), ("half", 50)):
            cases[name] = base["pitch"][i] + hz
    tracks, phase_rows = interventions(base, i, alternative)
    proofs = {}
    for name, hz in cases.items():
        if name == "carry":
            data = tracks
        else:
            data, _ = interventions(base, i, hz)
            tracks[name] = data["carry"]
        proofs[name] = phase_proof(base, i, hz, data)
    return tracks, phase_rows, proofs


def write(root, out, split, lo, hi, at, field="encodedHz", seed=108, cycles=False):
    lock = read(root / "locked.json")
    if (
        lock["plan"] != digest(root / "plan.json")
        or fingerprint() != read(root / "plan.json")["code"]
    ):
        raise ValueError("Mismatch in the analysis code or manifest")
    if split not in ("train", "holdout") or field not in ("rawHz", "foldedHz", "encodedHz"):
        raise ValueError("Unknown split or field")
    folder = root / split
    d = reopen(folder)
    if not 0 <= lo <= at < hi <= len(d["pitch"]) or hi - lo > 3000:
        raise ValueError("Use 1–3000 frames inside the split and a frame inside the excerpt")
    choices = read(folder / "voice.dm.json")["pitch"][lo:hi]
    i = at - lo
    alternative = choices[i][field]
    if not np.isfinite(d["pitch"][at]) or not alternative:
        raise ValueError("Choose a frame with supported pitch and a second estimate")
    base = observe(d, lo, hi)
    tracks, phase_rows, proofs = clock_controls(base, i, alternative, cycles)
    y = {k: play(v, seed=seed) for k, v in tracks.items()}
    if not all(len(v) == (hi - lo) * 480 for v in y.values()):
        raise ValueError("Decoder length mismatch")
    master = float(min(1, 0.95 / max(1e-10, max(abs(v).max() for v in y.values()))))
    out = fresh(out)
    for k, v in tracks.items():
        (out / (k + ".koe")).write_bytes(v)
        put_wav(out / (k + ".wav"), y[k] * master)
    info = dict(
        split=split,
        lo=lo,
        hi=hi,
        at=at,
        field=field,
        seed=seed,
        master=master,
        frame0_samples=read(folder / "interval.json")["start"] + lo * 480,
        lock=lock,
        implementation=digest(__file__),
        input_sha256={f: digest(folder / f) for f in ("voice.dm.json", "frames.study.npz")},
        coding_hz=alternative,
        dio_hz=base["pitch"][i],
        choices=choices,
        dio=d["dio"][lo:hi].tolist(),
        agreed=np.isfinite(d["pitch"][lo:hi]).tolist(),
        later_phase_rows=[lo + k for k in phase_rows],
        proofs=proofs,
        differences={k: differences(y[k], y["observed"]) for k in tracks if k != "observed"},
    )
    save(out / "clock.json", info)
    return info


def main():
    os.umask(0o077)
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("study", type=Path)
    cli.add_argument("out", type=Path)
    cli.add_argument("split", choices=("train", "holdout"))
    for key in ("lo", "hi", "at"):
        cli.add_argument(key, type=int, help="10 ms frame from split origin")
    cli.add_argument("--field", choices=("rawHz", "foldedHz", "encodedHz"), default="encodedHz")
    cli.add_argument("--cycles", action="store_true", help="Include +100 and +50 Hz controls")
    q = cli.parse_args()
    info = write(q.study, q.out, q.split, q.lo, q.hi, q.at, q.field, cycles=q.cycles)
    print("Later rows with changed phases", len(info["later_phase_rows"]))


if __name__ == "__main__":
    main()
