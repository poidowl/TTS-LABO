import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createCodingChallenges, GenesisCodingAgent, joinsEvidence, tellShinwa } from "../concepts/genesis/cognition/index.mjs";
import { musubu } from "../concepts/genesis/cognition/shinwa.mjs";

const cli = fileURLToPath(new URL("../concepts/genesis/cognition/cli.mjs", import.meta.url));
const run = (...args) => spawnSync(process.execPath, [cli, "shinwa", ...args], { encoding: "utf8" });
const carry = "タラン アマル ムスブ";
const calibration = () => createCodingChallenges().find(t => t.id === "tenant_calibrator");

// Freeze the observed misstep so these controls work on checkouts with different histories.
function replay(sequence = "FICR") {
  const agent = new GenesisCodingAgent({ maxSteps: sequence.length });
  agent._scoreStep = (_, state) => {
    const chosen = sequence[state.trace.length];
    return { chosen, score: 1, scores: { [chosen]: 1, S: 0, P: 0 },
      firedLaws: [], vetoed: [], reorders: [] };
  };
  return agent;
}

test("only readings cross scenes, and an unknown verse leaves a gap", async () => {
  assert.equal((await tellShinwa()).carry, carry);
  const input = ["川の向こうへ行けない", "余っていた板", "岸と岸を結ぶ"];
  const prompts = await tellShinwa(input, { prompt: true });
  for (const [i, row] of prompts.entries()) {
    assert.equal(row[1].content, input[i]);
    assert.doesNotMatch(JSON.stringify(row), /tenant|patch|タラン|100|200/);
  }
  for (const word of ["余る", "ホドク」シ「実行", null]) {
    const reply = [{ word: "足りない" }, { word }, { word: "結ぶ" }];
    const result = await tellShinwa(input, { reply });
    assert.equal(result.carry, word === "余る" ? carry : null);
  }
  assert.equal((await tellShinwa(input)).carry, null);
  assert.equal((await tellShinwa(["足りないか余るか"])).carry, null);
  const other = await tellShinwa(["一本だけ余った糸", "帆を繕う糸が足りない", "二本を結んだ"]);
  assert.equal(other.carry, "アマル タラン ムスブ");
  assert.equal(joinsEvidence(other.carry), true);
  await assert.rejects(tellShinwa(input, { model: "test", endpoint: "https://example.org" }), /loopback/);
  assert.equal(joinsEvidence("アマル マツ タラン ムスブ"), true);
  for (const torn of ["タラン ムスブ", "アマル ムスブ", "タラン アマル", "ムスブ タラン アマル",
    carry + " ホドク", "タラン ホドク アマル ムスブ", carry + " ジッコウ", null]) {
    assert.equal(joinsEvidence(torn), false);
  }
});

test("FICR -> FICS -> FICR on the same agent, no grader access during selection", () => {
  const agent = replay(), task = calibration();
  const before = agent.solveChallenge(task);
  let opened = 0;
  const during = agent.solveChallenge({ ...task,
    get requiredNoeme() { assert.fail("read target action"); },
    get requiredLawId() { assert.fail("read target law"); },
    runProbe(...args) { assert.equal(opened, 0); return task.runProbe(...args); },
    devProxy(code) { assert.equal(opened, 0); return task.devProxy(code); },
    evaluateSealedHoldout(code) {
      opened++;
      assert.equal(code, task.variants.fix_orthogonal);
      return task.evaluateSealedHoldout(code);
    },
  }, { carry });
  assert.equal(opened, 1);
  assert.equal(before.holdoutDetails.zeroSurgeOutput, 240);
  assert.equal(during.holdoutDetails.zeroSurgeOutput, 120);
  assert.equal(during.holdoutDetails.dynamicOutput, 148);
  assert.equal(during.noemeSequence.join(""), "FICS");
  assert.equal(during.devProxyScore, before.devProxyScore);
  assert.deepEqual(during.shinwa.link.checks, [{ axis: "I", outcomes: [1, 0] }]);
  assert.deepEqual(agent.solveChallenge(task), before);
  assert.equal(agent.solveChallenge(task, { carry: carry + " ホドク" }).finalVariant, before.finalVariant);
});

test("actual evidence, not detail text, patch names or the myth alone, changes the decision", () => {
  const task = calibration(), agent = replay();
  const missing = agent.solveChallenge({ ...task, runProbe(...args) {
    return { ...task.runProbe(...args), caught: false };
  } }, { carry });
  assert.match(missing.steps[1].probeDetail, /100 -> 200/);
  assert.equal(missing.shinwa.link.status, "no-witness");
  assert.equal(missing.finalVariant, "trap_double_offset");
  const swapped = agent.solveChallenge({ ...task, variants: { ...task.variants,
    trap_double_offset: task.variants.fix_orthogonal, fix_orthogonal: task.variants.trap_double_offset,
  } }, { carry });
  assert.equal(swapped.finalVariant, "trap_double_offset");
  assert.equal(swapped.sealedPassed, true);
  const alreadyOk = replay("IFS").solveChallenge(task, { carry });
  assert.equal(alreadyOk.shinwa.link.status, "no-witness");
  assert.equal(alreadyOk.noemeSequence.join(""), "IFS");
});

test("the same sign can change a different decision on a different task", () => {
  const task = createCodingChallenges().find(t => t.id === "causal_scorer");
  const agent = replay("IR");
  assert.equal(agent.solveChallenge(task).sealedPassed, false);
  const result = agent.solveChallenge(task, { carry });
  assert.equal(result.noemeSequence.join(""), "IP");
  assert.equal(result.sealedPassed, true);
});

test("no forced selection on unstable, tied, contradictory or irrelevant evidence", () => {
  const [p, q, r] = ["a", "b", "c"].map(code => ({ code, action: code }));
  const f = [{ noeme: "I", code: "a" }];
  const tie = () => 1;
  const fails = (_, code) => ({ caught: code === "a" });
  assert.equal(musubu(p, [q], f, code => Number(code === "a"), fails).status, "no-tie");
  assert.equal(musubu(p, [q, r], f, tie, fails).status, "unresolved");
  assert.equal(musubu(p, [q], f, tie, () => ({ caught: false })).status, "not-reproduced");
  assert.equal(musubu(p, [q], f, tie, () => ({ caught: true })).status, "contradiction");
  assert.equal(musubu(q, [r], f, tie, fails).status, "no-witness");
});

test("CLI hands off just the sign, accepts independent readings, refuses mixed inputs", () => {
  const sign = run("--sign");
  assert.equal(sign.stdout, carry + "\n");
  const reply = JSON.stringify([{word:"足りない"}, {word:"余る"}, {word:"結ぶ"}]);
  assert.equal(run("--reply", reply, "--sign").stdout, sign.stdout);
  assert.equal(run("--carry", carry, "--reply", reply).status, 1);
  assert.equal(run("--sign", "--reply", reply.replace("余る","無い")).stdout, "");
  const handoff = run("--carry", sign.stdout.trim(), "--json");
  assert.equal(handoff.status, 0, handoff.stderr);
  const report = JSON.parse(handoff.stdout);
  assert.deepEqual(report.story.readings, []);
  assert.equal(report.rows.length, 6);
  for (const {before, during, after} of report.rows) {
    assert.deepEqual(before, after);
    if (before.sealedPassed) assert.deepEqual(during.noemeSequence, before.noemeSequence);
  }
});
