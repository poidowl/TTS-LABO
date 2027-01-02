// Standalone fixture. Pulse and resonators adapted from src/engines/karui.mjs,
// see also tract.mjs. No recordings. The "source" label is a pulse family,
// not a person. The tract label identifies four resonators, not anatomy.
export const VOWELS = {
  a: [810, 1430, 2900, 3950, 115, 165, 240, 340],
  i: [340, 2500, 3350, 4200, 95,  175, 250, 340],
  u: [390, 1380, 2680, 3850, 105, 165, 235, 330],
  e: [540, 2140, 3020, 4050, 105, 165, 240, 340],
  o: [560, 1040, 2750, 3900, 110, 160, 240, 330],
  N: [350, 1260, 2550, 3750, 145, 220, 270, 350],
}
function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}
export function makeResonator() {
  return { y1: 0, y2: 0, a1: 0, a2: 0, g: 1 };
}
export function setResonator(r, freq, bw, sr) {
  const f = clamp(freq, 80, sr * 0.44);
  const b = clamp(bw, 35, 1400);
  const rad = Math.exp(-Math.PI * b / sr);
  const cosw = Math.cos((2 * Math.PI * f) / sr);
  r.a1 = 2 * rad * cosw;
  r.a2 = -rad * rad;
  r.g = 1 - r.a1 - r.a2;
}
export function stepResonator(r, x) {
  const y = r.g * x + r.a1 * r.y1 + r.a2 * r.y2;
  r.y2 = r.y1;
  r.y1 = y;
  return y;
}
export function lfPulse(p, te = 0.56, ta = 0.055) {
  if (p < te) {
    const u = p / te;
    // 0 -> 正の山 -> te で -1.0 へ落ち込む滑らか曲線
    const wave = Math.sin(Math.PI * u) * Math.exp(1.35 * (u - 0.72)) - 1.0 * Math.pow(u, 6);
    return wave;
  }
  const d = (p - te) / ta;
  return -Math.exp(-d) * (1 - (p - te) / (1 - te + 1e-6));
}

export const PULSES=[[.425,.037],[.56,.072],[.705,.108]];
export const letters="aiueo";
export const sr=24000;
export function voice({v="a",pulse=1,hz=230,scale=1,sec=.27,width=1,skew=0,phase=0,initial,tilt=0,source=lfPulse}={}) {
  const [te,ta]=Array.isArray(pulse)?pulse:PULSES[pulse];
  const r=Array.from({length:4},makeResonator);
  const x=new Float32Array(Math.round(sec*sr));
  function tract(label){
    return VOWELS[label].map((f,j)=>j>=4?f*width:f*scale*(1+skew*[1,-.7,.35,0][j]));
  }
  const label=t=>typeof v==='function'?v(t):v;
  const f=tract(initial||label(0));
  let last=0;
  for(let n=0;n<x.length;n++){
    if(n%24===0){
      const target=tract(label(n/sr));
      for(let j=0;j<8;j++) f[j]+=.12*(target[j]-f[j]);
      for(let j=0;j<4;j++) setResonator(r[j],f[j],f[j+4],sr);
    }
    phase=(phase+(typeof hz==='number'?hz:hz(n/sr))/sr)%1;
    let y=source(phase,te,ta);
    for(const filter of r)y=stepResonator(filter,y);
    last=tilt*last+(1-tilt)*y;
    x[n]=last;
  }
  const peak=x.reduce((m,t)=>Math.max(m,Math.abs(t)),1e-10);
  return x.map(t=>t*.55/peak);
}
