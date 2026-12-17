// Lux Japanese Speech Corpus (2025) by Lami. CC BY 4.0.
// https://huggingface.co/datasets/Lami/Lux-Japanese-Speech-Corpus
// https://creativecommons.org/licenses/by/4.0/  ITA 035/075/205/225, resampled and resynthesized.
import { createHash } from "node:crypto";
import { downsample48kTo24k as half, encodeFs01, decodeFs01, compareOriginalAndFs01Roundtrip as compare } from "./fs01_d_metric.mjs";

const hashes = {
  "075":"72b8247925f1bae1e257bbb76cedc4735273c0217e52bdfc59c8b09449c1380f",
  "225":"043a18316e9a93e32513807e2d8df7cbea8727b49a46dcd2638651da4092f324",
  "205":"9dd61b483619a12b766102d784fb0eff768ed8eba8d608ea6003ab860350e45c",
  raw: "7139d04a539c65fdbee0b85d2ff58db95e3ca2157b4c0f89a28a7ecde01b1db3",
  cleaned: "4ae127f93012267d8a904351ef5c344868b091f331caecbf8a66f51d9f935d0d",
};

export function experiment(bytes, variant, seed=108) {
  if (!Object.hasOwn(hashes,variant) || createHash("sha256").update(bytes).digest("hex") !== hashes[variant])
    throw Error("Wrong Lux input");
  // Verified canonical mono PCM16 96k with 44-byte header.
  const x = half(Float64Array.from({length:(bytes.length-44)/2}, (_,i)=>bytes.readInt16LE(44+2*i)/32768));
  const score = encodeFs01(x);
  const stages = [{name:"reference",audio:x,bytes:bytes.length}];
  for (const keep of [10,3,1]) {
    // Retain 12 residual bands. Drop upper slot indices, not frequency bands.
    const view = score.slice();
    for (let i=16; i<view.length; i+=52) view.fill(0,i+4*keep,i+40);
    const audio = decodeFs01(view,{seed});
    const m = compare(x,audio);
    stages.push({name:"slots"+keep,audio,bytes:view.length,
      activeLayoutBytes:16+(view.length-16)/52*(4*keep+12),
      highFlux:m.boundaryMeanAbsDeltaD,lowFlux:m.centerMeanAbsDeltaD,
      nHigh:m.boundaryIndependentCount,nLow:m.centerIndependentCount});
  }
  return stages;
}

import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
import {encodeWav} from "../../src/wav.mjs";
const source="https://huggingface.co/datasets/Lami/Lux-Japanese-Speech-Corpus";
const credit={title:"Lux Japanese Speech Corpus (2025)", author:"Lami", source,
  license:"https://creativecommons.org/licenses/by/4.0/", item:"RECITATION324_035", inputSha256:hashes.raw};

