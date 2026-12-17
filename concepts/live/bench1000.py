"""One local shard, fixed private inputs. Only numeric summaries leave the host."""
import fcntl
import hashlib
import json
import math
import os
from pathlib import Path
import subprocess
import sys

PINS = {
    "local.py": "172a612689ca318bde105e377ce88f94701baaf8a2ba4750a5272b6c3628fa04",
    "cases.txt": "faad644ec57a478fdb74520687e3334d25929e07c812d9352aa773babeff1b20",
    "dsp.cjs": "025cbab4b919c8991e7616de8499a76066028a2e700b20080afc1d66e66ab360",
    "spark.cjs": "5f9b475ef07bdaad8ccd704ef47193841d8a5808739641e0182298ecec66faa0",
    "speak.cjs": "536f74ea36dd804c2b021d1241bb5708c0954285400458cb874eff9ca2abccf0",
}


def summarize(rows):
    valid = [r for r in rows if "error" not in r]
    report = {"count": len(rows), "failed": len(rows)-len(valid),
              "first_errors": [r["id"] for r in rows if "error" in r][:10]}
    for key in ("spectrum", "jump", "ratio", "gap_ms"):
        baseline = int(key == "ratio")
        ranked = sorted(valid, key=lambda r: -abs(r[key]-baseline))
        report[key] = [[r["id"], round(r[key], 5)] for r in ranked[:10]]
    print(json.dumps(report, separators=(",", ":")))


def run(host):
    os.umask(0o077)
    if host == "m6" and sys.platform == "darwin":
        root, start, name = Path.home()/"nukumi-private", 0, "m6"
    elif host == "galleria" and sys.platform == "linux":
        root, start, name = Path("/dev/shm/nukumi-private"), 500, "pc"
        if not os.path.ismount("/dev/shm") or root.resolve() != root:
            return "ram_path_required"
    else:
        return "host_mismatch"
    pilot = root/"pilot"
    if not (pilot/"local.py").is_file():
        return "private_pack_missing"
    for file, digest in PINS.items():
        if hashlib.sha256((pilot/file).read_bytes()).hexdigest() != digest:
            return "pack_version_mismatch"
    lock = (root/".bench1000.lock").open("a")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        return "busy"
    active = subprocess.check_output(["ps","-ax","-o","command="], text=True)
    if any("pilot/local.py " in line or "python local.py " in line for line in active.splitlines()):
        return "external_run_detected"
    path = root/(name+".jsonl")
    rows = []
    if path.exists():
        rows = [json.loads(line) for line in path.read_text().splitlines()]
        if [r["id"] for r in rows] != list(range(start, start+500)):
            return "existing_partial_preserved"
    else:
        env = dict(os.environ, OMP_NUM_THREADS="1", OPENBLAS_NUM_THREADS="1",
                   VECLIB_MAXIMUM_THREADS="1", PYTHONDONTWRITEBYTECODE="1")
        python = sys.executable
        for venv in (root/".venv", root/"venv"):
            if (venv/"bin/python3").is_file():
                python = str(venv/"bin/python3")
                break
        def invoke(a,b,log):
            return subprocess.run([python,"-B","pilot/local.py",str(a),str(b)],
                                  cwd=root, env=env, stdout=log, stderr=subprocess.DEVNULL)
        probe = subprocess.run([python,"-B","pilot/local.py",str(start),str(start+1)],
                               cwd=root, env=env, capture_output=True,timeout=120)
        if probe.returncode or "error" in json.loads(probe.stdout):
            return "local_probe_failed"
        with path.open("xb") as log:
            log.write(probe.stdout)
            log.flush()
            result = invoke(start+1,start+500,log)
        rows = [json.loads(line) for line in path.read_text().splitlines()]
        if result.returncode or [r["id"] for r in rows] != list(range(start,start+500)):
            return "partial_preserved"
    if any(not all(math.isfinite(r[k]) for k in ("spectrum","jump","gap_ms","ratio"))
           for r in rows if "error" not in r):
        return "invalid_metrics"
    summarize(rows)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(run(sys.argv[1]))
    except Exception as err:
        sys.exit(type(err).__name__)
