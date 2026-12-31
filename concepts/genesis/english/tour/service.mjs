// The external dialogues stay private. Store the timing of each phone and
// the visible words so the two acoustic conditions can be compared directly.
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {join} from "node:path";
import {parseCMU,parseSpelling} from "../words.mjs";
import {renderDialogue} from "../dialogue.mjs";
import {encodeWav} from "../../../../src/wav.mjs";
const [root]=process.argv.slice(2);
const read=file=>readFileSync(join(root,file),"utf8");
const json=file=>JSON.parse(read(file));
const dictionary=parseCMU(read("cmudict.dict"));
const spelling=parseSpelling(json("reader-all.json"));
const scenes=json("service.json");
const out=join(root,"service");
mkdirSync(out,{mode:0o700});
for (const variant of ["contrast","contour"]) {
  const folder=join(out,variant);
  mkdirSync(folder,{mode:0o700});
  const contrast=json(variant+".json");
  for (const {id,lines} of scenes) {
    if (!/^\d{1,2}_\d{5}$/.test(id)) throw Error("Bad scene ID");
    const {audio,sampleRate,turns}=renderDialogue(lines,{dictionary,acted:true,contrast,spelling});
    if (!audio.every(x=>Number.isFinite(x) && Math.abs(x)<1)) throw Error("Bad PCM level");
    const spoken=turns.flatMap(t=>t.words.flatMap(w=>w.spoken ?? [w.word])).join(" ");
    const timing=turns.map(t=>t.words.map(w=>[w.word,w.source,w.timing.map(e=>[e.phone,e.startMs,e.endMs])]));
    for (const [ext,data] of [["json",JSON.stringify({lines,spoken,timing})],["wav",encodeWav(audio,sampleRate)]])
      writeFileSync(join(folder,id+"."+ext),data,{mode:0o600,flag:"wx"});
    console.log(variant,id,audio.length/sampleRate);
  }
}
