import "../concepts/astra/resolver/test.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { resolveKanaKoe, renderKoeCarbon } from "../src/index.mjs";

test("public resolver and renderer agree on KOE1", () => {
  const { bytes } = resolveKanaKoe("あした", { routing: "move" });
  const { sr, pcm } = renderKoeCarbon(bytes);
  assert.equal(sr, 24000);
  assert.ok(pcm.length > 0 && pcm.every(Number.isFinite));
});
