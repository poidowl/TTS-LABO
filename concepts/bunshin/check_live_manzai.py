#!/usr/bin/env python3
"""check_live_manzai.py — Zero-permission M1 /tmp Live Broadcast & Manzai Coding Inspector.

Reads the shared `/tmp` mirrors exported by `Nice_boat_period` (`minimal` branch):
  - `/tmp/nice_boat_sync_status.json`       (written every 120s by `auto_sync_minimal.sh`)
  - `/tmp/nice_boat_live_snapshot.json`     (written every 120s by `publish_live_gist.py`, sanitized)
  - `/tmp/nice_boat_manzai_heartbeat.json`  (written every 10s & per coop turn by `manzai_loop.py`)
  - `/tmp/mini_bunshinkyoku_*.pcm`          (live audio FIFO pipes owned by running `mini_bunshinkyoku`)

Works inside any Gemini sandbox folder (e.g. `TTS-LABO`, `yata`, `chigo`, `rowots`) with
zero network calls, zero `/bin/ps` requirement, and zero secrets exposed.
"""
from __future__ import annotations

import argparse
import datetime
import glob
import json
import os
import re
import sys
import time
from pathlib import Path

SYNC_PATH = Path(os.environ.get("NICE_BOAT_TMP_SYNC_STATUS", "/tmp/nice_boat_sync_status.json"))
SNAP_PATH = Path(os.environ.get("NICE_BOAT_TMP_SNAPSHOT", "/tmp/nice_boat_live_snapshot.json"))
BEAT_PATH = Path(os.environ.get("NICE_BOAT_TMP_HEARTBEAT", "/tmp/nice_boat_manzai_heartbeat.json"))


def _load_json(path: Path) -> dict | None:
    if not path.is_file():
        return None
    try:
        obj = json.loads(path.read_text(encoding="utf-8", errors="replace"))
        return obj if isinstance(obj, dict) else None
    except (OSError, ValueError):
        return None


def _detect_live_pcm_fifos() -> list[dict]:
    out = []
    now = time.time()
    for fp in sorted(glob.glob("/tmp/mini_bunshinkyoku_*.pcm")):
        try:
            st = os.stat(fp)
            m = re.search(r"mini_bunshinkyoku_(\d+)_(\d+)\.pcm$", fp)
            pid = int(m.group(1)) if m else None
            out.append({
                "path": fp,
                "pid": pid,
                "mtime_iso": datetime.datetime.fromtimestamp(st.st_mtime).astimezone().isoformat(timespec="seconds"),
                "age_sec": round(max(0.0, now - st.st_mtime), 1),
            })
        except OSError:
            continue
    return out


def collect_report() -> dict:
    return {
        "checked_at": datetime.datetime.now().astimezone().isoformat(timespec="seconds"),
        "live_pcm_fifos": _detect_live_pcm_fifos(),
        "sync_status": _load_json(SYNC_PATH),
        "manzai_heartbeat": _load_json(BEAT_PATH),
        "live_snapshot": _load_json(SNAP_PATH),
    }


def print_human(rep: dict) -> None:
    print(f"=== 文心局 Live Broadcast & 漫才コーディング 稼働診断 ({rep['checked_at']}) ===")
    fifos = rep["live_pcm_fifos"]
    if fifos:
        for f in fifos:
            print(f"[AIR FIFO]  稼働検出: {f['path']} (PID={f['pid']}, 最終更新={f['mtime_iso']})")
    else:
        print("[AIR FIFO]  /tmp/mini_bunshinkyoku_*.pcm 未検出")

    sync = rep["sync_status"]
    if sync:
        print(
            f"[AUTO SYNC] state={sync.get('state')} | deployed={str(sync.get('deployed_sha') or '')[:12]} "
            f"| head={str(sync.get('head_sha') or '')[:12]} | detail={sync.get('detail')} ({sync.get('iso')})"
        )
    else:
        print(f"[AUTO SYNC] {SYNC_PATH} 未生成（Nice_boat_period 側へ nice_boat_live_visibility.patch 適用で有効化）")

    beat = rep["manzai_heartbeat"]
    if beat:
        age_s = round(max(0.0, time.time() - (beat.get("ts_ms", 0) / 1000.0)), 1) if beat.get("ts_ms") else "?"
        coop = beat.get("coop") or {}
        print(
            f"[MANZAI]    PID={beat.get('pid')} (更新 {age_s}s前) | mode={beat.get('talk_mode')} "
            f"| round={beat.get('round')} | deployed={beat.get('deployed_sha') or '?'} | down={beat.get('brains_down')}"
        )
        print(
            f"[COOP LIVE] coop_on={coop.get('coop_on')} (only={coop.get('coop_only')}) | "
            f"作品#{coop.get('piece_n')} phase={coop.get('phase')} coder={coop.get('coder')} "
            f"turn={coop.get('turn')}/{coop.get('cap')} lines={coop.get('code_lines')}/{coop.get('line_target')}"
        )
        if coop.get("title_ja"):
            print(f"            お題: {coop.get('title_ja')}")
        if coop.get("last_coop_result"):
            print(f"            直近結果: {coop.get('last_coop_result')}")
    else:
        print(f"[MANZAI]    {BEAT_PATH} 未生成（パッチ適用後 10 秒以内に自動出力）")

    snap = rep["live_snapshot"]
    if snap:
        procs = ", ".join(f"{p.get('name')}(PID={p.get('pid')},{p.get('etime')})" for p in (snap.get("processes") or []))
        print(f"[SNAPSHOT]  updated={snap.get('updated_at_jst')} | git_head={snap.get('git_head')} | procs=[{procs}]")
        c = snap.get("coop") or {}
        if c:
            print(
                f"            coop piece=#{c.get('n')} phase={c.get('phase')} turn={c.get('turn')} "
                f"lines={c.get('code_lines')}/{c.get('line_target')} broken={c.get('browser_broken')} "
                f"title={c.get('title_ja') or c.get('theme')}"
            )


def main() -> int:
    ap = argparse.ArgumentParser(description="Inspect live Nice_boat_period & Manzai Coding state via /tmp mirrors")
    ap.add_argument("--json", action="store_true", help="Output raw JSON report")
    args = ap.parse_args()
    rep = collect_report()
    if args.json:
        print(json.dumps(rep, ensure_ascii=False, indent=2))
    else:
        print_human(rep)
    return 0


if __name__ == "__main__":
    sys.exit(main())
