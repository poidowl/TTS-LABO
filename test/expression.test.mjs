import { test } from "node:test";
import assert from "node:assert/strict";
import { generate } from "../concepts/akina/neon/algebra.mjs";
import { encode132 } from "../concepts/genesis/algebra/fs01.mjs";
import { speakEnglish } from "../concepts/genesis/english/speak.mjs";
import { japaneseModel } from "../concepts/genesis/expression/japanese.mjs";
import { blendScenes, perform, score, scenes } from "../concepts/genesis/expression/perform.mjs";
import { encodeWav, decodeWav } from "../src/wav.mjs";

const cases = [["ja","おかえり"], ["en","Welcome home."]];
const sceneIds = Object.keys(scenes);
const contour = t => {
  const { lo, hi } = t.events.findLast(e => e.vowel);
  return t.pitchHz[hi - 1] - t.pitchHz[lo];
};

for (const [lang, line] of cases) {
  test(lang + " zero expression recovers the independent base path, byte for byte", () => {
    const expected = lang === "ja" ? encode132(generate(line, japaneseModel()).frames) : speakEnglish(line).fs01;
    for (const scene of sceneIds) {
      const { frames } = score(line, { lang, scene, intensity: 0 });
      assert.deepEqual(encode132(frames), expected);
    }
  });

  test(lang + " four directions change the spoken contour and time, not just padding", () => {
    const takes = sceneIds.map(scene => perform(line, { lang, scene }));
    const [daily, reunion, ask, sleepy] = takes.map(t => t.trace);
    assert.ok(contour(ask) > 0 && contour(daily) < 0);
    assert.ok(Math.max(...reunion.pitchHz) > Math.max(...daily.pitchHz));
    assert.ok(sleepy.speechMs > daily.speechMs && ask.onsetMs > daily.onsetMs);
    for (const { trace, audio, fs01 } of takes) {
      assert.deepEqual(trace.guessed, []);
      assert.deepEqual(trace.limited, []);
      assert.equal(fs01.length, 16 + 132 * trace.pitchHz.length);
      assert.equal(audio.length, 480 * trace.pitchHz.length);
      assert.ok(trace.peak > 0 && trace.peak < 1);
      assert.equal(decodeWav(encodeWav(audio, trace.sampleRate)).sampleRate, 48000);
      assert.deepEqual(trace.events.map(e => e.phone), daily.events.map(e => e.phone));
      assert.ok(audio.slice(trace.onsetMs * 48, (trace.onsetMs + trace.speechMs) * 48).some(x=>x!==0));
    }
    assert.deepEqual(perform(line, { lang, scene: "reunion" }).audio, takes[1].audio);
  });
}

test("keep consonant spectra, closure, pause and release rows at every strength", () => {
  for (const [lang, line] of [["ja","きっと、だいじょうぶ？"], ["en","Stop, take the blue one!"]]) {
    const original = score(line, { lang, intensity: 0 });
    for (const scene of sceneIds) for (const intensity of [0.25, 0.67, 1]) {
      const { frames, trace } = score(line, { lang, scene, intensity });
      let n = trace.delayMs / 10;
      for (const [idx, e] of trace.events.entries()) {
        assert.equal(e.lo, n);
        n = e.hi;
        if (e.vowel) continue;
        const before = original.trace.events[idx];
        assert.equal(e.hi - e.lo, before.hi - before.lo);
        for (let j=0; j<e.hi-e.lo; j++)
          assert.deepEqual(frames[e.lo+j]?.row.slice(0,140), original.frames[before.lo+j]?.row.slice(0,140));
      }
      assert.equal(n, frames.length);
    }
  }
});

test("expectation and value vary independently within one direction", () => {
  const takes = [0, 0.5, 1].map(expected =>
    score("ただいま", { scene: "reunion", state: { expected } }).trace);
  assert.deepEqual(takes.map(t => t.context.drives.bow), [1,1,1]);
  const h = takes.map(t => Math.max(...t.pitchHz));
  assert.ok(h[0] > h[1] && h[1] > h[2]);
  assert.ok(takes[0].delayMs > takes[1].delayMs && takes[1].delayMs > takes[2].delayMs);
});

test("keep English focus, disclose guesses and reject invalid inputs", () => {
  const a = score("I WANTED the blue one.", { lang:"en" });
  const b = score("I wanted the BLUE one.", { lang:"en" });
  assert.notDeepEqual(a.trace.pitchHz,b.trace.pitchHz);
  assert.deepEqual(score("Zamelo.", {lang:"en"}).trace.guessed, ["Zamelo"]);
  for (const options of [{lang:"fr"},{scene:"happy"},{scene:"constructor"},{intensity:NaN},
    {intensity:1.1},{state:{load:-1}},{state:{doubt:2}},{state:{value:"1"}},{state:{faked:1}}])
    assert.throws(() => score("はい", options));
  for (const bad of ["", "ABC", "猫", "っ", "。", "ー", "あ".repeat(181)])
    assert.throws(() => score(bad));
});

test("mix circumstances before synthesis and recover both endpoint scores", () => {
  const text = "おかえり";
  for (const [amount, scene] of [[0,"reunion"], [1,"sleepy"]]) {
    const state = blendScenes("reunion", "sleepy", amount);
    assert.deepEqual(state, scenes[scene]);
    assert.deepEqual(perform(text, {state}).fs01, perform(text, {scene}).fs01);
  }
  const half = blendScenes("reunion", "sleepy", 0.5);
  const { trace } = score(text, { state: half });
  assert.equal(trace.context.load, 0.5);
  assert.ok(trace.context.value > scenes.sleepy.value && trace.context.value < scenes.reunion.value);
  assert.throws(() => blendScenes("daily", "sleepy", -1));
  assert.throws(() => blendScenes("unknown", "sleepy", 0.5));
});
