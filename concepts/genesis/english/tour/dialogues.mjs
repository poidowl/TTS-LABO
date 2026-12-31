// Render the same scripts in both conditions before running the independent ASR.
import {mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {parseCMU} from "../words.mjs";
import {scenes} from "../scenes.mjs";
import {renderDialogue} from "../dialogue.mjs";
import {encodeWav} from "../../../../src/wav.mjs";
import {deepStrictEqual} from "node:assert";

const [dict,out] = process.argv.slice(2);
if (!dict || !out) throw Error("Expected cmudict.dict and a new directory");
const dictionary = parseCMU(readFileSync(dict,"utf8"));
mkdirSync(out,{mode:0o700});
const write = (name,data)=>writeFileSync(join(out,name),data,{mode:0o600,flag:"wx"});
const manifest = [];
for (const {id,lines} of scenes) {
  const item={id,text:lines.map(l=>l.text).join(" ")};
  let phones;
  for (const acted of [false,true]) {
    const key = acted ? "acted":"plain";
    const {audio,sampleRate,turns} = renderDialogue(lines,{dictionary,acted,strict:true});
    const sequence=turns.map(t=>t.phones);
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
