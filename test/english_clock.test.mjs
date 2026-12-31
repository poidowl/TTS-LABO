import assert from "node:assert/strict";
import test from "node:test";
import {planEnglish} from "../concepts/genesis/english/prosody.mjs";
import {renderDialogue} from "../concepts/genesis/english/dialogue.mjs";
import {plan} from "../concepts/genesis/shared/languages.mjs";
import {clockFeatures,clockVersion,validateClock} from "../concepts/genesis/english/clock.mjs";
import {fitClock} from "../concepts/genesis/english/tour/fit-clock.mjs";

const spoken = plan => plan.events.filter(e=>e.phone!=="SIL");
const spans = plan => plan.events.map(e=>e.hi-e.lo);
const fixture = terms=>({version:clockVersion,terms:{bias:[1,0],...terms}});

test("Durations depend on neighbors and distance to the phrase boundary, with an inspectable source",()=>{
  const phrase=spoken(planEnglish("Go go."));
  assert.ok(clockFeatures(phrase,1).includes("next/OW1/stop"));
  assert.ok(clockFeatures(phrase,3).includes("next/OW1/edge"));
  const rhythm=fixture({"edge/OW1/0":[84,Math.log(1.5)]});
  const a=spoken(planEnglish("Go go. Go.",{rhythm}));
  const v=a.filter(e=>e.phone==="OW");
  assert.deepEqual(v.map(e=>e.rhythm.factor),[1,1.5,1.5]);
  assert.equal(v[1].rhythm.matches[1].n,84);
  assert.equal(v[1].rhythm.matches[1].name,"edge/OW1/0");
  assert.equal(v[1].hi-v[1].lo,v[2].hi-v[2].lo);
  assert.ok(v[1].hi-v[1].lo>v[0].hi-v[0].lo);
  const manual=spoken(planEnglish("Go go.",{rhythm,pauses:[{after:0,ms:120}]}));
  assert.equal(manual[1].rhythm.factor,1.5);
});

test("Fitting uses only observed durations of matching phones and retains unobserved neighbors",()=>{
  const phrase=spoken(planEnglish("Go go."));
  const examples=Array.from({length:30},()=>({phrase,observed:[null,90,14,240]}));
  const rhythm=fitClock(examples);
  assert.equal(rhythm.terms.bias[0],60);
  assert.equal(rhythm.terms["phone/G"],undefined);
  assert.equal(rhythm.terms["next/OW1/stop"][0],30);
  assert.equal(rhythm.terms["edge/OW1/0"][0],30);
  assert.deepEqual(rhythm,fitClock(examples));
  const phones=spoken(planEnglish("Go go.",{rhythm}));
  assert.ok(phones[1].rhythm.factor<phones[3].rhythm.factor);
  assert.throws(()=>fitClock([{phrase,observed:[]}]),/Mismatched/);
  assert.throws(()=>fitClock([{phrase,observed:[null,12,13,470]}]),/No usable/);
  assert.throws(()=>fitClock([{phrase,observed:[0,12,13,470]}]),/Invalid phone length/);
  assert.throws(()=>fitClock(examples,7),/feature families/);
  assert.deepEqual(Object.keys(fitClock(examples,2).terms),["bias","phone/OW1"]);
});

test("At fixed tempo the English clock moves phone edges, leaving phrase edges and word indices intact",()=>{
  const rhythm=fixture({"phone/G":[10,-1.5],"edge/0":[20,1.7],"word/weak/single":[1,-0.2]});
  const text="Go to the right. Go to the right!";
  for (const speed of [0.6,1,1.65]) {
    const a=planEnglish(text,{speed,style:"conversational",focus:2});
    const b=planEnglish(text,{speed,style:"conversational",focus:2,rhythm,keepTempo:true});
    assert.deepEqual(a.phrases,b.phrases);
    const silences=p=>p.events.filter(e=>e.phone==="SIL");
    assert.deepEqual(silences(a),silences(b));
    assert.deepEqual(spoken(a).map(e=>e.phone),spoken(b).map(e=>e.phone));
    assert.notDeepEqual(spans(a),spans(b));
    for (const [i,w] of b.words.entries()) {
      const events=b.events.filter(e=>e.wordIndex===i);
      assert.deepEqual([events[0].lo,events.at(-1).hi],[w.lo,w.hi]);
      assert.ok(events.every(e=>e.hi-e.lo>=3 && e.hz.length===e.hi-e.lo));
    }
    assert.equal(spoken(b)[0].rhythm.factor,0.5);
    assert.equal(spoken(b).at(-1).rhythm.factor,1.8);
  }
});

