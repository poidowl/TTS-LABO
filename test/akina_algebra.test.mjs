import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { audit, centre, predict } from "../concepts/akina/v12/algebra.mjs";
import { example } from "../concepts/akina/v12/example.mjs";
import { compile } from "../concepts/akina/v12/engine/gestures.mjs";
const file = name => readFileSync(new URL("../concepts/akina/v12/"+name,import.meta.url),"utf8");
const src = file("algebra.akina");

test("movement midpoint in ms and unobservable cases", () => {
  assert.equal(centre([[0],[0],[1]]),15);
  assert.equal(centre([[1],[1]]),null);
  assert.equal(predict(0,0,10,"REACH",100),null);
  assert.equal(predict(10,null,10,"LINGER",100),null);
});
test("independent affine forecasts and expansion flag", () => {
  assert.equal(predict(40,20,30,"REACH",100).affineMs,15);
  assert.equal(predict(40,70,30,"LINGER",100).affineMs,65);
  assert.equal(predict(40,50,30,"REACH",100).contraction,false);
});
test("two joins, observed interaction and unchanged score", () => {
  const a = example(), opts = JSON.parse(file("engine/settings.json"));
  const before = compile(src,a,opts);
  const [early,late] = audit(src,a);
  assert.deepEqual(compile(src,a,opts),before);
  assert.ok(early.timingShiftMs < 0 && late.timingShiftMs > 0);
  assert.ok(Math.abs(early.interactionMs + 9.7998) < 0.01);
  assert.ok(Math.abs(late.interactionMs - 3.5545) < 0.01);
  assert.ok(Math.abs(early.affineErrorMs + 9.501) < 0.01);
  assert.ok(early.interactionWithoutMs.QUIET < -2);
  assert.ok(early.interactionWithoutMs.DICTION > 2);
});
test("zero timing and absent gain are negative controls", () => {
  for (const trial of audit(file("intent.akina"),example()))
    assert.ok(Math.abs(trial.interactionMs) < 1e-10);
  for (const trial of audit(src.replace(/REACH|LINGER/g,"$& 0"),example()))
    assert.equal(trial.jointShiftVsGainMs,0);
});
test("directive order and comments do not change the audit", () => {
  const alt = src.replaceAll("INTENT QUIET\nINTENT DICTION","INTENT DICTION # test\n INTENT QUIET");
  assert.deepEqual(audit(alt,example()),audit(src,example()));
  assert.throws(()=>audit(file("competition.akina"),example()),/Expected INTENT/);
});
