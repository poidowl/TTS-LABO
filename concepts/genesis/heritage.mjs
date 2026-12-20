// Local research only. One clip per process, no text sent outside the host.
import fs from 'node:fs'
import path from 'node:path'
import { decodeWav, encodeWav } from '../../src/wav.mjs'
import { evaluateYataEarFalsifiers } from '../../src/yata_ear_bridge.mjs'
import { measureAirCaress1D } from '../../src/air_caress.mjs'
import { critDamp } from '../../src/engines/hikkoshi.mjs'
import { f0Rule, ACCENT_KAWAII, toKata } from '../../src/engines/kuda.mjs'
import render from './on_air/render.cjs'

function listen(file) {
  const {samples, sampleRate} = decodeWav(fs.readFileSync(file))
  const air = measureAirCaress1D(samples, sampleRate)
  const {falsifiers} = evaluateYataEarFalsifiers(samples, sampleRate)
  const features = {caress:air.caressScorePct, click:air.cochlearClickCrest,
    jerk:air.jerkToVelRatio, flags:0}
  for (const f of falsifiers) {
    if (!f.observed) continue
    features[f.id.split('_')[0]] = f.score
    if (f.triggered) features.flags++
  }
  if (!Object.values(features).every(Number.isFinite)) throw Error('non-finite ear metric')
  return {features, flags:falsifiers.filter(f=>f.observed && f.triggered)
    .map(({id,earQuote,evidence})=>({id,earQuote,evidence}))}
}

// Restrict changes to runs with multiple partials. Do not carry level across rests.
function levels(code,n) {
  return Array.from({length:n},(_,i)=>{
    let power=0, count=0
    for(let p=18+132*i;p<114+132*i;p+=4) {
      if(code[p]) { power+=10**(code[p]/20); count++ }
    }
    return count>=2 ? 10*Math.log10(power) : null
  })
}

function damp(code,levels,strength) {
  for(let start=0;start<levels.length;) {
    if(levels[start]===null) { start++; continue }
    let end=start+1
    while(end<levels.length && levels[end]!==null) end++
    const run=levels.slice(start,end)
    if(run.length>=5) {
      const forward=critDamp(run,0.025,100)
      const back=critDamp([...run].reverse(),0.025,100).reverse()
      run.forEach((db,j)=>{
        const delta=Math.round(2*strength*Math.max(-3,Math.min(3,(forward[j]+back[j])/2-db)))
        for(let p=18+132*(start+j);p<114+132*(start+j);p+=4)
          if(code[p]) code[p]=Math.max(1,Math.min(255,code[p]+delta))
      })
    }
    start=end
  }
}

function accent(code,levels,strength,trace,reading) {
  const tokens=toKata(reading).match(/.[ァィゥェォャュョヮ]?/gu) || []
  if(!tokens.length || trace.fallback!==0 || trace.moras!==tokens.length ||
      trace.selected.length!==tokens.length) throw Error('incomplete mora trace')
  let last=0
  const events=tokens.map((t,i)=>{
    const [a,e]=trace.selected[i].output
    if(!Number.isInteger(a)||!Number.isInteger(e)||a<last||e<=a||e>levels.length)
      throw Error('invalid mora boundaries')
    last=e
    return {t,kind:'mora',a:a/100,b:a/100,e:e/100}
  })
  const f0=f0Rule(events,levels.length,{...ACCENT_KAWAII,fp_ms:10,reg:250})
  const st=f0.map(v=>12*Math.log2(v/250))
  if(!st.every(Number.isFinite)) throw Error('invalid KUDA contour')
  const voiced=st.filter((_,i)=>levels[i]!==null)
  if(!voiced.length) throw Error('no pitched frames')
  const mean=voiced.reduce((a,b)=>a+b,0)/voiced.length
  st.forEach((v,i)=>{
    if(levels[i]===null) return
    const ratio=2**(strength*Math.max(-1,Math.min(1,v-mean))/12)
    for(let p=16+132*i;p<112+132*i;p+=4) {
      if(code[p+2]) code.writeUInt16LE(Math.min(65535,Math.round(code.readUInt16LE(p)*ratio)),p)
    }
  })
}

function write(file,pcm) {
  let power=0, peak=0
  for(const x of pcm) {power+=x*x; peak=Math.max(peak,Math.abs(x))}
  if(!(power>0 && Number.isFinite(power))) throw Error('invalid audio')
  const gain=Math.min(.78/peak,.06/Math.sqrt(power/pcm.length))
  fs.writeFileSync(file,encodeWav(pcm.map(x=>x*gain),48000))
  return listen(file)
}

function study({clip,method,strength,reading}) {
  const file=name=>path.join(clip,name)
  if(method==='ears') return {base:listen(file('voice.wav'))}
  const code=fs.readFileSync(file('voice.koe'))
  const base=write('base.wav',render(code))
  const original=Buffer.from(code)
  const db=levels(code,code.readUInt32LE(12))
  if(method==='hikkoshi') damp(code,db,strength)
  else if(method==='kuda') accent(code,db,strength,JSON.parse(fs.readFileSync(file('trace.json'))),reading)
  else throw Error('unknown treatment')
  fs.writeFileSync('candidate.koe',code)
  const candidate=write('candidate.wav',render(code))
  return {base,candidate,changed:!original.equals(code)}
}
process.stdout.write(JSON.stringify(study(JSON.parse(fs.readFileSync(0,'utf8')))))
