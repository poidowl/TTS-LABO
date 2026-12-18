import os,sys,json,struct,time
from pathlib import Path
root=Path(__file__).resolve().parent
os.environ['NUKUMI_PRIVATE_VOICE_DIR']=str(root)
import maxi2 as mx



import hashlib
def load_bank(root, cases):
    bank = {}
    if len(cases) != 1000 or len(set(cases)) != 1000:
        raise ValueError('case list')
    for i, text in enumerate(cases):
        shard = (i // 100 + i // 10 % 10 + i % 10) % 2
        path = root / f'maxi-v1-{shard}' / f'{i:04d}.json'
        record = json.loads(path.read_text())
        if record['hash'] != hashlib.sha256(text.encode()).hexdigest() or not record['units']:
            raise ValueError(f'bad record {i}')
        for key, ctx, a, b, raw in record['units']:
            frames = mx.np.frombuffer(bytes.fromhex(raw), 'u1').reshape(-1, 132)
            if not (0 <= a < b and b - a == len(frames)):
                raise ValueError(f'bad interval {i}')
            bank.setdefault(tuple(key), []).append((ctx, i, a, b, frames))
    return bank



def prepare():
    bank=load_bank(root,(mx.pilot/'cases.txt').read_text().splitlines())
    print('units',sum(map(len,bank.values())),len(bank),flush=True)
    e=mx.ak.Engine()
    extra={}
    for i,text in enumerate(['ジュースを飲む。ゲストを迎える。ゲームに夢中です。','ジャムをぬる。金魚が泳ぐよ。漁船が見える。','夜のやまみちで、ぶどうを食べる。ぶらりと歩く。','パンダとポスト、パンとポップコーン。ピンクのピアノ。','シュートを決める。週末はグループで、ぐるりと回る。','急に救急車が来た。野球の選手に会いました。','樹木を見上げる。げんきな子が、公園で遊ぶ。','木の実をついばむ。風がやむ。じゃあ、またね。','魚介と牛乳、競技は今日で終わる。','パジャマのポケット。しゅうまいを食べる。ぐっすり眠る。'],1000):
        q=e.create_audio_query(text,69)
        mx.learn(extra,mx.ak.rows(q.accent_phrases),mx.ak.audio(e.synthesis(q,69)),i)
        time.sleep(.4)
    bank={**extra,**bank}
    records=[[k,ctx,i,a,b,x.tobytes().hex()] for k,pool in bank.items() for ctx,i,a,b,x in pool]
    (root/'units.json').write_text(json.dumps(records,separators=(',',':')))
    print('expanded',len(records),len(bank))
    for text in ['じゅげむ、じゅげむ','おはようございます。ぬくみです。']:
        data,hits,n=render(text)
        print('probe',hits,n,len(data),flush=True)

def render(text,weight=None):
    line=mx.ak.rows(mx.ak.Engine().create_audio_query(text,69).accent_phrases)
    bank={}
    for k,ctx,i,a,b,raw in json.loads((root/'units.json').read_bytes()):
        bank.setdefault(tuple(k),[]).append((ctx,i,a,b,mx.np.frombuffer(bytes.fromhex(raw),'u1').reshape(-1,132)))
    trace=[]
    home=root.parent
    if weight is None:weight=5 if (home/'path.off').exists() else 1
    data,hits,n=mx.compile_line(bank,line,trace,continuity=weight)
    from joins import optimize
    data,stats=optimize(data,bank,line,trace)
    print('JOIN',*stats,file=sys.stderr,flush=True)
    marks=[v for _,a,b,_ in mx.grid(line) for v in (a,b)]
    pcm=mx.play(data)
    if not hits or not marks or marks[-1]>=len(pcm)//480:raise ValueError('alignment')
    return struct.pack('<I'+'I'*len(marks),len(marks),*marks)+mx.np.rint(pcm*32767).astype('<i2').tobytes(),hits,n

if __name__=='__main__':
    weight=5 if (root.parent/'path.off').exists() else 1
    data,h,n=render(sys.stdin.read().strip(),weight)
    sys.stdout.buffer.write(data)
    sys.stdout.buffer.flush()
    if not os.environ.get('GENESIS_PROBE') and weight==1:
        try:(root.parent/'path1.stamp').write_text(str(time.time()))
        except OSError:pass
