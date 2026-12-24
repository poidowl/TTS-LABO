import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, learnTempo, replay, session } from "../concepts/genesis/kokoro/exchange.mjs";
import { adaptation, fork, histories } from "../concepts/genesis/kokoro/trials.mjs";
import { sweep } from "../concepts/genesis/kokoro/order.mjs";

const wait = ms => ({ type: "wait", ms });
const attempt = { type: "try" };
const short = { text: "あ" }; // Keep physical recovery shorter than the response timer.

test("bound the observation before smoothing, retaining fractional milliseconds", () => {
  assert.equal(learnTempo(800, 0, 1), 150);
  assert.equal(learnTempo(800, 9000, 1), 4000);
  assert.equal(learnTempo(150, 0), 150);
  assert.equal(learnTempo(4000, 4000), 4000);
  assert.equal(learnTempo(800, 150, 0), 800);
  for (const [ms, bounded] of [[0, 150], [300, 300], [9000, 4000]]) {
    assert.ok(Math.abs(learnTempo(800, ms) - Math.sqrt(800 * bounded)) < 1e-9);
  }
  for (const args of [[149, 800], [4001, 800], [800, -1], [800, NaN], [800, Infinity],
    [800, 0, -0.01], [800, 300, 1.01], [800, 300, NaN]]) {
    assert.throws(() => learnTempo(...args), RangeError);
  }
});

test("only reply order varies, with disagreement windows inclusive at both ends", () => {
  const { controls, rates } = sweep();
  assert.deepEqual(controls, { initialMs: 800, silenceMs: 800, meanMs: 1080, lastMs: 800 });
  assert.deepEqual(rates.map(r => [r.rate, r.retryCount, r.windowMs]), [
    [0, 6, null], [0.25, 3, [687, 901]], [0.5, 3, [604, 1028]],
    [0.75, 3, [645, 977]], [1, 6, null],
  ]);
  for (const { orders, retryCount } of rates) {
    assert.equal(orders.length, 6);
    assert.equal(new Set(orders.map(o => o.ackMs.join(","))).size, 6);
    for (const { ackMs, canRetry, retryAtMs } of orders) {
      assert.deepEqual(ackMs.slice(0, -1).sort((a, b) => a - b), [300, 300, 2000, 2000]);
      assert.equal(ackMs.at(-1), controls.lastMs);
      assert.equal(ackMs.reduce((n, ms) => n + ms, 0) / ackMs.length, controls.meanMs);
      assert.equal(canRetry, controls.silenceMs >= retryAtMs);
    }
    assert.equal(orders.filter(o => o.canRetry).length, retryCount);
  }
});

test("all six histories give the same first FS01 and the predicted actual retry decisions", () => {
  let firstBytes;
  for (const { rate, orders } of sweep().rates) {
    if (![0, 0.5, 1].includes(rate)) continue;
    for (const { ackMs: history, retryAtMs, canRetry } of orders) {
      const first = replay([{ type: "begin", ...short, scene: "daily" }, attempt], session({ history, rate }));
      const { take, next, action } = first.log.at(-1);
      assert.equal(action, "say");
      assert.ok(take.fs01.length > 16);
      firstBytes ??= take.fs01;
      assert.deepEqual(take.fs01, firstBytes);
      assert.equal(next.ms, retryAtMs);
      const at = ms => replay([wait(ms), attempt], first.state).log.at(-1).action;
      assert.equal(at(retryAtMs - 1), "wait");
      assert.equal(at(retryAtMs), "say");
      if (retryAtMs !== 800) assert.equal(at(800), canRetry ? "say" : "wait");
    }
  }
});

test("a reply exactly at the deadline wins over a poll, interruption and retries are censored", () => {
  const { first, quiet, ack, busy } = fork({ ...short, history: histories[0], rate: 1, ms: 800 });
  assert.deepEqual([quiet.action, ack.action, busy.action], ["say", "settled", "yield"]);
  assert.equal(ack.state.observations, first.state.observations + 1);
  for (const x of [quiet.state, advance(busy.state, { type: "free" }).state]) {
    const result = replay([wait(100), { type: "ack", turn: x.mind.turn }], x).log.at(-1);
    assert.equal(result.observation, null);
    assert.equal(result.state.observations, first.state.observations);
    assert.equal(result.state.responseMs, first.state.responseMs);
  }
});

test("backoff escapes a 300 to 1400 ms lockout, then releases the floor on faster clean replies", () => {
  const slow = Array(6).fill(1400);
  const fixed = adaptation({ ...short, replies: slow, backoff: false });
  for (const row of fixed) {
    assert.equal(row.retried, true);
    assert.equal(row.observation, null);
    assert.equal(row.learned, fixed[0].predicted);
    assert.equal(row.nextLimit, fixed[0].limit);
  }
  const rows = adaptation({ ...short, replies: [...slow, 300, 300] });
  assert.deepEqual(rows.map(r => r.observation), [null, null, null, 1400, 1400, 1400, 300, 300]);
  for (const row of rows.slice(0, 3)) {
    assert.equal(row.retried, true);
    assert.equal(row.learned, fixed[0].predicted);
    assert.equal(row.nextLimit, row.limit * 2);
  }
  // A queued reply arrives during the retry. Its delayed delivery cannot teach a longer latency.
  assert.ok(rows[2].replyMs > rows[2].availableMs);
  for (const row of rows.slice(3)) {
    assert.equal(row.retried, false);
    assert.ok(Math.abs(row.learned - Math.sqrt(row.predicted * row.availableMs)) < 1e-9);
    assert.equal(row.nextLimit, row.availableMs === 1400 ? 1400 : row.learned);
  }
  assert.equal(rows[4].threshold, 1400);
  assert.ok(rows.at(-1).threshold < 1400);
});

test("a partner beyond the 4 s limit can still defeat the retry policy", () => {
  const rows = adaptation({ ...short, replies:Array(8).fill(4100) });
  assert.equal(rows.at(-1).threshold,4000);
  assert.ok(rows.every(r=>r.observation===null && r.retried));
});
