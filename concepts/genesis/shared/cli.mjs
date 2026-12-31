#!/usr/bin/env node
import {parseCMU,parseSpelling} from "../english/words.mjs";
import {parseArgs} from "node:util";
import {existsSync, statSync, mkdirSync, readFileSync, writeFileSync, realpathSync} from "node:fs";
import {dirname, resolve, join} from "node:path";
import {languages, samples} from "./languages.mjs";
import {fitSpeaker, validate, neutral} from "./profile.mjs";
import {exampleSpeaker, speak} from "./voice.mjs";

const load = path => JSON.parse(readFileSync(path,"utf8"));
const write = (path,data) => writeFileSync(path,data,{flag:"wx",mode:0o600});
function parse(entries) {
  const files = new Map();
  for (const item of entries ?? []) {
    const m = /^(ja|en|es|ca)=(.+)$/.exec(item);
    if (!m || files.has(m[1])) throw Error("Specify each source once as lang=path");
    files.set(m[1],load(m[2]));
  }
  return files;
}
function run() {
  const {values:v} = parseArgs({options:{
    dict:{type:"string"}, spelling:{type:"string"}, rhythm:{type:"string"}, movement:{type:"string"}, contrast:{type:"string"}, linking:{type:"boolean"},
    demo:{type:"boolean"}, neutral:{type:"boolean"}, voice:{type:"string"},
    source:{type:"string",multiple:true}, control:{type:"string",multiple:true},
    baseline:{type:"string",multiple:true}, lang:{type:"string"},text:{type:"string"},out:{type:"string"},"keep-tempo":{type:"boolean"}, help:{type:"boolean"},
  }});
  if (v.help) return console.log(
    "node concepts/genesis/shared/cli.mjs --demo --out /private/new-directory\n"+
    "Choose one of --demo | --neutral | --voice voice.json | --source lang=file [--source lang=file ...]\n"+
    "Optional --control lang=file --baseline lang=file for the same language, --lang ja|en|es|ca [--text sentence]\nEnglish only: --dict cmudict.dict --spelling rules.json --rhythm file [--keep-tempo] --movement file --contrast file --linking");
  if ([v.demo,v.neutral,v.voice,v.source].filter(x => x !== undefined).length !== 1 ||
      !v.out || (v.control && !v.source) || (v.text !== undefined && !v.lang) ||
      (v.lang !== undefined && !languages.includes(v.lang))) throw Error("Invalid arguments. See --help");
  const out = resolve(v.out);
  if (existsSync(out)) throw Error("Use a new output directory");
  for (let dir=realpathSync(dirname(out));;dir=dirname(dir)) {
    const git = join(dir,".git");
    if (statSync(git,{throwIfNoEntry:false})?.isFile() || existsSync(join(git,"HEAD")) ||
        ["HEAD","objects","refs"].every(n=>existsSync(join(dir,n))))
      throw Error("Keep outputs outside Git");
    if (dirname(dir) === dir) break;
  }
  const sources = parse(v.source), controls = parse(v.control), bases = parse(v.baseline);
  for (const key of [...controls.keys(), ...bases.keys()]) if (!sources.has(key)) throw Error("Unpaired control");
  const {profile,...audit} = v.demo ? exampleSpeaker()
    : v.neutral ? {profile:neutral()} : v.voice ? {profile:validate(load(v.voice))}
    : fitSpeaker(Array.from(sources,([lang,laws])=>({lang,laws,control:controls.get(lang),registerControl:bases.get(lang)})));
  const options = {};
  for (const key of ["rhythm","movement","contrast"]) if (v[key] !== undefined) options[key] = load(v[key]);
  if (v.linking) options.linking=true;
  if (v["keep-tempo"]) options.keepTempo = true;
  if (v.spelling !== undefined) options.spelling = parseSpelling(load(v.spelling));
  if (v.dict !== undefined) options.dictionary = parseCMU(readFileSync(v.dict,"utf8"));
  const results = (v.lang ? [v.lang] : languages).map(lang => speak(lang,v.text ?? samples[lang],profile,options));
  mkdirSync(out,{mode:0o700});
  const json = (name,data) => write(join(out,name+".json"),JSON.stringify(data,null,2)+"\n");
  json("voice",profile);
  json("audit",audit);
  for (const {bytes,trace} of results) {
    write(join(out,trace.lang+".wav"),bytes);
    json(trace.lang,trace);
    const {lang,frames,clipped,guesses,usedFallback} = trace;
    console.log(JSON.stringify({lang,frames,clipped,guesses:guesses.length,usedFallback}));
  }
}
try {run();} catch(e) { console.error(e.message); process.exitCode=1; }