test("One measured clock works in both English routes and cannot be applied to other languages",()=>{
  const rhythm=fixture({"phone/G":[20,0.6]});
  const text="Go go.";
  const turns=renderDialogue([{speaker:"A",text}],{rhythm,acted:false}).turns;
  const common=plan("en",text,{rhythm});
  const first=common.events.find(e=>e.phone==="G");
  assert.equal(first.rhythm.factor,1.8);
  const single=planEnglish(text,{rhythm});
  assert.deepEqual(spans(common),spans(single));
  assert.equal(turns[0].words[0].endMs,single.words[0].hi*10);
  assert.throws(()=>plan("ja","あ",{rhythm}),/English/);
});

test("Treat an invalid clock as input error",()=>{
  for (const bad of [null,{}, {version:clockVersion,terms:{}},fixture({"next/XX/full":[1,0]}),
    fixture({"edge/37":[2,0]}),fixture({bias:[0,1]}),fixture({bias:[20,NaN]}),fixture({bias:[10,20]})])
    assert.throws(()=>validateClock(bad),/clock/);
});

test("Dialogue traces locate the rendered phones and their timing evidence in absolute milliseconds",()=>{
  const lines=[{speaker:"A",text:"Go go."},{speaker:"B",text:"Go?"},
    {speaker:"A",text:"Go at 7:05."}];
  const rhythm=fixture({"phone/G":[40,0.5],"edge/OW1/0":[10,-0.6]});
  const ref=renderDialogue(lines);
  const fixed=renderDialogue(lines,{rhythm,keepTempo:true});
  for (const [i,t] of fixed.turns.entries()) {
    assert.deepEqual([t.startMs,t.endMs],[ref.turns[i].startMs,ref.turns[i].endMs]);
    const phones=t.words.flatMap(w=>w.timing);
    assert.deepEqual(phones.map(e=>e.phone),t.phones);
    assert.equal(phones[0].startMs,t.startMs);
    assert.equal(phones.at(-1).endMs,t.endMs);
    assert.ok(phones[0].rhythm.matches.some(m=>m.name==="phone/G" && m.n===40));
    assert.notEqual(phones[0].endMs,ref.turns[i].words[0].timing[0].endMs);
    for (const word of t.words) {
      assert.equal(word.timing[0].startMs,word.startMs);
      assert.equal(word.timing.at(-1).endMs,word.endMs);
      for (const [j,e] of word.timing.entries()) {
        assert.ok(e.startMs<e.endMs && e.startMs>=word.startMs && e.endMs<=word.endMs);
        if (j) assert.equal(e.startMs,word.timing[j-1].endMs);
        assert.deepEqual(Object.keys(e).sort(),["endMs","phone","rhythm","startMs"]);
      }
    }
  }
  assert.equal(fixed.audio.length,ref.audio.length);
});

test("Measured release timing changes one place inside a stop without moving the words",async()=>{
  const {englishScore}=await import("../concepts/genesis/english/score.mjs");
  const release={D:[120,8],G:[70,25],T:[200,44],B:[30,0],K:[80,55]};
  const text="Date, gate. Take a break. Sky. Bad. Back.";
  for (const speed of [0.6,1,1.65]) {
    const options={speed,keepTempo:true,rhythm:fixture({"phone/K":[100,-1],"phone/G":[100,-1]})};
    const before=englishScore(text,options);
    const after=englishScore(text,{...options,rhythm:{...options.rhythm,release}});
    assert.deepEqual(after.words,before.words);
    assert.deepEqual(after.phrases,before.phrases);
    const locations=[];
    for (const [index,e] of after.events.entries()) {
      const orig=before.events[index];
      assert.deepEqual([e.lo,e.hi,e.hz],[orig.lo,orig.hi,orig.hz]);
      const section=after.frames.slice(e.lo,e.hi);
      if (!e.rhythm?.release) {
        assert.deepEqual(section,before.frames.slice(e.lo,e.hi));
        continue;
      }
      const {leadFrames,n,leadMs}=e.rhythm.release;
      locations.push(e.phone);
      assert.deepEqual([n,leadMs],release[e.phone]);
      assert.equal(leadFrames,Math.min(section.length-1,Math.max(1,Math.round(leadMs/10))));
      const db=section.map(f=>f.row[140]);
      assert.equal(db.indexOf(Math.max(...db)),section.length-leadFrames);
      assert.equal(db.filter(d=>d===Math.max(...db)).length,1);
    }
    assert.deepEqual(locations,["D","G","T","B","B"]);
  }
});

test("Reject malformed onset measurements before planning the phrase",()=>{
  for (const release of [null,{},[],{D:[0,15]},{G:[1,Infinity]},{AH1:[4,10]},{B:[2,-5]},{T:[2,56]}])
    assert.throws(()=>validateClock({...fixture({}),release}),/release/);
});
