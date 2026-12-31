import test from "node:test";
import assert from "node:assert/strict";
import {renderDialogue} from "../concepts/genesis/english/dialogue.mjs";
import {readEnglish} from "../concepts/genesis/english/words.mjs";
import {speakEnglish} from "../concepts/genesis/english/speak.mjs";
import {scenes} from "../concepts/genesis/english/scenes.mjs";

function exchange(...lines) {
  return lines.map((text,i)=>({text,speaker:i%2 ? "B":"A"}));
}
test("Spoken clarification inherits one unambiguous prior reading, never the other voice",()=>{
  const lines=exchange("Are we live?","We're live.","Live?");
  const a=renderDialogue(lines);
  for (const turn of a.turns) assert.deepEqual(turn.phones.slice(-3),["L","AY1","V"]);
  assert.equal(a.turns[2].words[0].source,"echo");
  assert.equal(a.turns[2].focusWord,"Live");
  assert.equal(a.turns[2].cue,"echo");
  assert.equal(a.turns[2].ending,"rise");
  assert.deepEqual(renderDialogue(exchange("Where do you live?","Live?")).turns[1].phones,["L","IH1","V"]);
  assert.equal(readEnglish("Record?",{previousWords:readEnglish("I record a record.")})[0].source,"context");
  assert.deepEqual(readEnglish("Read?",{previousWords:readEnglish("I read it yesterday.")})[0].phones,["R","EH1","D"]);
  assert.deepEqual(readEnglish("Read?")[0].phones,["R","IY1","D"]);
});

test("The same answer marks what changed, without changing phones",()=>{
  const answer="The blue bird.";
  const color=renderDialogue(exchange("The red bird?",answer));
  const noun=renderDialogue(exchange("The blue car?",answer));
  assert.equal(color.turns[1].focusWord,"blue");
  assert.equal(noun.turns[1].focusWord,"bird");
  assert.deepEqual(color.turns[1].phones,noun.turns[1].phones);
  assert.equal(renderDialogue(exchange("Red or blue?","Blue.")).turns[1].cue,"reply");
  assert.equal(renderDialogue(exchange("The red bird?","The blue BIRD.")).turns[1].focusWord,"BIRD");
  assert.equal(renderDialogue(exchange("Where is the bird?")).turns[0].ending,"fall");
});

test("One voice path, exact speech gaps, no clipping or truncation",()=>{
  const lines=exchange("The blue bird.","The blue bird?","Yes.");
  const plain=renderDialogue(lines,{acted:false});
  const acted=renderDialogue(lines);
  assert.equal(acted.sampleRate,48000);
  assert.ok(acted.audio.every(x=>Number.isFinite(x) && Math.abs(x)<1));
  assert.deepEqual(plain.turns.map(t=>t.phones),acted.turns.map(t=>t.phones));
  assert.deepEqual(acted.turns.map(t=>t.gapMs),[0,170,150]);
  for (const [i,t] of plain.turns.entries()) {
    const base=speakEnglish(t.text,i%2 ? {pitch:145,tract:.95,range:.92} : {pitch:202,tract:1.055,range:1.05});
    if(i) assert.equal(t.startMs-plain.turns[i-1].endMs,300);
    assert.deepEqual(plain.audio.slice((t.startMs-10)*48,(t.endMs+10)*48),base.audio.slice(70*48,-130*48));
    assert.equal(t.startMs,t.words[0].startMs);
    assert.equal(t.endMs,t.words.at(-1).endMs);
  }
  assert.deepEqual(acted.audio,renderDialogue(lines).audio);
  assert.notDeepEqual(acted.audio,plain.audio);
});

test("No context borrowing from the same speaker or an intervening turn",()=>{
  const lines = exchange("We're live.","Live?","Yes.","Live?");
  lines[1].speaker="A";
  const {turns}=renderDialogue(lines);
  for (const i of [1,3]) {
    assert.equal(turns[i].cue,"question");
    assert.deepEqual(turns[i].phones,["L","IH1","V"]);
  }
});

test("Reject invalid dialogue and unknown strict words without partial rendering",()=>{
  for (const lines of [[],{},[null],exchange(""),exchange("123#"),exchange("..."),
    [{speaker:"C",text:"Hi"}],exchange("a".repeat(241)),Array(41).fill({speaker:"B",text:"Yes."})])
    assert.throws(()=>renderDialogue(lines));
  assert.throws(()=>renderDialogue(exchange("Hello.","Flibbertigibbet."),{strict:true}),/Unknown/);
  assert.equal(new Set(scenes.map(s=>s.id)).size,scenes.length);
  assert.ok(scenes.every(s=>s.lines.length>=2));
});

test("numeric echoes use spoken words and point at the original display token",()=>{
  const {turns}=renderDialogue(exchange("Gate 15.","Fifteen?","No, 50!","$5.01 at 8:05?"));
  assert.equal(turns[1].cue,"echo");
  assert.equal(turns[2].focusWord,"50");
  assert.deepEqual(turns[3].words[0].spoken,["five","dollars","and","one","cent"]);
  assert.deepEqual(turns[3].words[2].spoken,["eight","oh","five"]);
  for (const t of turns) for (const w of t.words)
    assert.equal(t.text.slice(w.offset,w.offset+w.word.length),w.word);
});
