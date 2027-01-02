import fs from 'node:fs'
import {join} from 'node:path'
import {resolveOpenA} from './open_a.mjs'
import {renderAngel} from '../gesture/angel.mjs'
import {AIR_HZ_GRID,expectedFftBinsPerAirBand} from '../gesture/renderer.mjs'

const dir=process.argv[2]
const lines=['あ。','あー。','あいうえお。','あしたも、いいてんきだね。','たからものを、さがそう。','こちら、ぶんしんきょく。あすとらです。']
fs.writeFileSync(join(dir,'inputs.json'),JSON.stringify({
  lines,offset:Array.from(AIR_HZ_GRID,h=>10*Math.log10(expectedFftBinsPerAirBand(h,24000,512)))
}))
for(const [j,text] of lines.entries()){
  for(const [i,strength] of [0,.5,1].entries()){
    const raw=resolveOpenA(text,strength)
    fs.writeFileSync(join(dir,`line${j}-${i}.wav`),renderAngel(raw))
  }
}
for(const [i,strength] of [0,.5,1].entries()){
  fs.writeFileSync(join(dir,`a${i}.koe`),resolveOpenA('あ',strength))
}
