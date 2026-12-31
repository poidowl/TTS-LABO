// Lock plans and their estimated lengths before reading any evaluation labels.
import {readFileSync} from "node:fs";
import {parseCMU} from "../words.mjs";
import {planEnglish} from "../prosody.mjs";
const [dict,...tables]=process.argv.slice(2);
const dictionary=parseCMU(readFileSync(dict,"utf8"));
const prompt=JSON.parse(readFileSync(0,"utf8"));
const profiles=tables.map(p=>JSON.parse(readFileSync(p,"utf8")));
const results={};
for (const [id,text] of Object.entries(prompt)) {
  const predict=options=>planEnglish(text,{dictionary,...options}).events.filter(e=>e.phone!=="SIL");
  const plan=predict({});
  const names=ev=>ev.map(e=>e.phone+(e.stress??"")).join(" ");
  const lengths=events=>{
    if (names(plan)!==names(events)) throw Error("Phones changed");
    return events.map(e=>10*(e.hi-e.lo));
  };
  const estimates={plain:lengths(plan)};
  for (const rhythm of profiles) {
    const key=rhythm.version==="en-clock-1" ? Object.keys(rhythm.terms).length : "median";
    if (Object.hasOwn(estimates,key)) throw Error("Repeated clock name");
    estimates[key]=lengths(predict({rhythm}));
    estimates[key+"-fixed"]=lengths(predict({rhythm,keepTempo:true}));
  }
  results[id]={plan:plan.map(({phone,stress,wordIndex,reduced,lo,hi})=>
    ({phone,stress,wordIndex,reduced,lo,hi})), estimates};
}
process.stdout.write(JSON.stringify(results));
