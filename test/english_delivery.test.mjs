import {test} from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {planEnglish} from "../concepts/genesis/english/prosody.mjs";
import {speakEnglish} from "../concepts/genesis/english/speak.mjs";
import {packCMU,parsePackedCMU} from "../concepts/genesis/english/slim-dict.mjs";
import {parseCMU} from "../concepts/genesis/english/words.mjs";

const line="I wanted the blue one.";
const route="When you get to the end of the street turn right and take the first road on the left.";
const time=(s,i)=>s.words[i].hi-s.words[i].lo;
const hz=(s,i)=>s.events.filter(e=>e.wordIndex===i && e.stress!=null).flatMap(e=>e.hz);
const rms=(s,i)=>{
  const {lo,hi}=s.words[i];
  const y=s.audio.slice(lo*480,hi*480);
  return Math.sqrt(y.reduce((sum,v)=>sum+v*v,0)/y.length);
};
test("A contrast can move independently of phones, lexical stress and speaker",()=>{
  const a=speakEnglish(line,{style:"conversational",focus:1});
  const b=speakEnglish(line,{style:"conversational",focus:3});
  assert.deepEqual(a.words.map(w=>w.phones),b.words.map(w=>w.phones));
  assert.deepEqual(a.events.map(e=>e.stress),b.events.map(e=>e.stress));
  assert.equal(a.audio.length,b.audio.length);
  for (const [i,x,y] of [[1,a,b],[3,b,a]]) {
    assert.ok(time(x,i)>time(y,i));
    assert.ok(Math.max(...hz(x,i))>Math.max(...hz(y,i)));
    assert.ok(rms(x,i)>rms(y,i));
    assert.ok(x.words[i].focus);
    assert.equal(x.events.filter(e=>e.emphasis).length,1);
  }
  assert.deepEqual(a.fs01,speakEnglish("I WANTED the blue one.",{style:"conversational"}).fs01);
  assert.deepEqual(b.fs01,speakEnglish("I wanted the BLUE one.",{style:"conversational"}).fs01);
});

test("Caps can be disabled. Explicit focus can even select a weak word",()=>{
  const base=planEnglish(line);
  assert.deepEqual(base.events,planEnglish("I WANTED THE BLUE ONE.").events);
  assert.deepEqual(base.events,planEnglish("I wanted the BLUE one.",{focus:"none"}).events);
  assert.ok(planEnglish("I saw TTS.").words.every(w=>!w.focus));
  const w=planEnglish("I wanted the BLUE one.",{focus:2});
  assert.deepEqual(w.words.filter(e=>e.focus).map(e=>e.word),["the"]);
  assert.deepEqual(w.words[2].phones,base.words[2].phones);
  assert.ok(w.events.some(e=>e.wordIndex===2 && !e.reduced && e.emphasis));
});

test("Phrase cues follow wording, an explicit gap has fixed wall-clock length and replaces punctuation",()=>{
  const score=planEnglish(route,{style:"conversational"});
  assert.equal(score.phrases.length,2);
  assert.equal(score.words[score.phrases[0].last].word,"street");
  assert.equal(score.phrases[0].ending,"continue");
  assert.equal(score.phrases[0].pauseMs,170);
  assert.equal(planEnglish(route,{style:"conversational",phrasing:"punctuation"}).phrases.length,1);
  for (const speed of [0.75,1.5]) {
    const s=planEnglish(route.replace("street","street,"),{speed,style:"reflective",pauses:[{after:8,ms:250}]});
    assert.equal(s.words[9].lo-s.words[8].hi,25);
    assert.equal(s.phrases[0].reason,"manual");
    assert.equal(s.events.filter(e=>e.phone==="SIL").length,3);
  }
});

test("Ending instructions preserve timing; pitch controls remain bounded",()=>{
  const p=ending=>planEnglish("You are coming home.",{style:"conversational",ending});
  const falls=p("fall"), rises=p("rise"), level=p("level"), scoop=p("fall-rise");
  const tail=s=>hz(s,3).at(-1);
  assert.ok(tail(rises)>tail(level) && tail(level)>tail(falls));
  assert.equal(new Set(hz(level,3).slice(-4)).size,1);
  assert.ok(Math.min(...hz(scoop,3))<tail(scoop));
  assert.deepEqual(falls.words,rises.words);
  const flat=planEnglish(line,{focus:1,range:0,pitch:173});
  assert.ok(hz(flat,1).every(v=>v===173));
  for (const pitch of [110,310]) {
    const s=planEnglish("I know?",{style:"lively",pitch,range:1.6,focus:1});
    assert.ok(hz(s,1).every(v=>v>=70 && v<=850));
  }
});
test("Style changes rhythmic proportions rather than replay speed",()=>{
  const plans=["plain","conversational","lively","reflective"].map(style=>planEnglish("We can try again.",{style}));
  assert.equal(new Set(plans.map(p=>JSON.stringify(p.events))).size,4);
  assert.ok(time(plans[2],1)<time(plans[0],1));
  assert.ok(time(plans[3],3)>time(plans[2],3));
});
test("CLI indices use spoken words, invalid directions are rejected",()=>{
  const cli=JSON.parse(execFileSync(process.execPath,["concepts/genesis/english/cli.mjs",line,"--focus","4","--pause","2=250","--ending","rise","--style","lively"]));
  assert.equal(cli.words[3].focus,true);
  assert.equal(cli.phrases[0].pauseMs,250);
  assert.equal(cli.phrases.at(-1).ending,"rise");
  const gap={after:1,ms:120};
  for(const opts of [{focus:-1},{focus:5},{style:"constructor"},{ending:"high"},{phrasing:"all"},
    {pauses:[{after:4,ms:120}]},{pauses:[gap,gap]},{pauses:[{after:0,ms:15}]}])
    assert.throws(()=>planEnglish(line,opts));
});
test("Browser dictionary compression preserves first readings and stress",()=>{
  const d=parseCMU("read R EH1 D\nread(2) R IY1 D\nreader R IY1 D ER0\nwe'll W IY1 L");
  assert.deepEqual([...parsePackedCMU(packCMU(d))],[...d]);
});
