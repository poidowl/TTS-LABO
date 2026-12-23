import stock from '../sparkless.cjs';
import connect from '../sparkless-connected.cjs';
import {encode132} from './encoder.mjs';
import {strict as assert} from 'node:assert';
export const level=x=>10*Math.log10(Math.max(1e-25,x));
function analytic(id, f, slope, q, dq, count) {
  // Flat density at integer 50 Hz bins. Keep qLevel exact for all 24 tones.
  const frames=Array.from({length:count},(_,i)=>{
    const hz=f+i*slope, mag=10**((q+i*dq-210)/40);
    const total=24*hz+50*Math.max(0,236-Math.floor(24.5*hz/50)-1);
    const row=Array(141).fill(0);
    row[140]=level(mag*mag*total/(2*hz));
    return {hz,row};
  });
  const bytes=Buffer.from(encode132(frames));
  for(let i=0;i<count;i++)for(let h=0;h<24;h++)assert.equal(bytes[16+132*i+4*h+2],q+i*dq);
  const old=stock(bytes,{atomsOnly:true});
  const now=connect(bytes,{atomsOnly:true,connectHarmonics:true});
  let original=0, a=0,b=0,points=0;
  for(let n=240+480;n<old.length-240-480;n++){
    const t=(n-240)/480;
    let reference=0;
    for(let h=1;h<=24;h++)reference+=10**((q+t*dq-210)/40)*Math.cos(2*Math.PI*h*0.01*(f*t+slope*t*t/2));
    original+=reference**2;
    a+=(old[n]-reference)**2;b+=(now[n]-reference)**2;points++;
  }
  return {id,points,before:level(a/original),after:level(b/original)};
}
const result=[analytic('constant',275,0,124,0,32),analytic('rise',275,0,98,1,34),analytic('fall',275,0,131,-1,34),analytic('sweep',250,6.25,124,0,12),analytic('sweep-down',325,-6.25,124,0,12),analytic('fractional',258,.73,124,0,64)];
console.log(JSON.stringify(result,null,2));
