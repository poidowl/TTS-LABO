// Development-only probe. Toggle the neighbour terms independently in
// the three groups of FS01 inputs. No postfilter or change of pitch/clock.
import assert from "node:assert/strict";
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {join} from "node:path";
import {parseCMU,parseSpelling} from "../words.mjs";
import {englishScore} from "../score.mjs";
import {encode132} from "../../algebra/desk-engine.mjs";
import sparkless from "../../on_air/sparkless.cjs";
import {encodeWav} from "../../../../src/wav.mjs";

const [root,table,out]=process.argv.slice(2);
const read=name=>readFileSync(join(root,name),"utf8");
const voices=[{pitch:202,tract:1.055,range:1.05},{pitch:145,tract:0.95,range:0.92}];
const full=JSON.parse(readFileSync(table,"utf8"));
const own={...full,terms:Object.fromEntries(Object.entries(full.terms).filter(([key])=>
  !key.includes("/") || key.startsWith("stress/") || key.startsWith("position/")))};
const common={dictionary:parseCMU(read("cmudict.dict")),
  spelling:parseSpelling(JSON.parse(read("reader-all.json"))),
  rhythm:JSON.parse(read("clocks/clock-12.json")),style:"conversational"};
const dev=JSON.parse(read("service.json")).filter((_,i)=>i%5===0);
assert.equal(dev.length,8);
mkdirSync(out,{mode:0o700});
const log=[];
for (const [i,caseData] of dev.entries()) {
  for (const [j,{text}] of caseData.lines.slice(0,2).entries()) {
    const voice=(i+j)%2;
    const generate=contrast=>englishScore(text,{...common,...voices[voice],contrast});
    const a=generate(own), b=generate(full);
    const timing=plan=>plan.events.map(e=>[e.phone,e.lo,e.hi]);
    assert.deepEqual(timing(a),timing(b));
    assert.deepEqual(a.frames.map(f=>f?.hz),b.frames.map(f=>f?.hz));
    const id=caseData.id+"_"+j;
    // Bits, from low to high: spectrum, aperiodicity, relative level.
    for (let mask=0;mask<8;mask++) {
      const frames=a.frames.map((f,k)=>{
        if (!f) return null;
        const row=f.row.slice(), g=b.frames[k].row;
        if (mask & 1) for (let h=0;h<129;h++) row[h]=g[h];
        if (mask & 2) for (let h=129;h<134;h++) row[h]=g[h];
        if (mask & 4) row[140]=g[140];
        return {...f,row};
      });
      const code=encode132(frames);
      if (mask===0 || mask===7) assert.deepEqual(code,encode132((mask===0?a:b).frames));
      const x=sparkless(code,{glottalDepth:0,plosiveGuard:false,residualScale:1});
      assert(x.every(v=>Math.abs(v)<1));
      const file=id+"-"+mask+".wav";
      writeFileSync(join(out,file),encodeWav(x,48000),{flag:"wx",mode:0o600});
      log.push({id,voice,mask,file});
    }
  }
}
writeFileSync(join(out,"items.json"),JSON.stringify(log),{flag:"wx",mode:0o600});
