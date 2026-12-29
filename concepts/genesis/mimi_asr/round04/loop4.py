from mixtures import *
import phone_lm, ctypes, tempfile, subprocess, hashlib, functools
from features import features
from pathlib import Path

DEV = ["dev", "multi", "cvdev"]
OLD = ["j3", "cv3", "v3"]


def panel(g):
    return Path("../accuracy4-fresh", g) if g in ("cv4", "cvdev") else Path("..", g)


def split(g):
    return sorted((panel(g) / "wavs").glob("*.wav"))


def data(g):
    for i, path in enumerate(split(g)):
        if g in ("cv4", "cvdev"):
            f = features(path)
        else:
            f = load(f"../feat/{g}/{i}.npz")
        assert f["signature"] == hashlib.sha256(path.read_bytes()).hexdigest()
        yield f


def refs(g):
    q = read(panel(g) / "phones.json")
    assert list(sorted(q)) == [p.name for p in split(g)]
    return [
        [
            s.lower() if s in ("I", "U") else s
            for s in q[p.name]
            if s not in ("_", "sil", "pau")
        ]
        for p in split(g)
    ]


def path_model(name):
    return Path("large.npz") if name == "large" else Path("..", "mix-" + name + ".npz")


def lm0():
    from fit import samples

    files, seg = samples()
    seg[480:] = read("../align.json")
    m = load(path_model("motion"))
    return phone_lm.learn(seg, m["labels"])


@functools.lru_cache(maxsize=1)
def lib():
    source = Path(__file__).resolve().with_name("pair.cpp")
    with tempfile.TemporaryDirectory() as tmp:
        out = str(Path(tmp) / "pair.so")
        subprocess.run(
            ["c++", "-std=c++17", "-O3", "-fPIC", "-shared", str(source), "-o", out],
            check=True,
        )
        fn = ctypes.CDLL(out).pairdp
    real = np.ctypeslib.ndpointer(dtype=np.float64, flags="C_CONTIGUOUS")
    fn.argtypes = (
        [ctypes.c_int] * 4
        + [real] * 3
        + [np.ctypeslib.ndpointer(dtype=np.int32, flags="C_CONTIGUOUS")]
    )
    fn.restype = ctypes.c_int
    return fn


def decode(m, c):
    n, M, _ = c.shape
    d = m.durations
    assert (
        m.transitions.shape == (M, M)
        and d.shape == (len(d), M)
        and c.shape == (n, M, 3)
    )
    rev = np.empty(n, "i")
    s = lib()(
        n,
        M,
        len(d),
        m.labels.index("_"),
        *[np.ascontiguousarray(t, dtype="d") for t in [c, d, m.transitions]],
        rev,
    )
    if s < 0:
        raise ArithmeticError("unreachable")
    return [m.labels[j] for j in rev[:s][::-1]]


def settings(m, T=6, bias=0, scale=1.0, dur=1.0, tri=0.0):
    d = m.durations.copy() * dur
    d[:, m.labels.index("_")] = m.durations[:, m.labels.index("_")]
    d += bias
    d[:, m.labels.index("_")] -= bias
    return replace(m, transitions=m.transitions * scale, durations=d), T, scale, tri


def emit(c):
    c = c.astype("d")
    return c - c.min(axis=(1, 2), keepdims=True)


def decide(C, conf, lm=None):
    m, T, scale, tri = conf
    if C is None:
        return []
    if tri:
        return phone_lm.decode3(m, C / T, lm * scale, tri)
    return decode(m, C / T)


def low(f):
    return np.ptp(np.quantile(f["db"], [0.1, 0.9])) < 6


def devcache(names):
    P = {x: load(path_model(x)) for x in names}
    out = {x: [] for x in names}
    for g in DEV:
        for f in data(g):
            for k, p in P.items():
                out[k].append(emit(mixcost(f, p)) if not low(f) else None)
    for k in names:
        assert all(x is not None for x in out[k])
        np.savez(k + "-dev.npz", *out[k])


def costs(k):
    v = load(k + "-dev.npz")
    return [v["arr_" + str(i)] for i in range(len(v))]


if __name__ == "__main__":
    devcache(sys.argv[1:])
