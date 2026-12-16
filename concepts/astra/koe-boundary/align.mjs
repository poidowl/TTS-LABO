// Transfer a modeled articulation while keeping the recipient's pitch and timing.
// The caller supplies corresponding landmarks in seconds. No inferred alignment.
import {VOICED_HZ_GRID,hzToErb} from '../../koe/src/koe_codec.mjs';
import {exactRows} from './source.mjs';
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const lerp=(x,y,t)=>x+t*(y-x);
const erb0=hzToErb(VOICED_HZ_GRID[0]);
const span=hzToErb(VOICED_HZ_GRID[27])-erb0;
function level(db,f) {
  let p=0;
  for(let h=1;h<=120&&h*f<10900;h++) {
    const u=clamp(27*(hzToErb(h*f)-erb0)/span,0,27);
    const j=Math.min(26,Math.floor(u));
    p+=10**(lerp(db[j],db[j+1],u-j)/10);
  }
  return 10*Math.log10(p);
}

// Return the indices and weight of the interval surrounding x.
// Extrapolation on either side uses the closest endpoint.
function bounds(indices,x) {
  let a=0,b=indices.length-1;
  if(x<=indices[a])return [0,0,0];
  if(x>=indices[b])return [b,b,0];
  while(b-a>1) {
    const j=(a+b)>>1;
    if(x<indices[j])b=j; else a=j;
  }
  return [a,b,(x-indices[a])/(indices[b]-indices[a])];
}
export function alignArticulation(base,guide,landmarks,{shape=true,air=true}={}) {
  const a=exactRows(base),b=exactRows(guide);
  for(const h of [a,b]) {
    if(h.sr!==24000||h.hop!==240)throw RangeError('Expected 24 kHz and 10 ms');
    if(h.frames.some(r=>r.f0>0&&(r.f0<68||r.f0>650)))throw RangeError('Pitch out of study range');
  }
  if(!Array.isArray(landmarks)||landmarks.length<2||landmarks.some((p,k)=>
    !Array.isArray(p)||p.length!==2||p.some((x,j)=>!Number.isFinite(x)||
    x<0||x>[a,b][j].totalSamples/24000+1e-9||(k&&x<=landmarks[k-1][j]))))
    throw RangeError('Provide strictly increasing, paired times in seconds');
  const anchors=landmarks.map(p=>p[0]),end=anchors.at(-1);
  const times=b.frames.flatMap((r,i)=>r.f0>0?[i]:[]);
  if(!times.length&&shape)throw RangeError('Missing guide voicing');
  const result=Uint8Array.from(base);
  for(let i=0;i<a.frames.length;i++){
    const t=(i+.5)/100;
    if(t<anchors[0]||t>end)continue;
    const [l,r,w]=bounds(anchors,t);
    const u=clamp(100*lerp(landmarks[l][1],landmarks[r][1],w)-.5,0,b.frames.length-1);
    const off=16+52*i;
    if(air) {
      const j=Math.floor(u),k=Math.min(j+1,b.frames.length-1);
      for(let m=40;m<52;m++)result[off+m]=Math.round(lerp(guide[16+52*j+m],guide[16+52*k+m],u-j));
    }
    const {voicedDb:src,f0}=a.frames[i];
    if(!shape||f0===0)continue;
    const [v0,v1,x]=bounds(times,u);
    const mix=clamp((4-Math.min(Math.abs(u-times[v0]),Math.abs(u-times[v1])))/3,0,1);
    if(!mix)continue;
    const p=b.frames[times[v0]],q=b.frames[times[v1]];
    const next=src.map((db,j)=>lerp(db,lerp(p.voicedDb[j],q.voicedDb[j],x),mix));
    const gain=level(src,f0)-level(next,f0);
    for(let j=0;j<28;j++)result[off+4+j]=clamp(Math.round(2*(next[j]+gain+95)),0,255);
  }
  return result;
}
