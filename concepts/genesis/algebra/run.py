"""Offline Genesis laboratory. See README.md for the private working layout."""

import argparse
import hashlib
import json
import os
from pathlib import Path

import numpy as np
from compose import compile_reading
from io_local import fresh, put_wav, read, save
from synth import akina, fs01, play


def write_take(
    root, model, text, options, direction, speed, offset, contrast, gain, link, variants=False
):
    ev, lanes = compile_reading(
        text,
        model,
        options=options,
        direction=direction,
        speed=speed,
        offset=offset,
        contrast=contrast,
        gain=gain,
        link=link,
        variants=variants,
    )
    score, report = akina(lanes)
    code = fs01(lanes)
    path = root / "voice.koe"
    with path.open("xb") as f:
        f.write(code)
    with (root / "body.akina").open("x", encoding="utf8") as f:
        f.write(score)
    tracks = dict(genesis=play(code), akina=play(score, "render"))
    if not all(len(wav) == len(lanes["pitch"]) * 480 for wav in tracks.values()):
        raise ValueError("Rendered length differs from the event clock")
    peak = max(float(np.max(abs(x))) for x in tracks.values())
    master = min(1.0, 0.98 / max(1.0e-10, peak))
    for key, v in tracks.items():
        put_wav(root / (key + ".wav"), v * master)
    save(
        root / "trace.json",
        dict(
            text=text,
            events=ev,
            options=options,
            direction=direction,
            speed=speed,
            offset=offset,
            contrast=contrast,
            gain=gain,
            link=link,
            variants=variants,
            master=master,
            dm02=report,
            pitch_hz=lanes["pitch"].tolist(),
            level_db=lanes["rows"][:, -1].tolist(),
        ),
    )
    return dict(hops=len(lanes["pitch"]), peak=peak, gain=master, clamped=len(report["clamped"]))


def main(argv=None):
    os.umask(0o077)
    cli = argparse.ArgumentParser(description=__doc__)
    sub = cli.add_subparsers(dest="command", required=True)
    for cmd in ("fit", "verify"):
        job = sub.add_parser(cmd)
        job.add_argument("wav", type=Path)
        job.add_argument("study", type=Path)
        job.add_argument("--model", required=True, type=Path, help="Local CTC model directory")
        job.add_argument("--julius", type=Path)
        job.add_argument("--hmm", type=Path)
        if cmd == "fit":
            job.add_argument(
                "--until", type=float, required=True, help="Exclusive training end in seconds"
            )
            job.add_argument(
                "--holdout", type=float, required=True, help="First test time in seconds"
            )
    extend = sub.add_parser("add-stop", help="Fill a missing stop context from the same speaker")
    extend.add_argument("laws", type=Path)
    extend.add_argument("extra", type=Path, help="Same speaker and style, additional observations")
    extend.add_argument("key", help="One stop and following vowel, e.g. 'p|e'")
    extend.add_argument("out", type=Path, help="New private directory outside Git")
    say = sub.add_parser("say")
    say.add_argument("laws", type=Path)
    say.add_argument("reading")
    say.add_argument("out", type=Path)
    say.add_argument(
        "--options", default="UAP", help="Learned context switches, empty string for none"
    )
    say.add_argument(
        "--direction", default="auto", choices=["pooled", "rise", "fall", "auto", "level"]
    )
    say.add_argument("--speed", type=float, default=1.0)
    say.add_argument("--offset", type=float, default=0.0, help="Semitones")
    say.add_argument("--contrast", type=float, default=1.0)
    say.add_argument("--gain", type=float, default=0.0, help="dB")
    say.add_argument("--link", action="store_true")
    say.add_argument("--variants", action="store_true", help="Use evidenced i/u devoicing contexts")
    desk = sub.add_parser("desk")
    desk.add_argument("laws", type=Path)
    desk.add_argument("out", type=Path)
    desk.add_argument("--report", type=Path)
    desk.add_argument("--reading", action="append", help="Preset kana. Repeatable.")
    desk.add_argument(
        "--reference", type=Path, help="Include one private training excerpt with measured tracks"
    )
    desk.add_argument(
        "--group", type=int, action="append", help="Zero-based training group, repeatable"
    )
    desk.add_argument(
        "--phrase", action="append", help="Optional kana for direct comparison, repeatable"
    )
    args = cli.parse_args(argv)
    if args.command == "fit":
        from audit import prepare

        result = prepare(args, fresh(args.study))
    elif args.command == "verify":
        from audit import verify
        from io_local import private

        result = verify(args, private(args.study))
    elif args.command == "add-stop":
        from articulation import add_stop_context

        base, extra = args.laws.read_bytes(), args.extra.read_bytes()
        updated = add_stop_context(json.loads(base), json.loads(extra), args.key)
        root = fresh(args.out)
        dest = root / "voice.laws.json"
        save(dest, updated)
        save(root / "source.json", dict(
            key=args.key, base=hashlib.sha256(base).hexdigest(),
            extra=hashlib.sha256(extra).hexdigest(),
            output=hashlib.sha256(dest.read_bytes()).hexdigest(),
        ))
        result = dict(added=args.key)
    elif args.command == "say":
        result = write_take(
            fresh(args.out),
            read(args.laws),
            args.reading,
            args.options,
            args.direction,
            args.speed,
            args.offset,
            args.contrast,
            args.gain,
            args.link,
            args.variants,
        )
    else:
        from page import build

        result = build(args, fresh(args.out))
    print(json.dumps(result, ensure_ascii=False, allow_nan=False))


if __name__ == "__main__":
    main()
