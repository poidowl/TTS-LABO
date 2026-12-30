"""Can flanks distinguish two different, equally long, masked phones?"""

from collections import defaultdict

import numpy as np

from mask19 import DIRECT, groups, summarize


def specific(train, z, test, x, spans, drops):
    # Conditional comparison within the same flank pair and the SAME hidden length.
    # Compare to another sample of a different named phone in a different utterance.
    g = groups(train)
    sets = defaultdict(list)
    for j, (clip, pos, pair, p) in enumerate(test):
        if p != DIRECT and (pair, p) in g:
            sets[pair, spans[clip, pos]].append(j)
    cases = []
    for indices in sets.values():
        for i in indices:
            clip, j, pair, p = test[i]
            others = [k for k in indices if test[k][0] != clip and test[k][-1] != p]
            if others:
                cases.append((i, others))
    out = {}
    for idx, side, name in [
        (0, slice(None), "both"),
        (0, 0, "left"),
        (0, 1, "right"),
        (1, slice(None), "guard10"),
    ]:
        t = z[:, idx, side].reshape(len(z), -1)
        u = x[:, idx, side].reshape(len(x), -1)
        # Pooled within-flank, within-phone scatter for a common metric.
        means = {key: t[ids].mean(0) for key, ids in g.items() if key[1] != DIRECT}
        v = np.vstack([t[g[key]] - means[key] for key in means])
        cov = v.T @ v / len(v)
        inv = np.linalg.inv(
            cov + 0.2 * np.diag(np.diag(cov)) + 1e-6 * np.eye(t.shape[1])
        )
        all_scores = defaultdict(list)
        for i, others in cases:
            clip, j, pair, p = test[i]
            w = np.stack([means[pair, p] - means[pair, test[k][-1]] for k in others])
            margins = np.sum(((u[i] - u[others]) @ inv) * w, axis=1)
            hit = np.mean((margins > 0) + 0.5 * (margins == 0))
            all_scores["all"].append(hit)
            if (clip, j) in drops:
                all_scores["dropped"].append(hit)
        out[name] = {k: summarize(v) for k, v in all_scores.items()}
    return out
