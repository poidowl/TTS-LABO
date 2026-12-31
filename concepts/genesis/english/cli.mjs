#!/usr/bin/env node
import {readFileSync,writeFileSync} from "node:fs";
import {parseArgs} from "node:util";
import {resolve} from "node:path";
import {encodeWav} from "../../../src/wav.mjs";
import {parseCMU,parseSpelling} from "./words.mjs";
import {speakEnglish} from "./speak.mjs";

const spec = { linking:{type:"boolean"}, pause:{type:"string",multiple:true}, strict:{type:"boolean"}, "keep-tempo":{type:"boolean"}, help:{type:"boolean"} };
for (const key of ["style","focus","ending","phrasing","dict","spelling","laws","rhythm","movement","contrast","speed","pitch","range","tract","wav","fs01","trace"])
  spec[key] = {type:"string"};
try {
  const {values:v,positionals} = parseArgs({options:spec,allowPositionals:true});
  if (v.help) {
    console.log('node concepts/genesis/english/cli.mjs "Hello, world." --wav hello.wav\n' +
      'Use - for stdin. Optional --fs01 file.koe --trace plan.json --dict cmudict.dict --spelling rules.json --strict\n' +
      '--pitch 165 --range 1 --speed 1 --tract 1 [--laws speaker.laws.json | --movement file] [--contrast file] [--linking] [--rhythm file [--keep-tempo]]\n' +
      '--style plain|conversational|lively|reflective --ending auto|rise|fall|level|fall-rise\n' +
      '--focus auto|none|N --phrasing auto|punctuation --pause N=MS (repeatable, 1-based words)\n' +
      'No output paths prints the score on stdout. Existing files are never overwritten.');
  } else {
    if (positionals.length!==1) throw Error("Pass one quoted sentence or - for stdin. See --help.");
    const options = {strict:v.strict,style:v.style,ending:v.ending,phrasing:v.phrasing};
    if (v.focus!==undefined)
      options.focus=/^[1-9]\d*$/.test(v.focus) ? Number(v.focus)-1 : v.focus;
    options.pauses=(v.pause??[]).map(value=>{
      const m=/^([1-9]\d*)=(\d+)$/.exec(value);
      if(!m) throw Error("Expected --pause N=MS");
      return {after:Number(m[1])-1,ms:Number(m[2])};
    });
    if (v.linking) options.linking=true;
    if (v["keep-tempo"]) options.keepTempo = true;
    if (v.spelling!==undefined) options.spelling=parseSpelling(JSON.parse(readFileSync(v.spelling,"utf8")));
    if (v.dict!==undefined) options.dictionary = parseCMU(readFileSync(v.dict,"utf8"));
    for (const key of ["laws","movement","contrast","rhythm"]) if (v[key]!==undefined) options[key] = JSON.parse(readFileSync(v[key],"utf8"));
    for (const key of ["pitch","range","speed","tract"]) if (v[key]!==undefined) options[key]=Number(v[key]);
    const line=positionals[0]==="-" ? readFileSync(0,"utf8") : positionals[0];
    const {audio,fs01,sampleRate,...trace}=speakEnglish(line,options);
    const paths = ["wav","fs01","trace"].filter(k=>v[k]!==undefined);
    if(new Set(paths.map(k=>resolve(v[k]))).size !== paths.length) throw Error("Output paths must differ");
    const json = JSON.stringify({...trace,sampleRate,hopMs:10,samples:audio.length},null,2)+"\n";
    if (!paths.length) process.stdout.write(json);
    const data={wav:encodeWav(audio,sampleRate),fs01,trace:json};
    for (const k of paths) writeFileSync(v[k],data[k],{flag:"wx",mode:0o600});
    const unknown=trace.words.filter(w=>["guess","spelling"].includes(w.source)).map(w=>w.word);
    if(unknown.length) console.error("Estimated pronunciation:",unknown.join(", "));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode=1;
}
