#!/usr/bin/env python3
"""
tools/carbon-eval/asr_cer_runner.py — 1-command external ASR CER aggregator (JSON).

Backends:
  - faster-whisper : faster_whisper.WhisperModel (language="ja", beam_size=5)
  - kanaria        : Parakeet-Inc/kanaria via concepts/bunshin/kanaria_asr_eval.py
  - jidou          : zero-doping pure-DSP MIMI-Jidou (耳道) backend pre-evaluated by Node.js
  - mock           : deterministic offline smoke backend (returns reference kana)
"""
from __future__ import annotations
import argparse
import json
import os
import sys
from pathlib import Path

IGNORE_CHARS = set(" 、。，．！？!?「」『』・\t\r\n 　,.")


def normalize_text(s: str) -> str:
    return "".join(ch for ch in (s or "") if ch not in IGNORE_CHARS)


def levenshtein_breakdown(ref: str, hyp: str) -> dict:
    r = normalize_text(ref)
    h = normalize_text(hyp)
    n, m = len(r), len(h)
    if n == 0:
        return {
            "refChars": 0,
            "hypChars": m,
            "substitutions": 0,
            "insertions": m,
            "deletions": 0,
            "edits": m,
            "cerPct": 0.0 if m == 0 else 100.0,
            "exact": m == 0,
        }
    # dp[i][j] = (cost, subs, ins, dels)
    dp = [[(0, 0, 0, 0)] * (m + 1) for _ in range(n + 1)]
    for i in range(1, n + 1):
        dp[i][0] = (i, 0, 0, i)
    for j in range(1, m + 1):
        dp[0][j] = (j, 0, j, 0)
    for i in range(1, n + 1):
        rc = r[i - 1]
        row = dp[i]
        prev_row = dp[i - 1]
        for j in range(1, m + 1):
            hc = h[j - 1]
            sc, ss, si, sd = prev_row[j - 1]
            sub_cand = (sc + (0 if rc == hc else 1), ss + (0 if rc == hc else 1), si, sd)
            dc, ds, di, dd = prev_row[j]
            del_cand = (dc + 1, ds, di, dd + 1)
            ic, is_, ii, id_ = row[j - 1]
            ins_cand = (ic + 1, is_, ii + 1, id_)
            best = sub_cand
            if del_cand[0] < best[0]:
                best = del_cand
            if ins_cand[0] < best[0]:
                best = ins_cand
            row[j] = best
    cost, subs, ins, dels = dp[n][m]
    return {
        "refChars": n,
        "hypChars": m,
        "substitutions": subs,
        "insertions": ins,
        "deletions": dels,
        "edits": cost,
        "cerPct": round(100.0 * cost / n, 2),
        "exact": cost == 0,
    }


def load_transcriber(backend: str, model: str | None):
    if backend == "mock":
        return lambda entry: entry.get("kana") or entry.get("text") or ""

    if backend == "jidou":
        return lambda entry: entry.get("hyp") or ""

    if backend == "faster-whisper":
        from faster_whisper import WhisperModel

        model_name = model or os.environ.get("FASTER_WHISPER_MODEL", "large-v3")
        device = os.environ.get("FASTER_WHISPER_DEVICE", "auto")
        compute_type = os.environ.get("FASTER_WHISPER_COMPUTE_TYPE", "default")
        wm = WhisperModel(model_name, device=device, compute_type=compute_type)

        def _transcribe_fw(entry):
            segs, _ = wm.transcribe(entry["wav"], language="ja", beam_size=5, vad_filter=False)
            return "".join(seg.text for seg in segs).strip()

        return _transcribe_fw

    if backend == "kanaria":
        repo_root = Path(__file__).resolve().parents[2]
        kanaria_dir = repo_root / "concepts" / "bunshin"
        sys.path.insert(0, str(kanaria_dir))
        from kanaria_asr_eval import KanariaEvaluator

        model_dir = model or os.environ.get("KANARIA_MODEL_DIR")
        if not model_dir:
            raise SystemExit("kanaria backend requires --model <dir> or KANARIA_MODEL_DIR")
        ev = KanariaEvaluator(model_dir)
        return lambda entry: ev.transcribe(Path(entry["wav"]))

    raise SystemExit(f"Unsupported backend: {backend}")


