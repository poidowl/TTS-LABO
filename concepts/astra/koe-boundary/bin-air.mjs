// One-sided power per analysis FFT bin, as written by the JS KOE1 analyser.
// Offline probe for a 48 kHz reader. The KOE1 score is the only input at playback.
import {hzToErb, AIR_ERB_MIN, AIR_ERB_MAX, fftRadix2} from '../../koe/src/koe_codec.mjs';

export function renderBinAir({frames, sr, hop, totalSamples, byteLength}, seed=421) {
  if (!Number.isInteger(sr) || sr<8000 || sr>96000 ||
      !Number.isInteger(hop) || hop/sr<.002 || hop/sr>.04 ||
      !Number.isInteger(totalSamples) || totalSamples<1 || totalSamples>sr*1800 ||
      byteLength!==16+52*frames.length || frames.length!==Math.ceil(totalSamples/hop))
    throw RangeError('Expected complete KOE1 rows, 8–96 kHz, 2–40 ms, up to 30 min');
  const rate=48000, step=hop*rate/sr;
  let N=512;
  while (N<2*step || N<512*rate/sr) N*=2;
  const amplitude=N*Math.sqrt(.5*512*rate/(N*sr));
  const out=new Float32Array(Math.round(totalSamples*rate/sr));
  const a=new Float64Array(N), b=new Float64Array(N), bins=[];
  for (let i=1;i<N/2;i++) {
    const hz=i*rate/N;
    if (hz<55 || hz>11500 || hz>=sr/2) continue;
    const e=11*(hzToErb(hz)-AIR_ERB_MIN)/(AIR_ERB_MAX-AIR_ERB_MIN);
    const x=Math.min(11,Math.max(0,e)), l=Math.min(10,Math.floor(x));
    bins.push([i,l,x-l]);
  }
  for (let k=0;k<frames.length;k++) {
    const db=frames[k].airBinDb;
    a.fill(0); b.fill(0);
    for (const [i,l,u] of bins) {
      // Advance even when this bin is empty. Editing a breath must not reseed a later one.
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const d=db[l]*(1-u)+db[l+1]*u;
      if (d<=-94.5) continue;
      const phase=2*Math.PI*(seed>>>8)/16777216;
      const mag=amplitude*10**(d/20);
      a[N-i]=a[i]=mag*Math.cos(phase);
      b[N-i]=-(b[i]=mag*Math.sin(phase));
    }
    fftRadix2(a,b,true);
    // Square-root Hann. Adjacent independent blocks sum to constant expected
    // power in the interior. Keep the absolute clock for non-integer strides.
    const start=(k*hop+(hop>>1)-hop)*rate/sr;
    const first=Math.ceil(start-.5);
    const end=Math.min(out.length,Math.ceil(start+2*step-.5));
    for (let j=Math.max(0,first);j<end;j++) {
      const w=.5-.5*Math.cos(Math.PI*(j+.5-start)/step);
      out[j]+=a[j-first]*Math.sqrt(w);
    }
  }
  return out;
}

// Calibration for the encoder only. The legacy decision to keep a periodic row,
// and all fields other than the 12 air coefficients, remain unchanged.
function tapPower(t) {
  const x=t-Math.floor(t), x2=x*x, x3=x2*x;
  return (-.5*x*(1-x)**2)**2+(1-2.5*x2+1.5*x3)**2
    +(.5*x+2*x2-1.5*x3)**2+(-.5*x2+.5*x3)**2;
}

export function fitAirRow(pcm,out,sr,hop,k,f0,pitches,lo,hi,alpha,beta,sample,sweep) {
  const start=k*hop, len=lo.length, mid=start+(len>>1), period=sr/f0;
  let slope=0;
  if (sweep) {
    const ok=g=>g>0 && Math.abs(g-f0)<.25*f0;
    const l=pitches[k-1], r=pitches[k+1];
    slope=ok(l)&&ok(r) ? (r-l)/(2*hop) : ok(l) ? (f0-l)/hop : ok(r) ? (r-f0)/hop : 0;
    if (Math.abs(slope)*(hop/2+period)>.23*f0) slope=0;
  }
  // Integral over one cycle of a local linear F0 trajectory.
  const delay=(f,sign)=>2*sign*sr/(f+Math.sqrt(f*f+sign*2*slope*sr));
  let xx=1e-10, xy=0, yy=1e-10, ax=0, ay=0, p=0, q=0;
  for (let i=0;i<len;i++) {
    const n=start+i, f=f0+slope*(n-mid);
    const u=slope ? n+delay(f,-1) : n-period;
    const v=slope ? n+delay(f,1) : n+period;
    // No independence assumption for taps copied from a clamped edge.
    if (u>=1 && u<pcm.length-2) p+=tapPower(u);
    if (v>=1 && v<pcm.length-2) q+=tapPower(v);
    if (slope) {
      const x=lo[i]=sample(pcm,u), y=hi[i]=sample(pcm,v);
      xx+=x*x; xy+=x*y; yy+=y*y; ax+=x*pcm[n]; ay+=y*pcm[n];
    }
  }
  if (slope) {
    // Constrained two-variable regression. The correlated predictors
    // require checking the four edges as well as the interior solution.
    const det=xx*yy-xy*xy, bound=x=>Math.min(1.25,Math.max(0,x));
    const cost=(a,b)=>a*a*xx+2*a*b*xy+b*b*yy-2*(ax*a+ay*b);
    function trial(a,b) { if (cost(a,b)<cost(alpha,beta)) { alpha=a; beta=b; } }
    if (det>1e-14) trial(bound((ax*yy-ay*xy)/det),bound((ay*xx-ax*xy)/det));
    for (const edge of [0,1.25]) {
      trial(edge,bound((ay-edge*xy)/yy));
      trial(bound((ax-edge*xy)/xx),edge);
    }
  }
  const norm=Math.sqrt(1+(p*alpha**2+q*beta**2)/len);
  for (let i=0;i<len;i++) out[start+i]=(pcm[start+i]-(alpha*lo[i]+beta*hi[i]))/norm;
}
