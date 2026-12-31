// R7. Hold out complete openings, without looking for any particular phone.
import {createHash} from "node:crypto";
import {existsSync,mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import assert from "node:assert/strict";
import {parseCMU,parseSpelling} from "../words.mjs";
import {renderDialogue} from "../dialogue.mjs";
import {encodeWav} from "../../../../src/wav.mjs";

const [root,step]=process.argv.slice(2);
if (!root || !["select","render"].includes(step)) throw Error("Expected STUDY_ROOT select|render");
const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
const path=file=>join(root,file);
const load=file=>readFileSync(path(file));
const json=file=>JSON.parse(load(file));
const save=(name,data)=>writeFileSync(path(name),data,{flag:"wx",mode:0o600});
const key=text=>text.toLowerCase().replace(/[^a-z]/g,"");

function select() {
  const prior=json("service.json"), isolated=json("link.json");
  assert.equal(digest(load("service.json")),"f7503cce390196c213b52b1480d3098fea947b2087f0fa788a1cc52e83206cd7");
  assert.equal(digest(load("link.json")),"dcd9b1d7020a917fbf6f3f02c71356302f226fabe6fbece50a0500a76efb0f01");
  const used=new Set([...prior,...isolated].map(s=>s.id));
  const seen=new Set([...prior.flatMap(s=>s.lines),...isolated].map(t=>key(t.text)));
  const chosen=[];
  for (let n=1;n<=22;n+=3) {
    const suffix=String(n).padStart(3,"0")+".json";
    const full="service-input/dialogues_"+suffix;
    const rows=json(existsSync(path(full)) ? full : "service-input/openings_"+suffix);
    assert.equal(rows.length,128);
    const ids=new Set(rows.map(r=>r.dialogue_id));
    for (let j=0;j<128;j++) assert(ids.has(n+"_"+String(j).padStart(5,"0")));
    const ordered=rows.map(r=>({...r,hash:digest("dialogue-r7:"+r.dialogue_id)}))
      .sort((a,b)=>a.hash<b.hash ? -1 : a.hash>b.hash ? 1 : 0);
    let count=0;
    for (const {dialogue_id:id,turns,hash} of ordered) {
      const opening=turns.slice(0,4);
      if (used.has(id) || opening.some(t=>seen.has(key(t.utterance)) || t.utterance.length>240)) continue;
      assert.deepEqual(opening.map(t=>t.speaker),["USER","SYSTEM","USER","SYSTEM"]);
      const roles=count%2 ? "BA" : "AB";
      const lines=opening.map((t,i)=>({speaker:roles[i%2],text:t.utterance}));
      for (const line of lines) seen.add(key(line.text));
      chosen.push({id,lines,order:parseInt(hash.slice(-1),16)%2 ? "ba" : "ab"});
      if (++count===8) break;
    }
    assert.equal(count,8);
  }
  return chosen;
}
const selected=select(), manifest="link-scenes.json";
if (step==="select") save(manifest,JSON.stringify(selected)+"\n");
else {
  assert.deepEqual(json(manifest),selected);
  const options={acted:true,dictionary:parseCMU(load("cmudict.dict").toString("utf8")),
    spelling:parseSpelling(json("reader-all.json")),contrast:json("contrast.json")};
  mkdirSync(path("link-scenes"),{mode:0o700});
  const cases=[];
  for (const {id,lines,order} of selected) {
    const a=renderDialogue(lines,options);
    const b=renderDialogue(lines,{...options,linking:true});
    const spoken=x=>x.turns.flatMap(t=>t.words.flatMap(w=>w.spoken ?? [w.word])).join(" ");
    const outline=x=>x.turns.map(t=>[t.speaker,t.text,t.phones,t.style,t.startMs,t.endMs,t.focusWord]);
    assert.deepEqual(outline(a),outline(b));
    assert.equal(spoken(a),spoken(b));
    assert.equal(a.audio.length,b.audio.length);
    const times=x=>x.turns.flatMap(t=>t.words.flatMap(w=>w.timing));
    const t0=times(a),t1=times(b), moves=[];
    for (let i=0;i<t1.length;i++) {
      const delta=t1[i].link?.movedMs??0;
      if (delta) {
        assert.equal(t1[i].phone,"D");
        assert.equal(t0[i+1].startMs,t0[i].endMs);
        moves.push([i,delta]);
      }
      assert.equal(t1[i].startMs,t0[i].startMs-(t1[i-1]?.link?.movedMs??0));
      assert.equal(t1[i].endMs,t0[i].endMs-delta);
    }
    const record={id,order,spoken:spoken(a),moves,samples:a.audio.length};
    for (const [name,x] of Object.entries({a,b})) {
      assert(x.audio.every(y=>Number.isFinite(y) && Math.abs(y)<1));
      const bytes=encodeWav(x.audio,x.sampleRate);
      record[name]=digest(bytes);
      if (name==="a" || record.b!==record.a) save("link-scenes/"+id+"-"+name+".wav",bytes);
    }
    assert.equal(record.a===record.b,!moves.length);
    cases.push(record);
    if (cases.length%8===0) console.log(cases.length,"scenes");
  }
  save("link-scenes-audio.json",JSON.stringify({selection:digest(load(manifest)),cases})+"\n");
}
