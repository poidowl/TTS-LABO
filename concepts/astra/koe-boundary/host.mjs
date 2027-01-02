// Kana → waveguide guide → KOE1 v1 → independent playback.
// No guide samples, reference recordings, trained weights or sidecars at playback.
import {synthKuda} from '../../../src/engines/kuda.mjs';
import {encodeWavToKoe,renderKoeToWav} from '../../koe/src/koe_codec.mjs';
import {moveSource,exactRows} from './source.mjs';

export function writeHost(text,{preset='kawaii',rate=1,hz,source=1,mix=1,
    guide=true,cycleWindow='hann4'}={}) {
  if(typeof text!=='string'||!text.trim())throw TypeError('Expected kana text');
  if(!['kawaii','astra','clear','amae','genki'].includes(preset) ||
     !Number.isFinite(rate)||rate<.65||rate>1.6 ||
     (hz!=null && !(Number.isFinite(hz)&&hz>=140&&hz<=380)))
    throw RangeError('Use a known preset, rate 0.65–1.6 and optional pitch 140–380 Hz');
  const opts={srOut:24000,roomScale:0,preset,rate};
  if(hz!=null) opts.hz=hz;
  const {sc,sr,samples}=synthKuda(text,opts);
  if(!sc.events.some(x=>x.v||x.kind==='N'))throw RangeError('No spoken mora');
  const hop=Math.round(sr*.01);
  const pitchGuide=guide?Float64Array.from({length:Math.ceil(samples.length/hop)},(_,j)=>{
    const i=Math.min(sc.n-1,Math.floor((j+.5)*hop/sr/sc.fpz+1e-9));
    return sc.voicedBool[i] ? Math.min(650,Math.max(68,sc.f0_fr[i])) : 0;
  }):undefined;
  const bytes=encodeWavToKoe(samples,sr,{pitchGuide,cycleWindow});
  // This is an intervention based on a hypothetical source, not identification.
  return moveSource(bytes,{from:1,to:source,mix});
}

export function readHost(bytes) {
  const {sr}=exactRows(bytes);
  if(sr!==24000)throw RangeError('Host demo expects a 24 kHz score');
  return renderKoeToWav(bytes,{matchAirBins:true}).pcm;
}