def evaluate_manifest(entries: list[dict], backend: str, model: str | None) -> dict:
    transcribe = load_transcriber(backend, model)
    records = []
    by_system = {}

    for entry in entries:
        hyp = transcribe(entry)
        text_ref = entry.get("text", "")
        kana_ref = entry.get("kana", text_ref)
        text_m = levenshtein_breakdown(text_ref, hyp)
        kana_m = levenshtein_breakdown(kana_ref, hyp)
        best_cer = min(text_m["cerPct"], kana_m["cerPct"])
        best_ref = "kana" if kana_m["cerPct"] <= text_m["cerPct"] else "text"

        rec = {
            "system": entry["system"],
            "id": entry["id"],
            "category": entry.get("category", ""),
            "text": text_ref,
            "kana": kana_ref,
            "hyp": hyp,
            "textCer": text_m,
            "kanaCer": kana_m,
            "bestCerPct": best_cer,
            "bestRef": best_ref,
            **({"jidou": entry["jidou"]} if "jidou" in entry else {}),
        }
        records.append(rec)

        agg = by_system.setdefault(
            entry["system"],
            {
                "utterances": 0,
                "textEdits": 0,
                "textRefChars": 0,
                "textCerSum": 0.0,
                "textExact": 0,
                "kanaEdits": 0,
                "kanaRefChars": 0,
                "kanaCerSum": 0.0,
                "kanaExact": 0,
                "bestCerSum": 0.0,
                "bestExact": 0,
                "jidouCount": 0,
                "jidouClosedLoopSum": 0.0,
                "jidouLambdaSum": 0.0,
            },
        )
        agg["utterances"] += 1
        agg["textEdits"] += text_m["edits"]
        agg["textRefChars"] += text_m["refChars"]
        agg["textCerSum"] += text_m["cerPct"]
        agg["textExact"] += 1 if text_m["exact"] else 0
        agg["kanaEdits"] += kana_m["edits"]
        agg["kanaRefChars"] += kana_m["refChars"]
        agg["kanaCerSum"] += kana_m["cerPct"]
        agg["kanaExact"] += 1 if kana_m["exact"] else 0
        agg["bestCerSum"] += best_cer
        agg["bestExact"] += 1 if (text_m["exact"] or kana_m["exact"]) else 0
        if "jidou" in entry and isinstance(entry["jidou"], dict):
            agg["jidouCount"] += 1
            agg["jidouClosedLoopSum"] += float(entry["jidou"].get("closedLoopErbMaeDb", 0.0))
            agg["jidouLambdaSum"] += float(entry["jidou"].get("lambda0", 1.0))

    summary = {}
    for sys_name, a in by_system.items():
        u = max(1, a["utterances"])
        summary[sys_name] = {
            "utterances": a["utterances"],
            "textMicroCerPct": round(100.0 * a["textEdits"] / max(1, a["textRefChars"]), 2),
            "textMacroCerPct": round(a["textCerSum"] / u, 2),
            "textExact": a["textExact"],
            "kanaMicroCerPct": round(100.0 * a["kanaEdits"] / max(1, a["kanaRefChars"]), 2),
            "kanaMacroCerPct": round(a["kanaCerSum"] / u, 2),
            "kanaExact": a["kanaExact"],
            "bestMacroCerPct": round(a["bestCerSum"] / u, 2),
            "bestExact": a["bestExact"],
            **(
                {
                    "jidouMeanClosedLoopErbMaeDb": round(a["jidouClosedLoopSum"] / a["jidouCount"], 3),
                    "jidouMeanLambda0": round(a["jidouLambdaSum"] / a["jidouCount"], 4),
                }
                if a["jidouCount"] > 0
                else {}
            ),
        }

    return {
        "backend": backend,
        "model": model or ("reference_kana" if backend == "mock" else ("mimi-jidou-v1-pure-dsp" if backend == "jidou" else "env_or_default")),
        "summary": summary,
        "utterances": records,
    }


def main():
    ap = argparse.ArgumentParser(description="Score Carbon/Genesis/VOICEVOX WAV manifest with CER JSON output")
    ap.add_argument("--manifest", required=True, help="JSON manifest produced by run_asr_cer.mjs")
    ap.add_argument("--backend", choices=("faster-whisper", "kanaria", "jidou", "mock"), required=True)
    ap.add_argument("--model", default=None, help="Whisper model name or Kanaria model directory")
    ap.add_argument("--out", required=True, help="Output JSON report path")
    args = ap.parse_args()

    entries = json.loads(Path(args.manifest).read_text(encoding="utf-8"))
    report = evaluate_manifest(entries, args.backend, args.model)
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(f"[carbon-eval] backend={args.backend} -> {out_path}")
    for sys_name, s in report["summary"].items():
        print(
            f"  {sys_name:16s} | n={s['utterances']} | kanaMicroCER={s['kanaMicroCerPct']:.2f}% "
            f"| textMicroCER={s['textMicroCerPct']:.2f}% | bestMacroCER={s['bestMacroCerPct']:.2f}% "
            f"| exact={s['bestExact']}/{s['utterances']}"
        )


if __name__ == "__main__":
    main()
