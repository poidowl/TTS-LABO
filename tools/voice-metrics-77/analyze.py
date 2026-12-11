#!/usr/bin/env python3
"""voice-metrics-77 — 声の77指標アナライザ (77-metric voice analyzer)

usage:
  python3 tools/voice-metrics-77/analyze.py <input.wav> [--koe <input.koe>]
         [--profile angel|maruko] [--json out.json] [--md out.md] [--no-node] [--quiet]
"""
import argparse, json, math, os, shutil, subprocess, sys, tempfile, time, warnings
warnings.filterwarnings('ignore')
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import numpy as np
import metrics77 as M

def finite(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)

def run_native(x48, use_node=True):
    """HNR_native + --inspect axes via native_hnr.mjs (Node 18+). Returns dict (values may be None)."""
    out = {'hnr_native_db': None, 'inspect_ripples_per_ms': None, 'inspect_curv': None, 'note': None}
    node = shutil.which('node') if use_node else None
    if not node:
        out['note'] = 'node not found (or --no-node): HNR_native / inspect_* = N/A'; return out
    with tempfile.TemporaryDirectory() as td:
        p = os.path.join(td, 'mono48k.wav'); M.write_wav16(p, x48)
        try:
            r = subprocess.run([node, os.path.join(HERE, 'native_hnr.mjs'), p], capture_output=True, text=True, timeout=1800)
            j = json.loads(r.stdout.strip().splitlines()[-1])
            out.update({k: j.get(k) for k in ('hnr_native_db', 'inspect_ripples_per_ms', 'inspect_curv')})
            if j.get('inspect_error'): out['note'] = 'inspect unavailable: ' + j['inspect_error']
        except Exception as e:
            out['note'] = f'native meter failed: {e}'
    return out

def evaluate(values, profile):
    rows = []; dom = {str(d): {'pass': 0, 'out': 0, 'info': 0, 'na': 0} for d in M.DOMAINS}
    for key, unit, d, name, hint in M.METRICS:
        v = values.get(key); spec = profile['metrics'].get(key, {})
        lo, hi, tgt = spec.get('lo'), spec.get('hi'), spec.get('target')
        if not finite(v): st = 'N/A'
        elif spec.get('info') or lo is None or hi is None: st = 'INFO'
        else: st = 'PASS' if lo <= v <= hi else 'OUT'
        dom[str(d)][{'PASS': 'pass', 'OUT': 'out', 'INFO': 'info', 'N/A': 'na'}[st]] += 1
        gap = (v - tgt) if (finite(v) and finite(tgt)) else None
        rows.append(dict(key=key, domain=d, name=name, unit=unit, value=v if finite(v) else None, target=tgt, lo=lo, hi=hi,
                         gap=gap, status=st, hint=hint, src=spec.get('src')))
    return rows, dom

def fmt(v, n=2):
    if v is None or not finite(v): return '—'
    a = abs(v)
    if a >= 1000: return f'{v:.0f}'
    if a >= 100: return f'{v:.1f}'
    if a >= 1 or a == 0: return f'{v:.{n}f}'
    return f'{v:.3f}'

def wcut(s, w):
    """pad/truncate to display width w (CJK = 2 columns)."""
    out = ''; cw = 0
    for ch in s:
        c = 2 if ord(ch) > 0x2E80 else 1
        if cw + c > w: break
        out += ch; cw += c
    return out + ' ' * (w - cw)

MARK = {'PASS': '✅PASS', 'OUT': '❌OUT ', 'INFO': 'ℹ️INFO', 'N/A': '·N/A '}

def print_report(res):
    pr = res['profile']; rows = res['metrics']
    print(f"\n🎙  voice-metrics-77 — {os.path.basename(res['input'])}  ({res['duration_s']:.2f} s, 有声フレーム {res['n_voiced_frames']})")
    print(f"   profile: {pr['name']} — {pr['title']}   .koe: {res['koe'] or 'なし (領域7は N/A)'}")
    if res.get('notes'): [print('   note:', n) for n in res['notes']]
    print('\n── 領域別サマリ (domain summary) ──')
    tp = to = 0
    for d, name in M.DOMAINS.items():
        c = res['domains'][str(d)]; tp += c['pass']; to += c['out']
        judged = c['pass'] + c['out']
        bar = '█' * c['pass'] + '░' * c['out']
        print(f"  {d} {wcut(name, 44)} PASS {c['pass']:>2}/{judged:<2} {bar}  (INFO {c['info']}, N/A {c['na']})")
    print(f"  ── 合計 PASS {tp}/{tp + to}  (判定対象外: INFO/N/A {77 - tp - to})")
    print('\n── 77指標 (value / target [lo–hi]) ──')
    cur = None
    for r in rows:
        if r['domain'] != cur:
            cur = r['domain']; print(f"\n [{cur}] {M.DOMAINS[cur]}")
        band = f"{fmt(r['target'])} [{fmt(r['lo'])}–{fmt(r['hi'])}]"
        hint = ''
        if r['status'] == 'OUT':
            hint = ('  ↑高すぎ' if r['value'] > r['hi'] else '  ↓低すぎ') + ' （' + r['hint'] + '）'
        print(f"  {MARK[r['status']]} {wcut(r['key'], 31)} {wcut(r['name'], 36)} {fmt(r['value']):>8} {wcut(r['unit'], 7)} {band}{hint}")
    print()

