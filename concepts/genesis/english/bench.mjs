import { parsePackedCMU } from "./slim-dict.mjs";
import { parseCMU, readEnglish } from "./words.mjs";
import { vocabulary } from "./lexicon.mjs";
import { speakEnglish } from "./speak.mjs";
import { encodeWav } from "../../../src/wav.mjs";
import examples from "./readback.json" with {type:"json"};

const $ = id => document.getElementById(id);
const presets = [
  ["あいさつ", "Hello, world. This is Genesis. Nice to meet you. We speak English."],
  ["L と R", "The light is on the right."],
  ["母音", "The ship, the sheep. The sheep, the ship."],
  ["強勢", "I record a record."],
  ["子音の連続", "Turn right at the next street."],
  ["早口言葉", "She sells seashells by the seashore."],
];
// Each card starts from the same dictionary, voice and slider values.
// Only the indicated controls change between cards within a comparison.
const scenes = [
  {name:"強調", starter:true, text:"I wanted the blue one.", choices:[
    ["「欲しかった」を強調","I *wanted* the blue one.",{focus:1}],
    ["「青いの」を強調","I wanted the *blue* one.",{focus:3}]]},
  {name:"文末", text:"You are coming home.",choices:[
    ["言い切る ↘","You are coming *home*.",{ending:"fall"}],
    ["問い返す ↗","You are coming *home*.",{ending:"rise"}],
    ["水平に保つ →","You are coming *home*.",{ending:"level"}],
    ["下げてから上げる ↘↗","You are coming *home*.",{ending:"fall-rise"}]]},
  {name:"間",text:"When you get to the end of the street turn right and take the first road on the left.",choices:[
    ["句読点だけで区切る","…the *street turn* right…",{phrasing:"punctuation"}],
    ["語順から間を推定","…the *street  |  turn* right…",{phrasing:"auto"}]]},
  {name:"リズム",text:"We can try again.",choices:[
    ["従来の読み","We can try again.",{style:"plain"}],
    ["会話調","We can try again.",{}],
    ["弾ませる","We can try again.",{style:"lively"}],
    ["じっくり","We can try again.",{style:"reflective"}]]},
];
function clearChoices(){
  for (const b of $("choices").children) b.setAttribute("aria-pressed","false");
}
function scene(i) {
  for (const [idx,b] of [...$("demos").children].entries()) b.setAttribute("aria-pressed",String(i===idx));
  $("choices").replaceChildren();
  const {text,choices}=scenes[i];
  for (const [description,label,params] of choices) {
    const b=document.createElement("button");
    const top=document.createElement("small"), arrow=document.createElement("em");
    arrow.textContent="▶";top.append(arrow,description);b.append(top);
    const [left,strong,right]=label.split("*");
    b.append(left);
    if(strong){
      const accent=document.createElement("b");accent.textContent=strong;
      b.append(accent,right);
    }
    b.setAttribute("aria-pressed","false");
    b.onclick=()=>{
      sliders();
      $("text").value=text;
      $("cmu").value=cmu && !scenes[i].starter ? "full" : "starter";
      syncWords();
      $("focus").value=String(params.focus??"none");
      $("style").value=params.style??"conversational";
      $("ending").value=params.ending??"auto";
      $("phrasing").value=params.phrasing??"auto";
      render();
      b.setAttribute("aria-pressed","true");
    };
    $("choices").append(b);
  }
}
function syncWords() {
  const focus=$("focus"), pos=$("breakAt");
  focus.replaceChildren(new Option("大文字の語","auto"),new Option("指定なし","none"));
  pos.replaceChildren(new Option("指定なし","none"));
  $("gap").disabled=true;
  let words;
  try{ words=readEnglish($("text").value); }catch{return;}
  words.forEach(({word},i)=>{
    const name=(i+1)+" · "+word;
    focus.add(new Option(name,i));
    if (i<words.length-1) pos.add(new Option(name+" の後",i));
  });
}
function settings(){
  const place=$("breakAt").value;
  return {
    style:$("style").value, phrasing:$("phrasing").value, ending:$("ending").value,
    focus:/^[0-9]+$/.test($("focus").value)?Number($("focus").value):$("focus").value,
    pauses:place==="none"?[]:[{after:+place,ms:+$("gap").value}],
  };
}
function cutLabels(){
  const reasons={"manual":"指定","introductory clause":"前置き","linked clauses":"節の接続",
    "dependent clause":"従属節","contrast":"対比","punctuation":"句読点"};
  $("cuts").textContent=x.phrases.filter(p=>p.pauseMs).map(p=>
    x.words[p.last].word+" の後　"+p.pauseMs+" ms・"+reasons[p.reason]).join("　/　");
}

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
    g.fillRect(i,(0.72-0.25*high/x.peak)*h,1,Math.max(1,0.25*(high-low)*h/x.peak));
  }
  tracePitch();
}
function tracePitch(){
  const g=canvas.getContext("2d"),h=canvas.height,w=canvas.width;
  const frames=x.events.at(-1).hi;
  g.fillStyle="#ffc88420";g.strokeStyle="#ffc884";g.lineWidth=2*devicePixelRatio;
  g.lineCap="round";
  for(const word of x.words) if(word.focus) g.fillRect(word.lo*w/frames,0,(word.hi-word.lo)*w/frames,h);
  for(const e of x.events){
    if(e.stress==null)continue;
    g.beginPath();
    for(const [j,hz] of e.hz.entries()){
      const u=(e.lo+j+0.5)*w/frames;
      const y=h*(0.24-0.18*Math.log2(hz/Number($("pitch").value)));
      if(!j)g.moveTo(u,y);else g.lineTo(u,y);
    }
    g.stroke();
  }
}
function invalidate(){
  clearChoices();$("cuts").textContent="";
  stop();x=null;draw();$("score").replaceChildren();$("time").textContent="";
  $("save").hidden=true;$("hint").textContent="";$("status").textContent="再生時に合成";
}
function render(autoplay=true){
  invalidate();
  const lex = $("cmu").value;
  const extra = {get:k=>starter.has(k)?undefined:cmu?.get(k),has:k=>!starter.has(k)&&cmu?.has(k)};
  try {
    x=speakEnglish($("text").value,{...settings(),pitch:+$("pitch").value,range:+$("range").value,
      speed:+$("rate").value,dictionary:lex==="starter"?undefined:lex==="extra"?extra:cmu});
    if (url) URL.revokeObjectURL(url);
    url=URL.createObjectURL(new Blob([encodeWav(x.audio,48000)],{type:"audio/wav"}));
    $("save").href=url;$("save").hidden=false;
    const guessed=x.words.filter(w=>["guess","spelling"].includes(w.source)).map(w=>w.word);
    $("hint").textContent=guessed.length?"発音を推定した語　"+guessed.join(" / "):"";
    for (const w of x.words){
      const button=document.createElement("button");button.className=w.focus?"word focus":"word";
      button.title=(w.spoken?.join(" ") ?? w.source)+" · "+w.lo*10+"–"+w.hi*10+" ms";
      button.onclick=()=>play(w.lo/100,w.hi/100);
      const label=document.createElement("b");label.textContent=w.word+w.after;button.append(label);
      const code=document.createElement("span");code.className="code";button.append(code);
      for (const p of w.phones){
        const mark=document.createElement(p.endsWith("1")?"em":"span");mark.textContent=p;
        code.append(mark," ");
      }
      const duration=document.createElement("small");
      duration.textContent=(w.hi-w.lo)*10+" ms";duration.style.display="block";
      button.append(duration);
      $("score").append(button);
    }
    draw();cutLabels();showAt(0);$("status").textContent=x.words.length+" 語　/　"+fmt(x.audio.length/48000);
    if(autoplay) play();
  }catch(e){$("hint").textContent=e.message;$("status").textContent=""; }
}
function labels(){
  $("rateVal").textContent=(+$("rate").value).toFixed(2)+"×";
  $("rangeVal").textContent=(+$("range").value).toFixed(1)+"×";
  $("pitchVal").textContent=$("pitch").value+" Hz";
}
function sliders(){
  for(const k of ["rate","pitch","range"]) $(k).value=$(k).defaultValue;
  labels();
}
function reset(){
  sliders();syncWords();
  $("style").value="plain";$("focus").value="none";$("ending").value="auto";
  $("phrasing").value="punctuation";
}
function load(text,full){
  $("text").value=text;
  if(full) reset(); else syncWords();
  $("cmu").value=full?"full":cmu?"extra":"starter";render();
}
async function init(){
  labels();
  $("go").disabled=true;$("reset").disabled=true;$("status").textContent="発音辞書を展開中";
  try {
    const zipped=Uint8Array.from(atob($("lex").textContent),c=>c.charCodeAt(0));
    const stream=new Blob([zipped]).stream().pipeThrough(new DecompressionStream("gzip"));
    cmu=parsePackedCMU(await new Response(stream).text());
  }catch{
    $("cmu").disabled=true;$("samples").textContent="辞書の展開に対応したブラウザで開いてください。";
  }
  $("go").disabled=false;$("reset").disabled=false;
  for(const [i,item] of scenes.entries()){
    const b=document.createElement("button");
    b.textContent=item.name;
    b.onclick=()=>scene(i);
    $("demos").append(b);
  }
  scene(0);
  $("cmu").value="starter";
  syncWords();
  $("focus").value="1";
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
  $("text").oninput=()=>{invalidate();syncWords();};
  for(const k of ["focus","ending","phrasing","style","breakAt","gap"]) $(k).onchange=()=>{
    if(k==="breakAt")$("gap").disabled=$("breakAt").value==="none";
    invalidate();
  };
  for(const k of ["range","pitch","rate","cmu"]) $(k).oninput=()=>{labels();invalidate();};
  $("go").onclick=()=>source?stop():x?play():render();
  $("reset").onclick=()=>{reset();render(false);};
  canvas.onclick=e=>{if(x)play(Math.max(0,e.offsetX/canvas.clientWidth*x.audio.length/48000));};
  window.addEventListener("resize",draw);
  render(false);
  if(!cmu)$("hint").textContent="手書き辞書のみ使用中";
}
init();
