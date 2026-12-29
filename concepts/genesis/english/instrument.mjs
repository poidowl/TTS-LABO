import { realizePhones } from "./clock.mjs";
// General American targets in Hz, hand-set for a medium-length vocal tract.
// First three resonances at the nucleus, then at the offglide if it moves.
// These are acoustic design parameters, not segments of recorded speech.
const vowels = {
  AA: [800, 1230, 2730],
  AE: [765, 1870, 2820, 830, 1710, 2770],
  AH: [690, 1400, 2690],
  AO: [610, 930, 2560],
  AW: [835, 1510, 2750, 420, 990, 2440],
  AY: [820, 1340, 2750, 408, 2290, 3020],
  EH: [600, 1970, 2840],
  ER: [500, 1440, 1710],
  EY: [550, 2100, 2860, 340, 2530, 3150],
  IH: [481, 2030, 2810],
  IY: [305, 2780, 3210],
  OW: [570, 1130, 2610, 360, 855, 2390],
  OY: [585, 925, 2560, 415, 2240, 3000],
  UH: [475, 1250, 2550],
  UW: [350, 1310, 2430, 325, 1010, 2330],
};

// Consonant loci pull the adjacent vowel towards the constriction. The
// lower F3 of /r/ and the low F2 of postvocalic /l/ are independent cues.
const labial = [280, 880, 2420];
const dental = [330, 1610, 2730];
const ridge = [320, 1840, 2780];
const postalveolar = [345, 1960, 2550];
const velar = [320, 1890, 2390];
const consonants = {
  B: labial, P: labial, M: [265, 1010, 2380], F: labial, V: labial,
  TH: [330, 1780, 2730], DH: dental, S: ridge, Z: ridge, T: ridge, D: ridge,
  N: [270, 1700, 2720], K: velar, G: velar, NG: [290, 2040, 2360],
  SH: postalveolar, ZH: postalveolar, CH: postalveolar, JH: postalveolar,
  R: [350, 1290, 1550], L: [315, 1450, 2960],
  W: [265, 720, 2280], Y: [255, 2700, 3260], HH: [500, 1550, 2700],
};
const nasal = new Set(["M", "N", "NG"]);
const approximant = new Set(["R", "L", "Y", "W"]);
const stops = new Set(["P", "B", "T", "D", "K", "G", "CH", "JH"]);
const voiced = new Set(["B", "D", "G", "JH", "V", "DH", "Z", "ZH"]);
const isVowel = p => Object.hasOwn(vowels, p);
const rest = e => !e || e.phone === "SIL";
const mix = (a, b, w) => a + w * (b - a);
function ease(t) {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
}
const blend = (a, b, w) => a.map((x, i) => mix(x, b[i], w));

function target(event, t) {
  const { phone: p, stress, isCoda } = event;
  // Use the same conditioned target when a neighbor anticipates this sound.
  if (event.targetHz) return event.targetHz;
  if (p === "AH" && stress === 0) return [485, 1540, 2650]; // schwa
  if (p === "ER" && stress === 0) return [425, 1460, 1750];
  if (p === "P" && isCoda) return [235, 540, 1750];
  if (p === "L" && isCoda) return [395, 835, 2710];
  if (!isVowel(p)) return consonants[p];
  const f = vowels[p];
  if (f.length === 3) return f;
  const glide = ease((t - 0.23) / 0.65);
  return blend(f.slice(0, 3), f.slice(3), glide);
}

// The velar closure moves forward before a front vowel. Place /h/ in
// the tract of the following phone so it sounds like devoiced onset air.
function locus(event, vowel, t) {
  if (event.phone === "HH") return vowel;
  if (["K", "G", "NG"].includes(event.phone)) {
    const front = ease((vowel[1] - 960) / 1510);
    return [310, 1390 + 925 * front, 2260 + 285 * front];
  }
  return target(event, t);
}

function trajectory(event, prev, next, age, left, t, coupling) {
  const p = event.phone;
  let f = target(event, t);
  if (p === "HH" && !rest(next)) return target(next, 0);
  for (const [neighbor, distance, edge] of [[prev, age, 1], [next, left, 0]]) {
    if (rest(neighbor)) continue;
    const q = neighbor.phone;
    // Keep a stable target even in a short, unstressed nucleus.
    const span = Math.min((age + left) * 0.56, approximant.has(q) ? 6 : 4);
    const w = ease(1 - distance / (span * coupling));
    if (isVowel(p)) {
      const pull = isVowel(q) ? 0.5 : approximant.has(q) ? 0.78 : 0.54;
      f = blend(f, locus(neighbor, f, edge), w * pull);
    } else if (isVowel(q)) {
      const v = target(neighbor, edge);
      f = blend(locus(event, v, t), v, w * (approximant.has(p) ? 0.22 : 0.12));
    } else if (approximant.has(p) && (approximant.has(q) || nasal.has(q))) {
      f = blend(f, target(neighbor, edge), w * 0.44);
    }
  }
  return f;
}

