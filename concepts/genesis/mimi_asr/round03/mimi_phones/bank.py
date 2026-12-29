"""Training and serialization of frozen MIMI phone reference banks.

Learns 7-phase prototypes, shrunk MAD dispersions, duration statistics, and
bigram transition counts from time-aligned recordings without WORLD or HuBERT.
"""

from __future__ import annotations

from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import numpy as np

from . import HOP_MS, PHASES, PHONES, SILENCE_LABELS, VERSION, family
from .dsp import ERB_CENTERS_HZ, ONSET_BANDS_HZ, measure_wav, read_wav_pcm16

FEATURE_GROUPS = ("shape", "onset", "periodicity", "transition")

MIN_SCALE = {
    "shape": 1.5,
    "onset": 1.2,
    "periodicity": 0.08,
    "transition": 0.6,
    "pitch": 1.5,
}

REQUIRED_MANIFEST_KEYS = (
    "recording_id",
    "speaker_id",
    "sentence_id",
    "source_recording_id",
    "wav_path",
    "label_source",
)


def load_manifest(manifest_path: Path | str, require_phones: bool = True) -> list[dict]:
    p = Path(manifest_path)
    if not p.exists():
        raise ValueError(f"Missing manifest file: {p}")
    lines = [ln.strip() for ln in p.read_text(encoding="utf-8").splitlines() if ln.strip()]
    if not lines:
        raise ValueError(f"Manifest is empty: {p}")
    records = []
    seen_ids = set()
    base_dir = p.parent
    for idx, ln in enumerate(lines, 1):
        rec = json.loads(ln)
        if not isinstance(rec, dict):
            raise ValueError(f"Expected an object on manifest line {idx}")
        missing = [k for k in REQUIRED_MANIFEST_KEYS if k not in rec or rec[k] in (None, "")]
        if require_phones and ("phones" not in rec or not isinstance(rec["phones"], list) or not rec["phones"]):
            missing.append("phones")
        if missing:
            raise ValueError(f"Manifest line {idx} missing required fields: {', '.join(missing)}")
        rid = str(rec["recording_id"])
        if rid in seen_ids:
            raise ValueError(f"Duplicate recording_id in manifest: {rid}")
        seen_ids.add(rid)
        wav_p = Path(rec["wav_path"])
        if not wav_p.is_absolute():
            wav_p = (base_dir / wav_p).resolve()
        if not wav_p.exists():
            raise ValueError(f"Missing WAV file referenced on line {idx}: {wav_p}")
        if require_phones:
            for phone in rec["phones"]:
                if not isinstance(phone, dict) or any(type(phone.get(key)) is not int
                                                     for key in ("start_sample", "end_sample")):
                    raise ValueError(f"Expected integer sample endpoints on manifest line {idx}")
        item = dict(rec)
        item["resolved_wav_path"] = str(wav_p)
        records.append(item)
    return records


def resample_7phase(feats: dict, lo: int, hi: int) -> dict:
    """Resample 10 ms feature lanes onto the 7 normalized phone phases."""
    if not (0 <= lo < hi <= feats["n_frames"]):
        raise ValueError(f"Invalid frame span [{lo}, {hi}) for n_frames={feats['n_frames']}")
    d = hi - lo
    t = lo + PHASES * d
    j = np.arange(lo, hi, dtype=np.float64)
    sigma = float(np.clip(d * 0.10, 0.48, 1.30))
    w = np.exp(-0.5 * ((t[:, None] - (j[None, :] + 0.5)) / sigma) ** 2)
    w /= np.maximum(1e-12, w.sum(axis=1, keepdims=True))

    out = {g: w @ feats[g][lo:hi] for g in FEATURE_GROUPS}
    p_slice = feats["pitch_st"][lo:hi]
    valid = np.isfinite(p_slice)
    out["voiced_ratio"] = float(np.mean(valid))
    if np.any(valid):
        wv = w[:, valid]
        s = wv.sum(axis=1)
        pitch_7 = np.where(s > 1e-6, (wv @ p_slice[valid]) / np.maximum(1e-12, s), np.nan)
    else:
        pitch_7 = np.full(len(PHASES), np.nan, dtype=np.float64)
    out["pitch"] = pitch_7
    return out


