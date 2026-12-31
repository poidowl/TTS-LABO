import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { kanaToMoras } from "../concepts/akina/neon/resolver.mjs";
import { readContrast, resolveContrast } from "../concepts/genesis/kokoro/yamato-akina.mjs";
import { compileLine } from "../concepts/genesis/kokoro/station-score.mjs";
import { renderLine } from "../concepts/genesis/kokoro/runtime.mjs";
import { rules, unit } from "./kokoro-fixture.mjs";

test("YAMATO needs evidence to distinguish open, linked and settled forms", () => {
  const decide = (s, edge) => resolveContrast(readContrast(s, edge)).id;
  assert.equal(decide("デキタ", "。"), "オク");
  assert.equal(decide("デキタカ", "。"), "トウ");
  assert.equal(decide("ドウナルカ", ""), "トウ");
  assert.equal(decide("ドウナルカヲ", "、"), "ツナグ");
  assert.equal(decide("ナンガデキタラカンセイカオ", "、"), "ツナグ");
  assert.equal(decide("ナニガデキタラカンセーカヲ", "、"), "ツナグ");
  assert.equal(decide("オダイガキマリマシタ", "。"), "オク");
  for (const s of ["カ", "スイカ", "カオ", "ヤンカ", "ドウカ", "キタ", "カンセイカモ", "ドウナルカヲ"])
    assert.equal(decide(s, "。"), null, s);
  for (const edge of ["？", "?", "！？", "！", "…", "、", " "])
    assert.equal(decide("ドウデスカ", edge), null, edge);
  assert.deepEqual(resolveContrast([1,1,1]).observed, [0,1,2]);
  assert.equal(resolveContrast([1,1,null]).id, null);
  assert.equal(resolveContrast([1,null,0]).id, null);
  assert.equal(resolveContrast([1,0,1]).id, null);
  assert.equal(resolveContrast([0,1,1]).id, null);
});

// A private temp HOME supplies synthetic accent phrases to the actual station reader.
// No real profile, recordings or private parser required.
function station(t) {
  const home = mkdtempSync(join(tmpdir(), "yak-"));
  const dir = join(home, ".local/share/nukumi-genesis/reading-v1");
  const old = process.env.HOME;
  t.after(() => {
    if (old == null) delete process.env.HOME;
    else process.env.HOME = old;
    rmSync(home, { recursive: true, force: true });
  });
  mkdirSync(dir, {recursive:true});
  // Keep the real spawn, stdin pipe and 250 ms deadline. Use the system shell
  // rather than launching freshly written executables on the station Mac.
  symlinkSync("/bin/sh", join(dir, "parse"));
  writeFileSync(join(dir, "dict"), `set -eu
while IFS= read -r line; do :; done
IFS= read -r phrases < reply.json
printf '%s' "$phrases"
`);
  process.env.HOME = home;
  const model = structuredClone(rules);
  const { A, U } = model;
  A.memory.glide = A.memory.other;
  for (const [s, like] of Object.entries({o:"e",u:"a",n:"d",r:"d",g:"k",s:"sh",m:"d",h:"sh",z:"sh"}))
    for (const bag of [A.targets,A.counts,U.centres]) bag[s] = bag[like];
  model.moraPlan = {version:1,weights:{p:{"*":[0,0,0]},u:{"*":[Math.log(5)],roleV:[Math.log(2)]}}};
  return (text, slope = unit.slope, hz = 220) => {
    model.moraPlan.weights.p["*"] = Array(3).fill(12 * Math.log2(hz / 220));
    const phrases = [];
    let ph;
    for (const m of kanaToMoras(text.replaceAll("…", "。"))) {
      if (m.type === "pause") {
        if (ph) ph.pause_mora = true;
        ph = null;
        continue;
      }
      if (!ph) phrases.push(ph = { accent: 1, moras: [] });
      if (m.type === "sokuon") {
        ph.moras.push({text:"ッ", vowel:"cl", consonant:null});
        continue;
      }
      const name = String.fromCharCode(m.k.charCodeAt(0) + 96);
      ph.moras.push({text:name, vowel:m.syms.at(-1), consonant:m.syms.length > 1 ? m.syms[0] : null});
    }
    writeFileSync(join(dir, "reply.json"), JSON.stringify(phrases) + "\n");
    const request = {text, moras:phrases.flatMap(p => p.moras.map(m => m.text))};
    const voice = {model,unit:{...unit,slope}};
    const control = renderLine({...request,direction:{}}, voice);
    const live = renderLine(request,voice);
    return {live,control,request,voice};
  };
}

