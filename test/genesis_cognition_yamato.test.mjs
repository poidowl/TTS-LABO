import test from "node:test";
import assert from "node:assert/strict";
import { compileYamato, runYamato } from "../concepts/genesis/cognition/yamato.mjs";
import { EpistemicOperator, EpistemicState } from "../concepts/genesis/cognition/epistemic_algebra.mjs";

function numberTask(answer) {
  return {
    candidates: [
      { id: "identity", fn: ([x]) => [x] },
      { id: "magnitude", fn: ([x]) => [Math.abs(x)] },
      { id: "square", fn: ([x]) => [x * x] },
    ],
    given: [{ x: [1], y: [1] }],
    pool: [[0], [2], [-2]],
    answer,
  };
}

test("イワレテ ミレバ chooses the same question before hearing three different answers", () => {
  for (const [measured, winner] of [[-2, "identity"], [2, "magnitude"], [4, "square"]]) {
    const calls = [];
    const task = numberTask(x => {
      calls.push([...x]);
      return [measured];
    });
    const { state, result, observations } = runYamato("イワレテ ミレバ", task);
    assert.deepEqual(calls, [[-2]]);
    assert.deepEqual(state.trace, ["I", "P"]);
    assert.equal(result.status, "unique");
    assert.deepEqual(result.remaining, [winner]);
    assert.deepEqual(observations.map(({ x, y }) => [x, y]), [[[1], [1]], [[-2], [measured]]]);
  }
});

test("ミ selects a question without calling the oracle, and レ cannot invent a missing answer", () => {
  const forbidden = () => assert.fail("Unexpected request for a measurement");
  const pending = runYamato("いわれて、\nみ。", numberTask(forbidden));
  const unanswered = runYamato("イワレテ ミレバ", numberTask(null));
  for (const run of [pending, unanswered]) {
    assert.equal(run.result.status, "ask");
    assert.deepEqual(run.result.probe.x, [-2]);
    assert.equal(run.observations.length, 1);
  }
  const tied = runYamato("イワレテミレバ", { ...numberTask(forbidden), pool: [[0], [1]] });
  assert.equal(tied.result.status, "unresolved");
  assert.equal(tied.result.remaining.length, 3);
  assert.equal(tied.result.probe, null);
});

test("ワ excludes a stronger question that would change two factors at once", () => {
  const task = {
    candidates: [
      { id: "first", fn: ([a]) => [a] },
      { id: "second", fn: ([, b]) => [b] },
      { id: "twice", fn: ([, b]) => [2 * b] },
    ],
    given: [{ x: [0, 0], y: [0] }],
    pool: [[1, 2], [1, 0]],
    answer: null,
  };
  assert.deepEqual(runYamato("イレテミ", task).result.probe.x, [1, 2]);
  assert.deepEqual(runYamato("イワレテミ", task).result.probe.x, [1, 0]);
});

test("バ runs only the selected branch for a unique, contradictory or pending observation", () => {
  const source = "イワレテミレバ「ソ」「ヘ」";
  for (const [answer, status, last] of [
    [() => [4], "unique", "F"],
    [() => [9], "contradiction", "S"],
    [null, "ask", "S"],
  ]) {
    const { state, result } = runYamato(source, numberTask(answer));
    assert.equal(result.status, status);
    assert.deepEqual(state.trace, ["I", "P", last]);
  }
});

test("ナ and ヨ reuse a phrase, while ユ reverses the order of whole phrases", () => {
  const expected = ids => EpistemicOperator.fromSequence(ids).apply(EpistemicState.neutral());
  const guarded = runYamato("ソト").state;
  const reversed = runYamato("ユ「ソ」「ト」").state;
  assert.deepEqual(guarded, expected("FR"));
  assert.deepEqual(reversed, expected("RF"));
  assert.ok(guarded.epistemicDebt < reversed.epistemicDebt);
  const named = runYamato("ナ「ホシ」「ソト」 ユ「ヘ」「ヨ「ホシ」」 ヨ「ホシ」");
  assert.deepEqual(named.state, expected("FRSFR"));
  assert.throws(() => runYamato("ヨ「ホシ」"));
});

test("A malformed program cannot silently execute a valid prefix", () => {
  for (const source of ["ソZト", "ソ」", "ナ「ホシ」「ソト", "ユ「ソ」", "バ「ヘ」「ト"]) {
    assert.throws(() => compileYamato(source), source);
  }
  let calls = 0;
  assert.throws(() => runYamato("イワレテミレ。?", numberTask(() => { calls++; return [4]; })));
  assert.equal(calls, 0);
});

import { voiceOrView } from "../concepts/genesis/cognition/yamato_cases.mjs";
import { NOEME_IDS } from "../concepts/genesis/cognition/noemes.mjs";
import { YAMATO } from "../concepts/genesis/cognition/yamato.mjs";

test("An original one-kana call can be coined and reused, without rewriting built-ins", () => {
  const shorthand = "ナ「ホ」「ミレバ」イワレテ ホ ホ";
  const standard = "イワレテミレバミレバ";
  const candidates = voiceOrView().candidates;
  for (const [bits, index] of [["10", 0], ["01", 1], ["00", 2], ["11", 3]]) {
    const result = runYamato(shorthand, voiceOrView([...bits].map(Number)));
    const direct = runYamato(standard, voiceOrView([...bits].map(Number)));
    assert.deepEqual(result.result, direct.result);
    assert.deepEqual(result.state, direct.state);
    assert.deepEqual(result.result.remaining, [candidates[index].id]);
    assert.equal(result.observations.length, 4);
  }
  assert.throws(() => runYamato("ホ"));
  assert.throws(() => runYamato("ナ「ワ」「ソ」ワ"));
  assert.throws(() => runYamato("ナ「ホ」「ホ」ホ"), /循環/);
  assert.throws(() => runYamato("ナ「ハナ」「ヨ「ハナ」」ヨ「ハナ」"), /循環/);
});

test("No future replies or guesses are consumed, and the second observation is optional", () => {
  const source = "イワレテ ミレバ ミレバ「シ「SO!!」」「シ「保留」」";
  const start = runYamato(source, voiceOrView());
  assert.equal(start.paused, true);
  assert.deepEqual(start.result.probe.x, [1, 0]);
  assert.deepEqual(start.output, []);
  const first = runYamato(source, voiceOrView([0]));
  assert.deepEqual(first.result.probe.x, [0, 1]);
  assert.equal(first.result.remaining.length, 2);
  const both = runYamato(source, voiceOrView([0, 1]));
  assert.deepEqual(both.output, ["SO!!"]);
  assert.equal(both.result.remaining.length, 1);
  assert.throws(() => runYamato("ソ".repeat(1025)), /1024/);
});

test("Every Carbon noeme has one distinct primitive kana. The old algebra remains authoritative", () => {
  const all = Object.entries(YAMATO).filter(([, v]) => v.id);
  assert.deepEqual(all.map(([, v]) => v.id).sort(), [...NOEME_IDS].sort());
  const a = runYamato(all.map(([k]) => k).join(""));
  assert.deepEqual(a.state, EpistemicOperator.fromSequence(all.map(([, v]) => v.id)).apply(EpistemicState.neutral()));
});