// Parallel resonance power model. Half-power bandwidths include a little
// broadening for FS01's 93.75 Hz grid. A separate low source roll-off
// keeps the fundamental present even for an open vowel with a high F1.
function peak(f, center, width) {
  const d = 2 * (f - center) / width;
  return 1 / (1 + d * d * (1 + 0.028 * d * d));
}

function oral(f, [f1, f2, f3], air, nose, lateral) {
  const width = air ? 1.65 : 1;
  const source = 0.235 / (1 + (f / 285) ** 4);
  const first = peak(f, f1, width * (91 + 0.04 * f1));
  const second = peak(f, f2, width * 155) * (f2 > 2400 ? 0.23 : 0.14);
  const third = peak(f, f3, width * 205) * (f3 < 2100 ? 0.105 : 0.039);
  const upper = 0.005 * peak(f, 3860, 290) + 0.0018 * peak(f, 4770, 430)
    + 0.00032 * peak(f, 5910, 740) + 0.00008 * peak(f, 7370, 1210);
  const cavity = (second + third + upper) * (lateral ? 0.80 : 1);
  const mouth = (first + cavity + source) * (lateral ? 1 - 0.9 * peak(f, 2210, 530) : 1);
  if (air) return mouth * (f / 1550) ** 1.65;
  if (!nose) return mouth;
  // Velum opens ahead of the nasal. The low nasal pole replaces the
  // oral resonance, with a notch below F2 from the closed side branch.
  const hum = peak(f, 265, 125) + 0.44 * source + 0.18 * cavity
    + 0.046 * peak(f, 1040, 180);
  return mix(mouth, hum, nose) * (1 - 0.93 * nose * peak(f, f2 * 0.63, 410));
}

// Turbulence peak, width, secondary peak and relative RMS level in dBFS.
// Bilabial and dental releases are diffuse, alveolar ones much brighter.
const friction = {
  S: [6740, 2870, 4580, -32], Z: [5960, 2920, 4370, -31],
  SH: [2630, 930, 4200, -25], ZH: [2870, 1510, 4530, -31],
  F: [5900, 5700, 1620, -36], V: [5280, 5530, 1590, -33],
  TH: [6800, 4800, 3100, -37], DH: [3960, 4850, 6820, -32],
  P: [1190, 1960, 3490, -32], B: [1150, 1750, 2480, -28],
  T: [5070, 3220, 7620, -30], D: [4360, 2810, 6890, -32],
  K: [2050, 1110, 3890, -29], G: [1820, 1040, 3590, -31],
  CH: [3540, 2210, 5820, -29], JH: [3180, 2120, 5260, -27],
};
const periodic = [0.035, 0.16, 0.64, 0.93, 1];
const mixed = [0.075, 0.99, 1, 1, 1];
const unvoiced = [1, 1, 1, 1, 1];

function turbulence(f, p, voice, f2) {
  let [center, width, second] = friction[p];
  if (p === "K" || p === "G") center += (f2 - 1890) * 0.83;
  const hiss = peak(f, center, width) + 0.31 * peak(f, second, width * 0.72);
  // A weak dental jet with a small front-cavity peak separates TH from F.
  if (p === "TH") return hiss * (0.24 + peak(f, 2480, 520));
  const pressure = (p === "B" || p === "P") ? 310 : 1420;
  const noise = hiss * f ** 2 / (f ** 2 + pressure ** 2);
  if (!voice) return noise;
  const buzz = stops.has(p) ? 2 : p === "DH" || p === "V" ? 57 : 10;
  return noise + buzz * (peak(f, 245, 170) + 0.055 * peak(f, 970, 230));
}

// A stop has one release row. Subsequent rows are either aspiration
// through the next tract or sustained affrication. No following vowel
// is inserted, even at a word or phrase boundary.
function stop(p, n, i, event, prev, next, f) {
  const affricate = p === "CH" || p === "JH";
  const voice = voiced.has(p);
  const aspirate = !voice && !event.isCoda && prev?.phone !== "S" && !rest(next);
  const tail = affricate ? Math.round((voice ? 0.59 : 0.57) * n)
    : aspirate ? Math.min(4, Math.round(0.42 * n)) : 1;
  const release = Math.max(0, n - 1 - Math.max(1, tail));
  if (i < release) {
    const level = voice ? -36 - 13 * i / release : -76;
    return { level, ap: voice ? periodic : unvoiced, power: x => peak(x, 180, 130) ** 2 };
  }
  if (i === release) {
    const level = friction[p][3] - (event.isCoda ? 2 : 0);
    // Keep bilabial closure voiced but let the burst itself be diffuse.
    if (p === "B") return {level, ap:unvoiced, power:x=>turbulence(x, p, false, f[1])};
    return { level, ap: voice ? mixed : unvoiced, power: x => turbulence(x, p, voice, f[1]) };
  }
  if (affricate) {
    // JH retains voicing through closure and release. Let the noise take
    // over during the turbulent tail, or initial JH can collapse into D.
    return { level: friction.SH[3] + (voice ? 4 : -1), ap: unvoiced,
      power: x => turbulence(x, "SH", false, f[1]) };
  }
  const shape = rest(next) ? f : blend(f, target(next, 0), 0.72);
  // Release into /r/ often has a postalveolar tail. It occupies the
  // existing aspiration span, with no extra closure or vowel.
  if (p === "T" && next?.phone === "R" && event.wordIndex === next.wordIndex)
    return {level:-33, ap:unvoiced, power:x=>turbulence(x,"SH",false,f[1])};
  // A coda /p/ keeps a short, diffuse lip release. Avoid aspirating in
  // the shape of the following word's vowel.
  if (p === "P" && event.isCoda)
    return {level:-46, ap:unvoiced, power:x=>turbulence(x,p,false,f[1])};
  const level = aspirate ? -35 : -43;
  return { level, ap: unvoiced, power: x => oral(x, shape, true, 0, false) };
}

