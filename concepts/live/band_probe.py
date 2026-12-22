"""Separate procedural AKINA R8b comparison. Only aggregate scores and digests leave the host."""
import ast, hashlib, io, json, os, re, struct, subprocess, sys, wave
from pathlib import Path
from urllib.request import build_opener, ProxyHandler, Request
from urllib.parse import urlencode
import numpy as np
from fixed_panel import PANEL

READINGS = """あさのひかりがさしこんできました。
けさわどんないちにちになるでしょう。
おてもとのしりょうをひらいてください。
つぎわしょうてんがいからのおしらせです。
しょうめんのとけいがうごきはじめました。
さんばんめのこたえをみてみます。
あかいくるまがとおりすぎましたね。
それでわさいしょのえいぞうです。
おまちのあいだにいっきょくどうぞ。
かわぞいのみちをあるいています。
かいじょうからこえがとどきました。
とうひょうのけっかがでたようです。
いよいよさいごのいちもんです。
ちいさなちがいをみつけましたか。
いまのところおなじてんすうです。
つぎわつくえのしたをみてください。
おはなしのつづきをおねがいします。
きょうわすこしはやくおわります。
もうすぐゆうがたのほうそうです。
らいしゅうもここでおあいしましょう。""".splitlines()
PIN='0c6ca47e6e9c41e39b31efaa0dda96293cbaf5f7a012b8d8d48d7cc2acc8c997'

FRESH62 = """あさのかいさつからちゅうけいをはじめます。
まどからやまのゆきがみえてきました。
はるがくるまえにそうじをしておきましょう。
となりのせきにだれかきたようです。
みずうみのほとりでひとやすみします。
きょうのばんごはんはなべりょうりです。
あたらしいほんのにおいがすきです。
でんしゃはまもなくはっしんします。
あめがあがったらさんぽにでかけます。
このてがみはだれからとどいたのでしょう。
あかいぼうしのひとがてをふっています。
しずかなよるにほしをかぞえました。
ふゆのあさはくうきがすんでいます。
にもつはうけつけにあずけてください。
こうえんのこどもたちがあそんでいます。
ちずをひろげてみちじゅんをたしかめます。
なつやすみのけいかくをたてています。
おちゃをいれるのでまっていてください。
うみのかぜがきもちよくふいています。
またらいげつここであいましょう。""".splitlines()
PANEL62 = '027a720d072db315633116e1fdc0b6313fb14229e78d28daa7327f662d587052'


FRESH64 = """そらににじがかかりました。
きっぷをにまいかいました。
みぎのとびらがひらきます。
たなにおさらをもどしてください。
さかみちをゆっくりのぼります。
ふねがみなとをでるじかんです。
すなはまにあしあとがのこっています。
かばんのなかにかぎがありました。
えんぴつをけずっておきます。
はくさいをこまかくきざみます。
つぼみがすこしふくらみました。
おくじょうからまちをながめます。
ちいさなすずのおとがします。
ゆうびんきょくでふうとうをかいました。
きりがはれてきましたね。
かえりにぱんをかってきてください。
てぶくろをかたほうなくしました。
おひるにうどんをたべました。
はしのむこうにひとがみえます。
またこのばしょであいましょう。""".splitlines()
PANEL64 = 'e0d7d148b518b84db1571aa868bb73137fb0a7f3c20ed422fd5a780573e89819'


def texts():
    src=Path(__file__).with_name('day_pair.py').read_text(encoding='utf8')
    t=next(x.value.func.value.value for x in ast.parse(src).body
           if isinstance(x,ast.Assign) and x.targets[0].id=='TEXTS')
    assert hashlib.sha256(t.encode()).hexdigest()==PANEL
    return t.splitlines()


