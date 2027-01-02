import fs from 'node:fs'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {resolveAngel,renderAngel} from '../gesture/angel.mjs'
const dir=process.argv[2]
fs.mkdirSync(dir)
const {koe,legacy}=resolveAngel('あした、あおいそらのしたで、またあおう。')
if(koe[4]!==5||koe[5]!==160)throw Error('expected A005')
fs.writeFileSync(join(dir,'source.koe'),koe)
fs.writeFileSync(join(dir,'legacy.koe'),legacy)
const proc=spawnSync('python',[fileURLToPath(new URL('bridge.py',import.meta.url)),join(dir,'legacy.koe'),join(dir,'compiled')],{stdio:'inherit'})
if(proc.status!==0)throw Error('bridge failed')
for(const tag of ['source','legacy','compiled']){
 const raw=fs.readFileSync(join(dir,tag+'.koe'))
 fs.writeFileSync(join(dir,tag+'.wav'),renderAngel(raw))
}
