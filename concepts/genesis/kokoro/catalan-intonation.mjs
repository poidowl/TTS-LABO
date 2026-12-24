// Neutral yes/no questions, UPF Atles interactiu de l’entonació del català,
// Prieto & Cabré (2007–2012), https://prosodia.upf.edu/atlesentonacio/resultats/fitxes/2a1.html
// Final contours only. The shapes follow individual examples. These semitone
// offsets are synthesis choices over the planner's stress peaks, before expansion.
//                     preceding vowel, last stress, boundary
const contours = new Map([
  ["nord-occidental", [ 1.8, -2.0, null]], // Lleida: small peak, low tail
  ["valencia",        [ 0.4, -1.5,  3.1]], // Alboraia: fall, then rise
  ["septentrional",   [-0.2, -2.0,  2.3]], // Forques: low accent, final rise
  ["balear",          [ 2.9, -1.5, -1.6]], // Palma: extra-high peak, fall
  ["algueres",        [ 1.2, -0.9, -1.9]], // L’Alguer: continued descent
]);

function glide(t, from, to) {
  return from + (to - from) * t * t * (3 - 2 * t);
}

// One group, absolute hop positions. Return null to keep the generic question rule.
export function polarContour(dialect, events) {
  const profile = contours.get(dialect);
  if (!profile) return null;
  const vowels = events.filter(e => /^[aeiouEO@]$/.test(e.requested));
  const i = vowels.findLastIndex(e => e.acc);
  if (i < 0) return null;

  const before = vowels[i - 1], stress = vowels[i], last = vowels.at(-1);
  const start = (before ?? stress).lo;
  const peak = before ? (before.lo + before.hi) / 2 : stress.lo + 0.5;
  const centre = (stress.lo + stress.hi) / 2;
  // Complete the movement on a voiced frame even for final stress or a long coda.
  const end = last.hi - 0.5;
  if (!(peak < centre && centre < end)) return null;

  const [lead, accent, boundary] = profile;
  return pos => {
    if (pos <= start) return 0;
    if (pos < peak) return glide((pos - start) / (peak - start), 0, lead);
    if (pos < centre) return glide((pos - peak) / (centre - peak), lead, accent);
    // Lleida stays low. Cancel the planner's last stress peak as it decays,
    // so a short posttonic vowel cannot turn this into a rising question.
    if (boundary === null) {
      const d = (pos - centre) / 9.5;
      return accent * Math.exp(-0.5 * d * d);
    }
    if (pos < end) return glide((pos - centre) / (end - centre), accent, boundary);
    return boundary;
  };
}
