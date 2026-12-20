import {probe} from "./probe.mjs"

const vowels="aiueo"
const rows=[]
for(const seed of [20260419,1,42]) {
  for(let i=0;i<vowels.length;i++) for(let j=i+1;j<vowels.length;j++) {
    const {report:{order,frames}}=probe(vowels[i],vowels[j],seed)
    const nonzero=frames.filter(f=>f.pcmRms>0)
    rows.push({seed,order,firstMs:nonzero[0]?.ms??null,lastMs:nonzero.at(-1)?.ms??null,
      tv0:frames[30].bandTV,tv1:frames[31].bandTV})
  }
}
const observed=rows.filter(r=>r.tv0!==null && r.tv1!==null)
console.log(JSON.stringify({rows,observed:observed.length,
  smallerInSecondFrame:observed.filter(r=>r.tv1<r.tv0).length},null,2))
