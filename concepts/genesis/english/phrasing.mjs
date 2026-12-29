// An optional reading aid, not a syntactic parser. Estimate breaks from
// *neutral* word lengths. Changing delivery speed must not move the commas.
const subordinate = /^(?:if|unless|when|whenever|once|before|after|while|until|though|although|because|since)$/;
const subject = /^(?:i|we|you|he|she|it|they)(?:'ll|'d|'ve|'re|'m|'s)?$/;
const command = /^(?:ask|bring|call|check|close|come|follow|get|give|go|keep|leave|let|listen|look|make|open|press|put|remember|send|start|stay|stop|take|tell|try|turn|use|wait|walk|watch|write)$/;
// Many commands can also be nouns. Accept a bare command only when
// followed by a likely argument or direction, not in e.g. "stop sign".
const argument = /^(?:a|an|the|my|our|your|me|us|them|him|her|it|this|that|these|those|what|how|sure|left|right|straight|back|down|up|out|on|off|in|at|to|for|until|here|there|home|outside|now)$/;
const embedded = /^(?:think|thought|guess|know|knew|say|said|tell|told|ask|asked|see|saw|hear|heard|believe|feel|hope|wish|want|need|how|where|why|what|who)$/;
const unfinished = /^(?:a|an|the|this|these|that|those|my|your|our|his|her|its|their|to|at|on|in|for|from|by|of|with|and|but|or|so|then|just|please|can|could|would|should|will|must|do|did|does|not|is|was|are|were|have|has|had)$/;

const intro = { ms: 180, reason: "introductory clause" };
const contrast = { ms: 170, reason: "contrast" };
const linked = { ms: 140, reason: "linked clauses" };
const dependent = { ms: 120, reason: "dependent clause" };

// Look for a positive cue on the right. Never split just because the
// phrase is long, e.g. within a long name, a list of nouns or a number.
function cue(keys, i, opening) {
  const prev = keys[i-1], word = keys[i], next = keys[i+1];
  if (unfinished.test(prev) || subject.test(prev) || subordinate.test(prev) || /n't$/.test(prev)) return;
  if (opening && !embedded.test(prev) &&
      (subject.test(word) || (command.test(word) && argument.test(next)) ||
       word === "please" || word === "then" || (word === "just" && command.test(next))))
    return intro;
  if ((word === "but" || word === "yet") && subject.test(next)) return contrast;
  if ((word === "and" || word === "so") && (subject.test(next) || next === "then")) return linked;
  if (subordinate.test(word) && subject.test(next)) return dependent;
}

/**
 * Return only inferred internal boundaries, keyed by the preceding word
 * (zero-based). The caller owns explicit punctuation and final silence.
 */
export function planBreaks(words, lengths) {
  if (words.length !== lengths.length || !lengths.every(ms => Number.isFinite(ms) && ms > 0))
    throw RangeError("Expected one positive neutral duration in ms per word");
  const keys = words.map(w => w.word.toLowerCase().replaceAll("’", "'"));
  const t = [0];
  for (const ms of lengths) t.push(t.at(-1) + ms);
  const result = new Map();
  let start = 0;
  while (start < words.length) {
    let end = start + 1;
    while (end < words.length && !words[end-1].after) end++;
    // Don't read a direct "When ...?" as a fronted time clause.
    const opening = subordinate.test(keys[start]) && words[end-1].after !== "?";
    let last = start;
    for (let i = start + 3; i <= end - 3; i++) {
      const pause = cue(keys, i, opening && last === start);
      if (!pause) continue;
      // Preserve a possible subject inside the introductory clause
      // ("when you arrive and you see ..."). Prefer a missed break.
      if (opening && last === start && pause !== intro) continue;
      // Short clauses stay together. Require more evidence (longer
      // neighbours) around ambiguous connectors than an initial clause.
      const minSide = pause === intro ? 800 : 1150;
      if (t[i]-t[last] < minSide || t[end]-t[i] < minSide) continue;
      if (i-last < 3 || t[end]-t[last] < (pause === intro ? 2300 : 3000)) continue;
      result.set(i-1, {...pause});
      last = i;
    }
    start = end;
  }
  return result;
}
