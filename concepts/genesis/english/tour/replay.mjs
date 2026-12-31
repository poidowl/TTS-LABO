// Re-render a saved Genesis Radio speech plan without a browser.
import {readFileSync,writeFileSync} from "node:fs";
import {parseArgs} from "node:util";
import {parseCMU,parseSpelling} from "../words.mjs";
import {replayDialogue} from "../dialogue.mjs";
import {encodeWav} from "../../../../src/wav.mjs";

const read = file => readFileSync(file,"utf8");
const json = file => JSON.parse(read(file));
try {
  const path={type:"string"};
  const {values:v,positionals}=parseArgs({allowPositionals:true,
    options:{dict:path,spelling:path,contrast:path,contour:path,rhythm:path}});
  if (positionals.length!==2 || !v.dict)
    throw Error("Usage: node replay.mjs plan.json new.wav --dict cmudict.dict [--spelling file] [--contrast file] [--contour file] [--rhythm file]");
  const [plan,out]=positionals;
  const {audio,sampleRate,turns}=replayDialogue(json(plan),{
    dictionary:parseCMU(read(v.dict)),
    spelling:v.spelling ? parseSpelling(json(v.spelling)) : undefined,
    contrast:v.contrast ? json(v.contrast) : undefined,
    contour:v.contour ? json(v.contour) : undefined,
    rhythm:v.rhythm ? json(v.rhythm) : undefined,
  });
  writeFileSync(out,encodeWav(audio,sampleRate),{mode:0o600,flag:"wx"});
  console.log(turns.length,"lines,",audio.length/sampleRate,"seconds");
} catch (error) {
  console.error(error.message);
  process.exitCode=1;
}
