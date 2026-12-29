const vowels = {
  a: [835, 1470, 2950], i: [320, 2740, 3340], u: [390, 1540, 2680],
  e: [555, 2230, 2930], o: [555, 1000, 2640],
};
// Smooth resonances in power, sampled on the same 24 kHz / 256 grid
// as the consonants. Japanese /o/ has no intrinsic moving offglide.
function pole(hz, centre, width) {
  const x = 2 * (hz - centre) / width;
  return 1 / (1 + x * x * (1 + 0.03 * x * x));
}
export function mouth(f, db, contact = 0, nose = 0) {
  const row = array(129, j => {
    const hz = j * 93.75;
    const low = 0.23 / (1 + (hz / 295) ** 4);
    const mids = pole(hz, f[0], 128) + (f[1] > 2400 ? 0.22 : 0.15) * pole(hz, f[1], 163)
      + 0.046 * pole(hz, f[2], 212);
    const highs = 0.005 * pole(hz, 4030, 310) + 0.0018 * pole(hz, 4980, 410)
      + 0.00038 * pole(hz, 6350, 890) + 0.00006 * pole(hz, 8200, 1400);
    const power = low + (mids + highs) * (1 - nose) + nose * pole(hz, 270, 125);
    return 10 * Math.log10(power);
  });
  return [...row, 0.035, 0.16, 0.64, 0.93, 1, ...f, nose, contact, Math.min(1, f[1] / 2750), db];
}

// Japanese vowel reference only, from TTS-LABO 1a2254d demoModel().
export function reference(lang, key) {
  if (lang !== "ja" || !Object.hasOwn(vowels, key)) return null;
  return [-24, -22.5, -22, -21.8, -22, -22.5, -23.5].map(db => mouth(vowels[key], db));
}

function array(n,f) {return Array.from({length:n},(_,i)=>f(i));}
