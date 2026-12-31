import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { parseSpelling, readEnglish, parseCMU } from "../concepts/genesis/english/words.mjs";
import { trainSpelling } from "../concepts/genesis/english/tour/fit-spelling.mjs";
import { align } from "../concepts/genesis/english/tour/align-letters.mjs";
import { partition } from "../concepts/genesis/english/tour/letters-split.mjs";
import { renderDialogue } from "../concepts/genesis/english/dialogue.mjs";

const toy = {version:"english-spelling-1",rules:{
  z:[["Z",0]], a:{test:"stressToRight",is:true,yes:[["AH0",0]],no:[["AE1",0]]},
  p:[["P",0]],e:[["",0]],x:[["K S",0]],i:[["IH0",0],["IH1",2]],
}};

test("fitting preserves ordered phones and splits related prefix spellings together",()=>{
  const text="zax Z AE1 K S\nzape Z EY1 P\nzaped Z EY1 P T\nzip Z IH1 P\nq AA1 T S\n";
  const entries=parseCMU(text);
  const a=align(entries);
  assert.equal(a.length,4);
  for(const [word,out] of a){
    assert.equal(word.length,out.length);
    assert.deepEqual(out.filter(Boolean).join(" ").split(" "),entries.get(word));
  }
  assert.throws(()=>align(new Map()),/alignable/);
  const sets=Object.values(partition(text));
  assert.equal(sets.find(s=>s.has("zape")),sets.find(s=>s.has("zaped")));
  const rules=trainSpelling(entries);
  assert.equal(rules.aligned,4);
  assert.deepEqual(trainSpelling(entries),rules);
  assert.doesNotThrow(()=>parseSpelling(rules));
});

test("right-to-left stress, silent letters, paired outputs and dictionary priority",()=>{
  const spelling=parseSpelling(toy);
  const [w]=readEnglish("Zaxape",{spelling});
  assert.equal(w.source,"spelling");
  assert.deepEqual(w.phones,["Z","AH0","K","S","AE1","P"]);
  assert.deepEqual(w.letters.map(x=>x.unit),["Z","AH0","K S","AE1","P",""]);
  assert.deepEqual(w.letters[1].tests,[{test:"stressToRight",is:true,actual:true}]);
  assert.equal(spelling("zip").phones.join(" "),"Z IH1 P");
  assert.equal(spelling("zzz"),null);
  assert.equal(spelling("zoo"),null);
  assert.equal(readEnglish("zaxape",{dictionary:new Map([["zaxape",["UW1"]]]),spelling})[0].source,"cmu");
  assert.equal(readEnglish("a",{spelling})[0].source,"lexicon");
  assert.throws(()=>readEnglish("zaxape",{spelling,strict:true}),/Unknown/);
  assert.equal(readEnglish("zaxape")[0].source,"guess");
  const [turn]=renderDialogue([{speaker:"A",text:"Zaxape?"}],{spelling}).turns;
  assert.deepEqual(turn.phones,w.phones);
  assert.deepEqual(turn.words[0].letters,w.letters);
});

test("reject invalid spelling rules, including unused roots and unsupported phones",()=>{
  for(const rules of [{}, {a:[]}, {a:[["ZZZ",0]]}, {z:[["AH0",50]]}, {z:[["K S T",0]]},
    {x:{test:"toString",is:true,yes:[["P",0]],no:[["D",0]]}}, {"a.":[["D",0]]}])
    assert.throws(()=>parseSpelling({...toy,rules}));
  assert.throws(()=>parseSpelling({}),/spelling/);
  assert.throws(()=>readEnglish("Zip",{spelling:toy}),/parsed/);
});

test("the English CLI and shared score both report a learned estimate", t=>{
  const dir=mkdtempSync(join(tmpdir(),"letters-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const model=join(dir,"reader.json"),out=join(dir,"voice");
  writeFileSync(model,JSON.stringify(toy));
  const run=(path,args)=>execFileSync(process.execPath,["concepts/genesis/"+path+"/cli.mjs",...args],
    {encoding:"utf8",stdio:"pipe"});
  const line=JSON.parse(run("english",["Zaxape.","--spelling",model]));
  assert.equal(line.words[0].source,"spelling");
  run("shared",["--neutral","--out",out,"--lang","en","--spelling",model,"--text","Zaxape."]);
  assert.deepEqual(JSON.parse(readFileSync(join(out,"en.json"))).guesses,["Zaxape"]);
});
