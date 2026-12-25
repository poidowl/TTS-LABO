import { test } from "node:test";
import assert from "node:assert/strict";
import { speakEnglish } from "../concepts/genesis/english/speak.mjs";
import { planEnglish } from "../concepts/genesis/english/prosody.mjs";
import render from "../concepts/genesis/on_air/render-connected.cjs";
import { rules } from "./kokoro-fixture.mjs";

function fixture() {
  const m = structuredClone(rules);
  for (const [key,src] of [["u","i"],["o","a"]]) {
    m.A.targets[key] = structuredClone(m.A.targets[src]);
    m.U.centres[key] = 10;
  }
  return m;
}

test("shared voice keeps English phones, stress, diphthongs, breaks and relative pitch",()=>{
  const laws = fixture();
  const text = "I record a record on the street.";
  const options = { strict:true, focus:1, ending:"rise", pauses:[{after:2,ms:240}] };
  const expected = planEnglish(text,{...options,pitch:220*2**(3/12),speed:0.9});
  const result = speakEnglish(text,{...options,laws});
  assert.deepEqual(result.events.map(({voiceSource,...e})=>e),expected.events);
  assert.deepEqual(result.words,expected.words);
  assert.deepEqual(result.phrases,expected.phrases);
  assert.ok(result.events.some(e=>e.phone==="AY" && e.voiceSource==="UAP vowel interpolation"));
  assert.ok(result.events.some(e=>e.phone==="R" && e.voiceSource==="English consonant"));
  assert.deepEqual(result.audio,render(Buffer.from(result.fs01)));
  assert.deepEqual(laws,fixture());
});

test("U, A and P have separate effects; explicit English controls win",()=>{
  const laws=fixture(), say=opts=>speakEnglish("Hello, world.",{laws,...opts});
  const a=say();
  for (const row of laws.A.targets.e) row[56]+=8;
  const b=say();
  assert.deepEqual(a.events,b.events);
  assert.notDeepEqual(a.fs01,b.fs01);
  const fixed=say({pitch:170,speed:1});
  laws.P.base[0]+=2;
  const c=say();
  assert.equal(b.audio.length,c.audio.length);
  assert.notDeepEqual(b.events.find(e=>e.hz).hz,c.events.find(e=>e.hz).hz);
  for (const k of "aiueo") laws.U.centres[k]=7;
  assert.notEqual(say().audio.length,c.audio.length);
  assert.deepEqual(say({pitch:170,speed:1}).fs01,fixed.fs01);
  delete laws.A.targets.u;
  assert.throws(()=>say(),/vowel target: u/);
});

test("shared voices preserve distinct English acoustic contrasts",()=>{
  const laws=fixture();
  for(const [a,b] of [["light","right"],["ship","sheep"],["think","sink"]])
    assert.notDeepEqual(speakEnglish(a,{laws}).fs01,speakEnglish(b,{laws}).fs01);
});