def programs(panel=60):
    src=Path(os.environ['AKINA_R8_HOST']).read_bytes()
    assert hashlib.sha256(src).hexdigest()==PIN
    src,n=re.subn(rb'^var local = .*$',b'var local = false;',src,flags=re.M)
    assert n==1 and src.count(b'frictionLevel: 0.10')==1
    if panel in (61,62,63,64,65,66,67,68,69,70):
        marker=b'process.stdout.write(out);'
        assert src.count(marker)==1 and src.count(b'6.4 * oct')==1
        # Prefix stdout with a digest. Never persist or report the score.
        src=src.replace(marker,b"process.stdout.write(require('node:crypto').createHash('sha256').update(koe).digest());"+marker)
        if panel in (63,64,65,66,67,68,69,70):
            return tuple(src.replace(b'6.4 * oct',v) for v in (b'5.4 * oct',b'5.15 * oct' if panel==70 else b'4.9 * oct'))
        return src,src.replace(b'6.4 * oct',b'5.4 * oct')
    return src,src.replace(b'frictionLevel: 0.10',b'frictionLevel: 0.12')


def render(src,line,marks=None):
    buf=subprocess.check_output(['node','-',line],input=src,timeout=20,
                                env={'PATH':os.environ['PATH']},stderr=subprocess.DEVNULL)
    if marks is not None:
        marks.append(buf[:32])
        buf=buf[32:]
    n=struct.unpack_from('<I',buf)[0]
    assert 0<n<500 and n%2==0
    return np.frombuffer(buf[4+n*4:],'<i2')


def mid_cut(x,db=-0.5,low_db=0,high_db=0):
    # Centered 481-tap FIR. Preserve sample count, compensate group delay.
    t=np.arange(-240,241)
    def low(hz):
        f=2*hz/48000
        k=f*np.sinc(f*t)*np.hanning(len(t))
        return k/k.sum()
    mid=np.convolve(x,low(3500)-low(1000),'full')[240:-240]
    y=x+(10**(db/20)-1)*mid
    if low_db:
        y+=(10**(low_db/20)-1)*np.convolve(x,low(1000),'full')[240:-240]
    if high_db:
        y+=(10**(high_db/20)-1)*np.convolve(x,low(11000)-low(3500),'full')[240:-240]
    return np.clip(np.rint(y),-32768,32767).astype('<i2')