function excitation(event, prev, next, i, n, f) {
  const { phone: p } = event;
  const t = (i + 0.5) / n;
  if (stops.has(p)) return stop(p, n, i, event, prev, next, f);
  if (p === "HH") {
    return { level: -38 + 5 * t, ap: unvoiced, power: x => oral(x, f, true, 0, false) };
  }
  if (Object.hasOwn(friction, p)) {
    const voice = voiced.has(p);
    // A gradual onset distinguishes sustained /sh/ from a stop release.
    const level = friction[p][3] - 3.5 * (2 * t - 1) ** 2
      - (p === "SH" ? 12 * ease(1 - t / 0.72) : 0);
    return { level, ap: voice ? mixed : unvoiced, power: x => turbulence(x, p, voice, f[1]) };
  }
  let nose = nasal.has(p) ? 1 : 0;
  let level = nose ? -29 : approximant.has(p) ? -26 : -22;
  if (isVowel(p)) {
    if (event.riseHops) level -= event.onsetAttenuationDb * ease(1 - i / event.riseHops);
    if (nasal.has(next?.phone)) nose += 0.47 * ease(1 - (n - i - 0.5) / 5);
    if (nasal.has(prev?.phone)) nose += 0.28 * ease(1 - (i + 0.5) / 3);
    // Smoothly enter the vowel and taper the tail, especially before
    // constrictions. Lexical stress and phrase dynamics come from event.db.
    if (next && event.wordIndex !== next.wordIndex && !rest(next))
      level -= 6 * ease(1 - (n - i - 0.5) / 3);
    level -= 2.5 * ease(1 - (i + 0.5) / 3) + 2.1 * t ** 2;
    if (stops.has(next?.phone)) level -= 4 * ease(1 - (n - i - 0.5) / 3);
  }
  return { level, ap: periodic, nose, power: x => oral(x, f, false, nose, p === "L") };
}

/**
 * Lower contiguous half-open 10 ms phone spans to Genesis acoustic rows.
 * hz is the caller's complete clock, including during aperiodic excitation.
 * tract scales resonances (1 = nominal) without moving this clock.
 */
export function articulate(events, { tract = 1, coupling = 1 } = {}) {
  if (!Number.isFinite(tract) || tract < 0.75 || tract > 1.3)
    throw RangeError("Expected a tract scale between 0.75 and 1.3");
  return realizePhones(events, rest, (event, { prev, next }) => {
    const frames = [];
    const { phone: p, lo, hi, hz, db = 0 } = event;
    const n = hi - lo;
    if (!isVowel(p) && !Object.hasOwn(consonants, p)) throw Error("Unknown English phone " + p);
    if (hz?.length !== n || !Number.isFinite(db)) throw Error("Invalid prosody for " + p);
    for (let i = 0; i < n; i++) {
      if (!Number.isFinite(hz[i]) || hz[i] < 70 || hz[i] > 850)
        throw RangeError("Invalid pitch at row " + (lo + i));
      const age = i + 0.5, left = n - age;
      const f = trajectory(event, prev, next, age, left, age / n, coupling);
      const { level, ap, power, nose = 0 } = excitation(event, prev, next, i, n, f);
      const attack = rest(prev) ? 27 * ease(1 - age / 2.1) : 0;
      // Preserve the single release on the penultimate row of a final
      // stop. Sparkless windows already overlap by one row.
      const fade = stops.has(p) ? 1.5 : 3.3;
      const decay = rest(next) ? 35 * ease(1 - left / fade) : 0;
      // 129 bins of log power, 5 aperiodicity amplitudes, 6 tract
      // descriptors and target RMS dB. FS01 normalizes the spectrum.
      const row = Array.from({ length: 129 }, (_, j) =>
        10 * Math.log10(Math.max(1e-12, power(j * 93.75 / tract))));
      const constriction = stops.has(p) ? 1 : isVowel(p) ? 0 : approximant.has(p) ? 0.4 : 0.8;
      row.push(...ap, ...f.map(x => x * tract), nose, constriction,
        Math.min(1, f[1] / 2750), level + db - attack - decay);
      frames.push({ row, hz: hz[i] });
    }
    return { frames };
  });
}
