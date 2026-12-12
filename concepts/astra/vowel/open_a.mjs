// Optional KOE1 v2 resolver for steady /a/ targets in Angel A005 v144.
import {resolveAngel} from '../gesture/angel.mjs'
import {VOICED_HZ_GRID as hz,AIR_HZ_GRID as airHz} from '../gesture/renderer.mjs'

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
  return resolveBands(text,strength,0,options)
}

// Talk 02: keep the previous curve and independently control the upper resonance.
export function resolveTalkA(text,options={},mode='soft'){
  if(mode==='soft')return resolveBands(text,.5,0,options,9)
  if(mode==='bright')return resolveBands(text,.75,14,options,15)
  throw RangeError('Use soft or bright')
}

export function resolveBands(text,strength,upperDb,options={},airDb=0){
  if(!Number.isFinite(airDb)||airDb<0||airDb>18)throw RangeError('airDb 0..18')
  if(!Number.isFinite(upperDb)||upperDb<0||upperDb>14)throw RangeError('upperDb 0..14')
  const delta=upperDb?curve.map((x,j)=>strength*x+upperDb*bell(hz[j],4100,900)):curve.map(x=>strength*x)
  if(!Number.isFinite(strength)||strength<0||strength>1)throw RangeError('strength 0..1')
  const {koe,legacy}=resolveAngel(text,options)
  if(koe[4]!==5||koe[5]!==160||koe[7]!==144)throw Error('Requires A005 revision 144')
  let frame=0
  for(let p=11;p<koe.length;){
    const length=koe[p+5]+256*koe[p+6], voiced=koe[p+7]&1
    // kind=vowel, start=end=a. Keep all other gestures byte identical.
    if((strength||upperDb||airDb)&&voiced&&koe[p]===2&&!koe[p+1]&&!koe[p+2]){
      for(let n=0;n<length;n++){
        const i=16+52*(frame+n), f0=(legacy[i]+256*legacy[i+1])/32
        if(f0<50||f0>1200)throw Error('Out-of-range pitch')
        const amt=Math.sin(Math.PI/2*Math.min(1,(n+.5)/3,(length-n-.5)/3))**2
        const old=Array.from(legacy.subarray(i+4,i+32),v=>v/2-95)
        const env=old.map((x,j)=>x+amt*delta[j])
        const shift=harmonicLevel(old,f0)-harmonicLevel(env,f0)
        env.forEach((x,j)=>{legacy[i+4+j]=q(x+shift)})
        if(airDb){
          // Preserve the original air-to-voiced band power ratio before the shelf.
          const total=db=>db.reduce((sum,x)=>sum+10**(x/10),0)
          const after=Array.from(legacy.subarray(i+4,i+32),v=>v/2-95)
          const correction=10*Math.log10(total(after)/total(old))
          airHz.forEach((f,j)=>{
            const at=i+40+j
            const lift=amt*airDb*Math.max(0,Math.min(1,(f-2500)/3000))
            if(legacy[at])legacy[at]=q(legacy[at]/2-95+correction+lift)
          })
        }
      }
    }
    frame+=length
    p+=9+(voiced?2*Math.min(length,3):0)
  }
  if(16+52*frame!==legacy.length)throw Error('A005 frame mismatch')
  return legacy
}
