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

export function experiment(bytes, variant) {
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
    const audio = decodeFs01(view,{seed:108});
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

export function show(bytes,out,prefix,variant="raw",stages=experiment(bytes,variant)){
  const id=variant==="raw"?"035":variant;
  const itemCredit={...credit,item:"RECITATION324_"+id,inputSha256:hashes[variant]};
  const results=stages.slice(1).map(({audio,...m})=>m);
  if(results.some(m=>!m.nHigh||!m.nLow||!Number.isFinite(m.highFlux+m.lowFlux))) throw Error("invalid comparison");
  // Hypothesis: high-flux regions always change more. Find the first counterexample.
  const counter=results.find(m=>m.lowFlux>m.highFlux);
  const pick=results.slice(1).find(m=>m.lowFlux>m.highFlux)||results.at(-1);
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
      const gain=Math.min(.85/peak,.05/Math.sqrt(power/y.length));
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
  turn("ぬくみ","音声研究です。別の文で、前の結果を疑ってみます。","おんせいけんきゅうです。べつのぶんで、まえのけっかをうたがってみます。");
  turn("Mac","音が急に変わるとこほど、元の声と差が出るんちゃう？","おとがきゅうにかわるとこほど、もとのこえとさがでるんちゃう？");
  turn("PC","順番は原音、再合成、成分を減らした再合成や。","じゅんばんわげんおん、さいごうせい、せいぶんをへらしたさいごうせいや。");
  const labels=["原音","再合成・十枠","再合成・"+(pick.name==="slots3"?"三":"一")+"枠"];
  for(const [i,stage] of [stages[0],stages[1],stages.find(x=>x.name===pick.name)].entries()){
    turn("ぬくみ",labels[i]+"　Lux Japanese Speech Corpus © Lami / CC BY 4.0",["げんおん","さいごうせい","せいぶんをへらしたさいごうせい"][i],stage);
  }
  const line=counter?"予想が外れました。穏やかな場所の方が、実効次元の差が大きい場合がありました。":"今回は、急に変わる場所ほど実効次元の差が出ました。";
  const end=turn("ぬくみ",line,counter?"よそうがはずれました。おだやかなばしょのほうが、じっこうじげんのさがおおきいばあいがありました。":"こんかいわ、きゅうにかわるばしょほどじっこうじげんのさがでました。");
  end.artifacts.results=results;
  end.artifacts.counterexample=counter?.name??null;
  return {run:"Lux"+id,turns,duo_probe:true};
}
// Fixed replication set. Challenge the last finding before choosing the on-air example.
export function replicate(read,out,prefix){
  const trials=[];
  let selected;
  for(const id of ["075","205","225"]){
    const bytes=read(id);
    const stages=experiment(bytes,id);
    const rows=stages.slice(1).map(({audio,...m})=>m);
    if(rows.some(m=>!m.nHigh||!m.nLow||!Number.isFinite(m.highFlux+m.lowFlux))) throw Error("missing window");
    const flips=rows.map(m=>m.lowFlux>m.highFlux);
    trials.push({id,sha256:hashes[id],rows,flips});
    // Prefer a case where reducing slots again reverses the direction.
    if(!selected || (flips[1]&&!flips[2])) selected={id,stages,bytes};
  }
  const episode=show(selected.bytes,out,prefix,selected.id,selected.stages);
  const end=episode.turns.at(-1);
  end.artifacts.trials=trials;
  const count=trials.filter(t=>t.flips[1]).length;
  const n=["ゼロ","一","二","三"][count], k=["ぜろ","いち","に","さん"][count];
  end.what.display_text="三枠まで減らすと、穏やかな所の方が実効次元の差が大きいのは、三例中"+n+"例でした。";
  end.what.kana_reading="さんわくまでへらすと、おだやかなところのほうがじっこうじげんのさがおおきいのわ、さんれいちゅう"+k+"れいでした。";
  return episode;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(fs.realpathSync(process.argv[1])).href){
  const [, ,release,out,prefix]=process.argv;
  function read(id){
    const file="data/raw/ita_recitation/RECITATION324_"+id+".wav";
    const local=path.resolve(release,"../../data/Lami__Lux-Japanese-Speech-Corpus",file);
    return fs.existsSync(local)?fs.readFileSync(local):execFileSync("/usr/bin/curl",["-q","-fsSL","--proto","=https","--max-time","20","--max-filesize","800000",source+"/resolve/main/"+file],{maxBuffer:810000,timeout:23000});
  }
  process.stdout.write(JSON.stringify(replicate(read,out,prefix)));
}
