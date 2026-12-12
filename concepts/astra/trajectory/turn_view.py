"""Offline audio with synchronized band-level traces around selected events."""
import json,sys
from pathlib import Path
import numpy as np
from turns import levels,read
from listen import clip

src,out=map(Path,sys.argv[1:])
signals=[read(src)[1]]+[read(out/'test'/f'talk_{k}.wav')[1] for k in ('ref','ahead','halt','axis')]
y=levels(src)
rows=[]
for i in [3048,2549,3287,3623,4128,4191]:
    vals=y[i-12:i+13]
    left=vals[12]-vals[10]
    right=vals[14]-vals[12]
    turn=(left*right<0)&(np.minimum(abs(left),abs(right))>=2)
    delta=abs(vals[16]-vals[14])-abs(right)
    center=i*240+120
    waves=[]
    for x in signals:
        chunk=x[center-14400:center+14400].astype(float)
        chunk[:120]*=np.linspace(0,1,120)
        chunk[-120:]*=np.linspace(1,0,120)
        waves.append(clip(chunk))
    rows.append(dict(t=center/24000,y=vals.round(2).tolist(),turn=turn.tolist(),
                     delta=delta.round(2).tolist(),waves=waves))
html="""<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>TURN 01 · 文心局</title>
<style>
*{box-sizing:border-box}body{background:#10242a;color:#fff6e4;font:16px/1.6 system-ui;max-width:820px;padding:22px;margin:auto}b{color:#8aebcd}h1{font-size:26px;margin:12px 0}button,select{font:inherit;color:inherit;background:#1c3840;border:1px solid #55767d;border-radius:9px;padding:8px;margin:3px;cursor:pointer}button.on{background:#ffce80;color:#10242a}small{color:#bed1ce}audio,svg{width:100%;display:block;margin:12px 0}section{background:#173139;border-radius:14px;padding:14px}table{width:100%;font-size:14px;text-align:right}td:first-child,th:first-child{text-align:left}
</style><b>文心局　 /　 TURN 01</b><h1>声の折り返しを追う</h1>
<select id="menu" aria-label="観測位置"></select><button id="zoom">中央の240 msを再生</button>
<div id="buttons"></div><audio controls></audio>
<section><b>原音の帯域レベル　−75 〜 0 dB</b>
<svg viewBox="0 0 600 270" id="plot"></svg>
<table><thead><tr><th>周波数 Hz</th><th>折り返し</th><th>速さの増減</th></tr></thead><tbody></tbody></table></section>
<p>中央の白線が観測位置。原音の前後20 msで、両側とも2 dB以上動き向きが変われば ↩ 。速さの増減は、直後20 msの変化幅に比べて、さらに次の20 msの変化幅が何 dB 増減したかを示します。</p>
<small>音は各1.2秒。グラフはどの再生条件でも原音の中央240 msを表示。経由点の時刻は録音に合わせています。例は変化が見やすい箇所を選びました。録音を含むため手元での試聴用です。</small>
<script>
const data=DATA,menu=document.querySelector('select'),audio=document.querySelector('audio'),plot=document.querySelector('svg')
const colors=['#ffb570','#8bdbf9','#c6a4ff','#83edac','#ff92bc'],bands=['150–750','750–1500','1500–3000','3000–6000','6000–10500']
let mode=0,short=false
const row=()=>data[menu.selectedIndex]
data.forEach(d=>menu.add(new Option(d.t.toFixed(3)+' 秒',d.t)))
function loadAudio(){
 short=false;audio.pause();audio.src='data:audio/wav;base64,'+row().waves[mode]
 document.querySelectorAll('#buttons button').forEach((b,j)=>b.classList.toggle('on',mode===j))
}
function draw(){
 loadAudio()
 let d=row(),s=''
 for(let k=-6;k<=6;k++){
 let x=300+k*46;s+='<path stroke="'+(k?'#35565c':'white')+'" d="M'+x+' 8v228"/>'
 if(k%2===0)s+='<text x="'+x+'" y="258" text-anchor="middle" fill="#eee">'+(k*20)+'</text>'}
 let tab=''
 bands.forEach((name,j)=>{
 let y=i=>12-2.94*d.y[i][j]
 s+='<polyline fill="none" stroke="'+colors[j]+'" stroke-width="2.7" points="'+d.y.map((_,i)=>(24+23*i)+','+y(i)).join(' ')+'"/>'
 if(d.turn[j])s+='<circle cx="300" cy="'+y(12)+'" r="6" fill="'+colors[j]+'"/>'
 tab+='<tr style="color:'+colors[j]+'"><td>'+name+'</td><td>'+(d.turn[j]?'↩':'–')+'</td><td>'+d.delta[j].toFixed(2)+' dB</td></tr>'})
 plot.innerHTML=s+'<path id="cursor" stroke="#fff" stroke-width="3" stroke-dasharray="5 3"/>'
 document.querySelector('tbody').innerHTML=tab
}
;['原音','L1','先読み','全成分停止','成分別'].forEach((name,j)=>{
 const b=document.createElement('button');b.textContent=name;b.onclick=()=>{mode=j;loadAudio();audio.play()};document.querySelector('#buttons').append(b)})
menu.onchange=draw;draw()
document.querySelector('#zoom').onclick=()=>{short=true;audio.currentTime=.48;audio.play()}
function tick(){
 let t=audio.currentTime
 if(short&&t>=.72){audio.pause();short=false}
 document.querySelector('#cursor').setAttribute('d',t>=.48&&t<=.72?'M'+(300+(t-.6)*2300)+' 8v228':'')
 if(!audio.paused)requestAnimationFrame(tick)
}
audio.onplay=tick
</script></html>"""
(out/'listen.html').write_text(html.replace('DATA',json.dumps(rows)))
