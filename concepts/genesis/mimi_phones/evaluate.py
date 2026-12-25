"""Evaluation of MIMI phoneme decoding, boundary alignment, 1-hole ranking, and interval alerts."""

from __future__ import annotations

from collections import Counter, defaultdict
import resource
import time
import numpy as np

from . import SILENCE_LABELS
from .audit_rules import detect_recurrent_patterns
from .bank import check_no_split_leakage
from .search import SearchConfig, analyze_utterance


def levenshtein_alignment(ref: list[str], hyp: list[str]) -> dict:
    """Exact minimum-edit alignment returning substitutions, deletions, insertions, and ops."""
    n, m = len(ref), len(hyp)
    # dp[i, j] = (total_edits, subs, dels, ins)
    dp = [[(0, 0, 0, 0)] * (m + 1) for _ in range(n + 1)]
    back = [[""] * (m + 1) for _ in range(n + 1)]
    for i in range(1, n + 1):
        dp[i][0] = (i, 0, i, 0)
        back[i][0] = "D"
    for j in range(1, m + 1):
        dp[0][j] = (j, 0, 0, j)
        back[0][j] = "I"

    for i in range(1, n + 1):
        for j in range(1, m + 1):
            if ref[i - 1] == hyp[j - 1]:
                cand_m = (dp[i - 1][j - 1][0], dp[i - 1][j - 1][1], dp[i - 1][j - 1][2], dp[i - 1][j - 1][3])
                op_m = "M"
            else:
                prev = dp[i - 1][j - 1]
                cand_m = (prev[0] + 1, prev[1] + 1, prev[2], prev[3])
                op_m = "S"
            prev_d = dp[i - 1][j]
            cand_d = (prev_d[0] + 1, prev_d[1], prev_d[2] + 1, prev_d[3])
            prev_i = dp[i][j - 1]
            cand_i = (prev_i[0] + 1, prev_i[1], prev_i[2], prev_i[3] + 1)

            best = min((cand_m, op_m), (cand_d, "D"), (cand_i, "I"), key=lambda x: x[0])
            dp[i][j], back[i][j] = best

    ops = []
    i, j = n, m
    while i > 0 or j > 0:
        b = back[i][j]
        if b in ("M", "S"):
            ops.append((b, ref[i - 1], hyp[j - 1]))
            i -= 1
            j -= 1
        elif b == "D":
            ops.append(("D", ref[i - 1], None))
            i -= 1
        else:
            ops.append(("I", None, hyp[j - 1]))
            j -= 1
    ops.reverse()
    tot, subs, dels, ins = dp[n][m]
    return dict(
        edits=tot,
        substitutions=subs,
        deletions=dels,
        insertions=ins,
        ref_count=n,
        hyp_count=m,
        ops=ops,
    )


def _extract_phrases_from_record(rec: dict, hop_samples: int) -> list[list[tuple[str, int, int, int, int]]]:
    """Split record phones at sil/pau into phrases of (sym, start_samp, end_samp, lo, hi)."""
    phrases = []
    cur = []
    for p in rec["phones"]:
        sym = str(p["symbol"])
        s = int(p["start_sample"])
        e = int(p["end_sample"])
        lo = int(round(s / hop_samples))
        hi = int(round(e / hop_samples))
        if sym in SILENCE_LABELS:
            if cur:
                phrases.append(cur)
                cur = []
        else:
            hi = max(lo + 1, hi)
            cur.append((sym, s, e, lo, hi))
    if cur:
        phrases.append(cur)
    return phrases


