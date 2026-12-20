// Two monoids and their observations. Neither equality predicts human identity.
import assert from 'node:assert/strict'

// Utterance: concatenate instructions. Interpretation of repeated holds is a contract.
export function speech(s, mode='count') {
  if(!['count','flag'].includes(mode)) throw Error('hold mode')
  return mode==='flag' ? s.replace(/ー+/gu,'ー') : s
}

// Phonation: concatenate actual pressure samples, with an exact boundary statistic.
// Summary of the empty signal is null. Energy is additive, RMS itself is not.
export function join(a,b) {
  if(!a || !b) return a??b
  return {n:a.n+b.n, energy:a.energy+b.energy, first:a.first,last:b.last,
    jump:Math.max(a.jump,b.jump,Math.abs(b.first-a.last))}
}
export function observe(x) {
  if(!x.length) return null
  let energy=0, jump=0, prior=x[0]
  for(const v of x){
    if(!Number.isFinite(v)) throw Error('nonfinite PCM')
    energy+=v*v
    jump=Math.max(jump,Math.abs(v-prior))
    prior=v
  }
  return {n:x.length,energy,first:x[0],last:prior,jump}
}

// Quantized PCM. Exact positive proportionality by cross-products, no tolerance.
// Only one global gain may disappear. Two silent clips must have equal length.
export function sameShape(a,b){
  if(!(a instanceof Int16Array && b instanceof Int16Array)) throw Error('PCM16 required')
  if(a.length!==b.length) return false
  const i=a.findIndex(v=>v!==0)
  if(i<0) return b.every(v=>v===0)
  return a[i]*b[i]>0 && a.every((v,j)=>v*b[i]===b[j]*a[i])
}

// For a single task, can we recover the intended label using only the observation?
// Report collisions, unstable labels, abstentions, and minimum unavoidable errors
// of ANY deterministic lookup table on these equally weighted rows.
export function audit(rows,input,output){
  const groups=new Map(), inverse=new Map(), unknown=[], ids=new Set()
  function add(map,key,value,id){
    if(!map.has(key)) map.set(key,new Map())
    const bucket=map.get(key)
    if(!bucket.has(value)) bucket.set(value,[])
    bucket.get(value).push(id)
  }
  for(const r of rows){
    assert.ok(typeof r.id==='string' && r.id && !ids.has(r.id))
    ids.add(r.id)
    const x=input(r),y=output(r)
    if(x==null||y==null||y===''){unknown.push(r.id);continue}
    assert.ok(typeof x==='string' && typeof y==='string')
    add(groups,y,x,r.id)
    add(inverse,x,y,r.id)
  }
  const conflicts=m=>[...m].filter(([,g])=>g.size>1).map(([key,g])=>({key,classes:Object.fromEntries(g)}))
  const known=rows.length-unknown.length
  let hits=0
  for(const group of groups.values()) hits+=Math.max(...[...group.values()].map(a=>a.length))
  return {known,unknown,unavoidable:known-hits,collisions:conflicts(groups),splits:conflicts(inverse)}
}
