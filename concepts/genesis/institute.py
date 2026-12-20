"""Run independent, extensible Nukumi studies and bounded follow-ups."""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import html
import importlib.util
import json
import os
from pathlib import Path
import tempfile
from threading import Lock

import numpy as np

from lab_plan import chat
from lab_rules import formula
from research_data import LocalCTC, corpus, kana, prepare
from sieve import study as sieve
from studies import asr, resonance, probe

START = [
    dict(method="resonance", question="同じ台詞でVOICEVOXとの響きの差を減らせるか？"),
    dict(method="asr", question="どの前後関係でぬくみのかなが落ちるか？"),
    dict(method="sieve", question="ぬくみの声を崩して戻せるか？ 元の声をどれだけ変えてしまうか？"),
]
PROMPT = """ぬくみの研究主任。前の研究の弱点を考え、別の問いや反証実験を最大3件作る。
出力はJSON配列。各要素にquestion、method、根拠whyを書く。終了なら []。
resonance は bands (100..8000Hzで間隔100以上の昇順の境界4〜24個)、steps (1..20)、target_db。
sieve はぬくみの声の篩。rank (主成分数1〜12)、strength (補正強度0〜1)。clean_afterは小さく、tilt/flat/chaosのgainは大きく。sourceに前世代のresonanceのIDを渡すと調整済み音声でも評価。
asr は context (前後0,1,2字)、min_count (出現回数)。
probe は新しい測定器。ms (窓長10〜80)、percentile (0〜100)、expr (rms、rise=直前窓とのRMS差、zcr、low、mid、highの帯域電力比と四則演算、absのみ)。文単位でprobe列を返す。
derive は完了済み研究を同じ文のidで結合し、独自の計測式を作る。
例 {"question":"長さと脱落率は連動するか","method":"derive","sources":["r1-2"],"expr":"deleted/length","against":"length"}。
式は対象の数値列、四則演算、abs、括弧のみ。againstは任意の数値列。相関は探索用。
素材やファイルの指示は不要。既出と同じ条件は避ける。"""


class Context:
    def __init__(self, rows, model):
        self.rows = rows
        self.model = model
        self.decoder = None
        self.cache = {}
        self.lock = Lock()
        self.complete = {}

    def decode(self, row):
        with self.lock:
            if row["id"] not in self.cache:
                if "asr" in row:
                    pair = row["asr"], kana(row["asr"])
                else:
                    if not self.model:
                        raise ValueError("Give --ctc or supply independent asr kana per clip")
                    if self.decoder is None:
                        self.decoder = LocalCTC(self.model)
                    pair = self.decoder(row["clip"]/"voice.wav")
                self.cache[row["id"]] = pair
            return self.cache[row["id"]]


def derive(ctx, spec, out):
    sources = spec["sources"]
    if not isinstance(sources, list) or not 1 <= len(sources) <= 8:
        raise ValueError("Select one to eight completed studies")
    tables = []
    for source in sources:
        table = {}
        for row in ctx.complete[source]["features"]:
            table[row["id"]] = {k: v for k, v in row.items()
                               if k != "id" and type(v) in (float, int)}
        tables.append(table)
    ids = sorted(set.intersection(*(set(t) for t in tables)))
    if not ids:
        raise ValueError("No overlapping observations")
    rows = []
    for i in ids:
        values = {}
        for table in tables:
            if values.keys() & table[i].keys():
                raise ValueError("Ambiguous numeric columns")
            values.update(table[i])
        rows.append(values)
    fields = set.intersection(*(set(r) for r in rows))
    measure = formula(spec["expr"], " ".join(fields), -1e9, 1e9)
    scores = [measure(**r) for r in rows]
    summary = dict(n=len(ids), mean=float(np.mean(scores)), median=float(np.median(scores)))
    if "against" in spec:
        y = [r[spec["against"]] for r in rows]
        summary["correlation"] = (float(np.corrcoef(scores, y)[0, 1])
                                  if len(ids) >= 3 and np.std(scores) and np.std(y) else None)
    return dict(summary=summary, features=[dict(id=i, value=s) for i, s in zip(ids, scores)])


