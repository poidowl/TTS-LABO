// Closed-loop experiment on an analytic voice. Every WAV, measurement
// and fitted profile is temporary unless the caller retains the workspace.
import {mkdirSync,writeFileSync,readFileSync,realpathSync,existsSync} from "node:fs";
import {resolve,dirname,join} from "node:path";
import {fileURLToPath} from "node:url";
import {execFileSync} from "node:child_process";
import {deepStrictEqual} from "node:assert";
import {languages,samples} from "./languages.mjs";
import {neutral,fitSpeaker} from "./profile.mjs";
import {exampleSpeaker,speak} from "./voice.mjs";

const second = {ja:"あしたも、またあいましょう。",en:"Thank you. See you tomorrow.",
  es:"Gracias. Hasta mañana.",ca:"Gràcies. Fins demà."};
const previous = {ja:"ca",en:"ja",es:"en",ca:"es"};
const here = dirname(fileURLToPath(import.meta.url));
const python = process.env.PYTHON || "python3";
if (process.argv.length < 3 || process.argv.length > 4 ||
    !["A","B"].includes(process.argv[3] ?? "A")) throw Error("Pass a new directory outside Git and optionally A or B");
const root = resolve(process.argv[2]);
for (let dir=realpathSync(dirname(root));;dir=dirname(dir)) {
  if (existsSync(join(dir,".git")) || ["HEAD","objects","refs"].every(n=>existsSync(join(dir,n))))
    throw Error("Choose a location outside Git");
  if (dirname(dir)===dir) break;
}
mkdirSync(root,{mode:0o700});
const save = (path,v) => writeFileSync(path,Buffer.isBuffer(v) ? v : JSON.stringify(v,null,2)+"\n",
  {mode:0o600,flag:"wx"});
const read = path => JSON.parse(readFileSync(path,"utf8"));
function utter(folder,lang,text,profile) {
  const base=join(root,folder,lang);
  mkdirSync(dirname(base),{recursive:true,mode:0o700});
  const {trace,bytes}=speak(lang,text,profile);
  save(base+".wav",bytes);
  save(base+".json",trace);
  return trace;
}
function pass(name,profiles) {
  for (const lang of languages) utter(name,lang,samples[lang],profiles[lang]);
  const out=join(root,name+"-laws");
  execFileSync(python,["-B",join(here,"loopback.py"),join(root,name),out],{stdio:"inherit"});
  return Object.fromEntries(languages.map(l=>[l,read(join(out,l+".laws.json"))]));
}
const same = profile => Object.fromEntries(languages.map(l=>[l,profile]));
const rmse = (a,b) => Math.sqrt(a.reduce((s,x,i)=>s+(x-b[i])**2,0)/a.length);
// B deliberately reverses the tilt and moves the register in the other
// direction. It has no shared fitted coefficients with the default fixture.
const truth=process.argv[3]==="B" ? {colour:[-2,1.5,.6,-.25,.2,-.7],
  air:[0,-.07,.12,-.05,0],baseHz:252} : exampleSpeaker().profile;
const source=pass("spoken",same(truth));
const baseline=pass("baseline",same(neutral()));
const recovered={}, report={truth,fit:{},test:second};
const calibration=Object.fromEntries(languages.map(lang=>{
  const registered=fitSpeaker([{lang,laws:source[lang],registerControl:baseline[lang]}]).profile;
  if (registered.baseHz==null) throw Error("Missing matched register");
  return [lang,{...neutral(),baseHz:registered.baseHz}];
}));
// The second calibration uses the estimate only. Ground truth is inaccessible
// to both fits. Keep exact pre-encoder timing and excitation-state labels.
const match=pass("matched",calibration);
for (const lang of languages) {
  const entry={lang,laws:source[lang]}, fit={};
  for (const [method,opts] of Object.entries({
    analytic:{}, paired:{control:baseline[lang],registerControl:baseline[lang]},
    matched:{control:match[lang],registerControl:baseline[lang]},
  })) {
    const {profile,audit,limited}=fitSpeaker([{...entry,...opts}]);
    fit[method]={profile,classes:audit[0].classes,used:audit[0].used,limited,
      colourRmse:rmse(profile.colour,truth.colour),airRmse:rmse(profile.air,truth.air)};
    if (method==="matched") recovered[lang]=profile;
  }
  report.fit[lang]=fit;
}
for (const dest of languages) {
  const text=second[dest];
  const target=utter("target",dest,text,truth);
  for (const src of languages) {
    const trace=utter(src+"/estimate",dest,text,recovered[src]);
    const control=utter(src+"/register",dest,text,calibration[src]);
    // Ablations keep the estimated register, plan and renderer identical.
    const colour=utter(src+"/colour",dest,text,{...recovered[src],air:neutral().air});
    const reversed=utter(src+"/reversed",dest,text,{...recovered[src],
      colour:recovered[src].colour.map(v=>-v)});
    for (const x of [trace,control,colour,reversed]) deepStrictEqual(x.events,target.events);
    if (src===previous[dest]) for (const [from,to] of [["estimate","recovered"],["register","control"]]) {
      mkdirSync(join(root,to),{recursive:true,mode:0o700});
      for (const ext of ["wav","json"]) {
        const file=dest+"."+ext;
        save(join(root,to,file),readFileSync(join(root,src,from,file)));
      }
    }
  }
}
report.pcm=JSON.parse(execFileSync(python,["-B",join(here,"bands.py"),root],{encoding:"utf8"}));
save(join(root,"report.json"),report);
console.log(JSON.stringify(report));
