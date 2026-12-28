import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { askGap, evaluationWords, plants, prepareHibiki } from "../concepts/genesis/cognition/hibiki.mjs";
import { lessons, patch, readPlant, step, swapCells } from "../concepts/genesis/cognition/hibiki_net.mjs";
import { gradient, trainPlant } from "../concepts/genesis/cognition/hibiki_train.mjs";
import { compactBook, followTable, gapAnswer, learnBook, say, words } from "../concepts/genesis/cognition/hibiki_rules.mjs";
import { certifyBook, certifyPatch, verifyBoxes } from "../concepts/genesis/cognition/hibiki_bounds.mjs";
import { patchWitness, studyHibiki } from "../concepts/genesis/cognition/hibiki_study.mjs";

const seeds = plants(), plan = prepareHibiki();
const short = Array.from(words(1, 8));
const cli = "concepts/genesis/cognition/cli.mjs";
const mistakes = c => c.falseOpen + c.falseClose;

test("12問からの学習を再演し、全11係数の微分を中心差分で検算する", () => {
  const w = [0.5, 0.1, -0.7, -0.2, 0.6, 0.2, 0.7, -0.4, 0.3, -0.8, 0.1];
  const loss = params => lessons.reduce((sum, [word,y]) => {
    const [a, b] = [...word].reduce((h,x) => step(params, h, Number(x)), [0,0]);
    const z = params[10] + a * params[8] + b * params[9];
    return sum + Math.log1p(Math.exp(y ? -z : z));
  }, 0);
  gradient(w).g.forEach((v, i) => {
    const left = [...w], right = [...w];
    const d = 1e-5;
    left[i] -= d;
    right[i] += d;
    assert.ok(Math.abs(v - (loss(right) - loss(left)) / (2*d)) < 1e-8);
  });
  assert.ok(!lessons.some(([x]) => x === "1001"));
  for (const { seed, w: frozen } of seeds) {
    const trained = trainPlant(seed);
    // Math.tanh implementations can differ in their last bits. Check behaviour.
    for (const x of [...lessons.map(([x]) => x), "1001"]) {
      assert.equal(readPlant(trained.w, x), readPlant(frozen, x));
    }
  }
});

test("ミ chooses one unlabelled probe from the threshold family before seeing a reply", () => {
  for (const y of [0, 1]) {
    const seen = [];
    const r = askGap(lessons, x => { seen.push(x); return y; });
    assert.deepEqual(r.before, ["1","2"]);
    assert.deepEqual(seen, ["1001"]);
    assert.equal(r.limit, y + 1);
  }
  const contradiction = askGap([...lessons, ["01",1]], () => assert.fail("no probe expected"));
  assert.deepEqual(contradiction.after, []);
  assert.equal(contradiction.limit, null);
  assert.equal(gapAnswer(11, "1"), 0);
  assert.equal(gapAnswer(11, "110"), 0);
  for (const r of plan.rows.filter(r => r.fit)) assert.ok(r.firstGapMiss);
});

test("全510列で入出力から再生。観測順に依存せず、反例を消さない", () => {
  for (const { seed, w } of seeds) {
    const sample = short.map(x => [x, readPlant(w,x)]);
    const learned = learnBook(sample.toReversed(),8);
    const { book } = learned;
    assert.deepEqual(book, plan.rows[seed-1001].book);
    for (const [x, y] of sample) assert.equal(say(book,x), y);
    for (const { row, other, tail } of learned.distinctions) {
      assert.notEqual(readPlant(w,book[row].after+tail),readPlant(w,book[other].after+tail));
    }
    assert.equal(learned.distinctions.length, (book.length - 1) * (book.length - 2) / 2);
  }
  assert.throws(() => learnBook([["0",0]],1));
  assert.throws(() => learnBook([["0",0],["0",1]],1));
  assert.throws(() => learnBook([["0",0],["1",null]],1));
  assert.throws(() => readPlant(seeds[0].w, "12"));
});

