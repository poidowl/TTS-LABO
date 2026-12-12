"""Create a self-contained private ballot plus PCM files. Do not publish them."""
from pathlib import Path
import os, json, secrets, io, base64, wave, zipfile
import numpy as np
from score import root,names,sr,level,loud
def b64(s):
    return base64.b64encode(s).decode()
def audio(x):
    b=io.BytesIO()
    with wave.open(b,'wb') as w:
        w.setparams((1,2,sr,len(x),'NONE',''))
        w.writeframes(np.rint(x*32768).astype('<i2').tobytes())
    return b.getvalue()
def build():
    os.chdir(root/'private')
    read=lambda fn:json.loads(Path(fn+'.json').read_text())
    res=read('summary')
    src=[np.fromfile(k+'.f64','<f8') for k in names[:4]]
    order=[]
    clips=[]
    levels=[]
    rng=secrets.SystemRandom()
    for rnd,(a,b) in enumerate(res['windows']):
        idx=rng.sample(range(4),4)
        while idx in order:
            idx=rng.sample(range(4),4)
        order.append(idx)
        chunks=level([x[round(a*sr):round(b*sr)] for x in src])
        group=[audio(chunks[j]) for j in idx]
        meters=np.array([loud(np.frombuffer(blob,'<i2',offset=44)/32768.) for blob in group])
        assert np.ptp(meters[:,0])<=.2 and meters[:,1].max()<=-1.8
        assert len({b[:44] for b in group})==1 and len(set(group))==4
        levels.append(meters.tolist())
        clips.append(group)
    token=secrets.token_hex(6)
    key=dict(id=token,order=[[names[j] for j in seq] for seq in order],report=res,events=read('events'))
    Path('key.json').write_text(json.dumps(key))
    Path('levels.json').write_text(json.dumps(levels))
    shell=(root/'code'/'panel.html').read_text()
    html=shell.replace('__ID__',token).replace('__WINDOWS__',json.dumps(res['windows'])).replace('__KEY__',b64(json.dumps(key).encode()))
    html=html.replace('__CLIPS__',json.dumps([[b64(c) for c in g] for g in clips]))
    (root/'listen.html').write_text(html)
    with zipfile.ZipFile(root/'WTW-ABCD.zip','w',compression=zipfile.ZIP_STORED) as z:
        for i,g in enumerate(clips,1):
            for j,c in enumerate(g):
                z.writestr(zipfile.ZipInfo(f'{i:02}/{chr(65+j)}.wav'),c)
    # Public report contains no key, audio, time series, per-event times or votes.
    report=b64(json.dumps(res).encode())
    Path('results.html').write_text('''<!doctype html><html lang="ja"><meta charset="utf-8"><title>WTW • Lab results</title>
<style>body{margin:6vw auto;width:88vw;font:18px system-ui}button{padding:1em}pre{overflow:auto}</style>
<h1>WTW • 測定結果 / Measurements</h1><p>投票後に開いてください。 Open after voting.</p>
<button id="open">結果を表示 / Reveal data</button><pre id="out"></pre>
<script>document.getElementById("open").onclick=function(){document.getElementById("out").textContent=JSON.stringify(JSON.parse(atob("'''+report+'''")),null,2);this.hidden=true}</script></html>''')
if __name__=='__main__':build()
