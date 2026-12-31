// Match the 15 reader pairs to the annotation IDs in homographs.py.
// A reduced vowel variant with the same stress may name the same reading.
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {join} from "node:path";
import {readingOptions} from "../context.mjs";
const [tree,file]=process.argv.slice(2);
const {parseCMU,readEnglish}=await import(pathToFileURL(join(tree,"concepts/genesis/english/words.mjs")));
const dictionary=parseCMU(readFileSync(file,"utf8"));
const variants=new Map([
  ["record R AH0 K AO1 R D",1],
  ["present P R IY0 Z EH1 N T",1],
  ["object AA1 B JH EH0 K T",0],
  ["project P R AA1 JH EH0 K T",0],
]);
const data=JSON.parse(readFileSync(0,"utf8"));
const choices=data.map(([left,word,right])=>{
  // Count occurrences in the cleaned prefix rather than re-tokenizing
  // the reader's output. This works when other words repeat or contain dots.
  const key=word.toLowerCase();
  const previous=(left.match(/[a-zA-Z]+(?:['’][a-zA-Z]+)*/gu)??[]).filter(w=>w.toLowerCase()===key).length;
  const text=[left,word,right].join(" ");
  const token=readEnglish(text,{dictionary}).filter(w=>w.word.toLowerCase()===key)[previous];
  if(!token) throw Error("Target not found "+word);
  const pp=token.phones.join(" ");
  const choice=variants.get(key+" "+pp) ?? readingOptions(key).indexOf(pp);
  if(choice<0) throw Error("Unmapped "+key+" "+pp);
  return {choice,source:token.source,cue:token.cue};
});
console.log(JSON.stringify(choices));
