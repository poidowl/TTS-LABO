from features import features
from mixtures import *
from pathlib import Path
import time

t = time.time()
pack = load("../mix-motion.npz")
m = model_of(pack)
refs = read("train/phones.json")
Path("more").mkdir(exist_ok=True)
samples = []
for i, k in enumerate(sorted(refs)):
    dest = Path("more", f"{i}.npz")
    if not dest.exists():
        np.savez(dest, **features(Path("train/wavs") / k))
    f = load(dest)
    samples.append(align(m, mixcost(f, pack) / 6, refs[k], f["level"]))
    if (i + 1) % 200 == 0:
        print(i + 1, round(time.time() - t, 2), flush=True)
Path("extra.json").write_text(json.dumps(samples))
