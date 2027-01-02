"""Build a private, offline, sample-aligned listening panel."""
import base64
import json
import sys
from pathlib import Path

from scipy.io.wavfile import read
from talk import FIRST, LAST, HERE

PAGE = """<!doctype html><html lang="ja"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Talk 02 · 局所試聴</title><style>STYLE</style>
<header>文心局　 /　 TALK 02</header><h1>「あ」の前後を聴く</h1>
sample_all_talk.wav　·　中央の100ミリ秒が対象です。
<section><select id="where" aria-label="位置"></select>
<button id="back">← 前</button><button id="next">次 →</button>
<label><input style="width:auto" type="checkbox" id="short"> 300 ms に拡大</label>
<p><button id="raw">原音</button><button id="control">往復のみ</button></p>
<div id="variants"></div><button id="stop">停止</button>
<details id="key"><summary>正解表を開く</summary><p id="legend"></p></details></section>
<small>往復のみは .koe を通した音です。A〜C はそこから候補部分の音色と息を合成値に替えました。
順番は区間ごとにランダムです。各ボタンで同じ位置から再生します。端に5 ms のフェードを付けています。
録音の一部を含みます。ローカル試聴用です。</small>
<script>
const data=DATA, el=id=>document.getElementById(id)
let ctx,current
function stop(){if(current)current.stop();current=null}
function play(k,b){
 stop()
 ctx??=new AudioContext()
 ctx.resume()
 const pcm=new Int16Array(Uint8Array.from(atob(data[el('where').value][k]),c=>c.charCodeAt(0)).buffer)
 const n=el('short').checked?7200:24000
 const buf=ctx.createBuffer(1,n,24000), out=buf.getChannelData(0)
 for(let j=0;j<n;j++)out[j]=pcm[j+(24000-n)/2]/32768*Math.min(1,j/120,(n-1-j)/120)
 current=ctx.createBufferSource();current.buffer=buf;current.connect(ctx.destination);current.start()
 document.querySelectorAll('button').forEach(v=>v.classList.toggle('on',v===b))
}
const menu=el('where'), names=['従来','控えめ','明るめ'],orders={}
for(const t of Object.keys(data)){
 menu.add(new Option((t/100).toFixed(2)+' 秒 〜 '+((+t+10)/100).toFixed(2)+' 秒',t))
 const a=orders[t]=[0,1,2]
 for(let i=2;i;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}
}
function refresh(){
 stop();el('key').open=false;el('variants').replaceChildren()
 document.querySelectorAll('button').forEach(v=>v.classList.remove('on'))
 el('legend').textContent=orders[menu.value].map((v,i)=>{
  const b=document.createElement('button');b.textContent='ABC'[i];b.onclick=()=>play(v+2,b)
  el('variants').append(b);return b.textContent+'　'+names[v]
 }).join('　／　')
}
menu.onchange=refresh
for(const [id,d] of [['back',-1],['next',1]])el(id).onclick=()=>{menu.selectedIndex=(menu.selectedIndex+d+menu.length)%menu.length;refresh()}
el('raw').onclick=()=>play(0,el('raw'));el('control').onclick=()=>play(1,el('control'))
el('stop').onclick=stop;refresh()
</script></html>"""


def build(src, root):
    clips = {i: [] for i in FIRST + LAST}
    modes = ['control', 'originalBoth', 'soft', 'shelf15']
    for path in [src] + [root/'context'/(m+'.wav') for m in modes]:
        sr, x = read(path)
        assert sr == 24000 and x.ndim == 1 and x.dtype == 'int16'
        for i in clips:
            center = (i+5)*240
            start = center-12000
            chunk = x[max(start, 0):center+12000]
            raw = bytes(max(-start, 0)*2) + chunk.astype('<i2').tobytes()
            clips[i].append(base64.b64encode(raw.ljust(48000, b'\0')).decode())
    css = (HERE/'ui.html').read_text().split('<style>')[1].split('</style>')[0]
    (root/'listen.html').write_text(PAGE.replace('STYLE', css).replace('DATA', json.dumps(clips)))


if __name__ == '__main__':
    build(*map(Path, sys.argv[1:]))
