// Learn how a phone differs from the *same reader's* other phones.
// No absolute recording spectrum, pitch, timing, or sampled excitation.
import { coarticulationVersion, validateCoarticulation, applyCoarticulation } from "./coarticulation.mjs";
import { validateEnglishLaws } from "./laws.mjs";
import { articulate } from "./instrument.mjs";

const reference = "AA1 AE1 AH1 AO1 EH1 ER1 IH1 IY1 OW1 UW1 AH0 IH0".split(" ");
const supported = /^(?:M|N|NG|L|R|W|Y|(?:AA|AE|AH|AO|AW|AY|EH|ER|EY|IH|IY|OW|OY|UH|UW)[012])$/;
const turbulent = /^(?:DH|F|HH|S|SH|TH|V|Z|ZH)$/;
const bin = 93.75;
const width = Math.ceil(7000 / bin);
const band = hz => hz <= 6000 ? 1 : hz >= 7000 ? 0 :
  (1 + Math.cos(Math.PI * (hz - 6000) / 1000)) / 2;
const weights = Array.from({length:width}, (_, j) => band(j * bin));
const sum = (a,b) => a+b;
const dot = (a,b) => a.reduce((s,v,i) => s+v*b[i],0);
const mean = rows => rows[0].map((_,j) => rows.reduce((s,row) => s+row[j],0)/rows.length);
const middle = rows => mean(rows.slice(2,5));
const interpolate = (row,x) => {
  const i = Math.min(row.length-2, Math.floor(x));
  return row[i] + (x-i)*(row[i+1]-row[i]);
};

function normalized(row,scale,mask=weights,offset=0) {
  const sampled = mask.map((_,j) => interpolate(row,(j+offset)*scale));
  const level = dot(mask,sampled)/mask.reduce(sum,0);
  return sampled.map(x => x-level);
}

function nominal(key) {
  const stress = /[012]$/.test(key) ? Number(key.at(-1)) : null;
  const phone = stress === null ? key : key.slice(0,-1);
  const rows = articulate([{phone,stress,lo:0,hi:7,hz:Array(7).fill(165)}]);
  return middle(rows.map(f => f.row));
}

// Double centre. A common microphone response and a phone's constant
// log gain cancel. Each reader uses their own observed vowel subset.
function contrasts(rows, keys, scale, mask=weights, offset=0) {
  const levels = Object.fromEntries(Object.entries(rows).map(([key,row]) =>
    [key,normalized(row,scale,mask,offset)]));
  const anchor = mean(keys.map(k => levels[k]));
  return Object.fromEntries(Object.entries(levels).map(([key,row]) =>
    [key,row.map((x,j) => x-anchor[j])]));
}

// Only compare between-vowel differences from 281 to 3375 Hz. This is a
// scale in the spectral coordinate system, not an anatomical estimate.
function align(observed, authored, keys) {
  const mask = Array(34).fill(1);
  const vector = (rows,scale) => Object.values(contrasts(
    Object.fromEntries(keys.map(k => [k,rows[k]])),keys,scale,mask,3)).flat();
  const basis = vector(authored,1);
  let best = {scale:1,correlation:0};
  for (let i=175; i<=225; i++) {
    const scale=i/200, x=vector(observed,scale);
    const n = Math.sqrt(dot(x,x)*dot(basis,basis));
    const correlation = n>1e-8 ? Math.min(1,dot(basis,x)/n) : 0;
    if (correlation>best.correlation) best={scale,correlation};
  }
  if (!best.correlation) throw Error("No matching vowel contrasts");
  return best;
}

export function learnContrast(sources,{contour=false}={}) {
  if (!Array.isArray(sources) || !sources.length) throw Error("Supply en-1 sources");
  const pool = new Map();
  const fits = sources.map(laws => {
    validateEnglishLaws(laws);
    const {phones} = laws;
    const anchors = reference.filter(k => phones[k]?.n >= 6);
    if (anchors.length < 5) throw Error("Need five vowel anchors with six observations each");
    const keys = Object.keys(phones).filter(k => supported.test(k) || (contour && turbulent.test(k))).sort();
    const observed = Object.fromEntries(keys.map(k => [k,middle(phones[k].rows)]));
    const authored = Object.fromEntries(keys.map(k => [k,nominal(k)]));
    const fit = align(observed,authored,anchors);
    const heard = contrasts(observed,anchors,fit.scale);
    const predicted = contrasts(authored,anchors,1);
    for (const key of keys) {
      const {n} = phones[key];
      const support=n/(n+12);
      const delta=heard[key].map((x,j) => (x-predicted[key][j])*support);
      // Only changes around this phone's own centre survive. Neither
      // a constant channel response nor frame-level gain is transferred.
      let motion;
      if (contour) {
        const centre=normalized(observed[key],fit.scale);
        motion=phones[key].rows.map(row=>normalized(row,fit.scale)
          .map((x,j)=>support*(x-centre[j])));
      }
      if (!pool.has(key)) pool.set(key,[]);
      pool.get(key).push({n,delta,support,motion});
    }
    return {...fit,anchors};
  });
  const phones = {};
  for (const [key,records] of pool) {
    phones[key] = {
      n:records.reduce((total,r) => total+r.n,0),
      readers:records.length,
      db:mean(records.map(r => r.delta)).map(x => +x.toFixed(4) || 0),
    };
    if (contour) {
      phones[key].support=records.reduce((s,r)=>s+r.support,0)/records.length;
      phones[key].motion=Array.from({length:7},(_,i) =>
        mean(records.map(r=>r.motion[i])).map(x=>+x.toFixed(4) || 0));
    }
  }
  return {version:"en-contrast-1",fits,phones,...(contour ? {contour:true} : {})};
}