def bands(x,sr):
    n=sr//25
    frames=np.lib.stride_tricks.sliding_window_view(x,n)[::n//2]
    power=(abs(np.fft.rfft(frames*np.hanning(n)))**2).sum(0)
    f=np.fft.rfftfreq(n,1/sr)
    assert power.sum()>0
    return np.array([power[(f>=lo)&(f<hi)].sum() for lo,hi in
                     [(300,3400),(3400,8000),(8000,12000)]])/power[f<12000].sum()


def digest(obj):
    return hashlib.sha256(json.dumps(obj,sort_keys=True,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()


def contours(x,rate,count):
    step=rate//100
    frames=x[:len(x)//step*step].reshape(-1,step)
    assert len(frames)>=5
    p=abs(np.fft.rfft(frames*np.hanning(step)))[:,:110]**2
    bands=np.sqrt(p.reshape(len(p),22,5).sum(2))
    grid=np.linspace(0,len(p)-1,count)
    aligned=np.stack([np.interp(grid,np.arange(len(p)),b) for b in bands.T],axis=1)
    norm=np.linalg.norm(aligned)
    assert norm>0
    return aligned*(np.sqrt(count)/norm)


def contributions(a,b):
    # Split the norm difference exactly, including zero-error frames.
    den=np.linalg.norm(a,axis=1)+np.linalg.norm(b,axis=1)
    sq=b*b-a*a
    parts=np.stack([sq[:,:2].sum(1),sq[:,2:7].sum(1),sq[:,7:].sum(1)],axis=1)
    return np.divide(parts,den[:,None],out=np.zeros_like(parts),where=den[:,None]>0)


def temporal(y,pair,q,parts=None):
    # Score only. Scale both renders to reference duration, without local warping.
    n=len(y)//240
    ref=contours(y,24000,n)
    t=q['prePhonemeLength']
    starts=[]
    for phrase in q['accent_phrases']:
        for m in phrase['moras']:
            if m.get('consonant'):
                starts.append(round(t*100))
                t+=m['consonant_length']/q['speedScale']
            t+=m['vowel_length']/q['speedScale']
        if phrase.get('pause_mora'):
            t+=phrase['pause_mora']['vowel_length']/q['speedScale']
    assert starts and max(starts)<n
    idx=[i for s in starts for i in range(s-1,s+3) if 0<=i<n-1]
    result=[]; errors=[]
    for x in pair:
        d=contours(x,48000,n)-ref
        errors.append(d)
        motion=np.linalg.norm(np.diff(d,axis=0),axis=1)
        result.append([np.linalg.norm(d,axis=1).mean(),motion.mean(),motion[idx].mean()])
    if parts is not None:
        shape=contributions(*errors)
        motion=contributions(*(np.diff(d,axis=0) for d in errors))
        row=np.stack([shape.mean(0),motion.mean(0),motion[idx].mean(0)])
        assert np.allclose(row.sum(1),np.subtract(result[1],result[0]),rtol=0,atol=1e-10)
        parts.append(row)
    return result


def tail_bands(d,c):
    assert d.shape==(20,3) and c.shape==(20,3,3)
    rows=[]
    for i in range(3):
        idx=np.argsort(d[:,i],kind='stable')[-2:]
        rows.append(c[idx,i,:].mean(0))
    assert np.allclose(np.sum(rows,axis=1),np.sort(d,axis=0)[-2:].mean(0),atol=1e-10,rtol=0)
    return np.asarray(rows).tolist()


def main(side,panel):
    if panel==97:
        import os
        try:
            os.nice(10)
        except OSError:
            pass
    requested=panel
    if panel in (71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,91,92,93,94,95,96,97):
        panel=70
    assert side in (0,1) and panel in (60,61,62,63,64,65,66,67,68,69,70)
    if panel in (62,63,64,65,66,67,68,69,70):
        lines=list(FRESH64 if panel in (64,65,66,67,68,69,70) else FRESH62)
        assert hashlib.sha256('\n'.join(lines).encode()).hexdigest()==(PANEL64 if panel in (64,65,66,67,68,69,70) else PANEL62)
    else:
        lines=texts()
    readings=lines if panel in (62,63,64,65,66,67,68,69,70) else READINGS
    assert len(lines)==len(readings)==20
    # Render first. Reference audio and its timing never enter the synthesizer.
    src=programs(panel)
    marks=[] if panel in (61,62,63,64,65,66,67,68,69,70) else None
    trials=[[render(s,line,marks) for s in src] for line in readings]
    extra={}
    if panel in (67,68,69,70):
        extra['mid_db']=-0.875 if requested in (75,76) else {67:-0.5,68:-1.0,69:-1.5,70:-0.75}[panel]
        extra['uncut_digest']=hashlib.sha256(b''.join(b.tobytes() for a,b in trials)).hexdigest()
        if requested in (72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,91,92,93,94,95,96,97):
            extra['low_db']={72:-0.25,73:0.25,74:0.125,75:0.125,76:0.0625,77:0.0625,78:0.0625,79:0.0625,80:0.0625,81:0.0625,82:0.0625,83:0.0625,84:0.0625,85:0.0625,86:0.0625,87:0.0625,88:0.0625,89:0.0625,90:0.0625,91:0.0,92:-0.03125,93:-0.03125,94:-0.03125,95:-0.03125,96:-0.03125,97:-0.03125}[requested]
        if requested in (78,79,80,81,82,83,84,85,86,87,88,89,90,91,92,93,94,95,96,97):
            extra['high_db']={78:0.125,79:-0.125,80:-0.25,81:-0.375,82:-0.5,83:-0.625,84:-0.75,85:-0.875,86:-1.0,87:-1.125,88:-1.25,89:-1.375,90:-1.5,91:-1.5,92:-1.5,93:-1.625,94:-1.75,95:-1.875,96:-2.0,97:-1.9375}[requested]
        trials=[[a,mid_cut(b,extra['mid_db'],extra.get('low_db',0),extra.get('high_db',0))] for a,b in trials]
    if marks is not None:
        assert len(marks)==40
        extra['fs01_changed']=sum(a!=b for a,b in zip(marks[::2],marks[1::2]))
    assert all(len(a)==len(b) for a,b in trials)
    output=[hashlib.sha256(b''.join(pair[i].tobytes() for pair in trials)).hexdigest() for i in (0,1)]
    host='http://127.0.0.1:50021/'
    op=build_opener(ProxyHandler({}))
    def post(path,params,data=b''):
        req=Request(host+path+'?'+urlencode(params),data=data,headers={'Content-Type':'application/json'})
        with op.open(req,timeout=45) as r:return r.read()
    refs=hashlib.sha256()
    queries=[]; lengths=[]; scores=[]; timing=[]; parts=[]
    for text,pair in zip(lines,trials):
        q=json.loads(post('audio_query',dict(text=text,speaker=69)))
        q.update(outputSamplingRate=24000,outputStereo=False)
        queries.append(q)
        raw=post('synthesis',dict(speaker=69),json.dumps(q).encode())
        with wave.open(io.BytesIO(raw)) as w:
            assert (w.getframerate(),w.getnchannels(),w.getsampwidth())==(24000,1,2)
            y=np.frombuffer(w.readframes(w.getnframes()),'<i2')
        lengths.append(len(y))
        refs.update(len(y).to_bytes(8,'little'))
        refs.update((y.astype('<f8')/32768).tobytes())
        if panel in (65,66,67,68,69,70):
            timing.append(temporal(y,pair,q,parts if panel in (66,67,68,69,70) else None))
        scores.append([bands(y,24000)]+[bands(x,48000) for x in pair])
    if panel in (65,66,67,68,69,70):
        e=np.array(timing)
        assert e.shape==(20,2,3) and np.isfinite(e).all()
        d=e[:,1]-e[:,0]
        extra['temporal']=dict(metrics=['shape','motion','attack'],absolute=e.mean(0).tolist(),
            delta=d.mean(0).tolist(),tail=np.sort(d,axis=0)[-2:].mean(0).tolist(),
            wins=(d < -1e-7).sum(0).tolist(),losses=(d > 1e-7).sum(0).tolist())
    if panel in (66,67,68,69,70):
        c=np.array(parts)
        assert c.shape==(20,3,3) and np.isfinite(c).all()
        if requested in (71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,91,92,93,94,95,96,97):
            extra['tail_bands']=tail_bands(d,c)
        extra['contributions']=dict(edges_hz=[0,1000,3500,11000],delta=c.mean(0).tolist(),
            tail=np.sort(c,axis=0)[-2:].mean(0).tolist(),wins=(c < -1e-7).sum(0).tolist(),
            losses=(c > 1e-7).sum(0).tolist())
    s=np.array(scores)
    assert s.shape==(20,3,3) and np.isfinite(s).all()
    err=abs(s[:,1:]-s[:,:1])
    diff=err[:,1]-err[:,0]
    print(json.dumps(dict(panel=requested,side=side,n=20,params=[.10,.12] if panel==60 else [5.4,5.15] if panel==70 else [5.4,4.9] if panel in (63,64,65,66,67,68,69,70) else [6.4,5.4], **extra,
        fixed_panel=PANEL64 if panel in (64,65,66,67,68,69,70) else PANEL if panel not in (62,63) else PANEL62,reading_digest=digest(readings),query_digest=digest(queries),
        rounded_query_digest=digest(json.loads(json.dumps(queries),parse_float=lambda x:round(float(x),5))),
        length_digest=digest(lengths),reference_digest=refs.hexdigest(),output_digest=output,
        changed=sum(not np.array_equal(a,b) for a,b in trials),
        metrics=['300-3400','3400-8000','8000-12000'],shares=s.mean(0).tolist(),
        absolute=err.mean(0).tolist(),delta=diff.mean(0).tolist(),
        tail=np.sort(diff,axis=0)[-2:].mean(0).tolist(),
        wins=(diff < -1e-7).sum(0).tolist(),losses=(diff > 1e-7).sum(0).tolist()),allow_nan=False))


if __name__=='__main__':
    main(*map(int,sys.argv[1:]))
