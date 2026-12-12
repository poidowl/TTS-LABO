import {readFileSync,writeFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {encodeWavToKoe,renderKoeToWav} from '../carbon/koe_codec.mjs';
const x=Float32Array.from(new Float64Array(Uint8Array.from(readFileSync('ref.f64')).buffer));
const ms=[];
let y, data;
for(let i=0;i<6;i++){
  let start=performance.now();
  data=encodeWavToKoe(x,24000);
  const mid=performance.now();
  y=renderKoeToWav(data);
  if(i) ms.push([mid-start,performance.now()-mid]);
}
writeFileSync('Carbon.json',JSON.stringify({ms,bytes:data.byteLength,rss_kib:process.resourceUsage().maxRSS}));
writeFileSync('Carbon.koe',data);
writeFileSync('Carbon.f64',Float64Array.from(y.pcm));
