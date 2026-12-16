// Experimental KOE-R1. Node 18+, no dependencies.
import {readFileSync, writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
const sr=24000, tau=2*Math.PI, step=240
const grid=n=>Array.from({length:n},(_,i)=>i)
const db=x=>x*.5-95
const mix=(x,y,t)=>x+t*(y-x)
const curve=(a,x)=>{
  let j=0
  while(j<a.length && a[j][0]<x) j++
  if(!j) return a[0][1]
  if(j===a.length) return a[j-1][1]
  return mix(a[j-1][1],a[j][1],(x-a[j-1][0])/(a[j][0]-a[j-1][0]))
}
function check(ok,msg){if(!ok) throw Error(msg)}
function validateCurve(a){
  check(Array.isArray(a)&&a.length>0&&a.every(([x,y],i)=>
    Number.isFinite(x)&&Number.isFinite(y)&&x>=0&&(!i||x>a[i-1][0])),'curve')
}
function validateProfile(p){
  validateCurve(p.spectrumDb)
  check(p.phaseRad.length>0&&p.phaseRad.every(Number.isFinite),'phase')
  check([p.attackMs,p.releaseMs].every(x=>Number.isFinite(x)&&x>=0),'timing')
  for(const [hz,width,gain] of p.peaks)
    check([hz,width,gain].every(Number.isFinite)&&hz>0&&width>0&&gain>=0,'peak')
}
// Optional time deltas. Phase differences are signed radians.
export function expand(s){
  const frames=[]
  function add(a,b){
    if(Array.isArray(a)){
      check(Array.isArray(b)&&b.length===a.length,'delta shape')
      return a.map((x,i)=>add(x,b[i]))
    }
    check(Number.isFinite(a)&&Number.isFinite(b),'delta')
    return a+b
  }
  for(const f of s.frames){
    if(!f.delta){frames.push(f);continue}
    check(frames.length&&Object.keys(f).length===1,'delta needs previous frame')
    const prior=frames.at(-1), next=structuredClone(prior)
    for(const [k,d] of Object.entries(f.delta)){
      check(['f0','spectrumDb','peaks','phaseRad','attackMs','releaseMs','airDb'].includes(k),'delta field')
      next[k]=add(prior[k],d)
    }
    frames.push(next)
  }
  return {...s,frames}
}
export function validate(s){
  check(s.format==='KOE-R1'&&s.rate===sr&&Number.isSafeInteger(s.samples)&&s.samples>0&&s.samples<=sr*120,'header')
  check(Array.isArray(s.frames)&&s.frames.length===Math.ceil(s.samples/step),'length')
  for(const f of s.frames){
    check(f.f0===0||(f.f0>=40&&f.f0<=1200&&Number.isFinite(f.f0)),'pitch')
    validateProfile(f)
    validateCurve(f.airDb)
    if(f.base) validateProfile({...f,peaks:f.base.peaks})
  }
}
function peakDb(p,hz){
  // Gain relative to the local floor. Width at half of excess power.
  let sum=0
  for(const [c,w,g] of p.peaks)
    sum+=10*Math.log10(1+(10**(g/10)-1)/(1+(2*(hz-c)/w)**2))
  return sum
}
function phase(p,k){return p.phaseRad[k-1]??0}
// The base is a snapshot of the profile already present in the signal.
// Apply a requested change exactly once, including edits to labelled peaks.
function weight(f,hz){
  const db=curve(f.spectrumDb,hz) + (peakDb(f,hz) - (f.base ? peakDb(f.base,hz) : 0))
  return 10**(db/20)*Math.max(0,Math.min(1,(11400-hz)/600))
}
const ramp=x=>Math.sin(Math.PI/2*Math.min(1,x))**2
export function render(s){
  if(s.frames.some(f=>f.delta))s=expand(s)
  validate(s)
  const y=new Float64Array(s.samples), rows=s.frames
  let seed=144
  for(let i=0;i<rows.length;i++){
    const a=rows[i].airDb
    if(a.every(p=>p[1]<=-95)) continue
    const tmp=new Float64Array(480)
    for(let k=1;k<256;k++){
      const w=tau*k/512, gain=Math.sqrt(2*Math.max(0,10**(curve(a,k*sr/512)/10)-10**(-9.5)))
      if(!gain)continue
      seed=(Math.imul(1664525,seed)+1013904223)>>>0
      const ph=tau*seed/4294967296
      let v=gain*Math.cos(ph), u=gain*Math.cos(ph-w)
      const c=2*Math.cos(w)
      for(let j=0;j<480;j++){
        tmp[j]+=v
        const next=c*v-u
        u=v
        v=next
      }
    }
    for(let j=0;j<480;j++){
      const m=i*step+j-120
      if(m>=0&&m<y.length)y[m]+=tmp[j]*Math.sin(Math.PI*(j+.5)/480)
    }
  }
  for(let start=0;start<rows.length;){
    if(!rows[start].f0){start++;continue}
    let end=start+1
    while(end<rows.length&&rows[end].f0)end++
    const run=rows.slice(start,end), n=Math.min(y.length,end*step)-start*step
    const count=Math.floor(11400/Math.min(...run.map(f=>f.f0)))
    const amp=run.map(f=>grid(count).map(h=>weight(f,(h+1)*f.f0)))
    const angle=run.map(f=>grid(count).map(h=>phase(f,h+1)))
    let clock=0
    for(let j=0;j<n;j++){
      const pos=Math.max(0,Math.min(run.length-1,(j+.5)/step-.5))
      const i=Math.floor(pos), l=Math.min(i+1,run.length-1), t=pos-i
      clock+=tau*mix(run[i].f0,run[l].f0,t)/sr
      const attack=mix(run[i].attackMs,run[l].attackMs,t)*24
      const release=mix(run[i].releaseMs,run[l].releaseMs,t)*24
      let z=0
      for(let h=0;h<count;h++){
        const a=mix(amp[i][h],amp[l][h],t)
        if(!a)continue
        const p=angle[i][h],d=angle[l][h]-p
        z+=a*Math.cos((h+1)*clock+p+t*(d-tau*Math.round(d/tau)))
      }
      y[start*step+j]+=z*ramp((j+.5)/attack)*ramp((n-j-.5)/release)
    }
    start=end
  }
  check(y.every(Number.isFinite),'nonfinite output')
  return y
}
function points(b,top){
  const k=1/.00437
  return Array.from(b,(v,i)=>[+((70+k)*((top+k)/(70+k))**(i/(b.length-1))-k).toFixed(3),db(v)])
}
function estimate(a){
  const peaks=[]
  for(let i=1;i<a.length-1;i++){
    const [hz,v]=a[i]
    if(v<=a[i-1][1]||v<a[i+1][1]||v<-75)continue
    let l=i,r=i
    while(l>0&&a[l-1][1]<a[l][1])l--
    while(r+1<a.length&&a[r+1][1]<=a[r][1])r++
    const g=v-Math.max(a[l][1],a[r][1])
    if(g<3)continue
    const cut=v+10*Math.log10((1+10**(-g/10))/2)
    function edge(d){
      let j=i
      while(a[j+d][1]>cut)j+=d
      const [x,y]=a[j], [u,w]=a[j+d]
      return mix(x,u,(cut-y)/(w-y))
    }
    peaks.push([hz,+(edge(1)-edge(-1)).toFixed(3),g])
  }
  return peaks
}
export function importKoe(b){
  check(b.length>=16&&b.toString('ascii',0,4)==='KOE1'&&b.readUInt16LE(4)===1&&b.readUInt32LE(6)===sr&&b.readUInt16LE(14)===step,'expected KOE1 mono 24 kHz, 10 ms')
  const samples=b.readUInt32LE(10)
  check(b.length===16+Math.ceil(samples/step)*52,'invalid KOE1 length')
  const frames=grid((b.length-16)/52).map(i=>{
    const m=b.subarray(16+i*52,68+i*52)
    const spectrumDb=points(m.subarray(4,32),10800)
    const peaks=estimate(spectrumDb)
    const phaseRad=Array.from(m.subarray(32,40),x=>(x/128-1)*Math.PI)
    return {f0:m.readUInt16LE()/32,spectrumDb,peaks,phaseRad,
      base:{peaks:structuredClone(peaks)},
      attackMs:6.5,releaseMs:6.5,airDb:points(m.subarray(40),11000)}
  })
  const s={format:'KOE-R1',rate:sr,samples,frames}
  validate(s)
  return s
}
export function wav(y,gain=1){
  check(Number.isFinite(gain)&&gain>0,'gain')
  const b=Buffer.alloc(44+y.length*2)
  b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8)
  b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22)
  b.writeUInt32LE(sr,24);b.writeUInt32LE(sr*2,28);b.writeUInt16LE(2,32)
  b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(y.length*2,40)
  y.forEach((x,i)=>{
    check(Math.abs(x*gain)<=1,'clipping: lower gain')
    b.writeInt16LE(Math.round(x*gain*32767),44+2*i)
  })
  return b
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [op,input,out,gain='1']=process.argv.slice(2)
  if(op==='import')writeFileSync(out,JSON.stringify(importKoe(readFileSync(input))))
  else if(op==='render')writeFileSync(out,wav(render(JSON.parse(readFileSync(input,'utf8'))),Number(gain)))
  else throw Error('import INPUT.koe OUTPUT.json | render INPUT.json OUTPUT.wav [gain]')
}

