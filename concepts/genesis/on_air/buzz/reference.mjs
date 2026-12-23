import {phaseResponse,linear} from './encoder.mjs';
export function truth({row,hz,angle}){
  const phi=phaseResponse(row),env=row.slice(0,129),ap=row.slice(129,134);
  const weight=(f)=>10**(.1*linear(env,f/93.75));
  const a=f=>linear(ap,f/3000)**2;
  // Same stationary synthesis target as encode132 before quantization,
  // evaluated at dense intermediate times. The residual itself is not drawn.
  let power=0,body=0,h1=0;
  for(let k=1;k<=24;k++){
    const f=k*hz;
    const p=weight(f)*hz*(1-a(f));
    power+=p;
    const v=Math.sqrt(2*p)*Math.cos(k*angle+linear(phi,f/93.75));
    if(k===1)h1=v;
    body+=v;
  }
  for(let f=200;f<11800;f+=50)power+=50*weight(f)*(f<=24.5*hz?a(f):1);
  const scale=Math.sqrt(10**(.1*row[140])/power);
  return [body*scale,h1*scale];
}
