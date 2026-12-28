import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { planTameshi, runTameshi, tameshiTasks } from "../concepts/genesis/cognition/tameshi.mjs";
import { reviewTameshi, completeChecks } from "../concepts/genesis/cognition/tameshi_review.mjs";

const sign = "タラン アマル ムスブ";
const totals = r => [r.gained, r.lost, r.kept, r.missed, r.extra];

test("初回を固定し、検査を外す追試と答えを更新した追試を分ける", async () => {
  const { original, excluded, reviewed, differences } = await reviewTameshi();
  assert.deepEqual(original, await runTameshi());
  assert.equal(original.carry, sign);
  assert.deepEqual([original.tasks, original.starts, original.checks, original.holdouts], [12,29,23,57]);
  assert.deepEqual(differences.map(d => d.id), ["heat_alarm", "price_import", "bike_rental"]);
  assert.deepEqual(totals(original.myth), [2,3,9,15,33]);
  assert.deepEqual(totals(original.exhaustive), [4,3,9,13,86]);
  assert.deepEqual(totals(excluded.myth), [2,0,12,15,19]);
  assert.deepEqual(totals(excluded.exhaustive), [4,0,12,13,72]);
  assert.deepEqual(totals(reviewed.myth), [3,0,12,14,27]);
  assert.deepEqual(totals(reviewed.exhaustive), [7,0,12,10,86]);
  for (const run of [original, excluded, reviewed]) {
    assert.deepEqual(run.flags, []);
    assert.deepEqual(run.rows.map(t => t.final), original.rows.map(t => t.final));
    assert.equal(run.removedChanges, 0);
    assert.ok(Math.abs(run.myth.meanBefore - 31/72) < 1e-12);
    for (const row of run.rows) for (const t of row.trials) {
      assert.equal(t.removed.length, 5);
      assert.ok(t.removed.every(c => c.extra === 0 && c.selected === t.first));
    }
  }
});

test("全問題の選択が終わるまで最終試験を開かない。答えだけを反転しても選択は同じ", async () => {
  let opened = false;
  const makeTask = (id, y) => ({
    id, dev: [[0, true]], checks: [{ input: 1, expected: true }],
    candidates: [true, false].map(v => x => {
      if (x < 2) assert.equal(opened, false);
      return x === 0 || v;
    }),
    get holdout() { opened = true; return [[2, y]]; },
  });
  const a = await runTameshi([makeTask("one", true), makeTask("two", false)]);
  assert.equal(opened, true);
  assert.deepEqual(a.rows[0].trials, a.rows[1].trials);
  assert.deepEqual(totals(a.myth), [1,1,1,1,4]);
  assert.deepEqual(totals(a.exhaustive), [1,1,1,1,4]);
});

test("候補を逆順に並べても同じ実装を選ぶ", async () => {
  const a = await runTameshi();
  const b = await runTameshi(tameshiTasks.map(t => ({ ...t, candidates: [...t.candidates].reverse() })));
  for (const [i, row] of a.rows.entries()) {
    const reverse = label => row.trials.at(-1 - row.trials.findIndex(t => t.first === label)).first;
    for (const t of row.trials) {
      const peer = b.rows[i].trials.find(p => p.first === reverse(t.first));
      for (const k of ["myth","exhaustive"]) assert.equal(peer[k].selected, reverse(t[k].selected));
    }
  }
});

test("通った検査の役割。弁当の二種類の誤りは別々の検査でしか拾えない", async () => {
  const { trials, final } = (await runTameshi()).rows.find(t => t.id === "receipt_tax");
  assert.deepEqual(trials[0].matrix.map(p => p.outcomes.map(v => v.ok)),
    [[true,false], [false,true], [true,true]]);
  for (const t of trials.slice(0, 2)) {
    assert.equal(t.myth.link.remaining.length, 2);
    assert.equal(t.myth.selected, t.first);
    assert.equal(t.exhaustive.selected, "C");
    assert.equal(final[t.first].ok, false);
  }
  assert.equal(final.C.ok, true);
});

