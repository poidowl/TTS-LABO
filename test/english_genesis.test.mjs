import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { planEnglish } from "../concepts/genesis/english/prosody.mjs";
import { speakEnglish } from "../concepts/genesis/english/speak.mjs";
import { decodeWav } from "../src/wav.mjs";

test("English word stress and syllable timing are realized without kana", () => {
  const events = planEnglish("I record a record on the street.").events;
  const word = i => events.filter(e=>e.wordIndex === i);
  const duration = e => e.hi-e.lo;
  assert.deepEqual(word(6).map(e=>e.phone), ["S","T","R","IY","T"]);
  assert.deepEqual(word(6).map(e=>e.isCoda), [false,false,false,false,true]);
  const verb = word(1).filter(e=>e.stress!==null), noun=word(3).filter(e=>e.stress!==null);
  assert.deepEqual(verb.map(e=>e.stress), [0,1]);
  assert.deepEqual(noun.map(e=>e.stress), [1,0]);
  assert.ok(duration(verb[1])>duration(verb[0]));
  assert.ok(duration(noun[0])>duration(noun[1]));
  assert.ok(verb[1].db>verb[0].db && noun[0].db>noun[1].db);
  assert.ok(events.every((e,i)=>e.lo===(events[i-1]?.hi ?? 0) && e.hi>e.lo));
});

test("Final punctuation moves pitch. Speed and vocal length are independent", () => {
  const fall=planEnglish("Hello."), rise=planEnglish("Hello?"), fast=planEnglish("Hello.",{speed:1.45});
  const end=p=>p.events.at(-2);
  assert.ok(end(fall).hz.at(-1)<end(rise).hz.at(-1));
  assert.ok(end(fast).hi<end(fall).hi);
  const a=speakEnglish("We speak English."), b=speakEnglish("We speak English.",{tract:0.94});
  assert.deepEqual(a.events,b.events);
  assert.notDeepEqual(a.fs01,b.fs01);
  assert.equal(Buffer.from(a.fs01).toString("ascii",0,4),"FS01");
  assert.equal(a.fs01.length,16 + a.events.at(-1).hi*132);
  assert.equal(a.audio.length,480*a.events.at(-1).hi);
  assert.deepEqual(speakEnglish("We speak English.").audio,a.audio);
  assert.throws(()=>planEnglish("hi",{pitch:Infinity}), /pitch/);
  assert.throws(()=>planEnglish("hi",{speed:0}), /speed/);
  assert.throws(()=>planEnglish("Hello! ".repeat(180)), /60 seconds/);
  assert.throws(()=>planEnglish("..."), /No English/);
});

test("Different contrasts reach actual FS01 bytes and PCM, even with equal durations",()=>{
  for (const [left,right] of [["light","right"],["ship","sheep"],["think","sink"],["street","seat"]]){
    const a=speakEnglish(left), b=speakEnglish(right);
    assert.notDeepEqual(a.fs01,b.fs01);
    assert.notDeepEqual(a.audio,b.audio);
    assert.ok(a.audio.every(Number.isFinite)&&b.audio.every(Number.isFinite));
  }
});

test("Local acoustic targets match stress exactly and leave the clock intact",()=>{
  const rows=Array.from({length:7},()=>[...Array(129).fill(0),0,0.2,0.7,0.9,1]);
  const laws={version:"en-1",phones:{IH1:{n:6,rows}}};
  const a=speakEnglish("ship"), b=speakEnglish("ship",{laws});
  assert.notDeepEqual(a.audio,b.audio);
  assert.deepEqual(a.events.map(e=>e.hz),b.events.map(e=>e.hz));
  assert.equal(b.events.find(e=>e.phone==="IH").weight,0.5);
  assert.deepEqual(speakEnglish("sheep",{laws}).audio,speakEnglish("sheep").audio);
  rows[3][131]=2;
  assert.throws(()=>speakEnglish("ship",{laws}), /IH1/);
  assert.throws(()=>speakEnglish("ship",{laws:{version:"ja"}}), /en-1/);
});

test("CLI returns real PCM and an aligned score and never replaces existing output", t=>{
  const directory=mkdtempSync(resolve(tmpdir(),"english-cli-"));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const cli=resolve("concepts/genesis/english/cli.mjs");
  const run=()=>execFileSync(process.execPath,[cli,"-","--strict","--wav","line.wav",
    "--trace","line.json","--fs01","line.koe"],{cwd:directory,input:"Hello, world.",stdio:"pipe"});
  run();
  const trace=JSON.parse(readFileSync(resolve(directory,"line.json"),"utf8"));
  const data=readFileSync(resolve(directory,"line.wav"));
  const decoded=decodeWav(data);
  assert.equal(data.readUInt32LE(24),48000);
  assert.equal(data.readUInt32LE(40),trace.samples*2);
  assert.equal(readFileSync(resolve(directory,"line.koe")).length,trace.samples/480*132+16);
  assert.equal(decoded.samples.length,trace.samples);
  assert.throws(run,/EEXIST/);
  assert.deepEqual(data,readFileSync(resolve(directory,"line.wav")));
});

test("a price has one focus address and retains the internal coda of its dollars", () => {
  const {words,events,phrases} = planEnglish("Pay $2.08 at 8:05.",{focus:1});
  assert.deepEqual(words.map(w=>w.word),["Pay","$2.08","at","8:05"]);
  assert.equal(phrases.length,1);
  assert.equal(words[1].focus,true);
  const price=events.filter(e=>e.wordIndex===1);
  assert.equal(price.find(e=>e.phone==="Z").isCoda,true);
  assert.deepEqual(price.map(e=>e.phone),words[1].phones.map(p=>p.replace(/[012]/,"")));
  assert.equal(price.filter(p=>p.emphasis).length,1);
});
