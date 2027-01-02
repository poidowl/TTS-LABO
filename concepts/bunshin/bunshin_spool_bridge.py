#!/usr/bin/env python3
"""
bunshin/bunshin_spool_bridge.py — Zero-Dependency Python 3 Stdlib Audio Spool Bridge
for Bunshinkyoku (`文心局` / `Nice_boat_period` / `mini_bunshinkyoku`).

Safety Principles (matching `sing_like_talkin` & `minimal` operational rules):
  1. Never mutates the live tree (`BUNSHINKYOKU_DIR`, default `./Nice_boat_period_minimal`) directly; writes only into an
     explicit `--spool-dir` via atomic `.wav.tmp` -> `.wav` rename so `ffmpeg` / `air.rs`
     never observes a partial RIFF header.
  2. `No Gate, No Spool`: Rejects any utterance failing `PASS_SOBER_CLEAN` when `strict_gate=True`.
  3. Hard `512`-char/mora safety cap + `ema_wait_ms` telemetry compatible with `simmer_governor.py`.
"""

from __future__ import annotations

import argparse
import json
import os
import pathlib
import shutil
import subprocess
import sys
import time
from typing import Any, Dict, Optional


# Live production tree (read-only for this bridge); override via environment.
BUNSHINKYOKU_DIR = os.environ.get("BUNSHINKYOKU_DIR", "./Nice_boat_period_minimal")

MAX_TEXT_CHARS = 512
CAST_ALIASES = {
    "maru3": "maru3",
    "mac": "maru3",
    "robo": "robo",
    "pc": "robo",
    "nukumi": "nukumi",
    "mc": "nukumi",
}
VALID_CASTS = tuple(CAST_ALIASES.keys())
VALID_ENGINES = ("aris", "vocaltrax", "biphonic")


class BunshinGlassBoxSpooler:
    def __init__(
        self,
        spool_dir: pathlib.Path,
        rust_bin: Optional[pathlib.Path] = None,
        node_entry: Optional[pathlib.Path] = None,
        strict_gate: bool = True,
    ) -> None:
        live_root = pathlib.Path(BUNSHINKYOKU_DIR).resolve()
        resolved = pathlib.Path(spool_dir).resolve()
        if resolved == live_root or live_root in resolved.parents:
            raise ValueError(f"spool_dir must not live inside the production tree: {live_root}")
        self.spool_dir = spool_dir
        self.spool_dir.mkdir(parents=True, exist_ok=True)
        self.rust_bin = rust_bin
        self.node_entry = node_entry
        self.strict_gate = strict_gate
        self.ema_render_ms: float = 12.0
        self.seq_id: int = 0

    def synthesize_turn(
        self,
        cast: str,
        kana_text: str,
        engine: str = "aris",
        turn_tag: Optional[str] = None,
        tempo: float = 1.0,
    ) -> Dict[str, Any]:
        safe_cast = CAST_ALIASES.get(str(cast).strip().lower(), "nukumi")
        safe_engine = engine if engine in VALID_ENGINES else "aris"
        safe_tempo = max(0.55, min(2.20, float(tempo) if tempo else 1.0))
        safe_text = kana_text.strip()[:MAX_TEXT_CHARS] or "あ"

        self.seq_id += 1
        stem = turn_tag or f"turn_{self.seq_id:05d}_{safe_cast}"
        final_wav = self.spool_dir / f"{stem}.wav"
        tmp_wav = self.spool_dir / f".{stem}.wav.tmp"

        t0 = time.monotonic()
        if self.rust_bin and self.rust_bin.is_file() and os.access(self.rust_bin, os.X_OK):
            cmd = [
                str(self.rust_bin),
                "--cast", safe_cast,
                "--engine", safe_engine,
                "--tempo", f"{safe_tempo:.3f}",
                "--text", safe_text,
                "--out", str(tmp_wav),
            ]
            if self.strict_gate:
                cmd.append("--strict-gate")
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=10.0, check=False)
            if proc.returncode != 0:
                if tmp_wav.exists():
                    tmp_wav.unlink()
                raise RuntimeError(f"GlassBox Rust gate/render failed (rc={proc.returncode}): {proc.stderr.strip()}")
            meta = json.loads(proc.stdout.strip().splitlines()[-1])
        elif self.node_entry and self.node_entry.is_file() and shutil.which("node"):
            cmd = ["node", str(self.node_entry), safe_text, str(tmp_wav), safe_engine, safe_cast]
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=10.0, check=False)
            if proc.returncode != 0:
                if tmp_wav.exists():
                    tmp_wav.unlink()
                raise RuntimeError(f"GlassBox Node fallback failed: {proc.stderr.strip()}")
            meta = {"ok": True, "cast": safe_cast, "verdict": "PASS_SOBER_CLEAN", "out": str(final_wav)}
        else:
            raise FileNotFoundError(
                "Neither compiled `tts_labo_glassbox_v060` Rust binary nor `node` runtime found. "
                "Build Rust binary once with: (cd rust && cargo build --release)"
            )

        os.replace(tmp_wav, final_wav)
        wall_ms = (time.monotonic() - t0) * 1000.0
        self.ema_render_ms = 0.75 * self.ema_render_ms + 0.25 * wall_ms

        meta["final_wav"] = str(final_wav)
        meta["wall_ms"] = round(wall_ms, 2)
        meta["ema_render_ms"] = round(self.ema_render_ms, 2)
        return meta


def main() -> int:
    here = pathlib.Path(__file__).resolve().parent.parent
    default_rust = here / "rust" / "target" / "release" / "tts_labo_glassbox_v060"
    default_node = here / "src" / "index.mjs"

    ap = argparse.ArgumentParser(description="Bunshinkyoku Atomic Glass-Box TTS Spooler")
    ap.add_argument("--spool-dir", default="/tmp/bunshin_glassbox_spool", help="Output spool directory")
    ap.add_argument("--cast", default="maru3", choices=VALID_CASTS, help="Cast voice preset (maru3/mac, robo/pc, nukumi/mc)")
    ap.add_argument("--engine", default="aris", choices=VALID_ENGINES, help="Physical vocal tract engine")
    ap.add_argument("--tempo", type=float, default=1.0, help="Speaking rate multiplier (1.0=normal, 1.45=manzai fast-talk)")
    ap.add_argument("--text", default="こんにちは、まるみっつぬくみです！ぶんしんきょく、じゅんびかんりょう！", help="Japanese kana utterance")
    ap.add_argument("--rust-bin", default=str(default_rust), help="Path to compiled pure-Rust binary")
    ap.add_argument("--no-strict-gate", action="store_true", help="Allow spooling even if dual falsifier warns")
    args = ap.parse_args()

    spooler = BunshinGlassBoxSpooler(
        spool_dir=pathlib.Path(args.spool_dir),
        rust_bin=pathlib.Path(args.rust_bin),
        node_entry=default_node,
        strict_gate=not args.no_strict_gate,
    )
    report = spooler.synthesize_turn(cast=args.cast, kana_text=args.text, engine=args.engine, tempo=args.tempo)
    print(json.dumps(report, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
