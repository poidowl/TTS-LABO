import {readFileSync, writeFileSync} from "node:fs";
import {basename, join} from "node:path";
import {pathToFileURL} from "node:url";
import {parseCMU} from "../words.mjs";
import {planEnglish} from "../prosody.mjs";
import {exampleSpeaker, speak} from "../../shared/voice.mjs";

const path = process.argv[2], train = basename(path)==="train";
const texts = JSON.parse(readFileSync(0,"utf8"));
const dictionary = parseCMU(readFileSync(join(path,"..","cmudict.dict"),"utf8"));
const laws = train ? null : JSON.parse(readFileSync(join(path,"..","slt.laws.json"),"utf8"));
const {profile} = exampleSpeaker();
const results = {};
const baseline = basename(path)==="test"
  ? await import(pathToFileURL(join(path,"..","baseline/concepts/genesis/shared/voice.mjs"))) : null;
const speech = events => events.filter(e=>e.phone!=="SIL");
const phone = e=>e.phone+(e.stress??"");
const lengths = events => events.map(e=>(e.hi-e.lo)*10);
const sum = arr=>arr.reduce((s,v)=>s+v,0);
for (const [index,[name,text]] of Object.entries(texts).entries()) {
  const plain = planEnglish(text,{dictionary,pitch:220});
  const events = speech(plain.events), phones = events.map(phone);
  const rec = results[name] = {phones};
  if (train) continue;
  const timed = speech(planEnglish(text,{dictionary,pitch:220,rhythm:laws}).events);
  if (timed.map(phone).join()!==phones.join()) throw Error("Changed phones");
  const speed = sum(lengths(events))/sum(lengths(timed));
  const variants = {plain:{}, uniform:{speed}, rhythm:{rhythm:laws}, movement:{movement:laws},
                    both:{rhythm:laws,movement:laws}, relative:{rhythm:laws,keepTempo:true},
                    transfer:{rhythm:laws,keepTempo:true,movement:laws}};
  rec.guesses = plain.words.filter(w=>w.source==="guess").length;
  for (const [id,opts] of Object.entries(variants)) {
    if (index < (basename(path)==="test" ? 20 : 4)) {
      const {bytes,trace} = speak("en",text,profile,{dictionary,...opts});
      if (speech(trace.events).map(e=>e.phone).join()!==phones.join()) throw Error("Changed voice plan");
      rec[id] = lengths(speech(trace.events));
      writeFileSync(join(path,name+"-"+id+".wav"),bytes,{flag:"wx",mode:0o600});
    } else {
      rec[id] = lengths(speech(planEnglish(text,{dictionary,pitch:220,...opts}).events));
    }
  }
  if (baseline && index<20) {
    for (const [key,fn] of [["oldGuess",baseline.speak],["newGuess",speak]]) {
      const {bytes} = fn("en",text,profile);
      writeFileSync(join(path,name+"-"+key+".wav"),bytes,{flag:"wx",mode:0o600});
    }
  }
  if (sum(rec.relative)!==sum(rec.plain)) throw Error("Changed duration");
}
console.log(JSON.stringify(results));
