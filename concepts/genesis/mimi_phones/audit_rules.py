"""Rule-table inspection, diagnostic alert builder, and Genesis events exporter."""

from __future__ import annotations

import math
from typing import Any
import numpy as np


def inspect_rules_table(runs: list[list[str]], rules: dict | None) -> dict:
    """Compare recognized contiguous runs against an optional Genesis voice.laws.json.

    Explicitly distinguishes:
      - table_absent: no rules table supplied
      - field_absent: A / A.targets / A.pairs or symbol key missing
      - zero_count: key present with count 0
      - present: key present with positive count (or stub entry)
    """
    if rules is None:
        return dict(
            rules_status="table_absent",
            has_targets_field=False,
            has_pairs_field=False,
            has_centres_field=False,
            unseen_labels=[],
            unseen_pairs=[],
            symbol_states={},
            pair_states={},
        )

    a_sec = rules.get("A") if isinstance(rules, dict) else None
    u_sec = rules.get("U") if isinstance(rules, dict) else None
    has_targets = isinstance(a_sec, dict) and isinstance(a_sec.get("targets"), dict)
    has_pairs = isinstance(a_sec, dict) and isinstance(a_sec.get("pairs"), dict)
    has_counts = isinstance(a_sec, dict) and isinstance(a_sec.get("counts"), dict)
    has_centres = isinstance(u_sec, dict) and isinstance(u_sec.get("centres"), dict)

    targets = a_sec["targets"] if has_targets else {}
    pairs = a_sec["pairs"] if has_pairs else {}
    counts = a_sec["counts"] if has_counts else {}

    def _sym_state(sym: str) -> tuple[str, int | None]:
        if not has_targets or sym not in targets:
            return "field_absent", None
        if has_counts and sym in counts:
            c_entry = counts[sym]
            n = c_entry.get("n", 0) if isinstance(c_entry, dict) else int(c_entry)
            if n <= 0:
                return "zero_count", 0
            return "present", int(n)
        return "present", None

    def _pair_state(left: str, right: str) -> tuple[str, int]:
        key = f"{left}|{right}"
        if not has_pairs or key not in pairs:
            return "field_absent", 0
        val = pairs[key]
        n = val.get("n", 0) if isinstance(val, dict) else int(val)
        return ("zero_count", 0) if n <= 0 else ("present", int(n))

    unseen_labels = []
    unseen_pairs = []
    symbol_states = {}
    pair_states = {}

    for r_idx, run in enumerate(runs):
        for p_idx, sym in enumerate(run):
            st, cnt = _sym_state(sym)
            symbol_states[sym] = dict(state=st, count=cnt, in_centres=bool(has_centres and sym in u_sec["centres"]))
            if st != "present":
                unseen_labels.append(dict(run_index=r_idx, position=p_idx, symbol=sym, reason=st))
        for p_idx, (left, right) in enumerate(zip(run, run[1:])):
            st_l, _ = _sym_state(left)
            st_r, _ = _sym_state(right)
            if st_l == "present" and st_r == "present":
                pst, pcnt = _pair_state(left, right)
                pair_states[f"{left}|{right}"] = dict(state=pst, count=pcnt)
                if pst != "present":
                    unseen_pairs.append(
                        dict(run_index=r_idx, position=p_idx, symbols=[left, right], reason=pst)
                    )

    return dict(
        rules_status="loaded",
        has_targets_field=has_targets,
        has_pairs_field=has_pairs,
        has_centres_field=has_centres,
        unseen_labels=unseen_labels,
        unseen_pairs=unseen_pairs,
        symbol_states=symbol_states,
        pair_states=pair_states,
    )


def recording_condition_candidates(diagnostics: dict, seg_db_mean: float) -> list[str]:
    """Identify plausible recording-environment explanations for acoustic misfit."""
    causes = []
    if diagnostics.get("clipped_samples", 0) > 0:
        causes.append("waveform_clipping")
    if diagnostics.get("estimated_snr_db", 40.0) < 14.0:
        causes.append("low_clip_snr")
    if seg_db_mean < diagnostics.get("silence_threshold_db", -60.0) + 6.0:
        causes.append("near_noise_floor_level")
    if abs(diagnostics.get("dc_offset", 0.0)) > 0.02:
        causes.append("dc_offset")
    return causes


