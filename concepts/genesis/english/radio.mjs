#!/usr/bin/env node
// Produce matching audio, subtitles and editable Genesis Radio plans in one pass.
import {readFileSync,mkdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {parseArgs} from "node:util";
import {encodeWav} from "../../../src/wav.mjs";
import {renderDialogue} from "./dialogue.mjs";
import {parseConversation,subtitles,speechPlan} from "./radio-script.mjs";
import {parseCMU,parseSpelling} from "./words.mjs";

const path={type:"string"}, flag={type:"boolean"};
const usage=`node radio.mjs script.txt NEW_DIRECTORY [--plain] [--strict] [--linking]
  [--dict cmudict.dict] [--spelling table.json] [--contrast tone.json]
  [--rhythm timing.json [--keep-tempo]]
Use - for standard input. Start each English line with A: or B:.
Writes dialogue.wav, dialogue.srt and dialogue.json in a new folder.`;
try {
  const {values:v,positionals}=parseArgs({allowPositionals:true,options:{
    help:flag,plain:flag,linking:flag,strict:flag,dict:path,spelling:path,contrast:path,rhythm:path,"keep-tempo":flag}});
  if (v.help) console.log(usage);
  else {
    if (positionals.length!==2) throw Error(usage);
    if (v["keep-tempo"] && !v.rhythm) throw Error("--keep-tempo requires --rhythm");
    const [script,out]=positionals;
    const read=f=>readFileSync(f,"utf8");
    const table=f=>f===undefined ? undefined : JSON.parse(read(f));
    const lines=parseConversation(read(script==="-" ? 0 : script));
    const dictionary=v.dict===undefined ? undefined : parseCMU(read(v.dict));
    const spelling=v.spelling===undefined ? undefined : parseSpelling(table(v.spelling));
    const contrast=table(v.contrast), rhythm=table(v.rhythm), keepTempo=!!v["keep-tempo"];
    const acted=!v.plain, linking=!!v.linking;
    const {audio,sampleRate,turns}=renderDialogue(lines,{
      dictionary,spelling,contrast,rhythm,keepTempo,acted,linking,strict:v.strict});
    const plan=speechPlan(lines,turns,{acted,linking,useContrast:!!contrast,motion:!!contrast?.contour,
      pace:rhythm ? keepTempo ? "fixed" : "clock" : "plain"});
    const srt=subtitles(turns), wav=encodeWav(audio,sampleRate);
    mkdirSync(out,{mode:0o700});
    for (const [ext,content] of Object.entries({wav,srt,json:plan}))
      writeFileSync(join(out,"dialogue."+ext),content,{mode:0o600,flag:"wx"});
    const guesses=turns.flatMap(t=>t.words.filter(w=>["guess","spelling"].includes(w.source)).map(w=>w.word));
    if (guesses.length) console.error("Estimated pronunciation:",guesses.join(", "));
    console.log(turns.length,"lines,",audio.length/sampleRate,"seconds");
  }
} catch (e) {
  console.error(e.message);
  process.exitCode=1;
}