def _summarize_per_bucket(items: list[dict]) -> dict:
    if not items:
        return dict(utterances=0)
    ref_tot = sum(x["ref_count"] for x in items)
    subs = sum(x["substitutions"] for x in items)
    dels = sum(x["deletions"] for x in items)
    ins = sum(x["insertions"] for x in items)
    edits = subs + dels + ins
    exact = sum(1 for x in items if x["edits"] == 0)
    speech_frames = sum(x["active_speech_frames"] for x in items)
    withheld_frames = sum(x["withheld_frames"] for x in items)
    return dict(
        utterances=len(items),
        ref_phones=ref_tot,
        hyp_known_phones=sum(x["hyp_count"] for x in items),
        edits=edits,
        substitutions=subs,
        deletions=dels,
        insertions=ins,
        per=float(edits / max(1, ref_tot)),
        exact_matches=exact,
        exact_match_rate=float(exact / len(items)),
        active_speech_frames=speech_frames,
        withheld_frames=withheld_frames,
        withheld_frame_rate=float(withheld_frames / max(1, speech_frames)),
    )


def _summarize_boundaries(errors_ms: list[float], unassignable: int) -> dict:
    if not errors_ms:
        return dict(count=0, unassignable=unassignable)
    arr = np.asarray(errors_ms, dtype=np.float64)
    return dict(
        count=len(arr),
        unassignable=unassignable,
        median_ms=float(np.median(arr)),
        mean_ms=float(np.mean(arr)),
        p95_ms=float(np.percentile(arr, 95)),
        max_ms=float(np.max(arr)),
        within_10ms=int(np.sum(arr <= 10.0)),
        within_20ms=int(np.sum(arr <= 20.0)),
        within_20ms_rate=float(np.mean(arr <= 20.0)),
    )


