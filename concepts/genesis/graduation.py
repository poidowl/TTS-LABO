"""Local dependency ablations. No station writes or automatic promotion."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from html import escape
import json
import os
from pathlib import Path
import struct
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
BANDS = [250,500,900,1400,2100,3100,4500,6200,7800]


def play(data):
    import numpy as np
    raw = subprocess.run(["node", str(HERE/"on_air/render.cjs")], input=data,
                         stdout=subprocess.PIPE, check=True, timeout=90).stdout
    x = np.frombuffer(raw, "<f4")
    if not np.isfinite(x).all() or x.std() < 1e-6:
        raise ValueError("silent or invalid render")
    return x * min(.78/np.max(abs(x)), .06/x.std())


def build(name, reading, ctx):
    from independent import manual, synth
    if name == "solo02":
        from solo02 import score
        return score(reading), dict(inputs=["supplied kana","symbolic gestures","shared tract"])
    if name not in ("solo","base","no_bank","no_fill","clock","flat","rule"):
        raise ValueError("unknown trial")
    if name == "solo":
        spans = manual(reading)
        return synth(spans, (spans[-1][2]+8)*480), dict(inputs=["supplied kana", "fixed clock"])
    mx, bank, line, guide = ctx
    line = [list(m) for m in line]
    inputs = ["query 69 reading", "query 69 phrase boundaries"]
    if name == "flat":
        for m in line:
            if m[5] > 0:
                m[5] = 5.45
        inputs.append("query voicing mask")
    else:
        inputs.append("query pitch")
    if name == "clock":
        for m in line:
            m[3],m[4] = (.045,.105) if m[1] else (0.,.15)
    else:
        inputs.append("query timing")
    if name in ("clock","flat"):
        guide = mx.pilot_guide(line)
    spans = [(key,a,b) for key,a,b,_ in mx.grid(line)]
    samples = struct.unpack_from("<I", guide,8)[0]
    if name == "rule":
        return synth(spans,samples), dict(inputs=inputs[:2]+["query timing","pilot duration"])
    if name == "no_fill":
        guide = guide[:16]+bytes(len(guide)-16)
        inputs.append("pilot duration")
    else:
        inputs.append("pilot guide")
    trace = []
    pool = {} if name=="no_bank" else bank
    if pool:
        inputs.append("private bank")
    data,hits,total = mx.compile_line(pool,line,trace,guide=guide)
    trace.reverse()
    occupied = sum(t["output"][1]-t["output"][0] for t in trace)
    return data,dict(inputs=inputs, selected=trace, hits=hits, moras=total,
                     bank_frames=occupied, other_frames=(len(data)-16)//132-occupied)


def trial(folder, name, reading, ctx):
    from studies import envelope
    from lab_rules import metrics
    from research_data import write_wav
    data, meta = build(name,reading,ctx)
    x = play(data)
    (folder/(name+".koe")).write_bytes(data)
    write_wav(folder/(name+".wav"),x,48000)
    return dict(**meta, samples=len(x), metrics=metrics(x), bands=envelope(x,48000,BANDS).tolist())


def run(rows, folder, jobs, prepare=None, decoder=None, solo02=False):
    from studies import align
    import numpy as np
    page = ['<!doctype html><meta charset="utf-8"><title>Genesis 独り立ち実験</title>',
            '<style>body{max-width:850px;margin:auto;padding:18px;font:16px/1.6 system-ui;background:#f5f2eb;color:#183633}article{padding:14px;background:white;margin:10px 0}audio{width:100%}</style>',
            '<h1>ぬくみの独り立ち実験</h1><p>響きの差は基準との帯域偏差。小さいほど似ています。かわいさは耳で確認。ASR 未測定は空欄。</p>']
    results, errors = [], 0
    with ThreadPoolExecutor(max_workers=jobs) as pool:
        for i,(split,text,reading) in enumerate(rows):
            dest = folder/str(i)
            dest.mkdir(mode=0o700)
            results.append(dict(split=split,text=text,reading=reading,trials={}))
            record = results[-1]["trials"]
            page.append(f'<h2>{escape(text)} ／ {split}</h2>')
            # Submit independent synthesis even when private preparation fails.
            work = {"solo":pool.submit(trial,dest,"solo",reading,None)}
            if solo02:
                work["solo02"] = pool.submit(trial,dest,"solo02",reading,None)
            if prepare:
                try:
                    ctx = prepare(text)
                    for name in ("base","no_bank","no_fill","flat","clock","rule"):
                        work[name] = pool.submit(trial,dest,name,reading,ctx)
                except Exception as exc:
                    record["prepare"] = dict(error=str(exc))
                    page.append("<p>基準の準備失敗 "+escape(str(exc))+"</p>")
                    errors += 1
            for name in sorted(work, key=lambda n:n!="base"):
                try:
                    r = work[name].result()
                except Exception as exc:
                    record[name] = dict(error=str(exc))
                    page.append(f'<p>{name} 失敗 {escape(str(exc))}</p>')
                    errors += 1
                    continue
                record[name] = r
                note = ""
                if "bands" in record.get("base",{}):
                    diff = np.array(r["bands"])-record["base"]["bands"]
                    r["delta_db"] = float(np.mean(abs(diff)))
                    r["same_score"] = (dest/(name+".koe")).read_bytes()==(dest/"base.koe").read_bytes()
                    note = f'響きの差 {r["delta_db"]:.2f} dB' + (" ／ 同一譜面" if r["same_score"] else "")
                if decoder:
                    try:
                        raw,heard = decoder(dest/(name+".wav"))
                        edits = align(reading,heard)
                        r["asr"] = dict(raw=raw,heard=heard,edits=edits,cer=len(edits)/len(reading))
                        note += f' ／ 認識「{heard}」 かな誤り率 {len(edits)/len(reading):.1%}'
                    except Exception as exc:
                        r["asr_error"] = str(exc)
                        note += " ／ ASR失敗"
                        errors += 1
                page.append(f'<article><b>{name}</b> {escape(note)}<br><small>{escape(" · ".join(r["inputs"]))}</small>'
                            f'<audio controls preload="none" src="{i}/{name}.wav"></audio></article>')
    totals = {}
    if decoder:
        for row in results:
            for name, item in row["trials"].items():
                if "samples" not in item:
                    continue
                total = totals.setdefault(name,dict(letters=0, edits=0, scored=0, failed=0))
                if "asr" not in item:
                    total["failed"] += 1
                    continue
                total["scored"] += 1
                total["letters"] += len(row["reading"])
                total["edits"] += len(item["asr"]["edits"])
        for name,t in totals.items():
            page.append(f'<p>{name} ／ ASR採点 {t["scored"]}文・失敗 {t["failed"]}文・'
                        f'編集誤り {t["edits"]}件（正解かな {t["letters"]}文字）</p>')
    paired = {}
    if decoder and solo02:
        for split in ("train","test","all"):
            selected = [r for r in results if split in ("all",r["split"])]
            valid = [r for r in selected if all("asr" in r["trials"].get(n,{}) for n in ("solo","solo02"))]
            letters = sum(len(r["reading"]) for r in valid)
            edits = {n:sum(len(r["trials"][n]["asr"]["edits"]) for r in valid) for n in ("solo","solo02")}
            paired[split] = dict(scored=len(valid), excluded=len(selected)-len(valid),
                                 letters=letters, edits=edits)
            page.append(f'<p>{split} 両方採点 {len(valid)}文 ／ {letters}文字 ／ '
                        f'誤り {edits["solo"]} → {edits["solo02"]} 件</p>')
    report = dict(paired=paired,edges_hz=BANDS,errors=errors,rows=results,asr_totals=totals,
                  decoder="local CTC" if decoder else None)
    (folder/"report.json").write_text(json.dumps(report,ensure_ascii=False,indent=2,allow_nan=False))
    (folder/"index.html").write_text("\n".join(page))
    return report


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--solo02",action="store_true",help="pair the original solo with the gesture-based body")
    p.add_argument("--private",action="store_true")
    p.add_argument("--tsv",type=Path,default=HERE/"research.tsv")
    p.add_argument("--jobs",type=int,default=2,choices=range(1,7))
    p.add_argument("--ctc",type=Path)
    args = p.parse_args()
    root, prepare = None, None
    if args.private:
        root = Path(os.environ["NUKUMI_PRIVATE_VOICE_DIR"]).resolve()
        if root.is_relative_to(HERE.parents[1]):
            p.error("private data must stay outside checkout")
        import say
        mx = say.mx
        bank = say.load_bank(root,(mx.pilot/"cases.txt").read_text().splitlines())
        engine = mx.ak.Engine()
        def prepare(text):
            line = mx.ak.rows(engine.create_audio_query(text,69).accent_phrases)
            return mx,bank,line,mx.pilot_guide(line)
    from research_data import kana, LocalCTC
    rows = []
    for row in args.tsv.read_text(encoding="utf-8-sig").splitlines():
        if row.strip():
            split,text,reading = row.split("\t")
            reading = kana(reading)
            if split not in ("train","test") or not 0<len(reading)<=140 or not text.strip():
                p.error("expected split, text and kana")
            rows.append((split,text,reading))
    if not rows:
        p.error("empty TSV")
    decoder = LocalCTC(args.ctc.resolve()) if args.ctc else None
    folder = Path(tempfile.mkdtemp(prefix="graduation-",dir=root))
    print(folder/"index.html",flush=True)
    if run(rows,folder,args.jobs,prepare,decoder,args.solo02)["errors"]:
        raise SystemExit("Partial failure, inspect report.json")


if __name__=="__main__":
    main()
