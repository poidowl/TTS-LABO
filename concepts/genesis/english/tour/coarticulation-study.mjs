// The recognizers never see these scripts. Freeze all waveforms first.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {parseCMU,parseSpelling} from "../words.mjs";
import {renderDialogue} from "../dialogue.mjs";
import {encodeWav} from "../../../../src/wav.mjs";

const [root,out]=process.argv.slice(2);
const read=(base,name)=>readFileSync(join(base,name),"utf8");
const write=(name,x)=>writeFileSync(join(out,name),x,{flag:"wx",mode:0o600});
const script=JSON.parse(read(out,"cases.json"));
const dictionary=parseCMU(read(root,"cmudict.dict"));
const spelling=parseSpelling(JSON.parse(read(root,"reader-all.json")));
const contrast=JSON.parse(read(root,"contrast.json"));
const full=JSON.parse(read(out,"context.json"));
const rhythm=JSON.parse(read(root,"clocks/clock-12.json"));
const own={...full,terms:Object.fromEntries(Object.entries(full.terms).filter(([key])=>
  !key.includes("/") || key.startsWith("stress/") || key.startsWith("position/")))};
const options={
  a:{contrast}, b:{contrast:full,rhythm}, c:{contrast:full}, d:{contrast:own,rhythm},
};
const rows=[];
for (const {id,lines,order} of script) {
  const results={};
  for (const side of order) {
    const {audio,sampleRate,turns}=renderDialogue(lines,{dictionary,spelling,...options[side]});
    assert.deepEqual(turns.map(({text,speaker})=>({text,speaker})),lines);
    assert.equal(sampleRate,48000);
    assert.ok(audio.every(x=>Number.isFinite(x) && Math.abs(x)<1));
    const file=id+"-"+side+".wav";
    const wav=encodeWav(audio,sampleRate);
    const sha=createHash("sha256").update(wav).digest("hex");
    const bounds=turns.map(t=>[48*t.startMs,48*t.endMs]);
    assert(bounds.every(([a,b])=>a>=480 && b>a && b+480<=audio.length));
    const phones=turns.map(t=>[t.cue,t.focusWord,t.ending,t.phones]);
    const timing=turns.map(t=>t.words.flatMap(w=>w.timing.map(p=>[p.startMs,p.endMs])));
    results[side]={phones,timing};
    rows.push({file,sha,frames:audio.length,bounds});
    write(file,wav);
  }
  for (const side of order) assert.deepEqual(results[side].phones,results.a.phones);
  if (results.c) assert.deepEqual(results.c.timing,results.a.timing);
  if (results.d) assert.deepEqual(results.d.timing,results.b.timing);
  if (rows.length%16===0) console.log(rows.length,"recordings");
}
write("audio.json",JSON.stringify(rows)+"\n");
