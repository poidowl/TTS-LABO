"""Small numerical programs for Genesis experiments. No execution of model code."""
import ast
import math
import operator

import numpy as np

# Each program returns one scalar or a vector of the same shape as its inputs.
ROLES = {
    "A": ("素材コスト", "base left right duration pitch", 0, 200),
    "B": ("接続コスト", "cut jump", 0, 40),
    "C": ("モーラ長の倍率", "pitch first last position", 0.82, 1.18),
    "D": ("倍音ゲインdB", "khz level", -5, 5),
    "E": ("描画時の位相補正率", "khz drift", 0, 1),
    "F": ("小さい方がよい損失", "click rough edge", 0, 10000),
}
DEFAULT = dict(A="base", B="5*cut", C="1", D="0", E="0",
               F="click + rough + edge")
OPTIONS = {
    "A": ["base + pitch*5", "base + duration*0.4", "base + 2*right + left"],
    "B": ["5*cut + 4*jump", "9*cut + jump", "2*cut + 8*jump"],
    "C": ["1 + 0.08*last", "1 - 0.06*first + 0.04*last", "1 + 0.06*position"],
    "D": ["0.5*khz - 1", "1 - 0.4*khz", "2 - 0.4*abs(khz-3)"],
    "E": ["0.15", "0.4/(1+khz)", "0.2*abs(drift)"],
    "F": ["2*click + rough + edge", "click + 2*rough + edge", "click + rough + 2*edge"],
}
OPS = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul,
       ast.Div: operator.truediv}


def program(role, source):
    return formula(source, *ROLES[role][1:])


def formula(source, names, low, high):
    if not isinstance(source, str) or not 0 < len(source) <= 120:
        raise ValueError("expression length")
    tree = ast.parse(source.strip(), mode="eval")
    if len(list(ast.walk(tree))) > 48:
        raise ValueError("expression too complex")

    def build(node):
        if isinstance(node, ast.Name) and node.id in names.split():
            return lambda env: env[node.id]
        if isinstance(node, ast.Constant) and type(node.value) in (int, float) and abs(node.value) <= 200:
            return lambda env: float(node.value)
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
            child = build(node.operand)
            return lambda env: -child(env)
        if isinstance(node, ast.BinOp) and type(node.op) in OPS:
            left, right = build(node.left), build(node.right)
            return lambda env: OPS[type(node.op)](left(env), right(env))
        if (isinstance(node, ast.Call) and isinstance(node.func, ast.Name)
                and node.func.id == "abs" and len(node.args) == 1 and not node.keywords):
            child = build(node.args[0])
            return lambda env: abs(child(env))
        raise ValueError("unsupported expression")

    fn = build(tree.body)

    def bounded(**env):
        result = fn(env)
        if np.isscalar(result):
            if not math.isfinite(result):
                raise ValueError("non-finite rule")
            return max(low, min(high, result))
        if not np.isfinite(result).all():
            raise ValueError("non-finite rule")
        return np.clip(result, low, high)

    return bounded


def timing(line, rule):
    rows = [list(m) for m in line]
    for i, m in enumerate(rows):
        if m[2] != "pau":
            ratio = rule(pitch=m[5], first=int(m[6] == 0), last=int(m[6] == m[7]-1),
                         position=i / max(1, len(rows)-1))
            if ratio != 1:
                m[4] *= ratio
    return rows


def costs(mx, rules):
    def unit(u, ctx, n):
        (left, right, pitch, *_), _, a, b, _ = u
        return rules["A"](base=mx.rank(u, ctx, n), left=int(left != ctx[0]),
                          right=int(right != ctx[1]), duration=abs(b-a-n),
                          pitch=abs(pitch-ctx[2]))

    levels = {}

    def level(u, index):
        key = (id(u), index)
        if key not in levels:
            levels[key] = float(u[-1][index, 2:96:4].max()) / 40
        return levels[key]

    def join(v, u):
        cut = int(v[1] != u[1] or v[3] != u[2])
        old, new = level(v, -1), level(u, 0)
        return rules["B"](cut=cut, jump=abs(old-new))

    return unit, join


def shade(mx, data, gain, phase):
    # FS01: 24 (quarter-Hz uint16, 0.5 dB magnitude, phase byte) + residual.
    frames = mx.unpack(data).copy()
    freq = frames[:, :96:4].astype(float) + 256 * frames[:, 1:96:4].astype(float)
    mag = frames[:, 2:96:4]
    active = mag > 0
    delta = gain(khz=freq/4000, level=(mag.astype(float)-210)/2)
    mag[:] = np.where(active, np.clip(np.rint(mag + 2*delta), 1, 255), 0)
    # Track only stable slots. Do not carry phase across rests or partial swaps.
    angles = frames[:, 3:96:4]
    predicted = angles[:-1].astype(float) + (freq[:-1]+freq[1:]) * (256/800)
    drift = (predicted - angles[1:] + 128) % 256 - 128
    weight = phase(khz=freq[1:]/4000, drift=drift/128)
    stable = active[:-1] & active[1:] & (np.abs(np.diff(freq, axis=0)) < 100)
    angles[1:] = np.where(stable, np.rint(angles[1:] + weight*drift) % 256, angles[1:])
    return data[:16] + frames.tobytes()


def metrics(pcm):
    x = np.asarray(pcm, dtype=float)
    if len(x) < 960 or not np.isfinite(x).all() or x.std() < 1e-6:
        raise ValueError("invalid audio")
    x = x / x.std()
    env = np.sqrt(np.mean(x[:len(x)//480*480].reshape(-1, 480)**2, axis=1))
    return dict(click=float(np.max(np.abs(np.diff(x)))),
                rough=float(np.std(np.diff(x, n=2))*10),
                edge=float(np.mean(np.abs(np.diff(env)))*10))


def controls(pcm):
    click = pcm.copy()
    click[len(click)//2] += 24 * pcm.std()
    noise = pcm + np.random.default_rng(42).normal(0, pcm.std()*0.2, len(pcm))
    gated = pcm.copy()
    gated[(np.arange(len(pcm))//480) % 2 == 0] = 0
    return [metrics(x) for x in (click, noise, gated)]
