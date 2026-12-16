// Diagnostic packet for a pitch-synchronous relative-angle experiment.
// RP09 intentionally fails the KOE1 magic check. It is not an interchange format.
import {encodeWavToKoe, parseKoeBytes} from './concepts/koe/src/koe_codec.mjs';
export function encodeRelativeTrial(pcm,sr,options={}) {
  const angles = [];
  const z=encodeWavToKoe(pcm,sr,{...options, harm(i,f,db,phi) {
    if (phi.length<9) throw Error('RP09 requires nine measured partials in every voiced row');
    const bytes=new Uint8Array(8);
    for(let h=2;h<=9;h++){
      const a=phi[h-1]-h*phi[0];
      bytes[h-2]=Math.round(128+a*128/Math.PI)&255;
    }
    angles[i]=bytes;
    options.harm?.(i,f,db,phi);
  }});
  const meta=parseKoeBytes(z);
  for (let i=0;i<meta.nFrames;i++) {
    if (meta.frames[i].f0>0) {
      if (!angles[i]) throw Error('Missing phase measurement');
      z.set(angles[i],16+52*i+32);
    }
  }
  z.set([82,80,48,57]);
  return z;
}