test("合流と最終拍の扱いを小さい真理表の全列挙で照合", () => {
  const xs = Array.from(words(1,3));
  for (let bits = 0; bits < 2 ** xs.length; bits++) {
    const sample = xs.map((x,i) => [x, bits >> i & 1]);
    const { book } = learnBook(sample,3);
    for (const [x,y] of sample) assert.equal(say(book,x),y);
  }
});

test("行を圧縮しても全遷移が対応し、残った各二行には区別できる続きがある", () => {
  for (const { book } of plan.rows) {
    const { rows, witnesses } = compactBook(book);
    const table = JSON.parse(JSON.stringify(rows.map(s => s.edges)));
    const index = book.map((_,i) => rows.findIndex(r => r.sources.includes(i)));
    assert.equal(index[0], 0);
    for (const [i,r] of book.entries()) for (const x of [0,1]) {
      const next = r.next[x];
      assert.deepEqual(table[index[i]][x], { y: book[next].y, to: index[next] });
    }
    assert.equal(witnesses.length, rows.length*(rows.length-1)/2);
    for (const { i, j, word } of witnesses) {
      assert.notEqual(followTable(table,word,i).at(-1).y, followTable(table,word,j).at(-1).y);
    }
  }
  const compact = compactBook(plan.rows[0].book);
  assert.equal(compact.rows.length, 3);
  assert.deepEqual(compact, compactBook(plan.rows[8].book));
});

test("A/Bの入れ替え、全置換、片側置換の対照", () => {
  for (const { w } of seeds) {
    assert.deepEqual(swapCells(swapCells(w)),w);
    for (const x of ["111","1001","0101001","1111000001"]) {
      for (let cut=1; cut<=x.length; cut++) {
        assert.equal(patch(w,x,cut,3).closed, readPlant(w,"0".repeat(cut)+x.slice(cut)));
        for (const mask of [0,1,2,3]) {
          const a = patch(w,x,cut,mask), b = patch(swapCells(w),x,cut,[0,2,1,3][mask]);
          assert.deepEqual(a.points, b.points.map(([l,r]) => [r,l]));
          assert.equal(a.closed,b.closed);
        }
      }
    }
  }
  assert.throws(() => patch(seeds[0].w,"101",0,1));
  assert.throws(() => patch(seeds[0].w,"101",1,4));
  assert.equal(patchWitness(seeds[0].w,swapCells(seeds[0].w),4), null);
});

test("保存した区間だけで帰納条件を再検証。遷移、答え、初期状態、境界を壊したものは拒否", () => {
  const { book } = plan.rows[0], { w } = seeds[0];
  const cert = JSON.parse(JSON.stringify(certifyBook(w,book)));
  assert.ok(verifyBoxes(w,book,cert));
  assert.equal(certifyBook(w,book,0), null); // inconclusive at this precision of the partition
  for (const mutate of [
    (b,c) => c.cells.pop(),
    (b,c) => c.cells.push(c.cells[0]),
    (b,c) => { c.cells[0].box = [1,2,1,2]; },
    (b,c) => { c.cells[1].box = [0,0,0,0]; },
    (b,c) => { c.cells[1].box[0] = -Infinity; },
    b => { b[1].y = 1; },
    b => { b[0].next[1] = 1; },
    b => { b[1].next[0] = 0; },
  ]) {
    const b = structuredClone(book), c = structuredClone(cert);
    mutate(b,c);
    assert.equal(verifyBoxes(w,b,c),false);
  }
  assert.equal(certifyBook(seeds[1].w, plan.rows[1].book),null);
  assert.throws(() => certifyBook(w.map(() => NaN), book));
  assert.throws(() => certifyBook(w.map(() => 2**-98), book));
});

test("同じ3行で動く二株。二拍後の片方だけの置換では違う", () => {
  const w = seeds[0].w, v = seeds[8].w;
  for (const params of [w,v]) assert.ok(certifyBook(params,plan.rows[0].book));
  assert.deepEqual(certifyPatch(w, "11", "1"), [1,0,1,0]);
  assert.deepEqual(certifyPatch(v, "11", "1"), [1,1,1,0]);
  assert.equal(patchWitness(w,v,2),null);
  assert.deepEqual(patchWitness(w,v),{ x:"111",cut:2,outcomes:[[1,0,1,0],[1,1,1,0]] });
});

