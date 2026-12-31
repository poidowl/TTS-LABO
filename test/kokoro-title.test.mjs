import test from "node:test";
import assert from "node:assert/strict";
import {rules,unit} from "./kokoro-fixture.mjs";
import {renderTitle} from "../concepts/genesis/kokoro/title.mjs";
const title="SEA OF THE STARS:Heldensagen von der Kosmosinsel";
const text="あ、えすいーえーおーえふてぃーえいちいーえすてぃーえーあーるえす、えいちいーえるでぃーいーえぬえすえーじーいーえぬぶいおーえぬでぃーいーあーるけーおーえすえむおーえすあいえぬえすいーえる。あ";
const moras=text.replace(/[ぁ-ゖ]/gu,c=>String.fromCharCode(c.charCodeAt(0)+96)).match(/[ァ-ヶー]ィ?/gu);
const voice={model:rules,unit}, req={text,moras};
test("MC bilingual title retains the Japanese caption clock and both phone plans",()=>{
  const {pcm,marks,phones}=renderTitle(req,title,voice);
  assert.equal(marks.length,moras.length);
  assert.ok(pcm.some(x=>x) && pcm.every(Number.isFinite));
  assert.equal(phones.filter(e=>e.phone!=="SIL").map(e=>e.phone).join(" "), "S IY AH V DH AH S T AA R Z h ɛ l d ə n z aː g ə n f ɔ n d eː ɐ̯ k ɔ s m ɔ s ɪ n z ə l");
  const bytes=Buffer.from(text);
  for (const [i,m] of marks.entries()) {
    assert.ok(m.start<m.end && m.end<pcm.length/480 && (!i||marks[i-1].end<=m.start));
    assert.equal(bytes.subarray(m.from,m.to).toString().replace(/[ぁ-ゖ]/gu,c=>String.fromCharCode(c.charCodeAt(0)+96)),moras[i]);
  }
  assert.ok(marks[0].cEnd && marks.at(-1).cEnd);
  assert.ok(marks.slice(1,-1).every(m=>m.cEnd===0));
  assert.equal(renderTitle(req,"Other:von der Erde",voice),undefined);
  assert.equal(renderTitle({...req,myna:{}},title,voice),undefined);
});

