import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, next, replay, session } from "../concepts/genesis/kokoro/exchange.mjs";
import { afterglow, fork, histories } from "../concepts/genesis/kokoro/trials.mjs";
import { perform, scenes } from "../concepts/genesis/expression/perform.mjs";
const begin = (text="おかえり", lang="ja", scene="daily") => ({type:"begin", text, lang, scene});
const say = {type:"try"}, ack = {type:"ack", turn:1};
const wait = ms => ({type:"wait",ms});

test("no preview changes the partner, effort, turn or utterance clock", () => {
  for (const scene of Object.keys(scenes)) {
    const line = begin("きっと、だいじょうぶ？", "ja", scene);
    const prepared = advance(session(), line).state;
    const before = JSON.stringify(prepared);
    const probe = advance(prepared, {type:"probe"});
    assert.equal(probe.state,prepared);
    const sent = advance(prepared,say);
    assert.equal(JSON.stringify(prepared),before);
    assert.deepEqual(sent.take.fs01,probe.take.fs01);
    assert.deepEqual(sent.take.fs01,perform(line.text,{scene}).fs01);
    assert.equal(sent.state.timeMs, sent.take.audio.length/48);
    assert.ok(sent.take.spans.filter(ms => ms < 0).length >= 3);
    assert.equal(sent.state.mind.turn,1);
  }
});

test("feedback selects speech, silence or yielding on identical prefixes", () => {
  for (const [lang,text] of [["ja","おかえり"],["en","Welcome home."]]) {
    const { first, quiet, ask, ack, busy } = fork({lang,text});
    const other = fork({lang,text, history:histories[1]});
    assert.deepEqual(first.take.audio,other.first.take.audio);
    assert.deepEqual([quiet.action,other.quiet.action,ask.action,ack.action,busy.action],
      ["say","wait","say","settled","yield"]);
    assert.equal(other.quiet.next.ms,229);
    assert.equal(quiet.take.trace.context.drives.repair,0);
    assert.equal(ask.take.trace.context.drives.repair,1);
    assert.equal(ask.state.observations,first.state.observations);
    assert.ok(ask.take.trace.speechMs>quiet.take.trace.speechMs);
    const consonants = t => t.trace.events.filter(e=>!e.silent && !e.vowel).map(e=>[e.phone,e.hi-e.lo]);
    assert.deepEqual(consonants(ask.take),consonants(first.take));
    const start = t => t.trace.onsetMs*48;
    assert.notDeepEqual(quiet.take.audio.slice(start(quiet.take),start(quiet.take)+12000),
                        ask.take.audio.slice(start(ask.take),start(ask.take)+12000));
    assert.equal(replay([wait(5000),say],quiet.state).log.at(-1).action,"hold");
    assert.equal(replay([wait(5000),say],ack.state).log.at(-1).action,"settled");
    assert.throws(()=>advance(quiet.state,{type:"ask",turn:1}));
  }
});

test("feedback cannot cross turns and accidentally train on its own retry", () => {
  const a = replay([begin(),say,wait(100),{type:"ask",turn:1},say]).state;
  assert.throws(()=>advance(a,ack));
  assert.throws(()=>advance(a,{type:"ack"}));
  const b = advance(a,{type:"ack",turn:2});
  assert.equal(b.observation,null);
  assert.equal(b.state.observations,0);
  assert.equal(b.state.floorMs,0);
  assert.throws(()=>advance(b.state,{type:"ack",turn:2}));
  const separate = session();
  assert.equal(separate.mind.turn,0);
  assert.equal(separate.responseMs,800);
  assert.deepEqual(separate,JSON.parse(JSON.stringify(separate)));
});

test("response due excludes a busy floor while effort still decays", () => {
  const sent = replay([begin(),say]).state;
  const a = replay([wait(150),{type:"busy"},wait(1700),{type:"free"},wait(100)],sent).state;
  const b = advance(sent,wait(250)).state;
  assert.ok(Math.abs(a.mind.due-b.mind.due)<1e-12);
  assert.ok(a.mind.load < b.mind.load);
  assert.equal(next(a).ms,550);
  assert.equal(a.quietMs,250);
  assert.equal(advance(a,ack).observation,null);
  const x = replay([wait(549),wait(1),say],a).log.at(-1);
  assert.equal(x.action,"say");
  assert.equal(x.state.responseMs,sent.responseMs);
});

test("the previous line can color a new line without switching its words", () => {
  const a = afterglow({ms:250}), b = afterglow({ms:5000});
  assert.deepEqual(a.first.take.fs01,b.first.take.fs01);
  assert.equal(a.next.take.trace.text,"よかった");
  assert.equal(a.next.take.trace.context.drives.repeat,0);
  assert.ok(a.next.take.trace.context.value > b.next.take.trace.context.value);
  assert.notDeepEqual(a.next.take.fs01,b.next.take.fs01);
  assert.equal(a.next.state.responseMs,b.next.state.responseMs);
  const c = JSON.parse(JSON.stringify(a.first.state));
  assert.deepEqual(replay([wait(850),say],c).log.at(-1).take.fs01,
    replay([wait(850),say],a.first.state).log.at(-1).take.fs01);
});

test("English echo retains boundaries, folds case, and only remembers the preceding line", () => {
  const first = replay([begin("Ice cream.","en"),say,ack]).state;
  const repeat = words => replay([begin(words,"en"),say], first).log.at(-1).take.trace.context.drives.repeat;
  assert.ok(repeat("ICE cream!") > 0);
  assert.equal(repeat("Icecream!"),0);
  const third = replay([begin("Hi.","en"),say,{type:"ack",turn:2},begin("Ice cream.","en"),say],first);
  assert.equal(third.log.at(-1).take.trace.context.drives.repeat,0);
});

test("declining to seek a reply disables unsolicited retries and bad events are rejected", () => {
  assert.equal(replay([{...begin(),want:0},say,wait(10000),say]).log.at(-1).action,"hold");
  const first = advance(session(),begin()).state;
  assert.throws(()=>advance(first,begin()));
  for (const e of [ack,begin("hello"),begin("yo","fr"),begin("きみ","ja","abc"),wait(-1),
    wait(0.01),{type:"try",x:0},{type:"constructor"},{type:"ask",turn:0}])
    assert.throws(()=>advance(session(),e));
});

test("busy floor and asking again never turn into new response observations", () => {
  const { state } = replay([begin(),say,{type:"busy"},wait(900),{type:"free"},
    wait(800),say,{type:"ask",turn:2},say,{type:"ack",turn:3}]);
  assert.equal(state.observations,0);
  assert.equal(state.floorMs,0);
});
