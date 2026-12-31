// Examples never enter the reader. Compare two readers on precisely the
// default reader's guess set, including failed/silent model backoffs.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { readEnglish, parseSpelling } from "../words.mjs";
import { digest, partition } from "./letters-split.mjs";

const [path, modelFile, which]=process.argv.slice(2);
if (!["dev","test"].includes(which)) throw Error("Expected cmudict.dict rules.json dev|test");
const split=partition(readFileSync(path,"utf8"));
const bytes=readFileSync(modelFile);
const raw=JSON.parse(bytes);
if (raw.inputSha256!==digest(split.train) || raw.entries!==split.train.size)
  throw Error("Use rules built from the training split only");
const spelling=parseSpelling(raw);
const counts=()=>({before:0,after:0,gained:0,lost:0});
const bucket=()=>({n:0,estimates:0,exact:counts(),phonesOnly:counts(),primary:counts()});
const all=bucket(), threePlus=bucket();
function labels(seq) {
  return {exact:seq.join(" "),phonesOnly:seq.join(" ").replace(/[012]/g,""),
    primary:seq.join("").replace(/[^012]/g,"").replaceAll("2","0")};
}
for(const [key,reference] of split[which]){
  const [a]=readEnglish(key);
  if(a.source!=="guess")continue;
  const [b]=readEnglish(key,{spelling});
  const expected=labels(reference), baseline=labels(a.phones), next=labels(b.phones);
  for(const g of expected.primary.length>=3 ? [all,threePlus] : [all]){
    g.n++;
    g.estimates+=Number(b.source==="spelling");
    for(const metric of Object.keys(expected)){
      const before=baseline[metric]===expected[metric], after=next[metric]===expected[metric];
      g[metric].before+=Number(before);
      g[metric].after+=Number(after);
      g[metric].gained+=Number(!before && after);
      g[metric].lost+=Number(before && !after);
    }
  }
}
console.log(JSON.stringify({which,words:split[which].size,input:digest(split[which]),train:raw.inputSha256,
  model:createHash("sha256").update(bytes).digest("hex"),gzipBytes:gzipSync(bytes).length,all,threePlus},null,2));
