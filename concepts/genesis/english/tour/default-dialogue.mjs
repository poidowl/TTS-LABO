// Compare the old player and the current default, with an identical dictionary.
// The script, not the front end of either version, supplies the word reference.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {renderDialogue} from "../dialogue.mjs";
import {parseCMU,parseSpelling} from "../words.mjs";
import {encodeWav} from "../../../../src/wav.mjs";

const [root,old]=process.argv.slice(2);
if (!root || !old) throw Error("Expected STUDY_ROOT EARLIER_TREE");
const read=file=>readFileSync(join(root,file));
const script=read("default-scenes.json");
assert.equal(createHash("sha256").update(script).digest("hex"),
  "87018cea9410b1333ad794db3c6ca54a8880daeaa6c738cd26586d4e5b0422a8");
const scenes=JSON.parse(script);
const earlier=file=>import(pathToFileURL(join(old,"concepts/genesis/english",file)));
const before=await earlier("dialogue.mjs");
const oldWords=await earlier("words.mjs");
const dict=read("cmudict.dict").toString("utf8");
const original={dictionary:oldWords.parseCMU(dict),acted:true};
const current={dictionary:parseCMU(dict),spelling:parseSpelling(JSON.parse(read("reader-all.json"))),
  contrast:JSON.parse(read("contrast.json")),acted:true};
const folder=join(root,"default-pairs");
mkdirSync(folder,{mode:0o700});
const rows=[];
for (const {id,lines,order} of scenes) {
  const row={id};
  for (const side of order) {
    const {audio,sampleRate,turns}=side==="a" ?
      before.renderDialogue(lines,original) : renderDialogue(lines,current);
    assert.equal(sampleRate,48000);
    assert.deepEqual(turns.map(({text,speaker})=>({speaker,text})),lines);
    assert(audio.every(x=>Number.isFinite(x) && Math.abs(x)<1));
    row[side]=turns.map(t=>({startMs:t.startMs,endMs:t.endMs,cue:t.cue,
      phones:t.phones,focused:t.focusWord,words:t.words.map(w=>[w.word,w.source])}));
    writeFileSync(join(folder,id+"-"+side+".wav"),encodeWav(audio,sampleRate),{flag:"wx",mode:0o600});
  }
  rows.push(row);
  if (rows.length%8===0) console.log(rows.length,"pairs");
}
writeFileSync(join(root,"default-meta.json"),JSON.stringify(rows)+"\n",{flag:"wx",mode:0o600});
