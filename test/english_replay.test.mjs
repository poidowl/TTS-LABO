import assert from "node:assert/strict";
import test from "node:test";
import {renderDialogue,replayDialogue} from "../concepts/genesis/english/dialogue.mjs";
import {clockVersion} from "../concepts/genesis/english/clock.mjs";

const lines=[{speaker:"A",text:"Read?",pronunciations:[{index:0,word:"Read",phones:["R","EH1","D"]}]},
  {speaker:"B",text:"At 8:15."}];
const rhythm={version:clockVersion,terms:{bias:[80,0.29],"phone/D":[50,-0.6]}};
const copy = x=>JSON.parse(JSON.stringify(x));

test("The saved script and rule choices reproduce an edited dialogue sample for sample",()=>{
  for (const [acted,pace] of [[false,"plain"],[true,"fixed"],[true,"clock"]]) {
    const {audio,turns}=renderDialogue(lines,{acted,rhythm:pace==="plain" ? undefined : rhythm,keepTempo:pace==="fixed"});
    const restored=replayDialogue(copy({lines,acted,pace,useContrast:false,turns}),{rhythm});
    assert.deepEqual(restored.turns,turns);
    assert.deepEqual(restored.audio,audio);
    assert.equal(restored.turns[0].words[0].source,"edited");
    assert.equal(restored.turns[1].words[1].source,"number");
  }
});

test("Replay reports missing rules, stale scripts and modified timing instead of trusting exported data",()=>{
  const sample=[{speaker:"A",text:"Hello!"}];
  const plan=copy({lines:sample,acted:true,pace:"plain",useContrast:false,turns:renderDialogue(sample).turns});
  for (const patch of [{lines:null},{turns:null},{acted:1},{useContrast:"no"},{pace:"slow"},{motion:1},{motion:true}])
    assert.throws(()=>replayDialogue({...plan,...patch}),/Invalid speech plan/);
  assert.throws(()=>replayDialogue({...plan,pace:"fixed"}),/rhythm/);
  assert.throws(()=>replayDialogue({...plan,useContrast:true}),/contrast/);
  assert.throws(()=>replayDialogue({...plan,useContrast:true,motion:true}),/contour/);
  assert.throws(()=>replayDialogue({...plan,useContrast:true,motion:true},{contour:rhythm}),/contour/);
  assert.throws(()=>replayDialogue({...plan,lines:[{speaker:"B",text:"Hello!"}]}),/does not match/);
  plan.turns[0].words[0].timing[0].endMs+=10;
  assert.throws(()=>replayDialogue(plan),/does not match/);
});
