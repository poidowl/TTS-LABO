// A single readback path for an archived and a working Genesis checkout.
// No transcript hints to recognizers. All references belong to the evaluator.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
const [mode,checkout,folder,group,condition="original"] = process.argv.slice(2);
const root=resolve(folder);
const use=rel=>import(pathToFileURL(resolve(checkout,rel)));
const en="concepts/genesis/english/";
const {parseCMU,parseSpelling}=await use(en+"words.mjs");
const {planEnglish}=await use(en+"prosody.mjs");
const {speakEnglish}=await use(en+"speak.mjs");
const {encodeWav}=await use("src/wav.mjs");
const read=name=>readFileSync(join(root,name),"utf8");
const json=name=>JSON.parse(read(name));
const dictionary=parseCMU(read("cmudict.dict"));
const prompts=Object.entries(json(group+".json"));
if (mode==="phones") {
  const items=prompts.map(([id,text])=>[id,planEnglish(text,{dictionary}).events
    .filter(e=>e.phone!=="SIL").map(e=>e.phone+(e.stress??""))]);
  process.stdout.write(JSON.stringify(Object.fromEntries(items)));
} else if (mode==="render") {
  const dir=join(root,"takes",group,condition);
  mkdirSync(dir,{recursive:true,mode:0o700});
  const profiles=[{pitch:202,tract:1.055,range:1.05},{pitch:145,tract:0.95,range:0.92}];
  const options={dictionary,style:"conversational"};
  if (condition!=="original") {
    options.spelling=parseSpelling(json("reader-all.json"));
    if (condition!=="front") options.contrast=json(condition==="contour" ? "contour.json":"contrast.json");
    if (group==="stops") {
      if (!["fixed","release"].includes(condition)) throw Error("Expected fixed or release");
      options.rhythm=json(condition==="release" ? "landmarks/clock.json" : "clocks/clock-12.json");
      options.keepTempo=true;
    } else if (condition==="clock" || condition==="fixed") {
      if (group!=="tempo") throw Error("Use the separate tempo group for measured clocks");
      options.rhythm=json("clocks/clock-12.json");
      options.keepTempo=condition==="fixed";
    } else if (!["front","contrast","contour"].includes(condition)) throw Error("Unknown condition");
  }
  for (const [index,[id,text]] of prompts.entries()) {
    if (!/^arctic_[ab]\d{4}$/.test(id)) throw Error("Not an ARCTIC prompt");
    const voice=(index+Number(group==="replicate"))%2;
    const {audio,peak,sampleRate,events,words,fs01}=speakEnglish(text,{...profiles[voice],...options});
    const wav=encodeWav(audio,sampleRate);
    const hash=data=>createHash("sha256").update(data).digest("hex");
    const meta={id,text,voice,peak,ms:audio.length/48,hash:hash(wav),fs01:hash(fs01),
      estimates:words.filter(w=>["spelling","guess"].includes(w.source)).map(w=>w.word),
      phones:events.filter(e=>e.phone!=="SIL").map(e=>[e.phone+(e.stress??""),e.lo,e.hi,e.wordIndex])};
    if (group==="stops") meta.releases=events.filter(e=>e.rhythm?.release).map(e=>
      ({phone:e.phone,wordIndex:e.wordIndex,hi:e.hi,...e.rhythm.release}));
    for (const [ext,data] of [["json",JSON.stringify(meta)],["wav",wav]])
      writeFileSync(join(dir,id+"."+ext),data,{flag:"wx",mode:0o600});
  }
} else throw Error("Expected phones or render");
