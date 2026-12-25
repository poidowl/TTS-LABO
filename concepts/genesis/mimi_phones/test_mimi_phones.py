"""Unit and invariant tests for mimi_phones.

Runs without pyworld, onnxruntime, network access, or private audio corpora.
"""

from __future__ import annotations

from itertools import product
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import wave
import numpy as np

from mimi_phones.adapt import adapt_bank, propose_context_patch
from mimi_phones.audit_rules import build_genesis_events, inspect_rules_table
from mimi_phones.bank import check_no_split_leakage, load_bank, load_manifest, save_bank, train_bank
from mimi_phones.dsp import measure_wav, read_wav_pcm16
from mimi_phones.evaluate import evaluate_manifest, score_interval_detections
from mimi_phones.search import SearchConfig, UNKNOWN_SYM, analyze_utterance, decode_dp, one_hole_search


def _write_pcm16(path: Path, signal: np.ndarray, sr: int) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    pcm = np.clip(np.rint(signal * 32767.0), -32768, 32767).astype("<i2")
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(pcm.tobytes())


def _synth_resonator_phone(
    sym: str,
    n_samples: int,
    sr: int,
    rng: np.random.Generator,
    f0_hz: float = 190.0,
) -> np.ndarray:
    """Deterministic parametric phone generator for unit testing (vowels, glides, stops, sibilants)."""
    t = np.arange(n_samples, dtype=np.float64) / sr
    # Pulse train with harmonics
    glottal = np.zeros(n_samples, dtype=np.float64)
    for h in range(1, 22):
        if h * f0_hz < 0.45 * sr:
            glottal += (1.0 / (h**0.85)) * np.sin(2.0 * np.pi * h * f0_hz * t)

    def _bandpass_resonance(sig: np.ndarray, center_hz: float, bw_hz: float) -> np.ndarray:
        r = np.exp(-np.pi * bw_hz / sr)
        theta = 2.0 * np.pi * center_hz / sr
        a1 = -2.0 * r * np.cos(theta)
        a2 = r * r
        out = np.zeros_like(sig)
        g = 1.0 - r
        y1 = 0.0
        y2 = 0.0
        for i in range(len(sig)):
            y0 = g * sig[i] - a1 * y1 - a2 * y2
            out[i] = y0
            y2 = y1
            y1 = y0
        return out

    if sym in ("a", "i", "u", "w"):
        formants = {
            "a": ((780.0, 110.0, 1.0), (1320.0, 140.0, 0.8), (2750.0, 200.0, 0.35)),
            "i": ((310.0, 80.0, 1.0), (2280.0, 150.0, 0.85), (3100.0, 200.0, 0.4)),
            "u": ((350.0, 90.0, 1.0), (1150.0, 130.0, 0.65), (2450.0, 200.0, 0.3)),
            "w": ((300.0, 80.0, 1.0), (680.0, 100.0, 0.75), (2250.0, 220.0, 0.2)),
        }[sym]
        y = sum(gain * _bandpass_resonance(glottal, f_c, bw) for f_c, bw, gain in formants)
        y = y / max(1e-8, np.max(np.abs(y))) * 0.32
        return y + rng.normal(0.0, 0.002, size=n_samples)

    if sym == "k":
        # Silent closure followed by velar burst around 1500-3200 Hz
        y = rng.normal(0.0, 0.0015, size=n_samples)
        cut = max(1, int(0.62 * n_samples))
        noise = rng.normal(0.0, 1.0, size=n_samples - cut)
        burst = _bandpass_resonance(noise, 1850.0, 500.0) + 0.6 * _bandpass_resonance(noise, 3400.0, 700.0)
        env = np.exp(-np.linspace(0.0, 2.5, len(burst)))
        burst = burst * env
        burst = burst / max(1e-8, np.max(np.abs(burst))) * 0.24
        y[cut:] += burst
        return y

    if sym == "s":
        noise = rng.normal(0.0, 1.0, size=n_samples)
        sib = _bandpass_resonance(noise, 5400.0, 1400.0) + 0.5 * _bandpass_resonance(noise, 6800.0, 1200.0)
        sib = sib / max(1e-8, np.max(np.abs(sib))) * 0.18
        return sib

    raise ValueError(f"Unknown toy phone {sym}")


