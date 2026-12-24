import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { balance, dimension } from "../concepts/genesis/fluency/balance.mjs";
import { compare, summary } from "../concepts/genesis/fluency/compare.mjs";
import { perform, score, scenes } from "../concepts/genesis/expression/perform.mjs";
import { advance, session } from "../concepts/genesis/kokoro/exchange.mjs";
import { encode132 } from "../concepts/genesis/algebra/fs01.mjs";

test("a reversal stays one-dimensional, independent motion can be 2D", () => {
  assert.equal(dimension([[0,0],[0,0]]),null);
  assert.equal(dimension([[1,0],[-1,0]]),1);
  assert.equal(dimension([[0,1],[1,0]]),2);
  assert.equal(dimension([[3,4],[-4,3]]),2);
});

test("the original default and clock are preserved, including explicit false", () => {
  const off = perform("おかえり");
  assert.deepEqual(perform("おかえり",{fluent:false}),off);
  // From Astra 1150929, before adding this module.
  assert.equal(createHash("sha256").update(off.fs01).digest("hex"),"8dcee317aa80942545d9feb82c175e158019240bf4a5d0fab2b65cd4e77f3751");
  assert.throws(()=>score("あ",{fluent:"yes"}),/boolean/);
  assert.throws(()=>session({fluent:1}),/boolean/);
});

const lines = [["ja","ほしのひかり、すこしずつ、ちかづいてきたよ。"],
  ["ja","おかえり。きっと、だいじょうぶ？"], ["en","Stop, take the BLUE one!"],
  ["en","I want to walk with you."]];
for (const [lang, text] of lines) {
  test(text + " holds consonants, pauses, vowel nuclei and their FS01 bytes fixed", () => {
    for (const scene of Object.keys(scenes)) {
      const base = score(text,{lang,scene}), on = score(text,{lang,scene,fluent:true});
      const { fluency, ...rest } = on.trace;
      assert.deepEqual(rest,base.trace);
      const a = encode132(base.frames), b = encode132(on.frames);
      assert.equal(a.length,b.length);
      const moved = new Set();
      for (const j of fluency) if (j.timing) {
        assert.ok(j.after.bend < j.before.bend && j.after.effort < j.before.effort);
        assert.ok(j.after.swing !== null && j.after.swing <= j.before.swing + 1e-10);
        assert.ok(j.after.peak <= j.before.peak + 1e-10);
        assert.ok(j.after.speed <= j.before.speed + 1e-10);
        assert.ok(j.trials.some(q=>!q.reasons.length && q.time === j.timing));
        assert.equal(j.timing[0],0);
        assert.equal(j.timing.at(-1),j.timing.length-1);
        for (let k=1; k<j.timing.length; k++) {
          assert.ok(j.timing[k] >= j.timing[k-1] && Math.abs(k-j.timing[k]) <= 2);
          if (k<j.timing.length-1) moved.add(j.lo+k);
        }
      }
      for (const e of rest.events) {
        for (let i=e.lo;i<e.hi;i++) {
          if (moved.has(i)) {
            assert.ok(e.vowel && !e.silent && i>e.lo && i<e.hi-1);
            assert.ok(Math.abs(2*i-e.lo-e.hi+1)>1);
            assert.equal(on.frames[i].hz,base.frames[i].hz);
            assert.equal(on.frames[i].row[140],base.frames[i].row[140]);
            assert.deepEqual(on.frames[i].row.slice(129,134),base.frames[i].row.slice(129,134));
          } else {
            assert.deepEqual(on.frames[i],base.frames[i]);
            const offset=16+i*132;
            assert.deepEqual(a.slice(offset,offset+132),b.slice(offset,offset+132));
          }
        }
      }
    }
  });
}

test("the vane can reject a smoother candidate and alter actual output", () => {
  const text = "あたまにほんをのせて、ゆっくりあるいてみよう。";
  const takes = compare(text);
  const { guarded, original, retimed } = takes;
  assert.notDeepEqual(guarded.fs01, retimed.fs01);
  assert.notDeepEqual(guarded.audio, original.audio);
  assert.deepEqual(guarded.audio,perform(text,{fluent:true}).audio);
  const totals=summary(takes);
  assert.ok(totals.vetoed > 0 && totals.revised > 0);
  assert.ok(guarded.trace.fluency.some(j=>j.trials.some(q=>q.reasons.join() === "dimension")));
  assert.ok(totals.flux.count && totals.vane.count && totals.vane.means.every(Number.isFinite));
});

test("no target across a break, static vowel or short nucleus", () => {
  const a = score("あ、い、う。", {fluent:true});
  assert.deepEqual(a.trace.fluency,[]);
  const frames = Array(22).fill(a.frames.find(Boolean));
  const edges = [{lo:0,hi:1},{lo:1,hi:15,vowel:true},{lo:15,hi:21,vowel:true},{lo:21,hi:22}];
  assert.deepEqual(balance(frames,edges), {frames,joins:[]});
});

test("Kokoro probes and speech agree without modifying reply time or memory", () => {
  function call(fluent) {
    const s=advance(session({fluent}),{type:"begin",text:"おかえり",scene:"reunion"}).state;
    const ready=advance(s,{type:"probe"}), sent=advance(s,{type:"try"});
    assert.deepEqual(ready.take.audio,sent.take.audio);
    return sent;
  }
  const a=call(false),b=call(true);
  assert.deepEqual(b.state.mind,a.state.mind);
  assert.deepEqual(b.take.spans,a.take.spans);
  assert.notDeepEqual(b.take.fs01,a.take.fs01);
});

test("せて before the break stays intact, including rendered samples", () => {
  const text = "あたまにほんをのせて、ゆっくりあるいてみよう。";
  const a = perform(text), b = perform(text, { fluent:true });
  const start = a.trace.events.findIndex(e => e.kana === "せ");
  const part = a.trace.events.slice(start,start+4);
  assert.deepEqual(part.map(e => e.phone), ["s","e","t","e"]);
  const lo = part[0].lo, hi = part.at(-1).hi;
  assert.ok(b.trace.fluency.some(j=>j.timing));
  assert.ok(!b.trace.fluency.some(j=>j.lo >= lo && j.lo < hi));
  assert.deepEqual(a.audio.slice(480*lo,480*hi), b.audio.slice(480*lo,480*hi));
});
