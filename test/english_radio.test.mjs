import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {mkdtempSync, readFileSync, rmSync, existsSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {parseConversation, subtitles} from "../concepts/genesis/english/radio-script.mjs";
import {replayDialogue} from "../concepts/genesis/english/dialogue.mjs";
import {encodeWav} from "../src/wav.mjs";

test("Radio scripts share the editor's limits and preserve only same-line edits",()=>{
  const old=[{speaker:"A",text:"Live?",pronunciations:[{index:0,word:"Live",phones:["L","IH1","V"]}]}];
  const result=parseConversation("\uFEFFa： Live?\r\n\r\nB: Not yet.  ",{previous:old});
  assert.equal(result[0],old[0]);
  assert.deepEqual(result[1],{speaker:"B",text:"Not yet."});
  assert.equal(parseConversation("B: Live?",{previous:old})[0].pronunciations,undefined);
  assert.equal(parseConversation("A: Live!",{previous:old})[0].pronunciations,undefined);
  for (const invalid of ["","A: ","B: Hi\nC: No", "x", "A: "+"A".repeat(241),
    "a: Hi\n".repeat(41),("a: "+"a".repeat(240)+"\n").repeat(11)]) assert.throws(()=>parseConversation(invalid));
});

test("Long captions preserve spelling, avoid an empty tail and start at measured words",()=>{
  const text="Could you meet me at gate #4 at 5 pm, or wait for me by the coffee shop? I'll be there.";
  const words=[...text.matchAll(/\S+/g)].map((m,i)=>({offset:m.index,startMs:100+200*i,endMs:280+200*i}));
  const turn={speaker:"A",text,words,startMs:100,endMs:words.at(-1).endMs};
  const rows=subtitles([turn]).trim().split("\r\n\r\n").map(s=>s.split("\r\n"));
  assert.equal(rows.length,2);
  assert.equal(rows[0][2],"June — Could you meet me at gate #4 at 5 pm,");
  assert.equal(rows[1][1].split(" --> ")[0],"00:00:02,100");
  assert.equal(rows.map(r=>r[2].slice(7)).join(" "),text);
  assert.equal(subtitles([{...turn,startMs:3600007}]).includes("01:00:00,007"),true);
});

test("One script from stdin writes a synchronized SRT, editable plan and identical WAV without overwrite",t=>{
  const dir=mkdtempSync(join(tmpdir(),"radio-check-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const run=(input,...args)=>spawnSync(process.execPath,[
    fileURLToPath(new URL("../concepts/genesis/english/radio.mjs",import.meta.url)),"-",...args],{input,encoding:"utf8"});
  const out=join(dir,"new");
  assert.notEqual(run("X: No.",out).status,0);
  assert.notEqual(run("A: Yes.",out,"--keep-tempo").status,0);
  assert.ok(!existsSync(out));
  const script="A: Did you read it?\nB: I read it yesterday.";
  const r=run(script,out,"--plain");
  assert.equal(r.status,0,r.stderr);
  const read=ext=>readFileSync(join(out,"dialogue."+ext));
  const plan=JSON.parse(read("json"));
  assert.equal(plan.acted,false);
  assert.equal(plan.turns[1].gapMs,300);
  assert.equal(plan.turns[0].words[2].phones[1],"IY1");
  assert.equal(plan.turns[1].words[1].phones[1],"EH1");
  const {audio,sampleRate}=replayDialogue(plan);
  assert.deepEqual(read("wav"),Buffer.from(encodeWav(audio,sampleRate)));
  assert.equal(read("srt").toString(),subtitles(plan.turns));
  assert.match(read("srt").toString(),/Max — I read it yesterday\./);
  assert.notEqual(run("A: No.",out).status,0);
  assert.deepEqual(JSON.parse(read("json")),plan);
});

test("radio --linking keeps final D in the score and makes a replayable WAV",t=>{
  const dir=mkdtempSync(join(tmpdir(),"radio-link-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const out=join(dir,"take");
  const result=spawnSync(process.execPath,[
    fileURLToPath(new URL("../concepts/genesis/english/radio.mjs",import.meta.url)),
    "-",out,"--linking"],{input:"A: I need a smaller box.\nB: Really?",encoding:"utf8"});
  assert.equal(result.status,0,result.stderr);
  const plan=JSON.parse(readFileSync(join(out,"dialogue.json")));
  assert.equal(plan.linking,true);
  const end=plan.turns[0].words[1].timing.at(-1);
  assert.equal(end.phone,"D");
  assert.equal(end.link.movedMs,20);
  const {audio,sampleRate}=replayDialogue(plan);
  assert.deepEqual(readFileSync(join(out,"dialogue.wav")),Buffer.from(encodeWav(audio,sampleRate)));
});