export function validateContrast(table) {
  if (table?.version===coarticulationVersion) return validateCoarticulation(table);
  if (table?.version!=="en-contrast-1" || !Array.isArray(table.fits) || !table.fits.length ||
      !table.fits.every(f => Number.isFinite(f?.scale) && f.scale>=0.875 && f.scale<=1.125 &&
        f.correlation>0 && Number.isFinite(f.correlation) && f.correlation<=1 &&
        Array.isArray(f.anchors) && new Set(f.anchors).size>=5 &&
        f.anchors.every(k => reference.includes(k) && table.phones && Object.hasOwn(table.phones,k))) ||
      !table.phones || typeof table.phones!=="object" || Array.isArray(table.phones))
    throw Error("Expected an en-contrast-1 table");
  if (table.contour!==undefined && table.contour!==true) throw Error("Invalid English contour switch");
  const validRow=row=>Array.isArray(row) && row.length===width &&
    row.every(x=>Number.isFinite(x) && Math.abs(x)<=256);
  for (const [key,r] of Object.entries(table.phones)) {
    if (!(supported.test(key) || (table.contour && turbulent.test(key))) ||
        !Number.isSafeInteger(r?.n) || !Number.isSafeInteger(r.readers) ||
        r.readers<1 || r.readers>table.fits.length || r.n<r.readers ||
        !validRow(r.db))
      throw Error("Invalid English contrast for "+key);
    if (table.contour ? !(Number.isFinite(r.support) && r.support>0 && r.support<=1 &&
        Array.isArray(r.motion) && r.motion.length===7 && r.motion.every(validRow)) :
        r.motion!==undefined || r.support!==undefined)
      throw Error("Invalid English contour for "+key);
  }
}

// Each target is compared to the path the synthesizer actually took.
// Subtract its own movement before transferring the measured one. A
// second application would count coarticulation twice.
function correction(e,frames,tract,profile,nominalRow) {
  const {db,support,motion}=profile;
  const len=e.hi-e.lo;
  const residuals=Array.from({length:len},(_,i)=>{
    const actual=normalized(frames[e.lo+i].row,tract);
    const t=Math.max(0,Math.min(6,((i+0.5)/len-0.05)/0.15));
    const k=Math.min(5,Math.floor(t));
    return db.map((delta,j)=>delta + motion[k][j] + (t-k)*(motion[k+1][j]-motion[k][j])
      + support*(nominalRow[j]-actual[j]));
  });
  const average=mean(residuals);
  const fricative=turbulent.test(e.phone);
  return residuals.map((row,i)=>{
    const depth=0.4+0.6*Math.sin(Math.PI*(i+0.5)/len);
    return row.map((x,j)=>fricative ? 0.35*depth*x : 0.55*depth*x+0.4*(x-average[j]));
  });
}

export function applyContrast(events,frames,table,tract=1) {
  validateContrast(table);
  if (!Number.isFinite(tract) || tract<0.75 || tract>1.3) throw RangeError("Invalid tract scale");
  if (table.version===coarticulationVersion)
    return applyCoarticulation(events,frames,table,tract);
  const templates=new Map();
  for (const e of events) {
    const key = e.phone+(e.stress??"");
    if (!Object.hasOwn(table.phones,key)) continue;
    const profile=table.phones[key];
    const {n,readers,db}=profile;
    if (table.contour && !templates.has(key)) templates.set(key,normalized(nominal(key),1));
    const changes=table.contour ? correction(e,frames,tract,profile,templates.get(key)) : null;
    let peak=0;
    for (let i=e.lo; i<e.hi; i++) {
      const {row}=frames[i];
      const phase=(i-e.lo+0.5)/(e.hi-e.lo);
      const depth=0.65*(0.4+0.6*Math.sin(Math.PI*phase));
      for (let j=0; j<width && j/tract<=width-1; j++) {
        const x=j/tract;
        const delta=changes ? interpolate(changes[i-e.lo],x) : depth*interpolate(db,x);
        const gain=Math.min(band(x*bin),weights[j])*Math.max(-10,Math.min(10,delta));
        row[j]+=gain;
        peak=Math.max(peak,Math.abs(gain));
      }
    }
    e.contrast={n,readers,peakDb:peak,...(changes ? {contour:true} : {})};
  }
}
