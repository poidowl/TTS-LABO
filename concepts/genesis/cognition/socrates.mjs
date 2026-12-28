/** Cratylus 426c–e, a deliberately narrow test on written Greek. See SOCRATES.md. */
import { runYamato } from "./yamato.mjs";

const alphabet = "αβγδεζηθικλμνξοπρστυφχψω";
const examples = "ῥέω ῥοή τρόμος τρέχω κρούω θραύω ἐρείκω θρύπτω κερματίζω ῥυμβέω".split(" ");
const bare = s => s.normalize("NFD").toLowerCase().replace(/\p{M}/gu, "").replaceAll("ς", "σ");
const excluded = new Set(examples.map(bare));

// Only the first form counts. A rho in a later tense or a translation is not evidence.
export function readVerbs(rows) {
  const verbs = [], counts = new Map();
  for (const [head, gloss, pos, group] of rows) {
    if (!pos.startsWith("verb:")) continue;
    const word = head.trim().match(/^[\p{Script=Greek}\p{M}]+/u)?.[0];
    const key = bare(word ?? "");
    if (!/^[α-ω]+$/u.test(key) || !group.trim()) throw new Error("Invalid verb: " + head);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    verbs.push({ word, key, gloss, group, move: group === "Movement" });
  }
  const keep = v => counts.get(v.key) === 1 && !excluded.has(v.key);
  return { kept: verbs.filter(keep), dropped: verbs.filter(v => !keep(v)).map(v => v.word) };
}

function choose(n, k) {
  if (k < 0 || k > n) return 0n;
  let ways = 1n;
  for (let i = 1; i <= Math.min(k, n-k); i++) ways = ways * BigInt(n-i+1) / BigInt(i);
  return ways;
}

// Stratify by length. Of n verbs, m have the label and r have rho. If h have both,
// h * (n-m-r+h) pairs win and (m-h) * (r-h) lose. Relabel words, never pairs.
function exactTail(groups, observed) {
  let distribution = new Map([[0, 1n]]);
  for (const words of groups) {
    const n = words.length, m = words.filter(v => v.move).length;
    const r = words.filter(v => v.key.includes("ρ")).length;
    const next = new Map();
    for (let h = Math.max(0, m+r-n); h <= Math.min(m, r); h++) {
      const ways = choose(r, h) * choose(n-r, m-h);
      for (const [d, count] of distribution) {
        const score = d + n*h - m*r;
        next.set(score, (next.get(score) ?? 0n) + ways * count);
      }
    }
    distribution = next;
  }
  let above = 0n, total = 0n;
  for (const [score, count] of distribution) {
    if (score >= observed) above += count;
    total += count;
  }
  return { atLeast: String(above), total: String(total), p: Number(above) / Number(total) };
}

// Two explanations agree on the eight verb examples. Only spellings go into ミ.
// The question is about ONE word. Its label and the comparison partner are opened later.
export function askRho(keys) {
  const sample = examples.filter(w => !["ῥοή", "τρόμος"].includes(w)).map(bare);
  const encode = key => [...key].map(c => alphabet.indexOf(c));
  const given = sample.map(key => ({ x: encode(key), y: [1] }));
  const pool = keys.map(encode);
  const run = runYamato("イレテ ウタガウ ミ", {
    given, pool,
    candidates: [{ id: "例だけ", fn: x => [Number(sample.includes(x.map(i => alphabet[i]).join("")))] }],
    doubt: () => [{ id: "ρがある", fn: x => [Number(x.includes(alphabet.indexOf("ρ")))] }],
  });
  const q = run.result.probe;
  return q && { key: q.x.map(i => alphabet[i]).join(""), predictions: q.predictions };
}

export function compareGreek(rows) {
  const { kept, dropped } = readVerbs(rows);
  const groups = new Map();
  for (const v of kept) {
    if (!groups.has(v.key.length)) groups.set(v.key.length, []);
    groups.get(v.key.length).push(v);
  }
  const paired = [...groups.values()].filter(g => g.some(w => w.move) && g.some(w => !w.move));
  if (!paired.length) throw new Error("No length-matched Movement pairs");
  const question = askRho(kept.filter(v => paired.includes(groups.get(v.key.length))).map(v => v.key));
  const pairs = [], strata = [];
  for (const [length, words] of groups) {
    const yes = words.filter(v => v.move), no = words.filter(v => !v.move);
    const hits = xs => xs.filter(v => v.key.includes("ρ")).length;
    strata.push({ length, movement: yes.length, other: no.length, movementRho: hits(yes), otherRho: hits(no) });
    for (const move of yes) for (const other of no) pairs.push({ move, other });
  }
  const letters = [...alphabet].map(letter => {
    let wins = 0, losses = 0;
    for (const { move, other } of pairs) {
      const d = Number(move.key.includes(letter)) - Number(other.key.includes(letter));
      if (d > 0) wins++;
      if (d < 0) losses++;
    }
    return { letter, wins, losses, ties: pairs.length-wins-losses };
  });
  const rho = letters.find(x => x.letter === "ρ");
  const tail = exactTail(groups.values(), rho.wins-rho.losses);
  const target = kept.find(v => v.key === question?.key);
  const probe = pairs.findIndex(p => p.move === target || p.other === target);
  return {
    verbs: kept.length, movements: kept.filter(v => v.move).length, compared: paired.flat().length,
    dropped, strata, letters, ...tail, probe, question: target ? { ...question, ...target } : null,
    pairs: pairs.map(({ move, other }) => ({
      move: move.word, other: other.word, moveGloss: move.gloss, otherGloss: other.gloss,
    })),
  };
}