def phase_fit(it: dict, entry: dict) -> np.ndarray:
    """Per-phase standardized L1 costs shared by calibration and re-scoring."""
    weights = {"shape": 1.0, "onset": 0.65, "periodicity": 0.85, "transition": 0.70}
    return sum(
        weights[g] * np.mean(np.abs(it[g] - entry["templates"][g]) / entry["scales"][g], axis=1)
        for g in FEATURE_GROUPS
    ) / sum(weights.values())


class ReferenceOverlap(ValueError):
    """A reference recording appears among the targets."""


def check_no_split_leakage(bank: dict, records: list[dict], check_audio: bool = True) -> None:
    """Reject evaluation manifests that share IDs, source recordings, gain-scaled copies, or excerpts."""
    prov = bank.get("provenance", {})
    train_rec_ids = set(prov.get("recording_ids", []))
    train_src_ids = set(prov.get("source_recording_ids", []))
    train_sha = set(prov.get("wav_sha256s", []))
    train_whole = prov.get("whole_envelopes", [])
    train_windows = prov.get("window_envelopes", [])
    tw_arr = np.asarray(train_windows, dtype=np.float64) if train_windows else None
    twhole_arr = np.asarray(train_whole, dtype=np.float64) if train_whole else None

    for rec in records:
        rid = str(rec["recording_id"]) if "recording_id" in rec else None
        sid = str(rec["source_recording_id"]) if "source_recording_id" in rec else None
        if rid in train_rec_ids:
            raise ReferenceOverlap(f"Train/eval contamination: duplicate recording_id '{rid}'")
        if sid in train_src_ids:
            raise ReferenceOverlap(f"Train/eval contamination: shared source_recording_id '{sid}'")
        if check_audio:
            rid = rid or "unlabelled target"
            w = read_wav_pcm16(rec["resolved_wav_path"])
            if w["wav_sha256"] in train_sha:
                raise ReferenceOverlap(f"Train/eval contamination: identical WAV content for '{rid}'")
            sig = w["leakage_signature"]
            if sig["whole_env"] is not None and twhole_arr is not None:
                diffs = np.max(np.abs(twhole_arr - np.asarray(sig["whole_env"], dtype=np.float64)[None, :]), axis=1)
                if float(np.min(diffs)) < 0.025:
                    raise ReferenceOverlap(f"Train/eval contamination: gain-scaled copy of training audio detected in '{rid}'")
            if sig["windows"] and tw_arr is not None:
                ew = np.asarray(sig["windows"], dtype=np.float64)
                # Bound memory when checking a long target against many references.
                for start in range(0, len(tw_arr), 128):
                    diff = np.abs(ew[:, None, :] - tw_arr[None, start:start + 128, :])
                    if np.any((diff.mean(axis=2) < 0.015) & (diff.max(axis=2) < 0.035)):
                        raise ReferenceOverlap(f"Train/eval contamination: sliced excerpt of training audio detected in '{rid}'")


def _phone_boundaries(rec: dict, feats: dict, excluded: set[str]) -> dict[int, int]:
    """Round shared endpoints once, resolving half-hop ties without reusing frames."""
    hop, n_frames = feats["hop_samples"], feats["n_frames"]
    rid = rec["recording_id"]
    widths = {}
    prev_end = -1
    for item in rec["phones"]:
        start, end = item["start_sample"], item["end_sample"]
        if type(start) is not int or type(end) is not int or not (0 <= start < end <= feats["total_wav_samples"]):
            raise ValueError(f"Invalid phone sample span [{start}, {end}) in {rid}")
        if prev_end > start:
            raise ValueError(f"Overlapping phone annotations in {rid}")
        # Each endpoint carries the minimum width of the interval ending there.
        widths.setdefault(start, 0)
        sym = str(item["symbol"])
        widths[end] = int(sym not in SILENCE_LABELS and sym not in excluded)
        prev_end = end

    # Reserve room for later phones first. Only an exact half hop has two
    # nearest choices. An incomplete tail cannot supply an extra frame.
    latest = n_frames
    bounds = {}
    for sample, width in reversed(widths.items()):
        q, r = divmod(sample, hop)
        latest = min(latest, q + (2 * r >= hop))
        if latest < min(n_frames, q + (2 * r > hop)):
            raise ValueError(f"Cannot represent phone annotations on the {HOP_MS} ms grid in {rid} at sample {sample}")
        bounds[sample] = latest
        latest -= width

    # Keep the original round-to-even choice wherever it is feasible.
    previous = 0
    for sample, width in widths.items():
        previous = max(previous + width, min(bounds[sample], round(sample / hop)))
        bounds[sample] = previous
    return bounds


