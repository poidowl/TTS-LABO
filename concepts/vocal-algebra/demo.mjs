import {mkdirSync, writeFileSync} from "node:fs"
import {join} from "node:path"
import {encodeWav} from "../../src/wav.mjs"
import {probe} from "./probe.mjs"

const [dir,a="a",b="u"]=process.argv.slice(2)
if(!dir) throw Error("node concepts/vocal-algebra/demo.mjs NEW_DIRECTORY [a u]")
const {left,right,report}=probe(a,b)
const {sr,hop,frames,order,model}=report
mkdirSync(dir)
const save=(name,data)=>writeFileSync(join(dir,name),data)
save("report.json",JSON.stringify(report,null,2))

// Measurements precede audition gain and fades. Both paths use the same gain.
const peak=x=>x.reduce((p,v)=>Math.max(p,Math.abs(v)),0)
const gain=.76/Math.max(peak(left),peak(right))
function clip(x,start,end) {
  const y=x.slice(start*hop,end*hop)
  return y.map((v,i)=>v*gain*Math.min(1,i/96,(y.length-1-i)/96))
}
const tracks={}
for(const [key,start,end] of [["whole",0,54],["before",0,10],["after",30,54]]) {
  const first=clip(left,start,end), second=clip(right,start,end)
  const pair=new Float32Array(first.length*2+Math.round(.32*sr))
  pair.set(first)
  pair.set(second,first.length+Math.round(.32*sr))
  tracks[key]=key+".wav"
  save(tracks[key],encodeWav(pair,sr))
}

const kana=s=>[...s].map(c=>({a:"ア",i:"イ",u:"ウ",e:"エ",o:"オ"})[c]).join("・")
const player=(key,label)=>`<label>${label}<audio controls preload="none" src="${tracks[key]}"></audio></label>`
function chart(field,title) {
  const max=Math.max(...frames.map(f=>f[field]??0))
  return `<h3>${title}　<small>最大 ${max.toPrecision(4)}</small></h3>
    <svg viewBox="0 0 540 103" role="img" aria-label="${title}">
    <rect width="540" height="80" fill="#e0eee8"/><rect x="100" width="200" height="80" fill="#f4e4cf"/>
    ${frames.map((r,i)=>{
      const y=max?76*(r[field]??0)/max:0
      return `<rect x="${10*i+1}" y="${80-y}" width="8" height="${y}" fill="${i>=10&&i<30?"#ba592b":"#00796d"}"><title>${r.ms} ms · ${r[field]?.toPrecision(4)??"—"}</title></rect>`
    }).join("")}
    <g font-size="11" fill="#18372f"><text y="96">エ</text><text x="100" y="96">100 ms　順序交換</text><text x="300" y="96">300 ms　共通のイ</text></g></svg>`
}
save("index.html",`<!doctype html><html lang="ja"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>発声の順序と履歴</title>
<style>body{background:#f8f6f0;color:#18372f;max-width:760px;margin:30px auto;padding:0 16px;font:16px/1.6 system-ui}
section{background:white;padding:18px;margin:18px 0;border-radius:16px}h1,h2,h3{margin:8px 0}h3{font-size:16px}
small,a{color:#446862}audio{display:block;width:100%;margin:6px 0 15px}table{width:100%;font-variant-numeric:tabular-nums;border-collapse:collapse}
th,td{text-align:right;padding:5px;border-bottom:1px solid #dee8e4}</style>
<small>TTS-LABO　/　concepts/vocal-algebra　01</small><h1>順番を変えると、どこまで響く？</h1>
<section><h2>${kana(order[0])} → ${kana(order[1])}</h2>
${player("whole","全体を順に聴く")}${player("before","前のエだけ")}${player("after","後ろのイだけ")}
<small>各組は同じ順番。切り出し時に両端を2 msずつフェード。</small></section>
<section><h2>DM02 の出力</h2><p>緑は同じ指示、橙は入れ替えた部分。棒は10 msごとの絶対的な差の大きさ。縦軸は図ごとに異なります。</p>
${chart("pcmRms","波形差の実効値")}${chart("bandTV","6帯域の電力配分の差（全変動距離）")}
<a href="report.json">全フレームの数値</a></section>
<section><h2>緩和モデルの予測</h2><p>共通のイに入ってからの状態差（先の順 − 後の順、Hz）。DM02の計測値とは別の仮説です。</p>
<table><tr><th>経過</th><th>ΔF1</th><th>ΔF2</th><th>ΔF3</th></tr>
${model.filter(r=>[0,10,20,40,80,160,240].includes(r.ms)).map(r=>`<tr><td>${r.ms} ms</td>${r.gapHz.map(v=>`<td>${v.toFixed(3)}</td>`).join("")}</tr>`).join("")}
</table></section></html>`)
console.log(join(dir,"index.html"))
