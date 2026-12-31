// Optional, local acoustic targets from fit.py. One observation is not
// a mandate to replace a whole phone. Use the same support-dependent
// shrinkage n/(n+6) as the Genesis retention estimator. Weight is exposed
// per event. No changes to word choice, timing, voicing clock or RMS budget.
const phoneKey = /^(?:[BDFGKLMNPRSTVWYZ]|CH|DH|HH|JH|NG|SH|TH|ZH|(?:AA|AE|AH|AO|AW|AY|EH|ER|EY|IH|IY|OW|OY|UH|UW)[012])$/;
export function validateEnglishLaws(laws) {
  if (laws?.version !== "en-1" || !laws.phones || typeof laws.phones !== "object" ||
      Array.isArray(laws.phones) || !Object.keys(laws.phones).length)
    throw Error("Expected English en-1 acoustic rules");
  for (const [name, profile] of Object.entries(laws.phones)) {
    const {n,rows} = profile ?? {};
    if (!phoneKey.test(name) || !Number.isSafeInteger(n) || n<1 ||
        !Array.isArray(rows) || rows.length!==7 ||
        !rows.every(r => Array.isArray(r) && r.length === 134 &&
          r.every((x,j)=>Number.isFinite(x) && (j<129 ? x>=-80 && x<=22 : x>=0 && x<=1))))
      throw Error("Invalid English target " + name);
  }
}

export function useEnglishLaws(events,frames,laws) {
  validateEnglishLaws(laws);
  for (const e of events) {
    if (e.phone === "SIL") continue;
    const key = e.phone + (e.stress ?? "");
    const p = Object.hasOwn(laws.phones,key) ? laws.phones[key] : null;
    e.observations = p?.n ?? 0;
    e.weight = e.observations / (e.observations + 6);
    if (!p) continue;
    for (let i=e.lo;i<e.hi;i++) {
      const t = Math.min(6,Math.max(0,((i-e.lo+0.5)/(e.hi-e.lo)-0.05)/0.15));
      const left = Math.min(5,Math.floor(t)), frac=t-left;
      const row = frames[i].row;
      // Translate both shapes to a common mean power before dB interpolation.
      const level = 10*Math.log10(row.slice(0,129).reduce((s,d)=>s+10**(d/10),0)/129);
      for (let j=0;j<134;j++) {
        const measured = p.rows[left][j]*(1-frac) + p.rows[left+1][j]*frac;
        row[j] += e.weight * (measured + (j<129 ? level : 0) - row[j]);
      }
    }
  }
}
