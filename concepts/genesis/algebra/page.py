"""Make an offline, private instrument. Inline fixed local source files only."""

import base64
import json
import re

import numpy as np
from algebra import context, reading
from articulation import stop_peak
from audit import digest
from compose import control
from io_local import HERE, load_wav, read
from learn import phrases, trend
from listening import bands
from measure import reopen, wav_bytes
from order import order_summary
from synth import fs01, play


def inline_source():
    """Small static bundler, deliberately limited to our own import grammar."""
    akina = HERE.parents[1] / "akina" / "neon"
    sources = []
    source = (HERE / "desk-buffer.js").read_text(encoding="utf8")
    sources.append(source)
    dec = (HERE.parent / "on_air" / "sparkless.cjs").read_text(encoding="utf8")
    dec = dec.replace("module.exports = sparklessV2()", "const sparkless=sparklessV2()")
    sources.append(dec)
    bindings = {
        "./codec.mjs": "codec",
        "./resolver.mjs": "resolver",
        "../../akina/neon/codec.mjs": "codec",
        "../../akina/neon/resolver.mjs": "resolver",
        "../../akina/neon/score.mjs": "score",
    }
    for key, file in [
        ("codec", akina / "codec.mjs"),
        ("resolver", akina / "resolver.mjs"),
        ("score", akina / "score.mjs"),
        ("engine", HERE / "desk-engine.mjs"),
    ]:
        body = file.read_text(encoding="utf8")
        body = re.sub(r"""import\s+sparkless\s+from\s+["']../on_air/sparkless.cjs["'];""", "", body)

        def inject(m):
            return "const {" + m[1] + "} = " + bindings[m[2]] + ";"

        body = re.sub(r"""import\s*\{([^}]+)\}\s*from\s*["']([^"']+)["'];""", inject, body)
        names = re.findall(r"^export (?:function|const) (\w+)", body, flags=re.M)
        body = re.sub(r"^export ", "", body, flags=re.M)
        sources.append(
            "const " + key + "=(()=>{\n" + body + "\nreturn {" + ",".join(names) + "};})();"
        )
    sources.append((HERE / "desk-ui.js").read_text(encoding="utf8"))
    code = "\n".join(sources)
    if "</script" in code.lower():
        raise ValueError("Script tag in bundled source")
    return code


def training_groups(laws, source, selected):
    path = laws.parent / "train"
    plan = read(laws.parent / "plan.json")
    if digest(source) != plan["wav_sha256"] or plan["fit"][0] != 0:
        raise ValueError("Expected the same local recording used for fitting")
    d = reopen(path)
    groups = phrases(d["events"])
    if (
        not selected
        or len(set(selected)) != len(selected)
        or any(g < 0 or g >= len(groups) for g in selected)
    ):
        raise ValueError("Specify distinct zero-based training groups")
    if sum(groups[g][-1]["hi"] - groups[g][0]["lo"] for g in selected) > 3000:
        raise ValueError("Choose at most 30 seconds in total")
    if read(laws.parent / "locked.json")["model"] != digest(laws):
        raise ValueError("A reference comparison needs the original fitted laws")
    x = load_wav(source, 0, plan["fit"][1] / 48000)
    cmd = read(path / "voice.dm.json")
    model = read(laws)
    return [excerpt(groups[j], d, cmd, x, model) for j in selected]


