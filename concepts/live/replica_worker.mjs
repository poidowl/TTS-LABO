// Deterministic worker. Only fixed reading IDs cross the boundary.
// Workers load their own verified copy of the public corpus and never return PCM.
import {experiment} from "./research_show.mjs";
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";

export const tasks={M6:["075","205"],PC:["225","205"]};
export function compute(id,bytes) {
  if(!["075","205","225"].includes(id)) throw Error("unknown reading");
  const rows=experiment(bytes,id).slice(1).map(({audio,...m})=>{
    if(!m.nLow||!m.nHigh||!Number.isFinite(m.lowFlux+m.highFlux)) throw Error("missing window");
    return m;
  });
  return {id,sha256:createHash("sha256").update(bytes).digest("hex"),rows};
}
export function join(a,b){
  for(const [part,role] of [[a,"M6"],[b,"PC"]]){
    if(part.role!==role||part.results.length!==2||part.results.some((r,i)=>r.id!==tasks[role][i]||
       r.rows.length!==3||r.rows.some((m,k)=>m.name!==["slots10","slots3","slots1"][k]||
       !Number.isFinite(m.lowFlux+m.highFlux)||!(m.nLow>0&&m.nHigh>0)))) throw Error("invalid partition");
  }
  if(!a.version||a.version!==b.version) throw Error("mixed versions");
  const x=a.results[1],y=b.results[1];
  if(x.sha256!==y.sha256) throw Error("input mismatch");
  const differences=x.rows.flatMap((m,i)=>{
    const n=y.rows[i];
    if(m.nHigh!==n.nHigh||m.nLow!==n.nLow) throw Error("window mismatch");
    return [Math.abs(m.lowFlux-n.lowFlux),Math.abs(m.highFlux-n.highFlux)];
  });
  const maxDelta=Math.max(...differences);
  return {maxDelta,duplicate:x.id,results:maxDelta===0?[...a.results,b.results[0]]:[]};
}
export function run(role,read){
  if(!Object.hasOwn(tasks,role)) throw Error("unknown role");
  const hash=createHash("sha256");
  for(const f of ["fs01_d_metric.mjs","research_show.mjs","replica_worker.mjs"]){
    // Compare source across Git checkouts with different core.autocrlf settings.
    const source=fs.readFileSync(new URL(f,import.meta.url),"utf8").replace(/\r\n/g,"\n");
    hash.update(f+"\0"+source+"\0");
  }
  return {version:hash.digest("hex"),role,results:tasks[role].map(id=>compute(id,read(id)))};
}
if(process.argv[1]&&fs.existsSync(process.argv[1])&&import.meta.url===pathToFileURL(fs.realpathSync(process.argv[1])).href){
  const [role,dir,other]=process.argv.slice(2);
  if(role==="join"){
    const report=join(...[dir,other].map(f=>JSON.parse(fs.readFileSync(f,"utf8").replace(/^\uFEFF/,""))));
    console.log(JSON.stringify(report));
    if(!report.results.length)process.exitCode=1;
  }else{
    console.log(JSON.stringify(run(role,id=>{
      const name="RECITATION324_"+id+".wav";
      if(dir)return fs.readFileSync(path.join(dir,name));
      return execFileSync("curl",["-q","-fsSL","--proto","=https","--max-time","20","--max-filesize","800000",
        "https://huggingface.co/datasets/Lami/Lux-Japanese-Speech-Corpus/resolve/main/data/raw/ita_recitation/"+name],
        {maxBuffer:810000,timeout:23000});
    })));
  }
}
