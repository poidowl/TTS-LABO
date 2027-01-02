import test from "node:test";
import assert from "node:assert/strict";
import { planJapaneseSegments, resolveDmFromJapanese, synthesizeDm } from "../neon/dm/index.mjs";
import { listLangs, planLanguageSegments } from "../neon/dm/langs/index.mjs";

const LINE = "おはよう、きょうもいいてんきだね。";

test("DM langs receptacle lists only ja and matches planJapaneseSegments", () => {
  assert.deepEqual(listLangs(), ["ja"]);
  assert.deepEqual(planLanguageSegments("ja", LINE), planJapaneseSegments(LINE));
  assert.throws(() => planLanguageSegments("en", LINE), /unsupported language/);
});

test("DM langs ja adapter keeps the shared Japanese DM bytes and PCM path", () => {
  const direct = resolveDmFromJapanese(LINE);
  const spoken = synthesizeDm(LINE, { vessel: "neutral" });
  assert.equal(Buffer.from(spoken.dmBytes).equals(Buffer.from(direct)), true);
  assert.ok(spoken.pcm.length > 0);
  const again = synthesizeDm(LINE, { vessel: "neutral", lang: "ja" });
  assert.equal(Buffer.from(again.dmBytes).equals(Buffer.from(direct)), true);
});
