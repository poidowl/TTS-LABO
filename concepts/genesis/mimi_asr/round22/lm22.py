"""Compact Sparse 5-Gram Discounted-Backoff Phone Suffix Automaton (Zero Word Dictionary).

Models phone-sequence phonotactics up to 5-grams (4-phone history suffix -> next phone)
with absolute discounting (modified Kneser-Ney interpolation), resetting history on `sil` (0).
Serialized sparsely into ~500-900 KB raw inside `.mimi22` with bit-exact Rust lookup.
"""

from __future__ import annotations

import math
import struct
from collections import Counter, defaultdict
from dataclasses import dataclass

import numpy as np


@dataclass
class PhoneLM5:
    """Sparse 5-gram phone suffix automaton (bit-exact mirror of Rust PhoneLM5)."""

    vocab_size: int                  # P (0 = sil)
    depth: int                       # max N-gram order (5 => max history len 4)
    bigram_nll: np.ndarray           # [P, P] f64 smoothed 2-gram fallback
    unigram_nll: np.ndarray          # [P] f64
    # Suffix states:
    #   state 0       = empty / post-sil history ()
    #   state 1..P-1  = 1-phone history (p,) for p = 1..P-1
    #   state P..N-1  = retained higher-order histories (len 2..depth-1)
    n_states: int
    backoff_state: np.ndarray        # [N] uint32
    backoff_nll: np.ndarray          # [N] float32: -log(alpha(s))
    last_phone: np.ndarray           # [N] uint8: last phone in suffix (0 for state 0)
    # Sparse interpolated NLL table for states >= P (and optionally all states):
    # For state s, entries [trans_off[s] .. trans_off[s+1]] store sorted (next_p, nll_f16)
    trans_off: np.ndarray            # [N + 1] uint32
    trans_p: np.ndarray              # [E] uint8 (sorted ascending per state)
    trans_nll: np.ndarray            # [E] float64 (quantized through f16 on save/load)
    # Child trie edges for O(log deg) advance(s, p):
    # For state s, edges [child_off[s] .. child_off[s+1]] store sorted (p, child_state)
    child_off: np.ndarray            # [N + 1] uint32
    child_p: np.ndarray              # [C] uint8
    child_s: np.ndarray              # [C] uint32

    def cost(self, state: int, next_p: int, use_high_order: bool = True) -> float:
        """Return -log P(next_p | state) with exact discounted backoff to 2-gram."""
        if not use_high_order or state < self.vocab_size:
            prev_p = int(self.last_phone[state]) if state < self.n_states else 0
            return float(self.bigram_nll[prev_p, next_p])
        cur = state
        acc = 0.0
        while cur >= self.vocab_size:
            lo = int(self.trans_off[cur])
            hi = int(self.trans_off[cur + 1])
            # Binary search in sorted trans_p[lo:hi]
            l, r = lo, hi
            while l < r:
                mid = (l + r) // 2
                mp = int(self.trans_p[mid])
                if mp < next_p:
                    l = mid + 1
                elif mp > next_p:
                    r = mid
                else:
                    return acc + float(self.trans_nll[mid])
            acc += float(self.backoff_nll[cur])
            cur = int(self.backoff_state[cur])
        prev_p = int(self.last_phone[cur])
        return acc + float(self.bigram_nll[prev_p, next_p])

    def advance(self, state: int, next_p: int, use_high_order: bool = True) -> int:
        """Return longest retained suffix state after emitting `next_p`."""
        if next_p == 0:
            return 0
        if not use_high_order:
            return next_p
        cur = state
        while True:
            lo = int(self.child_off[cur])
            hi = int(self.child_off[cur + 1])
            l, r = lo, hi
            while l < r:
                mid = (l + r) // 2
                mp = int(self.child_p[mid])
                if mp < next_p:
                    l = mid + 1
                elif mp > next_p:
                    r = mid
                else:
                    return int(self.child_s[mid])
            if cur == 0:
                return next_p
            cur = int(self.backoff_state[cur])

    def to_bytes(self) -> bytes:
        buf = bytearray()
        buf.extend(
            struct.pack(
                "<HHIIII",
                self.vocab_size,
                self.depth,
                self.n_states,
                len(self.trans_p),
                len(self.child_p),
                0,
            )
        )
        buf.extend(np.asarray(self.bigram_nll, dtype="<f2").tobytes())
        buf.extend(np.asarray(self.unigram_nll, dtype="<f2").tobytes())
        buf.extend(np.asarray(self.backoff_state, dtype="<u4").tobytes())
        buf.extend(np.asarray(self.backoff_nll, dtype="<f4").tobytes())
        buf.extend(np.asarray(self.last_phone, dtype="u1").tobytes())
        buf.extend(np.asarray(self.trans_off, dtype="<u4").tobytes())
        buf.extend(np.asarray(self.trans_p, dtype="u1").tobytes())
        buf.extend(np.asarray(self.trans_nll, dtype="<f2").tobytes())
        buf.extend(np.asarray(self.child_off, dtype="<u4").tobytes())
        buf.extend(np.asarray(self.child_p, dtype="u1").tobytes())
        buf.extend(np.asarray(self.child_s, dtype="<u4").tobytes())
        return bytes(buf)

    @classmethod
    def from_bytes(cls, data: bytes, offset: int = 0) -> tuple["PhoneLM5", int]:
        off = offset
        P, depth, n_st, n_tr, n_ch, _ = struct.unpack_from("<HHIIII", data, off)
        off += 20

        def take(dt: str, shape: tuple[int, ...], cast=None) -> np.ndarray:
            nonlocal off
            dtype = np.dtype(dt)
            n = int(np.prod(shape))
            arr = np.frombuffer(data, dtype=dtype, count=n, offset=off).reshape(shape).copy()
            off += n * dtype.itemsize
            return arr.astype(cast) if cast is not None else arr

        bigram_nll = take("<f2", (P, P), np.float64)
        unigram_nll = take("<f2", (P,), np.float64)
        backoff_state = take("<u4", (n_st,))
        backoff_nll = take("<f4", (n_st,))
        last_phone = take("u1", (n_st,))
        trans_off = take("<u4", (n_st + 1,))
        trans_p = take("u1", (n_tr,))
        trans_nll = take("<f2", (n_tr,), np.float64)
        child_off = take("<u4", (n_st + 1,))
        child_p = take("u1", (n_ch,))
        child_s = take("<u4", (n_ch,))
        return (
            cls(
                vocab_size=P,
                depth=depth,
                bigram_nll=bigram_nll,
                unigram_nll=unigram_nll,
                n_states=n_st,
                backoff_state=backoff_state,
                backoff_nll=backoff_nll,
                last_phone=last_phone,
                trans_off=trans_off,
                trans_p=trans_p,
                trans_nll=trans_nll,
                child_off=child_off,
                child_p=child_p,
                child_s=child_s,
            ),
            off,
        )


