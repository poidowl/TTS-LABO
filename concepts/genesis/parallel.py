"""Offline Genesis research. Run with the same private pack as say.py."""
import argparse
import html
import json
import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import tempfile
import wave

from lab_plan import plan
from lab_rules import DEFAULT, ROLES, controls, costs, metrics, program, shade, timing

TEAMS = "ABCDE"


def render(mx, bank, lines, guides, recipe, directory):
    directory.mkdir(mode=0o700)
    rules = {key: program(key, expr) for key, expr in recipe.items()}
    unit, join = costs(mx, rules)
    if recipe['A'] == DEFAULT['A']:
        unit = mx.rank
    if recipe['B'] == DEFAULT['B']:
        join = None
    rows = []
    for i, line in enumerate(lines):
        trace = []
        adjusted = timing(line, rules["C"])
        guide = guides[i] if recipe["C"] == DEFAULT["C"] else None
        data, hits, total = mx.compile_line(bank, adjusted, trace, unit_cost=unit,
                                            join_cost=join, guide=guide)
        if not hits:
            raise ValueError("no matching units")
        data = shade(mx, data, rules["D"], rules["E"])
        pcm = mx.play(data)
        with wave.open(str(directory / f"{i}.wav"), "wb") as f:
            f.setparams((1, 2, 48000, 0, "NONE", "NONE"))
            f.writeframes(mx.np.rint(pcm * 32767).astype("<i2").tobytes())
        (directory / f"{i}.koe").write_bytes(data)
        (directory / f"{i}.json").write_text(json.dumps(dict(selected=trace[::-1], hits=hits, total=total)))
        rows.append(dict(metrics=metrics(pcm), fallback=total-hits, samples=len(pcm),
                         controls=controls(pcm) if directory.name == "base" else []))
    return dict(name=directory.name, recipe=recipe, rows=rows)


def loss(item, judge):
    return sum(judge(**row["metrics"]) for row in item["rows"]) / len(item["rows"])


def audition(expr, base):
    judge = program("F", expr)
    gaps = []
    for row in base["rows"]:
        clean = judge(**row["metrics"])
        for bad in row["controls"]:
            degraded = judge(**bad)
            gaps.append((degraded-clean) / max(1e-6, abs(clean), abs(degraded)))
    return min(gaps)


def eligible(item, base):
    for row, original in zip(item["rows"], base["rows"]):
        if row["fallback"] > original["fallback"]:
            return False
        if not 0.8 <= row["samples"]/original["samples"] <= 1.2:
            return False
        if any(v > original["metrics"][k]*1.35 + 1e-6 for k, v in row["metrics"].items()):
            return False
    return True


def publish(folder, state):
    results = state["results"]
    ranked = sorted((v for v in results if v["eligible"] and v["name"] != "base"),
                    key=lambda v: v["loss"])
    cards = []
    featured = []
    for candidate in ranked:
        if candidate["rows"] not in [item["rows"] for item in featured]:
            featured.append(candidate)
        if len(featured) == 3:
            break
    for item in [results[0], *featured]:
        name = item["name"]
        audio = "".join(f'<p>{html.escape(t)}</p><audio controls preload="none" src="{name}/{i}.wav"></audio>'
                        for i, t in enumerate(state["texts"]))
        cards.append(f'<article><h2>{name}　損失 {item["loss"]:.3f}</h2>{audio}'
                     f'<pre>{html.escape(json.dumps(item["recipe"], indent=2))}</pre></article>')
    log = []
    for entry in reversed(state["rounds"]):
        log.append(f'<h3>第{entry["index"]}周</h3>')
        for key, p in entry["plans"].items():
            msg = f'{key} {ROLES[key][0]} ／ {p["source"]} ／ {p["why"]} ／ {p["expr"]}'
            log.append(f'<p>{html.escape(msg)}</p>')
        log.append("<p>再合成　" + " × ".join(entry["combined"]) + "</p>")
        for row in entry["scores"]:
            msg = f'{row["name"]}　{row["loss"]:.3f}　' + ("比較対象" if row["eligible"] else "保留")
            links = " ".join(f'<a href="{row["name"]}/{i}.wav">試聴{i+1}</a>'
                             for i in range(len(state["texts"])))
            log.append(f'<p>{msg}　{links}</p>')
        log.append('<pre>' + html.escape(json.dumps(entry["evaluation"], ensure_ascii=False)) + '</pre>')
        log.extend('<p>' + html.escape(e) + '</p>' for e in entry["errors"])
    page = f"""<!doctype html><html lang="ja"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>ぬくみの並列実験</title><style>
    body{{margin:2em auto;padding:0 16px;max-width:900px;background:#f5f2eb;color:#213938;font:16px/1.6 system-ui}}
    article{{background:white;padding:16px;border-radius:18px;margin:15px 0}}
    pre,p{{white-space:pre-wrap;overflow-wrap:anywhere}}audio{{width:100%}}</style>
    <h1>ぬくみの並列実験</h1><p>{html.escape(state["goal"])} ／ {len(state["rounds"])}周</p>
    <p>基準と候補上位3件。固定の音響損失が小さい順。耳での確認が必要です。</p>
    {''.join(cards)}<h2>仮説・再合成・採点実験</h2>{''.join(log)}
    <a href="results.json">全試行と判定</a></html>"""
    for name, content in (("results.json", json.dumps(state, ensure_ascii=False, allow_nan=False)),
                          ("index.html", page)):
        tmp = folder / (name + ".tmp")
        tmp.write_text(content, encoding="utf8")
        tmp.replace(folder / name)


