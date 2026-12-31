import test from "node:test";
import assert from "node:assert/strict";
import {planEnglish} from "../concepts/genesis/english/prosody.mjs";
import {speakEnglish} from "../concepts/genesis/english/speak.mjs";

const opt={style:"conversational"};
const linked={...opt,linking:true};
test("final D gives its tail to the weak vowel, with unchanged pitch and total",()=>{
  for (const [text,frames] of [["I need a ticket.",5],["Find a table.",4],["We need an apple.",5]]) {
    const a=planEnglish(text,opt), b=planEnglish(text,linked);
    const i=b.events.findIndex(e=>e.link);
    assert(i>0);
    const d=b.events[i],v=b.events[i+1];
    assert.equal(d.phone,"D");
    assert.equal(d.hi-d.lo,frames);
    assert.equal(d.link.movedMs,(a.events[i].hi-d.hi)*10);
    assert.equal(v.lo,d.hi);
    assert.equal(b.words[d.wordIndex].hi,d.hi);
    assert.equal(b.words[v.wordIndex].lo,d.hi);
    assert.equal(v.hi,a.events[i+1].hi);
    assert.deepEqual(b.events.map(e=>e.phone),a.events.map(e=>e.phone));
    assert.deepEqual(b.events.flatMap(e=>e.hz??[]),a.events.flatMap(e=>e.hz??[]));
    for(const [j,e] of b.events.entries()){
      if(e.hz) assert.equal(e.hz.length,e.hi-e.lo);
      if(j!==i && j!==i+1) assert.deepEqual(e,a.events[j]);
    }
    assert.deepEqual(b.phrases,a.phrases);
  }
});
test("guard focus, explicit edits, pauses, stressed vowels and already short stops",()=>{
  for(const [text,opts] of [
    ["I need the ticket."],["I need, a ticket."],["I need it."],
    ["I need a ticket.",{speed:1.65}],["I need a ticket.",{focus:1}],
    ["I need a ticket.",{focus:2}],["I need a ticket.",{pauses:[{after:1,ms:90}]}],
    ["I need a ticket.",{pronunciations:[{word:"need",index:1,phones:["N","IY1","D"]}]}],
    ["I need a ticket.",{pronunciations:[{word:"a",index:2,phones:["AH0"]}]}],
  ]) assert.deepEqual(planEnglish(text,{...linked,...opts}),planEnglish(text,{...opt,...opts}));
  assert.throws(()=>planEnglish("A",{linking:"no"}),/boolean/);
});
test("same score route changes the actual signal without dropping a stop",()=>{
  const a=speakEnglish("I need a ticket.",opt), b=speakEnglish("I need a ticket.",linked);
  assert.equal(a.audio.length,b.audio.length);
  assert.equal(a.fs01.length,b.fs01.length);
  assert.notDeepEqual(a.fs01,b.fs01);
  assert.notDeepEqual(a.audio,b.audio);
  assert.deepEqual(b.events.map(e=>e.phone),a.events.map(e=>e.phone));
});