def _build_toy_corpus(root: Path, sr: int = 16000) -> tuple[Path, Path]:
    """Create disjoint train and held-out manifests with synthetic multi-phone utterances."""
    rng = np.random.default_rng(20261225)
    hop = sr // 100
    train_specs = [
        ("tr1", "spk1", "s1", [("sil", 8), ("k", 6), ("a", 12), ("s", 9), ("i", 11), ("sil", 8)], 185.0),
        ("tr2", "spk1", "s2", [("sil", 6), ("u", 10), ("w", 6), ("a", 13), ("k", 6), ("i", 11), ("sil", 7)], 195.0),
        ("tr3", "spk1", "s3", [("sil", 7), ("s", 10), ("a", 11), ("pau", 9), ("k", 5), ("u", 11), ("w", 5), ("a", 12), ("sil", 8)], 180.0),
        ("tr4", "spk2", "s4", [("sil", 8), ("k", 7), ("a", 13), ("u", 11), ("s", 8), ("i", 12), ("sil", 8)], 215.0),
        ("tr5", "spk2", "s5", [("sil", 6), ("i", 10), ("w", 6), ("a", 12), ("k", 6), ("u", 11), ("sil", 6)], 225.0),
    ]
    eval_specs = [
        ("ev1", "spk1", "s6", [("sil", 8), ("k", 6), ("a", 12), ("u", 10), ("w", 6), ("a", 12), ("sil", 8)], 190.0),
        ("ev2", "spk3", "s7", [("sil", 7), ("s", 9), ("i", 11), ("k", 6), ("a", 12), ("sil", 7)], 205.0),
    ]

    def _emit(specs, manifest_name):
        lines = []
        for rid, spk, sid, seq, f0 in specs:
            chunks = []
            phones = []
            cursor = 0
            for sym, hops_n in seq:
                ns = hops_n * hop
                if sym in ("sil", "pau"):
                    seg = rng.normal(0.0, 0.0004, size=ns)
                else:
                    seg = _synth_resonator_phone(sym, ns, sr, rng, f0_hz=f0)
                chunks.append(seg)
                phones.append({"symbol": sym, "start_sample": cursor, "end_sample": cursor + ns})
                cursor += ns
            wav_rel = f"wav/{rid}.wav"
            _write_pcm16(root / wav_rel, np.concatenate(chunks), sr)
            lines.append(
                json.dumps(
                    dict(
                        recording_id=rid,
                        speaker_id=spk,
                        sentence_id=sid,
                        source_recording_id=f"raw_{rid}",
                        wav_path=wav_rel,
                        label_source="synthetic_fixture",
                        phones=phones,
                    )
                )
            )
        mp = root / manifest_name
        mp.write_text("\n".join(lines) + "\n", encoding="utf-8")
        return mp

    return _emit(train_specs, "train.jsonl"), _emit(eval_specs, "heldout.jsonl")


