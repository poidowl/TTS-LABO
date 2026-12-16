import fs from 'node:fs';
import {encodeRiffWav16} from '../../koe/src/wav_io.mjs';
import {writeHost,readHost} from './host.mjs';
const [op,value,file,kind]=process.argv.slice(2);
if(!file||!value||!['write','read'].includes(op))
  throw Error('write <kana> <new.koe> [0|1|2]  or  read <score.koe> <new.wav>');
if(op==='write') {
  const b=writeHost(value,{source:kind==null?1:Number(kind)});
  fs.writeFileSync(file,b,{flag:'wx'});
} else {
  const y=readHost(fs.readFileSync(value));
  // One bounded output gain for 16-bit export. Never change the stored score.
  const peak=y.reduce((a,x)=>Math.max(a,Math.abs(x)),0);
  const gain=peak > 0.90 ? 0.90/peak : 1;
  fs.writeFileSync(file,encodeRiffWav16(y.map(x=>x*gain),24000),{flag:'wx'});
}