test("固定した評価範囲、全失敗数、最初の反例と同一視できない一組", () => {
  const xs = evaluationWords();
  assert.equal(xs.length,130550);
  assert.equal(new Set(xs).size,xs.length);
  assert.ok(!xs.some(x => x.length<9 || x.length>16 || (x.length<=13 && /^[01]0*1$/.test(x))));
  const { summary, rows, pairs, certificates } = studyHibiki();
  assert.equal(summary.fit.size,29);
  assert.equal(summary.other.size,3);
  assert.deepEqual(summary.fit.two,[16,3,7,0]);
  assert.equal(summary.distinct,26);
  const m = summary.fit.methods;
  assert.deepEqual(m.book, { n:3785950, falseOpen:27736, falseClose:21688,
    exact:[1001,1004,1009,1021], skipped:0 });
  assert.deepEqual([mistakes(m.suffix),mistakes(m.gap),mistakes(m.open)],[562004,811466,1531038]);
  assert.deepEqual(Object.keys(certificates).map(Number),[1001,1003,1004,1009,1021,1023]);
  for (const r of rows) {
    const t = r.audit.totals.book;
    const byLength = Object.values(r.audit.byLength);
    for (const key of ["n","falseOpen","falseClose"]) {
      assert.equal(byLength.reduce((s,b) => s+b.book[key],0),t[key]);
    }
    const w = seeds[r.seed-1001].w;
    if (t.first) {
      const {x,actual,predicted}=t.first;
      assert.equal(actual, readPlant(w,x));
      assert.equal(predicted, say(r.book,x));
      assert.notEqual(predicted,actual);
    }
    assert.equal(r.swap.changed,0);
    if (certificates[r.seed]) assert.ok(verifyBoxes(w,r.book,certificates[r.seed]));
  }
  assert.deepEqual(pairs.map(p=>p.provedSame),[true,true,false]);
  assert.deepEqual(pairs[2].firstSplit,{ x:"001011001",y:[1,0] });
});

test("CLI writes a portable, weight-free table and refuses to overwrite a lab", () => {
  const run = args => execFileSync(process.execPath,[cli,"hibiki",...args],{encoding:"utf8",stdio:"pipe"});
  const table = JSON.parse(run(["--table","1001"]));
  assert.deepEqual(table,compactBook(plan.rows[0].book).rows.map(r=>r.edges));
  assert.equal(followTable(table,"111").at(-1).y,1);
  assert.throws(()=>run(["--table","1033"]),/1001/);
  assert.throws(()=>run(["--html","x.js"]),/html/);
  const dir = mkdtempSync(join(tmpdir(),"hibiki-"));
  try {
    const path = join(dir,"lab.html");
    run(["--html",path]);
    const page = readFileSync(path,"utf8");
    assert.ok(page.includes("ヒビキの温室") && page.includes("function patch("));
    assert.doesNotMatch(page,/__HIBIKI_DATA__|HIBIKI_ENGINE|<script[^>]+src=/);
    assert.throws(()=>run(["--html",path]),/EEXIST/);
    assert.equal(readFileSync(path,"utf8"),page);
  } finally {
    rmSync(dir,{recursive:true});
  }
});

test("4拍で入力の影響が消える。二か所を変え、見本を守り固定をほどく", async () => {
  const { fixedFutures } = await import("../concepts/genesis/cognition/hibiki_rules.mjs");
  const { measureEdit, tryExits } = await import("../concepts/genesis/cognition/hibiki_edit.mjs");
  const table = compactBook(plan.rows[3].book).rows.map(row => row.edges);
  const snapshot = structuredClone(table);
  assert.deepEqual(fixedFutures(table), {
    locks:[{row:3,after:"00",y:0},{row:6,after:"11",y:1}], latest:4,
  });
  for(const x of words(4,4)) {
    const last = followTable(table,x).at(-1).to;
    assert.ok(last===3 || last===6);
    assert.equal(followTable(table,x+"0").at(-1).y,followTable(table,x+"1").at(-1).y);
  }
  assert.notEqual(followTable(table,"10000").at(-1).y,followTable(table,"10010").at(-1).y);
  assert.deepEqual(fixedFutures(compactBook(plan.rows[0].book).rows.map(row => row.edges)),
    {locks:[],latest:null});
  const { tried, kept, best } = tryExits(table);
  assert.deepEqual([tried,kept,best.length],[196,140,4]);
  for (const { edits, changed, example } of best) {
    const copy = structuredClone(table);
    for (const { row,x,to } of edits) copy[row][x].to = to;
    assert.equal(changed,111);
    assert.deepEqual(measureEdit(table,copy),
      { missed:[], changed:111, first:example, locks:[], latest:null });
  }
  assert.deepEqual(table,snapshot);
});