def detect_recurrent_patterns(
    utterance_anomalies: list[dict],
    max_l1_distance: float = 1.15,
) -> list[dict]:
    """Find recurring localized or segment-level residuals across distinct intervals/utterances."""
    alerts = []
    n = len(utterance_anomalies)
    if n < 2:
        return alerts
    for i in range(n):
        a = utterance_anomalies[i]
        va = np.asarray(a["residual_vector"], dtype=np.float64)
        matches = []
        for j in range(n):
            if i == j:
                continue
            b = utterance_anomalies[j]
            # Disallow overlapping intervals within the same recording
            if a["recording_id"] == b["recording_id"] and not (a["hi"] <= b["lo"] or b["hi"] <= a["lo"]):
                continue
            vb = np.asarray(b["residual_vector"], dtype=np.float64)
            dist = float(np.mean(np.abs(va - vb)))
            same_context = (a.get("context") == b.get("context")) and (a.get("context") is not None)
            limit = max_l1_distance * (1.20 if same_context else 0.90)
            if dist <= limit:
                matches.append(
                    dict(
                        recording_id=b["recording_id"],
                        lo=b["lo"],
                        hi=b["hi"],
                        start_sample=b["start_sample"],
                        end_sample=b["end_sample"],
                        context=b.get("context"),
                        residual_l1_distance=dist,
                        dominant_bands_hz=b.get("dominant_bands_hz", []),
                    )
                )
        if matches:
            best_peer = min(matches, key=lambda m: m["residual_l1_distance"])
            alerts.append(
                dict(
                    type="recurrent_pattern",
                    recording_id=a["recording_id"],
                    start_sample=a["start_sample"],
                    end_sample=a["end_sample"],
                    lo=a["lo"],
                    hi=a["hi"],
                    observed=dict(
                        context=a.get("context"),
                        peak_excess=a["peak_excess"],
                        dominant_bands_hz=a.get("dominant_bands_hz", []),
                    ),
                    compared_against=dict(
                        peer_count=len(matches),
                        closest_peer=best_peer,
                        peers=matches[:5],
                    ),
                    criterion=f"mean_abs_residual_diff <= {max_l1_distance} across non-overlapping intervals",
                    evidence_id=a["evidence_id"],
                )
            )
    return alerts


def compute_trust(acoustic_per_frame: float, margin_per_frame: float | None, ref_q50: float) -> tuple[float, dict]:
    """Deterministic, non-probabilistic learning weight in [0.05, 1.0] with explicit inputs."""
    excess = max(0.0, acoustic_per_frame - ref_q50)
    fit_factor = math.exp(-excess / 1.50)
    if margin_per_frame is None or not math.isfinite(margin_per_frame):
        margin_factor = 1.0
    else:
        margin_factor = 0.35 + 0.65 * (1.0 - math.exp(-max(0.0, margin_per_frame) / 0.18))
    trust = float(min(1.0, max(0.05, fit_factor * margin_factor)))
    return trust, dict(
        acoustic_per_frame=acoustic_per_frame,
        margin_per_frame=margin_per_frame,
        reference_q50=ref_q50,
        fit_factor=fit_factor,
        margin_factor=margin_factor,
        formula="clip(exp(-max(0, acoustic - q50)/1.5) * (0.35 + 0.65*(1 - exp(-max(0, margin)/0.18))), 0.05, 1.0)",
    )


def build_genesis_events(
    segments: list[dict],
    ref_q50: float,
    adjusted: bool = False,
) -> tuple[list[dict], dict]:
    """Export only status=='known' segments to Genesis events.json, splitting groups across all gaps.

    Also audits whether group boundaries came from true silence/pause vs withheld/unknown/noise spans.
    """
    events: list[dict] = []
    withheld_intervals: list[dict] = []
    group_id = 0
    in_known_run = False
    gap_statuses_since_last: list[str] = []
    split_reasons: list[dict] = []

    for seg in segments:
        st = seg["status"]
        if st == "known" and seg.get("symbol") is not None:
            if not in_known_run and events:
                reason = (
                    "true_pause"
                    if all(s == "silence" for s in gap_statuses_since_last)
                    else "withheld_or_noise_gap"
                )
                split_reasons.append(
                    dict(
                        before_group=group_id - 1,
                        after_group=group_id,
                        gap_lo=events[-1]["hi"],
                        gap_hi=seg["lo"],
                        gap_frames=seg["lo"] - events[-1]["hi"],
                        gap_statuses=list(gap_statuses_since_last),
                        reason=reason,
                    )
                )
            in_known_run = True
            gap_statuses_since_last = []
            trust, trust_detail = compute_trust(
                seg["score_breakdown"]["acoustic_per_frame"],
                seg.get("runner_up_margin_per_frame"),
                ref_q50,
            )
            events.append(
                dict(
                    symbol=seg["symbol"],
                    lo=int(seg["lo"]),
                    hi=int(seg["hi"]),
                    group=int(group_id),
                    trust=trust,
                    adjusted=bool(adjusted),
                    mate=None,
                )
            )
            seg["genesis_trust"] = trust_detail
        else:
            if in_known_run:
                group_id += 1
                in_known_run = False
            gap_statuses_since_last.append(st)
            if st != "silence":
                withheld_intervals.append(
                    dict(
                        lo=int(seg["lo"]),
                        hi=int(seg["hi"]),
                        start_sample=int(seg["start_sample"]),
                        end_sample=int(seg["end_sample"]),
                        status=st,
                        top_candidate=seg.get("top_candidate"),
                        reason=seg.get("status_reason"),
                    )
                )

    n_withheld_splits = sum(1 for s in split_reasons if s["reason"] == "withheld_or_noise_gap")
    n_true_pauses = sum(1 for s in split_reasons if s["reason"] == "true_pause")
    summary = dict(
        adopted_known_events=len(events),
        adopted_frames=int(sum(e["hi"] - e["lo"] for e in events)),
        withheld_non_silence_spans=len(withheld_intervals),
        withheld_non_silence_frames=int(sum(w["hi"] - w["lo"] for w in withheld_intervals)),
        total_groups=int(events[-1]["group"] + 1) if events else 0,
        true_pause_splits=n_true_pauses,
        withheld_induced_splits=n_withheld_splits,
        artificial_phrase_edges_from_withholding=2 * n_withheld_splits,
        split_details=split_reasons,
        withheld_intervals=withheld_intervals,
    )
    return events, summary
