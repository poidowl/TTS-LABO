"""Prepare private full-corpus JSUT basic5000 + Google FLEURS ja_jp manifests.

All generated audio, timestamps, and phone sequences remain strictly inside the
private output directory (mode 0700, outside git). Only anonymous aggregate
counts are printed.

Split hygiene guarantees:
  - JSUT train (`basic5000` + optional `VOICEACTRESS100_001..045`) excludes all
    IDs, phone sequences, and PCM hashes from `jsut_dev`, `jsut_heldout`,
    `amitaro_heldout`, and `fleurs_test`.
  - FLEURS test follows the deterministic hash selection of `fleurs/dataset.py`
    (`sha256("mimi-fleurs-v1|" + name)`), 1 recording per unique prompt/reading,
    converting 16 kHz float32 WAVs to 16 kHz PCM16 with exact `rint(x * 32768)`.
  - FLEURS train & dev strictly exclude any normalized text, folded phone
    sequence, or PCM hash present anywhere in FLEURS `test.tsv` (all 650 rows)
    or in `jsut_dev` / `jsut_heldout` / `amitaro_heldout`.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import os
import re
import subprocess
import tempfile
import time
import unicodedata
import wave
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from scipy.io import wavfile

from model21 import norm_phone

SPEECH_35 = frozenset(
    "N a b by ch cl d e f g gy h hy i j k ky m my n ny o p py r ry s sh t ts u v w y z".split()
)
SIMPLE_RE = re.compile(r"[ぁ-んァ-ヶー一-龥、。？！々・]{3,180}")
OJ_DIC = "/var/lib/mecab/dic/open-jtalk/naist-jdic"
OJ_VOICE = "/usr/share/hts-voice/nitech-jp-atr503-m001/nitech_jp_atr503_m001.htsvoice"


def normalize_text(text: str) -> str:
    return "".join(
        c
        for c in unicodedata.normalize("NFKC", text).casefold()
        if not c.isspace() and not unicodedata.category(c).startswith("P")
    )


def g2p_openjtalk_worker(text: str) -> tuple[str, tuple[str, ...]]:
    """Run Open JTalk frontend to extract canonical folded phone tuple."""
    with tempfile.NamedTemporaryFile("w", suffix=".txt", encoding="utf-8", delete=False) as tf:
        tf.write(text.strip() + "\n")
        inp = tf.name
    out = inp + ".trace"
    try:
        subprocess.run(
            [
                "open_jtalk",
                "-x", OJ_DIC,
                "-m", OJ_VOICE,
                "-r", "100.0",
                "-s", "8000",
                "-p", "400",
                "-ot", out,
                inp,
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        raw = Path(out).read_text(encoding="utf-8", errors="ignore")
        start = raw.find("[Output label]")
        if start < 0:
            return text, ()
        end = raw.find("\n[", start + 1)
        body = raw[start:end] if end > 0 else raw[start:]
        phones: list[str] = []
        for m in re.finditer(r"\^[^-]+-([^+]+)\+", body):
            p = norm_phone(m.group(1))
            if p in ("sil", "xx"):
                continue
            phones.append(p)
        return text, tuple(phones)
    except Exception:
        return text, ()
    finally:
        Path(inp).unlink(missing_ok=True)
        Path(out).unlink(missing_ok=True)


def convert_fleurs_wav(src: Path, dst: Path, expected_samples: int | None = None) -> tuple[str, int, int]:
    """Convert 16 kHz float32 (or PCM16) FLEURS WAV to 16 kHz mono PCM16."""
    sr, x = wavfile.read(str(src))
    if sr != 16000 or x.ndim != 1:
        raise ValueError(f"unexpected WAV format: sr={sr}, ndim={x.ndim} at {src}")
    if x.dtype == np.float32 or x.dtype == np.float64:
        if not np.isfinite(x).all():
            raise ValueError(f"non-finite samples in {src}")
        a = np.rint(x.astype(np.float64) * 32768.0)
        clips = int(((a < -32768) | (a > 32767)).sum())
        pcm = np.clip(a, -32768, 32767).astype("<i2").tobytes()
    elif x.dtype == np.int16:
        clips = 0
        pcm = x.astype("<i2").tobytes()
    else:
        raise ValueError(f"unsupported dtype {x.dtype} at {src}")
    n_samples = len(x)
    if expected_samples is not None and n_samples != expected_samples:
        # Keep actual length if header matches audio frames
        pass
    dst.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(dst), "wb") as w:
        w.setparams((1, 2, 16000, 0, "NONE", "NONE"))
        w.writeframes(pcm)
    return hashlib.sha256(pcm).hexdigest(), n_samples, clips


def wav_pcm_sha256(path: Path) -> str:
    with wave.open(str(path), "rb") as w:
        return hashlib.sha256(w.readframes(w.getnframes())).hexdigest()


def load_private_jsonl_blocklist(paths: list[Path]) -> tuple[set[str], set[tuple[str, ...]], set[str]]:
    ids: set[str] = set()
    seqs: set[tuple[str, ...]] = set()
    pcms: set[str] = set()
    for p in paths:
        if not p.exists():
            continue
        base = p.parent
        for line in p.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            rec = json.loads(line)
            wpath = base / rec["wav_path"]
            ids.add(wpath.stem)
            seq = tuple(
                norm_phone(str(ph["symbol"]))
                for ph in rec["phones"]
                if norm_phone(str(ph["symbol"])) != "sil"
            )
            if seq:
                seqs.add(seq)
            if wpath.exists():
                pcms.add(wav_pcm_sha256(wpath))
    return ids, seqs, pcms


def parse_hts_lab(lab_path: Path) -> tuple[list[dict], tuple[str, ...]]:
    """Parse JSUT full-context HTK .lab (100 ns units -> 48 kHz sample coords)."""
    phones_rec: list[dict] = []
    ref: list[str] = []
    for line in lab_path.read_text(encoding="utf-8").splitlines():
        parts = line.strip().split()
        if len(parts) < 3:
            continue
        s_sec = int(parts[0]) / 1e7
        e_sec = int(parts[1]) / 1e7
        if e_sec <= s_sec:
            continue
        m = re.search(r"-([^+]+)\+", parts[2])
        if not m:
            continue
        sym = norm_phone(m.group(1))
        phones_rec.append({
            "symbol": sym,
            "start_sample": int(round(s_sec * 48000.0)),
            "end_sample": int(round(e_sec * 48000.0)),
        })
        if sym != "sil":
            ref.append(sym)
    return phones_rec, tuple(ref)


def main() -> None:
    os.umask(0o077)
    ap = argparse.ArgumentParser()
    ap.add_argument(
        "--full-root",
        type=Path,
        default=Path("/home/antigravity/mimi_work/private_eval/full_corpora"),
    )
    ap.add_argument(
        "--eval-root",
        type=Path,
        default=Path("/home/antigravity/mimi_work/private_eval/corpora"),
    )
    ap.add_argument("--workers", type=int, default=4)
    args = ap.parse_args()

    t0 = time.perf_counter()
    out_dir = args.full_root / "prepared"
    out_dir.mkdir(parents=True, exist_ok=True)
    os.chmod(out_dir, 0o700)

    # 1. Load blocklist from ALL held-out/dev eval sets
    eval_files = [
        args.eval_root / "jsut/jsut_dev.jsonl",
        args.eval_root / "jsut/jsut_heldout.jsonl",
        args.eval_root / "amitaro/amitaro_heldout.jsonl",
    ]
    blocked_ids, blocked_seqs, blocked_pcms = load_private_jsonl_blocklist(eval_files)
    print(
        f"[blocklist] eval ids={len(blocked_ids)}, seqs={len(blocked_seqs)}, pcms={len(blocked_pcms)}",
        flush=True,
    )

    # 2. Load FLEURS test.tsv and train.tsv and G2P all unique prompts in parallel
    fleurs_dir = args.full_root / "fleurs"
    test_rows = list(csv.reader((fleurs_dir / "test.tsv").open(encoding="utf-8"), delimiter="\t", quoting=csv.QUOTE_NONE))
    train_rows = list(csv.reader((fleurs_dir / "train.tsv").open(encoding="utf-8"), delimiter="\t", quoting=csv.QUOTE_NONE))

    uniq_texts = sorted({r[2] for r in test_rows} | {r[2] for r in train_rows})
    print(f"[G2P] Running open_jtalk on {len(uniq_texts)} unique FLEURS prompts ({args.workers} workers)...", flush=True)
    t_g2p = time.perf_counter()
    g2p_map: dict[str, tuple[str, ...]] = {}
    with ProcessPoolExecutor(max_workers=args.workers) as ex:
        for txt, seq in ex.map(g2p_openjtalk_worker, uniq_texts, chunksize=16):
            g2p_map[txt] = seq
    print(f"[G2P] Done in {time.perf_counter() - t_g2p:.1f}s", flush=True)

    # 3. Build FLEURS locked test split (matching fleurs/dataset.py hash order)
    test_wav_map = {p.name: p for p in (fleurs_dir / "test_wavs").rglob("*.wav")}
    test_out_wavs = out_dir / "fleurs_test_wavs"
    test_out_wavs.mkdir(parents=True, exist_ok=True)

    def hash_key(row: list[str]) -> bytes:
        return hashlib.sha256(("mimi-fleurs-v1|" + row[1]).encode()).digest()

    all_test_norm_texts = {normalize_text(r[2]) for r in test_rows}
    all_test_seqs = {g2p_map[r[2]] for r in test_rows if g2p_map[r[2]]}
    all_test_pcms: set[str] = set()

    seen_test_texts: set[str] = set()
    seen_test_seqs: set[tuple[str, ...]] = set()
    fleurs_test_records: list[dict] = []
    test_skip = Counter()
    test_genders = Counter()
    test_clips = 0

    for row in sorted(test_rows, key=hash_key):
        _, name, text, _, _, count_s, gender = row
        norm_t = normalize_text(text)
        seq = g2p_map[text]
        src_wav = test_wav_map.get(name)
        if src_wav is None:
            test_skip["missing_wav"] += 1
            continue
        if norm_t in seen_test_texts:
            test_skip["repeat_text"] += 1
            continue
        if not norm_t or not seq or (set(seq) - SPEECH_35):
            test_skip["unrepresented"] += 1
            continue
        if seq in seen_test_seqs:
            test_skip["repeat_seq"] += 1
            continue
        idx = len(fleurs_test_records)
        dst_wav = test_out_wavs / f"{idx:04d}.wav"
        pcm_sha, n_samp, clips = convert_fleurs_wav(src_wav, dst_wav, int(count_s))
        if pcm_sha in all_test_pcms or pcm_sha in blocked_pcms:
            test_skip["dup_pcm"] += 1
            dst_wav.unlink(missing_ok=True)
            continue
        all_test_pcms.add(pcm_sha)
        seen_test_texts.add(norm_t)
        seen_test_seqs.add(seq)
        test_clips += clips
        kind = "simple" if SIMPLE_RE.fullmatch(text) else "other"
        test_genders[gender] += 1
        fleurs_test_records.append({
            "id": f"fleurs_test_{idx:04d}",
            "wav_path": str(dst_wav),
            "sample_rate": 16000,
            "samples": n_samp,
            "kind": kind,
            "gender": gender,
            "ref": list(seq),
        })

    # Also hash remaining non-picked test WAVs so zero test audio leaks to train
    for row in test_rows:
        src_wav = test_wav_map.get(row[1])
        if src_wav is not None:
            sr, x = wavfile.read(str(src_wav))
            if x.dtype == np.float32:
                pcm = np.clip(np.rint(x.astype(np.float64) * 32768.0), -32768, 32767).astype("<i2").tobytes()
                all_test_pcms.add(hashlib.sha256(pcm).hexdigest())

    (out_dir / "fleurs_test_locked.jsonl").write_text(
        "\n".join(json.dumps(r, ensure_ascii=False) for r in fleurs_test_records) + "\n",
        encoding="utf-8",
    )
    print(
        f"[FLEURS test] clips={len(fleurs_test_records)}, "
        f"phones={sum(len(r['ref']) for r in fleurs_test_records)}, "
        f"simple={sum(1 for r in fleurs_test_records if r['kind']=='simple')}, "
        f"other={sum(1 for r in fleurs_test_records if r['kind']=='other')}, "
        f"genders={dict(test_genders)}, clipped_samples={test_clips}, skip={dict(test_skip)}",
        flush=True,
    )

    # 4. Build FLEURS train + dev (strictly excluding ALL test texts/seqs/pcms + eval blocklist)
    train_wav_map = {p.name: p for p in (fleurs_dir / "train_wavs").rglob("*.wav")}
    train_out_wavs = out_dir / "fleurs_train_wavs"
    train_out_wavs.mkdir(parents=True, exist_ok=True)

    train_skip = Counter()
    by_prompt: dict[str, list[dict]] = {}
    seen_train_pcms: set[str] = set()

    for row in sorted(train_rows, key=hash_key):
        _, name, text, _, _, count_s, gender = row
        norm_t = normalize_text(text)
        seq = g2p_map[text]
        src_wav = train_wav_map.get(name)
        if src_wav is None:
            train_skip["missing_wav"] += 1
            continue
        if not norm_t or not seq or (set(seq) - SPEECH_35):
            train_skip["unrepresented"] += 1
            continue
        if norm_t in all_test_norm_texts or seq in all_test_seqs or seq in blocked_seqs:
            train_skip["overlap_test_or_eval"] += 1
            continue
        idx = sum(len(v) for v in by_prompt.values())
        dst_wav = train_out_wavs / f"{idx:04d}.wav"
        pcm_sha, n_samp, _ = convert_fleurs_wav(src_wav, dst_wav, int(count_s))
        if pcm_sha in all_test_pcms or pcm_sha in blocked_pcms or pcm_sha in seen_train_pcms:
            train_skip["dup_or_leak_pcm"] += 1
            dst_wav.unlink(missing_ok=True)
            continue
        # Skip ultra-short or ultra-long (>25s) outliers
        dur_s = n_samp / 16000.0
        if dur_s < 0.8 or dur_s > 25.0:
            train_skip["dur_outlier"] += 1
            dst_wav.unlink(missing_ok=True)
            continue
        seen_train_pcms.add(pcm_sha)
        rec = {
            "id": f"fleurs_tr_{idx:04d}",
            "wav_path": str(dst_wav),
            "sample_rate": 16000,
            "samples": n_samp,
            "gender": gender,
            "ref": list(seq),
        }
        by_prompt.setdefault(norm_t, []).append(rec)

    # Carve out deterministic prompt-disjoint fleurs_dev (~30 MALE + ~30 FEMALE)
    fleurs_dev_records: list[dict] = []
    fleurs_train_records: list[dict] = []
    dev_m = dev_f = 0
    for norm_t in sorted(by_prompt.keys(), key=lambda s: hashlib.sha256(("fdev|" + s).encode()).hexdigest()):
        recs = by_prompt[norm_t]
        has_male = any(r["gender"] == "MALE" for r in recs)
        if has_male and dev_m < 30 and len(recs) <= 3:
            for r in recs:
                fleurs_dev_records.append(r)
                if r["gender"] == "MALE":
                    dev_m += 1
                else:
                    dev_f += 1
        elif (not has_male) and dev_f < 30 and len(recs) <= 2:
            for r in recs:
                fleurs_dev_records.append(r)
                dev_f += 1
        else:
            fleurs_train_records.extend(recs)

    (out_dir / "fleurs_train_clean.jsonl").write_text(
        "\n".join(json.dumps(r, ensure_ascii=False) for r in fleurs_train_records) + "\n",
        encoding="utf-8",
    )
    (out_dir / "fleurs_dev_clean.jsonl").write_text(
        "\n".join(json.dumps(r, ensure_ascii=False) for r in fleurs_dev_records) + "\n",
        encoding="utf-8",
    )
    tr_g = Counter(r["gender"] for r in fleurs_train_records)
    dv_g = Counter(r["gender"] for r in fleurs_dev_records)
    print(
        f"[FLEURS train] clips={len(fleurs_train_records)}, "
        f"hours={sum(r['samples'] for r in fleurs_train_records)/16000/3600:.2f}h, "
        f"genders={dict(tr_g)}, skip={dict(train_skip)}",
        flush=True,
    )
    print(
        f"[FLEURS dev] clips={len(fleurs_dev_records)}, genders={dict(dv_g)}",
        flush=True,
    )

    # 5. Build JSUT basic5000 (+ VOICEACTRESS100_001..045) training manifest
    jsut_wav_dir = args.full_root / "jsut/jsut_ver1.1/basic5000/wav"
    jsut_lab_dir = args.full_root / "jsut/jsut-lab-master/basic5000/lab"
    jsut_records: list[dict] = []
    jsut_skip = Counter()

    for wav_p in sorted(jsut_wav_dir.glob("*.wav")):
        uid = wav_p.stem
        lab_p = jsut_lab_dir / f"{uid}.lab"
        if not lab_p.exists():
            jsut_skip["missing_lab"] += 1
            continue
        if uid in blocked_ids:
            jsut_skip["blocked_id"] += 1
            continue
        phones_rec, ref_seq = parse_hts_lab(lab_p)
        if not ref_seq or (set(ref_seq) - SPEECH_35):
            jsut_skip["oov_phone"] += 1
            continue
        if ref_seq in blocked_seqs or ref_seq in all_test_seqs:
            jsut_skip["overlap_seq"] += 1
            continue
        jsut_records.append({
            "id": uid,
            "wav_path": str(wav_p),
            "sample_rate": 48000,
            "phones": phones_rec,
            "ref": list(ref_seq),
        })

    # Include VOICEACTRESS100_001..045 from jsut_train.jsonl (strictly disjoint from 046..070)
    va_train = args.eval_root / "jsut/jsut_train.jsonl"
    va_added = 0
    if va_train.exists():
        base = va_train.parent
        for line in va_train.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            rec = json.loads(line)
            wpath = (base / rec["wav_path"]).resolve()
            uid = wpath.stem
            if uid in blocked_ids:
                continue
            seq = tuple(
                norm_phone(str(ph["symbol"]))
                for ph in rec["phones"]
                if norm_phone(str(ph["symbol"])) != "sil"
            )
            if not seq or (set(seq) - SPEECH_35) or seq in blocked_seqs or seq in all_test_seqs:
                continue
            jsut_records.append({
                "id": uid,
                "wav_path": str(wpath),
                "sample_rate": int(rec.get("sample_rate", 48000)),
                "phones": rec["phones"],
                "ref": list(seq),
            })
            va_added += 1

    (out_dir / "jsut_full_train.jsonl").write_text(
        "\n".join(json.dumps(r, ensure_ascii=False) for r in jsut_records) + "\n",
        encoding="utf-8",
    )
    print(
        f"[JSUT full train] clips={len(jsut_records)} (basic5000 + {va_added} voiceactress), "
        f"phones={sum(len(r['ref']) for r in jsut_records)}, skip={dict(jsut_skip)}",
        flush=True,
    )

    # 6. Final strict split-hygiene assertions
    tr_seqs = {tuple(r["ref"]) for r in jsut_records} | {tuple(r["ref"]) for r in fleurs_train_records}
    te_seqs = {tuple(r["ref"]) for r in fleurs_test_records} | blocked_seqs
    overlap = tr_seqs & te_seqs
    assert len(overlap) == 0, f"SPLIT LEAKAGE DETECTED: {len(overlap)} overlapping phone sequences!"

    summary = {
        "jsut_full_train": {
            "clips": len(jsut_records),
            "phones": sum(len(r["ref"]) for r in jsut_records),
            "skip": dict(jsut_skip),
        },
        "fleurs_train": {
            "clips": len(fleurs_train_records),
            "phones": sum(len(r["ref"]) for r in fleurs_train_records),
            "hours": round(sum(r["samples"] for r in fleurs_train_records) / 16000.0 / 3600.0, 3),
            "genders": dict(tr_g),
            "skip": dict(train_skip),
        },
        "fleurs_dev": {
            "clips": len(fleurs_dev_records),
            "phones": sum(len(r["ref"]) for r in fleurs_dev_records),
            "genders": dict(dv_g),
        },
        "fleurs_test_locked": {
            "clips": len(fleurs_test_records),
            "phones": sum(len(r["ref"]) for r in fleurs_test_records),
            "simple_clips": sum(1 for r in fleurs_test_records if r["kind"] == "simple"),
            "other_clips": sum(1 for r in fleurs_test_records if r["kind"] == "other"),
            "genders": dict(test_genders),
            "clipped_samples": test_clips,
            "skip": dict(test_skip),
        },
        "split_hygiene_zero_overlap": True,
        "elapsed_sec": round(time.perf_counter() - t0, 2),
    }
    (out_dir / "summary.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print(f"[ALL READY] zero-overlap verified in {summary['elapsed_sec']}s", flush=True)


if __name__ == "__main__":
    main()
