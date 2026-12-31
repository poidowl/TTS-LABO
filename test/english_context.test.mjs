import test from "node:test";
import assert from "node:assert/strict";
import {readEnglish} from "../concepts/genesis/english/words.mjs";
import {planEnglish} from "../concepts/genesis/english/prosody.mjs";
const read=(text,key,options)=>readEnglish(text,options)
  .filter(w=>w.word.toLowerCase()===key).map(w=>w.phones.join(" "));
test("An auxiliary wins over a past time cue, including an inverted question",()=>{
  assert.deepEqual(read("Did you read the book yesterday? I read it last night.","read"),["R IY1 D","R EH1 D"]);
  assert.deepEqual(read("Have you ever read it? I didn't read it.","read"),["R EH1 D","R IY1 D"]);
  assert.deepEqual(read("I have to read it. I have just read it.","read"),["R IY1 D","R EH1 D"]);
  assert.deepEqual(read("Read the paper. I read it yesterday.","read"),["R IY1 D","R EH1 D"]);
});
test("Stress and final voicing follow a local cue within a clause",()=>{
  for (const [text,key,expected] of [
    ["I object to the object.","object",["AH0 B JH EH1 K T","AA1 B JH EH0 K T"]],
    ["Please project the project.","project",["P R AH0 JH EH1 K T","P R AA1 JH EH0 K T"]],
    ["Permit me to see your permit.","permit",["P ER0 M IH1 T","P ER1 M IH2 T"]],
    ["Use this one. It's still in use.","use",["Y UW1 Z","Y UW1 S"]],
    ["Are we close? Can we close?", "close",["K L OW1 S","K L OW1 Z"]],
    ["Close the door. We're close to home.","close",["K L OW1 Z","K L OW1 S"]],
    ["Wind the clock. The wind is cold.","wind",["W AY1 N D","W IH1 N D"]],
    ["I lead the team. It was a lead pipe.","lead",["L IY1 D","L EH1 D"]],
    ["She lives here. Cats have nine lives.","lives",["L IH1 V Z","L AY1 V Z"]],
    ["They play bass. We caught striped bass.","bass",["B EY1 S","B AE1 S"]],
    ["A tear rolled down. Tear the ticket.","tear",["T IH1 R","T EH1 R"]],
    ["A minute difference.","minute",["M AY0 N UW1 T"]],
  ]) assert.deepEqual(read(text,key),expected,text);
  const last=readEnglish("You can use it.");
  assert.deepEqual(read("Use?","use",{previousWords:last}),["Y UW1 Z"]);
  assert.equal(readEnglish("Use?",{previousWords:readEnglish("Use it. In use.")})[0].source,"context");
  assert.deepEqual(read("We can. Close friends.","close"),["K L OW1 S"]);
});
test("A trailing time marker can carry a sentence break without losing the visible dot",()=>{
  const first=planEnglish("It is 9:05 p.m. We are live.");
  assert.equal(first.words[2].word,"9:05 p.m.");
  assert.equal(first.words[2].after,".");
  assert.equal(first.phrases[0].last,2);
  assert.equal(readEnglish("It's 9:05 p.m. already.")[1].after,"");
});
