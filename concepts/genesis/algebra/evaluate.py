"""Held-out errors, including losses and coverage. No quality verdict."""

from collections import defaultdict

import numpy as np
from algebra import LEVEL, PHASES, UNVOICED
from articulation import stop_peak
from compose import control, proxy
from learn import context, duration, interp, observed_events, trend
from listening import score_audio
from voicing import check_variants

MODES = ["", "U", "A", "P", "UA", "UP", "AP", "UAP"]


def comparison(records, old, new):
    """Equal weight per event; bootstrap resamples whole CTC runs."""
    pairs = [
        (r["group"], r[old], r[new])
        for r in records
        if r.get(old) is not None and r.get(new) is not None
    ]
    if not pairs:
        return None
    a, b = np.asarray([(a, b) for _, a, b in pairs]).T
    d = b - a
    c = max(1, int(np.ceil(0.1 * len(d))))
    groups = defaultdict(list)
    for (g, _, _), v in zip(pairs, d, strict=True):
        groups[g].append(v)
    agg = np.array([[sum(t), len(t)] for t in groups.values()])
    ids = np.random.default_rng(1487).integers(0, len(agg), (3000, len(agg)))
    total = agg[ids].sum(1)
    return dict(
        n=len(pairs),
        runs=len(agg),
        base=float(a.mean()),
        tested=float(b.mean()),
        delta=float(d.mean()),
        wins=int((d < -1.0e-9).sum()),
        ties=int((abs(d) <= 1.0e-9).sum()),
        losses=int((d > 1.0e-9).sum()),
        worst_tenth=float(np.sort(d)[-c:].mean()),
        interval=np.quantile(total[:, 0] / total[:, 1], [0.025, 0.975]).tolist(),
    )


def abs_err(x, y):
    return float(abs(x - y).mean())


def per_event(runs, d, model):
    """Condition on proposed symbols and edges for A/P. Do not use held-out
    F0, amplitudes, spectrum or sentence trend to select a performance.
    """
    records = []
    for seq in runs:
        valid = []
        for item in seq:
            try:
                s = proxy(item["symbol"], model["A"]["targets"])
            except ValueError:
                # E.g., labelled consonant absent and no proxy. Do not invent data.
                s = None
            if not s:
                break
            valid.append(
                dict(
                    symbol=s,
                    requested=item["symbol"],
                    mode="pooled",
                    group=item["group"],
                    lo=item["lo"] - seq[0]["lo"],
                    hi=item["hi"] - seq[0]["lo"],
                )
            )
        if len(valid) != len(seq):
            records.extend(
                dict(symbol=e["symbol"], group=e["group"], at=e["lo"], reason="missing")
                for e in seq
            )
            continue
        events = list(context(valid))
        ctrl = {k: control(model, events, k) for k in ("", "A", "P", "AP")}
        if model["P"]["link"]:
            ctrl["link"] = control(model, events, "AP", link=True)
        for orig, ev in zip(seq, events, strict=True):
            a, b = orig["lo"], orig["hi"]
            sl = slice(ev["lo"], ev["hi"])
            phases = (np.arange(b - a) + 0.5) / (b - a)
            ref = orig["law"]
            r = dict(
                group=orig["group"],
                at=a,
                stop=b,
                symbol=orig["symbol"],
                prev=orig["prev"],
                post=orig["post"],
                zone=orig["zone"],
                trust=orig["trust"],
                label_pair=orig["mate"] is not None,
                proxy=ev["symbol"] if orig["symbol"] != ev["symbol"] else None,
                duration=b - a,
                conditioned_stop=bool(ev.get("release")),
            )
            r["ms0"] = abs(duration(model["U"], ev, False)[0] - (b - a)) * 10
            r["ms1"] = abs(duration(model["U"], ev)[0] - (b - a)) * 10
            r["round0"] = abs(max(2, round(duration(model["U"], ev, False)[0])) - (b - a)) * 10
            r["round1"] = abs(max(2, round(duration(model["U"], ev)[0])) - (b - a)) * 10
            for name, k in [("0", ""), ("1", "A"), ("p", "AP"), ("l", "link")]:
                if k not in ctrl:
                    continue
                x = ctrl[k]["rows"][sl]
                if b - a == 1:
                    z = np.repeat(x, len(PHASES), axis=0)
                else:
                    z = interp(x, PHASES, phases)
                err = z[:, 2:86] - ref[:, 2:86]
                r["shape" + name] = float(abs(err).mean())
                r["attack" + name] = float(abs(err[:2]).mean())
                r["motion" + name] = float(abs(np.diff(err, axis=0)).mean())
                r["level" + name] = abs_err(x[:, LEVEL], d["db"][a:b])
                r["ap" + name] = abs_err(z[:, 129:134], ref[:, 129:134])
                r["body" + name] = abs_err(z[:, 134:137], ref[:, 134:137])
            # Exclude unpitched frames from the pitch judge only.
            st = d["pitch"][a:b]
            j = np.isfinite(st)
            if j.any() and ev["symbol"] not in UNVOICED:
                r["pitched"] = int(j.sum())
                for name, k in [("0", ""), ("1", "P")]:
                    r["st" + name] = abs_err(12 * np.log2(ctrl[k]["pitch"][sl][j] / 220.0), st[j])
            peak = stop_peak(orig, d)
            if peak and peak["valid"] and ev.get("release"):
                r["actual_release"] = peak["at"] - a
                r["predicted_release"] = ev["release"]["offset"]
                for name, k in [("0", ""), ("1", "A")]:
                    x = ctrl[k]["rows"][sl]
                    high = x[:, LEVEL] + 10 * np.log10(np.mean(10 ** (0.1 * x[:, 17:86]), axis=1))
                    rise = np.diff(high)
                    r["rise" + name] = float(abs(peak["step"] - rise.max()))
                    r["burst" + name] = float(abs(peak["at"] - a - (1 + rise.argmax())) * 10)
            records.append(r)
    return records


