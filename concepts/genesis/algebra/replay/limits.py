"""Post-audit DM02 experiment. Inspect every hop, including material with no CTC label."""

import argparse
import json
import os
import subprocess
from pathlib import Path

import numpy as np
from audit import digest, fingerprint
from io_local import bridge, fresh, load_wav, put_wav, read, save
from measure import reopen

ENGINE = Path(__file__).with_suffix(".mjs")


def inspect(rows, proposed):
    """Change only the pitch instruction of selected rows. No audio editing."""
    if len(proposed) != len(rows):
        raise ValueError("Missing rows")
    old = [r["f0"] for r in rows]
    if any(x and not 0 < old[i] < 420 for i, x in enumerate(proposed)):
        raise ValueError("Use sounding rows with a lower encoded pitch")
    new = [dict(r, f0=420.0) if x else r for r, x in zip(rows, proposed, strict=True)]
    return new


def compile_rows(rows):
    text = bridge("write", json.dumps(rows, allow_nan=False)).decode("utf8")
    out = subprocess.check_output(["node", str(ENGINE)], input=text.encode("utf8"))
    code_size = 16 + 8 * len(rows)
    if len(out) != code_size + len(rows) * 480 * 4 or out[:4] != b"DM02":
        raise ValueError("Unexpected output")
    return text, out[:code_size], np.frombuffer(out[code_size:], dtype="<f4").astype(float)


def audit_bytes(a, b, select):
    if len(a) != len(b) or a[:16] != b[:16] or len(a) != 16 + 8 * len(select):
        raise ValueError("Header change")

    def matrix(k):
        return np.frombuffer(k, dtype="u1", offset=16).reshape(-1, 8)

    m = matrix(a) != matrix(b)
    if (
        m[:, 2:].any()
        or not np.array_equal(m.any(1), select)
        or not np.all(matrix(b)[select, :2] == 255)
    ):
        raise ValueError("Unexpected change in DM02")
    return int(m.sum())


def marked(d):
    """False means unassigned, never automatically silent."""
    mask = np.zeros(len(d["db"]), bool)
    for event in d["events"]:
        a, b = event["lo"], event["hi"]
        if not 0 <= a < b <= len(mask) or mask[a:b].any():
            raise ValueError("Invalid phone interval")
        mask[a:b] = True
    return mask


def profile(d, trace):
    rows = trace["rows"]
    orig = np.array([v["f0"] for v in rows])
    hz = np.array([v["rawHz"] for v in trace["pitch"]])
    if not np.array_equal(hz, d["raw"]) or not np.array_equal(
        orig, [v["encodedHz"] for v in trace["pitch"]]
    ):
        raise ValueError("Analysis and pitch trace disagree")
    label = marked(d)
    pair = np.isfinite(d["pitch"])
    over = hz > 420
    selected = over & pair & (orig > 0) & (orig < 420)
    under = (hz > 0) & (hz < 215)
    power = 10 ** (d["db"] * 0.1)

    def summary(mask):
        def count(m):
            return int(np.sum(mask & m))

        return dict(
            hops=int(mask.sum()),
            power_share=float(power[mask].sum() / power.sum()),
            level55=count(d["db"] >= -55),
            agreed=count(pair),
            over=count(over),
            under=count(under),
            both_over=count(pair & over & (d["dio"] > 420)),
            below=count(under & pair),
            above=count(over & pair),
            selected=count(selected),
        )

    return (
        selected,
        label,
        dict(all=summary(np.ones_like(pair)), inside=summary(label), outside=summary(~label)),
    )


def line_power(x, ms=40):
    """Band power on a centred Hann window in milliseconds. No pitch input."""
    half = 24 * ms
    h = np.hanning(2 * half)
    # At the centre of each 10 ms frame, within the same split.
    w = np.pad(x, (half - 240, half - 240))
    f = np.fft.rfftfreq(len(h), 1 / 48000)
    frames = np.lib.stride_tricks.sliding_window_view(w, len(h))[::480]
    groups = [(f >= a) & (f < b) for a, b in [(150, 300), (350, 500)]]
    values = []
    for i in range(0, len(frames), 256):
        s = np.fft.rfft(frames[i : i + 256] * h)
        power = 2.0 * abs(s) ** 2 / (len(h) * h.dot(h))
        values.append(np.column_stack([power[:, m].sum(1) for m in groups]))
    return 10 * np.log10(np.maximum(1e-12, np.concatenate(values)))


