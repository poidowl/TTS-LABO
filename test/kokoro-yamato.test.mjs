import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { kanaToMoras } from "../concepts/akina/neon/resolver.mjs";
import { readContrast, resolveContrast } from "../concepts/genesis/kokoro/yamato-akina.mjs";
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
  process.env.HOME = home;
  const model = structuredClone(rules);
  const { A, U } = model;
  A.memory.glide = A.memory.other;
  for (const [s, like] of Object.entries({o:"e",u:"a",n:"d",r:"d",g:"k",s:"sh",m:"d"}))
    for (const bag of [A.targets,A.counts,U.centres]) bag[s] = bag[like];
  model.moraPlan = {version:1,weights:{p:{"*":[0,0,0]},u:{"*":[Math.log(5)],roleV:[Math.log(2)]}}};
  return (text, slope = unit.slope, hz = 220) => {
    model.moraPlan.weights.p["*"] = Array(3).fill(12 * Math.log2(hz / 220));
    const phrases = [];
    let ph;
    for (const m of kanaToMoras(text)) {
      if (m.type === "pause") {
        if (ph) ph.pause_mora = true;
        ph = null;
        continue;
      }
      if (!ph) phrases.push(ph = { accent: 1, moras: [] });
      const name = String.fromCharCode(m.k.charCodeAt(0) + 96);
      ph.moras.push({text:name, vowel:m.syms.at(-1), consonant:m.syms.length > 1 ? m.syms[0] : null});
    }
    writeFileSync(join(dir, "parse"), "#!/bin/sh\n/bin/cat >/dev/null\nprintf '%s' '" + JSON.stringify(phrases) + "'\n", {mode:0o700});
    const request = {text, moras:phrases.flatMap(p => p.moras.map(m => m.text))};
    const voice = {model,unit:{...unit,slope}};
    const control = renderLine({...request,direction:{}}, voice);
    const live = renderLine(request,voice);
    return {live,control};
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