def evaluate_manifest(
    bank: dict,
    records: list[dict],
    rules: dict | None = None,
    config: SearchConfig | None = None,
    check_leakage: bool = True,
) -> dict:
    """Run full non-cheating evaluation across free, span, align, hole, and extreme baselines."""
    t0 = time.perf_counter()
    if check_leakage:
        check_no_split_leakage(bank, records, check_audio=True)

    base_cfg = config or SearchConfig()
    known_speakers = set(bank.get("provenance", {}).get("speaker_ids", []))
    medians_map = {s: float(bank["phones"][s]["duration"]["median_frames"]) for s in bank["inventory"]}

    free_items = []
    free_all_known_items = []
    free_all_withheld_items = []
    span_items = []

    confusion: Counter[str] = Counter()
    per_phone_totals: Counter[str] = Counter()
    per_phone_correct: Counter[str] = Counter()

    align_errors_ms: list[float] = []
    prop_errors_ms: list[float] = []
    align_unassignable = 0

    hole_ranks: list[int] = []
    hole_ties_total = 0
    hole_candidates_count = len(bank["inventory"])

    pooled_anomalies: list[dict] = []
    detailed_cases: list[dict] = []
    total_audio_s = 0.0

    cfg_forced_known = SearchConfig(**{**base_cfg.__dict__, "force_all_known": True, "enable_unknown_state": False})
    cfg_forced_withheld = SearchConfig(**{**base_cfg.__dict__, "force_all_withheld": True})

    for rec in records:
        rid = str(rec["recording_id"])
        spk = str(rec["speaker_id"])
        lsrc = str(rec["label_source"])
        wav_p = rec["resolved_wav_path"]

        # 1. Free mode (operating point, all-known extreme, all-withheld extreme)
        ev_free = analyze_utterance(wav_p, bank, mode="free", rules=rules, config=base_cfg, recording_id=rid)
        ev_known = analyze_utterance(wav_p, bank, mode="free", rules=rules, config=cfg_forced_known, recording_id=rid)
        ev_withheld = analyze_utterance(wav_p, bank, mode="free", rules=rules, config=cfg_forced_withheld, recording_id=rid)

        hop = int(ev_free["run_info"]["hop_samples"])
        total_audio_s += float(ev_free["run_info"]["audio_duration_s"])
        phrases = _extract_phrases_from_record(rec, hop)
        ref_seq = [sym for ph in phrases for (sym, *_rest) in ph]

        def _score_ev(ev_doc: dict) -> dict:
            pred_seq = [s["symbol"] for s in ev_doc["segments"] if s["status"] == "known" and s["symbol"] is not None]
            al = levenshtein_alignment(ref_seq, pred_seq)
            active_f = sum(s["hi"] - s["lo"] for s in ev_doc["segments"] if s["status"] != "silence")
            withheld_f = sum(
                s["hi"] - s["lo"] for s in ev_doc["segments"] if s["status"] in ("unknown", "uncertain")
            )
            return dict(
                recording_id=rid,
                speaker_id=spk,
                speaker_familiarity="known_speaker_unseen_sentence" if spk in known_speakers else "unseen_speaker",
                label_source=lsrc,
                active_speech_frames=active_f,
                withheld_frames=withheld_f,
                predicted=pred_seq,
                reference=ref_seq,
                **al,
            )

        sc_free = _score_ev(ev_free)
        free_items.append(sc_free)
        free_all_known_items.append(_score_ev(ev_known))
        free_all_withheld_items.append(_score_ev(ev_withheld))
        pooled_anomalies.extend(ev_free.get("anomalies_index", []))

        for op, r_sym, h_sym in sc_free["ops"]:
            if r_sym is not None:
                per_phone_totals[r_sym] += 1
                if op == "M":
                    per_phone_correct[r_sym] += 1
                else:
                    confusion[f"{r_sym}->{h_sym or '<withheld/del>'}"] += 1
            elif h_sym is not None:
                confusion[f"<ins>->{h_sym}"] += 1

        # 2. Span mode (endpoints supplied, phones hidden)
        if phrases:
            span_guide = {
                "spans": [
                    {"lo": ph[0][3], "hi": min(ev_free["run_info"]["n_frames"], ph[-1][4])}
                    for ph in phrases
                    if ph[0][3] < min(ev_free["run_info"]["n_frames"], ph[-1][4])
                ]
            }
            if span_guide["spans"]:
                ev_span = analyze_utterance(
                    wav_p, bank, mode="span", guide=span_guide, rules=rules, config=base_cfg, recording_id=rid
                )
                span_items.append(_score_ev(ev_span))

        # 3. Align & Hole modes (only if label_source has timed boundaries, never on transcript_only!)
        if lsrc != "transcript_only":
            n_fr = int(ev_free["run_info"]["n_frames"])
            for ph in phrases:
                a_f = ph[0][3]
                b_f = min(n_fr, ph[-1][4])
                ph_syms = [x[0] for x in ph]
                if b_f - a_f < len(ph_syms):
                    align_unassignable += max(0, len(ph_syms) - 1)
                    continue
                if any(s not in medians_map for s in ph_syms):
                    align_unassignable += max(0, len(ph_syms) - 1)
                    continue
                try:
                    ev_al = analyze_utterance(
                        wav_p,
                        bank,
                        mode="align",
                        guide={"spans": [{"lo": a_f, "hi": b_f}], "phones": ph_syms},
                        config=base_cfg,
                        recording_id=rid,
                    )
                    al_segs = [s for s in ev_al["segments"] if s["status"] != "silence" or (a_f <= s["lo"] and s["hi"] <= b_f and s["status_reason"] != "outside_supplied_span")]
                    # Keep only the M aligned phone segments inside [a_f, b_f)
                    al_segs = [s for s in ev_al["segments"] if s.get("status_reason") != "outside_supplied_span"]
                    if len(al_segs) == len(ph):
                        cum_med = np.cumsum([medians_map[s] for s in ph_syms])
                        prop_ends = a_f + np.rint(cum_med * (b_f - a_f) / cum_med[-1])
                        for j in range(len(ph) - 1):
                            true_end = ph[j][4]
                            align_errors_ms.append(abs(int(al_segs[j]["hi"]) - true_end) * 10.0)
                            prop_errors_ms.append(abs(int(prop_ends[j]) - true_end) * 10.0)
                    else:
                        align_unassignable += max(0, len(ph) - 1)

                    ev_ho = analyze_utterance(
                        wav_p,
                        bank,
                        mode="hole",
                        guide={"spans": [{"lo": a_f, "hi": b_f}], "phones": ph_syms},
                        config=base_cfg,
                        recording_id=rid,
                    )
                    for hr in ev_ho["hole_reports"]:
                        if hr["rank_among_known"] is not None:
                            hole_ranks.append(int(hr["rank_among_known"]))
                            hole_ties_total += int(hr["tie_count"])
                except ValueError:
                    align_unassignable += max(0, len(ph) - 1)

        detailed_cases.append(
            dict(
                recording_id=rid,
                speaker_id=spk,
                label_source=lsrc,
                per=float(sc_free["edits"] / max(1, sc_free["ref_count"])),
                edits=sc_free["edits"],
                ref_count=sc_free["ref_count"],
                reference=ref_seq,
                predicted=sc_free["predicted"],
                withheld_frames=sc_free["withheld_frames"],
                segments_summary=[
                    dict(
                        lo=s["lo"],
                        hi=s["hi"],
                        ms=[s["lo"] * 10, s["hi"] * 10],
                        status=s["status"],
                        symbol=s["symbol"],
                        top_candidate=s["top_candidate"],
                        top3=[c["symbol"] for c in s.get("fixed_span_candidates", [])[:3]],
                        margin=s.get("runner_up_margin_per_frame"),
                    )
                    for s in ev_free["segments"]
                    if s["status"] != "silence"
                ],
                competing_windows=ev_free["competing_windows"][:5],
                alerts=ev_free["alerts"],
            )
        )

    # Stratify PER by speaker familiarity and label_source
    by_fam = defaultdict(list)
    by_lsrc = defaultdict(list)
    for item in free_items:
        by_fam[item["speaker_familiarity"]].append(item)
        by_lsrc[item["label_source"]].append(item)

    worst_3 = sorted(detailed_cases, key=lambda c: (c["per"], c["edits"]), reverse=True)[:3]
    cross_recurrent = detect_recurrent_patterns(pooled_anomalies)

    elapsed_s = time.perf_counter() - t0
    rss_kb = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss

    hr_arr = np.asarray(hole_ranks, dtype=int) if hole_ranks else np.zeros(0, dtype=int)

    return dict(
        schema="mimi_evaluation_v1",
        bank_sha256=bank.get("bank_sha256"),
        config=base_cfg.resolved(bank),
        free_mode=dict(
            operating_point=_summarize_per_bucket(free_items),
            extreme_all_forced_known=_summarize_per_bucket(free_all_known_items),
            extreme_all_withheld=_summarize_per_bucket(free_all_withheld_items),
            by_speaker_familiarity={k: _summarize_per_bucket(v) for k, v in sorted(by_fam.items())},
            by_label_source={k: _summarize_per_bucket(v) for k, v in sorted(by_lsrc.items())},
            top_confusions=dict(confusion.most_common(25)),
            per_phone_recall={
                s: dict(n=per_phone_totals[s], matched=per_phone_correct[s])
                for s in sorted(per_phone_totals)
            },
        ),
        span_mode=_summarize_per_bucket(span_items),
        align_boundaries=dict(
            mimi_dp=_summarize_boundaries(align_errors_ms, align_unassignable),
            proportional_duration_baseline=_summarize_boundaries(prop_errors_ms, align_unassignable),
        ),
        one_hole_ranking=dict(
            total_slots=len(hr_arr),
            candidate_inventory_size=hole_candidates_count,
            top1=int(np.sum(hr_arr == 1)),
            top3=int(np.sum(hr_arr <= 3)),
            top1_rate=float(np.mean(hr_arr == 1)) if len(hr_arr) else None,
            top3_rate=float(np.mean(hr_arr <= 3)) if len(hr_arr) else None,
            ties_count=hole_ties_total,
        ),
        cross_utterance_recurrent_patterns=cross_recurrent,
        worst_3_cases=worst_3,
        runtime_resources=dict(
            total_audio_s=total_audio_s,
            elapsed_s=elapsed_s,
            real_time_factor=elapsed_s / max(1e-6, total_audio_s),
            max_rss_kb=int(rss_kb),
        ),
    )


