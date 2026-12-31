import test from "node:test";
import assert from "node:assert/strict";
import { readEnglish, parseCMU } from "../concepts/genesis/english/words.mjs";

const spoken = (text, dictionary) => readEnglish(text, { strict: true, dictionary })
  .map(({ phones }) => phones.join(" ")).join(" / ");

test("English consonant clusters, codas, vowel contrasts and stress survive tokenization", () => {
  assert.equal(spoken("Hello, world! Genesis."), "HH AH0 L OW1 / W ER1 L D / JH EH1 N AH0 S IH0 S");
  assert.equal(spoken("light right ship sheep street think this"),
    "L AY1 T / R AY1 T / SH IH1 P / SH IY1 P / S T R IY1 T / TH IH1 NG K / DH IH1 S");
  assert.equal(spoken("We speak English."), "W IY1 / S P IY1 K / IH1 NG G L IH0 SH");
  assert.equal(spoken("Nice to meet you."), "N AY1 S / T UW1 / M IY1 T / Y UW1");
  assert.equal(spoken("The light is on the right."), "DH AH0 / L AY1 T / IH1 Z / AA1 N / DH AH0 / R AY1 T");
  assert.equal(spoken("She sells seashells by the seashore."),
    "SH IY1 / S EH1 L Z / S IY1 SH EH2 L Z / B AY1 / DH AH0 / S IY1 SH AO2 R");
  assert.equal(spoken("The quick brown fox jumps over the lazy dog."),
    "DH AH0 / K W IH1 K / B R AW1 N / F AA1 K S / JH AH1 M P S / OW1 V ER0 / DH AH0 / L EY1 Z IY0 / D AO1 G");
});

test("Local context disambiguates a few common heteronyms within a phrase", () => {
  assert.equal(spoken("I record a record"), "AY1 / R IH0 K AO1 R D / AH0 / R EH1 K ER0 D");
  assert.equal(spoken("To present a present"), "T UW1 / P R IH0 Z EH1 N T / AH0 / P R EH1 Z AH0 N T");
  assert.equal(spoken("I live here. A live show."), "AY1 / L IH1 V / HH IH1 R / AH0 / L AY1 V / SH OW1");
  assert.equal(spoken("I read. I read it yesterday."), "AY1 / R IY1 D / AY1 / R EH1 D / IH1 T / Y EH1 S T ER0 D EY2");
  assert.equal(spoken("The end"), "DH IY0 / EH1 N D");
});

test("Pauses, quotation marks, contractions and blank lines preserve word boundaries", () => {
  const words = readEnglish("“Hi,” I’m here!\r\nWe\ncan\n\nread—can’t we?", { strict: true });
  assert.deepEqual(words.map(({ word, after }) => [word, after]), [
    ["Hi", ","], ["I’m", ""], ["here", "!"], ["We", ""], ["can", "\n"],
    ["read", "—"], ["can’t", ""], ["we", "?"],
  ]);
  assert.equal(spoken("I’m don't can't it's"), "AY1 M / D OW1 N T / K AE1 N T / IH1 T S");
  assert.deepEqual(readEnglish("   ... "), []);
});

test("Regular endings use the last phone, including voicing and extra syllables", () => {
  assert.equal(spoken("cats dogs foxes"), "K AE1 T S / D AO1 G Z / F AA1 K S IH0 Z");
  assert.equal(spoken("stopped played wanted"), "S T AA1 P T / P L EY1 D / W AA1 N T IH0 D");
  assert.equal(spoken("running making studies"), "R AH1 N IH0 NG / M EY1 K IH0 NG / S T AH1 D IY0 Z");
});

test("Numerals keep their original spelling and punctuation", () => {
  const [w] = readEnglish("-1,042.07?");
  assert.equal(w.word, "-1,042.07");
  assert.equal(w.after, "?");
  assert.equal(w.source, "number");
  const expand = (text) => readEnglish(text, { strict: true }).flatMap((x) => x.phones);
  assert.deepEqual(w.phones, expand("minus one thousand forty two point zero seven"));
  assert.deepEqual(expand("004"), expand("zero zero four"));
  assert.deepEqual(expand("2,000,000"), expand("two million"));
});

