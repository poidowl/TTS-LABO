import test from "node:test";
import assert from "node:assert/strict";
import { kanaReading, makeReading, splitReading } from "../concepts/astra/summit-bake/reading.mjs";

test("kana, half-width kana and ordinary punctuation do not need a dictionary", async () => {
  const offline = () => { throw new Error("must not load"); };
  assert.equal(await makeReading("ﾏﾀﾞ, かえるよ.\nまたね！", offline), "マダ, かえるよ.、またね！");
  assert.equal(kanaReading("マダ, かえるよ."), "マダ, かえるよ.");
  assert.throws(() => kanaReading("あ".repeat(1201)), /1200文字/);
});

test("kanji reading keeps particles and leaves unknown tokens visible for correction", async () => {
  const fake = async () => ({ tokenize: () => [
    { surface_form: "今日", pronunciation: "キョー", reading: "キョウ" },
    { surface_form: "は", pos: "助詞" },
    { surface_form: "未確認", reading: "*" },
    { surface_form: "。" },
  ] });
  const reading = await makeReading("今日は未確認。", fake);
  assert.equal(reading, "キョーわ未確認。");
  assert.throws(() => kanaReading(reading), /実際に読むかな/);
});

test("a pasted changelog line needs no cleanup or dictionary when its Japanese is already kana", async () => {
  const offline = () => { throw new Error("must not load"); };
  const text = 'デモのイリグチだけカンジタイオーにして、PR #15 (https://github.com/poidowl/TTS-LABO/pull/15) にオイたで。「キョーわいいテンキですね。」おそのままイレてナル。ジッサイにヨムかなもヒョージするから、ナマエやヨミチガイわナオセル。BakeホンタイとCLIわマエのまま。、ニューリョクブンわソトにオクラへん。コーカイバンでわカンジおツカッたときだけ、ショカイにヤク5 MBのジ';
  const reading = await makeReading(text,offline);
  assert.match(reading,/ピーアールじゅうご/);
  assert.match(reading,/ベイクホンタイとシーエルアイ/);
  assert.match(reading,/ごメガバイト/);
  assert.doesNotMatch(reading,/[A-Za-z0-9#()「」]/);
  assert.equal(kanaReading(reading),reading);
});

test("link labels, grouped numerals, decimals, full-width Latin and units normalize locally", async () => {
  const reading = await makeReading("[かな](https://example.com/a) 48 kHz、１,２００ MB、3.5%、ABC");
  assert.equal(reading,"かな よんじゅうはちキロヘルツ、せんにひゃくメガバイト、さんてんごパーセント、エービーシー");
  assert.equal(kanaReading(reading),reading);
  await assert.rejects(makeReading("https://example.com/example"), /読ませたい日本語/);
  await assert.rejects(makeReading("あ".repeat(601)), /600文字/);
});

test("paste markup is removed while long normalized readings are retained and split", async () => {
  const raw = "**あしたも、いいてんきですね。** ".repeat(26) + "\u0060かな\u0060 [とうきょう](https://example.com/test)";
  const reading = await makeReading(raw);
  assert.ok(reading.length > 360);
  assert.doesNotMatch(reading, /[A-Za-z*\u0060]/);
  const parts = splitReading(reading);
  assert.ok(parts.length > 1);
  assert.ok(parts.every(p => p.length <= 320));
  assert.equal(parts.join(""), reading);
});
