"""Unified speaker adaptation and proposal-only context patching on pure-DSP MIMI banks.

Unifies the cross-voice adaptation and leave-one-out context hole patching workflows
without WORLD, HuBERT, or mutating any existing bank or Genesis voice.laws.json.
"""

from __future__ import annotations

from collections import defaultdict
import copy
import numpy as np

from . import PHASES, SILENCE_LABELS
from .bank import FEATURE_GROUPS, bank_digest, check_no_split_leakage, resample_7phase
from .dsp import measure_wav
from .search import (
    SearchConfig,
    _compile_bank_arrays,
    analyze_utterance,
    build_segment_cost_tables,
    decode_dp,
    one_hole_search,
)


def _extract_phrase_runs(rec: dict, hop: int, n_frames: int) -> list[tuple[int, int, list[str], list[tuple[int, int]]]]:
    """Split manifest phones at sil/pau into contiguous phrase runs."""
    phrases = []
    cur_syms: list[str] = []
    cur_spans: list[tuple[int, int]] = []
    for item in rec["phones"]:
        sym = str(item["symbol"])
        lo = max(0, min(int(round(int(item["start_sample"]) / hop)), n_frames - 1))
        hi = max(lo + 1, min(int(round(int(item["end_sample"]) / hop)), n_frames))
        if sym in SILENCE_LABELS:
            if cur_syms:
                phrases.append((cur_spans[0][0], cur_spans[-1][1], cur_syms, cur_spans))
                cur_syms, cur_spans = [], []
        else:
            cur_syms.append(sym)
            cur_spans.append((lo, hi))
    if cur_syms:
        phrases.append((cur_spans[0][0], cur_spans[-1][1], cur_syms, cur_spans))
    return phrases


def _blend_phone_entry(old_entry: dict, items: list[dict], prior_weight: float) -> dict:
    """Shrink new-speaker median 7-phase templates and durations toward the source bank prior."""
    entry = copy.deepcopy(old_entry)
    n = len(items)
    if n == 0:
        return entry
    w = float(n) / (float(n) + float(prior_weight))

    for g in FEATURE_GROUPS:
        arr = np.stack([it[g] for it in items], axis=0)
        med_new = np.median(arr, axis=0)
        med_old = np.asarray(old_entry["templates"][g], dtype=np.float64)
        entry["templates"][g] = (w * med_new + (1.0 - w) * med_old).tolist()

    p_arr = np.stack([it["pitch"] for it in items], axis=0)
    p_old = np.asarray(old_entry["templates"]["pitch"], dtype=np.float64)
    p_out = p_old.copy()
    for k in range(len(PHASES)):
        col = p_arr[:, k]
        valid = col[np.isfinite(col)]
        if len(valid) > 0:
            wk = float(len(valid)) / (float(len(valid)) + float(prior_weight))
            p_out[k] = wk * float(np.median(valid)) + (1.0 - wk) * float(p_old[k])
    entry["templates"]["pitch"] = p_out.tolist()

    durs = np.asarray([it["duration"] for it in items], dtype=np.float64)
    log_d = np.log(np.maximum(1.0, durs))
    old_dur = old_entry["duration"]
    med_new_d = float(np.median(durs))
    entry["duration"]["median_frames"] = float(w * med_new_d + (1.0 - w) * float(old_dur["median_frames"]))
    entry["duration"]["log_mean"] = float(w * float(np.mean(log_d)) + (1.0 - w) * float(old_dur["log_mean"]))
    std_new = float(np.std(log_d)) if n > 1 else float(old_dur["log_std"])
    entry["duration"]["log_std"] = float(np.clip(w * std_new + (1.0 - w) * float(old_dur["log_std"]), 0.18, 0.85))
    entry["adapted_count"] = int(n)
    return entry


