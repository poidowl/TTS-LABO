// Offline probes for v1 files. No change to the KOE1 wire format or to playback.
import {
  FRAME_BYTES, HEADER_BYTES, KOE_VERSION, VOICED_HZ_GRID as grid,
  computeMinimumPhaseGrid, fftRadix2, hzToErb, parseKoeBytes
} from '../../koe/src/koe_codec.mjs';
import {lfPulse, PULSES} from './fixture.mjs';

const tau = 2 * Math.PI;
const wrap = x => Math.atan2(Math.sin(x), Math.cos(x));
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// Use this stricter envelope for the edit operation only. Some legacy
// applications explicitly allow a header-only silence or trailing data.
export function exactRows(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < HEADER_BYTES)
    throw TypeError('Expected complete KOE1 bytes');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const hop = dv.getUint16(14, true), count = dv.getUint32(10, true);
  if (!hop || !count || bytes.length !== HEADER_BYTES + Math.ceil(count/hop)*FRAME_BYTES)
    throw RangeError('Incomplete or surplus KOE1 rows');
  if (dv.getUint16(4, true) !== 1 || KOE_VERSION !== 1)
    throw RangeError('Expected KOE1 v1');
  return parseKoeBytes(bytes);
}

// Phase of the normalized triple product for i+j=k. Operates on a row's
// *residuals*. This is not the bispectrum of a waveform. The 16 coordinates
// are redundant: at most 7 independent angles for 8 supported harmonics.
export function relations(angles, first=1) {
  const result=[];
  for (let i=first; i<angles.length; i++) {
    for (let j=i; i+j<=angles.length; j++) {
      const a=angles[i-1]+angles[j-1]-angles[i+j-1];
      result.push(Math.cos(a),Math.sin(a));
    }
  }
  return result;
}

export function minAt(db, pitch, sr, count=8) {
  const mp=computeMinimumPhaseGrid(db,sr);
  return Array.from({length:count},(_,j)=>{
    const u=Math.min(mp.length-1,(mp.length-1)*2*(j+1)*pitch/sr);
    const i=Math.min(mp.length-2,Math.floor(u));
    return mp[i]+(u-i)*(mp[i+1]-mp[i]);
  });
}

// Change the spectral envelope and keep a specified total-phase change.
// min(old) + residual(old) + requested = min(new) + residual(new) mod 2π.
// The full relation holds at the row centre before playback interpolation.
// A reader tapering H7/8 to a prior or ignoring these fields breaks it.
export function remap(bytes, action) {
  const {frames,sr}=exactRows(bytes);
  const result = Uint8Array.from(bytes); // copy even for Node Buffer
  frames.forEach(({f0,voicedDb,lowPhase},i)=>{
    if (!(f0>0)) return;
    const edit=action({f0,db:Array.from(voicedDb),index:i});
    if (!edit) return;
    const {deltaDb,deltaPhase,compensate=1}=edit;
    if (deltaDb?.length!==28 || deltaPhase?.length!==8 ||
        ![...deltaDb,...deltaPhase,compensate].every(Number.isFinite))
      throw TypeError('Expected 28 and 8 finite deltas');
    const off=HEADER_BYTES+i*FRAME_BYTES;
    const next=voicedDb.map((db,j)=>{
      const x=clamp(Math.round(2*(db+deltaDb[j]+95)),0,255);
      result[off+4+j]=x;
      return x*.5-95;
    });
    const a=minAt(voicedDb,f0,sr), b=minAt(next,f0,sr);
    for(let k=0;k<8;k++) {
      const d=lowPhase[k]+deltaPhase[k]+compensate*(a[k]-b[k]);
      if (!Number.isFinite(d)) throw RangeError('Phase overflow');
      result[off+32+k]=Math.round((wrap(d)+Math.PI)*256/tau)&255;
    }
  });
  return result;
}

function harmonics(shape) {
  const [te,ta]=PULSES[shape];
  const N=8192, im=new Float64Array(N);
  const re=Float64Array.from({length:N},(_,i)=>lfPulse(i/N,te,ta));
  fftRadix2(re,im,false);
  return Array.from({length:120},(_,i)=>{
    const h=i+1;
    return {db:20*Math.log10(Math.hypot(re[h],im[h])), angle:Math.atan2(im[h],re[h])+tau*h*te};
  });
}
const spectra=PULSES.map((_,i)=>harmonics(i));

// Intervene under a specified synthetic source hypothesis. It is the caller's
// assumption, never an inferred state of a real vocal fold. Source differences
// are indexed by harmonic number, the tract is left in frequency coordinates.
export function moveSource(bytes,{from=1,to=0,mix=1,compensate=1,phase=true,level=true}={}) {
  if (![from,to].every(i=>Number.isInteger(i)&&i>=0&&i<PULSES.length) ||
      !Number.isFinite(mix)||mix<0||mix>1 || !Number.isFinite(compensate))
    throw RangeError('Expected source indices 0..2, mix 0..1 and finite compensation');
  const change=spectra[to].map(({db,angle},i)=>({
    db:mix*(db-spectra[from][i].db),
    angle:phase?mix*wrap(angle-spectra[from][i].angle):0
  }));
  return remap(bytes,({f0,db})=>{
    if (from===to || mix===0) return null;
    const shift=Array.from(grid,hz=>{
      if (!level) return 0;
      const n=clamp(Math.floor(hz/f0),1,119);
      const w=clamp((hzToErb(hz)-hzToErb(n*f0))/(hzToErb((n+1)*f0)-hzToErb(n*f0)),0,1);
      return clamp(change[n-1].db*(1-w)+change[n].db*w,-20,20);
    });
    const sum=y=>y.reduce((s,v)=>s+10**(v/10),0);
    // Keep the sum across the 28 sampled powers prior to clipping. This is
    // not a loudness model. Keep the floor untouched.
    const gain=10*Math.log10(sum(db)/sum(db.map((v,i)=>v+shift[i])));
    return {deltaDb:shift.map((v,i)=>db[i]<=-95?0:v+gain),
      deltaPhase:change.slice(0,8).map(x=>x.angle),compensate};
  });
}
