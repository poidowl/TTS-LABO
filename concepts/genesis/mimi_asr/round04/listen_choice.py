"""Choose the tested accuracy criterion using the fitted MIMI model arrays."""

from listen4 import *


def load_choice(name):
    if name not in ("hits", "R4"):
        raise ValueError(name)
    packs, best, pars = load4()
    if name == "hits":
        selected = read("hits-selected.json")
        if selected["weights"] != best["weights"]:
            raise ValueError(
                "Only valid for the shared acoustic weights in the recorded experiment."
            )
        pars = settings(model_of(packs["large"]), *selected["par"])
        best = selected
    return packs, best, pars


if __name__ == "__main__":
    print(json.dumps(listen(Path(sys.argv[2]), load_choice(sys.argv[1]))))
