import test from "node:test";
import assert from "node:assert/strict";
import {contextKeys, coarticulationVersion} from "../concepts/genesis/english/coarticulation.mjs";
import {validateContrast} from "../concepts/genesis/english/contrast.mjs";
import {englishScore} from "../concepts/genesis/english/score.mjs";
import {renderDialogue,replayDialogue} from "../concepts/genesis/english/dialogue.mjs";
import {speechPlan} from "../concepts/genesis/english/radio-script.mjs";

function table() {
  const names = "AA AE AH AO AW AY EH ER EY IH IY OW OY UH UW B CH D DH F G HH JH K L M N NG P R S SH T TH V W Y Z ZH";
  const terms = Object.fromEntries(names.split(" ").map(k=>[k,[12,
    Array.from({length:7},(_,i)=>[...Array.from({length:76},(_,b)=>-24-(b-i)**2/100),
      0,0.3,0.6,0.8,1,-4-i/4])]]));
  terms["before/IY/T"]=[21,Array.from({length:7},(_,i)=>Array(82).fill(0).map((_,b)=>
    b===7 ? i : b===76 ? i/6 : b===81 ? -i : 0))];
  return {version:coarticulationVersion,contour:true,readers:2,terms};
}
const phones=plan=>plan.events.map(({phone,lo,hi,hz})=>({phone,lo,hi,hz}));
test("The same coarticulation keys drive fitting and rendering without crossing SIL",()=>{
  const open=englishScore("We talk.");
  const cut=englishScore("We talk.",{pauses:[{after:0,ms:180}]});
  const keys=p=>contextKeys(p.events,p.events.findIndex(e=>e.phone==="IY"));
  assert.ok(keys(open).includes("before/IY/T"));
  assert.ok(keys(cut).includes("before/IY/#"));
  assert.ok(!keys(cut).includes("before/IY/T"));
});
test("Neighbour contributions move the envelope, breath and level inside just one event",()=>{
  const contrast=table();
  const base=englishScore("We talk.");
  const full=englishScore("We talk.",{contrast});
  delete contrast.terms["before/IY/T"];
  const without=englishScore("We talk.",{contrast});
  assert.deepEqual(phones(full),phones(base));
  const e=full.events.find(x=>x.phone==="IY");
  assert.ok(e.contrast.matches.some(([key,n])=>key==="before/IY/T" && n===21));
  const last=e.hi-1, delta=j=>full.frames[last].row[j]-without.frames[last].row[j];
  assert.ok(delta(7)>7 && delta(129)>.9 && delta(140)<-5.5);
  assert.deepEqual(full.frames.slice(0,e.lo),without.frames.slice(0,e.lo));
  assert.deepEqual(full.frames.slice(e.hi),without.frames.slice(e.hi));
  for (const i of [0,base.frames.length-1]) assert.equal(full.frames[i],null);
});
test("Malformed or ambiguous updates fail before rendering",()=>{
  const contrast=table();
  validateContrast(contrast);
  assert.throws(()=>englishScore("We talk.",{contrast,movement:{}}),/already includes/);
  assert.throws(()=>englishScore("We talk.",{contrast,rhythm:{release:{}}}),/release/);
  for (const change of [
    t=>{t.readers=1;}, t=>{delete t.terms.IY;}, t=>{t.terms.T[0]=11;},
    t=>{t.terms.T[1][0][1]=NaN;}, t=>{t.terms.S[1][2].pop();},
    t=>{t.terms["after/Talk/T"]=t.terms.T;}, t=>{t.terms.P[1][0][129]=0;},
    t=>{t.terms["before/IY/T"][1][2][78]=2;},
  ]) {
    const t=table(); change(t);
    assert.throws(()=>validateContrast(t));
  }
});
test("One shared model replays both voices and detects the loss of a matched context",()=>{
  const lines=[{speaker:"A",text:"We talk?"},{speaker:"B",text:"We talk."}];
  const contrast=table();
  const {turns,audio}=renderDialogue(lines,{contrast});
  const plan=JSON.parse(speechPlan(lines,turns,{useContrast:true,motion:true}));
  assert.deepEqual(replayDialogue(plan,{contour:contrast}).audio,audio);
  for (const turn of turns) assert.ok(turn.words[0].timing.at(-1).contrast.matches.some(([k])=>k==="before/IY/T"));
  delete contrast.terms["before/IY/T"];
  assert.throws(()=>replayDialogue(plan,{contour:contrast}),/does not match/);
});
