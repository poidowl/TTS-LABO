import { DM02_GESTURES as targets, DM02_SR as sr, DM02_HOP as hop,
  DM02_HEADER_BYTES, DM02_ROW_BYTES, buildDm02FromGestures, decodeDm02
} from "../../neon/dm01/dm02_body_codec.mjs"
import { approach, apply, word, swapGap } from "./gesture.mjs"

// Illustrative relaxation constants, NOT an estimate of the DM02 decoder.
export const tausMs=[18,32,24]
const target=v=>["f1","f2","f3"].map(f=>targets[v][f])
const move=(v,ms)=>approach(target(v),tausMs.map(t=>Math.exp(-ms/t)))
const pair=vowels=>[...vowels].map(v=>move(v,100))

export function prediction(a,b,ms) {
  const suffix=move("i",ms)
  const end=s=>apply(word([...pair(s),suffix]),target("e"))
  const left=end(a+b), right=end(b+a)
  const gap=swapGap(...pair(a+b),suffix)
  return {ms,left,right,gapHz:gap,checkHz:Math.max(...gap.map((g,i)=>Math.abs(left[i]-right[i]-g)))}
}

// One Hann-windowed 10 ms frame. Six fixed bands. Normalize power to
// separate spectral redistribution from overall level and sample phase.
export const edges=[0,500,1200,2400,4000,8000,24000]
const hann=Float64Array.from({length:hop},(_,i)=>0.5-0.5*Math.cos(2*Math.PI*i/hop))
function distribution(x) {
  const powers=edges.slice(1).map(()=>0)
  let band=0
  for(let bin=0;bin<=hop/2;bin++){
    while(band<powers.length-1 && bin*sr/hop>=edges[band+1]) band++
    const w=2*Math.PI*bin/hop, coeff=2*Math.cos(w)
    let prev=0, older=0
    for(let i=0;i<hop;i++){
      const y=x[i]*hann[i]+coeff*prev-older
      older=prev
      prev=y
    }
    const p=Math.max(0,prev*prev+older*older-coeff*prev*older)
    powers[band]+=p*(bin===0 || bin===hop/2 ? 1 : 2)
  }
  const sum=powers.reduce((a,b)=>a+b,0)
  return sum>0 ? powers.map(v=>v/sum) : null
}

export function compare(x,y) {
  if(x.length!==hop || y.length!==hop) throw RangeError("one DM02 hop required")
  let err=0, ax=0, ay=0
  for(let i=0;i<hop;i++){
    err+=(x[i]-y[i])**2
    ax+=x[i]**2
    ay+=y[i]**2
  }
  const p=distribution(x), q=distribution(y)
  return {pcmRms:Math.sqrt(err/hop),levelDb:ax && ay ? 10*Math.log10(ax/ay) : null,
    bandTV:p && q ? p.reduce((s,v,i)=>s+Math.abs(v-q[i]),0)/2 : null}
}

export function probe(a="a",b="u",seed=20260419) {
  if (![a,b].every(v=>typeof v==="string" && /^[aiueo]$/.test(v))) throw Error("expected two vowels")
  const score=letters=>buildDm02FromGestures([...letters].map((sym,i)=>({
    sym, ms:i===3?240:100, f0:285, driveDb:-27
  })),{leadMs:0,tailMs:0})
  const order=["e"+a+b+"i","e"+b+a+"i"]
  const [x,y]=order.map(score)
  const boundary=n=>DM02_HEADER_BYTES+n*DM02_ROW_BYTES
  if(!x.subarray(0,boundary(10)).equals(y.subarray(0,boundary(10))) ||
     !x.subarray(boundary(30)).equals(y.subarray(boundary(30)))) throw Error("unmatched probes")
  const play=bytes=>decodeDm02(bytes,{seed})
  const left=play(x), right=play(y)
  if(left.length!==54*hop || right.length!==left.length ||
     !left.every(Number.isFinite) || !right.every(Number.isFinite)) throw Error("invalid output")
  const frames=Array.from({length:54},(_,i)=>({
    ms:i*10, segment:i<10?"prefix":i<30?"intervention":"suffix",
    ...compare(left.subarray(i*hop,(i+1)*hop),right.subarray(i*hop,(i+1)*hop))
  }))
  const model=Array.from({length:25},(_,i)=>prediction(a,b,i*10))
  return {left,right,report:{order,seed,sr,hop,edges,tausMs,model,frames}}
}
