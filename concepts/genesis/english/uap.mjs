// English owns phones, syllables, stress, timing ratios and intonation.
// Only speaker-wide settings and acoustic evidence cross the language boundary.
import { warpLaw } from "../kokoro/warp-law.mjs";

const vowels = ["a", "i", "u", "e", "o"];
const limit = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const median = xs => xs.sort((a,b) => a-b)[Math.floor(xs.length/2)];

export function speakerDefaults(options) {
  const { U, A, P, hop_ms } = options.laws;
  const centres = vowels.map(v => U?.centres?.[v]);
  if (hop_ms !== 10 || !Number.isFinite(P?.base?.[0]) ||
      !centres.every(x => Number.isSafeInteger(x) && x >= 2))
    throw Error("Expected Genesis U/A/P v1 (10 ms, five vowel durations and pitch base)");
  for (const v of vowels) {
    const rows = A?.targets?.[v];
    if (!Array.isArray(rows) || rows.length !== 7 ||
        !rows.every(r => Array.isArray(r) && r.length === 141 &&
          r.every((x,j) => Number.isFinite(x) && (j<129 || j>=134 || (x>=0 && x<=1))) &&
          0 < r[134] && r[134] < r[135] && r[135] < 4800))
      throw Error("Invalid U/A/P vowel target: " + v);
  }
  // Map a 90 ms neutral nucleus to the observed median. English retains
  // its own relative vowel lengths, weak forms and phrase-final lengthening.
  return { ...options,
    speed: options.speed ?? limit(9 / median(centres), 0.6, 1.65),
    pitch: options.pitch ?? limit(220 * 2 ** (P.base[0]/12), 110, 310) };
}

function sample(rows, t) {
  const x = limit((t - 0.05) / 0.15, 0, 6);
  const j = Math.min(5, Math.floor(x)), f = x-j;
  return rows[j].map((v,k) => v + f*(rows[j+1][k]-v));
}

// Distance on a log-frequency plane. Interpolate across all five
// observed vowels instead of replacing English phones with kana.
export function transferVoice(events, frames, { A }) {
  for (const event of events) {
    if (event.phone === "SIL") continue;
    if (event.stress === null) {
      event.voiceSource = "English consonant";
      continue;
    }
    event.voiceSource = "UAP vowel interpolation";
    for (let i=event.lo; i<event.hi; i++) {
      const { row } = frames[i];
      const t = (i-event.lo+0.5)/(event.hi-event.lo);
      const [f1,f2] = row.slice(134,136); // moving English formants
      const sources = vowels.map(v => sample(A.targets[v], t));
      const weights = sources.map(r => 1 / (0.04 +
        Math.log2(r[134]/f1)**2 + Math.log2(r[135]/f2)**2));
      const total = weights.reduce((a,b) => a+b, 0);
      const speaker = new Float64Array(134);
      sources.forEach((r,j) => {
        // Catalan's existing warp leaves upper spectrum and AP intact.
        const [moved] = warpLaw([r], [0,r[134],r[135],4800], [0,f1,f2,4800]);
        for (let k=0;k<134;k++) speaker[k] += weights[j]/total*moved[k];
      });
      // Retain the English source's low-band cues (including rhotic F3)
      // and level envelope. Above the formants use the speaker spectrum.
      const level = 10*Math.log10(row.slice(0,129).reduce((s,x)=>s+10**(x/10),0)/129);
      for (let k=0;k<129;k++) {
        const mix = limit(k*93.75/4800, 0.5, 1);
        row[k] += mix*(speaker[k]+level-row[k]);
      }
      for (let k=129;k<134;k++) row[k] = speaker[k];
    }
  }
}
