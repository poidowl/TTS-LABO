import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {resolveBands,resolveTalkA} from './open_a.mjs'
import {AIR_HZ_GRID,expectedFftBinsPerAirBand} from '../gesture/renderer.mjs'
const output=process.argv[2]
const offset=Array.from(AIR_HZ_GRID,h=>10*Math.log10(expectedFftBinsPerAirBand(h,24000,512)))
writeFileSync(join(output,'offset.json'),JSON.stringify(offset))
for(const s of [0,.5,.75,1]){
  for(const h of [0,6,10,14]){
    writeFileSync(join(output,`a-${s*100}-${h}.koe`),resolveBands('あ',s,h))
  }
}

for(const db of [6,9,12,15,18]){
  writeFileSync(join(output,`b-${db}.koe`),resolveBands('あ',.75,14,{},db))
}
writeFileSync(join(output,'soft.koe'),resolveTalkA('あ'))
if(process.argv[3]==='grid'){
  for(const [s,h] of [[.5,0],[.5,6],[.5,10],[.75,10],[.75,14]]){
    for(const db of [9,12,15]){
      writeFileSync(join(output,`g-${s*100}-${h}-${db}.koe`),resolveBands('あ',s,h,{},db))
    }
  }
}
