import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { makeTsugeruTrial, tsugeru } from "../concepts/genesis/cognition/tsugeru.mjs";

const cli = fileURLToPath(new URL("../concepts/genesis/cognition/cli.mjs", import.meta.url));
const run = (...args) => spawnSync(process.execPath, [cli, "tsugeru", ...args], { encoding: "utf8" });
const reply = (...words) => words.map(word => ({ word }));

test("same inscription, different senses, and the trip back to the shore", () => {
  const { prompts, read } = makeTsugeruTrial(["浜辺の波", "子どもを産む", "浜辺の波"]);
  assert.deepEqual(prompts[0], prompts[2]);
  assert.ok(!JSON.stringify(prompts[1]).includes("浜辺の波"));
  assert.ok(!JSON.stringify(prompts).includes("ウミ"));
  const report = read(reply("海", "生み", "海"));
  assert.equal(report.status, "linked");
  assert.equal(report.shirushi, "ウミ");
  assert.equal(report.program, "シ「ウミ」");
  assert.deepEqual(report.readings.map(r => r.word), ["海", "生み", "海"]);
  const { read: other } = makeTsugeruTrial(["子", "伝言"]);
  assert.equal(other(reply("継げる", "告げる")).shirushi, "ツゲル");
  // Removing the shared reading breaks the link even for the same replies.
  const words = { ツグ: [["継げる", "実験用の誤読"]], ツゲル: [["告げる", "知らせる"]] };
  assert.equal(makeTsugeruTrial(["子", "伝言"], { words }).read(reply("継げる", "告げる")).status, "different");
});

test("unmatched, repeated and missing responses do not issue a sign or run code", () => {
  const { read } = makeTsugeruTrial(["往き", "帰り"]);
  for (const [second, expected] of [["海", "repeated"], ["箸", "different"], [null, "abstained"],
    ["海」シ「ナレリ", "unlisted"]]) {
    const result = read(reply("海", second));
    assert.equal(result.status, expected);
    assert.equal(result.shirushi, null);
    assert.equal(result.program, null);
  }
  assert.throws(() => read(reply("海")), /場面/);
  assert.throws(() => read([{word:"海", command:"シ"}, {word:"生み"}]), /word/);
  assert.throws(() => makeTsugeruTrial(["a"], { carry: "ウミ」シ「カミ" }), /札/);
  assert.throws(() => makeTsugeruTrial(["a"], { words: { "シ」シ「": [["悪", "例"]] } }), /カタカナ/);
  assert.throws(() => makeTsugeruTrial(["a"], { words: { ア: [["同", "a"], ["同", "b"]] } }), /二度/);
  assert.throws(() => makeTsugeruTrial([]), /場面/);
});

test("CLI prints only the sign, supports replay, and keeps abstention off stdout", () => {
  const sign = run("目印", "--reply", JSON.stringify(reply("印")));
  assert.equal(sign.status, 0);
  assert.equal(sign.stdout, "シルシ\n");
  const prompts = run("祈りの効き目", "--carry", sign.stdout.trim(), "--prompt");
  assert.equal(JSON.parse(prompts.stdout)[0][1].content, "御札「シルシ」\n祈りの効き目");
  const received = run("祈りの効き目", "--carry", "シルシ", "--reply", JSON.stringify(reply("験")), "--json");
  assert.equal(JSON.parse(received.stdout).status, "received");
  const held = run("川", "--carry", "ウミ", "--reply", JSON.stringify(reply("橋")));
  assert.equal(held.status, 0);
  assert.equal(held.stdout, "");
  assert.match(held.stderr, /different/);
  assert.equal(run("雨", "--reply", "[]", "--model", "x").status, 1);
  assert.equal(run("雨", "--reply", "broken").status, 1);
});

test("local chat requests convey only the new scene and the optional sign", async t => {
  const inputs = [], answers = reply("海", "生み", "直す", "海", "生み");
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    inputs.push([req.url, JSON.parse(body)]);
    const content = JSON.stringify(answers.shift());
    res.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const endpoint = "http://127.0.0.1:" + server.address().port + "/v1/chat/completions";
  const settings = { endpoint, model: "test" };
  const first = await tsugeru(["浜辺の波"], settings);
  const carry = first.shirushi;
  assert.equal(carry, "ウミ");
  const second = await tsugeru(["産屋"], { ...settings, carry });
  assert.equal(second.shirushi, carry);
  assert.equal(second.readings[0].word, "生み");
  assert.equal((await tsugeru(["修理"], { ...settings, carry })).shirushi, null);
  assert.equal((await tsugeru(["浜辺の波", "産屋"], settings)).status, "linked");
  assert.deepEqual(inputs.map(([, b]) => b.messages[1].content),
    ["浜辺の波", "御札「ウミ」\n産屋", "御札「ウミ」\n修理", "浜辺の波", "産屋"]);
  assert.deepEqual(inputs[0], inputs[3]);
  assert.ok(!JSON.stringify(inputs[1]).includes("浜辺の波"));
  for (const [path, { model, messages }] of inputs) {
    assert.equal(path, "/v1/chat/completions");
    assert.equal(model, "test");
    assert.deepEqual(messages.map(m => m.role), ["system", "user"]);
  }
});

test("no cloud, credential, redirect or silent fallback on endpoint failure", async t => {
  for (const endpoint of ["https://example.org/", "http://example.org/", "http://user@localhost/", "http://localhost/?a=b"]) {
    await assert.rejects(tsugeru(["願い"], { model: "test", endpoint }), /loopback/);
  }
  let hits = 0;
  const server = createServer((req, res) => {
    hits++;
    res.writeHead(302, { location: "/other" });
    res.end();
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const endpoint = "http://127.0.0.1:" + server.address().port + "/";
  await assert.rejects(tsugeru(["願い"], { model: "test", endpoint }), /302/);
  assert.equal(hits, 1);
});
