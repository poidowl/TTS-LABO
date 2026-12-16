// Timing cost experiment, not an alternate playback format. Use only the
// recovered KOE1 score in a player. The in-memory packet carries every knot.
import {exactRows} from './source.mjs';
const strategies=['uniform','length','split','edges'];
const phi=2*Math.PI/256;
const pitch=r=>r[0]+256*r[1];
const wrap8=x=>((x+384)&255)-128;
const amp=x=>x===0?0:10**((x-190)/120);
function point(r) {
  const p=pitch(r);
  // Fixed descriptive coordinate system. Compress levels to power^(1/6).
  // Angles get a small weight only on strongly supported voiced rows.
  const v=Array.from(r.subarray(4,32),x=>p?amp(x):0);
  const a=Array.from(r.subarray(40),amp);
  const strength=Math.min(1,Math.max(...v)*2);
  const t=Math.min(1,Math.max(...a)*6);
  const x=[p ? .85 : 0,p ? .6*Math.log2(p/8192) : 0,strength*r[3]/510,t*(r[2]-128)/255];
  for(const y of v)x.push(.6*y);
  for(const y of a)x.push(1.2*y);
  for(const y of r.subarray(32,40))
    x.push(.09*strength*Math.cos(phi*y),.09*strength*Math.sin(phi*y));
  return x;
}
function dist(a,b,c,u) {
  let z=0;
  for(let j=0;j<a.length;j++){
    const d=a[j]-b[j]-u*(c[j]-b[j]);
    z+=d*d;
  }
  return z;
}
const even=(n,k)=>Array.from({length:k},(_,i)=>Math.round((n-1)*i/Math.max(1,k-1)));
function byLength(x,k) {
  const n=x.length, s=[0], take=[0];
  for(let i=1;i<n;i++)s.push(s[i-1]+Math.sqrt(dist(x[i],x[i-1],x[i-1],0)));
  if(s[n-1]===0)return even(n,k);
  for(let j=1,i=1;j<k-1;j++) {
    const goal=s[n-1]*j/(k-1);
    i=Math.max(i,take[j-1]+1);
    // Walk across long constant stretches as well.
    while(i<n-k+j && s[i]<goal && Math.abs(s[i+1]-goal)<=Math.abs(s[i]-goal))i++;
    take.push(i);
  }
  take.push(n-1);
  return take;
}

