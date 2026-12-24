import { parseCMU } from "./words.mjs";
import { vocabulary } from "./lexicon.mjs";
import { speakEnglish } from "./speak.mjs";
import { encodeWav } from "../../../src/wav.mjs";
import examples from "./readback.json" with {type:"json"};

const $ = id => document.getElementById(id);
const presets = [
  ["あいさつ", $("text").value],
  ["L と R", "The light is on the right."],
  ["母音", "The ship, the sheep. The sheep, the ship."],
  ["強勢", "I record a record."],
  ["子音の連続", "Turn right at the next street."],
  ["早口言葉", "She sells seashells by the seashore."],
];
const starter = parseCMU(vocabulary);
let cmu, ctx, source, x, url, raf;
const canvas=$("wave");
const fmt = t=>t.toFixed(2)+" s";
function showAt(t) {
  $("needle").style.left=(100*t/(x.audio.length/48000))+"%";
  $("time").textContent=fmt(t)+" / "+fmt(x.audio.length/48000);
  const idx=x.words.findIndex(w=>w.lo <= 100*t && 100*t<w.hi);
  Array.from($("score").children).forEach((el,i)=>el.classList.toggle("on",i===idx));
}
function stop() {
  cancelAnimationFrame(raf);
  if (source) {source.onended=null;source.stop();source=null;}
  $("go").textContent="▶ 再生";
  if (x) showAt(0);
}
function play(start=0, end=x.audio.length/48000) {
  stop();
  if (!ctx) ctx=new AudioContext();
  ctx.resume();
  const buf=ctx.createBuffer(1,x.audio.length,48000);
  buf.copyToChannel(x.audio,0);
  source=ctx.createBufferSource();
  source.buffer=buf;
  source.connect(ctx.destination);
  const origin=ctx.currentTime;
  source.onended=()=>{source=null;stop();};
  source.start(0,start,end-start);
  $("go").textContent="■ 停止";
  function tick(){showAt(Math.min(end,ctx.currentTime-origin+start));raf=requestAnimationFrame(tick);}
  tick();
}
function draw(){
  const width=canvas.width=Math.ceil(canvas.clientWidth*devicePixelRatio);
  const h=canvas.height=Math.ceil(canvas.clientHeight*devicePixelRatio);
  const g=canvas.getContext("2d");
  if (!x) return;
  g.fillStyle="#62dac5";
  const step=x.audio.length/width;
  for(let i=0;i<width;i++){
    let low=0,high=0;
    for(let j=Math.floor(i*step);j<Math.min(x.audio.length,(i+1)*step);j++){
      low=Math.min(low,x.audio[j]);high=Math.max(high,x.audio[j]);
    }
    g.fillRect(i,(0.5-0.46*high/x.peak)*h,1,Math.max(1,0.46*(high-low)*h/x.peak));
  }
}
function invalidate(){
  stop();x=null;draw();$("score").replaceChildren();$("time").textContent="";
  $("save").hidden=true;$("hint").textContent="";$("status").textContent="再生時に合成";
}
function render(autoplay=true){
  invalidate();
  const manual = !$("cmu").checked;
  const extra = {get:k=>starter.has(k)?undefined:cmu?.get(k),has:k=>!starter.has(k)&&cmu?.has(k)};
  try {
    x=speakEnglish($("text").value,{pitch:+$("pitch").value,range:+$("range").value,
      speed:+$("rate").value,dictionary:manual?extra:cmu});
    if (url) URL.revokeObjectURL(url);
    url=URL.createObjectURL(new Blob([encodeWav(x.audio,48000)],{type:"audio/wav"}));
    $("save").href=url;$("save").hidden=false;
    const guessed=x.words.filter(w=>w.source==="guess").map(w=>w.word);
    $("hint").textContent=guessed.length?"発音を推定した語　"+guessed.join(" / "):"";
    for (const w of x.words){
      const button=document.createElement("button");button.className="word";
      button.title=w.source+" · "+w.lo*10+"–"+w.hi*10+" ms";
      button.onclick=()=>play(w.lo/100,w.hi/100);
      const label=document.createElement("b");label.textContent=w.word+w.after;button.append(label);
      const code=document.createElement("span");code.className="code";button.append(code);
      for (const p of w.phones){
        const mark=document.createElement(p.endsWith("1")?"em":"span");mark.textContent=p;
        code.append(mark," ");
      }
      $("score").append(button);
    }
    draw();showAt(0);$("status").textContent=x.words.length+" 語　/　"+fmt(x.audio.length/48000);
    if(autoplay) play();
  }catch(e){$("hint").textContent=e.message;$("status").textContent=""; }
}
function labels(){
  $("rateVal").textContent=(+$("rate").value).toFixed(2)+"×";
  $("rangeVal").textContent=(+$("range").value).toFixed(1)+"×";
  $("pitchVal").textContent=$("pitch").value+" Hz";
}
function reset(){
  for(const k of ["rate","pitch","range"]) $(k).value=$(k).defaultValue;
  labels();invalidate();
}
function load(text,full){
  if(full)reset();
  $("text").value=text;$("cmu").checked=full;render();
}
async function init(){
  labels();
  $("go").disabled=true;$("status").textContent="発音辞書を展開中";
  try {
    const zipped=Uint8Array.from(atob($("lex").textContent),c=>c.charCodeAt(0));
    const stream=new Blob([zipped]).stream().pipeThrough(new DecompressionStream("gzip"));
    cmu=parseCMU(await new Response(stream).text());
  }catch{
    $("cmu").disabled=true;$("samples").textContent="辞書の展開に対応したブラウザで開いてください。";
  }
  $("go").disabled=false;
  for(const [label,text] of presets){
    const b=document.createElement("button");b.textContent=label;b.onclick=()=>load(text,false);$("presets").append(b);
  }
  if(cmu) for(const [i,e] of examples.entries()){
    const b=document.createElement("button");b.dataset.n=String(i+1).padStart(2,"0");
    b.className=e.match?"match":"diff";
    const title=document.createElement("b");title.textContent=e.prompt;
    const heard=document.createElement("small");heard.textContent="認識　"+e.heard;
    b.append(title,heard); b.onclick=()=>load(e.prompt,true);$("samples").append(b);
  }
  $("text").oninput=invalidate;
  for(const k of ["range","pitch","rate","cmu"]) $(k).oninput=()=>{labels();invalidate();};
  $("go").onclick=()=>source?stop():x?play():render();
  $("reset").onclick=()=>{reset();render(false);};
  canvas.onclick=e=>{if(x)play(Math.max(0,e.offsetX/canvas.clientWidth*x.audio.length/48000));};
  window.addEventListener("resize",draw);
  render(false);
  if(!cmu)$("hint").textContent="手書き辞書のみ使用中";
}
init();
