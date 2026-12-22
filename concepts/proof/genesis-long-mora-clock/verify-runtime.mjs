// Supply a checkout of the Genesis branch, e.g. node verify-runtime.mjs /path/to/TTS-LABO.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { partition } from "./project.mjs";
const p=resolve(process.argv[2] || ".");
const {fresh}=await import(pathToFileURL(resolve(p,"concepts/genesis/kokoro/mind.mjs")));
const {direct,synth}=await import(pathToFileURL(resolve(p,"concepts/genesis/kokoro/voice.mjs")));
// Artificial numerical test table, not a listening or voice-identity reference.
const U = { centres: {}, effects: {}, short: 14, long: 70 };
const A = { targets: {}, memory: {}, counts: {}, effects: {}, edges: {}, pairs: {}, stops: {}, variants: {} };
const seven = (f) => Array.from({ length: 7 }, (_, i) => f(i));
for (const name of ["other", "vow", "stop", "silent", "nasal", "fric"]) {
  A.memory[name] = { k: seven((j) => 0.5 / (j + 1)) };
}
for (const [i, name] of "d e k i t a o u cl N sh".split(" ").entries()) {
  const vowel = "e i a o u N".split(" ").includes(name);
  U.centres[name] = vowel ? 10 : 5;
  A.targets[name] = seven((j) => [
    ...Array.from({ length: 129 }, (_, n) => -n / 3 + Math.sin((n - i) * 0.16) * j),
    ...Array(5).fill(vowel ? 0.12 : 1),
    650,
    1500,
    3200,
    0.1,
    0.4,
    0.5,
    -36,
  ]);
  A.counts[name] = 7;
}
A.effects["after|i|k"] = {
  delta: seven(() => Array.from({ length: 141 }, (_, j) => (j === 135 ? 180 : j === 0 ? 1 : 0))),
};
const P = {
  base: [3, 0],
  modes: { pooled: { knots: Array.from({ length: 13 }, () => [3, 0]) } },
  inflections: {},
};
const rules = { version: 1, hop_ms: 10, U, A, P },
  unit = {
    height: 2,
    level: 3,
    logLength: Math.log(1.2),
    slope: 4,
    bow: 1,
    phraseMs: 1300,
    longMs: 700,
    shortMs: 140,
  };

const vars=[
  ["きょー",["きょ","ー"]],
  ["きょーー",["きょ","ー","ー"]],
  ["きょーーー",["きょ","ー","ー","ー"]],
  ["あーー、きょーー",["あ","ー","ー","きょ","ー","ー"]],
  ["ミューー",["みゅ","ー","ー"]],
];
// Add synthetic targets for m and y; proxy maps my to m.
for (const name of ["m","y"]) {
  U.centres[name]=5; A.targets[name]=A.targets.k; A.counts[name]=7;
}
for(const [text,expected] of vars){
 const x=direct({...fresh(),text},rules,unit,"UP");
 const before=synth(x,"fs");
 const marks=[], names=[];
 for (const e of x.events.filter(z=>z.group>=0 && ["a","i","u","e","o","N"].includes(z.spelling))) {
   const first=x.events.filter(z=>z.focusIndex===e.focusIndex && z.group===e.group)[0];
   const spans=partition(e.lo,e.hi,1+e.long,first.lo);
   for(let i=0;i<spans.length;i++){names.push(i===0?e.kana:"ー");marks.push(spans[i])}
 }
 assert.deepEqual(names,expected);
 assert.equal(marks.length,expected.length);
 let prev=-1;
 for (const [start,centre,end] of marks) {
   assert(start>prev && start<centre && centre<end && end<=x.frames.length);
   prev=centre;
 }
 const after=synth(x,"fs");
 assert.deepEqual(before.bytes,after.bytes);
 assert.deepEqual(before.samples,after.samples);
 console.log(text, JSON.stringify(x.names), "=>", JSON.stringify(names), JSON.stringify(marks), "same FS01+PCM",before.samples.length);
}
assert.throws(()=>partition(0,5,3),/MORA_CLOCK_CAPACITY/);
// Same count is not sufficient.
assert.notDeepEqual(["きょ","ー","ー"],["きゅ","ー","ー"]);
console.log("All candidate clock checks passed; actual production bridge not tested here.");
