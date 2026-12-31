// A robust additive fit of log(observed ms / plain planned ms).
// Input rows are phrase plans with observed[i] = milliseconds or null.
// Unaligned phones remain in context but supply no duration target.
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {clockFeatures,clockVersion,validateClock} from "../clock.mjs";

export function fitClock(examples, width=12) {
  if (![2,8,12].includes(width)) throw Error("Use 2, 8 or 12 feature families");
  const terms=new Map(), residual=[];
  for (const {phrase,observed} of examples) {
    if (!Array.isArray(phrase) || !Array.isArray(observed) || phrase.length!==observed.length)
      throw Error("Mismatched time observations");
    for (const [i,e] of phrase.entries()) {
      const planned=10*(e.hi-e.lo), ms=observed[i];
      if (!Number.isSafeInteger(planned) || planned<30 ||
          ms!==null && (!Number.isFinite(ms) || ms<=0))
        throw Error("Invalid phone length");
      if (ms===null || ms<15 || ms>450) continue;
      const id=residual.push(Math.log(ms/planned))-1;
      for (const name of clockFeatures(phrase,i).slice(0,width)) {
        if (!terms.has(name)) terms.set(name,{indices:[],weight:0});
        terms.get(name).indices.push(id);
      }
    }
  }
  if (!residual.length) throw Error("No usable duration observations");
  // Fixed sweep order, no random seed or held-out scale. The L2
  // pseudo-count shrinks rare contexts, and the clipped residual
  // limits the effect of automatic boundary errors on each sweep.
  for (let pass=0;pass<12;pass++) {
    for (const [name,term] of terms) {
      const ridge = name==="bias" ? 0 : 18;
      let score = -ridge*term.weight;
      for (const i of term.indices) score+=Math.max(-0.6,Math.min(0.6,residual[i]));
      const step = score/(term.indices.length+ridge);
      term.weight+=step;
      for (const i of term.indices) residual[i]-=step;
    }
  }
  const coefficients=Object.fromEntries([...terms].map(([name,{indices,weight}])=>
    [name,[indices.length,Number(weight.toFixed(6))]]));
  return validateClock({version:clockVersion,terms:coefficients});
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const [input,output,width="12"]=process.argv.slice(2);
  if (!input || !output) throw Error("Expected observations.json table.json [2|8|12]");
  const table=fitClock(JSON.parse(readFileSync(input,"utf8")),Number(width));
  writeFileSync(output,JSON.stringify(table)+"\n",{mode:0o600,flag:"wx"});
  console.log(Object.keys(table.terms).length,"terms",table.terms.bias[0],"observations");
}
