"""Masked slot without a two-alternative prompt. Left and right names and edges are supplied."""

from collections import Counter, defaultdict

import numpy as np

from mask19 import DIRECT, groups


def classify(train, z, test, x, drops):
    g = groups(train)
    vocab = defaultdict(list)
    for pair, p in g:
        vocab[pair].append(p)
    results = {}
    for gap in (0, 1):
        xx = z[:, gap].reshape(len(z), -1)
        u = x[:, gap].reshape(len(x), -1)
        mu = {k: xx[v].mean(0) for k, v in g.items()}
        resid = np.vstack([xx[v] - mu[k] for k, v in g.items()])
        cov = resid.T @ resid / len(resid)
        inv = np.linalg.inv(
            cov + 0.2 * np.diag(np.diag(cov)) + 1e-6 * np.eye(xx.shape[1])
        )
        n = Counter()
        for i, (clip, j, pair, p) in enumerate(test):
            labels = vocab.get(pair, [])
            if DIRECT not in labels or len(labels) < 2:
                continue
            # Keep also cases where training has never seen the answer here.
            freq = np.array([len(g[pair, k]) for k in labels])
            delta = np.stack([u[i] - mu[pair, k] for k in labels])
            cost = 0.5 * np.sum((delta @ inv) * delta, axis=1) - np.log(freq)
            choice = labels[cost.argmin()]
            majority = labels[freq.argmax()]
            key = "direct" if p == DIRECT else "hidden"
            for name in (
                [key, "dropped"] if p != DIRECT and (clip, j) in drops else [key]
            ):
                n[name] += 1
                n[name + "_prior"] += int(majority == p)
                n[name + "_seen"] += int(p in labels)
                n[name + "_hit"] += int(choice == p)
                n[name + "_empty"] += int(choice == DIRECT)
                n[name + "_choices"] += len(labels)
        results["guard10" if gap else "both"] = dict(n)
    return results