def train_bank(
    records: list[dict],
    exclude_phones: set[str] | frozenset[str] = frozenset(),
    exclude_pairs: set[tuple[str, str]] | frozenset[tuple[str, str]] = frozenset(),
    allow_custom_labels: bool = False,
) -> dict:
    """Build a frozen reference bank from aligned recordings with zero leakage from excluded items."""
    if not records:
        raise ValueError("Cannot train MIMI bank on empty record list")
    excluded_p = set(exclude_phones)
    excluded_bi = set(exclude_pairs)

    token_pool: dict[str, list[dict]] = defaultdict(list)
    speakers_by_phone: dict[str, set[str]] = defaultdict(set)
    pair_counts: Counter[str] = Counter()
    family_pair_counts: Counter[str] = Counter()

    rec_ids, src_ids, sha_list, spk_ids, sent_ids = [], [], [], set(), set()
    whole_envs: list[list[float]] = []
    window_envs_map: dict[tuple[float, ...], list[float]] = {}
    label_sources = Counter()

    for rec in records:
        feats = measure_wav(rec["resolved_wav_path"])
        bounds = _phone_boundaries(rec, feats, excluded_p)
        rec_ids.append(str(rec["recording_id"]))
        src_ids.append(str(rec["source_recording_id"]))
        sha_list.append(feats["wav_sha256"])
        sig = feats["leakage_signature"]
        if sig["whole_env"] is not None:
            whole_envs.append(sig["whole_env"])
        for wv in sig["windows"]:
            window_envs_map[tuple(wv)] = wv
        spk = str(rec["speaker_id"])
        spk_ids.add(spk)
        sent_ids.add(str(rec["sentence_id"]))
        label_sources[str(rec["label_source"])] += 1

        current_run: list[str] = []
        prev_end = -1
        for item in rec["phones"]:
            sym = str(item["symbol"])
            s_samp, e_samp = item["start_sample"], item["end_sample"]
            gap = prev_end >= 0 and s_samp > prev_end
            prev_end = e_samp

            if gap or sym in SILENCE_LABELS:
                if current_run:
                    pair_counts[f"{current_run[-1]}|#"] += 1
                    family_pair_counts[f"{family(current_run[-1])}|boundary"] += 1
                    current_run = []
                if sym in SILENCE_LABELS:
                    continue

            if sym in excluded_p:
                # Break run so excluded phone leaves zero trace in adjacent bigrams or features
                current_run = []
                continue

            if not allow_custom_labels and sym not in PHONES:
                raise ValueError(f"Unsupported phone symbol '{sym}' in {rec['recording_id']}")

            lo, hi = bounds[s_samp], bounds[e_samp]
            sampled = resample_7phase(feats, lo, hi)
            token_pool[sym].append(
                dict(
                    duration=hi - lo,
                    speaker_id=spk,
                    **sampled,
                )
            )
            speakers_by_phone[sym].add(spk)

            if not current_run:
                if ("#", sym) not in excluded_bi:
                    pair_counts[f"#|{sym}"] += 1
                    family_pair_counts[f"boundary|{family(sym)}"] += 1
                current_run = [sym]
            else:
                left = current_run[-1]
                if (left, sym) not in excluded_bi:
                    pair_counts[f"{left}|{sym}"] += 1
                    family_pair_counts[f"{family(left)}|{family(sym)}"] += 1
                current_run.append(sym)

        if current_run and (current_run[-1], "#") not in excluded_bi:
            pair_counts[f"{current_run[-1]}|#"] += 1
            family_pair_counts[f"{family(current_run[-1])}|boundary"] += 1

    if not token_pool:
        raise ValueError("No usable phone tokens remained after filtering manifest")

    # Compute global pooled MAD per feature lane ONLY from included tokens
    global_scale: dict[str, np.ndarray] = {}
    for g in FEATURE_GROUPS:
        residuals = []
        for sym, items in token_pool.items():
            arr = np.stack([it[g] for it in items], axis=0)  # (N_p, 7, D)
            med = np.median(arr, axis=0)
            residuals.append(np.abs(arr - med).reshape(-1, arr.shape[-1]))
        all_res = np.vstack(residuals)
        mad = 1.4826 * np.median(all_res, axis=0)
        global_scale[g] = np.maximum(MIN_SCALE[g], mad)

    # Global pitch dispersion across voiced tokens
    pitch_res = []
    for sym, items in token_pool.items():
        p_arr = np.stack([it["pitch"] for it in items], axis=0)
        with np.errstate(all="ignore"):
            p_med = np.ma.median(np.ma.masked_invalid(p_arr), axis=0).filled(np.nan)
        diff = np.abs(p_arr - p_med[None, :])
        valid_diff = diff[np.isfinite(diff)]
        if len(valid_diff):
            pitch_res.append(valid_diff)
    global_pitch_scale = (
        float(max(MIN_SCALE["pitch"], 1.4826 * np.median(np.concatenate(pitch_res))))
        if pitch_res
        else MIN_SCALE["pitch"]
    )

    phones_out = {}
    calibration_costs = []
    calibration_peak2 = []

    for sym in sorted(token_pool):
        items = token_pool[sym]
        n_p = len(items)
        durs = np.array([it["duration"] for it in items], dtype=np.float64)
        log_d = np.log(np.maximum(1.0, durs))
        med_dur = float(np.median(durs))
        iqr_dur = float(np.percentile(durs, 75) - np.percentile(durs, 25))
        raw_log_std = float(np.std(log_d)) if n_p > 1 else 0.35
        shrunk_log_std = float(np.clip((n_p * raw_log_std + 3.0 * 0.35) / (n_p + 3.0), 0.18, 0.85))

        entry: dict = dict(
            count=n_p,
            speaker_count=len(speakers_by_phone[sym]),
            family=family(sym),
            voiced_ratio_mean=float(np.mean([it["voiced_ratio"] for it in items])),
            voiced_ratio_std=float(
                max(0.12, (n_p * float(np.std([it["voiced_ratio"] for it in items])) + 2.0 * 0.20) / (n_p + 2.0))
            ),
            duration=dict(
                median_frames=med_dur,
                iqr_frames=iqr_dur,
                log_mean=float(np.mean(log_d)),
                log_std=shrunk_log_std,
                min_frames=int(np.min(durs)),
                max_frames=int(np.max(durs)),
            ),
            templates={},
            scales={},
        )

        for g in FEATURE_GROUPS:
            arr = np.stack([it[g] for it in items], axis=0)  # (n_p, 7, D)
            med = np.median(arr, axis=0)
            raw_mad = 1.4826 * np.median(np.abs(arr - med[None, :, :]), axis=0) if n_p > 1 else np.broadcast_to(global_scale[g], med.shape)
            scale = np.maximum(
                MIN_SCALE[g],
                (n_p * raw_mad + 4.0 * global_scale[g][None, :]) / (n_p + 4.0),
            )
            entry["templates"][g] = med.tolist()
            entry["scales"][g] = scale.tolist()

        p_arr = np.stack([it["pitch"] for it in items], axis=0)
        pitch_med = np.zeros(len(PHASES), dtype=np.float64)
        pitch_sc = np.full(len(PHASES), global_pitch_scale, dtype=np.float64)
        pitch_obs = np.zeros(len(PHASES), dtype=int)
        for k in range(len(PHASES)):
            col = p_arr[:, k]
            v = col[np.isfinite(col)]
            pitch_obs[k] = int(len(v))
            if len(v) > 0:
                m_k = float(np.median(v))
                mad_k = 1.4826 * float(np.median(np.abs(v - m_k))) if len(v) > 1 else global_pitch_scale
                pitch_med[k] = m_k
                pitch_sc[k] = max(MIN_SCALE["pitch"], (len(v) * mad_k + 3.0 * global_pitch_scale) / (len(v) + 3.0))
        entry["templates"]["pitch"] = pitch_med.tolist()
        entry["scales"]["pitch"] = pitch_sc.tolist()
        entry["pitch_voiced_counts"] = pitch_obs.tolist()

        # Self-calibration of standardized L1 trajectory fit on training tokens
        for it in items:
            c7 = phase_fit(it, entry)
            calibration_costs.append(float(np.mean(c7)))
            calibration_peak2.append(float(np.max(0.5 * (c7[:-1] + c7[1:]))))

        phones_out[sym] = entry

    cal_arr = np.asarray(calibration_costs, dtype=np.float64)
    cal_p2 = np.asarray(calibration_peak2, dtype=np.float64)
    q50 = float(np.quantile(cal_arr, 0.50))
    q90 = float(np.quantile(cal_arr, 0.90))
    q95 = float(np.quantile(cal_arr, 0.95))
    q99 = float(np.quantile(cal_arr, 0.99))
    p2_q95 = float(np.quantile(cal_p2, 0.95))

    bank = dict(
        schema="mimi_phone_bank_v1",
        version=VERSION,
        hop_ms=HOP_MS,
        phases=PHASES.tolist(),
        erb_centers_hz=ERB_CENTERS_HZ.tolist(),
        onset_bands_hz=[list(b) for b in ONSET_BANDS_HZ],
        feature_groups=list(FEATURE_GROUPS),
        inventory=sorted(phones_out),
        phones=phones_out,
        transitions=dict(
            pair_counts=dict(sorted(pair_counts.items())),
            family_pair_counts=dict(sorted(family_pair_counts.items())),
            smoothing_alpha=0.35,
        ),
        calibration=dict(
            n_tokens=int(len(cal_arr)),
            cost_q50=q50,
            cost_q90=q90,
            cost_q95=q95,
            cost_q99=q99,
            peak2_q95=p2_q95,
            recommended_unknown_cost=float(max(2.35, q99 * 1.32)),
            recommended_poor_fit_cost=float(max(1.95, q95 * 1.22)),
            recommended_local_anomaly_cost=float(max(2.45, p2_q95 * 1.28)),
            recommended_ambiguous_margin=0.14,
            recommended_uncertain_margin=0.055,
        ),
        excluded=dict(
            phones=sorted(excluded_p),
            pairs=[list(x) for x in sorted(excluded_bi)],
        ),
        provenance=dict(
            n_recordings=len(rec_ids),
            n_speakers=len(spk_ids),
            speaker_ids=sorted(spk_ids),
            sentence_ids=sorted(sent_ids),
            recording_ids=sorted(rec_ids),
            source_recording_ids=sorted(set(src_ids)),
            wav_sha256s=sorted(set(sha_list)),
            whole_envelopes=whole_envs,
            window_envelopes=list(window_envs_map.values()),
            label_sources=dict(sorted(label_sources.items())),
        ),
    )
    bank["bank_sha256"] = bank_digest(bank)
    return bank


def bank_digest(bank: dict) -> str:
    copy = {k: v for k, v in bank.items() if k != "bank_sha256"}
    blob = json.dumps(copy, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("utf-8")
    return hashlib.sha256(blob).hexdigest()


def save_bank(bank: dict, out_dir: Path | str) -> Path:
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    dest = out / "bank.json"
    dest.write_text(json.dumps(bank, ensure_ascii=False, allow_nan=False, indent=2), encoding="utf-8")
    return dest


def load_bank(bank_path: Path | str) -> dict:
    p = Path(bank_path)
    if p.is_dir():
        p = p / "bank.json"
    if not p.exists():
        raise ValueError(f"Missing MIMI bank: {p}")
    bank = json.loads(p.read_text(encoding="utf-8"))
    if bank.get("schema") != "mimi_phone_bank_v1" or bank.get("hop_ms") != HOP_MS:
        raise ValueError("Incompatible MIMI bank schema or hop_ms")
    expected = bank.get("bank_sha256")
    if expected and bank_digest(bank) != expected:
        raise ValueError("MIMI bank checksum mismatch (file was modified)")
    return bank
