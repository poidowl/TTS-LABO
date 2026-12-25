"""Command-line entrypoint for mimi_phones (train, listen, evaluate)."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

from .adapt import adapt_bank, propose_context_patch
from .bank import load_bank, load_manifest, save_bank, train_bank
from .evaluate import evaluate_manifest
from .search import SearchConfig, analyze_utterance


def _write_json(path: Path, data: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, allow_nan=False, indent=2), encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="python -m mimi_phones",
        description="MIMI: Pure-DSP Japanese diagnostic phoneme ear (no WORLD, no HuBERT).",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    # 1. train
    p_tr = sub.add_parser("train", help="Build a frozen phone reference bank from aligned JSONL")
    p_tr.add_argument("--manifest", required=True, type=Path)
    p_tr.add_argument("--out", required=True, type=Path)
    p_tr.add_argument("--exclude-phone", action="append", default=[], help="Omit phone completely from training")
    p_tr.add_argument("--exclude-pair", action="append", default=[], help="Omit L|R bigram from training")

    # 2. listen
    p_li = sub.add_parser("listen", help="Analyze an unseen WAV in free, span, align, or hole mode")
    p_li.add_argument("--bank", required=True, type=Path)
    p_li.add_argument("--wav", required=True, type=Path)
    p_li.add_argument("--mode", choices=("free", "span", "align", "hole"), default="free")
    p_li.add_argument("--guide", type=Path, help="Guide JSON for span/align/hole modes")
    p_li.add_argument("--rules", type=Path, help="Optional voice.laws.json for unseen_label/unseen_pair checks")
    p_li.add_argument("--out", required=True, type=Path)
    p_li.add_argument("--use-pitch", action="store_true", help="Include optional F0 contour term")
    p_li.add_argument("--no-context", action="store_true", help="Disable bigram context weight")

    # 3. evaluate
    p_ev = sub.add_parser("evaluate", help="Score a frozen bank on a disjoint held-out manifest")
    p_ev.add_argument("--bank", required=True, type=Path)
    p_ev.add_argument("--manifest", required=True, type=Path)
    p_ev.add_argument("--rules", type=Path)
    p_ev.add_argument("--out", required=True, type=Path)
    p_ev.add_argument("--use-pitch", action="store_true")
    p_ev.add_argument("--no-context", action="store_true")

    # 4. adapt
    p_ad = sub.add_parser("adapt", help="Adapt a frozen bank to a disjoint speaker adaptation manifest")
    p_ad.add_argument("--bank", required=True, type=Path)
    p_ad.add_argument("--manifest", required=True, type=Path)
    p_ad.add_argument("--mode", choices=("free", "align"), default="free")
    p_ad.add_argument("--prior-weight", type=float, default=2.0)
    p_ad.add_argument("--out", required=True, type=Path)
    p_ad.add_argument("--use-pitch", action="store_true")
    p_ad.add_argument("--no-context", action="store_true")

    # 5. propose-patch
    p_pp = sub.add_parser("propose-patch", help="Emit a proposal-only context patch with LOO side-effect checks")
    p_pp.add_argument("--bank", required=True, type=Path)
    p_pp.add_argument("--manifest", required=True, type=Path)
    p_pp.add_argument("--target", required=True)
    p_pp.add_argument("--right", required=True)
    p_pp.add_argument("--out", required=True, type=Path)

    args = parser.parse_args(argv)

    if args.command == "train":
        records = load_manifest(args.manifest, require_phones=True)
        ex_pairs = set()
        for item in args.exclude_pair:
            if "|" not in item:
                raise ValueError(f"--exclude-pair expects 'L|R', got '{item}'")
            l_s, r_s = item.split("|", 1)
            ex_pairs.add((l_s, r_s))
        bank = train_bank(records, exclude_phones=set(args.exclude_phone), exclude_pairs=ex_pairs)
        dest = save_bank(bank, args.out)
        print(
            json.dumps(
                dict(
                    bank=str(dest),
                    bank_sha256=bank["bank_sha256"],
                    inventory_size=len(bank["inventory"]),
                    n_recordings=bank["provenance"]["n_recordings"],
                    n_speakers=bank["provenance"]["n_speakers"],
                ),
                ensure_ascii=False,
            )
        )
        return 0

    bank = load_bank(args.bank)
    rules = json.loads(args.rules.read_text(encoding="utf-8")) if getattr(args, "rules", None) else None
    cfg = SearchConfig(
        w_pitch=0.25 if getattr(args, "use_pitch", False) else 0.0,
        w_ctx=0.0 if getattr(args, "no_context", False) else 0.18,
    )

    if args.command == "listen":
        guide = json.loads(args.guide.read_text(encoding="utf-8")) if args.guide else None
        doc = analyze_utterance(
            str(args.wav),
            bank,
            mode=args.mode,
            guide=guide,
            rules=rules,
            config=cfg,
            recording_id=args.wav.stem,
        )
        out_dir = Path(args.out)
        out_dir.mkdir(parents=True, exist_ok=True)
        events = doc.pop("genesis_events")
        _write_json(out_dir / "mimi.evidence.json", doc)
        _write_json(out_dir / "events.json", events)
        _write_json(out_dir / "mimi.withheld.json", doc["genesis_bridge"]["summary"])
        print(
            json.dumps(
                dict(
                    evidence=str(out_dir / "mimi.evidence.json"),
                    events=str(out_dir / "events.json"),
                    mode=args.mode,
                    adopted_events=len(events),
                    alerts=len(doc["alerts"]),
                ),
                ensure_ascii=False,
            )
        )
        return 0

    if args.command == "evaluate":
        records = load_manifest(args.manifest, require_phones=True)
        report = evaluate_manifest(bank, records, rules=rules, config=cfg, check_leakage=True)
        out_dir = Path(args.out)
        out_dir.mkdir(parents=True, exist_ok=True)
        _write_json(out_dir / "evaluation.json", report)
        op = report["free_mode"]["operating_point"]
        al = report["align_boundaries"]["mimi_dp"]
        ho = report["one_hole_ranking"]
        print(
            json.dumps(
                dict(
                    report=str(out_dir / "evaluation.json"),
                    utterances=op.get("utterances", 0),
                    free_per=op.get("per"),
                    withheld_rate=op.get("withheld_frame_rate"),
                    align_mae_ms=al.get("mean_ms"),
                    hole_top1_rate=ho.get("top1_rate"),
                ),
                ensure_ascii=False,
            )
        )
        return 0

    if args.command == "adapt":
        records = load_manifest(args.manifest, require_phones=(args.mode == "align"))
        adapted = adapt_bank(bank, records, mode=args.mode, prior_weight=args.prior_weight, config=cfg)
        dest = save_bank(adapted, args.out)
        print(
            json.dumps(
                dict(
                    bank=str(dest),
                    bank_sha256=adapted["bank_sha256"],
                    mode=args.mode,
                    adapted_tokens=adapted["adaptation_info"]["adapted_tokens_total"],
                ),
                ensure_ascii=False,
            )
        )
        return 0

    if args.command == "propose-patch":
        records = load_manifest(args.manifest, require_phones=True)
        proposal = propose_context_patch(bank, records, args.target, args.right, config=cfg)
        out_path = Path(args.out)
        if out_path.suffix.lower() != ".json":
            out_path = out_path / "patch_proposal.json"
        _write_json(out_path, proposal)
        print(
            json.dumps(
                dict(
                    proposal=str(out_path),
                    pair_key=proposal["pair_key"],
                    support_count=proposal["support_count"],
                    pos_rank1_before=proposal["positives"]["rank1_before"],
                    pos_rank1_after=proposal["positives"]["rank1_after"],
                    ctrl_fa_before=proposal["controls"]["false_alarms_before"],
                    ctrl_fa_after=proposal["controls"]["false_alarms_after"],
                ),
                ensure_ascii=False,
            )
        )
        return 0

    return 2


if __name__ == "__main__":
    sys.exit(main())
