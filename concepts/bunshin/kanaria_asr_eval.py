#!/usr/bin/env python3
"""
bunshin/kanaria_asr_eval.py — Zero-weight ONNX Runtime evaluator for Parakeet-Inc/kanaria (Kanaria v1.0).
Implements Kaldi 80-bin povey fbank (20-7600 Hz, preemph 0.97), Parapper 320ms silence + 10ms fade padding,
and stateless 2-token RNN-T width-4 beam search. Weights are resolved via KANARIA_MODEL_DIR.
"""
import argparse
import json
import os
from math import gcd
from pathlib import Path
import kaldi_native_fbank as knf
import numpy as np
import onnxruntime as ort
import soundfile as sf
from scipy.signal import resample_poly


def levenshtein_cer(ref: str, hyp: str):
    norm = lambda s: "".join(ch for ch in s if ch not in " 、。，．！？!?「」『』・\t\n")
    r, h = norm(ref), norm(hyp)
    if not r:
        return 0.0 if not h else 100.0
    dp = list(range(len(h) + 1))
    for i, rc in enumerate(r, 1):
        prev, dp[0] = dp[0], i
        for j, hc in enumerate(h, 1):
            cur = dp[j]
            dp[j] = min(dp[j] + 1, dp[j - 1] + 1, prev + (0 if rc == hc else 1))
            prev = cur
    return round(100.0 * dp[-1] / len(r), 2)


class KanariaEvaluator:
    def __init__(self, model_dir: str, precision: str = "q8", threads: int = 4):
        self.model_dir = Path(model_dir)
        enc_fn = "encoder.q8.onnx" if precision == "q8" and (self.model_dir / "encoder.q8.onnx").exists() else "encoder.onnx"
        so_enc = ort.SessionOptions()
        so_enc.intra_op_num_threads = threads
        so1 = ort.SessionOptions()
        so1.intra_op_num_threads = 1
        self.encoder = ort.InferenceSession(str(self.model_dir / enc_fn), so_enc, providers=["CPUExecutionProvider"])
        self.decoder = ort.InferenceSession(str(self.model_dir / "decoder.onnx"), so1, providers=["CPUExecutionProvider"])
        self.joiner = ort.InferenceSession(str(self.model_dir / "joiner.onnx"), so1, providers=["CPUExecutionProvider"])
        lines = (self.model_dir / "tokens.txt").read_text(encoding="utf-8").splitlines()
        self.tokens = {int(idx): tok for tok, idx in (l.rsplit(" ", 1) for l in lines)}

    def extract_fbank(self, wav_path: Path, parapper_pad: bool = True) -> np.ndarray:
        audio, rate = sf.read(str(wav_path), dtype="float32", always_2d=True)
        samples = audio.mean(axis=1)
        if rate != 16000 and samples.size:
            d = gcd(rate, 16000)
            samples = resample_poly(samples, 16000 // d, rate // d).astype(np.float32)
        if parapper_pad and samples.size > 320:
            s = samples.copy()
            fade = min(160, len(s) // 4)
            if fade > 0:
                ramp = np.linspace(0.0, 1.0, fade, dtype=np.float32)
                s[:fade] *= ramp
                s[-fade:] *= ramp[::-1]
            pad = np.zeros(5120, dtype=np.float32)
            samples = np.concatenate([pad, s, pad])
        opts = knf.FbankOptions()
        opts.frame_opts.samp_freq = 16000
        opts.frame_opts.frame_length_ms = 25
        opts.frame_opts.frame_shift_ms = 10
        opts.frame_opts.dither = 0
        opts.frame_opts.snip_edges = False
        opts.frame_opts.window_type = "povey"
        opts.frame_opts.preemph_coeff = 0.97
        opts.mel_opts.num_bins = 80
        opts.mel_opts.low_freq = 20
        opts.mel_opts.high_freq = 7600
        fb = knf.OnlineFbank(opts)
        fb.accept_waveform(16000, samples.tolist())
        fb.input_finished()
        return np.asarray([fb.get_frame(i) for i in range(fb.num_frames_ready)], dtype=np.float32)

    def transcribe(self, wav_path: Path, beam_width: int = 4) -> str:
        feats = self.extract_fbank(Path(wav_path))
        frames, lengths = self.encoder.run(
            ["encoder_out", "encoder_out_lens"],
            {"x": feats[None], "x_lens": np.array([len(feats)], dtype=np.int64)},
        )
        t_len = int(lengths[0])
        dec_cache = {}

        def get_dec(c0: int, c1: int):
            key = (c0, c1)
            if key not in dec_cache:
                dec_cache[key] = self.decoder.run(["decoder_out"], {"y": np.array([[c0, c1]], dtype=np.int64)})[0][0]
            return dec_cache[key]

        beam = {(): 0.0}
        for t in range(t_len):
            enc_t = frames[0, t]
            hyps = sorted(beam.items(), key=lambda kv: kv[1], reverse=True)[:beam_width]
            enc_batch = np.broadcast_to(enc_t[None, :], (len(hyps), enc_t.shape[0])).astype(np.float32)
            dec_batch = np.stack([get_dec(-1 if len(seq) < 2 else seq[-2], 0 if len(seq) < 1 else seq[-1]) for seq, _ in hyps], axis=0)
            logits = self.joiner.run(["logit"], {"encoder_out": enc_batch, "decoder_out": dec_batch})[0]
            m = logits.max(axis=1, keepdims=True)
            logp = logits - m - np.log(np.exp(logits - m).sum(axis=1, keepdims=True))
            next_beam = {}
            for b_idx, (seq, score) in enumerate(hyps):
                sb = score + float(logp[b_idx, 0])
                if sb > next_beam.get(seq, -1e18):
                    next_beam[seq] = sb
                non_blank = logp[b_idx, 1:]
                topk = np.argpartition(non_blank, -beam_width)[-beam_width:]
                for idx0 in topk:
                    tok = int(idx0) + 1
                    nseq = seq + (tok,)
                    ns = score + float(logp[b_idx, tok])
                    if ns > next_beam.get(nseq, -1e18):
                        next_beam[nseq] = ns
            beam = dict(sorted(next_beam.items(), key=lambda kv: kv[1], reverse=True)[:beam_width])
        best_seq = max(beam.items(), key=lambda kv: kv[1])[0]
        return "".join(self.tokens[tok] for tok in best_seq).replace("▁", " ").strip()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--manifest", required=True, help="JSON list of {id, text, wav}")
    ap.add_argument("--model-dir", default=os.environ.get("KANARIA_MODEL_DIR", "kanaria_v1/onnx/v1_0"))
    ap.add_argument("--beam", type=int, default=4)
    args = ap.parse_args()

    ev = KanariaEvaluator(args.model_dir)
    items = json.loads(Path(args.manifest).read_text(encoding="utf-8"))
    results = []
    for it in items:
        hyp = ev.transcribe(Path(it["wav"]), beam_width=args.beam)
        cer = levenshtein_cer(it.get("ref_kana") or it["text"], hyp)
        results.append({**it, "kanaria_transcript": hyp, "kanaria_cer_pct": cer})
    print(json.dumps(results, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
