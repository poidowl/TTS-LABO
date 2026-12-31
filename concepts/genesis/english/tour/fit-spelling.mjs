// Build a pronunciation rule table from a local CMU-formatted dictionary.
// No audio, G2P dependency or network call. Keep the dictionary's licence.
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseCMU } from "../words.mjs";
import { features, tests } from "../spelling.mjs";
import { align } from "./align-letters.mjs";
import { digest, partition } from "./letters-split.mjs";

function tree(X,Y,units) {
  const count=X.length, k=units.length;
  const domains=tests.map((_,j)=>[...new Set(X.map(r=>r[j]))]);
  const flat=domains.map((values,j)=>Uint8Array.from(X,r=>values.indexOf(r[j])));
  const largest=Math.max(...domains.map(a=>a.length));
  const histogram=new Uint32Array(largest*k);
  const sizes=new Uint32Array(largest);
  // n H(Y) = n log2(n) – sum_i n_i log2(n_i).
  const bits=Float64Array.from({length:count+1},(_,i)=>i ? i*Math.log2(i) : 0);

  function leaf(freq) {
    const rank=Array.from(freq.keys()).filter(i=>freq[i]>0);
    rank.sort((a,b)=>freq[b]-freq[a]);
    const result=[];
    for (const id of rank.slice(0,4)) {
      const cost=Math.round(4*Math.log2(freq[rank[0]]/freq[id]));
      if (cost>22) break;
      result.push([units[id],cost]);
    }
    return result;
  }

  function split(ids,depth) {
    const n=ids.length, freq=new Uint32Array(k);
    for (const j of ids) freq[Y[j]]++;
    const loss=bits[n]-freq.reduce((s,c)=>s+bits[c],0);
    // Split only for >10 saved bits, with >=4 examples on either side.
    if (loss<10 || n<8 || depth>=36) return leaf(freq);
    const active=Array.from(freq.keys()).filter(i=>freq[i]>0);
    let best=-1, threshold=loss-10, value;
    for (let f=0; f<tests.length; f++) {
      const key=flat[f], values=domains[f].length;
      histogram.fill(0,0,k*values);
      sizes.fill(0,0,values);
      for (const i of ids) {
        const a=key[i];
        sizes[a]++;
        histogram[a*k+Y[i]]++;
      }
      for (let a=0; a<values; a++) {
        const s=sizes[a];
        if (s<4 || n-s<4) continue;
        let total=bits[s]+bits[n-s];
        for (const j of active) {
          const x=histogram[a*k+j];
          total-=bits[x]+bits[freq[j]-x];
        }
        if (total<threshold) {
          threshold=total;
          best=f;
          value=a;
        }
      }
    }
    if (best<0) return leaf(freq);
    const left=[], right=[];
    for (const i of ids) (flat[best][i]===value ? left : right).push(i);
    const yes=split(left,depth+1), no=split(right,depth+1);
    if (Array.isArray(yes) && Array.isArray(no) && JSON.stringify(yes)===JSON.stringify(no)) return yes;
    return {test:tests[best],is:domains[best][value],yes,no};
  }
  return split(Array.from({length:count},(_,i)=>i),0);
}

export function trainSpelling(entries) {
  const words=align(entries);
  const rules={};
  for (const c of "abcdefghijklmnopqrstuvwxyz") {
    const X=[], Y=[], units=[], local=new Map();
    for (const [key,read] of words) {
      for (let i=key.indexOf(c); i>=0; i=key.indexOf(c,i+1)) {
        const u=read[i];
        if (!local.has(u)) {
          local.set(u,units.length);
          units.push(u);
        }
        const stressed=read.slice(i+1).some(p=>p.includes("1"));
        X.push(features(key,i,stressed,read[i+1],read[i+2]));
        Y.push(local.get(u));
      }
    }
    if (X.length) rules[c]=tree(X,Y,units);
  }
  return {version:"english-spelling-1",inputSha256:digest(entries),entries:entries.size,
    aligned:words.length,rules};
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const [dictionary,out,scope]=process.argv.slice(2);
  if (!dictionary || !out || !["train","all"].includes(scope))
    throw Error("Usage: node fit-spelling.mjs cmudict.dict output.json train|all");
  const data=readFileSync(dictionary,"utf8");
  const entries=scope==="train" ? partition(data).train : parseCMU(data);
  const model=trainSpelling(entries);
  writeFileSync(out,JSON.stringify(model)+"\n",{flag:"wx",mode:0o600});
  console.log(model.inputSha256,model.aligned,"of",model.entries,"words");
}
