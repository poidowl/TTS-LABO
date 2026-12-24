// No phone, duration, lexical stress or source-language ID reaches the
// renderer through this object. Source coverage stays in the separate audit.
import { reference, languages } from "./languages.mjs";
import { useEnglishLaws } from "../english/laws.mjs";

const N = 129, K = 6;
const vector = (n, fn) => Array.from({length: n}, (_,i) => fn(i));
const modes = vector(K, k => vector(N, j => Math.cos(Math.PI * (j + .5) * (k + 1) / N)));
const median = a => {
  const x = a.slice().sort((a,b) => a-b);
  return (x[Math.floor(x.length/2)] + x[Math.floor((x.length-1)/2)]) / 2;
};
const pool = a => vector(K + 5, j => median(a.map(x => x[j])));
const clamp = (x,n) => Math.max(-n,Math.min(n,x));
const validBase = x => x === null || (Number.isFinite(x) && x >= 80 && x <= 680);

export function neutral() {
  return { colour: Array(K).fill(0), air: Array(5).fill(0), baseHz: null };
}

export function validate(profile) {
  const {colour, air, baseHz} = profile ?? {};
  const valid = (a,n,limit) => Array.isArray(a) && a.length === n &&
    Array.from(a).every(x => Number.isFinite(x) && Math.abs(x) <= limit);
  if (!valid(colour,K,6) || !valid(air,5,.25) || !validBase(baseHz) ||
      Object.keys(profile).sort().join() !== "air,baseHz,colour")
    throw Error("Invalid shared speaker parameters");
  return profile;
}

function observations(lang, laws) {
  if (!languages.includes(lang) || (laws?.lang != null && lang !== laws.lang))
    throw Error("Mismatched source language");
  if (laws?.version === 1 && lang === "ja" && laws.hop_ms === 10 && laws.A?.targets) {
    const semi = laws.P?.base?.[0];
    if (semi != null && !Number.isFinite(semi)) throw Error("Invalid Japanese register");
    const phones = Object.fromEntries(Object.entries(laws.A.targets).map(([key,rows]) =>
      [key, {rows, n: laws.A.counts?.[key]?.n ?? 1}]));
    return {phones, baseHz: semi == null ? null : 220 * 2 ** (semi/12), width: 141};
  }
  if (laws?.version === "en-1" && lang === "en") {
    useEnglishLaws([], [], laws); // validate, never substitute the targets
    return {phones: laws.phones, baseHz: null, width: 134};
  }
  if (laws?.version === "aligned-1" && lang === laws.lang && laws.phones &&
      typeof laws.phones === "object" && !Array.isArray(laws.phones))
    return {phones: laws.phones, baseHz: laws.baseHz, width: 134};
  throw Error("Expected matching v1 (ja), en-1 (en) or aligned-1 rules");
}

function checked(item, width) {
  const {rows, n} = item ?? {};
  if (!Number.isSafeInteger(n) || n < 1 || !Array.isArray(rows) || rows.length !== 7 ||
      !rows.every(r => Array.isArray(r) && r.length === width &&
        r.every((v,j) => Number.isFinite(v) &&
          (j < N ? Math.abs(v) <= 160 : j >= N+5 || (v >= 0 && v <= 1)))))
    throw Error("Invalid observed vowel");
  return rows;
}

// Inner products exclude mode zero. Adding arbitrary recording gain
// (a constant in dB) leaves every exported spectral coefficient unchanged.
function difference(row, ref) {
  const colour = modes.map(m => (2/N) * m.reduce((s,w,j) => s + w*(row[j]-ref[j]), 0));
  return [...colour, ...vector(5, j => row[N+j] - ref[N+j])];
}

