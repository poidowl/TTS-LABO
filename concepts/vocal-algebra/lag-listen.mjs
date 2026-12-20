import { writeFileSync } from "node:fs"
import { encodeWav } from "../../src/wav.mjs"
import { DM02_SR } from "../../neon/dm01/dm02_body_codec.mjs"
import { render, sweep, audioCheck } from "./lag.mjs"

const out=process.argv[2]
if(!out) throw Error("node concepts/vocal-algebra/lag-listen.mjs NEW.html")
const trials=[
  ["eauieoua",60],["euaiuoea",60],["eauieoua",120],["euaiuoea",120],["eauieoua",120,true]
].map(([seq,ms,control=false])=>{
  const scales=control?[1,1]:[1,4]
  const clips=scales.map(s=>render(seq,ms,s))
  const peak=Math.max(...clips.map(x=>x.reduce((p,v)=>Math.max(p,Math.abs(v)),0)))
  const audio=clips.map(x=>{
    const y=x.map((v,i)=>v*.8/peak*Math.min(1,i/240,(x.length-1-i)/240))
    return "data:audio/wav;base64,"+Buffer.from(encodeWav(y,DM02_SR)).toString("base64")
  })
  return {seq,ms,scales,audio,check:scales.map(s=>audioCheck(seq,ms,s))}
})
const data={trials,cases:sweep()}
writeFileSync(out,`<!doctype html><html lang="ja"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>時間が足らず？｜TTS-LABO</title>
<style>
body{background:#f4f2eb;color:#183633;font:16px/1.6 system-ui;margin:5vh auto;width:min(92%,640px)}
section{background:white;border-radius:18px;padding:20px;margin:18px 0}
b,small{color:#11695f;letter-spacing:.1em}h1{margin:.1em 0;font-size:32px}
button,a{font:inherit;border:1px solid #b8ceca;background:white;color:inherit;border-radius:12px;padding:10px;cursor:pointer}
button[aria-pressed=true],#finish,a{background:#145b53;color:white}button:disabled{opacity:.4}
div{display:flex;gap:8px;margin:6px 0 17px}button{flex:1}#play button{background:#fae1ac;border:none;font-weight:bold;font-size:20px}
table{width:100%;text-align:center;font-size:14px}td,th{border-bottom:1px solid #ddd;padding:6px 0}
</style><b>TTS-LABO　/　発声の代数 02</b><h1>時間が足らず？</h1>
<p>同じ母音列を聴き比べる全5問。音量を下げてから再生。両方を聴いて、直感で選んでください。回答はこの端末内だけに残ります。再読込でリセット。</p>
<section id="panel"></section><small>DM02　·　48 kHz　/　合成母音のみ</small>
<script>
const data=${JSON.stringify(data)}, panel=document.querySelector('#panel'), answers=[]
const order=[0,1,2,3,4]
for(let i=4;i>0;i--){const j=Math.floor(Math.random()*(i+1));[order[i],order[j]]=[order[j],order[i]]}
const flips=[0,0,1,1]
for(let i=3;i>0;i--){const j=Math.floor(Math.random()*(i+1));[flips[i],flips[j]]=[flips[j],flips[i]]}
flips.push(0)
const questions=['舌足らずに聞こえるのは？','かわいく感じるのは？','音の区切りが明瞭なのは？']
function show(){
 const id=order[answers.length], t=data.trials[id], flip=flips[id], votes=[], heard=new Set()
 panel.innerHTML='<b>0'+(answers.length+1)+'　/　05</b><div id="play"></div>'
 const next=document.createElement('button')
 next.id='finish';next.disabled=true;next.textContent=answers.length===4?'結果を見る':'次の比較へ'
 function ready(){next.disabled=heard.size<2||questions.some((_,i)=>!votes[i])}
 const player=new Audio()
 for(const [i,name] of ['A','B'].entries()){
  const btn=document.createElement('button');btn.textContent='▶ '+name
  btn.onclick=()=>{player.pause();player.src=t.audio[i^flip];player.onended=()=>{heard.add(i);btn.textContent='✓ '+name;ready()};player.play()}
  panel.querySelector('#play').append(btn)
 }
 questions.forEach((q,i)=>{
  const row=document.createElement('div');panel.append(q,row)
  for(const v of ['A','B','差なし','不明']){
   const b=document.createElement('button');b.textContent=v
   b.onclick=()=>{votes[i]=v;for(const el of row.children)el.setAttribute('aria-pressed',String(el===b));ready()}
   row.append(b)
  }
 })
 next.onclick=()=>{player.pause();answers.push({id,seq:t.seq,ms:t.ms,A:t.scales[flip],B:t.scales[1-flip],votes});if(answers.length<5)show();else finish()}
 panel.append(next)
}
function finish(){
 panel.innerHTML='<b>結果　/　時定数の倍率</b><p>×4 は ×1 より響きが目標に近づくのが遅い条件。同じ倍率の組は同一音声です。</p><table><tr><th>各音 ms</th><th>A</th><th>B</th><th>舌足らず</th><th>かわいい</th><th>明瞭</th></tr>'+answers.map(a=>'<tr>'+[a.ms,'×'+a.A,'×'+a.B,...a.votes].map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</table><p>1人の印象の記録です。人の発達や好み一般については推論できません。</p>'
 const a=document.createElement('a');a.textContent='回答と測定値を保存';a.download='lag-results.json'
 const report={questions,answers,cases:data.cases,trials:data.trials.map(({audio,...rest})=>rest)}
 a.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));panel.append(a)
}
show()
</script></html>`,{flag:"wx"})
