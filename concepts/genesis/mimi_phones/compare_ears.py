"""Train three independent ears and compare their free-mode votes offline."""
from __future__ import annotations

import argparse
from collections import Counter
import json
from pathlib import Path
import sys

from .bank import check_no_split_leakage, load_manifest, train_bank
from .search import analyze_utterance


def score_record(record, evidence):
    """Align the three free-mode outputs at the reference phone midpoints."""
    rows = []
    phone_end = 0
    total_samples = evidence[0]["run_info"]["total_wav_samples"]
    for index, phone in enumerate(record["phones"], 1):
        start, end = phone["start_sample"], phone["end_sample"]
        if not phone_end <= start < end <= total_samples:
            raise ValueError(f"Invalid reference interval: {record['recording_id']} phone {index}")
        phone_end = end
        expected = phone["symbol"]
        if expected in {"sil", "pau", "sp"}:
            continue
        midpoint = (start + end) // 2
        votes = []
        for doc in evidence:
            vote = next(
                (seg["symbol"] for seg in doc["segments"]
                 if seg["status"] == "known" and seg["start_sample"] <= midpoint < seg["end_sample"]),
                None,
            )
            votes.append(vote)
        majority = next((label for label, count in Counter(votes).items()
                         if label is not None and count >= 2), None)
        rows.append(dict(recording_id=record["recording_id"], phone_index=index,
                         start_sample=start, end_sample=end, expected=expected,
                         votes=votes, majority=majority, split=len(set(votes)) > 1,
                         unanimous_wrong=votes[0] is not None and
                         votes[0] == votes[1] == votes[2] != expected))
    return rows


def outcomes(rows, predictions):
    correct = withheld = wrong = 0
    for row, label in zip(rows, predictions):
        if label is None:
            withheld += 1
        elif label == row["expected"]:
            correct += 1
        else:
            wrong += 1
    return dict(total=len(rows), correct=correct, wrong=wrong, withheld=withheld,
                accuracy=correct / len(rows))


def run(train_paths, heldout_path):
    training = [load_manifest(path) for path in train_paths]
    heldout = load_manifest(heldout_path)
    speaker_groups = [{str(rec["speaker_id"]) for rec in group} for group in [*training, heldout]]
    if any(len(group) != 1 for group in speaker_groups) or len(set.union(*speaker_groups)) != 4:
        raise ValueError("Expected one distinct speaker in each of the four manifests")
    training_sentences = {str(rec["sentence_id"]) for group in training for rec in group}
    if any(str(rec["sentence_id"]) in training_sentences for rec in heldout):
        raise ValueError("Held-out sentences must be absent from all three training manifests")
    if any(rec["label_source"] == "transcript_only" for group in [*training, heldout] for rec in group):
        raise ValueError("Timed phone labels are required in all four manifests")

    banks = [train_bank(group) for group in training]
    for index, bank in enumerate(banks):
        for other in training[index + 1:]:
            check_no_split_leakage(bank, other)
        check_no_split_leakage(bank, heldout)

    rows = []
    for record in heldout:
        evidence = [
            analyze_utterance(record["resolved_wav_path"], bank, mode="free",
                              recording_id=record["recording_id"])
            for bank in banks
        ]
        scored = score_record(record, evidence)
        if not scored:
            raise ValueError(f"No scored phones: {record['recording_id']}")
        rows.extend(scored)

    summary = dict(
        train_recordings=[len(group) for group in training],
        heldout_recordings=len(heldout),
        solo=[outcomes(rows, (row["votes"][index] for row in rows)) for index in range(3)],
        majority=outcomes(rows, (row["majority"] for row in rows)),
        split=sum(row["split"] for row in rows),
        unanimous_wrong=sum(row["unanimous_wrong"] for row in rows),
    )
    return dict(mode="free", scoring="reference_phone_midpoint", summary=summary, phones=rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--train", required=True, type=Path, nargs=3, metavar="JSONL")
    parser.add_argument("--heldout", required=True, type=Path, metavar="JSONL")
    parser.add_argument("--out", required=True, type=Path, metavar="JSON")
    args = parser.parse_args()
    try:
        if args.out.exists():
            raise ValueError("Output already exists. Choose a new report path.")
        report = run(args.train, args.heldout)
        with args.out.open("x", encoding="utf-8") as output:
            json.dump(report, output, ensure_ascii=False, indent=2, allow_nan=False)
            output.write("\n")
    except (ValueError, OSError) as exc:
        parser.exit(1, f"{parser.prog}: {exc}\n")
    print(json.dumps(report["summary"], ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
