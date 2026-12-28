/** A rulebook contains no floats, weights, sample scores, or access to the plant.
 * A row says what to say now, and where to go on a rest or a tap. */
export function* words(lo, hi) {
  if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo < 0 || lo > hi || hi > 20) {
    throw new RangeError("Expected 0 <= lo <= hi <= 20");
  }
  for (let i = 2 ** lo; i < 2 ** (hi + 1); i++) yield i.toString(2).slice(1);
}

export function say(book, word, start = 0) {
  if (typeof word !== "string" || !/^[01]+$/.test(word)) throw new TypeError("Expected a binary word");
  let row = start;
  for (const x of word) row = book[row].next[Number(x)];
  return book[row].y;
}

export function gapAnswer(limit, word) {
  const before = word.lastIndexOf("1", word.length - 2);
  return Number(word.length >= 2 && word.endsWith("1") && before >= 0 && word.length - 2 - before <= limit);
}

// The data must be complete up to the horizon. Missing answers are never "open".
export function learnBook(observations, depth) {
  if (!Number.isInteger(depth) || depth < 1 || depth > 12) throw new RangeError("Invalid horizon");
  const y = new Map(observations);
  const suffixes = Array.from(words(0, depth));
  if (y.size !== suffixes.length - 1 || observations.length !== y.size ||
      !suffixes.slice(1).every(x => y.get(x) === 0 || y.get(x) === 1)) {
    throw new Error("Expected one binary reply for every nonempty word through the horizon");
  }
  function witness(a, b) {
    const horizon = depth - Math.max(a.length, b.length);
    for (const tail of suffixes) {
      if (tail.length > horizon) break;
      if (y.get(a + tail) !== y.get(b + tail)) return tail;
    }
    return null;
  }
  // Breadth first: replacements are never longer than the histories they
  // replace. Equality on the shared horizon preserves all short answers.
  const book = [{ after: "", y: null, next: [] }];
  const ambiguous = [], fallback = [], distinctions = [];
  for (let i = 0; i < book.length; i++) {
    const { after, next } = book[i];
    if (after.length === depth) {
      // A new label on the last beat has no observed successors.
      next.push(...book[0].next);
      fallback.push(i);
      continue;
    }
    for (const bit of ["0", "1"]) {
      const history = after + bit;
      const matches = [], rejected = [];
      for (let j = 1; j < book.length; j++) {
        const tail = witness(history, book[j].after);
        if (tail === null) matches.push(j);
        else rejected.push({ row: book.length, other: j, tail });
      }
      if (matches.length === 0) {
        next.push(book.length);
        book.push({ after: history, y: y.get(history), next: [] });
        distinctions.push(...rejected);
      } else {
        next.push(matches[0]);
        if (matches.length > 1) ambiguous.push({ history, matches });
      }
    }
  }
  return { book, ambiguous, fallback, distinctions };
}
