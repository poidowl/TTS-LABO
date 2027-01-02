// KOE1, two analysis clocks. No times, flags or PCM are sent out of band.
import {encodeWavToKoe as encode,parseKoeBytes as parse} from './concepts/koe/src/koe_codec.mjs';
import {propose} from './contour.mjs';

// Subdivide rows, interpolate a continuous pitch only WITHIN voiced runs,
// then remeasure from the PCM. Never interpolate the angular bytes.
export function subdivide(pcm, base, factor=2, opts={}) {
  const {sr,hop,totalSamples,nFrames,frames,byteLength}=parse(base);
  if(!Number.isInteger(factor) || factor<1 || hop%factor || totalSamples!==pcm.length ||
     byteLength!==16+nFrames*52 || Math.ceil(totalSamples/hop)!==nFrames)
    throw Error('Expected a matching complete score and an integer divisor of hop');
  const step=hop/factor, count=Math.ceil(totalSamples/step);
  const center = (i,h) => i*h+(Math.min(h,totalSamples-i*h)>>1);
  const force = new Float64Array(count);
  for(let k=0; k<count; k++) {
    const i=Math.floor(k/factor);
    const f=frames[i].f0;
    if(!f)continue;
    const t=center(k,step), mid=center(i,hop);
    const j=i+(t<mid?-1:1);
    const g=frames[j]?.f0;
    force[k]=g? f+(g-f)*(t-mid)/(center(j,hop)-mid):f;
  }
  return encode(pcm,sr,{direct:true,...opts,force,hop:step});
}

export function encodeTwoClocks(pcm,sr,opts={}) {
  const step=Math.max(1,Math.round(.005*sr));
  const base=encode(pcm,sr,{hop:2*step,contour:propose,fixedVertex:opts.fixedVertex});
  return subdivide(pcm,base,2,opts);
}
