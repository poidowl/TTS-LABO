// English acoustic rules fitted from adjacent phones. The seven positions
// match fit.py. Keep 76 measured bins (DC to 7031 Hz), five aperiodicity
// amplitudes and one relative RMS value. No clock, pitch, text or samples.
export const coarticulationVersion = "en-coarticulation-1";
const groups = {
  stop:"P T K CH", voicedStop:"D B G JH", fricative:"F TH S SH HH",
  voicedFricative:"DH V Z ZH", nasal:"M N NG", approximant:"W L Y R",
  front:"AE EY EH IH IY", back:"AA AO OW AW UW UH", other:"AH AY ER OY",
};
const family = new Map(Object.entries(groups).flatMap(([group,phones])=>
  phones.split(" ").map(p=>[p,group])));
family.set("#","#");
const symbol = e=>!e || e.phone==="SIL" ? "#" : e.phone;

// This order is also the regression order. Stop at a pause, including one
// inserted by the caller. Adjacent *symbols* are known from the plan.
export function contextKeys(events, i) {
  const e=events[i], p=e.phone, l=symbol(events[i-1]), r=symbol(events[i+1]);
  const f=family.get(p), a=family.get(l), b=family.get(r);
  const zone=l==="#" ? "initial" : r==="#" ? "final" :
    e.reduced ? "weak" : e.isCoda ? "coda" : "main";
  return [p, "stress/"+p+(e.stress??""), "position/"+p+"/"+zone,
    "leftClass/"+f+"/"+a, "rightClass/"+f+"/"+b,
    "afterClass/"+p+"/"+a, "beforeClass/"+p+"/"+b,
    "leftPhone/"+l+"/"+f, "rightPhone/"+r+"/"+f,
    "after/"+l+"/"+p, "before/"+p+"/"+r];
}

function validKey(key) {
  const [type,a,b,...extra]=key.split("/");
  const phone=p=>p!=="#" && family.has(p);
  const group=g=>Object.hasOwn(groups,g);
  if (a===undefined) return phone(type);
  if (type==="stress" && b===undefined)
    return /^[AEIOU]/.test(a) ? /[012]$/.test(a) && phone(a.slice(0,-1)) : phone(a);
  if (extra.length || b===undefined) return false;
  switch (type) {
    case "position": return phone(a) && ["initial","final","weak","coda","main"].includes(b);
    case "leftClass": case "rightClass": return group(a) && (b==="#" || group(b));
    case "afterClass": case "beforeClass": return phone(a) && (b==="#" || group(b));
    case "leftPhone": case "rightPhone": return family.has(a) && group(b);
    case "after": return family.has(a) && phone(b);
    case "before": return phone(a) && family.has(b);
    default: return false;
  }
}

export function validateCoarticulation(table) {
  if (table?.version!==coarticulationVersion || table.contour!==true ||
      !Number.isSafeInteger(table.readers) || table.readers<2 ||
      !table.terms || typeof table.terms!=="object" || Array.isArray(table.terms))
    throw Error("Expected shared English coarticulation rules");
  for (const p of family.keys()) {
    if (p!=="#" && !Object.hasOwn(table.terms,p)) throw Error("Missing phone "+p);
  }
  for (const [key,pair] of Object.entries(table.terms)) {
    if (!validKey(key) || !Array.isArray(pair) || pair.length!==2 ||
        !Number.isSafeInteger(pair[0]) || pair[0]<6*table.readers ||
        !Array.isArray(pair[1]) || pair[1].length!==7)
      throw Error("Invalid context term "+key);
    for (const row of pair[1]) {
      if (!Array.isArray(row) || row.length!==82) throw Error("Invalid knots for "+key);
      for (let j=0;j<82;j++) {
        if (!Number.isFinite(row[j]) || Math.abs(row[j])>(j>=76 && j<81 ? 1 : 100))
          throw Error("Invalid context value for "+key);
      }
    }
  }
  return table;
}

const clip = (x,lo,hi)=>Math.max(lo,Math.min(hi,x));
const lerp = (a,b,t)=>a+(b-a)*t;

// Compute the spectrum at the canonical frequency scale before mapping it
// to the selected voice. Retain part of the local spectral relief lost to
// averaging across speakers. This operation is linear in the log spectrum.
function predict(terms,keys) {
  const [base,...others]=keys;
  return terms[base][1].map((row,k)=>{
    const z=row.slice();
    for (const key of others) {
      const offset=terms[key][1][k];
      for (let j=0;j<82;j++) z[j]+=offset[j];
    }
    const curve=z.slice(0,76);
    for (let j=0;j<76;j++) {
      let mean=0;
      for (let d=-4;d<=4;d++) mean+=curve[clip(j+d,0,75)]/9;
      z[j]+=0.65*(curve[j]-mean);
    }
    return z;
  });
}

// Operate on the English score, upstream of FS01. No time smoothing across
// breaks or re-estimation of the pitch supplied by the intonation planner.
export function applyCoarticulation(events,frames,table,tract) {
  const {terms,readers}=table;
  for (const [i,e] of events.entries()) {
    if (e.phone==="SIL") continue;
    const keys=contextKeys(events,i).filter(key=>Object.hasOwn(terms,key));
    const knots=predict(terms,keys);
    const initial=symbol(events[i-1])==="#", final=symbol(events[i+1])==="#";
    for (let j=e.lo;j<e.hi;j++) {
      const u=clip(((j-e.lo+0.5)/(e.hi-e.lo)-0.05)/0.15,0,6);
      const k=Math.min(5,Math.floor(u));
      const z=knots[k].map((v,b)=>lerp(v,knots[k+1][b],u-k));
      const {row}=frames[j];
      // The source recordings are 16 kHz. Beyond the measured bins use
      // a declining tail rather than attributing energy to unseen data.
      for (let b=0;b<129;b++) {
        const x=b/tract, lo=Math.floor(x);
        row[b]=x<75 ? lerp(z[lo],z[lo+1],x-lo) : z[75]-24*(x-75)/54;
      }
      for (let b=0;b<5;b++) row[129+b]=clip(z[76+b],0,1);
      // The relative level already includes lexical stress. Leave some
      // room for directed emphasis and taper only at actual phrase edges.
      const edge=(initial && j===e.lo ? 10 : 0)+(final && j===e.hi-1 ? 12 : 0);
      row[140]=clip(-22+z[81]+0.35*(e.db??0)-edge,-90,-16);
    }
    e.contrast={contour:true,readers,n:terms[e.phone][0],
      matches:keys.map(key=>[key,terms[key][0]])};
  }
}