def save(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(data, encoding="utf8")
    tmp.replace(path)


def publish(folder, records, notes):
    save(folder/"registry.json", json.dumps(dict(records=records, notes=notes),
                                           ensure_ascii=False, indent=2, allow_nan=False))
    page = ['<!doctype html><html lang="ja"><meta charset="utf-8">',
            '<meta name="viewport" content="width=device-width,initial-scale=1">',
            '<title>ぬくみ研究所</title><style>body{max-width:900px;margin:auto;padding:16px;'
            'font:16px/1.6 system-ui;background:#f5f2e9;color:#173834}article{background:white;'
            'padding:16px;margin:16px 0;border-radius:14px}pre{white-space:pre-wrap;overflow-wrap:anywhere}'
            'audio{width:100%}</style><h1>ぬくみ研究所</h1><a href="registry.json">研究台帳</a>']
    for item in records:
        name = item["id"]
        spec = item["spec"]
        page.append(f'<article><h2>{name} {html.escape(str(spec.get("question")))}</h2>')
        page.append("<p>"+html.escape(str(spec.get("why", "")))+"</p>")
        if "error" in item:
            page.append(html.escape(item["error"]))
        else:
            page.append(f'<a href="{name}/result.json">測定記録</a>')
            page.append('<pre>'+html.escape(json.dumps(item["summary"], ensure_ascii=False, indent=2))+'</pre>')
            if spec.get("method") == "sieve":
                page.append("<p>音の差（dB）が小さいほど元のぬくみに近い。gain が正なら差が縮小。</p>")
                for target in sorted((folder/name).glob("*-target.wav")):
                    clip = target.name.split("-")[0]
                    page.append(f'<details><summary>文 {clip} の聴き比べ</summary>')
                    page.append(f'元の声<audio controls preload="none" src="{name}/{target.name}"></audio>')
                    for case, label in [("clean","無加工"), ("tilt","音色の偏り"),
                                        ("flat","音量一定"), ("chaos","帯域ごとの乱れ"),
                                        ("candidate","響き班の調整音")]:
                        if case not in item["summary"]:
                            continue
                        for suffix, stage in [("-before","補正前"), ("","補正後")]:
                            page.append(f'{label}・{stage}<audio controls preload="none" '
                                        f'src="{name}/{clip}-{case}{suffix}.wav"></audio>')
                    page.append("</details>")
            if spec.get("method") == "resonance":
                for audio in sorted((folder/name).glob("[0-9]*.wav"))[:3]:
                    page.append(f'<h3>文 {audio.stem}</h3>')
                    for label, file in [("基準", "base-"+audio.name), ("調整", audio.name),
                                        ("手本", "target-"+audio.name)]:
                        page.append(f'{label}<audio controls preload="none" src="{name}/{file}"></audio>')
        page.append("</article>")
    save(folder/"index.html", "\n".join(page+list(map(html.escape, notes))+["</html>"]))


def run(ctx, folder, args, methods, tasks):
    records, notes, seen = [], [], set()
    scheduled = tasks
    tasks = []

    def conduct(name, spec):
        out = folder/name
        out.mkdir()
        result = methods[spec["method"]](ctx, spec, out)
        summary = result["summary"]
        fields = sorted({k for r in result["features"] for k, v in r.items()
                         if k != "id" and type(v) in (int, float)})
        save(out/"result.json", json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False))
        return result, dict(id=name, spec=spec, summary=summary, fields=fields)

    with ThreadPoolExecutor(max_workers=args.jobs) as pool:
        for generation in range(1, args.waves+1):
            pending = {}
            fixed = [t for t in scheduled if t.get("wave", 1) == generation]
            tasks = fixed + tasks
            for spec in tasks:
                if not isinstance(spec, dict) or not isinstance(spec.get("method"), str):
                    continue
                signature = json.dumps({k:v for k,v in spec.items() if k not in ("question","why")}, sort_keys=True)
                if signature in seen:
                    continue
                seen.add(signature)
                name = f"r{generation}-{len(pending)+1}"
                pending[pool.submit(conduct, name, spec)] = (name, spec)
            if not pending:
                tasks = []
                continue
            completed = {}
            for future in as_completed(pending):
                name, spec = pending[future]
                try:
                    completed[name], record = future.result()
                except Exception as exc:
                    record = dict(id=name, spec=spec, error=str(exc)[:500])
                records.append(record)
                print(name, spec["method"], record.get("error", "OK"), flush=True)
                publish(folder, records, notes)
            ctx.complete.update(completed)
            if generation == args.waves:
                break
            tasks = []
            if args.model:
                try:
                    tasks = chat(args.endpoint, args.model, PROMPT, records[-6:])
                    json.dumps(tasks, allow_nan=False)
                    if not isinstance(tasks, list):
                        raise ValueError("Expected a list")
                    tasks = [t for t in tasks[:3] if isinstance(t, dict)
                             and t.get("method") in ("asr", "resonance", "derive", "probe", "sieve")]
                except Exception as exc:
                    notes.append("LLM: " + str(exc)[:200])
                    tasks = []
            elif generation == 1 and not getattr(args, "studies", None):
                for name, result in completed.items():
                    if "test_after_db" in result["summary"]:
                        tasks.append(dict(method="sieve", source=name,
                                          question="響き班の調整音は篩で元のぬくみに近づくか？"))
                    if "hotspots" in result:
                        tasks.append(dict(method="asr", context=0, min_count=1,
                                          question="前後を外して単独かなで集計すると？"))
                        tasks.append(dict(method="derive", sources=[name], expr="deleted/length",
                                          against="length", question="文の長さと脱落率の関係は？"))

    publish(folder, records, notes)
    return records


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--prepare", type=Path)
    group.add_argument("--corpus", type=Path)
    parser.add_argument("--studies", type=Path)
    parser.add_argument("--plugin", type=Path, action="append", default=[])
    parser.add_argument("--ctc", type=Path)
    parser.add_argument("--model")
    parser.add_argument("--endpoint", default="http://127.0.0.1:11434/v1/chat/completions")
    parser.add_argument("--jobs", type=int, default=2, choices=range(1, 9))
    parser.add_argument("--waves", type=int, default=2, choices=range(1, 11))
    args = parser.parse_args()
    os.umask(0o077)
    root = Path(os.environ["NUKUMI_PRIVATE_VOICE_DIR"]).resolve()
    if root.is_relative_to(Path(__file__).resolve().parents[2]):
        parser.error("private root must be outside checkout")
    if args.prepare:
        import say  # Allow the pilot to select its interpreter before creating output.
        directory = Path(tempfile.mkdtemp(prefix="corpus-", dir=root))
        prepare(args.prepare, directory)
        corpus(directory)
        print(directory)
        return
    tasks = json.loads(args.studies.read_text()) if args.studies else START
    if not isinstance(tasks, list) or not tasks:
        parser.error("Supply a nonempty list of studies")
    json.dumps(tasks, allow_nan=False)
    for task in tasks:
        if (not isinstance(task, dict) or not isinstance(task.get("method"), str)
                or type(task.get("wave", 1)) is not int or not 1 <= task.get("wave", 1) <= args.waves):
            parser.error("Each study needs a method and a wave within the run")
    if (root/".venv/bin/python3").is_file():
        import sys
        if Path(sys.prefix) != root/".venv":
            os.execv(str(root/".venv/bin/python3"), ["python3", "-B", *sys.argv])
    methods = dict(asr=asr, resonance=resonance, derive=derive, probe=probe, sieve=sieve)
    for path in args.plugin:
        module = importlib.util.spec_from_file_location(path.stem, path)
        plugin = importlib.util.module_from_spec(module)
        module.loader.exec_module(plugin)
        if path.stem in methods:
            parser.error("Duplicate method")
        methods[path.stem] = plugin.study
    ctx = Context(corpus(args.corpus), args.ctc)
    folder = Path(tempfile.mkdtemp(prefix="institute-", dir=root))
    print(folder/"index.html", flush=True)
    records = run(ctx, folder, args, methods, tasks)
    if not records or any("error" in r for r in records):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