test("actual AKINA steps reach FS01 and PCM, preserving phones, rows, level and cue timing", t => {
  const pair = station(t);
  const {live, control} = pair("できた。できたか。なんができたらかんせいかを、きた。");
  const decisions = live.score.info.yamato.decisions;
  assert.deepEqual(decisions.map(d => [d.id,d.event.group]), [["オク",0],["トウ",1],["ツナグ",2]]);
  assert.deepEqual(live.marks, control.marks);
  assert.deepEqual(live.gaps, control.gaps);
  assert.equal(live.pcm.length, control.pcm.length);
  assert.deepEqual(live.score.events.map(e => e.symbol), control.score.events.map(e => e.symbol));
  for (const [g,end] of [-1,2,1,0].entries()) {
    const marks = live.marks.filter(m => m.group === g);
    const lo = marks[0].start, hi = marks.at(-1).end;
    if (end) {
      assert.deepEqual(live.state.intonation[g], decisions[g].event.movement);
      assert.ok(live.pcm.slice(lo*480,hi*480).some((x,i) => x !== control.pcm[lo*480+i]));
    }
    const range = b => b.subarray(16 + lo*132, 16 + hi*132);
    assert.equal(range(live.fs01).equals(range(control.fs01)), !end);
    for (let i=lo; i<hi; i++) {
      const a = live.score.frames[i], b = control.score.frames[i];
      assert.deepEqual(a.row, b.row);
      assert.equal(a.db, b.db);
      const shift = 12 * Math.log2(a.hz / b.hz);
      assert.ok(Math.abs(shift - end*(i-lo+0.5)/(hi-lo)) < 1e-10);
    }
  }
  assert.equal(live.state.want, 0);
  assert.deepEqual(control.state.intonation, {});
});

test("only an observed prediction drives the reaction, preserving the station clock", t => {
  const pair = station(t);
  for (const text of ["あたった！","あれ、はずれた。"]) {
    const {live,request,voice} = pair(text);
    const react = (actual, count) => renderLine({...request, myna:{guess:1,actual,count,seen:8}},voice);
    const hit = react(1,2), miss = react(12,2);
    assert.equal(live.score.info.myna, undefined);
    for (const line of [hit,miss]) {
      assert.equal(line.state.want, 0);
      assert.equal(line.score.info.yamato, undefined);
      assert.equal(line.score.info.myna.expected, 0.25);
      assert.deepEqual(line.marks, live.marks);
      assert.deepEqual(line.gaps, live.gaps);
      assert.equal(line.pcm.length, live.pcm.length);
      assert.deepEqual(line.score.events.map(e => e.symbol), live.score.events.map(e => e.symbol));
      assert.ok(!line.fs01.equals(live.fs01));
    }
    assert.equal(hit.state.valence, 1);
    assert.equal(miss.state.valence, -1);
    assert.equal(hit.state.arousal, 0.75);
    assert.equal(miss.state.arousal, 0.25);
    assert.equal(hit.score.info.myna.scoopSt, 0);
    assert.equal(miss.score.info.myna.scoopSt, 0.5);
    const certain = react(1,8), surprise = react(12,8);
    assert.equal(certain.state.valence, 1);
    assert.equal(certain.state.arousal, 0);
    assert.ok(hit.score.info.requested.gain > certain.score.info.requested.gain);
    assert.ok(miss.score.info.requested.gain < surprise.score.info.requested.gain);
    assert.ok(!certain.fs01.equals(hit.fs01));
    assert.ok(!surprise.fs01.equals(miss.fs01));
    assert.ok(!hit.fs01.equals(miss.fs01));
    const after = renderLine(request,voice);
    assert.ok(after.fs01.equals(live.fs01));
    assert.deepEqual(after.pcm,live.pcm);
  }
});

test("miss adds only N_SCOOP on the last vowel to the appraisal and never doubles a question", t => {
  const pair = station(t);
  for (const text of ["あれ、はずれた。","できたか。","できたか？","できたか?","なん。"]) {
    const {request,voice} = pair(text);
    const miss = renderLine({...request,myna:{guess:12,actual:1,count:2,seen:4}},voice);
    const plain = renderLine({...request,direction:{valence:-1,arousal:0.5}},voice);
    const {cEnd,end} = plain.marks.at(-1);
    const budget = /[？?]|ん。/u.test(text) ? 0 : 1;
    assert.equal(miss.score.info.yamato,undefined);
    assert.equal(miss.score.info.myna.scoopSt,budget);
    assert.equal(miss.fs01.equals(plain.fs01),budget === 0);
    plain.score.frames.forEach((a,i) => {
      const b = miss.score.frames[i];
      if (i < cEnd || i >= end) return assert.deepEqual(a,b);
      const u = (i - cEnd + 0.5) / (end - cEnd);
      const rise = budget * Math.max(0,(u - 0.12) / 0.88) ** 2.2;
      assert.equal(b.shift,a.shift + rise);
      assert.equal(b.hz,a.hz * 2 ** (rise / 12));
      assert.equal(b.db,a.db);
      assert.deepEqual(b.row,a.row);
    });
  }
});