// Each segment offers its least well described interior point. Keep the
// largest squared departure in a max-heap, splitting that segment next.
function bySplit(x,k,rows,edges) {
  const n=x.length, keep=new Set([0,n-1]), heap=[];
  if(edges){
    const front=[];
    for(let i=1;i<n;i++)if(Boolean(pitch(rows[i]))!==Boolean(pitch(rows[i-1])))front.push(i-1,i);
    if(new Set([...keep,...front]).size<=k)for(const i of front)keep.add(i);
  }
  const ordered=[...keep].sort((a,b)=>a-b);
  function offer(a,b) {
    if(b-a<2)return;
    let idx=(a+b)>>1,cost=0;
    for(let j=a+1;j<b;j++){
      const d=dist(x[j],x[a],x[b],(j-a)/(b-a));
      if(d>cost){cost=d;idx=j;}
    }
    // Split equal plateaus near the middle, not one row at a time.
    if(cost<1e-18){idx=(a+b)>>1;cost=1e-25*(b-a);}
    let i=heap.length;
    while(i>0) {
      const par=(i-1)>>1;
      if(heap[par].cost>=cost)break;
      heap[i]=heap[par];i=par;
    }
    heap[i]={a,b,idx,cost};
  }
  for(let i=1;i<ordered.length;i++)offer(ordered[i-1],ordered[i]);
  while(keep.size<k){
    const {a,b,idx}=heap[0],last=heap.pop();
    if(heap.length) {
      let i=0;
      while(2*i+1<heap.length){
        let child=2*i+1;
        if(child+1<heap.length&&heap[child+1].cost>heap[child].cost)child++;
        if(heap[child].cost<=last.cost)break;
        heap[i]=heap[child];i=child;
      }
      heap[i]=last;
    }
    keep.add(idx);offer(a,idx);offer(idx,b);
  }
  return [...keep].sort((a,b)=>a-b);
}
export function packExperiment(bytes,budget,{strategy='edges',nearest=false}={}){
  const {nFrames:n}=exactRows(bytes);
  if(n>65535||!Number.isSafeInteger(budget)||budget<20||budget>20+54*n)
    throw RangeError('Budget or row count outside experiment');
  const tag=strategies.indexOf(strategy);
  if(tag<0)throw RangeError('Unknown strategy');
  const k=Math.min(n,Math.floor((budget-20)/(tag?54:52)));
  if(k<Math.min(2,n))throw RangeError('Insufficient budget for both endpoints');
  const rows=Array.from({length:n},(_,i)=>bytes.subarray(16+i*52,68+i*52));
  let ids;
  if(!tag||k===n||k<=2)ids=even(n,k);
  else {
    const x=rows.map(point);
    ids=tag===1?byLength(x,k):bySplit(x,k,rows,tag===3);
  }
  const out=new Uint8Array(budget);
  out.set(bytes.subarray(0,16));out.set([75,78,84,48]);out.set([tag,+Boolean(nearest),k&255,k>>8],16);
  const dv=new DataView(out.buffer);
  let p=20;
  for(const i of ids) {
    if(tag){dv.setUint16(p,i,true);p+=2;}
    out.set(rows[i],p);p+=52;
  }
  return out;
}
export function expandExperiment(packet) {
  if(!(packet instanceof Uint8Array)||packet.length<20)throw TypeError('Expected a packet');
  const dv=new DataView(packet.buffer,packet.byteOffset,packet.byteLength);
  if(dv.getUint32(0)!==0x4b4e5430)throw RangeError('Expected the in-memory KNT0 probe');
  const tag=packet[16],nearest=packet[17],k=dv.getUint16(18,true);
  const n=Math.ceil(dv.getUint32(10,true)/dv.getUint16(14,true));
  if(!Number.isSafeInteger(n)||!n||n>65535||k<Math.min(n,2)||k>n||tag>=strategies.length||nearest>1||
     packet.length<20+k*(tag?54:52)||packet.length>20+n*54)
    throw RangeError('Invalid experiment dimensions');
  const ids=even(n,k), b=new Uint8Array(16+n*52);
  b.set(packet.subarray(0,16)); b.set([75,79,69,49]);
  let p=20;
  for(let j=0;j<k;j++){
    if(tag){ids[j]=dv.getUint16(p,true);p+=2;}
    if((j===0&&ids[j])||(j===k-1&&ids[j]!==n-1)||ids[j]>=n||(j>0&&ids[j]<=ids[j-1]))
      throw RangeError('Invalid experiment clock');
    b.set(packet.subarray(p,p+52),16+52*ids[j]);p+=52;
  }
  if(packet.subarray(p).some(Boolean))throw RangeError('Nonzero padding');
  for(let j=1;j<k;j++){
    const i0=ids[j-1],i1=ids[j];
    const a=b.subarray(16+52*i0,68+52*i0),c=b.subarray(16+52*i1,68+52*i1);
    const f=pitch(a),g=pitch(c);
    for(let i=i0+1;i<i1;i++){
      const r=b.subarray(16+52*i,68+52*i);
      const u=(i-i0)/(i1-i0);
      r.set(u<=.5?a:c);
      if(nearest)continue;
      if(f&&g){
        const s=Math.round(f+(g-f)*u);r[0]=s&255;r[1]=s>>8;
      }
      for(let m=2;m<52;m++) {
        if(m>=3&&m<40&&!(f&&g))continue;
        const delta=m>=32&&m<40?wrap8(c[m]-a[m]):c[m]-a[m];
        r[m]=Math.round(a[m]+u*delta)&255;
      }
    }
  }
  exactRows(b);
  return {bytes:b,indices:ids,used:p};
}
