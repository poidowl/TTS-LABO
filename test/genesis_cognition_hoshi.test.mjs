import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { nareri } from "../concepts/genesis/cognition/nareri.mjs";
import { runHoshi, ask, hear, learnQuestions, generateQuestions } from "../concepts/genesis/cognition/hoshi.mjs";
import { blindPairs } from "../concepts/genesis/cognition/hoshi_pairs.mjs";

const cli = fileURLToPath(new URL("../concepts/genesis/cognition/cli.mjs", import.meta.url));
const command = (...args) => execFileSync(process.execPath, [cli, ...args], { encoding: "utf8" });

test("壱号 gives the same seven kana without inspecting the question", () => {
  assert.equal(nareri({ toString() { throw Error("no inspection"); } }), "ナルヨウニナル");
  for (const args of [[], ["モノナス　モノナシ　ナレリ"], ["--json", "三拍目は？"]]) {
    assert.equal(command("nareri", ...args), "ナルヨウニナル\n");
  }
});

test("the two predictions precede one measurement, which cannot rewrite the prediction", () => {
  const seed = [0], pool = generateQuestions(seed, []);
  let sealed = false, measured = 0;
  const a = x => { assert.ok(!sealed); return x; };
  const b = x => { assert.ok(!sealed); return x.map(() => 0); };
  const q = ask({a,b,seed},pool);
  assert.deepEqual(q.x, [1]);
  sealed = true;
  assert.deepEqual(hear(q, x => {
    measured++;
    q.predictions[0].y[0] = 9;
    x[0] = 0;
    return [1];
  }).remaining, ["A"]);
  assert.equal(measured, 1);
  assert.equal(hear(q, () => [2]).status, "contradiction");
  assert.equal(hear(null, () => assert.fail("no probe")).status, "unresolved");
  assert.throws(() => ask({a:()=>[0], b:()=>[1], seed}, pool), /seed/);
});

test("rebuild a finite domain independently and verify per-pair odds and abstentions", () => {
  const report = runHoshi(blindPairs);
  assert.deepEqual(JSON.parse(command("hoshi", "--json")), report);
  const xs = [];
  function branch(x) {
    if (x.length) xs.push(x);
    if (x.length < 5) for (const v of [0,1]) branch([...x,v]);
  }
  branch([]);
  const choose6 = n => [0,1,2,3,4,5].reduce((c,i) => c * (n-i),1) / 720;
  for (const [i,t] of report.trials.entries()) {
    const {seed, a, b, same} = blindPairs[i];
    assert.deepEqual(a(seed),b(seed));
    const count = xs.filter(x=>JSON.stringify(a(x)) !== JSON.stringify(b(x))).length;
    assert.equal(count === 0, same);
    assert.equal(count, t.splits);
    assert.ok(Math.abs(1 - choose6(61-count)/choose6(61) - t.randomSuccess) < 1e-12);
    assert.equal(t.restored, t.learned.solved);
    for (const run of [t.fixed,t.learned,...t.without]) {
      assert.equal(run.pool.length, 6);
      assert.equal(new Set([seed,...run.pool.map(p=>p.x)].map(x=>x.join(""))).size,7);
      assert.ok(run.pool.every(({x})=>xs.some(v=>v.join("") === x.join(""))));
      assert.equal(run.solved,run.pool.some(({x})=>JSON.stringify(a(x)) !== JSON.stringify(b(x))));
    }
  }
  assert.equal(report.summary.pairs,5);
  assert.equal(report.summary.separable,4);
  assert.equal(report.summary.correctAbstentions,1);
  assert.equal(report.summary.abstained,2);
});

test("the repeat-and-flip rule earns one transfer, misses one and falls below uniform expectation", () => {
  const {demo, trials, summary} = runHoshi(blindPairs);
  assert.deepEqual(demo.learned.probe.x,[0,1,1,0]);
  assert.deepEqual(trials.filter(t=>t.learned.solved && !t.fixed.solved).map(t=>t.id),["log"]);
  const log = trials.find(t=>t.id==="log");
  assert.deepEqual(log.learned.probe.x,[0,1,1,0,0]);
  assert.deepEqual(log.without.map(t=>t.solved),[false,true]);
  assert.deepEqual(trials.filter(t=>t.splits && !t.learned.solved).map(t=>t.id),["alert"]);
  assert.equal(summary.lost,0);
  assert.ok(summary.randomExpected > summary.learned);
  assert.deepEqual(learnQuestions(), [["echoFirst","echoFirst","flipFirst"],["shorten"]]);
  assert.throws(()=>generateQuestions([2],[]), /binary/);
});
