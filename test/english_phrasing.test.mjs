import test from "node:test";
import assert from "node:assert/strict";
import { readEnglish } from "../concepts/genesis/english/words.mjs";
import { planBreaks } from "../concepts/genesis/english/phrasing.mjs";

function pauses(text, wordMs = 300) {
  const words = readEnglish(text);
  const breaks = planBreaks(words, words.map(() => wordMs));
  return [...breaks].map(([i, { ms, reason }]) => [words[i].word, ms, reason]);
}

test("An opening clause can end before a direction, request or subject", () => {
  const examples = [
    ["When you get to the end of the street turn right and take the first road on the left.", "street"],
    ["IF you hear the alarm please leave the building.", "alarm"],
    ["Before the show begins we’ll check the microphones.", "begins"],
    ["When you think you have enough food for everyone give us a call.", "everyone"],
  ];
  for (const [text, last] of examples)
    assert.deepEqual(pauses(text), [[last, 180, "introductory clause"]]);
});

test("A pause before a connector depends on its neighbours and available time", () => {
  const contrast = "The train left the station but we stayed at the cafe.";
  assert.deepEqual(pauses(contrast), [["station", 170, "contrast"]]);
  assert.deepEqual(pauses(contrast, 120), []);
  assert.deepEqual(pauses("My mother watched the sunset and I read a mystery novel."),
    [["sunset", 140, "linked clauses"]]);
  assert.deepEqual(pauses("I wanted to go back home because I missed my family."),
    [["home", 120, "dependent clause"]]);
});

test("Use explicit punctuation as hard boundaries, without duplicating it", () => {
  const first = "When you get to the end of the street, turn right and take the first road on the left.";
  const second = "Before the meeting starts please take your seats.";
  assert.deepEqual(pauses(first), []);
  assert.deepEqual(pauses(first + " " + second), [["starts", 180, "introductory clause"]]);
  assert.deepEqual(pauses("This is a long first sentence. I ran but he walked."), []);
});

test("No fallback at arbitrary lengths, inside numbers, compounds or short phrases", () => {
  for (const text of [
    "My brother and I walked along the river.", "A well-known rock and roll band with several famous guitar players.",
    "One hundred and twenty four thousand three hundred and twenty seven dollars and twelve cents.",
    "The price is 2,210.15 and the tax is 33.00.",
    "When you see a big red stop sign near the railway station.",
    "When did you get to the end of the street?",
    "I wanted the blue one.", "I ran but he walked.",
  ]) assert.deepEqual(pauses(text, 500), [], text);
});

test("Indices count all words. Plans are repeatable and leave input untouched", () => {
  const words = readEnglish("Wait. When the clouds go away we can leave the house.");
  const lengths = words.map(() => 250);
  const saved = structuredClone(words);
  const result = planBreaks(words, lengths);
  assert.deepEqual([...result.keys()], [5]);
  result.get(5).ms = -1;
  assert.equal(planBreaks(words, lengths).get(5).ms, 180);
  assert.deepEqual(words, saved);
  assert.deepEqual([...planBreaks([], [])], []);
  assert.throws(() => planBreaks(words, []), /duration/);
  assert.throws(() => planBreaks(words, words.map(() => NaN)), /duration/);
});
