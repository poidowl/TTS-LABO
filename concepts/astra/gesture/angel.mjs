import {compileKoeScript} from '../../koe-script/src/koe_script.mjs'
import {VOICED_HZ_GRID,AIR_HZ_GRID,renderKoeToWav} from './renderer.mjs'
import {encodeRiffWav16} from '../../koe-script/src/wav_io.mjs'

export const defaults={pitch:288.2,mora:146,breath:0,contrast:1,jawLag:4.5,tongueLead:2.5,lipLead:12.5}
const timingKeys=['jawLag','tongueLead','lipLead']
const timingMax=[20,15,30]
function timingBytes(p){
 return timingKeys.map((key,i)=>{
  const value=p[key]
  if(!Number.isFinite(value)||!Number.isInteger(value*2)||value<0||value>timingMax[i])throw RangeError(key)
  return value*2
 })
}
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
const mix=(a,b,u)=>a+(b-a)*u
const bell=(x,c,w)=>Math.exp(-0.5*((x-c)/w)**2)
const q=db=>clamp(Math.round((db+95)*2),0,255)
const vowels={
 a:[890,1460,3180],i:[340,2870,3620],u:[415,1510,3080],
 e:[585,2350,3210],o:[530,970,3020],N:[300,1080,2380],
 w:[355,850,2750],y:[320,2950,3650],voicebar:[260,920,2000]
}
const form=v=>vowels[v]||vowels.a
function plan(text,p){
 const script=text.trim().startsWith('@')?text:'@angel: '+text
 const css='@voice angel {pitch: 252Hz; mora: '+p.mora+'ms; swing: 5.8st; tail: natural;}'
 const {keyframes}=compileKoeScript(script,css,'angel')
 let end=0, frames=[]
 for(const k of keyframes){
  const start=end
  end+=k.dtMs
  if(!Number.isFinite(end)||end>120000)throw Error('台本は120秒以内です')
  while(frames.length*10+5<end){
   const u=clamp((frames.length*10+5-start)/k.dtMs,0,1)
   const f=k.evalF0?.(u)??mix(k.f0StartHz,k.f0EndHz,u)
   const nasal=k.vowelStart==='N', glide=k.sourceLabel?.includes('glide')
   const t=nasal?clamp((u-.72)*3,0,1):glide?u:u*u*(3-2*u)
   const shape=form(k.vowelStart).map((x,j)=>mix(x,form(k.vowelEnd)[j],t))
   frames.push({k,u,shape,nasal,f:k.voicing>.1?f:0})
  }
 }
 const sorted=frames.filter(x=>x.f>0).map(x=>x.f).sort((a,b)=>a-b)
 if(!sorted.length)throw Error('有声音がありません。かなで入力してください')
 const center=sorted[sorted.length>>1]
 for(const x of frames)if(x.f)x.f=clamp(p.pitch*(x.f/center)**p.contrast,165,490)
 return frames
}
function phrase(frames){
 // Phrase arcs, with relaxation through the end of each breath group.
 for(let a=0,b;a<frames.length;a=b){
  if(frames[a].k.kind==='silence'){b=a+1;continue}
  b=a+1
  while(b<frames.length&&frames[b].k.kind!=='silence')b++
  for(let j=a;j<b;j++){
   const x=frames[j],t=(j-a)/100,l=(b-a)/100,remaining=b-j-1
   x.release=-50*Math.exp(-remaining/8.6)-15*Math.exp(-(j-a)/6)
   if(x.f)x.f*=2**((1.57*clamp(l/2-t,-.9,.9)+.55*Math.sin(2*Math.PI*t*1.8)+2.45*Math.cos(2*Math.PI*t/l)+1.55*Math.sin(2*Math.PI*t/l))/12)
  }
 }
 return frames
}
// Spectral envelope in dB relative to H1. Preserve vowel contrast around H2/H3.
function envelope(h,f,[a,b,c],nasal){
 const r=h/f
 const first=bell(h,a,155),second=bell(h,b,275)
 const body=-23.5-6*Math.log2(Math.max(1,h/900))+14*first+(9-6*bell(a,435,110)*bell(b,1240,410))*second+3*bell(h,1430,380)-4.5*bell(h,820,122)+6.1*bell(a,890,145)*bell(h,1270,270)+10*bell(h,c,265)
 const slope=clamp((h-1550)/2400,0,1)
 const db=body-12*slope+7.45*bell(h,4400,820)-5*bell(h,2800,540)-(nasal?10:0)
 if(r<1.22)return 0
 const h2=-13.6+clamp((a-570)/95,-5,4)-(nasal?6:0)
 if(r<1.78)return mix(0,h2,(r-1.22)/.56)
 if(r<2.17)return h2
 return mix(h2,db-2.5*clamp((h-1550)/950,0,1),clamp((r-2.17)/.62,0,1))
}
export function resolveAngel(text,options={}){
 const p={...defaults,...options}
 for(const [key,lo,hi] of [['pitch',200,390],['mora',85,210],['breath',-12,9],['contrast',.2,1.6]])
  if(!Number.isFinite(p[key])||p[key]<lo||p[key]>hi)throw RangeError(key)
 if(!text.trim()||text.length>2000)throw Error('1〜2000文字で入力してください')
 const koe=encodeGestures(plan(text,p),p)
 const {legacy}=expand(koe)
 return {koe,legacy}
}
// A005: closed gesture dictionary, no spectral or PCM payload.
const kinds=['silence','closure','vowel','tap','fric','burst','aspir','breath_in']
const targets=Object.keys(vowels)
const jets=['','s','sh','t','k','p','h']
const anchors=n=>n===1?[0]:n===2?[0,1]:[0,(n-1)>>1,n-1]
function encodeGestures(track,p){
 const data=[75,79,69,49,5,160,Math.round(4*p.breath)+48,144,...timingBytes(p)]
 for(let i=0,j;i<track.length;i=j){
  const {k,f}=track[i]
  for(j=i+1;j<track.length&&track[j].k===k;j++){}
  const n=j-i, key=k.airKey||''
  const jet=jets.includes(key)?key:key.startsWith('k')?'k':'h'
  const target=v=>Math.max(0,targets.indexOf(v))
  // Relative adduction drive. Closed mouth and nasal sounds pass less upper energy.
  const aperture=clamp((form(k.vowelStart)[0]-300)/600,0,1)
  const effort=f?Math.round(100*clamp(.42+.46*aperture+k.gainDb/30-(k.vowelStart==='N'?.22:0),0,1)):0
  data.push(kinds.indexOf(k.kind),target(k.vowelStart),target(k.vowelEnd),jets.indexOf(jet),
   Math.round(4*clamp(k.gainDb,-24,5))+96,n&255,n>>8,(f?1:0)+(k.sourceLabel?.includes('glide')?2:0),effort)
  if(f)for(const offset of anchors(n)){
   const m=i+offset
   const hz=Math.round(track[m].f*32)
   data.push(hz&255,hz>>8)
  }
 }
 return Uint8Array.from(data)
}
function expand(bytes){
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
 const fail=()=>{throw Error('Angel A005: 不正な発声データ')}
 if(bytes.length<20||v.getUint32(0)!==0x4b4f4531||v.getUint16(4,true)!==0xa005||bytes[6]>84||bytes[7]!==144)fail()
 const track=[],p={breath:(bytes[6]-48)/4}
 let voiced=0,prev=0
 if(timingMax.some((max,i)=>bytes[8+i]>max*2))fail()
 const [jawLag,tongueLead,lipLead]=Array.from(bytes.slice(8,11),x=>x/20)
 for(let pos=11;pos<bytes.length;){
  if(pos+9>bytes.length)fail()
  const kind=kinds[bytes[pos]],a=targets[bytes[pos+1]],b=targets[bytes[pos+2]],airKey=jets[bytes[pos+3]]
  const gainDb=bytes[pos+4]/4-24,len=v.getUint16(pos+5,true),flags=bytes[pos+7]
  const effort=bytes[pos+8]
  if(effort>100||(!(flags&1)&&effort))fail()
  pos+=9
  if(!kind||!a||!b||airKey===undefined||gainDb>5||!len||len+track.length>12000||flags>3)fail()
  if((flags&1)&&(['silence','closure','breath_in'].includes(kind)||pos+Math.min(3,len)*2>bytes.length))fail()
  if(kind==='vowel'&&!(flags&1))fail()
  const k={kind,effort:effort/100,gainDb,airKey,dtMs:len*10},nasal=a==='N'
  const knots=anchors(len)
  const pitch=flags&1?knots.map(()=>{
   const hz=v.getUint16(pos,true)/32;pos+=2
   if(hz<165||hz>490)fail()
   return Math.log2(hz)
  }):[]
  for(let m=0;m<len;m++){
   let f=0
   if(flags&1){
    const r=knots.findIndex(t=>t>=m);voiced++
    f=r===0?2**pitch[0]:2**mix(pitch[r-1],pitch[r],(m-knots[r-1])/(knots[r]-knots[r-1]))
    // Limit commanded jumps within continuous phonation.
    if(prev)f=clamp(f,prev/1.12,prev*1.12)
   }
   prev=f
   const u=(m+.5)/len,t=nasal?clamp((u-.72)*3,0,1):flags&2?u:u*u*(3-2*u)
   const shape=form(a).map((x,j)=>mix(x,form(b)[j],t))
   track.push({k,f,u,shape,nasal})
  }
 }
 if(!voiced)fail()
 phrase(track)
 // Estimate pitch spread in phrase interiors before adding cycle perturbations.
 let relief=0
 const interior=[]
 for(let a=0,b;a<track.length;a=b){
  if(track[a].k.kind==='silence'){b=a+1;continue}
  b=a+1
  while(b<track.length&&track[b].k.kind!=='silence')b++
  for(let i=a+5;i<b-8;i++)if(track[i].f)interior.push(12*Math.log2(track[i].f))
 }
 if(interior.length>=40){
  interior.sort((a,b)=>a-b)
  const percentile=p=>interior[Math.floor(p*(interior.length-1))]
  const middle=percentile(.5)
  const spread=percentile(.9)-percentile(.1)
  relief=clamp((spread-6.48)/1.6,0,1)
  const scale=clamp((6.48-.64*relief)/Math.max(spread,.01),.72,1)
  if(scale<1)for(const x of track)if(x.f){
   const delta=12*Math.log2(x.f)-middle
   x.f=2**((middle+delta*scale)/12)
  }
 }
 const n=track.length
 const legacy=new Uint8Array(16+52*n),dv=new DataView(legacy.buffer)
 legacy.set([75,79,69,49,2,0])
 dv.setUint32(6,24000,true);dv.setUint32(10,n*240,true);dv.setUint16(14,240,true)
 const cycles=new Uint8Array(2*n)
 const motion=new Float64Array(n)
 let drive=0
 track.forEach(({k,f,nasal,u},i)=>{
  const off=16+i*52
  const voiced=j=>track[j]?.f>0
  let edge=0
  for(let d=1;d<=5;d++)if(!voiced(i-d)||!voiced(i+d)){edge=(6-d)/5;break}
  drive+=.31*(k.effort-drive)
  const support=clamp(drive-.27*edge+.006*(track[i].release||0),0,1)
  const lift=clamp(48*(support-.56),-22,2.5)
  const occlusion=clamp((.58-k.effort)*6,0,1)
  const weight=h=>-34*occlusion*clamp((h-850)/500,0,1)*clamp((5500-h)/2200,0,1)+(lift+.65)*clamp((h-750)/2000,0,1)
  // Estimate independent articulator trajectories without crossing a pause.
  const smooth=(read,lead,width,radius=7)=>{
   let sum=0,total=0
   for(const sign of [-1,1])for(let d=sign<0?1:0;d<=radius;d++){
    const frame=track[i+sign*d]
    if(!frame||frame.k.kind==='silence'||frame.k.kind==='breath_in')break
    if(!frame.f)continue
    const w=bell(sign*d,lead,width)
    sum+=w*read(frame.shape);total+=w
   }
   return total?sum/total:read(track[i].shape)
  }
  const jaw=a=>clamp((a-340)/550,0,1)
  const tongue=b=>clamp((b-970)/1900,0,1)
  const shape=[smooth(x=>x[0],-jawLag,2.1),smooth(x=>x[1],tongueLead,1.25),smooth(x=>x[2],0,1.65)]
  const opening=jaw(shape[0]),front=tongue(shape[1])
  const rounding=smooth(([a,b])=>(1-jaw(a))*(1-tongue(b)),lipLead,2.4)
  motion[i]=rounding-.36+.22*(.4-front)
  const pitchOpening=jaw(smooth(x=>x[0],0,1.4,3))
  shape[1]*=1-.045*rounding
  shape[2]*=1-.034*rounding
  const onset=voiced(i-1)?voiced(i-2)?voiced(i-3)?0:-3.5:-2:0
  const tract=h=>onset*clamp((h-2600)/1800,0,1)+
    (front-.4)*1.7*bell(h,2350,420)-rounding*1.8*bell(h,4450,360)
  if(f)f*=1.055*2**((edge*.54*Math.sin(1.68*i)+(.082+.052*relief)*Math.sin(i*.91)-.18*pitchOpening)/12)
  const rise=voiced(i-1)?voiced(i-2)?voiced(i-3)?0:-1:-10:-24-2*relief
  const fall=voiced(i+1)?voiced(i+2)?0:-2:-8
  const pulse=k.kind==='vowel'?clamp((k.dtMs-55)/50,0,1):0
  const stress=pulse*(2-(5.6+6.9*edge)*Math.exp(-((u-.94)**2)/.011))
  const level=stress+.32*pulse+(track[i].release||0)+rise+fall+-13.6+clamp(k.gainDb,-24,5)-edge*1.5+.9*Math.sin(i*.28)+(2.75+.25*relief)*Math.sin(i*.157)+(.32+2.38*edge)*Math.sin(i*.92)
  dv.setUint16(off,Math.round(f*32),true)
  legacy[off+2]=Math.round(95*edge)
  legacy[off+3]=f?Math.round(4+edge*180):0
  cycles[2*i]=f?Math.round(mix(43,255,edge)):0
  cycles[2*i+1]=f?Math.round(mix(1,245,edge)):0
  VOICED_HZ_GRID.forEach((h,j)=>legacy[off+4+j]=f?q(level+weight(h)+tract(h)+envelope(h,f,shape,nasal)):0)
  for(let j=0;j<8;j++)legacy[off+32+j]=Math.round(128+29*Math.sin(j*1.67+i*.32)+10*Math.sin(j*2.1+i*.49))
  const noise=['fric','burst','aspir','breath_in'].includes(k.kind)
  const key=k.airKey||''
  const center=key==='s'?7700:key==='sh'?5100:key.startsWith('k')?3100:key==='p'?1400:key==='t'?5500:2100
  AIR_HZ_GRID.forEach((h,j)=>{
   let db=-64.5+relief-8*Math.abs(Math.log2(h/1000))
   if(k.kind==="closure")db=Math.max(db,-39-12*Math.abs(Math.log2(h/850))-8*u)
   if(f)db=level+weight(h)+tract(h)-42.95+(11-occlusion*10)*bell(h,2050,490)-3*bell(h,3100,335)+15*bell(h,210,92)+5.55*bell(h,4420,470)+12*bell(h,10900,950)-5*bell(h,300,380)-Math.max(0,h-4100)/570+edge*3.45+relief*.65+p.breath
   if(noise){
    const burst=k.kind==='burst'
    const env=burst?-10*u:20*Math.log10(.22+.78*Math.sin(Math.PI*u))
    const dist=Math.min(...[-3,-2,-1,1,2,3].map(d=>voiced(i+d)?Math.abs(d):4))
    const soften=(!f&&h>4800&&dist<3)?(3-dist)*4.5:0
    db=Math.max(db,(key==="s"?-55:key==="sh"?-35:-29.45)-12*Math.abs(Math.log2(h/980))+env,-32.15+(key==="s"?1.4:key==="sh"?-.7:0)+env-soften-9*((h-center)/(center*.34+530))**2+clamp(k.gainDb,-6,1))
   }
   legacy[off+40+j]=q(db)
  })
 })
 // Inertial smoothing of excitation within sustained voicing only.
 const before=legacy.slice()
 for(let i=4;i<n-4;i++){
  if(!track.slice(i-4,i+5).every(t=>t.f))continue
  const start=16+i*52+4
  for(let j=start;j<start+28;j++){
   legacy[j]=Math.round(before[j]+0.12*(before[j-52]+before[j+52]-2*before[j]))
  }
 }
 // Turbulent flow builds before full excitation, with bounded anticipation.
 for(let i=n-2;i>=0;i--){
  if(track[i].k.kind==='silence'||track[i].k.kind==='closure')continue
  for(let j=0;j<12;j++){
   const h=AIR_HZ_GRID[j]
   if(h<2800)continue
   const at=16+i*52+40+j
   const target=legacy[at+52]-2*6
   legacy[at]=Math.max(legacy[at],Math.min(legacy[at]+2*14,target))
  }
 }
 const koe=new Uint8Array(legacy.length+cycles.length)
 koe.set(legacy);koe.set(cycles,legacy.length);koe[4]=1;koe[5]=160
 return {koe,legacy,motion}
}
export function renderAngel(bytes){
 let b=new Uint8Array(bytes)
 const tract=b[4]===5&&b[5]===160
 let motion=null
 if(tract){const out=expand(b);b=out.koe;motion=out.motion}
 if(b.length<16)throw Error('KOE header')
 let cycles=null,core=b
 if(b[4]===1&&b[5]===160){
  const v=new DataView(b.buffer),n=v.getUint32(10,true)/240
  if(!Number.isInteger(n)||n<1||n>12000||v.getUint32(6,true)!==24000||v.getUint16(14,true)!==240||b.length!==16+54*n)throw Error('Angel size')
  core=b.slice(0,16+52*n);core[4]=2;core[5]=0
  cycles=b.subarray(core.length)
 }
 const {pcm,sr}=renderKoeToWav(core,cycles,motion)
 return encodeRiffWav16(pcm,sr)
}
