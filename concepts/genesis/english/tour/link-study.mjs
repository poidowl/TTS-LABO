// R6. Preselect independent dialogue lines using only text and the plan.
// Input utterances and ASR transcripts stay in the private study directory.
import {createHash} from "node:crypto";
import {existsSync,mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import assert from "node:assert/strict";
import {parseCMU,parseSpelling} from "../words.mjs";
import {planEnglish} from "../prosody.mjs";
import {speakEnglish} from "../speak.mjs";
import {encodeWav} from "../../../../src/wav.mjs";

const [root,action]=process.argv.slice(2);
if (!root || !["select","render"].includes(action)) throw Error("Expected STUDY_ROOT select|render");
const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
const path=file=>join(root,file);
const json=file=>JSON.parse(readFileSync(path(file),"utf8"));
const save=(name,object)=>writeFileSync(path(name),JSON.stringify(object)+"\n",{flag:"wx",mode:0o600});
const dictionary=parseCMU(readFileSync(path("cmudict.dict"),"utf8"));
const spelling=parseSpelling(json("reader-all.json"));
const base={dictionary,spelling,style:"conversational"};
const voices=[{pitch:202,tract:1.055,range:1.05},{pitch:145,tract:0.95,range:0.92}];
const key=text=>text.toLowerCase().replace(/[^a-z]/g,"");

function select() {
  const old=json("service.json");
  assert.equal(old.length,40);
  const used=new Set(old.map(s=>s.id));
  const seen=new Set(old.flatMap(s=>s.lines.map(t=>key(t.text))));
  const candidates=[];
  for (let n=1;n<=22;n+=3) {
    const suffix=String(n).padStart(3,"0")+".json";
    const full="service-input/dialogues_"+suffix;
    const rows=json(existsSync(path(full)) ? full : "service-input/openings_"+suffix);
    assert.equal(rows.length,128);
    const ids=new Set(rows.map(r=>r.dialogue_id));
    for (let j=0;j<128;j++) assert(ids.has(n+"_"+String(j).padStart(5,"0")));
    for (const {dialogue_id:id,turns} of rows) {
      if (used.has(id)) continue;
      assert.deepEqual(turns.slice(0,4).map(t=>t.speaker),["USER","SYSTEM","USER","SYSTEM"]);
      for (const [index,turn] of turns.slice(0,4).entries())
        candidates.push({id,index,text:turn.utterance,hash:digest(id+":"+index)});
    }
  }
  const count={article:0,other:0}, chosen=[];
  for (const {id,index,text} of candidates.sort((a,b)=>a.hash<b.hash ? -1 : a.hash>b.hash ? 1 : 0)) {
    if (used.has(id) || seen.has(key(text)) || !/^[A-Za-z’'.,?!;: -]+$/.test(text)) continue;
    const tokens=text.match(/[A-Za-z]+(?:['’][A-Za-z]+)*/g);
    if (!tokens || tokens.length<3) continue;
    let p;
    try { p=planEnglish(text,{...base,linking:true}); } catch { continue; }
    if (p.events.at(-1).hi>750 || p.words.length!==tokens.length ||
        p.words.some((w,i)=>w.spoken || w.word!==tokens[i])) continue;
    const links=p.events.filter(e=>e.link);
    if (links.length!==1) continue;
    const {wordIndex:left,link:{movedMs}}=links[0];
    const next=tokens[left+1];
    if (next==="A") continue;
    const group=next==="a" ? "article" : "other";
    if (count[group]===32) continue;
    chosen.push({id,index,group,voice:count[group]++%2,left,movedMs,text});
    seen.add(key(text));
    used.add(id);
    if (chosen.length===64) break;
  }
  assert.deepEqual(count,{article:32,other:32});
  return chosen;
}

const selected=select();
if (action==="select") save("link.json",selected);
else {
  assert.deepEqual(json("link.json"),selected);
  const contrast=json("contrast.json");
  mkdirSync(path("link"),{mode:0o700});
  const rows=[];
  for (const [i,r] of selected.entries()) {
    const opt={...base,...voices[r.voice],contrast};
    const a=speakEnglish(r.text,opt), b=speakEnglish(r.text,{...opt,linking:true});
    assert.equal(a.audio.length,b.audio.length);
    assert.deepEqual(a.phrases,b.phrases);
    assert.deepEqual(a.events.map(e=>e.phone),b.events.map(e=>e.phone));
    assert.deepEqual(a.events.flatMap(e=>e.hz??[]),b.events.flatMap(e=>e.hz??[]));
    assert.deepEqual(b.events.filter(e=>e.link).map(e=>[e.wordIndex,e.link.movedMs]),[[r.left,r.movedMs]]);
    for (const [condition,take] of Object.entries({a,b})) {
      const wav=encodeWav(take.audio,48000);
      const file="link/"+i+"-"+condition+".wav";
      writeFileSync(path(file),wav,{flag:"wx",mode:0o600});
      rows.push({file,sha:digest(wav),samples:take.audio.length});
    }
    assert.notEqual(rows.at(-2).sha,rows.at(-1).sha);
  }
  save("link-audio.json",{selection:digest(readFileSync(path("link.json"))),rows});
}
