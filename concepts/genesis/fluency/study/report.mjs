// Bundle the full precision D track for two public examples. No private audio.
import { readFileSync, writeFileSync } from "node:fs";
import { compare } from "../compare.mjs";
import { kinematics } from "../witness.mjs";

const [path, target] = process.argv.slice(2);
const cases = readFileSync(path,"utf8").trim().split("\n").map(s=>JSON.parse(s)).filter(r=>r.text);
if (cases.length !== 40 || cases.some(row=>!row.a || !row.v)) throw Error("Run bench.mjs --rows --motion first");
const examples = ["おかえり","Are you on your way home?"].map(text => {
  const {lang}=cases.find(r=>r.text===text);
  const {original,guarded}=compare(text,{lang});
  const d = take=>take.measured.trajectory.map(t=>t.d);
  return {text,tracks:[d(original),d(guarded)],phones:original.trace.events.map(e=>[e.lo,e.hi,e.phone])};
});
const changes = cases.map(r=>[r.text,r.lang,...["v","a"].map(k=>100*(r[k].rms[2]/r[k].rms[0]-1))]);
const template = readFileSync(new URL("report.html",import.meta.url),"utf8");
const data = JSON.stringify({examples,changes}).replaceAll("<","\\u003c");
writeFileSync(target,template.replace("/*DATA*/",()=>data).replace("/*FUNCTION*/",()=>kinematics.toString()),{flag:"wx"});