def evaluate(model, obs, pcm=None):
    runs = observed_events(obs)
    rec = per_event(runs, obs, model)
    named = [r for r in rec if "reason" not in r and not r["proxy"]]
    confident = [r for r in named if r["trust"] >= 0.5 and r["label_pair"]]
    metrics = {
        "duration_ms": ["round0", "round1"],
        "shape_db": ["shape0", "shape1"],
        "onset_db": ["attack0", "attack1"],
        "motion_db": ["motion0", "motion1"],
        "pitch_st": ["st0", "st1"],
        "gain_db": ["level1", "levelp"],
        "joint_level_db": ["level0", "levelp"],
        "aperiodic": ["ap0", "ap1"],
        "tract_hz": ["body0", "body1"],
        "stop_ms": ["burst0", "burst1"],
        "stop_rise_db": ["rise0", "rise1"],
        "link_db": ["shapep", "shapel"],
    }

    def table(t):
        return {k: comparison(t, u, v) for k, (u, v) in metrics.items()}

    rendered = score_audio(runs, obs, model, pcm, comparison) if pcm is not None else None
    groupstats = {}
    for sym in sorted(set(e["symbol"] for e in named)):
        sub = [r for r in named if r["symbol"] == sym]
        groupstats[sym] = table(sub)
    dirs = [trend(r, obs) for r in runs]
    decl = [s for s in dirs if s is not None]
    return dict(
        variants=check_variants(runs, obs, model["A"]["variants"]),
        support=dict(
            runs=len(runs),
            labelled=len(rec),
            scored=len(named),
            confident=len(confident),
            paired=int(sum(e["mate"] is not None for e in obs["events"])),
            missing=sum("reason" in r for r in rec),
            proxy=sum(bool(r.get("proxy")) for r in rec),
            classified=len(decl),
            rise=sum(s > 0 for s in decl),
        ),
        proposed=table(named),
        sensitivity=table(confident),
        rendered=rendered,
        phones=groupstats,
        details=rec,
    )
