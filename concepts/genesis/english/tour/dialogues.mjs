// Render the same scripts in both conditions before running the independent ASR.
import {mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {parseCMU,parseSpelling} from "../words.mjs";
import {scenes} from "../scenes.mjs";
import {renderDialogue} from "../dialogue.mjs";
import {encodeWav} from "../../../../src/wav.mjs";
import {deepStrictEqual} from "node:assert";

const [dict,out,table,reader] = process.argv.slice(2);
if (!dict || !out) throw Error("Expected cmudict.dict and a new directory");
const dictionary = parseCMU(readFileSync(dict,"utf8"));
const contrast=table ? JSON.parse(readFileSync(table,"utf8")) : undefined;
const spelling=reader ? parseSpelling(JSON.parse(readFileSync(reader,"utf8"))) : undefined;
mkdirSync(out,{mode:0o700});
const write = (name,data)=>writeFileSync(join(out,name),data,{mode:0o600,flag:"wx"});
const manifest = [];
for (const {id,lines} of scenes) {
  const item={id,text:lines.map(l=>l.text).join(" ")};
  let phones;
  for (const acted of [false,true]) {
    const key = acted ? "acted":"plain";
    const {audio,sampleRate,turns} = renderDialogue(lines,{dictionary,acted,strict:true,contrast,spelling});
    const sequence=turns.map(t=>t.phones);
    item.spoken=turns.flatMap(t=>t.words.flatMap(w=>w.spoken??[w.word])).join(" ");
    if (acted) deepStrictEqual(sequence,phones);
    phones=sequence;
    if (!audio.every(x=>Number.isFinite(x) && Math.abs(x)<1)) throw Error("Bad PCM level");
    item[key]=id+"-"+key+".wav";
    write(item[key],encodeWav(audio,sampleRate));
    write(id+"-"+key+".json",JSON.stringify(turns,null,2));
  }
  manifest.push(item);
  console.log(id, lines.length);
}
write("manifest.json",JSON.stringify(manifest,null,2));
