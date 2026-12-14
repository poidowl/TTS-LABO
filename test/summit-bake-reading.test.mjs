import test from "node:test";
import assert from "node:assert/strict";
import { kanaReading, makeReading } from "../concepts/astra/summit-bake/reading.mjs";

test("kana, half-width kana and ordinary punctuation do not need a dictionary", async () => {
  const offline = () => { throw new Error("must not load"); };
  assert.equal(await makeReading("ﾏﾀﾞ, かえるよ.\nまたね！", offline), "マダ, かえるよ.、またね！");
  assert.equal(kanaReading("マダ, かえるよ."), "マダ, かえるよ.");
  assert.throws(() => kanaReading("あ".repeat(181)), /180文字/);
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
