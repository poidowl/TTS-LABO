// A state is (F1,F2,F3) in Hz. An action is x -> k*x + d,
// with componentwise multiplication. In then(A,B), A is heard first.
const zip = (a,b,f) => a.map((x,i)=>f(x,b[i]))
const plus = (x,y)=>x+y
const mul = (x,y)=>x*y
function vector(v) {
  if (!Array.isArray(v) || v.length!==3 || !Array.from(v).every(Number.isFinite))
    throw TypeError("expected three finite coordinates")
  return Object.freeze([...v])
}
function action(k,d) {
  return Object.freeze({k:vector(k),d:vector(d)})
}

export const identity = action([1,1,1],[0,0,0])

export function approach(target, retention) {
  const g=vector(target), k=vector(retention)
  if (k.some(r=>r<0 || r>1)) throw RangeError("retention outside [0,1]")
  return action(k,zip(g,k,(v,r)=>(1-r)*v))
}

export function apply(op,x) {
  return zip(zip(op.k,vector(x),mul),op.d,plus)
}

export function then(a,b) {
  return action(zip(a.k,b.k,mul),apply(b,a.d))
}

export function word(ops) {
  return ops.reduce(then,identity)
}

// Difference (A then B then S) minus (B then A then S).
// Common prefix and suffix offsets cancel. Does not evaluate either trajectory.
export function swapGap(a,b,suffix=identity) {
  return a.k.map((r,i)=>suffix.k[i]*((1-r)*b.d[i]-(1-b.k[i])*a.d[i]))
}
