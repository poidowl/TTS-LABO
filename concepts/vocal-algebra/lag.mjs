import { DM02_GESTURES as vowels, buildDm02Bytes, decodeDm02, DM02_HOP } from "../../neon/dm01/dm02_body_codec.mjs"
import { approach, apply, word, swapGap } from "./gesture.mjs"
import { tausMs, compare } from "./probe.mjs"

const goal = v => ["f1","f2","f3"].map(k=>vowels[v][k])
const distance = (x,y) => Math.hypot(...x.map((v,i)=>v-y[i]))
const move = (v,ms,scale) => approach(goal(v),tausMs.map(t=>Math.exp(-ms/(scale*t))))
function validate(seq,ms,scale) {
  if (!/^[aiueo]{2,32}$/.test(seq) || !Number.isInteger(ms) || ms<10 || ms>500 || ms%10 ||
      !Number.isFinite(scale) || scale<=0) throw RangeError("vowels, 10–500 ms in hops, positive scale required")
}

// Position at each hop end. The first vowel is already at its target.
export function track(seq,ms,scale) {
  validate(seq,ms,scale)
  const rows=[], ends=[]
  let x=goal(seq[0])
  for (const v of seq) {
    const step=move(v,10,scale)
    for(let t=0;t<ms;t+=10) {
      x=apply(step,x)
      rows.push({...vowels[v], f0:285, driveDb:-27, f1:x[0],f2:x[1],f3:x[2]})
    }
    ends.push(x)
  }
  return { rows, ends }
}

export function render(seq,ms,scale,seed=20260419) {
  const {rows}=track(seq,ms,scale)
  const pcm=decodeDm02(buildDm02Bytes(rows),{seed})
  if(pcm.length!==rows.length*DM02_HOP || !pcm.every(Number.isFinite)) throw Error("bad render")
  return pcm
}

// Isolated A -> B miss, versus AB/BA from a common E followed by I.
// Normalize all distances by the same target separation, before quantization.
export function experiment(a,b,ms,scale) {
  validate(a+b,ms,scale)
  if(a.length!==1 || b.length!==1 || a===b) throw RangeError("two distinct targets required")
  const A=move(a,ms,scale), B=move(b,ms,scale), I=move("i",ms,scale)
  const norm=distance(goal(a),goal(b))
  const end=ops=>apply(word(ops),goal("e"))
  const gap=(...tail)=>distance(end([A,B,...tail]),end([B,A,...tail]))/norm
  return {pair:a+b,ms,scale,miss:distance(apply(B,goal(a)),goal(b))/norm,
    swap:gap(),afterI:gap(I),predictedAfterI:Math.hypot(...swapGap(A,B,I))/norm}
}

export function sweep() {
  const cases=[]
  for(const [i,a] of [..."aiueo"].entries()) for(const b of "aiueo".slice(i+1))
    for(const ms of [60,120]) for(const scale of [1,2,4,8]) cases.push(experiment(a,b,ms,scale))
  return cases
}

// Compare rendered spectra to a matched near-instant target control.
// This is a sensitivity measure, not a formant estimate.
export function audioCheck(seq,ms,scale) {
  const reference=render(seq,ms,0.001), trial=render(seq,ms,scale)
  const frame=(x,i)=>x.subarray((i-1)*DM02_HOP,i*DM02_HOP)
  return [...seq].slice(1).map((v,j)=>{
    const i=(j+2)*ms/10
    return {v,endMs:i*10,bandTV:compare(frame(reference,i),frame(trial,i)).bandTV}
  })
}