def fit_phone_lm5(
    sequences: list[list[int]],
    vocab_size: int,
    *,
    depth: int = 5,
    min_count_3: int = 2,
    min_count_4: int = 3,
    min_count_5: int = 4,
    discount: float = 0.80,
    seq_weights: list[float] | None = None,
) -> PhoneLM5:
    """Fit compact sparse 5-gram absolute-discounting phone suffix automaton.

    `sil` (id 0) resets the history context to empty `()`.
    `min_count_k` controls the minimum total support for retaining a (k-1)-phone history.
    """
    P = vocab_size
    max_hlen = depth - 1
    assert 2 <= depth <= 6

    unigram = np.full(P, 0.5, dtype=np.float64)
    bigram = np.full((P, P), 0.25, dtype=np.float64)

    # Raw integer counts for histories of length 2..max_hlen
    # (use raw occurrence counts for threshold filtering & weighted counts for probs)
    raw_hist_next: dict[tuple[int, ...], Counter[int]] = defaultdict(Counter)

    for idx_s, seq in enumerate(sequences):
        wt = float(seq_weights[idx_s]) if seq_weights is not None else 1.0
        # Pad sequence with leading and trailing silence transitions
        hist: list[int] = []
        prev = 0
        for p in seq:
            if p < 0 or p >= P:
                continue
            unigram[p] += wt
            bigram[prev, p] += wt
            if len(hist) >= 2:
                for hlen in range(2, min(len(hist), max_hlen) + 1):
                    raw_hist_next[tuple(hist[-hlen:])][p] += 1
            if p == 0:
                hist = []
            else:
                hist.append(p)
                if len(hist) > max_hlen:
                    hist = hist[-max_hlen:]
            prev = p
        if prev != 0:
            bigram[prev, 0] += wt
            if len(hist) >= 2:
                for hlen in range(2, min(len(hist), max_hlen) + 1):
                    raw_hist_next[tuple(hist[-hlen:])][0] += 1

    # Smoothed base 2-gram and 1-gram
    unigram_prob = unigram / unigram.sum()
    unigram_nll = -np.log(np.maximum(1e-9, unigram_prob))
    bigram_prob = bigram / bigram.sum(axis=1, keepdims=True)
    # Continuous silence-to-silence transition has 0 LM cost in segmental HSMM
    bigram_nll = -np.log(np.maximum(1e-9, bigram_prob))

    # Select retained higher-order history tuples (length 2..max_hlen) ensuring suffix closure!
    thresholds = {2: min_count_3, 3: min_count_4, 4: min_count_5, 5: min_count_5}
    retained_set: set[tuple[int, ...]] = set()
    for h_tup, cnts in raw_hist_next.items():
        tot = sum(cnts.values())
        if tot >= thresholds.get(len(h_tup), min_count_5):
            # Ensure all suffixes of length >= 2 are also retained
            for k in range(2, len(h_tup) + 1):
                retained_set.add(h_tup[-k:])

    # Assign deterministic state IDs:
    #   0: ()
    #   1..P-1: (p,)
    #   P..N-1: retained tuples sorted by (len, tuple) so backoff_state < state always!
    states_list: list[tuple[int, ...]] = [()] + [(p,) for p in range(1, P)] + sorted(
        retained_set, key=lambda t: (len(t), t)
    )
    h2s: dict[tuple[int, ...], int] = {h: i for i, h in enumerate(states_list)}
    n_states = len(states_list)

    backoff_state = np.zeros(n_states, dtype=np.uint32)
    backoff_nll = np.zeros(n_states, dtype=np.float32)
    last_phone = np.zeros(n_states, dtype=np.uint8)

    for s, h in enumerate(states_list):
        if len(h) == 0:
            last_phone[s] = 0
            backoff_state[s] = 0
        elif len(h) == 1:
            last_phone[s] = h[0]
            backoff_state[s] = 0
        else:
            last_phone[s] = h[-1]
            backoff_state[s] = h2s[h[1:]]

    # Compute interpolated probabilities bottom-up (increasing suffix length!)
    # Helper to query lower-order probability cleanly during build
    trans_probs_map: dict[int, dict[int, float]] = {}

    def query_prob(st: int, p: int) -> float:
        if st < P:
            return float(bigram_prob[int(last_phone[st]), p])
        mp = trans_probs_map.get(st)
        if mp is not None and p in mp:
            return mp[p]
        return float(math.exp(-float(backoff_nll[st]))) * query_prob(int(backoff_state[st]), p)

    trans_off = np.zeros(n_states + 1, dtype=np.uint32)
    trans_p_list: list[int] = []
    trans_nll_list: list[float] = []

    for s in range(n_states):
        trans_off[s] = len(trans_p_list)
        if s < P:
            continue
        h = states_list[s]
        cnts = raw_hist_next.get(h)
        if not cnts:
            backoff_nll[s] = 0.0
            continue
        tot = float(sum(cnts.values()))
        # Absolute discounting mass
        disc_sum = 0.0
        for c in cnts.values():
            disc_sum += min(discount, float(c) - 0.1)
        alpha = max(1e-4, min(0.999, disc_sum / tot))
        backoff_nll[s] = float(-math.log(alpha))
        bo_s = int(backoff_state[s])

        mp_s: dict[int, float] = {}
        for p in sorted(cnts.keys()):
            c = float(cnts[p])
            d_eff = min(discount, c - 0.1)
            p_bo = query_prob(bo_s, p)
            prob = max(1e-7, (c - d_eff) / tot + alpha * p_bo)
            mp_s[p] = prob
            trans_p_list.append(p)
            trans_nll_list.append(-math.log(prob))
        trans_probs_map[s] = mp_s
    trans_off[n_states] = len(trans_p_list)

    # Build child trie edges for O(log deg) advance(s, p)
    # State s has child (p -> s_child) whenever s_child's history equals states_list[s] + (p,)
    children: list[list[tuple[int, int]]] = [[] for _ in range(n_states)]
    for s in range(1, n_states):
        h = states_list[s]
        parent_s = h2s[h[:-1]]
        children[parent_s].append((h[-1], s))

    child_off = np.zeros(n_states + 1, dtype=np.uint32)
    child_p_list: list[int] = []
    child_s_list: list[int] = []
    for s in range(n_states):
        child_off[s] = len(child_p_list)
        for p, cs in sorted(children[s]):
            child_p_list.append(p)
            child_s_list.append(cs)
    child_off[n_states] = len(child_p_list)

    return PhoneLM5(
        vocab_size=P,
        depth=depth,
        bigram_nll=bigram_nll,
        unigram_nll=unigram_nll,
        n_states=n_states,
        backoff_state=backoff_state,
        backoff_nll=backoff_nll,
        last_phone=last_phone,
        trans_off=trans_off,
        trans_p=np.asarray(trans_p_list, dtype=np.uint8),
        trans_nll=np.asarray(trans_nll_list, dtype=np.float64),
        child_off=child_off,
        child_p=np.asarray(child_p_list, dtype=np.uint8),
        child_s=np.asarray(child_s_list, dtype=np.uint32),
    )