test("複数行を巡回しても開閉が変わらなければ固定。到達しない行を除く", async () => {
  const { fixedFutures } = await import("../concepts/genesis/cognition/hibiki_rules.mjs");
  const rows = [1,0,2].map((to,i) => [0,1].map(() => ({ to, y:Number(i===2) })));
  assert.deepEqual(fixedFutures(rows),
    { locks:[{row:0,after:"",y:0}, {row:1,after:"0",y:0}], latest:0 });
});

test("同じ拍数で違いを出す。自動的に交互に鳴るだけの時計は除く", async () => {
  const { fixedFutures, inputChoices } = await import("../concepts/genesis/cognition/hibiki_rules.mjs");
  const { tryExits } = await import("../concepts/genesis/cognition/hibiki_edit.mjs");
  const clock = [0,1].map(i => [0,1].map(() => ({ y:i, to:1-i })));
  assert.deepEqual(fixedFutures(clock), {locks:[],latest:null});
  assert.equal(inputChoices(clock).longest, null);
  const original = compactBook(plan.rows[3].book).rows.map(r=>r.edges);
  const { best, responseBy } = tryExits(original);
  assert.deepEqual(responseBy, { 2:56, 3:84 });
  const t = structuredClone(original);
  for (const { row,x,to } of best[0].edits) t[row][x].to = to;
  const { rows,longest } = inputChoices(t);
  assert.equal(longest,3);
  assert.deepEqual(rows.find(r=>r.row===3), {row:3,after:"00",choice:{open:"000",shut:"011"}});
  for (const { row,after,choice } of rows) {
    assert.equal(choice.open.length, choice.shut.length);
    assert.equal(followTable(t, after+choice.open).at(-1).y, 0);
    assert.equal(followTable(t, after+choice.shut).at(-1).y, 1);
    for (let n=1;n<choice.open.length;n++) {
      assert.equal(new Set([...words(n,n)].map(x=>followTable(t,x,row).at(-1).y)).size,1);
    }
  }
});

test("十万拍後にも最初の違いが読める。一拍休むと割れ、二拍休むと行が合流", async () => {
  const { echoTrial } = await import("../concepts/genesis/cognition/hibiki_rules.mjs");
  const table = compactBook(plan.rows[0].book).rows.map(s => s.edges);
  for (const row of table) assert.equal(table[row[0].to][0].to,0);
  for (const i of [1,2]) assert.deepEqual(table[i][1], {y:1,to:3-i});
  for (const taps of [2,3,100000,100001]) for (const rests of [1,2]) {
    for (const t of echoTrial(table,taps,rests)) {
      const word = t.first + "1".repeat(taps) + "0".repeat(rests);
      assert.equal(t.during,1);
      assert.deepEqual(t.waiting,Array(rests).fill(0));
      assert.equal(t.last, rests===1 ? (t.first ^ (taps%2)) : 0);
      if(rests===2) assert.equal(t.beforeLast,0);
      for(const {w} of [seeds[0],seeds[8]]) {
        assert.equal(readPlant(w,word.slice(0,-rests)), t.during);
        assert.equal(readPlant(w,word), 0);
        assert.equal(readPlant(w,word+"1"),t.last);
      }
    }
  }
  assert.throws(()=>echoTrial(table,Infinity,1));
  assert.throws(()=>echoTrial(table,2,0));
});