def to_markdown(res):
    L = [f"# voice-metrics-77 report: `{os.path.basename(res['input'])}`", '',
         f"- duration: {res['duration_s']:.2f} s / voiced frames: {res['n_voiced_frames']}",
         f"- profile: `{res['profile']['name']}` ({res['profile']['title']})", f"- .koe: {('`' + os.path.basename(res['koe']) + '`') if res['koe'] else 'N/A'}", '',
         '| 領域 | PASS | OUT | INFO | N/A |', '|---|---:|---:|---:|---:|']
    for d, name in M.DOMAINS.items():
        c = res['domains'][str(d)]; L.append(f"| {d} {name} | {c['pass']} | {c['out']} | {c['info']} | {c['na']} |")
    L += ['', '| # | 領域 | key | 指標 | 値 | 単位 | target | 合格帯 | gap | 判定 | 帯外の聞こえ方 |', '|---:|---:|---|---|---:|---|---:|---|---:|---|---|']
    for i, r in enumerate(res['metrics'], 1):
        L.append(f"| {i} | {r['domain']} | `{r['key']}` | {r['name']} | {fmt(r['value'])} | {r['unit']} | {fmt(r['target'])} | {fmt(r['lo'])}–{fmt(r['hi'])} | {fmt(r['gap'])} | {r['status']} | {r['hint']} |")
    return '\n'.join(L) + '\n'

def clean(o):
    if isinstance(o, dict): return {str(k): clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)): return [clean(v) for v in o]
    if isinstance(o, (np.floating, float)): return float(o) if math.isfinite(float(o)) else None
    if isinstance(o, (np.integer,)): return int(o)
    if isinstance(o, np.bool_): return bool(o)
    return o

def run(wav, koe=None, profile='angel', use_node=True):
    t0 = time.time()
    prof_all = json.load(open(os.path.join(HERE, 'profiles.json'), encoding='utf-8'))['profiles']
    if profile not in prof_all: raise SystemExit(f'unknown profile: {profile} (choose: {", ".join(prof_all)})')
    x, sr_in = M.load(wav)
    if len(x) < M.SR * 0.3: raise SystemExit('input too short (< 0.3 s)')
    vals = M.analyze_audio(x); notes = []
    if vals.get('n_voiced_frames', 0) < 30: notes.append('有声フレームが少なすぎ (<30)。音声系の指標は N/A になります')
    nat = run_native(x, use_node)
    vals['HNR_native'] = nat['hnr_native_db']; vals['inspect_ripples_per_ms'] = nat['inspect_ripples_per_ms']; vals['inspect_curv'] = nat['inspect_curv']
    if nat['note']: notes.append(nat['note'])
    if koe:
        try: vals.update(M.koe_metrics(M.read_koe(koe)))
        except Exception as e: notes.append(f'.koe read failed: {e}')
    rows, dom = evaluate(vals, prof_all[profile])
    extras = {k: vals.get(k) for k in ['f0_p10', 'f0_p25', 'f0_p75', 'f0_p90', 'per_0-1.5k', 'per_1.5-4k', 'per_4-8k', 'syl_dip_dB_hf', '_phrases', '_pauses']}
    extras['f0_med_note'] = M.note(vals.get('f0_med'))
    extras['periodicity_curve'] = dict(zip([int(c) for c in M.NBC], vals.get('_per_curve') or []))
    return clean(dict(tool='voice-metrics-77', input=wav, koe=koe, input_sample_rate=sr_in, duration_s=vals['_duration_s'],
                      n_voiced_frames=vals.get('n_voiced_frames', 0), profile=dict(name=profile, title=prof_all[profile]['title']),
                      domains=dom, metrics=rows, extras=extras, notes=notes, elapsed_s=time.time() - t0))

def main(argv=None):
    ap = argparse.ArgumentParser(description='voice-metrics-77: 声の77指標アナライザ (7 domains, PASS/OUT vs profile)')
    ap.add_argument('wav'); ap.add_argument('--koe', help='matching .koe file (enables domain 7)')
    ap.add_argument('--profile', default='angel', help='angel | maruko (profiles.json)')
    ap.add_argument('--json', help='write full result JSON'); ap.add_argument('--md', help='write Markdown report')
    ap.add_argument('--no-node', action='store_true', help='skip the pure-JS meters (HNR_native, inspect_*)')
    ap.add_argument('--quiet', action='store_true', help='no terminal table')
    a = ap.parse_args(argv)
    res = run(a.wav, a.koe, a.profile, not a.no_node)
    if not a.quiet: print_report(res)
    if a.json:
        json.dump(res, open(a.json, 'w', encoding='utf-8'), ensure_ascii=False, indent=1); print('JSON ->', a.json)
    if a.md:
        open(a.md, 'w', encoding='utf-8').write(to_markdown(res)); print('Markdown ->', a.md)
    return res

if __name__ == '__main__':
    main()