def series(x, old, new, selected, label):
    """Keep the two levels, their difference, both error signs and a window sweep."""
    out = {}
    for ms in (20, 40, 60):
        curves = np.stack([line_power(y, ms) for y in (x, old, new)])
        ratio = curves[:, :, 1] - curves[:, :, 0]
        err = abs(ratio[1:] - ratio[0])

        def summary(s, err=err, ratio=ratio):
            if not s.any():
                return dict(n=0)
            u, v = err[:, s]
            return dict(
                n=len(u),
                median=np.median(ratio[:, s], axis=1).tolist(),
                mae=err[:, s].mean(axis=1).tolist(),
                less=int((u > v + 1e-8).sum()),
                more=int((u < v - 1e-8).sum()),
                same=int((abs(u - v) <= 1e-8).sum()),
            )

        out[str(ms)] = dict(
            all=summary(selected),
            inside=summary(selected & label),
            outside=summary(selected & ~label),
            untouched=summary(~selected),
            levels=curves[:, selected, :].tolist(),
        )
    return out


def analyze(root, part, wav, out):
    d = reopen(root / part)
    trace = read(root / part / "voice.dm.json")
    interval = read(root / part / "interval.json")
    origin = interval["start"] // 480
    x = wav[interval["start"] : interval["end"]]
    select, label, counts = profile(d, trace)
    alt = inspect(trace["rows"], select)
    old, a, y = compile_rows(trace["rows"])
    if select.any():
        new, b, z = compile_rows(alt)
    else:
        new, b, z = old, a, y
    changes = audit_bytes(a, b, select)
    if len(x) != len(y) or len(x) != len(z):
        raise ValueError("Split alignment mismatch")
    out.mkdir(mode=0o700)
    for key, t, code, sound in (("neon", old, a, y), ("cap", new, b, z)):
        (out / (key + ".dm02")).write_bytes(code)
        (out / (key + ".akina")).write_text(t, encoding="utf8")
        put_wav(out / (key + ".wav"), sound)
    delta = np.sqrt(np.mean((y - z).reshape(-1, 480) ** 2, axis=1))
    values = [
        dict(
            i=int(i),
            sample=int((origin + i) * 480),
            inside=bool(label[i]),
            dio=float(d["dio"][i]),
            raw=trace["pitch"][i]["rawHz"],
            fold=trace["pitch"][i]["foldedHz"],
            median=trace["pitch"][i]["medianHz"],
            before=trace["rows"][i]["f0"],
            after=alt[i]["f0"],
        )
        for i in np.flatnonzero(select)
    ]
    rec = dict(
        part=part,
        origin=origin,
        counts=counts,
        changes=changes,
        points=values,
        bands=series(x, y, z, select, label),
        rms=delta.tolist(),
        paths={p.name: digest(p) for p in out.iterdir() if p.is_file()},
        inputs={
            name: digest(root / part / name)
            for name in ("interval.json", "frames.study.npz", "voice.dm.json", "events.json")
        },
    )
    save(out / "review.json", rec)
    return counts


def run(root, source, out):
    plan = read(root / "plan.json")
    if (
        read(root / "locked.json")["plan"] != digest(root / "plan.json")
        or plan["code"] != fingerprint()
        or digest(source) != plan["wav_sha256"]
    ):
        raise ValueError("Use the original recording and the audit code")
    fresh(out)
    x = load_wav(source)
    result = {}
    for part in ("train", "holdout"):
        if not (root / part / "events.json").exists():
            continue
        result[part] = analyze(root, part, x, out / part)
        print(part, result[part], flush=True)
    save(
        out / "review.json",
        dict(
            counts=result,
            engine=digest(ENGINE),
            implementation=digest(__file__),
            plan=digest(root / "plan.json"),
        ),
    )


if __name__ == "__main__":
    os.umask(0o077)
    cli = argparse.ArgumentParser(description=__doc__)
    for k in ("study", "wav", "out"):
        cli.add_argument(k, type=Path)
    a = cli.parse_args()
    run(a.study, a.wav, a.out)