class MimiCoreTests(unittest.TestCase):
    def test_no_world_or_onnx_imported(self):
        self.assertNotIn("pyworld", sys.modules)
        self.assertNotIn("onnxruntime", sys.modules)

    def test_dp_and_one_hole_match_brute_force_with_context(self):
        rng = np.random.default_rng(77)
        labels = ["a", "b", "c", UNKNOWN_SYM]
        n, cap, s_total = 6, 3, 4
        costs = rng.uniform(0.5, 3.0, size=(n + 1, cap + 1, s_total))
        costs[:, 0, :] = np.inf
        ctx = rng.uniform(0.0, 0.6, size=(s_total + 1, s_total + 1))
        b_idx = s_total
        tables = dict(
            state_labels=labels,
            p_count=3,
            unk_idx=3,
            sil_idx=None,
            noi_idx=None,
            boundary_idx=b_idx,
            costs=costs,
            ctx=ctx,
        )

        def brute(guide=None):
            best_val = float("inf")

            def walk(t, seq, prev_k, acc):
                nonlocal best_val
                if t == n:
                    if guide is None or seq == guide:
                        tot = acc + ctx[prev_k, b_idx]
                        if tot < best_val:
                            best_val = tot
                    return
                for d in range(1, min(cap, n - t) + 1):
                    for k, sym in enumerate(labels):
                        if guide is not None:
                            if len(seq) >= len(guide) or guide[len(seq)] != sym:
                                continue
                        walk(t + d, seq + [sym], k, acc + ctx[prev_k, k] + costs[t + d, d, k])

            walk(0, [], b_idx, 0.0)
            return best_val

        for g in (None, ["a", "c", "b"], ["b", "a"]):
            trace, score = decode_dp(tables, g)
            self.assertAlmostEqual(score, brute(g), places=11)
            # Recompute path cost directly from trace
            prev = b_idx
            acc = 0.0
            for a, b, k in trace:
                acc += ctx[prev, k] + costs[b, b - a, k]
                prev = k
            acc += ctx[prev, b_idx]
            self.assertAlmostEqual(acc, score, places=11)

        guide = ["a", "c", "b"]
        holes = one_hole_search(tables, guide)
        self.assertEqual(len(holes), 3)
        for pos, rep in enumerate(holes):
            for alt in rep["alternatives"]:
                sym = alt["symbol"]
                expected = brute(guide[:pos] + [sym] + guide[pos + 1 :])
                self.assertAlmostEqual(alt["total_cost"], expected, places=11)

    def test_cases_json_and_missing_table_states(self):
        bundle = {
            "stub": {
                "A": {
                    "targets": {"k": [], "w": [], "a": [], "u": []},
                    "pairs": {"k|a": 1, "k|u": 1, "u|w": 1, "w|a": 1},
                }
            },
            "cases": [
                {"name": "ka", "runs": [["k", "a"]], "unseen_label": [], "unseen_pair": []},
                {"name": "kuwa", "runs": [["k", "u", "w", "a"]], "unseen_label": [], "unseen_pair": []},
                {"name": "k_w_a", "runs": [["k", "w", "a"]], "unseen_label": [], "unseen_pair": [["k", "w"]]},
                {"name": "kw_a", "runs": [["kw", "a"]], "unseen_label": ["kw"], "unseen_pair": []},
                {"name": "gap", "runs": [["k"], ["w", "a"]], "unseen_label": [], "unseen_pair": []},
                {"name": "unrelated_pair", "runs": [["a", "k", "a"]], "unseen_label": [], "unseen_pair": [["a", "k"]]},
            ],
        }
        for case in bundle["cases"]:
            rep = inspect_rules_table(case["runs"], bundle["stub"])
            got_labels = [x["symbol"] for x in rep["unseen_labels"]]
            got_pairs = [x["symbols"] for x in rep["unseen_pairs"]]
            self.assertEqual(got_labels, case["unseen_label"], case["name"])
            self.assertEqual(got_pairs, case["unseen_pair"], case["name"])

        # Distinguish table_absent vs field_absent vs zero_count vs present
        self.assertEqual(inspect_rules_table([["k", "a"]], None)["rules_status"], "table_absent")
        rules_zero = {
            "A": {
                "targets": {"k": [], "a": []},
                "counts": {"k": {"n": 0}, "a": {"n": 5}},
                "pairs": {"k|a": 0},
            }
        }
        rep_z = inspect_rules_table([["k", "a"]], rules_zero)
        self.assertEqual(rep_z["symbol_states"]["k"]["state"], "zero_count")
        self.assertEqual(rep_z["symbol_states"]["a"]["state"], "present")

        rules_pair_zero = {
            "A": {
                "targets": {"k": [], "a": [], "w": []},
                "counts": {"k": 3, "a": 3, "w": 3},
                "pairs": {"k|a": 0},
            }
        }
        rep_pz = inspect_rules_table([["k", "a"], ["k", "w"]], rules_pair_zero)
        self.assertEqual(rep_pz["pair_states"]["k|a"]["state"], "zero_count")
        self.assertEqual(rep_pz["pair_states"]["k|w"]["state"], "field_absent")

    def test_genesis_events_never_bridge_withheld_or_silence(self):
        segs = [
            dict(lo=0, hi=5, start_sample=0, end_sample=800, status="silence", symbol=None),
            dict(
                lo=5,
                hi=10,
                start_sample=800,
                end_sample=1600,
                status="known",
                symbol="k",
                runner_up_margin_per_frame=0.4,
                score_breakdown={"acoustic_per_frame": 0.9},
            ),
            dict(
                lo=10,
                hi=14,
                start_sample=1600,
                end_sample=2240,
                status="unknown",
                symbol=None,
                top_candidate="w",
                status_reason="exceeds_unknown_acoustic_threshold",
            ),
            dict(
                lo=14,
                hi=24,
                start_sample=2240,
                end_sample=3840,
                status="known",
                symbol="a",
                runner_up_margin_per_frame=0.5,
                score_breakdown={"acoustic_per_frame": 0.8},
            ),
            dict(lo=24, hi=32, start_sample=3840, end_sample=5120, status="silence", symbol=None),
            dict(
                lo=32,
                hi=40,
                start_sample=5120,
                end_sample=6400,
                status="known",
                symbol="i",
                runner_up_margin_per_frame=0.3,
                score_breakdown={"acoustic_per_frame": 1.0},
            ),
        ]
        events, summary = build_genesis_events(segs, ref_q50=0.85)
        self.assertEqual([e["symbol"] for e in events], ["k", "a", "i"])
        self.assertEqual([e["group"] for e in events], [0, 1, 2])
        self.assertTrue(all(e["mate"] is None for e in events))
        self.assertEqual(summary["withheld_induced_splits"], 1)
        self.assertEqual(summary["true_pause_splits"], 1)
        self.assertEqual(summary["artificial_phrase_edges_from_withholding"], 2)

    def test_tail_remainder_and_multirate_support_without_padding(self):
        rng = np.random.default_rng(9)
        with tempfile.TemporaryDirectory() as td:
            p = Path(td)
            for sr, extra in ((16000, 73), (24000, 119), (48000, 311)):
                hop = sr // 100
                n_hops = 18
                sig = _synth_resonator_phone("a", n_hops * hop + extra, sr, rng)
                wp = p / f"clip_{sr}.wav"
                _write_pcm16(wp, sig, sr)
                w = read_wav_pcm16(wp)
                self.assertEqual(w["full_frames"], n_hops)
                self.assertEqual(w["remainder_samples"], extra)
                self.assertEqual(w["analyzed_end_sample"], n_hops * hop)
                m = measure_wav(wp)
                self.assertEqual(m["n_frames"], n_hops)
                self.assertEqual(m["remainder_samples"], extra)

    def test_end_to_end_cli_leakage_ties_omission_and_kwa_anomaly(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            train_m, eval_m = _build_toy_corpus(root, sr=16000)
            records_tr = load_manifest(train_m)
            records_ev = load_manifest(eval_m)

            bank = train_bank(records_tr)
            bank_dir = root / "bank"
            save_bank(bank, bank_dir)
            loaded = load_bank(bank_dir)
            self.assertEqual(loaded["bank_sha256"], bank["bank_sha256"])

            # 1. Contamination checks: duplicate ID, source_recording_id, and gain-scaled WAV copy
            with self.assertRaisesRegex(ValueError, "contamination"):
                check_no_split_leakage(loaded, [records_tr[0]])

            scaled_wav = root / "wav" / "scaled_copy.wav"
            orig_w = read_wav_pcm16(records_tr[0]["resolved_wav_path"])
            _write_pcm16(scaled_wav, orig_w["samples"] * 0.45, orig_w["sr"])
            sneaky = dict(
                records_ev[0],
                recording_id="sneaky_gain_copy",
                source_recording_id="fresh_source_id",
                resolved_wav_path=str(scaled_wav),
            )
            with self.assertRaisesRegex(ValueError, "contamination"):
                check_no_split_leakage(loaded, [sneaky])

            # Sliced-excerpt contamination: crop middle hops of tr1 into a fresh WAV & IDs
            excerpt_wav = root / "wav" / "excerpt_copy.wav"
            hop = orig_w["sr"] // 100
            _write_pcm16(excerpt_wav, orig_w["samples"][10 * hop : 40 * hop], orig_w["sr"])
            sneaky_excerpt = dict(
                records_ev[0],
                recording_id="sneaky_excerpt_copy",
                source_recording_id="fresh_excerpt_source_id",
                resolved_wav_path=str(excerpt_wav),
            )
            with self.assertRaisesRegex(ValueError, "contamination"):
                check_no_split_leakage(loaded, [sneaky_excerpt])

            # 2. Zero-leakage phone omission check (`exclude_phones={"w"}`)
            bank_no_w = train_bank(records_tr, exclude_phones={"w"})
            self.assertNotIn("w", bank_no_w["inventory"])
            self.assertTrue(all("w" not in k.split("|") for k in bank_no_w["transitions"]["pair_counts"]))

            bank_no_kw_pair = train_bank(records_tr, exclude_pairs={("u", "w")})
            self.assertNotIn("u|w", bank_no_kw_pair["transitions"]["pair_counts"])

            # 3. Exact tie handling (use unused vowel 'o' so family() matches 'a')
            tie_bank = json.loads(json.dumps(loaded))
            tie_bank["phones"]["o"] = json.loads(json.dumps(tie_bank["phones"]["a"]))
            tie_bank["inventory"] = sorted(tie_bank["phones"])
            for k_pair, cnt in list(tie_bank["transitions"]["pair_counts"].items()):
                l_s, r_s = k_pair.split("|")
                if l_s == "a":
                    tie_bank["transitions"]["pair_counts"][f"o|{r_s}"] = cnt
                if r_s == "a":
                    tie_bank["transitions"]["pair_counts"][f"{l_s}|o"] = cnt
            tie_bank["bank_sha256"] = ""
            ev_tie = analyze_utterance(
                records_ev[0]["resolved_wav_path"],
                tie_bank,
                mode="hole",
                guide={"spans": [{"lo": 8, "hi": 26}], "phones": ["k", "a"], "hole_indices": [1]},
            )
            self.assertGreaterEqual(ev_tie["hole_reports"][0]["tie_count"], 1)

            # 4. Score recomputability & hint isolation in `free`
            with self.assertRaises(ValueError):
                analyze_utterance(records_ev[0]["resolved_wav_path"], loaded, mode="free", guide={"phones": ["k", "a"]})

            ev_free = analyze_utterance(records_ev[0]["resolved_wav_path"], loaded, mode="free")
            weights = ev_free["run_info"]["config"]
            w_sum = (
                weights["w_shape"]
                + weights["w_onset"]
                + weights["w_periodicity"]
                + weights["w_transition"]
                + weights["w_pitch"]
            )
            for seg in ev_free["segments"]:
                if seg["fixed_span_candidates"]:
                    d = seg["hi"] - seg["lo"]
                    for c in seg["fixed_span_candidates"]:
                        recomp_ac = (
                            weights["w_shape"] * c["shape"]
                            + weights["w_onset"] * c["onset"]
                            + weights["w_periodicity"] * c["periodicity"]
                            + weights["w_transition"] * c["transition"]
                            + weights["w_pitch"] * c["pitch"]
                        ) / w_sum
                        self.assertAlmostEqual(recomp_ac, c["acoustic_per_frame"], places=11)
                        self.assertAlmostEqual(
                            d * recomp_ac + c["duration_cost"] + c["context_cost"],
                            c["total_cost"],
                            places=11,
                        )

            # 5. Labialized [kwa] test against rule table lacking `kw` and `k|w`
            rng = np.random.default_rng(42)
            hop = 160
            kwa_sig = np.concatenate(
                [
                    rng.normal(0.0, 0.0004, size=8 * hop),
                    _synth_resonator_phone("k", 5 * hop, 16000, rng),
                    _synth_resonator_phone("w", 4 * hop, 16000, rng),
                    _synth_resonator_phone("a", 12 * hop, 16000, rng),
                    rng.normal(0.0, 0.0004, size=8 * hop),
                ]
            )
            kwa_wav = root / "wav" / "kwa_probe.wav"
            _write_pcm16(kwa_wav, kwa_sig, 16000)
            stub_rules = {
                "A": {
                    "targets": {"k": [], "w": [], "a": [], "u": [], "s": [], "i": []},
                    "pairs": {"k|a": 5, "u|w": 4, "w|a": 5, "s|i": 5},
                }
            }
            ev_kwa = analyze_utterance(str(kwa_wav), loaded, mode="free", rules=stub_rules)
            alert_types = {a["type"] for a in ev_kwa["alerts"]}
            # Must surface either unseen_pair `k|w` (if decoded as k w a) or poor_fit/ambiguous (if k a / uncertain)
            self.assertTrue(alert_types & {"unseen_pair", "poor_fit", "ambiguous"})

            # 6. 1-to-1 interval scorer rejects overlong blanket alerts
            det = score_interval_detections(
                alerts=[
                    {"lo": 0, "hi": 80, "type": "poor_fit"},  # 800 ms blanket alert -> rejected!
                    {"lo": 10, "hi": 16, "type": "unseen_pair"},  # valid hit on target 1
                    {"lo": 12, "hi": 17, "type": "poor_fit"},  # duplicate on target 1
                    {"lo": 30, "hi": 35, "type": "poor_fit"},  # false alarm on ka control
                    {"lo": 60, "hi": 63, "type": "poor_fit"},  # unannotated -> unjudged
                ],
                annotations=[
                    {"category": "kwa", "is_target": True, "lo": 9, "hi": 20},
                    {"category": "kwa", "is_target": True, "lo": 42, "hi": 52},
                    {"category": "ka", "is_target": False, "lo": 28, "hi": 38},
                ],
                total_duration_s=1.0,
            )
            self.assertEqual(det["overlong_rejected_alerts"], 1)
            self.assertEqual(det["hits"], 1)
            self.assertEqual(det["misses"], 1)
            self.assertEqual(det["duplicates"], 1)
            self.assertEqual(det["false_alarms"], 1)
            self.assertEqual(det["unjudged_unannotated_alerts"], 1)

            # 7. CLI subprocess smoke test (`train`, `listen`, `evaluate`)
            pkg_parent = str(Path(__file__).resolve().parents[1])
            cli_bank = root / "cli_bank"
            for cmd in (
                [sys.executable, "-m", "mimi_phones", "train", "--manifest", str(train_m), "--out", str(cli_bank)],
                [
                    sys.executable,
                    "-m",
                    "mimi_phones",
                    "listen",
                    "--bank",
                    str(cli_bank),
                    "--wav",
                    str(kwa_wav),
                    "--mode",
                    "free",
                    "--out",
                    str(root / "cli_free"),
                ],
                [
                    sys.executable,
                    "-m",
                    "mimi_phones",
                    "evaluate",
                    "--bank",
                    str(cli_bank),
                    "--manifest",
                    str(eval_m),
                    "--out",
                    str(root / "cli_eval"),
                ],
            ):
                res = subprocess.run(cmd, cwd=pkg_parent, capture_output=True, text=True)
                self.assertEqual(res.returncode, 0, res.stderr)
            self.assertTrue((root / "cli_free" / "mimi.evidence.json").exists())
            self.assertTrue((root / "cli_free" / "events.json").exists())
            self.assertTrue((root / "cli_eval" / "evaluation.json").exists())

    def test_adapt_bank_and_propose_context_patch(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            train_m, eval_m = _build_toy_corpus(root, sr=16000)
            records_tr = load_manifest(train_m)
            records_ev = load_manifest(eval_m)

            src_bank = train_bank(records_tr)
            src_digest = src_bank["bank_sha256"]
            src_a_before = json.loads(json.dumps(src_bank["phones"]["a"]["templates"]))

            # Adapt using ev2 only (spk3, disjoint from train) in align mode
            adapt_recs = [records_ev[1]]
            adapted = adapt_bank(src_bank, adapt_recs, mode="align", prior_weight=1.0)
            self.assertNotEqual(adapted["bank_sha256"], src_digest)
            self.assertEqual(src_bank["bank_sha256"], src_digest)
            self.assertEqual(src_bank["phones"]["a"]["templates"], src_a_before)
            self.assertIn("ev2", adapted["provenance"]["recording_ids"])
            self.assertIn("spk3", adapted["provenance"]["speaker_ids"])
            self.assertNotEqual(adapted["phones"]["a"]["templates"], src_a_before)

            # Evaluating on the adaptation recording must be rejected as contamination
            with self.assertRaisesRegex(ValueError, "contamination"):
                check_no_split_leakage(adapted, adapt_recs)

            # Disjoint remaining eval recording is still allowed
            check_no_split_leakage(adapted, [records_ev[0]])

            # Propose-only context patch must not mutate source bank
            bank_snapshot = json.dumps(src_bank, sort_keys=True)
            prop = propose_context_patch(src_bank, records_tr, target_phone="k", right_phone="a")
            self.assertEqual(json.dumps(src_bank, sort_keys=True), bank_snapshot)
            self.assertFalse(prop["applied_to_rules"])
            self.assertEqual(prop["schema"], "mimi_patch_proposal_v1")
            self.assertEqual(prop["pair_key"], "k|a")
            self.assertGreater(prop["support_count"], 0)
            self.assertIn("positives", prop)
            self.assertIn("controls", prop)
            self.assertEqual(prop["positives"]["count"], prop["support_count"])


if __name__ == "__main__":
    unittest.main()