test("合否表の全列挙。唯一の生存案がない場合も初案を維持する", () => {
  let n = 0;
  // Each candidate has a bit mask of failed checks. Derive the answer by
  // set intersection, independently of the Yamato enumerator.
  for (const count of [2,3,4]) for (let width=1; width <= (count===4 ? 2 : 3); width++) {
    const checks = Array.from({length: width}, (_,i) => ({ input: i, expected: true }));
    for (let bits=0; bits < 2 ** (width * count); bits++) {
      const masks = Array.from({length: count}, (_,j) => (bits >> (width*j)) & ((1 << width)-1));
      const candidates = masks.map(mask => i => i === -1 || !(mask & (1 << i)));
      const { trials } = planTameshi({candidates, dev:[[-1,true]], checks}, sign);
      assert.equal(trials.length, count);
      for (const [j,t] of trials.entries()) {
        const pick = axes => {
          const eligible = masks.flatMap((m,k) => (m & axes) ? [] : ["ABCD"[k]]);
          return eligible.length === 1 ? eligible[0] : "ABCD"[j];
        };
        assert.equal(t.myth.selected, pick(masks[j]));
        assert.equal(t.exhaustive.selected, pick((1 << width)-1));
        assert.equal(t.myth.extra, count * checks.filter(c => !candidates[j](c.input)).length);
        assert.equal(t.exhaustive.extra, (count-1)*width);
        const follow = completeChecks(t.first, trials.filter(p => p !== t).map(p => p.first),
          checks.map(c => candidates[j](c.input)), t.myth, (a,i) => candidates["ABCD".indexOf(a)](i));
        for (const variant of [follow.completed, follow.short]) {
          assert.equal(variant.selected, pick((1 << width)-1));
        }
        n++;
      }
    }
  }
  assert.equal(n, 3008);
});

test("追試の打ち切りで全検査と同じ案を選ぶ。全件通過の初案は調べ直さない", async () => {
  const r = await reviewTameshi();
  for (const [key, a, b] of [["original",46,35],["excluded",28,20],["reviewed",43,31]]) {
    const { completed, short, rows } = r.followups[key];
    assert.deepEqual(completed, { extra:a, disagreements:0 });
    assert.deepEqual(short, { extra:b, disagreements:0 });
    for (const [i,row] of rows.entries()) for (const [j,t] of row.trials.entries()) {
      const ref = r[key].rows[i].trials[j];
      if (ref.myth.link.status === "no-witness") {
        assert.equal(t.completed.extra, 0);
        assert.equal(t.short.extra, 0);
      }
      assert.ok(t.completed.tried.every(p =>
        ref.matrix.find(m => m.action === t.first).outcomes[p.i].ok));
    }
  }
});

test("重複した最終入力と正解案なしは報告し、問題IDの重複は拒否する", async () => {
  const t = { id: "x", candidates:[x => x], dev:[[1,1]], checks:[], holdout:[[1,1]] };
  const r = await runTameshi([t, {...t, id:"y", holdout:[[2,3]]}]);
  assert.deepEqual(r.flags, ["x","y"]);
  await assert.rejects(runTameshi([t,t]), /invalid task list/);
});

test("CLIのオフライン版はJSONと同じ記録を持ち、既存のファイルを上書きしない", () => {
  const dir = mkdtempSync(join(tmpdir(), "tameshi-"));
  const dest = join(dir,"record.html");
  const run = () => execFileSync(process.execPath, ["concepts/genesis/cognition/cli.mjs",
    "tameshi","--html",dest,"--json"], { encoding:"utf8", stdio:"pipe" });
  try {
    const data = JSON.parse(run());
    const page = readFileSync(dest, "utf8");
    assert.deepEqual(JSON.parse(page.match(/const data=(.+);\n/)[1]), data);
    assert.throws(run, /EEXIST/);
    assert.equal(readFileSync(dest, "utf8"), page);
  } finally { rmSync(dir, {recursive:true}); }
});
