import test from 'node:test'
import assert from 'node:assert/strict'
import {join,observe,speech,sameShape,audit} from './ports.mjs'
test('all cuts, including empty and the biggest jump',()=>{
 const x=[1,2,-8,0,4]
 for(let i=0;i<=x.length;i++)for(let j=i;j<=x.length;j++){
  const [a,b,c]=[x.slice(0,i),x.slice(i,j),x.slice(j)].map(observe)
  assert.deepEqual(join(join(a,b),c),observe(x))
  assert.deepEqual(join(a,join(b,c)),observe(x))
 }
})
test('local gain equivalence fails under concatenation',()=>{
 const eq=(a,b)=>sameShape(Int16Array.from(a),Int16Array.from(b))
 assert.ok(eq([1],[2])&&eq([1],[1]))
 assert.ok(!eq([1,1],[2,1])&&eq([1,1],[2,2]))
 assert.ok(!eq([1],[-1])&&eq([0],[0])&&!eq([0],[1]))
})
test('hold flag is a quotient compatible with context',()=>{
 const f=x=>speech(x,'flag')
 assert.notEqual(speech('よー'),speech('よーー'))
 for(const a of ['','よ','よー','よーー'])for(const b of ['ー','ーーてつ','てつ']){
  assert.equal(f(a+b),f(f(a)+f(b)))
 }
})
test('many-to-one differs from one-to-many and from missing',()=>{
 const rows=['ax','ax','bx','ay','a'].map(([x,y],i)=>({id:String(i),x,y}))
 const a=audit(rows,r=>r.x,r=>r.y)
 assert.deepEqual([a.known,a.unavoidable,a.collisions.length,a.splits.length,a.unknown],[4,1,1,1,['4']])
 assert.throws(()=>audit([rows[0],rows[0]],r=>r.x,r=>r.y))
})
