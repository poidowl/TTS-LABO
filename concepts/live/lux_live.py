"""LIVE L001. Run in the extracted Lux kit directory with essence.zip and detail.zip.
Python 3 + NumPy + SciPy, Node.js and curl. Use only trusted local kit code.
python3 lux_live.py --pcm | ffplay -nodisp -autoexit -f s16le -ar 24000 -ac 1 -
Omit --pcm to prepare metadata only. Neither mode confirms on-air playback.
Display credit.txt with attribution, license URL and edits when broadcasting.
Source: Lux Japanese Speech Corpus (2025) by Lami, CC BY 4.0.
https://huggingface.co/datasets/Lami/Lux-Japanese-Speech-Corpus
"""
import argparse, datetime, hashlib, json, platform, subprocess, sys, zipfile
from pathlib import Path
# Use the reviewed kit's Python helpers from the working directory.
sys.path.append(str(Path.cwd()))
import numpy as np
import scipy
from scipy.signal import resample_poly
from fetch import fetch, rows, src
from restore import play, restore

def digest(data):
    return hashlib.sha256(data).hexdigest()

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--id', default='RECITATION324_035')
    p.add_argument('--variant', choices=['raw', 'cleaned'], default='raw')
    p.add_argument('--pcm', action='store_true', help='stream s16le 24000 Hz mono on stdout')
    args = p.parse_args()
    if args.pcm and sys.stdout.isatty():
        p.error('pipe --pcm to a player')
    row = next((r for r in rows if r['id'] == args.id), None)
    if not row:
        p.error('unknown corpus ID')
    key = args.id + args.variant
    ref = fetch(row, args.variant)
    # Encode to a temporary score without modifying the corpus or storing audio.
    import tempfile
    with tempfile.TemporaryDirectory() as d:
        target = Path(d) / 'one.koe'
        subprocess.run(['node', 'enc.mjs', str(target)], input=ref.tobytes(), check=True)
        fs = target.read_bytes()
    full, base = restore(key, True), restore(key)
    if not (fs[:16] == full[:16] == base[:16]):
        raise ValueError('score header mismatch')
    with zipfile.ZipFile('essence.zip') as z, zipfile.ZipFile('detail.zip') as extra:
        bank = z.read('shared.voice')
        score = z.read(key + '.score')
        detail = extra.read(key + '.detail')
    if detail != np.frombuffer(fs[16:], 'u1').reshape(-1,52)[:,:12].tobytes():
        raise ValueError('detail belongs to another encode')
    cfg = dict(id=args.id, variant=args.variant, seed=108, version=2,
               restartAfterRest=True, rowLocal=False, rate=24000, gap_ms=375,
               source=row[args.variant], source_sha=src['data/'+row[args.variant].split('/data/')[1]][1],
               bank_sha=digest(bank), score_sha=digest(score), detail_sha=digest(detail),
               python=platform.python_version(), numpy=np.__version__, scipy=scipy.__version__,
               node=subprocess.check_output(['node','-v'], text=True).strip(),
               files={Path(f).name:digest(Path(f).read_bytes()) for f in
                      [__file__,'restore.py','fetch.py','play.mjs','enc.mjs','sparkless.mjs','fs01_codec.mjs']})
    try:
        rev = subprocess.check_output(['git','-C',str(Path(__file__).resolve().parent),
                                       'rev-parse','HEAD'],stderr=subprocess.DEVNULL,text=True).strip()
    except (OSError, subprocess.CalledProcessError):
        rev = None
    manifest = dict(status='prepared', revision_hint=rev, config=cfg, clips=[],
                    credit=Path('credit.txt').read_text(encoding='utf-8'),
                    utc=datetime.datetime.now(datetime.timezone.utc).isoformat())
    manifest['config_sha256'] = digest(json.dumps(cfg, sort_keys=True).encode())
    ref *= min(.056/max(1e-8,np.std(ref)),.97/max(1e-8,np.max(abs(ref))))
    samples = []
    for route, data, size in [('reference',None,src['data/'+row[args.variant].split('/data/')[1]][0]),
                              ('FS01',fs,len(fs)), ('detail',full,len(score)+len(detail)),
                              ('base',base,len(score))]:
        y = resample_poly(ref if data is None else play(data),1,2)
        if not np.isfinite(y).all() or len(y) != (len(ref)+1)//2:
            raise ValueError(route)
        y *= min(1., .95/max(1e-8,np.max(abs(y))))
        b = np.rint(y*32767).astype('<i2').tobytes()
        manifest['clips'].append(dict(route=route,bytes=size,shared_bytes=len(bank) if route in
             ('detail','base') else 0,start_sample=sum(map(len,samples))//2,
             samples=len(y),pcm_sha256=digest(b),fs01_sha256=digest(data) if data else None))
        samples.extend([b,bytes(9000*2)])
    page = dict(kind='TEST',title='WAV解体ショー '+args.id,detail=row['text'][:60],
                en='Reference / FS01 / detail / base',code=f'{len(fs)} B -> {len(score)} B + shared bank',
                result=f'共通部品 {len(bank)} B ｜ Lux 2025 Lami CC BY 4.0')
    Path('L001.panel.jsonl').write_text(json.dumps(page,ensure_ascii=False)+'\n',encoding='utf-8')
    with open('L001.prepared.jsonl','a',encoding='utf-8') as f:
        print(json.dumps(manifest,ensure_ascii=False),file=f)
    print(manifest['credit'],page,file=sys.stderr)
    if args.pcm:
        sys.stdout.buffer.write(b''.join(samples[:-1]))

if __name__ == '__main__':
    main()
