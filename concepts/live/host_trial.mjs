// One paired trial. Only pass the checked-in, digest-pinned AKINA source to Node.
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {encodeWav} from "../../src/wav.mjs";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

export function advance(a,b){
  assert(a.part==="A"&&b.part==="B"&&a.pin===b.pin);
  assert.deepEqual(a.times,b.times);
  assert.deepEqual(a.result[0],b.result[0]);
  assert(a.result.length===5&&b.result.length===5);
  const rows=a.result.concat(b.result.slice(1));
  const deltas=a.times.map((t,i)=>[t,...[0,1,2,3].map(j=>
    rows.reduce((s,r)=>s+r[i][j]-r[0][j],0)/rows.length)]);
  // Exploratory preference only. No claim of listener preference or ASR.
  const options=deltas.slice(1).filter(([t,m,c,s,u])=>m>0&&c<0&&s>0&&u>=0);
  const next=options.length===1?options[0][0]:a.times[0];
  const step=Math.floor(Math.abs(a.times[0]-a.times[1])/2);
  return {deltas,next,step,argv:step&&next-step>=10&&next+step<=60?
    ["A","B"].map(p=>[p,String(next),String(step)]):[]};
}

export function hostShow(out,prefix){
 const revision="3c4a4799ecbf2010909a887eac59f63e537c14d1";
 const url="https://raw.githubusercontent.com/poidowl/Nice_boat_period/"+revision+"/mini_bunshinkyoku/src/kuda/akina.cjs";
 const source=execFileSync("curl",["-q","-fsSL","--max-time","25","--proto","=https",url]).toString().replace(/\r\n/g,"\n");
 const hash=x=>createHash("sha256").update(x).digest("hex");
 assert.equal(hash(source),"46026970d4eb7dae65a66aab82c254b20a9411d1ebade59a44fa3623db3f6824");
 const kana="きょうのけっかを、いっしょにみてみましょう";
 const render=t=>{
  const input=source.replace("}, T: 20, Tvc:","}, T: "+t+", Tvc:").replace(/^var local = .*$/m,"var local = false;");
  const buf=execFileSync(process.execPath,["-",kana],{input,timeout:12000});
  const off=4+4*buf.readUInt32LE();
  assert(off>4&&buf.length>off&&(buf.length-off)%960===0);
  const x=new Int16Array(buf.buffer.slice(buf.byteOffset+off,buf.byteOffset+buf.length));
  // Same 81 tap Blackman decimation as the station.
  const h=Array.from({length:81},(_,j)=>{
   const k=j-40,w=Math.PI*k/40;
   return (k?Math.sin(Math.PI*.46*k)/(Math.PI*k):.46)*(.42+.5*Math.cos(w)+.08*Math.cos(2*w));
  });
  const sum=h.reduce((a,b)=>a+b);
  const pcm=Float64Array.from({length:x.length/2},(_,i)=>h.reduce((a,c,j)=>a+c*(x[2*i+j-40]||0),0)/sum/32768);
  assert(pcm.length<24e3*30&&pcm.some(x=>Math.abs(x)>.02)&&pcm.every(x=>Math.abs(x)<1));
  return Buffer.from(encodeWav(pcm,24000));
 };
 const clips=[render(30),render(20)];
 assert(clips[0].length===clips[1].length&&!clips[0].equals(clips[1]));
 fs.mkdirSync(out,{recursive:true});
 const turns=[];
 function add(role,display_text,kana_reading,i){
  const utterance_id=prefix+"_timing_"+turns.length;
  const t={utterance_id,what:{role,display_text,kana_reading,turn_kind:i==null?"narration":"specimen"},
    how:i==null?{method:"sender_default"}:{method:"AKINA FS01 Sparkless",revision,T:[30,20][i]},
    artifacts:{trial:"02d1f68",comparison:"same kana, same mora marks"}};
  if(i!=null){
    t.wav=utterance_id+".wav"; t.wav_sha256=hash(clips[i]);
    fs.writeFileSync(path.join(out,t.wav),clips[i],{flag:"wx"});
  }
  turns.push(t);
 }
 add("Mac","ぬくみさんの滑舌研究。前の声から、新しい声の順やで。","ぬくみさんのかつぜつけんきゅう。まえのこえから、あたらしいこえのじゅんやで。");
 for(let i=0;i<2;i++)add("ぬくみ","今日の結果を、一緒に見てみましょう。",kana,i);
 add("PC","同じ台詞で、母音に移る時間を十ミリ秒縮めたんやね。","おなじせりふで、ぼいんにうつるじかんをじゅうみりびょうちぢめたんやね。");
 return {run:"AKINA timing",turns};
}