def adapt_bank(
    source_bank: dict,
    adapt_records: list[dict],
    mode: str = "free",
    prior_weight: float = 2.0,
    config: SearchConfig | None = None,
) -> dict:
    """Adapt a frozen MIMI bank to a new speaker using only disjoint adaptation audio."""
    if mode not in ("free", "align"):
        raise ValueError("adapt_bank mode must be 'free' or 'align'")
    if not adapt_records:
        raise ValueError("adapt_records must be non-empty")
    if prior_weight < 0.0:
        raise ValueError("prior_weight must be non-negative")

    check_no_split_leakage(source_bank, adapt_records, check_audio=True)

    cfg_obj = config or SearchConfig()
    pooled: dict[str, list[dict]] = defaultdict(list)
    inv = set(source_bank["inventory"])

    add_rec_ids: list[str] = []
    add_src_ids: list[str] = []
    add_shas: list[str] = []
    add_whole: list[list[float]] = []
    add_windows: dict[tuple[float, ...], list[float]] = {}
    add_speakers: set[str] = set()
    add_sents: set[str] = set()

    for rec in adapt_records:
        wav_p = rec["resolved_wav_path"]
        rid = str(rec["recording_id"])
        feats = measure_wav(wav_p)
        hop = feats["hop_samples"]
        n_frames = feats["n_frames"]

        add_rec_ids.append(rid)
        add_src_ids.append(str(rec["source_recording_id"]))
        add_shas.append(feats["wav_sha256"])
        add_speakers.add(str(rec["speaker_id"]))
        add_sents.add(str(rec["sentence_id"]))
        sig = feats["leakage_signature"]
        if sig["whole_env"] is not None:
            add_whole.append(sig["whole_env"])
        for wv in sig["windows"]:
            add_windows[tuple(wv)] = wv

        if mode == "free":
            doc = analyze_utterance(wav_p, source_bank, mode="free", config=cfg_obj, recording_id=rid)
            for seg in doc["segments"]:
                sym = seg.get("symbol")
                if seg["status"] == "known" and sym in inv:
                    lo, hi = int(seg["lo"]), int(seg["hi"])
                    if 0 <= lo < hi <= n_frames:
                        sampled = resample_7phase(feats, lo, hi)
                        pooled[sym].append(dict(duration=hi - lo, **sampled))
        else:
            phrases = _extract_phrase_runs(rec, hop, n_frames)
            for sp_lo, sp_hi, syms, _spans in phrases:
                if any(s not in inv for s in syms) or sp_hi - sp_lo < len(syms):
                    continue
                try:
                    doc = analyze_utterance(
                        wav_p,
                        source_bank,
                        mode="align",
                        guide={"spans": [{"lo": sp_lo, "hi": sp_hi}], "phones": syms},
                        config=cfg_obj,
                        recording_id=rid,
                    )
                except ValueError:
                    continue
                segs = [s for s in doc["segments"] if s.get("status_reason") != "outside_supplied_span"]
                if len(segs) != len(syms):
                    continue
                for seg, sym in zip(segs, syms):
                    lo, hi = int(seg["lo"]), int(seg["hi"])
                    if 0 <= lo < hi <= n_frames:
                        sampled = resample_7phase(feats, lo, hi)
                        pooled[sym].append(dict(duration=hi - lo, **sampled))

    new_bank = copy.deepcopy(source_bank)
    adapted_counts = {}
    for sym in new_bank["inventory"]:
        items = pooled.get(sym, [])
        if items:
            new_bank["phones"][sym] = _blend_phone_entry(source_bank["phones"][sym], items, prior_weight)
            adapted_counts[sym] = len(items)

    # Merge adaptation provenance so downstream eval refuses overlap with source OR adapt audio
    prov = new_bank["provenance"]
    prov["recording_ids"] = sorted(set(prov.get("recording_ids", [])) | set(add_rec_ids))
    prov["source_recording_ids"] = sorted(set(prov.get("source_recording_ids", [])) | set(add_src_ids))
    prov["wav_sha256s"] = sorted(set(prov.get("wav_sha256s", [])) | set(add_shas))
    prov["speaker_ids"] = sorted(set(prov.get("speaker_ids", [])) | add_speakers)
    prov["sentence_ids"] = sorted(set(prov.get("sentence_ids", [])) | add_sents)
    prov["n_recordings"] = len(prov["recording_ids"])
    prov["n_speakers"] = len(prov["speaker_ids"])

    existing_whole = list(prov.get("whole_envelopes", []))
    existing_whole.extend(add_whole)
    prov["whole_envelopes"] = existing_whole

    win_map = {tuple(w): w for w in prov.get("window_envelopes", [])}
    win_map.update(add_windows)
    prov["window_envelopes"] = list(win_map.values())

    new_bank["adaptation_info"] = dict(
        from_bank_sha256=source_bank.get("bank_sha256"),
        mode=mode,
        n_recordings=len(adapt_records),
        prior_weight=float(prior_weight),
        adapted_tokens_total=int(sum(adapted_counts.values())),
        adapted_phones=adapted_counts,
    )
    new_bank["bank_sha256"] = bank_digest(new_bank)
    return new_bank


