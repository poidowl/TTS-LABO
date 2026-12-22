import test from "node:test";
import assert from "node:assert/strict";
import { verify } from "../tools/sync_akina.mjs";
import { generate } from "../concepts/akina/neon/algebra.mjs";
import { encode8, instrument } from "../concepts/akina/neon/score.mjs";
import * as acting from "../concepts/akina/neon/direction.mjs";
import * as events from "../concepts/akina/neon/mind.mjs";
import * as desk from "../concepts/genesis/algebra/desk-engine.mjs";
import * as voice from "../concepts/genesis/kokoro/voice.mjs";
import * as mind from "../concepts/genesis/kokoro/mind.mjs";

test("Genesis uses the pinned AKINA modules and re-exports the same functions", () => {
  verify();
  assert.equal(desk.generate, generate);
  assert.equal(desk.encode8, encode8);
  assert.equal(desk.instrument, instrument);
  for (const [key, fn] of Object.entries(acting)) assert.equal(voice[key], fn, key);
  for (const [key, fn] of Object.entries(events)) assert.equal(mind[key], fn, key);
});
