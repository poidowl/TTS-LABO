"""Listen with the selected R4 method using only audio and fitted arrays."""

from loop4 import *
import resource


def load4():
    conf = read("freeze.json")
    best = conf["config"]["R4"]
    packs = {k: load(path_model(k)) for k in best["weights"]}
    for k in packs:
        assert (
            hashlib.sha256(path_model(k).read_bytes()).hexdigest() == conf["models"][k]
        )
    return packs, best, settings(model_of(packs["large"]), *best["par"])


def listen(path, loaded):
    packs, best, pars = loaded
    f = features(path)
    if low(f):
        return []
    cost = sum(emit(mixcost(f, packs[k])) * w for k, w in best["weights"].items())
    return decide(cost, pars, packs["large"]["lm"])


if __name__ == "__main__":
    compiled = load4()
    if sys.argv[1:] == ["--check"]:
        phone_lm._decoder()
        paths = split("cv4")
        start = time.monotonic()
        cpu = time.process_time()
        predicted = [listen(p, compiled) for p in paths]
        wall = time.monotonic() - start
        cpu = time.process_time() - cpu
        assert predicted == [r["R4"] for r in read("preds/cv4.json")]
        print(
            len(paths),
            wall,
            cpu,
            resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024,
        )
    else:
        print(json.dumps(listen(Path(sys.argv[1]), compiled)))
