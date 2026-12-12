import fs from 'node:fs'
import {join} from 'node:path'
import {resolveAngel,renderAngel} from '../gesture/angel.mjs'

const [mode,folder]=process.argv.slice(2)
if(mode==='generate'){
  const lines=fs.readFileSync(new URL('./lines.txt',import.meta.url),'utf8').trim().split('\n')
  lines.forEach((line,i)=>fs.writeFileSync(join(folder,(i+1)+'.koe'),resolveAngel(line).legacy))
}
for(const file of fs.readdirSync(folder).filter(f=>f.endsWith('.koe'))){
  const bytes=fs.readFileSync(join(folder,file))
  fs.writeFileSync(join(folder,file.slice(0,-4)+'.wav'),renderAngel(bytes))
}