test("CMU input handles comments, case and variants without mutating the dictionary", () => {
  const dictionary = parseCMU(";;; header\r\nHELLO  HH EH0 L OW1 # custom\nhello(2) HH AH0 L OW1\n");
  assert.equal(dictionary.size, 1);
  const [first] = readEnglish("hello", { dictionary });
  assert.equal(first.source, "cmu");
  first.phones.pop();
  assert.equal(spoken("HELLO world", dictionary), "HH EH0 L OW1 / W ER1 L D");
  assert.throws(() => parseCMU("sample S AE M P AH0 L"), /line 1/);
  assert.throws(() => parseCMU("example ZZZ"), /line 1/);
});

test("Unseen words are inspectable approximations, with a strict opt-out", () => {
  const [unknown, abbreviation] = readEnglish("shleep TTS");
  assert.equal(unknown.source, "guess");
  assert.deepEqual(unknown.phones, ["SH", "L", "IY1", "P"]);
  assert.equal(abbreviation.source, "letters");
  assert.deepEqual(abbreviation.phones, ["T", "IY1", "T", "IY1", "EH1", "S"]);
  assert.throws(() => readEnglish("shleep", { strict: true }), /shleep/);
  assert.throws(() => readEnglish("Hello 世界"), /Unsupported English character/);
  assert.throws(() => readEnglish("10‰"), /Unsupported English character/);
  assert.throws(() => readEnglish("hi", { dictionary: new Map([["hi", ["HH", "AY"]]]) }), /Invalid English pronunciation/);
});

test("English quantities keep their spelling, spoken words and sentence boundary", () => {
  const examples = new Map([
    ["8:05","eight oh five"], ["8:00","eight o'clock"], ["8:00 PM","eight p.m."],
    ["09:08 a.m.","nine oh eight a.m."], ["20:15","twenty fifteen"], ["00:00","midnight"],
    ["$2.05","two dollars and five cents"], ["$1.01","one dollar and one cent"],
    ["$0.50","fifty cents"], ["$5.3","five dollars and thirty cents"],
    ["-$6,040.00","minus six thousand forty dollars"], ["$0","zero dollars"],
    ["9.5%","nine point five percent"], ["-12%","minus twelve percent"],
    ["1st","first"], ["102nd","one hundred second"], ["3RD","third"], ["4th","fourth"],
    ["12th","twelfth"], ["111th","one hundred eleventh"], ["42nd","forty second"],
    ["80th","eightieth"], ["1,000th","one thousandth"], ["004","zero zero four"],
  ]);
  for (const [word,spoken] of examples) {
    const [w,extra]=readEnglish(word+"?",{strict:true});
    assert.equal(extra,undefined,word);
    assert.equal(w.word,word);
    assert.equal(w.source,"number");
    assert.equal(w.after,"?");
    assert.equal(w.spoken.join(" "),spoken,word);
    assert.equal(w.partLengths.reduce((a,b)=>a+b),w.phones.length);
    if (!spoken.includes("."))
      assert.deepEqual(w.phones,readEnglish(spoken,{strict:true}).flatMap(v=>v.phones));
  }
  const [dr,who,at,when] = readEnglish("Dr. Who, at 5:30?",{strict:true});
  assert.deepEqual([dr.word,dr.after,dr.spoken[0],who.after,at.word,when.after],["Dr.","","doctor",",","at","?"]);
  assert.equal(spoken("The 8th."),"DH IY0 / EY1 T TH");
  for (const bad of ["10:75","38:05","14:15pm","$1.245","$1%","$2nd","11st","1.5th"]) {
    assert.throws(()=>readEnglish(bad),Error,bad);
  }
});

test("Spoken service details retain printed times, signs and unit labels",()=>{
  for (const [time, expansion] of [
    ["5 pm","five p.m."], ["5PM", "five p.m."], ["6 a.m.","six a.m."], ["12am","twelve a.m."],
  ]) {
    const [word] = readEnglish(time+"?",{strict:true});
    assert.deepEqual([word.word,word.spoken.join(" "),word.after],[time,expansion,"?"]);
  }
  const a = readEnglish("5 pm. It is late.");
  assert.equal(a[0].after, ".");
  assert.equal(readEnglish("I am here.")[1].word,"am");
  for (const bad of ["13 pm", "0 AM", "5/8", "#happy"]) assert.throws(()=>readEnglish(bad));
  assert.deepEqual(readEnglish("D&O / #4, # A16.",{strict:true}).map(w=>w.spoken?.join(" ") ?? w.word),
    ["D","and","O","slash","number","four","number","A","sixteen"]);
  assert.equal(spoken("A16, a 16."),"EY1 / S IH0 K S T IY1 N / AH0 / S IH0 K S T IY1 N");
});
