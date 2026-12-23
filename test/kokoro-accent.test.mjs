import test from "node:test";
import assert from "node:assert/strict";
import { infer } from "../concepts/genesis/kokoro/accent.mjs";
import { generate } from "../concepts/akina/neon/algebra.mjs";
import { planLine } from "../concepts/genesis/kokoro/station-score.mjs";
import { rules, unit } from "./kokoro-fixture.mjs";

const phrase = { moras: [{text:"キ",consonant:"k",vowel:"i"},{text:"タ",consonant:"t",vowel:"a"}], accent:1 };
const profile = {p:{"*":[0,0,0],p1:[0,6,12]},u:{"*":[Math.log(4)],roleV:[Math.log(2)]}};
test("mora length and pitch are predicted separately, with no sample lookup", () => {
  const notes = infer([phrase], profile);
  assert.deepEqual(notes.map(n => [n.pre,n.t,n.p]), [[4,8,[0,6,12]],[4,8,[0,0,0]]]);
  assert.throws(() => infer([{...phrase, accent:3}], profile));
  assert.throws(() => infer([phrase], {...profile,p:{"*":[0,NaN,0]}}));
  assert.throws(() => infer([phrase], {...profile,u:{"*":[500]}}));
});
test("holds consume one note each, pitch never crosses a pause, the next line is unaffected", () => {
  const request = {text:"きー、た",moras:["キ","ー","タ"]};
  const old = planLine(request, {model:rules, unit}).score;
  const notes = infer([phrase], profile);
  const model = {...rules, moraNotes:[notes[0],notes[0],notes[1]]};
  const s = generate(request.text,model,{station:true});
  const v = s.events.filter(e=>e.spelling==="i"||e.spelling==="a");
  assert.equal(v.length,2);
  assert.equal(v[0].long,1);
  assert.equal(s.frames[v[0].hi-1].hz,440);
  assert.equal(s.frames[v[0].hi],null);
  assert.equal(s.frames[v[1].lo].hz,220);
  assert.equal(v[1].hi-v[1].lo,8);
  assert.throws(()=>generate(request.text,{...model,moraNotes:notes},{station:true}));
  assert.deepEqual(planLine(request, {model:rules,unit}).score,old);
});
test("a caller cannot inject notes, downgrade a marked profile or use it with DM02", () => {
  const q = {text:"きた",moras:["キ","タ"]};
  const voice = {model:{...rules,moraPlan:{version:2}},unit};
  assert.throws(()=>planLine({...q,moraNotes:[]},{model:rules,unit}));
  assert.throws(()=>planLine(q,voice),/profile/);
  assert.throws(()=>planLine(q,voice,"dm02"));
});