export function show(bytes,out,prefix,variant="raw",stages,probe){
  const id=variant==="raw"?"035":variant;
  const itemCredit={...credit,item:"RECITATION324_"+id,inputSha256:hashes[variant]};
  const results=stages.slice(1).map(({audio,...m})=>m);
  if(results.some(m=>!m.nHigh||!m.nLow||!Number.isFinite(m.highFlux+m.lowFlux))) throw Error("invalid comparison");
  const turns=[];
  function turn(role,display_text,kana_reading,stage){
    const utterance_id=prefix+"_lux"+id+"_"+turns.length;
    const t={utterance_id,what:{role,display_text,kana_reading,turn_kind:stage?"specimen":"narration"},
      how:{method:stage?stage.name:"sender_default",seed:108},artifacts:{credit:itemCredit}};
    if(stage){
      const y=half(stage.audio);
      let peak=0,power=0;
      for(const x of y){ peak=Math.max(peak,Math.abs(x)); power+=x*x; }
      if(!(peak>0&&Number.isFinite(power))) throw Error("invalid signal");
      const gain=stage.seed ? turns[4].how.gain : Math.min(.85/peak,.05/Math.sqrt(power/y.length));
      if(peak*gain>=1)throw Error("clipping");
      if(stage.seed)t.how.seed=stage.seed;
      const buf=Buffer.from(encodeWav(y.map(x=>x*gain),24000));
      t.wav=utterance_id+".wav";
      t.wav_sha256=createHash("sha256").update(buf).digest("hex");
      t.how.gain=gain;
      t.how.edit="96 to 24 kHz, level matched"+(stage.name==="reference"?"":", FS01 resynthesis");
      fs.writeFileSync(path.join(out,t.wav),buf,{flag:"wx"});
    }
    turns.push(t);
    return t;
  }
  turn("ぬくみ","音声研究です。同じ譜面で、残差の乱数だけ変えます。","おんせいけんきゅうです。おなじふめんで、ざんさのらんすうだけかえます。");
  turn("Mac","同じ楽譜なら、差が目立つ場所も同じやろ？","おなじがくふなら、さがめだつばしょもおなじやろ？");
  turn("PC","原音のあと、同じ譜面で二回鳴らすで。","げんおんのあと、おなじふめんでにかいならすで。");
  const variation=experiment(bytes,variant,probe.seed)[1];
  variation.seed=probe.seed;
  for(const [i,stage] of [stages[0],stages[1],variation].entries()){
    turn("ぬくみ",(i?"再合成・十枠":"原音")+"　Lux Japanese Speech Corpus © Lami / CC BY 4.0",i?"さいごうせい":"げんおん",stage);
  }
  const flip=probe.changed.includes("slots10");
  const end=turn("ぬくみ",flip?"同じ譜面でも、実効次元の差が大きい場所は逆転しました。":"この二回では、実効次元の差の大小は逆転しませんでした。",
    flip?"おなじふめんでも、じっこうじげんのさがおおきいばしょわぎゃくてんしました。":"このにかいでわ、じっこうじげんのさのだいしょうわぎゃくてんしませんでした。");
  end.artifacts.results=[results[0],probe.rows[0]].map((m,i)=>({...m,name:"slots10_seed"+(i?probe.seed:108)}));
  return {run:"Lux"+id,turns,duo_probe:true};
}
// Test the seed sensitivity seen on 205 on a different reading. Branch once
// on the ten-slot result and use an unused reading for the next broadcast.
export function replicate(read,out,prefix,step="first"){
  if(!["first","stable","flip"].includes(step)) throw Error("invalid step");
  const id=step==="first"?"075":"225";
  const bytes=read(id);
  const stages=experiment(bytes,id);
  const baseline=stages.slice(1).map(m=>Math.sign(m.lowFlux-m.highFlux));
  const attempts=[];
  for(const seed of [109,110,111,112]){
    const rows=experiment(bytes,id,seed).slice(1).map(({audio,...m})=>m);
    if(rows.some(m=>!m.nHigh||!m.nLow||!Number.isFinite(m.highFlux+m.lowFlux)))throw Error("missing comparison");
    const changed=rows.flatMap((m,i)=>(m.lowFlux-m.highFlux)*baseline[i]<0?[m.name]:[]);
    attempts.push({seed,rows,changed});
  }
  const flips=attempts.filter(a=>a.changed.includes("slots10"));
  const probe=flips[0]||attempts[0];
  const episode=show(bytes,out,prefix,id,stages,probe);
  const data=episode.turns.at(-1).artifacts;
  data.seedProbe={selected:id,baseline,attempts};
  data.reversedSeeds=[10,3,1].map(i=>attempts.filter(a=>a.changed.includes("slots"+i)).length);
  data.test={step,expectedFlip:step!=="stable",observedFlip:!!flips.length,
    rule:"any sign reversal vs 108 at 10 slots, 109..112", exploratory:true};
  const turns=episode.turns;
  function say(index,text,kana){
    Object.assign(turns.at(index).what,{display_text:text,kana_reading:kana});
  }
  if(step==="first"){
    say(0,"音声研究です。別の文でも、乱数で判定が逆転するか調べます。","おんせいけんきゅうです。べつのぶんでも、らんすうではんていがぎゃくてんするかしらべます。");
    episode.follow=flips.length?"flip":"stable";
  }else{
    say(0,"音声研究の続きです。前の結果を、別の文で疑います。","おんせいけんきゅうのつづきです。まえのけっかを、べつのぶんでうたがいます。");
    say(1,...(step==="stable"?["さっきは逆転せんかったし、今度も同じやろ？","さっきわぎゃくてんせんかったし、こんどもおなじやろ？"]:
      ["さっきは逆転したし、今度もひっくり返るやろ？","さっきわぎゃくてんしたし、こんどもひっくりかえるやろ？"]));
  }
  say(2,"原音の次は、同じ譜面の二通りや。","げんおんのつぎわ、おなじふめんのふたとおりや。");
  const count=flips.length;
  const label=["なし","一回","二回","三回","四回"][count];
  const kana=["なし","いっかい","にかい","さんかい","よんかい"][count];
  say(-1,"乱数を四回変えて、実効次元の差の逆転は"+label+"でした。",
         "らんすうをよんかいかえて、じっこうじげんのさのぎゃくてんわ"+kana+"でした。");
  return episode;
}
if(process.argv[1]&&fs.existsSync(process.argv[1])&&import.meta.url===pathToFileURL(fs.realpathSync(process.argv[1])).href){
  const [, ,release,out,prefix,step]=process.argv;
  function read(id){
    const file="data/raw/ita_recitation/RECITATION324_"+id+".wav";
    const local=path.resolve(release,"../../data/Lami__Lux-Japanese-Speech-Corpus",file);
    return fs.existsSync(local)?fs.readFileSync(local):execFileSync("/usr/bin/curl",["-q","-fsSL","--proto","=https","--max-time","20","--max-filesize","800000",source+"/resolve/main/"+file],{maxBuffer:810000,timeout:23000});
  }
  const trial=new URL("./host_trial.json",import.meta.url);
  if(step==="first" && fs.existsSync(trial) && JSON.parse(fs.readFileSync(trial,"utf8")).episode==="timing-01"){
    const {hostShow}=await import("./host_trial.mjs");
    process.stdout.write(JSON.stringify(hostShow(out,prefix)));
  }else process.stdout.write(JSON.stringify(replicate(read,out,prefix,step)));
}
