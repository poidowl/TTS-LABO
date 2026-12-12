// Optional KOE1 v2 resolver for steady /a/ targets in Angel A005 v144.
import {resolveAngel} from '../gesture/angel.mjs'
import {VOICED_HZ_GRID as hz} from '../gesture/renderer.mjs'

const bell=(f,c,w)=>Math.exp(-0.5*((f-c)/w)**2)
const erb=f=>Math.log1p(.00437*f)
const start=erb(hz[0]), step=(erb(hz[27])-start)/27
const curve=Array.from(hz,f=>
  -6*bell(f,270,170)+11*bell(f,840,210)+6*bell(f,1460,280)+7*bell(f,3100,700))
const q=db=>Math.min(255,Math.max(0,Math.round(2*(db+95))))

function harmonicLevel(env,f0){
  let sum=0
  for(let f=f0; f<=10800; f+=f0){
    const u=(erb(f)-start)/step
    const i=Math.max(0,Math.min(26,Math.floor(u)))
    sum+=10**((env[i]+(env[i+1]-env[i])*(u-i))/10)
  }
  return 10*Math.log10(sum)
}

export function resolveOpenA(text,strength=1,options={}){
  if(!Number.isFinite(strength)||strength<0||strength>1)throw RangeError('strength 0..1')
  const {koe,legacy}=resolveAngel(text,options)
  if(koe[4]!==5||koe[5]!==160||koe[7]!==144)throw Error('Requires A005 revision 144')
  let frame=0
  for(let p=11;p<koe.length;){
    const length=koe[p+5]+256*koe[p+6], voiced=koe[p+7]&1
    // kind=vowel, start=end=a. Keep all other gestures byte identical.
    if(strength&&voiced&&koe[p]===2&&!koe[p+1]&&!koe[p+2]){
      for(let n=0;n<length;n++){
        const i=16+52*(frame+n), f0=(legacy[i]+256*legacy[i+1])/32
        if(f0<50||f0>1200)throw Error('Out-of-range pitch')
        const amt=strength*Math.sin(Math.PI/2*Math.min(1,(n+.5)/3,(length-n-.5)/3))**2
        const old=Array.from(legacy.subarray(i+4,i+32),v=>v/2-95)
        const env=old.map((x,j)=>x+amt*curve[j])
        const shift=harmonicLevel(old,f0)-harmonicLevel(env,f0)
        env.forEach((x,j)=>{legacy[i+4+j]=q(x+shift)})
      }
    }
    frame+=length
    p+=9+(voiced?2*Math.min(length,3):0)
  }
  if(16+52*frame!==legacy.length)throw Error('A005 frame mismatch')
  return legacy
}
