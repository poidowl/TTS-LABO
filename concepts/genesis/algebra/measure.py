"""Freeze observations separately from fitting and replay."""

import hashlib
import io
import json
import wave
from pathlib import Path

import numpy as np
from align import align, reconcile
from io_local import bridge, load_wav, read, save
from labels import Annotator


def wav_bytes(x):
    stream = io.BytesIO()
    with wave.open(stream, "wb") as f:
        f.setparams((1, 2, 48000, 0, "NONE", "NONE"))
        f.writeframes(np.clip(np.rint(x * 32768), -32768, 32767).astype("<i2").tobytes())
    return stream.getvalue()


def rms_db(x):
    return 10 * np.log10(np.maximum(1e-12, np.mean(x.reshape(-1, 480) ** 2, axis=1)))


def annotate(x, out, model, julius, hmm, mimi_bank=None, mimi_rules=None):
    """Do not let CTC padding, F0 history or windowing cross a split."""
    import sys

    import pyworld as pw
    from scipy.signal import resample_poly

    mono = resample_poly(x, 1, 3)
    if mimi_bank is not None:
        genesis_dir = str(Path(__file__).resolve().parents[1])
        if genesis_dir not in sys.path:
            sys.path.insert(0, genesis_dir)
        from mimi_phones.bank import load_bank
        from mimi_phones.search import analyze_waveform

        bank = load_bank(mimi_bank)
        ref_rules = read(mimi_rules) if mimi_rules is not None else None
        ev_doc = analyze_waveform(
            x,
            48000,
            bank,
            mode="free",
            rules=ref_rules,
            recording_id=out.name,
            origin_sample=0,
        )
        events = ev_doc.pop("genesis_events")
        save(out / "mimi.evidence.json", ev_doc)
        save(out / "mimi.withheld.json", ev_doc["genesis_bridge"]["summary"])
        save(out / "events.json", events)
    else:
        analyser = Annotator(model)
        labels, raw, norm = analyser.estimate(mono)
        save(out / "phones.labels.json", labels)
        np.savez_compressed(out / "phones.ctc.npz", logp=raw, normalized=norm)
        rough = align(mono, labels, julius, hmm)
        events = reconcile(rough, rms_db(x))
        save(out / "events.json", events)
    score = json.loads(bridge("measure", wav_bytes(x)))
    save(out / "voice.dm.json", score)
    f, t = pw.dio(mono, 16000, frame_period=10.0, f0_floor=85.0, f0_ceil=680.0)
    f = pw.stonemask(mono, f, t, 16000)[: len(x) // 480].copy()
    # DIO values are at hop starts. Use these samples as local periods for a
    # centred envelope, while retaining DIO's own time grid for pitch fitting.
    y = resample_poly(x, 1, 2)
    t = (np.arange(len(f)) + 0.5) / 100
    sp = pw.cheaptrick(y, f, t, 24000, fft_size=1024)[:, ::4]
    ap = pw.d4c(y, f, t, 24000, fft_size=1024)[:, ::4]
    return observe(x, events, score, f, sp, ap)


def observe(x, events, score, f, sp, ap):
    n = len(x) // 480
    if not (
        len(x) == n * 480
        and len(score["rows"]) == len(score["pitch"]) == n == len(f)
        and sp.shape == ap.shape == (n, 129)
    ):
        raise ValueError("Unaligned measurements")

    def field(key):
        return np.array([h[key] or 0.0 for h in score["pitch"]])

    raw, corr = field("rawHz"), field("selectedCorr")
    db = rms_db(x)
    both = (f > 0) & (raw > 0)
    dist = np.abs(12 * np.log2(np.maximum(f, 1) / np.maximum(raw, 1)))
    agree = both & (dist <= 0.75) & (corr >= 0.7) & (db >= -55.0)
    # In particular, never fold octave disagreements back into the fit.
    pitch = np.where(agree, 12 * np.log2(np.maximum(f, 1) / 220), np.nan)
    dm = np.array(
        [[row[k] for k in ("f1", "f2", "f3", "nasal", "constr", "place")] for row in score["rows"]]
    )
    dm_active = np.array([row["driveDb"] > -90 for row in score["rows"]])
    if not all(np.isfinite(z).all() for z in [db, sp, ap, f, raw, corr, dm]):
        raise ValueError("Non-finite analysis")
    # A relative power density in 93.75 Hz steps. The level has its own lane.
    spec = 10 * np.log10(np.maximum(sp / np.maximum(1e-18, sp.mean(axis=1, keepdims=True)), 1e-8))
    return dict(
        events=events,
        db=db,
        pitch=pitch,
        dio=f,
        raw=raw,
        corr=corr,
        spec=spec,
        ap=np.clip(ap, 0, 1),
        dm=dm,
        active=dm_active,
    )


def archive(source, start, stop, out, model, julius, hmm, mimi_bank=None, mimi_rules=None):
    x = load_wav(source, start, stop)
    if len(x) % 480:
        raise ValueError("Use whole 10 ms intervals")
    a = annotate(x, out, model, julius, hmm, mimi_bank=mimi_bank, mimi_rules=mimi_rules)
    np.savez_compressed(out / "frames.study.npz", **{k: v for k, v in a.items() if k != "events"})
    save(
        out / "interval.json",
        dict(
            start=round(start * 48000),
            end=round(start * 48000) + len(x),
            sr=48000,
            pcm16_sha256=hashlib.sha256(np.rint(x * 32768).astype("<i2")).hexdigest(),
            ear="mimi" if mimi_bank is not None else "ctc",
            aligned=True if mimi_bank is not None else bool(julius),
            ctc=len(a["events"]),
        ),
    )
    return a


def reopen(out):
    out = Path(out)
    with np.load(out / "frames.study.npz", allow_pickle=False) as z:
        return dict(events=read(out / "events.json"), **dict(z))
