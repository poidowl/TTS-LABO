#!/usr/bin/env node
import {readFileSync,writeFileSync} from "node:fs";
import {parseArgs} from "node:util";
import {resolve} from "node:path";
import {encodeWav} from "../../../src/wav.mjs";
import {parseCMU} from "./words.mjs";
import {speakEnglish} from "./speak.mjs";

const spec = { strict:{type:"boolean"}, help:{type:"boolean"} };
for (const key of ["dict","laws","speed","pitch","range","tract","wav","fs01","trace"])
  spec[key] = {type:"string"};
try {
  const {values:v,positionals} = parseArgs({options:spec,allowPositionals:true});
  if (v.help) {
    console.log('node concepts/genesis/english/cli.mjs "Hello, world." --wav hello.wav\n' +
      'Use - for stdin. Optional --fs01 file.koe --trace plan.json --dict cmudict.dict --strict\n' +
      '--pitch 165 --range 1 --speed 1 --tract 1 --laws speaker.laws.json\n' +
      'No output paths prints the score on stdout. Existing files are never overwritten.');
  } else {
    if (positionals.length!==1) throw Error("Pass one quoted sentence or - for stdin. See --help.");
    const options = {strict:v.strict};
    if (v.dict!==undefined) options.dictionary = parseCMU(readFileSync(v.dict,"utf8"));
    if (v.laws!==undefined) options.laws = JSON.parse(readFileSync(v.laws,"utf8"));
    for (const key of ["pitch","range","speed","tract"]) if (v[key]!==undefined) options[key]=Number(v[key]);
    const line=positionals[0]==="-" ? readFileSync(0,"utf8") : positionals[0];
    const {audio,fs01,sampleRate,...trace}=speakEnglish(line,options);
    const paths = ["wav","fs01","trace"].filter(k=>v[k]!==undefined);
    if(new Set(paths.map(k=>resolve(v[k]))).size !== paths.length) throw Error("Output paths must differ");
    const json = JSON.stringify({...trace,sampleRate,hopMs:10,samples:audio.length},null,2)+"\n";
    if (!paths.length) process.stdout.write(json);
    const data={wav:encodeWav(audio,sampleRate),fs01,trace:json};
    for (const k of paths) writeFileSync(v[k],data[k],{flag:"wx",mode:0o600});
    const unknown=trace.words.filter(w=>w.source==="guess").map(w=>w.word);
    if(unknown.length) console.error("Estimated pronunciation:",unknown.join(", "));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode=1;
}
