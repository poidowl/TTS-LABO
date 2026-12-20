import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {audit,speech,observe,join} from './ports.mjs'
const rows=JSON.parse(readFileSync(new URL('./ports-data.json',import.meta.url)))
const labels={reading:r=>r.text.replace(/[。？]/gu,''),delivery:r=>r.text,
  flag:r=>speech(r.text,'flag'),speed:r=>String(r.speed)}
const sources={pcm:r=>r.pcm,asr:r=>r.heard}
const report={replayed:false}
if(process.argv[2]){
  const {synthesizeDemonDm02:speak}=await import(pathToFileURL(resolve(process.argv[2],'neon/dm01/demon_dm02_resolver.mjs')))
  const tables=[new Map(),new Map()]
  function intern(table,buf){
    const k=Buffer.from(buf).toString('base64')
    if(!table.has(k))table.set(k,String(table.size))
    return table.get(k)
  }
  report.drift=[]
  for(const r of rows){
    const {pcm,dm02}=speak(r.text,{speed:r.speed,seed:20260419})
    const bytes=Buffer.from(pcm.buffer,pcm.byteOffset,pcm.byteLength)
    if(createHash('sha256').update(bytes).digest('hex')!==r.pcm) report.drift.push(r.id)
    r.code=intern(tables[0],dm02)
    r.signal=intern(tables[1],bytes)
  }
  sources.dm02=r=>r.code
  sources.pcm=r=>r.signal
  if(report.drift.length) delete sources.asr
  report.replayed=true
  const durations={}
  for(const text of ['よてつ','よーてつ','よーーてつ','きて','きって','あめ。','あめ？']){
    const {pcm,sr}=speak(text)
    const mid=Math.floor(pcm.length/2),a=observe(pcm.slice(0,mid)),b=observe(pcm.slice(mid))
    const {n,jump}=join(a,b)
    if(jump!==observe(pcm).jump || n!==pcm.length) throw Error('boundary')
    durations[text]=n*1000/sr
  }
  report.ms=durations
}
for(const [name,read] of Object.entries(sources)){
  report[name]=Object.fromEntries(Object.entries(labels).map(([axis,label])=>[axis,audit(rows,label,read)]))
}
console.log(JSON.stringify(report,null,2))
