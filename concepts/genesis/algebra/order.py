"""Exchange the middle vowels keeping the prefix, suffix and pitch fixed."""

import numpy as np
from algebra import ENV, VOWELS, Affine, context
from learn import contact


def swap(model, a="a", b="u"):
    """Predict the suffix difference without evaluating either trajectory.

    Only the carry term is affine here. The separate 'full' probe also uses
    neighbouring phone effects, so it may depart from this calculation.
    """
    if a not in VOWELS or b not in VOWELS:
        raise ValueError("Choose two vowels")
    mem = model["A"]["memory"]["vow"]["k"]
    targets = model["A"]["targets"]
    x, y = (np.asarray(targets[v])[-1, ENV] for v in (a, b))
    coeff = (1.0 - mem[-1]) ** 2
    pred = np.outer(mem, coeff * (y - x))
    forward = Affine.toward(x, mem[-1]).then(Affine.toward(y, mem[-1]))
    reverse = Affine.toward(y, mem[-1]).then(Affine.toward(x, mem[-1]))
    start = np.asarray(targets["e"])[-1, ENV]
    observed = np.array(
        [
            Affine.toward(np.array(t)[ENV], k)(forward(start))
            - Affine.toward(np.array(t)[ENV], k)(reverse(start))
            for t, k in zip(targets["i"], mem, strict=True)
        ]
    )
    err = float(np.max(np.abs(observed - pred)))

    def path(s1, s2, mode):
        rows = []
        prev = None
        for e in context([dict(symbol=s) for s in ["e", s1, s2, "i"]]):
            law, _ = contact(model["A"], e, prev, mode)
            prev = law[-1]
            rows.append(law[:, ENV])
        return np.stack(rows)

    result = dict(a=a, b=b, retention=mem, estimate=pred.tolist(), composition_error=err)
    for label, mode in [("without", "phone"), ("memory", "carry"), ("neighbors", "full")]:
        delta = path(a, b, mode) - path(b, a, mode)
        if label == "memory":
            np.testing.assert_allclose(delta[-1], pred, atol=1.0e-10)
        result[label] = dict(
            prefix_db=float(abs(delta[0, :, 2:86]).mean()),
            suffix_db=abs(delta[-1, :, 2:86]).mean(axis=1).tolist(),
        )
    return result


def order_summary(model):
    return [swap(model, a, b) for i, a in enumerate("aiueo") for b in "aiueo"[i + 1 :]]