def excerpt(r, d, cmd, x, model):
    a, b = r[0]["lo"], r[-1]["hi"]
    # Keep training landmarks, the supplied signal and the two analysis
    # candidates in a separate reference panel. They never enter the keyboard.
    source_rows = []
    for i in range(a, b):
        row = cmd["pitch"][i]
        source_rows.append(
            dict(
                raw=row["rawHz"],
                folded=row["foldedHz"],
                encoded=row["encodedHz"],
                dio=float(d["dio"][i]),
                agree=bool(np.isfinite(d["pitch"][i])),
                db=float(d["db"][i]),
                candidates=row["peaks"],
                corr=row["selectedCorr"],
            )
        )
    s = slice(a, b)
    freq = d["dio"][s]
    ctrl = dict(
        rows=np.column_stack(
            (d["spec"][s], d["ap"][s][:, [0, 32, 64, 96, 128]], d["dm"][s], d["db"][s])
        ),
        pitch=np.where(freq > 0, freq, 290.0),
        rest=d["db"][s] < -82.0,
    )
    # D4C returns unity aperiodicity for DIO-unvoiced rows. Enforce that
    # explicitly so the placeholder frequency cannot create an oscillator.
    ctrl["rows"][freq <= 0, 129:134] = 1
    # This diagnostic deliberately follows the analyser, unlike new utterances.
    y = play(fs01(ctrl))
    score = list(
        context(
            [
                dict(symbol=e["symbol"], mode="pooled", group=0, lo=e["lo"] - a, hi=e["hi"] - a)
                for e in r
            ]
        )
    )
    yp = play(fs01(control(model, score, "AP")))
    # Apply the same output safety attenuation to all three files, if needed.
    input_pcm = x[480 * a : 480 * b]
    gain = min(1.0, 0.99 / max(1.0e-9, float(abs(y).max()), float(abs(yp).max())))
    audio = {"source": input_pcm, "replay": y, "clocked": yp}
    spectra = {k: bands(z * gain).tolist() for k, z in audio.items()}

    def packet(x):
        return base64.b64encode(wav_bytes(x)).decode("ascii")

    for e in r:
        e["peak"] = stop_peak(e, d)
    return dict(
        a=a,
        b=b,
        events=r,
        rows=source_rows,
        spectra=spectra,
        **{k: packet(z * gain) for k, z in audio.items()},
        gain=gain,
        trend=trend(r, d),
    )


def build(args, out):
    laws = read(args.laws)
    if laws["version"] != 1:
        raise ValueError("Expected fitted laws v1")
    presets = args.reading or ["あのね、きこえる？", "ほしのひかり。", "ま、す、か、わ。"]
    readings = {
        s: [e["symbol"] for r, _ in reading(s) for e in r] for s in [*presets, *(args.phrase or [])]
    }
    refs = []
    if args.reference:
        refs = training_groups(args.laws, args.reference, args.group)
        for ref in refs:
            symbols = [e["symbol"] for e in ref["events"]]
            # Match supplied spellings with or without the I/U voicing distinction.
            normal = [q.lower() if q in ("I", "U") else q for q in symbols]
            for s, phones in readings.items():
                if phones == normal:
                    ref["reading"] = s
                    break
    elif args.group:
        raise ValueError("Missing reference")
    result = read(args.report) if args.report else None
    if result and "model_sha256" in result and result["model_sha256"] != digest(args.laws):
        raise ValueError("This report belongs to a different set of laws")
    train = args.laws.parent / "train" / "events.json"
    evidence = []
    if train.exists():
        for r in phrases(read(train)):
            evidence.append(
                [
                    dict(
                        symbol=e["symbol"],
                        lo=e["lo"],
                        hi=e["hi"],
                        trust=e["trust"],
                        matched=e["mate"] is not None,
                        adjusted=e["adjusted"],
                    )
                    for e in r
                ]
            )

    def safe(obj):
        return json.dumps(obj, ensure_ascii=False, separators=(",", ":"), allow_nan=False).replace(
            "<", r"\u003c"
        )

    stats = {}
    for key in ("landmarks", "clocks"):
        path = train.parent / (key + ".json")
        if path.exists():
            stats[key] = read(path)
    stats["order"] = order_summary(laws)
    data = dict(
        stats=stats, model=laws, presets=presets, references=refs, report=result, evidence=evidence
    )
    template = (HERE / "desk.html").read_text(encoding="utf8")
    licence = (HERE.parents[2] / "LICENSE").read_text(encoding="utf8")
    page = (
        template.replace("<!-- LICENCE -->", "<!--\n" + licence + "\n-->")
        .replace("/* BUNDLE */", inline_source())
        .replace("/* MEASUREMENTS */", safe(data))
    )
    with (out / "index.html").open("x", encoding="utf-8") as fp:
        fp.write(page)
    return dict(
        size=(out / "index.html").stat().st_size,
        presets=len(presets),
        includes_recording=bool(refs),
    )
