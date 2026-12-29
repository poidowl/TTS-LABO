import assert from "node:assert/strict";
import {mkdirSync,writeFileSync} from "node:fs";
import {isAbsolute,join} from "node:path";
import {loadPrivate} from "../../kokoro/runtime.mjs";
import {renderTitle} from "../../kokoro/title.mjs";
import {project} from "../../shared/profile.mjs";
import {resonance,applyResonance} from "./resonance.mjs";

const caption="SEA OF THE STARS:Heldensagen von der Kosmosinsel";
const text="きょうの、おだいは、えすいーえーおーえふてぃーえいちいーえすてぃーえーあーるえす、えいちいーえるでぃーいーえぬえすえーじーいーえぬぶいおーえぬでぃーいーあーるけーおーえすえむおーえすあいえぬえすいーえる。です。";
const moras=text.replace(/[ぁ-ゖ]/gu,c=>String.fromCharCode(c.charCodeAt(0)+96)).match(/[ァ-ヶ][ャュョァィゥェォ]?|ー/gu);
export const input=[{text,moras},caption];

function wav(pcm) {
  const b=Buffer.alloc(44+pcm.length*2);
  b.write("RIFF"); b.writeUInt32LE(b.length-8,4); b.write("WAVEfmt ",8);
  b.writeUInt32LE(16,16); b.writeUInt16LE(1,20); b.writeUInt16LE(1,22);
  b.writeUInt32LE(48000,24); b.writeUInt32LE(96000,28);
  b.writeUInt16LE(2,32); b.writeUInt16LE(16,34);
  b.write("data",36); b.writeUInt32LE(b.length-44,40);
  pcm.forEach((x,i)=>b.writeInt16LE(Math.round(x*32767),44+i*2));
  return b;
}

export function compare(voice,out,baseline=renderTitle) {
  assert(isAbsolute(out));
  const speaker=resonance(voice.model);
  const ref=baseline(...input,voice);
  const variants={
    A:s=>s.frames,
    B:(s,p)=>project(s.frames,p),
    C:(s,p)=>applyResonance(s,p,speaker,false),
    D:(s,p)=>applyResonance(s,p,speaker)
  };
  const results={}, scores=[], plans=[];
  for(const [id,fn] of Object.entries(variants)) {
    let n=0;
    const {pcm,marks,phones}=renderTitle(...input,voice,(s,p)=>{
      if(id==="A") plans.push(structuredClone(s.events));
      else assert.deepEqual(s.events,plans[n]);
      const next=fn(s,p);
      if(id==="B") scores.push(next);
      if(id==="C"||id==="D") {
        let count=0;
        next.forEach((f,i)=>{
          const b=scores[n][i];
          if(!b) return assert.equal(f,null);
          assert.equal(f.hz,b.hz);
          assert.deepEqual(f.row.slice(129),b.row.slice(129));
          if(f.row.some((v,j)=>v!==b.row[j])) count++;
        });
        console.log(id,n?"DE":"EN","modified 10ms frames",count);
      }
      n++;
      return next;
    });
    assert.equal(n,2); assert.deepEqual(marks,ref.marks); assert.deepEqual(phones,ref.phones);
    assert.equal(pcm.length,ref.pcm.length);
    if(id==="B") assert.deepEqual(pcm,ref.pcm);
    assert(pcm.every(x=>Math.abs(x)<=1));
    results[id]=wav(pcm);
  }
  mkdirSync(out,{mode:0o700});
  for(const [id,data] of Object.entries(results)) writeFileSync(join(out,id+".wav"),data,{mode:0o600});
  console.log("seconds",ref.pcm.length/48000,"same PCM16 as B",
    Object.keys(results).filter(k=>results[k].equals(results.B)));
}
if(import.meta.main) compare(loadPrivate(process.env),process.argv[2]);
