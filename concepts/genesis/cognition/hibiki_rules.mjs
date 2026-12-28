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

// From a Moore table to a Mealy table. Only future replies count: output on
// an edge, then forget the distinction between origins with identical futures.
// Give all pairs of retained rows a shortest nonempty distinguishing word.
export function compactBook(book) {
  let group = book.map(() => 0);
  for (;;) {
    const names = new Map();
    const refined = book.map(r => {
      const key = r.next.map(i => book[i].y + "/" + group[i]).join(",");
      if (!names.has(key)) names.set(key, names.size);
      return names.get(key);
    });
    if (group.every((x,i) => refined[i] === x)) break;
    group = refined;
  }
  const rows = Array.from(new Set(group), id => {
    const sources = group.flatMap((g,i) => g === id ? [i] : []);
    const edges = book[sources[0]].next.map(i => ({ y: book[i].y, to: group[i] }));
    return { sources, edges };
  });
  function separate(a,b) {
    const queue = [[a,b,""]], seen = new Set();
    for (const [i,j,prefix] of queue) {
      if (i === j || seen.has(i + "/" + j)) continue;
      seen.add(i + "/" + j);
      for (const x of [0,1]) {
        const l = rows[i].edges[x], r = rows[j].edges[x];
        if (l.y !== r.y) return prefix + x;
        queue.push([l.to,r.to,prefix+x]);
      }
    }
    throw new Error("Unseparated rows");
  }
  const witnesses = [];
  for (let i = 1; i < rows.length; i++) for (let j = 0; j < i; j++) {
    witnesses.push({ i, j, word: separate(i,j) });
  }
  return { rows, witnesses };
}

export function followTable(rows, word, start = 0) {
  if (typeof word !== "string" || !/^[01]+$/.test(word)) throw new TypeError("Expected a binary word");
  const route = [];
  let row = start;
  for (const x of word) {
    const { y, to } = rows[row][Number(x)];
    route.push({ row, x: Number(x), y, to });
    row = to;
  }
  return route;
}

// Mark rows whose future output is independent of the ENTIRE continuation.
// For each label take the greatest set closed under both possible inputs.
// A shortest path from reset to each such row is a reproducible witness.
// If the undecided subgraph is acyclic, find the last possible decision beat.
export function fixedFutures(table) {
  const fixed = new Map();
  for (const y of [0, 1]) {
    const keep = new Set(table.keys());
    let changed = true;
    while (changed) {
      changed = false;
      for (const i of keep) {
        if (table[i].some(e => e.y !== y || !keep.has(e.to))) {
          keep.delete(i);
          changed = true;
        }
      }
    }
    for (const i of keep) fixed.set(i, y);
  }
  const paths = new Map([[0,""]]);
  for (const [i,prefix] of paths) {
    table[i].forEach(({ to },bit) => {
      if (!paths.has(to)) paths.set(to, prefix + bit);
    });
  }
  const locks = [...fixed].filter(([i]) => paths.has(i)).map(([i, y]) =>
    ({ row: i, after: paths.get(i), y }));
  const depth = new Map();
  function last(i) {
    if (fixed.has(i)) return 0;
    if (!depth.has(i)) {
      depth.set(i, Infinity);
      depth.set(i, 1 + Math.max(...table[i].map(e => last(e.to))));
    }
    return depth.get(i);
  }
  const n = last(0);
  return { locks, latest: Number.isFinite(n) ? n : null };
}

// A clock that alternates forever has no constant future, yet it ignores its
// input. Look for equal-length continuations that elicit OPPOSITE answers.
// Search pairs of states in lockstep, remembering one shortest path per pair.
// If there is none, the future can depend on the clock but not the input.
export function inputChoices(table) {
  const paths = new Map([[0, ""]]);
  for (const [i, prefix] of paths) table[i].forEach(({ to }, x) => {
    if (!paths.has(to)) paths.set(to, prefix + x);
  });
  function choice(start) {
    const queue = [[start, start, "", ""]], seen = new Set([start + "/" + start]);
    for (const [i, j, a, b] of queue) {
      for (const x of [0, 1]) for (const y of [0, 1]) {
        const l = table[i][x], r = table[j][y];
        if (l.y !== r.y) return l.y ? { open: b + y, shut: a + x } : { open: a + x, shut: b + y };
        const key = l.to + "/" + r.to;
        if (!seen.has(key)) {
          seen.add(key);
          queue.push([l.to, r.to, a + x, b + y]);
        }
      }
    }
    return null;
  }
  const rows = Array.from(paths, ([row, after]) => ({ row, after, choice: choice(row) }));
  const longest = rows.every(r => r.choice) ? Math.max(...rows.map(r => r.choice.open.length)) : null;
  return { rows, longest };
}

// Two histories differ on the very first beat. Keep both running through
// the SAME suffix, without allocating a long trace or retaining the prefix.
export function echoTrial(table, taps, rests) {
  if (!Number.isSafeInteger(taps) || taps < 2 || taps > 100001 ||
      (rests !== 1 && rests !== 2)) throw new RangeError("Expected 2..100001 taps, 1 or 2 rests");
  return [0,1].map(first => {
    let row = table[0][first].to;
    const advance = x => {
      const e = table[row][x];
      row = e.to;
      return e.y;
    };
    let during;
    for (let i = 0; i < taps; i++) during = advance(1);
    const afterTaps = row;
    const waiting = Array.from({length:rests}, () => advance(0));
    return { first, during, afterTaps, waiting, beforeLast:row, last:advance(1) };
  });
}