import {resonance,applyResonance} from "../concepts/genesis/kokoro/resonance.mjs";
import {planEnglish} from "../concepts/genesis/english/prosody.mjs";
import {articulate} from "../concepts/genesis/english/instrument.mjs";
import {planGerman} from "../concepts/genesis/german/plan.mjs";
import {project,neutral} from "../concepts/genesis/shared/profile.mjs";
test("resonance keeps the station plan and only touches vowel interiors",()=>{
  const model=structuredClone(rules);
  model.A.targets.o=model.A.targets.e;
  model.A.targets.u=model.A.targets.i;
  const r=resonance(model), v={model,unit};
  const before=renderTitle(req,title,voice);
  let changed=0;
  const after=renderTitle(req,title,v);
  const check=(score,p)=>{
    const b=project(score.frames,p), d=applyResonance(score,p,r);
    for(const e of score.events) for(let i=e.lo;i<e.hi;i++){
      if(!b[i]||!["IY","AH","AA","EH","AO","EY","IH"].includes(e.phone)||i<e.lo+2||i>=e.hi-2)
        assert.deepEqual(d[i],b[i]);
      else {
        assert.equal(d[i].hz,b[i].hz);
        assert.deepEqual(d[i].row.slice(129),b[i].row.slice(129));
        if(d[i].row.some((x,j)=>x!==b[i].row[j]))changed++;
      }
    }
  };
  const en=planEnglish("sea of the stars",{pitch:220,style:"conversational"});
  en.frames=articulate(en.events);
  for(const score of [en,planGerman("Heldensagen von der Kosmosinsel")]) check(score,neutral());
  assert.ok(changed);
  assert.deepEqual(after.marks,before.marks);
  assert.deepEqual(after.phones,before.phones);
  assert.equal(after.pcm.length,before.pcm.length);
  assert.ok(after.pcm.some((x,i)=>x!==before.pcm[i]));
});
import {readWord} from "../concepts/genesis/german/reading.mjs";
test("German compounds use independent roots and the learned phone clock",()=>{
  const s=planGerman("Heldensagen von der Kosmosinsel");
  assert.ok(s.words.every(w=>w.source==="lexicon"));
  assert.deepEqual(s.words.map(w=>w.secondary),[[7],[],[],[6]]);
  assert.equal(s.events[0].hi,8);
  assert.equal(readWord("Mond").phones.join(""),"moːnt");
  assert.equal(readWord("Vogel").phones.join(""),"foːgəl");
  const other=planGerman("Über dem Meer sind wir zu Hause.");
  assert.ok(other.frames.some(f=>f && f.row.every(Number.isFinite)));
});
import {renderWords,dictionarySpans} from "../concepts/genesis/kokoro/title.mjs";
test("English requires a whole dictionary token and its exact station reading",()=>{
  const hello="エイチイーエルエルオー", world="ダブリューオーアールエルディー";
  const make=text=>({text,moras:text.match(/[ァ-ヶ][ャュョァィゥェォ]?|ー/gu)});
  const line=make("ア、"+hello+"ア"+world+"、ア");
  const r=renderWords(line,"あ、HeLLoあWORLD、あ",voice);
  assert.equal(r.phones.map(e=>e.phone).join(" "),"HH EH L OW W ER L D");
  assert.equal(r.marks.length,line.moras.length);
  for(const [i,m] of r.marks.entries()){
    assert.ok(m.start<m.end && (!i || r.marks[i-1].end<=m.start));
    assert.equal(Buffer.from(line.text).subarray(m.from,m.to).toString(),line.moras[i]);
  }
  for(const c of ["hellox","hello2","hello_id","xhello","unknown","hello’s","ähello","helloHELLO"])
    assert.equal(renderWords(line,c,voice),undefined);
  assert.equal(renderWords({...line,myna:{}},"hello",voice),undefined);
  assert.equal(renderWords(make("ア"),"hello",voice),undefined);
  assert.equal(renderWords(make(hello+hello),"hello",voice),undefined);
  assert.equal(dictionarySpans("ＨｅＬＬｏ Qxz hello",make(hello+"キューエックスゼット"+hello).moras).length,2);
  const shared=make(hello+"エックス"+hello).moras;
  assert.deepEqual(dictionarySpans("helloX hello",shared).map(x=>x.hi),[shared.length]);
  assert.equal(dictionarySpans("three",make("スリー").moras).length,1);
  assert.equal(dictionarySpans("Mac PC",make("マックピーシー").moras).length,0);
});

test("mixed titles keep 3D, Japanese and unknown spans on the station clock", () => {
  const scale="エスシーエーエルイー", model="エムオーディーイーエル";
  const text="スリーディー リアル "+scale+" "+model+"、ア";
  const moras=text.match(/[ァ-ヶ][ャュョァィゥェォ]?|ー/gu);
  for (const phrase of ["Scale Model","scale MODEL","ＳＣＡＬＥ Ｍｏｄｅｌ"]) {
    const caption="3D Real "+phrase+"、あ";
    assert.deepEqual(dictionarySpans(caption,moras).map(h=>h.key),["scale","model"]);
  }
  for (const caption of ["rescale","modelX","scale_2","scale3D","3DModel","Qxz"])
    assert.deepEqual(dictionarySpans(caption,moras),[]);
  const input="ア、"+scale+" "+model+"、ア";
  const reading=input.match(/[ァ-ヶ][ャュョァィゥェォ]?|ー/gu);
  const line=renderWords({text:input,moras:reading},"あ、Scale Model、あ",voice);
  assert.deepEqual(line.phones.map(e=>e.phone),["S","K","EY","L","M","AA","D","AH","L"]);
  assert.equal(line.marks.length,reading.length);
  for(const [i,m] of line.marks.entries()) {
    assert.equal(Buffer.from(input).subarray(m.from,m.to).toString(),reading[i]);
    assert.ok(m.start<m.end && (!i || line.marks[i-1].end<=m.start));
  }
});
