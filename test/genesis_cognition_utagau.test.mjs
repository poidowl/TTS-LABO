import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { compileYamato, runYamato } from "../concepts/genesis/cognition/yamato.mjs";
import { auditFuda, fudaTrial, fudaSign, fudaSource, fudaWord } from "../concepts/genesis/cognition/yamato_cases.mjs";

test("ウタガウ is one operation and preserves old names and literals", () => {
  assert.deepEqual(compileYamato("いれ　うたがうみ").map(n => [n.op, n.at]),
    [["イ", 0], ["レ", 1], ["ウタガウ", 3], ["ミ", 7]]);
  assert.deepEqual(runYamato("ナ「ウタガウ」「シ「うたがう」」ヨ「ウタガウ」").output, ["うたがう"]);
  const old = "ナ「ウ」「シ「一」」ナ「タ」「シ「二」」ナ「ガ」「シ「三」」ウタガウ";
  assert.deepEqual(runYamato(old).output, ["一", "二", "三", "一"]);
  assert.throws(() => compileYamato("イレウタガ"), /知らない/);
  assert.throws(() => runYamato("ウタガウ", fudaTrial()), /見本/);
  assert.throws(() => runYamato("イ ウタガウ", { ...fudaTrial(), doubt: undefined }), /手順/);
});

const stay = { id: "stay", fn: () => [0] };
const change = { id: "change", fn: ([x]) => [x] };
const numberTask = {
  given: [{ x: [0], y: [0] }], pool: [[0], [1]], candidates: [stay], doubt: () => [change],
};

test("reopen a verdict without changing the evidence, input candidates or old trace", () => {
  const task = { ...numberTask, answer: () => assert.fail("no measurement before レ"), doubt: context => {
    assert.deepEqual(Object.keys(context).sort(), ["current", "observations"]);
    context.observations[0].y[0] = 99;
    return [change];
  } };
  const run = runYamato("イレバ ウタガウ", task);
  assert.equal(run.trace[2].decided, true);
  assert.deepEqual(run.trace[2].remaining, ["stay"]);
  assert.equal(run.decided, null);
  assert.equal(run.result.status, "unresolved");
  assert.equal(run.result.probe, null);
  assert.deepEqual(run.observations, [{ x: [0], y: [0] }]);
  assert.deepEqual(task.candidates, [stay]);
  assert.deepEqual(runYamato("イレバ ウタガウ バ「シ「決」」「シ「未」」", task).output, ["未"]);
  const pending = runYamato("イレ ウタガウ ミ ウタガウ レ", task);
  assert.deepEqual(pending.result.probe.x, [1]);
  assert.equal(pending.paused, true);
  for (const [reply, expected] of [[0, ["stay"]], [1, ["change"]], [2, []]]) {
    const measured = runYamato("イレ ウタガウ ミレ", { ...task, answer: () => [reply] });
    assert.deepEqual(measured.result.remaining, expected);
    assert.deepEqual(measured.trace.find(e => e.probe).probe, pending.result.probe);
  }
});

test("duplicates, counterevidence, restricted inputs and indistinguishable rivals cannot inflate doubt", () => {
  const task = { ...numberTask, tol: 0.25, pool: [[1], [1, 1]],
    doubt: () => [stay, {id:"wrong", fn:()=>[1]}, {id:"same", fn:stay.fn},
      {id:"boundary", fn:([x])=>[x*0.5]}, {id:"two", fn:x=>[x.length-1]}, change, {id:"copy",fn:change.fn}] };
  const run = runYamato("イワレ ウタガウ ミ", task);
  const audit = run.trace[3].doubt;
  assert.deepEqual(audit.added, ["change"]);
  assert.deepEqual(audit.rejected.map(r=>r.reason), ["duplicate", "contradiction", "inseparable",
    "inseparable", "inseparable", "inseparable"]);
  assert.deepEqual(run.result.probe.x, [1]);
  assert.equal(runYamato("イレ ウタガウ", { ...numberTask, pool: [] }).result.status, "unique");
  assert.throws(() => runYamato("イレ ウタガウ", { ...numberTask, doubt:()=>Array(65).fill(stay) }), /64/);
});

test("never revive a falsified hypothesis or consume a second guess while unresolved", () => {
  let calls = 0;
  const run = runYamato("イレ ウタガウ ウタガウ ミレ ウタガウ", {
    ...numberTask, answer: () => [1], doubt: ({ observations }) => {
      calls++;
      if (calls === 1) return [change];
      assert.deepEqual(observations.at(-1), {x:[1],y:[1]});
      return [{id:"alias",fn:stay.fn}];
    },
  });
  assert.equal(calls, 2);
  assert.equal(run.trace[3].doubt.reason, "unresolved");
  assert.equal(run.trace.at(-1).doubt.rejected[0].reason, "contradiction");
  assert.deepEqual(run.result.remaining, ["change"]);
  const contradiction = runYamato("イレ ウタガウ", {
    ...numberTask, given: [{x:[0],y:[1]}], doubt:()=>assert.fail("no winner to reopen"),
  });
  assert.equal(contradiction.result.status, "contradiction");
});

test("derive common kana from the examples, not a hard-coded ミ", () => {
  const task = fudaTrial();
  const observations = ["アメ", "アキ"].map(s => ({x:Array.from(s,c=>c.codePointAt(0)),y:[1]}));
  const alternatives = task.doubt({ current:task.candidates[0].id, observations });
  assert.deepEqual(alternatives.map(c=>c.id), ["「ア」を含む"]);
  const control = runYamato("イレテ ミレバ", task);
  assert.equal(control.result.probe, null);
  assert.equal(control.observations.length, 4);
  assert.equal(control.result.status, "unique");
});

test("two questions precede the two readings, then check all recorded repeats", () => {
  for (const [n, sign] of [[0, "カミ"], [1, "アメ"]]) {
    const run = runYamato(fudaSource, fudaTrial(n));
    assert.equal(run.observations.length, 4+n);
    assert.equal(fudaSign(run.result.probe.x), sign);
    assert.deepEqual(run.result.probe.predictions.map(p=>fudaWord(p.y)), ["橋","未知"]);
  }
  const replay = runYamato(fudaSource, fudaTrial(2));
  assert.deepEqual(replay.result.remaining, ["札なしとハシ以外"]);
  assert.deepEqual(replay.observations.slice(4).map(r=>fudaWord(r.y)), ["未知", "未知"]);
  const audit = auditFuda();
  assert.equal(audit.records.length, 55);
  assert.deepEqual(audit.conflicts.map(r=>[r.sign,r.round]), [2,3,4,5].map(i=>["ツゲル",i]));
  const cli = fileURLToPath(new URL("../concepts/genesis/cognition/cli.mjs", import.meta.url));
  const result = JSON.parse(execFileSync(process.execPath,[cli,"utagau","--json"],{encoding:"utf8"}));
  assert.deepEqual(result.audit, audit);
});
