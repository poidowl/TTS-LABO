import assert from "node:assert/strict";
import test from "node:test";
import { kanaToMoras, resolveDemonDm02, synthesizeDemonDm02 } from "../neon/dm01/demon_dm02_resolver.mjs";

const renders = [
  ["renderFrame", "れんだーふれーむ"],
  ["stepPhysics", "すてっぷふぃじっくす"],
];
const tail = "、まだ帰らへんで。";
const needsReading = (token) => ({ code: "DM02_READING_REQUIRED", token });

test("DM02 reports unknown identifiers before rendering a partial sentence", () => {
  for (const [name] of renders) {
    assert.throws(() => synthesizeDemonDm02(name + tail), needsReading(name));
  }
});

test("DM02 registered identifiers render exactly like their supplied readings", () => {
  const options = { readings: Object.fromEntries(renders) };
  const result = renders.map(([name, kana]) => {
    const withName = synthesizeDemonDm02(name + tail, options);
    const withKana = synthesizeDemonDm02(kana + tail);
    assert.deepEqual(withName.dm02, withKana.dm02);
    assert.deepEqual(withName.pcm, withKana.pcm);
    return withName;
  });
  assert.notDeepEqual(result[0].dm02, result[1].dm02);
  assert.notDeepEqual(result[0].pcm, result[1].pcm);
});

test("DM02 looks up complete names, never inherited properties or empty readings", () => {
  const readings = { renderFrame: "レンダーフレーム", stepPhysics: "", __proto__: { constructor: "な" } };
  for (const token of ["renderFrame2", "constructor", "stepPhysics"]) {
    assert.throws(() => resolveDemonDm02(token + tail, { readings }), needsReading(token));
  }
  assert.deepEqual(
    resolveDemonDm02("レンダーフレーム" + tail),
    resolveDemonDm02("renderFrame" + tail, { readings }),
  );
});

test("DM02 keeps the known kanji reading and rejects other unread text", () => {
  assert.deepEqual(resolveDemonDm02("溶鉄が光ったで。"), resolveDemonDm02("ようてつがひかったで。"));
  assert.notDeepEqual(resolveDemonDm02("溶鉄が光ったで。"), resolveDemonDm02("が光ったで。"));
  for (const token of ["未", "𠮷", "�", "１２"]) {
    assert.throws(() => resolveDemonDm02(token + tail), needsReading(token === "１２" ? "１" : token));
  }
});

test("DM02 preserves combined small kana and existing dialogue punctuation", () => {
  const kana = (text) => kanaToMoras(text).filter((item) => item.type === "mora").map((item) => item.k);
  assert.deepEqual(kana("シミュレーション？"), ["し", "みゅ", "れ", "しょ", "ん"]);
  assert.deepEqual(kana("しみゆれーしょん？"), ["し", "み", "ゆ", "れ", "しょ", "ん"]);
  assert.deepEqual(resolveDemonDm02("「ほんと…？」"), resolveDemonDm02("ほんと？"));
});

test("DM02 does not let surrounding dialogue hide an unread token", () => {
  for (const token of ["stepPhysics", "renderFrame", "未", "１２", "�", "𠮷", "한글", "é", "XYZ", "7"]) {
    for (const before of ["", "あ", "あ、", "あ「"]) {
      for (const after of ["", "あ", "。", "？」"]) {
        assert.throws(() => resolveDemonDm02(before + token + after), { code: "DM02_READING_REQUIRED" });
      }
    }
  }
  assert.deepEqual(resolveDemonDm02("あ☺️。"), resolveDemonDm02("あ。"));
});