function measure({lang,laws,control,registerControl}) {
  const {phones,baseHz,width} = observations(lang,laws);
  if (!validBase(baseHz)) throw Error("Out-of-range register");
  const pair = control == null ? null : observations(lang,control);
  // A neutral render of the same line has a nominal 220 Hz register.
  // Do not copy the phrase's measured pitch median into a different language.
  const baseline = registerControl == null ? null : observations(lang,registerControl);
  if (baseline && !validBase(baseline.baseHz)) throw Error("Invalid reference register");
  const register = !baseline ? baseHz : baseHz == null || baseline.baseHz == null
    ? null : 220 * baseHz / baseline.baseHz;
  if (!validBase(register)) throw Error("Out-of-range relative register");
  if (baseline) {
    // Register calibration compares the same line, including the number
    // of supporting tokens per vowel. An empty or unrelated table fails.
    const labels = data => Object.keys(data).filter(k => reference(lang,k)).sort();
    const keys = labels(phones);
    if (keys.join(",") !== labels(baseline.phones).join(","))
      throw Error("Different vowel inventory in register baseline");
    for (const key of keys) {
      checked(baseline.phones[key],baseline.width);
      if (baseline.phones[key].n !== phones[key]?.n)
        throw Error("Different vowel counts in register baseline");
    }
  }
  const groups = new Map(), used = [], missing = [];
  for (const [key,item] of Object.entries(phones)) {
    const analytic = reference(lang,key);
    if (!analytic) continue;
    const rows = checked(item,width);
    if (pair && !Object.hasOwn(pair.phones,key)) { missing.push(key); continue; }
    const ref = pair ? checked(pair.phones[key],pair.width) : analytic;
    // Match English stress *before* combining variants into one vote.
    const id = lang === "en" ? key.slice(0,-1) : key;
    if (!groups.has(id)) groups.set(id,[]);
    groups.get(id).push(pool([2,3,4].map(i => difference(rows[i],ref[i]))));
    used.push(key);
  }
  if (groups.size < 3) throw Error("Need at least three distinct matched vowels per source");
  const estimates = Array.from(groups.values(), pool);
  const centre = pool(estimates);
  const spread = pool(estimates.map(v => v.map((x,i) => Math.abs(x-centre[i]))));
  return {centre,baseHz:register,audit:{lang,paired:!!pair,used,missing,classes:groups.size,
    observedHz:baseHz, comparedHz:baseline?.baseHz ?? null, register, spread}};
}

export function fitSpeaker(sources) {
  if (!Array.isArray(sources) || !sources.length) throw Error("Missing observations");
  const fits = sources.map(measure);
  if (new Set(sources.map(s => s.lang)).size !== sources.length)
    throw Error("Pool each language once");
  const x = pool(fits.map(a => a.centre));
  const bases = fits.map(a => a.baseHz).filter(v => v !== null);
  const profile = validate({
    colour:x.slice(0,K).map(v => clamp(v,6)), air:x.slice(K).map(v => clamp(v,.25)),
    baseHz:bases.length ? median(bases) : null,
  });
  return {profile,audit:fits.map(f => f.audit),
    limited:x.flatMap((v,i) => Math.abs(v) > (i<K ? 6 : .25) ? [i] : [])};
}

// The same neutral score can be projected repeatedly without compounding.
export function project(frames, profile) {
  const {colour,air,baseHz} = validate(profile);
  const offsets = vector(N,j => clamp(colour.reduce((s,c,k) => s+c*modes[k][j],0),9));
  const ratio = (baseHz ?? 220)/220;
  return frames.map(f => {
    if (!f) return null;
    const row = f.row.slice();
    const voiced = Math.min(1, Math.max(0, (1-row[N])/.9));
    for (let j=0;j<N;j++) row[j] += voiced*offsets[j];
    for (let j=0;j<5;j++) row[N+j] = Math.min(1,Math.max(0,row[N+j]+voiced*air[j]));
    const hz = f.hz*ratio;
    if (!(hz >= 70 && hz <= 850)) throw Error("Register incompatible with planned pitch range");
    return {row,hz};
  });
}