def research(mx, bank, lines, args, folder):
    fixed = program("F", DEFAULT["F"])
    seed = {k: DEFAULT[k] for k in TEAMS}
    guides = [mx.pilot_guide(line) for line in lines]
    base = render(mx, bank, lines, guides, seed, folder / "base")
    base.update(loss=loss(base, fixed), eligible=True)
    state = dict(texts=args.text, goal=args.goal, model=args.model, results=[base], rounds=[])
    publish(folder, state)
    winners = dict.fromkeys(TEAMS, base)
    seen = {key: {expr} for key, expr in DEFAULT.items()}
    judge_expr = DEFAULT["F"]
    margin = audition(judge_expr, base)
    with ThreadPoolExecutor(max_workers=args.jobs) as pool:
        for n in range(1, args.rounds+1):
            history = dict(goal=args.goal, baseline=[r["metrics"] for r in base["rows"]],
                           parents={k: v["recipe"][k] for k, v in winners.items()},
                           judge=judge_expr, recent=state["rounds"][-2:])
            proposals, error = plan(args, history, n, seen)
            entry = dict(index=n, plans=proposals, errors=[error] if error else [], scores=[])
            state["rounds"].append(entry)
            pending = {}
            for key in TEAMS:
                recipe = dict(seed, **{key: proposals[key]["expr"]})
                pending[key] = pool.submit(render, mx, bank, lines, guides, recipe, folder / f"{n}-{key}")
            try:
                expr = proposals["F"]["expr"]
                gap = audition(expr, base)
                if gap > max(0, margin):
                    judge_expr, margin = expr, gap
                entry["evaluation"] = dict(min_gap=gap, judge=judge_expr)
            except Exception as exc:
                entry["errors"].append(f"F: {exc}")
                entry["evaluation"] = dict(judge=judge_expr)
            judge = program("F", judge_expr)

            def collect(key, job):
                try:
                    item = job.result()
                    item.update(loss=loss(item, fixed), eligible=eligible(item, base))
                    try:
                        item["experimental_loss"] = loss(item, judge)
                    except (ArithmeticError, ValueError):
                        item["experimental_loss"] = None
                    state["results"].append(item)
                    summary = {k: item[k] for k in ("name", "loss", "eligible", "experimental_loss")}
                    summary["metrics"] = [row["metrics"] for row in item["rows"]]
                    entry["scores"].append(summary)
                    if key in winners and item["eligible"] and item["loss"] < winners[key]["loss"] - 1e-6:
                        winners[key] = item
                except Exception as exc:
                    entry["errors"].append(f"{key}: {exc}")

            for key, future in pending.items():
                collect(key, future)
            entry["winners"] = {k: v["name"] for k, v in winners.items()}
            chosen = [k for k in TEAMS if winners[k] is not base]
            # Even if no two lanes won, test the best viable pair for interactions.
            if len(chosen) < 2:
                viable = [s for s in entry["scores"] if s["eligible"]]
                chosen = [s["name"].split("-")[1] for s in sorted(viable, key=lambda s: s["loss"])[:2]]
                mixed = {**seed, **{k: proposals[k]["expr"] for k in chosen}}
            else:
                mixed = {k: winners[k]["recipe"][k] for k in TEAMS}
            entry["combined"] = chosen if len(chosen) >= 2 else []
            if len(chosen) >= 2:
                entry["mix_recipe"] = mixed
                collect("mix", pool.submit(render, mx, bank, lines, guides, mixed, folder / f"{n}-mix"))
            publish(folder, state)
            print(n, entry["winners"], entry["errors"], flush=True)
    return state


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--text", action="append")
    parser.add_argument("--goal", default="ぬくみの声を保ちつつ、継ぎ目の硬さとブザー感を減らす")
    parser.add_argument("--rounds", type=int, default=3)
    parser.add_argument("--jobs", type=int, default=2)
    parser.add_argument("--model", default="")
    parser.add_argument("--endpoint", default="http://127.0.0.1:11434/v1/chat/completions")
    args = parser.parse_args()
    args.text = args.text or ["あのね、まるいおつきさま。", "今夜の一曲は、だれのリクエストかな？"]
    if not 1 <= args.jobs <= 5 or not 1 <= args.rounds <= 300:
        parser.error("jobs 1..5, rounds 1..300")
    if any(not t.strip() or len(t) > 140 for t in args.text):
        parser.error("use short lines")
    root = Path(os.environ["NUKUMI_PRIVATE_VOICE_DIR"]).resolve()
    if root.is_relative_to(Path(__file__).resolve().parents[2]):
        parser.error("private root must be outside checkout")
    import say
    mx = say.mx
    bank = say.load_bank(root, (mx.pilot / "cases.txt").read_text().splitlines())
    engine = mx.ak.Engine()
    lines = [mx.ak.rows(engine.create_audio_query(t, 69).accent_phrases) for t in args.text]
    folder = Path(tempfile.mkdtemp(prefix="parallel-", dir=root))
    print(folder / "index.html", flush=True)
    state = research(mx, bank, lines, args, folder)
    if len(state["results"]) == 1:
        raise SystemExit("All candidate renders failed")


if __name__ == "__main__":
    main()