def propose_context_patch(
    bank: dict,
    records: list[dict],
    target_phone: str,
    right_phone: str,
    config: SearchConfig | None = None,
) -> dict:
    """Propose a non-destructive context patch (target_phone before right_phone) with LOO check."""
    inv = list(bank["inventory"])
    if target_phone not in inv or right_phone not in inv:
        raise ValueError(f"Both '{target_phone}' and '{right_phone}' must be in bank inventory")

    cfg_obj = config or SearchConfig()
    cfg = cfg_obj.resolved(bank)
    compiled = _compile_bank_arrays(bank, cfg)
    t_idx = inv.index(target_phone)

    pos_samples: list[dict] = []
    cases: list[dict] = []

    for rec in records:
        wav_p = rec["resolved_wav_path"]
        rid = str(rec["recording_id"])
        feats = measure_wav(wav_p)
        hop = feats["hop_samples"]
        n_frames = feats["n_frames"]
        phrases = _extract_phrase_runs(rec, hop, n_frames)
        for sp_lo, sp_hi, syms, spans in phrases:
            if any(s not in inv for s in syms) or sp_hi - sp_lo < len(syms):
                continue
            if right_phone not in syms[1:]:
                continue
            crop = {
                k: (feats[k][sp_lo:sp_hi] if isinstance(feats[k], np.ndarray) else feats[k])
                for k in feats
            }
            tables = build_segment_cost_tables(crop, compiled, cfg, include_non_speech=False)
            try:
                trace, _ = decode_dp(tables, syms)
            except ValueError:
                continue
            for pos in range(len(syms) - 1):
                if syms[pos + 1] != right_phone:
                    continue
                a_loc, b_loc, _ = trace[pos]
                lo_abs, hi_abs = sp_lo + a_loc, sp_lo + b_loc
                true_hi = spans[pos][1]
                sampled = resample_7phase(feats, lo_abs, hi_abs)
                tok = dict(recording_id=rid, duration=b_loc - a_loc, **sampled)
                if syms[pos] == target_phone:
                    pos_samples.append(tok)
                cases.append(
                    dict(
                        recording_id=rid,
                        is_positive=(syms[pos] == target_phone),
                        true_left=syms[pos],
                        syms=syms,
                        pos=pos,
                        sp_lo=sp_lo,
                        sp_hi=sp_hi,
                        true_end_frame=true_hi,
                        crop=crop,
                        tables_base=tables,
                    )
                )

    ranks_before, ranks_after = [], []
    bnd_before, bnd_after = [], []
    ctrl_fa_before, ctrl_fa_after = 0, 0
    ctrl_total = 0

    for c in cases:
        rid = c["recording_id"]
        pool = [s for s in pos_samples if s["recording_id"] != rid]
        base_rep = one_hole_search(c["tables_base"], c["syms"], [c["pos"]])[0]
        alt_by_sym = {a["symbol"]: a for a in base_rep["alternatives"]}
        base_known = [a for a in base_rep["alternatives"] if a["symbol"] in inv]
        base_t_score = alt_by_sym[target_phone]["total_cost"]
        r_before = 1 + sum(1 for a in base_known if a["total_cost"] < base_t_score - 1e-12)
        b_span_before = alt_by_sym[target_phone]["refit_span_frames"][1] + c["sp_lo"]

        if pool:
            patched_bank = copy.deepcopy(bank)
            patched_bank["phones"][target_phone] = _blend_phone_entry(
                bank["phones"][target_phone], pool, prior_weight=1.0
            )
            patched_compiled = _compile_bank_arrays(patched_bank, cfg)
            patched_tables = build_segment_cost_tables(c["crop"], patched_compiled, cfg, include_non_speech=False)
            # Evaluate ONLY target_phone with patched costs against unchanged base costs for all rivals
            slot_seq = list(c["syms"])
            patched_costs = c["tables_base"]["costs"].copy()
            patched_costs[:, :, t_idx] = patched_tables["costs"][:, :, t_idx]
            slot_tables = dict(c["tables_base"], costs=patched_costs)
            after_rep = one_hole_search(slot_tables, slot_seq, [c["pos"]])[0]
            after_alt = {a["symbol"]: a for a in after_rep["alternatives"]}
            after_t_score = after_alt[target_phone]["total_cost"]
            r_after = 1 + sum(
                1 for a in base_known if a["symbol"] != target_phone and a["total_cost"] < after_t_score - 1e-12
            )
            b_span_after = after_alt[target_phone]["refit_span_frames"][1] + c["sp_lo"]
        else:
            r_after = r_before
            b_span_after = b_span_before

        if c["is_positive"]:
            ranks_before.append(int(r_before))
            ranks_after.append(int(r_after))
            bnd_before.append(abs(int(b_span_before) - c["true_end_frame"]) * 10.0)
            bnd_after.append(abs(int(b_span_after) - c["true_end_frame"]) * 10.0)
        else:
            ctrl_total += 1
            if r_before == 1:
                ctrl_fa_before += 1
            if r_after == 1:
                ctrl_fa_after += 1

    proposed_entry = (
        _blend_phone_entry(bank["phones"][target_phone], pos_samples, prior_weight=1.0)
        if pos_samples
        else None
    )

    return dict(
        schema="mimi_patch_proposal_v1",
        target_phone=target_phone,
        right_phone=right_phone,
        pair_key=f"{target_phone}|{right_phone}",
        source_bank_sha256=bank.get("bank_sha256"),
        support_count=len(pos_samples),
        applied_to_rules=False,
        note="Proposal only. Never mutates source bank or voice.laws.json.",
        proposed_entry=proposed_entry,
        positives=dict(
            count=len(ranks_before),
            rank1_before=sum(1 for r in ranks_before if r == 1),
            rank1_after=sum(1 for r in ranks_after if r == 1),
            ranks_before=ranks_before,
            ranks_after=ranks_after,
            boundary_mae_ms_before=float(np.mean(bnd_before)) if bnd_before else None,
            boundary_mae_ms_after=float(np.mean(bnd_after)) if bnd_after else None,
        ),
        controls=dict(
            count=ctrl_total,
            false_alarms_before=ctrl_fa_before,
            false_alarms_after=ctrl_fa_after,
        ),
    )