def score_interval_detections(
    alerts: list[dict],
    annotations: list[dict],
    total_duration_s: float,
    min_overlap_ms: float = 20.0,
    max_alert_duration_ms: float = 450.0,
) -> dict:
    """1-to-1 interval matching for continuous-audio anomaly/kw vs counterexample evaluation.

    - annotations: list of {"category": str, "is_target": bool, "lo": int, "hi": int} (in 10 ms frames).
    - Long blanket alerts (> max_alert_duration_ms) are rejected as invalid_overlong_alerts and
      never credited with target hits.
    - Alerts in unannotated frames are counted separately as unjudged_unannotated.
    """
    valid_alerts = []
    overlong_alerts = []
    for idx, al in enumerate(alerts):
        dur_ms = (int(al["hi"]) - int(al["lo"])) * 10.0
        if dur_ms > max_alert_duration_ms:
            overlong_alerts.append(dict(alert_index=idx, lo=al["lo"], hi=al["hi"], duration_ms=dur_ms))
        else:
            valid_alerts.append((idx, int(al["lo"]), int(al["hi"]), al))

    targets = [a for a in annotations if a["is_target"]]
    controls = [a for a in annotations if not a["is_target"]]

    def _overlap_ms(a_lo: int, a_hi: int, b_lo: int, b_hi: int) -> float:
        return max(0, min(a_hi, b_hi) - max(a_lo, b_lo)) * 10.0

    # 1-to-1 greedy matching by largest overlap on targets
    candidate_pairs = []
    for ti, tg in enumerate(targets):
        for ai, a_lo, a_hi, _ in valid_alerts:
            ov = _overlap_ms(a_lo, a_hi, int(tg["lo"]), int(tg["hi"]))
            if ov >= min_overlap_ms:
                union_ms = (max(a_hi, int(tg["hi"])) - min(a_lo, int(tg["lo"]))) * 10.0
                candidate_pairs.append((ov / max(10.0, union_ms), ov, ti, ai))
    candidate_pairs.sort(reverse=True)

    matched_targets: set[int] = set()
    matched_alerts: set[int] = set()
    for _, _, ti, ai in candidate_pairs:
        if ti not in matched_targets and ai not in matched_alerts:
            matched_targets.add(ti)
            matched_alerts.add(ai)

    duplicates = 0
    control_false_alarms: Counter[str] = Counter()
    false_alarm_total = 0
    unjudged = 0

    for ai, a_lo, a_hi, _ in valid_alerts:
        if ai in matched_alerts:
            continue
        # Did it overlap an already-matched target? -> duplicate alert
        if any(_overlap_ms(a_lo, a_hi, int(tg["lo"]), int(tg["hi"])) >= min_overlap_ms for tg in targets):
            duplicates += 1
            continue
        # Did it overlap any negative control interval?
        hit_ctrl = [
            c["category"]
            for c in controls
            if _overlap_ms(a_lo, a_hi, int(c["lo"]), int(c["hi"])) >= min_overlap_ms
        ]
        if hit_ctrl:
            false_alarm_total += 1
            for cat in set(hit_ctrl):
                control_false_alarms[cat] += 1
        else:
            unjudged += 1

    hits = len(matched_targets)
    misses = len(targets) - hits
    minutes = max(1e-6, total_duration_s / 60.0)

    control_totals = Counter(c["category"] for c in controls)
    return dict(
        target_total=len(targets),
        hits=hits,
        misses=misses,
        duplicates=duplicates,
        false_alarms=false_alarm_total,
        false_alarms_by_control={
            cat: dict(triggered_alerts=control_false_alarms[cat], control_instances=control_totals[cat])
            for cat in sorted(control_totals)
        },
        overlong_rejected_alerts=len(overlong_alerts),
        unjudged_unannotated_alerts=unjudged,
        false_alarms_per_minute=float((false_alarm_total + duplicates + len(overlong_alerts)) / minutes),
        total_duration_s=total_duration_s,
    )
