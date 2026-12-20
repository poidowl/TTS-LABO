"""Run the historical ear diagnostics and paired FS01 experiments locally."""
from collections import Counter
import json
import re
from pathlib import Path
import subprocess
import wave

import numpy as np

from research_data import LocalCTC, read_wav, write_wav
from studies import align

WORKER = Path(__file__).resolve().with_suffix(".mjs")


def recognize(ctx, folder, reading):
    # A stored baseline transcript cannot be reused for a re-rendered utterance.
    with ctx.lock:
        if ctx.decoder is None:
            ctx.decoder = LocalCTC(ctx.model)
        pair = {}
        for stem in ("base", "candidate"):
            _, got = ctx.decoder(folder/(stem+".wav"))
            edits = align(reading, got)
            pair[stem] = dict(decoded=got, edits=edits, cer=len(edits)/len(reading))
        return pair


def study(ctx, spec, out):
    method = spec["method"]
    paired = method != "ears"
    strength = spec.get("strength", 0.5)
    if type(strength) not in (int, float) or not 0 <= strength <= 1:
        raise ValueError("strength must be 0..1")
    features, clips, skipped = [], [], []
    counts = Counter()
    for row in ctx.rows:
        if paired and row["split"] != "test":
            continue
        i = row["id"]
        folder = out/str(i)
        folder.mkdir()
        clip = row["clip"].resolve()
        try:
            if not paired:
                read_wav(clip/"voice.wav")
            request = dict(clip=str(clip), reading=row["reading"], method=method, strength=strength)
            proc = subprocess.run(["node", str(WORKER)], cwd=folder, timeout=90,
                                  input=json.dumps(request), capture_output=True, text=True)
            if proc.returncode:
                error = next((s for s in proc.stderr.splitlines() if "Error:" in s), "Node failed")
                raise ValueError(error[:180])
            result = json.loads(proc.stdout)
        except (ValueError, OSError, wave.Error, EOFError, subprocess.TimeoutExpired) as exc:
            skipped.append(dict(id=i, error=str(exc)[:180]))
            continue
        base = result["base"]["features"]
        values = dict(id=i, **base)
        if paired:
            candidate = result["candidate"]["features"]
            values.update({"delta_"+k: candidate[k]-base[k] for k in sorted(candidate.keys() & base.keys())})
            if ctx.model:
                pair = recognize(ctx, folder, row["reading"])
                result["asr"] = pair
                values.update(base_cer=pair["base"]["cer"], candidate_cer=pair["candidate"]["cer"],
                              delta_cer=pair["candidate"]["cer"]-pair["base"]["cer"])
        counts.update(f["id"] for f in result["base"]["flags"])
        features.append(values)
        clips.append(dict(id=i, **result))
    if not features:
        raise ValueError("No eligible clips: " + str(skipped[:2]))
    summary = dict(n=len(features), skipped=len(skipped), common_flags=counts.most_common(5))
    if paired:
        summary["changed"] = sum(c["changed"] for c in clips)
        summary["strength"] = strength
        for key in ("delta_click", "delta_caress", "delta_flags", "delta_cer"):
            if key in features[0]:
                summary[key] = float(np.mean([r[key] for r in features]))
    return dict(summary=summary, features=features, clips=clips, skipped=skipped)


def certain_deletions(ref, got):
    """Exclude positions that can match or substitute in any optimal alignment."""
    def costs(a, b):
        table = [list(range(len(b)+1))]
        for i, x in enumerate(a, 1):
            row = [i]
            prev = table[-1]
            for j, y in enumerate(b, 1):
                row.append(min(row[-1]+1, prev[j]+1, prev[j-1]+(x != y)))
            table.append(row)
        return table
    left = costs(ref, got)
    right = costs(ref[::-1], got[::-1])
    best = left[-1][-1]
    return {i for i, x in enumerate(ref)
            if all(left[i][j]+(x != y)+right[len(ref)-1-i][len(got)-1-j] > best
                   for j, y in enumerate(got))}


def excerpts(ctx, result, out):
    """Use synthesis time spans, never infer a time from a text fraction."""
    by_id = {r["id"]: r for r in ctx.rows}
    clips = []
    for feature in result["features"]:
        if not feature["deleted"]:
            continue
        row = by_id[feature["id"]]
        ref = row["reading"]
        tokens = list(re.finditer(".[ぁぃぅぇぉゃゅょゎ]?", ref))
        try:
            trace = json.loads((row["clip"]/"trace.json").read_text())
            spans = [unit["output"] for unit in trace["selected"]]
            if trace["fallback"] or trace["moras"] != len(tokens) or len(spans) != len(tokens):
                continue
            x, sr = read_wav(row["clip"]/"voice.wav")
            last = 0
            for a,b in spans:
                if type(a) is not int or type(b) is not int or not last <= a < b <= len(x)*100/sr:
                    raise ValueError("bad trace")
                last = b
        except (OSError, ValueError, KeyError, TypeError, wave.Error, EOFError):
            continue
        lost = certain_deletions(ref, feature["decoded"])
        for token, (a,b) in zip(tokens, spans):
            if not lost.intersection(range(*token.span())):
                continue
            file = f'drop-{row["id"]}-{token.start()}.wav'
            write_wav(out/file, x[max(0,(a-15)*sr//100):(b+15)*sr//100], sr)
            clips.append(dict(id=row["id"], mora=token.group(), frames=[a,b], file=file))
    result["excerpts"] = clips
    result["summary"]["excerpt_count"] = len(clips)
