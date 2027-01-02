// One independent presence bit per row for each stream. Interpolation uses
// *active* row indices. Like knots.mjs this packet exists for rate accounting
// only. No file extension or changes to the KOE1 decoder are required.
import {exactRows} from './source.mjs';

const pitch = r=>r[0]+256*r[1];
const little = x=>new DataView(x.buffer,x.byteOffset,x.length);
const even = (n,k)=>Array.from({length:k},(_,i)=>Math.round((n-1)*i/Math.max(1,k-1)));
const diff = d=>((d+384)&255)-128;

function stream(a) {
  let pos=160; // 16-byte header with probe magic, 4 experimental bytes
  function take(n) {
    const p=pos;
    pos+=n;
    if(pos>a.length*8) throw RangeError('Stream exceeds budget');
    return p;
  }
  return {
    pos:()=>pos,
    put(x,n) {
      let i=take(n);
      for(let j=0;j<n;j++,i++)a[i>>3]|=((x>>j)&1)<<(i&7);
    },
    get(n) {
      let i=take(n),x=0;
      for(let j=0;j<n;j++,i++)x|=((a[i>>3]>>(i&7))&1)<<j;
      return x;
    }
  };
}

// The budget is part of the experiment. Both sides compute identical counts.
// The mask, all positions, every peak and the unused tail count against it.
function layout(packet) {
  if(!(packet instanceof Uint8Array)||packet.length<20||little(packet).getUint32(0)!==0x4b4e5432)
    throw TypeError('Expected a stream probe');
  const v=little(packet), n=Math.ceil(v.getUint32(10,true)/v.getUint16(14,true));
  const b=packet[16], t=stream(packet);
  if(!Number.isSafeInteger(n)||n<1||n>65535||packet.length>20+54*n||
      b<2||b>8||packet[17]||packet[18]||packet[19])
    throw RangeError('Invalid experiment dimensions');
  const voiced=[],air=[];
  for(const a of [voiced,air])for(let i=0;i<n;i++)if(t.get(1))a.push(i);
  const voiceCost=24+37*b,airCost=8+13*b;
  const room=8*packet.length-t.pos();
  const full=voiced.length*voiceCost+air.length*airCost;
  const fraction=full?Math.min(1,room/full):0;
  let k=voiced.length?Math.max(1,Math.round(voiced.length*fraction)):0;
  if(air.length&&room-k*voiceCost<airCost&&k>1)k--;
  const u=Math.min(air.length,Math.floor((room-k*voiceCost)/airCost));
  if(u<0||(!u&&air.length))throw RangeError('Too little space for active streams');
  return {b,n,t,groups:[[voiced,k,4,32,3],[air,u,40,52,2]]};
}

export function packStreams(bytes,budget,{bits=4}={}) {
  const {nFrames:n}=exactRows(bytes);
  if(n>65535||!Number.isSafeInteger(budget)||budget<20||budget>20+54*n||
     !Number.isInteger(bits)||bits<2||bits>8)throw RangeError('Check budget and bit depth');
  const p=new Uint8Array(budget);
  p.set(bytes.subarray(0,16));
  p.set([75,78,84,50]); // KNT2
  p[16]=bits;
  const mask=stream(p),rows=[];
  for(let i=0;i<n;i++){
    const r=bytes.subarray(16+52*i,68+52*i);
    rows.push(r);
    mask.put(+!!pitch(r),1);
  }
  for(const r of rows)mask.put(+r.subarray(40).some(Boolean),1);
  const {b,t,groups}=layout(p),levels=2**b-1;
  for(const [a,k,lo,hi,meta] of groups){
    const voiced=lo===4,ids=even(a.length,k);
    const peaks=ids.map(i=>Math.max(...rows[a[i]].subarray(lo,hi)));
    for(let h=0;h<k;h++) {
      if(voiced)t.put(pitch(rows[a[ids[h]]]),16);
      t.put(peaks[h],8);
    }
    for(let h=0;h<k;h++){
      const r=rows[a[ids[h]]];
      t.put(Math.round(r[meta]*levels/255),b);
      for(const x of r.subarray(lo,hi))t.put(Math.round(x*levels/(peaks[h]||1)),b);
      if(voiced)for(const x of r.subarray(32,40))t.put(Math.round(x*2**b/256)&levels,b);
    }
  }
  return p;
}

export function expandStreams(packet) {
  const {b,n,t,groups}=layout(packet);
  const out=new Uint8Array(16+n*52),levels=2**b-1;
  out.set(packet.subarray(0,16));out.set([75,79,69,49]);
  const indices=[];
  for(const [a,k,lo,hi,meta] of groups){
    const voiced=lo===4,ids=even(a.length,k);
    indices.push(ids.map(i=>a[i]));
    const f=[],peak=[];
    for(let j=0;j<k;j++){
      if(voiced) {
        const hz=t.get(16);
        if(!hz)throw RangeError('Voiced anchor with no pitch');
        f.push(hz);
      }
      peak.push(t.get(8));
    }
    const rp=ids.map(()=>{
      const r=new Float64Array(52);
      r[meta]=t.get(b)*255/levels;
      for(let j=lo;j<hi;j++)r[j]=t.get(b)/levels;
      if(voiced)for(let j=32;j<40;j++)r[j]=t.get(b)*2**(8-b);
      return r;
    });
    let h=0;
    for(let i=0;i<a.length;i++){
      while(h+1<k&&i>=ids[h+1])h++;
      const s=16+52*a[i],x=rp[h],y=rp[h+1]||x;
      const u=x===y?0:(i-ids[h])/(ids[h+1]-ids[h]);
      const read=c=>c[h]+u*((c[h+1]??c[h])-c[h]);
      const mx=read(peak);
      if(voiced){
        const v=Math.round(read(f));
        out[s]=v;out[s+1]=v>>8;
        for(let j=32;j<40;j++)out[s+j]=Math.round(x[j]+u*diff(y[j]-x[j]));
      }
      out[s+meta]=Math.round(x[meta]+u*(y[meta]-x[meta]));
      for(let j=lo;j<hi;j++)out[s+j]=Math.round(mx*(x[j]+u*(y[j]-x[j])));
    }
  }
  const usedBits=t.pos();
  while(t.pos()<packet.length*8)
    if(t.get(Math.min(24,packet.length*8-t.pos())))throw RangeError('Nonzero padding');
  exactRows(out);
  return {bytes:out,indices,usedBits};
}