test("prediction evidence must be complete, exclusive and supported by this station", t => {
  const {request,voice} = station(t)("あたった！");
  const valid = {guess:1,actual:2,count:2,seen:3};
  for (const myna of [undefined,null,[],true,{}, {guess:1,actual:2,count:2}, {...valid,won:true},
    ...["guess","actual","count","seen"].flatMap(k =>
      [0,-1,1.5,"2",NaN,Infinity,Number.MAX_SAFE_INTEGER+1].map(x => ({...valid,[k]:x}))),
    {...valid,guess:13},{...valid,actual:13},{...valid,count:1},{...valid,count:4}])
    assert.throws(() => renderLine({...request,myna},voice),/mismatch/);
  const req = {...request,myna:valid};
  assert.throws(() => renderLine({...req,direction:{}},voice),/mismatch/);
  assert.throws(() => renderLine(req,{model:rules,unit}),/mismatch/);
  assert.throws(() => renderLine(req,voice,undefined,"dm02"),/mismatch/);
});

test("question punctuation, unlicensed text, zero units and unannotated voices stay unchanged", t => {
  const pair = station(t);
  for (const [s,amp,hz] of [
    ["できたか？"], ["きたか。"], ["できたか。",0], ["できたか。",4,800], ["できた。",4,72],
  ]) {
    const {live,control} = pair(s,amp,hz);
    assert.equal(live.score.info.yamato, undefined);
    assert.ok(live.fs01.equals(control.fs01));
    assert.deepEqual(live.pcm, control.pcm);
  }
  const req = {text:"できたか。",moras:["デ","キ","タ","カ"]};
  const neutral = renderLine(req, {model:rules,unit});
  assert.deepEqual(neutral.state.intonation, {});
  assert.equal(neutral.score.info.yamato, undefined);
  assert.throws(() => renderLine({...req, yamato:"カ"}, {model:rules,unit}), /mismatch/);
});

test("YAMATO distinguishes a handoff, a held thought and its release from the same reading", t => {
  const pair = station(t);
  const {live,control} = pair("きた、きた…きた…。きた？");
  assert.deepEqual(live.score.info.yamato.decisions.map(d=>[d.id,d.event.group]),
    [["ワタス",0],["タメル",1],["ヨイン",2]]);
  assert.deepEqual(live.marks,control.marks);
  assert.deepEqual(live.gaps,control.gaps);
  assert.deepEqual(live.score.events.map(e=>e.symbol),control.score.events.map(e=>e.symbol));
  assert.equal(live.pcm.length,control.pcm.length);
  assert.notDeepEqual(live.pcm,control.pcm);
  for (const [g, [end, arc]] of [[1,0],[1,-1],[-1,1],[0,0]].entries()) {
    const section = live.marks.filter(m=>m.group===g);
    const lo = section[0].start, hi = section.at(-1).end;
    for (let i=lo; i<hi; i++) {
      const x = (i-lo+0.5)/(hi-lo);
      const a = live.score.frames[i], b = control.score.frames[i];
      assert.ok(Math.abs(12*Math.log2(a.hz/b.hz) - (end*x + arc*4*x*(1-x))) < 1e-10);
      assert.deepEqual(a.row,b.row);
      assert.equal(a.db,b.db);
    }
  }
  for(const bits of [[2,1,null],[2,null,1],[2,0,0]]) assert.equal(resolveContrast(bits).id,null);
  for(const edge of ["…？","…！","？","！"," ","・","、"])
    assert.equal(resolveContrast(readContrast("キタ",edge)).id,null);
  for(const text of ["きた…？","きた…！","あ、きた。"]) {
    const {live,control} = pair(text);
    assert.deepEqual(live.pcm,control.pcm);
  }
});

test("a Japanese slice before an English or German span still has a successor", t => {
  const pair = station(t);
  for (const [text,expected] of [["きた…","タメル"],["きた、","ワタス"],["できた",undefined],["できた。","オク"]]) {
    const {request,voice} = pair(text);
    const {score} = compileLine(request,voice,"fs01",true);
    assert.equal(score.info.yamato?.decisions[0].id,expected);
  }
});
